import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/supabase/serverAuth';
import { checkRateLimit } from '@/lib/auth/rateLimit';
import { logApiResponseTime } from '@/lib/data/apiResponseLogger';
import {
  getMaxLegsForTargetOdds,
  getSlipBuilderTierPolicy,
  normalizeSlipRiskLevel,
  SLIP_BUILDER_GLOBAL_BOUNDS,
  type SlipRiskLevel,
} from '@/lib/tiers';
import {
  applyFreeTierCapToSlips,
  redactLockedSlip,
  redactSlipAlternativesForFree,
} from '@/lib/auth/tierAccess';
import { loadAndBuildSlipCandidates } from '@/lib/slips/candidateBuilder';
import { searchSlipsWithStats } from '@/lib/slips/slipSearch';
import { diversifySlips } from '@/lib/slips/slipVariety';
import {
  getSlipBuildUsageToday,
  incrementSlipBuildUsageToday,
  listSlipAbPairRows,
} from '@/lib/slips/storage';
import {
  evaluateSlipAbComparison,
  getGateStatusForTargetOdds,
} from '@/lib/slips/slipAbEvaluation';
import { sanitizeServerErrorMessage } from '@/lib/utils/sanitizeError';
import { cleanDisplayText } from '@/lib/utils/formatText';
import type {
  SlipBuildRequest,
  SlipBuildResponse,
  SlipCandidateLeg,
  SlipDayFilter,
  SlipMinTierFilter,
  SlipOddsBasis,
  SlipSelectionMode,
  SlipSportFilter,
} from '@/lib/slips/types';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

function todayUtcIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function buildQuotaPayload(
  policy: ReturnType<typeof getSlipBuilderTierPolicy>,
  usedToday: number
) {
  const limit = policy.isAdmin ? null : policy.dailyBuildLimit;
  const remaining = limit === null ? null : Math.max(0, limit - usedToday);
  return {
    tier: policy.tier,
    isAdmin: policy.isAdmin,
    dailyBuildLimit: limit,
    buildsUsedToday: usedToday,
    buildsRemainingToday: remaining,
    maxTargetOdds: policy.maxTargetOdds,
    allowedStyles: policy.allowedStyles,
    bestPriceComparison: policy.bestPriceComparison,
  };
}

function normalizeDayFilter(raw: unknown): SlipDayFilter {
  const s = String(raw || 'next_3_days').trim().toLowerCase();
  if (s === 'today' || s === 'tomorrow' || s === 'next_3_days' || s === 'weekend' || s === 'all') {
    return s === 'all' ? 'next_3_days' : s;
  }
  return 'next_3_days';
}

function normalizeSportFilter(raw: unknown): SlipSportFilter {
  const s = String(raw || 'football').trim().toLowerCase();
  if (s === 'basketball') return 'basketball';
  if (s === 'all') return 'all';
  return 'football';
}

function normalizeOddsBasis(raw: unknown): SlipOddsBasis {
  const s = String(raw || 'real').trim().toLowerCase();
  if (s === 'model_fair' || s === 'model') return 'model_fair';
  return 'real';
}

function normalizeMinTier(raw: unknown): SlipMinTierFilter {
  const s = String(raw || 'MEDIUM').trim().toUpperCase();
  if (s === 'HIGH') return 'HIGH';
  if (s === 'LOW') return 'LOW';
  return 'MEDIUM';
}

function normalizeSelectionMode(raw: unknown): SlipSelectionMode {
  const s = String(raw || 'auto').trim().toLowerCase();
  if (s === 'builder') return 'builder';
  if (s === 'fixtures') return 'fixtures';
  if (s === 'manual') return 'manual';
  return 'auto';
}

function buildFixtureAlternativesMap(candidates: SlipCandidateLeg[]): Record<string, SlipCandidateLeg[]> {
  const map: Record<string, SlipCandidateLeg[]> = {};
  for (const leg of candidates) {
    if (!leg?.matchId) continue;
    const arr = map[leg.matchId] || [];
    if (arr.length < 8) {
      arr.push(leg);
      map[leg.matchId] = arr;
    }
  }
  return map;
}

export async function GET(request: Request) {
  const startTime = Date.now();
  const auth = await requireApiUser(request);
  if (!auth.authorized) {
    return auth.errorResponse;
  }

  try {
    const policy = getSlipBuilderTierPolicy(auth.session.effectiveTier, auth.session.isAdmin);
    const dateIso = todayUtcIsoDate();
    const [usedToday, abPairs] = await Promise.all([
      getSlipBuildUsageToday(auth.session.user.id, dateIso).catch(() => 0),
      listSlipAbPairRows(500).catch(() => []),
    ]);
    const abComparison = evaluateSlipAbComparison(abPairs);

    return NextResponse.json(
      {
        quota: buildQuotaPayload(policy, usedToday),
        abComparison,
      },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (err) {
    const safeMsg = sanitizeServerErrorMessage(err, 'Failed to load slip builder quota.');
    console.error('[api/v1/slips/build GET] error:', safeMsg);
    void logApiResponseTime({
      route: '/api/v1/slips/build',
      method: 'GET',
      statusCode: 500,
      durationMs: Date.now() - startTime,
      rowCount: 0,
      sport: 'all',
      meta: { error: safeMsg },
    });
    return NextResponse.json(
      { error: 'Something went wrong on our side, try again', code: 'SLIP_BUILD_CONTEXT_ERROR' },
      { status: 500, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  }
}

export async function POST(request: Request) {
  const startTime = Date.now();
  const auth = await requireApiUser(request);
  if (!auth.authorized) {
    return auth.errorResponse;
  }

  const rl = checkRateLimit({
    key: `slips:build:${auth.session.user.id}`,
    limit: 30,
    windowMs: 60_000,
  });
  if (!rl.allowed) return rl.errorResponse!;

  let body: Partial<SlipBuildRequest> = {};
  try {
    body = (await request.json()) || {};
  } catch {
    return NextResponse.json(
      { error: 'Invalid request body.', code: 'INVALID_JSON' },
      { status: 400, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  }

  const sport = normalizeSportFilter(body.sport);
  const policy = getSlipBuilderTierPolicy(auth.session.effectiveTier, auth.session.isAdmin);
  const dateIso = todayUtcIsoDate();

  try {
    const usedToday = await getSlipBuildUsageToday(auth.session.user.id, dateIso).catch(() => 0);

    if (!policy.enabled || policy.dailyBuildLimit <= 0) {
      return NextResponse.json(
        {
          error: 'Slip Builder is available on Pro and Premium plans.',
          code: 'TIER_SLIP_BUILDER_REQUIRED',
          tierRestricted: true,
          quota: buildQuotaPayload(policy, usedToday),
        },
        { status: 403, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      );
    }

    if (!policy.isAdmin && usedToday >= policy.dailyBuildLimit) {
      return NextResponse.json(
        {
          error: `Daily slip build limit reached (${policy.dailyBuildLimit} per day on ${policy.tier}).`,
          code: 'TIER_DAILY_LIMIT_REACHED',
          tierRestricted: true,
          quota: buildQuotaPayload(policy, usedToday),
        },
        { status: 403, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      );
    }

    const rawTarget = Number(body.targetOdds);
    if (
      !Number.isFinite(rawTarget) ||
      rawTarget < SLIP_BUILDER_GLOBAL_BOUNDS.minTargetOdds ||
      rawTarget > SLIP_BUILDER_GLOBAL_BOUNDS.maxTargetOdds
    ) {
      return NextResponse.json(
        {
          error: `Enter target odds between ${SLIP_BUILDER_GLOBAL_BOUNDS.minTargetOdds.toFixed(
            1
          )} and ${SLIP_BUILDER_GLOBAL_BOUNDS.maxTargetOdds}.`,
          code: 'INVALID_TARGET_ODDS',
        },
        { status: 400, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      );
    }

    if (!policy.isAdmin && rawTarget > policy.maxTargetOdds + 1e-6) {
      return NextResponse.json(
        {
          error: `Your plan supports targets up to ${policy.maxTargetOdds} odds. Upgrade to build higher-target slips.`,
          code: 'TIER_MAX_TARGET_EXCEEDED',
          tierRestricted: true,
          quota: buildQuotaPayload(policy, usedToday),
        },
        { status: 403, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      );
    }

    const riskLevel: SlipRiskLevel = normalizeSlipRiskLevel(body.riskLevel ?? body.style);
    if (!policy.isAdmin && riskLevel === 'bold' && !policy.allowBold) {
      return NextResponse.json(
        {
          error: 'Risky mode is available on Pro and Premium plans.',
          code: 'TIER_RISK_LEVEL_LOCKED',
          tierRestricted: true,
          quota: buildQuotaPayload(policy, usedToday),
        },
        { status: 403, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      );
    }

    if (!policy.isAdmin && sport === 'all' && !policy.allowMultiSport) {
      return NextResponse.json(
        {
          error: 'Multi-sport slips are available on Pro and Premium plans.',
          code: 'TIER_MULTISPORT_LOCKED',
          tierRestricted: true,
          quota: buildQuotaPayload(policy, usedToday),
        },
        { status: 403, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      );
    }

    const initialDay = normalizeDayFilter(body.day);
    const oddsBasis = normalizeOddsBasis(body.oddsBasis);
    const minTier = normalizeMinTier(body.minTier);
    const selectionMode = normalizeSelectionMode(body.selectionMode);
    const competitionIds = Array.isArray(body.competitionIds)
      ? body.competitionIds.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
      : Array.isArray(body.leagues)
      ? body.leagues.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
      : [];
    const markets = Array.isArray(body.markets)
      ? body.markets.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
      : [];

    const exactLegs =
      typeof body.exactLegs === 'number' &&
      Number.isFinite(body.exactLegs) &&
      body.exactLegs >= 1
        ? Math.min(SLIP_BUILDER_GLOBAL_BOUNDS.maxLegs, Math.round(body.exactLegs))
        : null;
    const requestedMaxLegs =
      exactLegs ??
      Math.max(
        SLIP_BUILDER_GLOBAL_BOUNDS.minLegs,
        Math.min(
          SLIP_BUILDER_GLOBAL_BOUNDS.maxLegs,
          Math.round(
            Number(body.maxLegs) || getMaxLegsForTargetOdds(rawTarget, undefined, riskLevel)
          )
        )
      );
    const includeLowerTier = Boolean(body.includeLowerTier);

    const buildDeadlineMs = startTime + 18_000;
    const nowIso = new Date(startTime).toISOString();

    let activeDay: SlipDayFilter = initialDay;
    let dayAutoExpandedFrom: SlipDayFilter | null = null;

    const candidatesStartedAt = Date.now();
    let candidateOut = await loadAndBuildSlipCandidates({
      day: activeDay,
      sport,
      competitionIds,
      markets,
      oddsBasis,
      bestPriceComparison: policy.bestPriceComparison,
      maxPriceAgeMinutes: SLIP_BUILDER_GLOBAL_BOUNDS.maxPriceAgeMinutes,
      candidateDeadlineMs: Math.min(buildDeadlineMs - 4_000, startTime + 7_500),
    });

    const candidatesDoneAt = Date.now();
    const abPairs = await listSlipAbPairRows(500).catch(() => []);
    const abDoneAt = Date.now();
    const abComparison = evaluateSlipAbComparison(abPairs);
    const provenGate = getGateStatusForTargetOdds(rawTarget, abComparison);
    // The Builder searches all qualified markets for the best hit chance at the target odds.
    // It is the default. Users can switch to Fixtures headline picks only ('fixtures' mode).
    // 'passesGate' stays an honest statement of whether the A/B data proves it better.
    const effectiveSelectionScope = selectionMode === 'fixtures' ? 'fixtures_only' : 'builder';
    const abGate = {
      ...provenGate,
      servedVariant: (effectiveSelectionScope === 'builder' ? 'builder' : 'control') as
        | 'builder'
        | 'control',
      statusLabel: provenGate.passesGate ? 'Default (proven)' : 'Not yet proven better',
    };

    let searchResult = searchSlipsWithStats(candidateOut.candidates, {
      targetOdds: rawTarget,
      maxLegs: requestedMaxLegs,
      exactLegs,
      includeLowerTier,
      style: riskLevel,
      riskLevel,
      minTier,
      nowIso,
      selectionScope: effectiveSelectionScope,
      filterValidationRequest: {
        day: activeDay,
        sport,
        competitionIds,
        markets,
        oddsBasis,
        minTier,
        riskLevel,
        maxPriceAgeMinutes: SLIP_BUILDER_GLOBAL_BOUNDS.maxPriceAgeMinutes,
      },
      maxResults: 5,
      timeBudgetMs: Math.max(3_000, Math.min(7_000, buildDeadlineMs - Date.now())),
    });

    // Auto-expand Today -> Next 3 days if target cannot be reached and time allows
    if (
      activeDay === 'today' &&
      rawTarget >= 5 &&
      (searchResult.cannotReachTarget || searchResult.slips.length === 0) &&
      Date.now() < buildDeadlineMs - 3_500
    ) {
      const expandedOut = await loadAndBuildSlipCandidates({
        day: 'next_3_days',
        sport,
        competitionIds,
        markets,
        oddsBasis,
        bestPriceComparison: policy.bestPriceComparison,
        maxPriceAgeMinutes: SLIP_BUILDER_GLOBAL_BOUNDS.maxPriceAgeMinutes,
        candidateDeadlineMs: buildDeadlineMs - 2_500,
      });
      if (expandedOut.candidates.length > candidateOut.candidates.length) {
        const expandedSearch = searchSlipsWithStats(expandedOut.candidates, {
          targetOdds: rawTarget,
          maxLegs: requestedMaxLegs,
          exactLegs,
          includeLowerTier,
          style: riskLevel,
          riskLevel,
          minTier,
          nowIso,
          selectionScope: effectiveSelectionScope,
          filterValidationRequest: {
            day: 'next_3_days',
            sport,
            competitionIds,
            markets,
            oddsBasis,
            minTier,
            riskLevel,
            maxPriceAgeMinutes: SLIP_BUILDER_GLOBAL_BOUNDS.maxPriceAgeMinutes,
          },
          timeBudgetMs: Math.max(2_500, Math.min(5_000, buildDeadlineMs - Date.now())),
        });
        if (expandedSearch.slips.length > 0 || !expandedSearch.cannotReachTarget) {
          candidateOut = expandedOut;
          searchResult = expandedSearch;
          dayAutoExpandedFrom = 'today';
          activeDay = 'next_3_days';
        }
      }
    }

    const searchDoneAt = Date.now();
    const updatedUsedToday = policy.isAdmin
      ? usedToday
      : await incrementSlipBuildUsageToday(auth.session.user.id, dateIso).catch(() => usedToday + 1);

    const eligibleAfterRiskAndTier = searchResult.eligibleLegs;
    const realPricedMatches = new Set(
      candidateOut.candidates
        .filter((c) => c.oddsBasis !== 'model_fair' && c.bookmakerName && !/fair/i.test(c.bookmakerName))
        .map((c) => c.matchId)
    ).size;
    const qualifiedMatches = new Set(candidateOut.candidates.map((c) => c.matchId)).size;

    const emptyMessage =
      searchResult.slips.length === 0
        ? cleanDisplayText(
            searchResult.maxReachableMessage ||
              (candidateOut.diagnostics.fixturesScanned === 0
                ? 'No upcoming fixtures found for the selected window. Sync may be behind.'
                : eligibleAfterRiskAndTier === 0
                ? 'No eligible legs passed the evidence and confidence filters for this window.'
                : `No combination reached ${rawTarget.toFixed(2)} odds with the selected filters.`)
          )
        : null;

    // Spread users across equally strong slips (within 2 points of the best). Same user and day
    // gives a stable choice; each rebuild that day rotates to the next near-equal slip.
    const variedSlips = diversifySlips(searchResult.slips, {
      seed: `${auth.session.user.id}:${dateIso}:${rawTarget}:${riskLevel}`,
      rotation: usedToday,
    });

    const cappedSlips = applyFreeTierCapToSlips(
      variedSlips,
      auth.session.effectiveTier,
      { isAdmin: Boolean(auth.session.isAdmin) }
    );
    const unlockedMatchIds = new Set<string>();
    for (const s of cappedSlips.slips) {
      if (s.predictionLocked || !Array.isArray(s.legs)) continue;
      for (const leg of s.legs) {
        if (leg?.matchId) unlockedMatchIds.add(String(leg.matchId));
      }
    }
    const safeVariantSlips = (searchResult.variantSlips || []).map((v: any) => {
      if (!policy.capByVisibleFormula || !v?.slip) return v;
      if (cappedSlips.unlockedIds.has(String(v.slip.slipId || ''))) {
        return { ...v, slip: { ...v.slip, predictionLocked: false } };
      }
      return { ...v, slip: redactLockedSlip(v.slip) };
    });
    const safeBestByLegCount = (searchResult.bestByLegCount || []).map((opt: any) => {
      if (!policy.capByVisibleFormula || !opt?.slip) return opt;
      if (cappedSlips.unlockedIds.has(String(opt.slip.slipId || ''))) {
        return { ...opt, slip: { ...opt.slip, predictionLocked: false } };
      }
      return { ...opt, slip: redactLockedSlip(opt.slip) };
    });
    const safeFixtureAlternatives = policy.capByVisibleFormula
      ? redactSlipAlternativesForFree(
          buildFixtureAlternativesMap(candidateOut.candidates),
          unlockedMatchIds
        )
      : buildFixtureAlternativesMap(candidateOut.candidates);

    const response: SlipBuildResponse = {
      ok: true,
      request: {
        targetOdds: rawTarget,
        day: activeDay,
        sport,
        competitionIds,
        markets,
        maxLegs: requestedMaxLegs,
        exactLegs,
        includeLowerTier,
        style: riskLevel,
        riskLevel,
        minTier,
        oddsBasis,
        selectionMode,
      },
      quota: buildQuotaPayload(policy, updatedUsedToday),
      freeVisibleLimit: cappedSlips.visibleLimit,
      freeTotalGames: policy.capByVisibleFormula ? cappedSlips.totalCount : null,
      lockedCount: cappedSlips.lockedCount,
      slips: cappedSlips.slips as any,
      slip: (cappedSlips.slips[0] ?? null) as any,
      variantSlips: safeVariantSlips,
      variants: safeVariantSlips,
      bestByLegCount: safeBestByLegCount,
      bandTradeoffText: searchResult.bandTradeoffText ?? null,
      cannotReachTarget: searchResult.cannotReachTarget,
      dayAutoExpandedFrom,
      abComparison,
      abGate,
      fixtureAlternatives: safeFixtureAlternatives,
      emptyMessage,
      diagnostics: {
        ...candidateOut.diagnostics,
        candidateLegs: candidateOut.candidates.length,
        qualifiedMatches,
        realPricedMatches,
        eligibleAfterRiskAndTier,
        eligibleMatches: searchResult.eligibleMatches,
        rejectedByRiskOrTier: searchResult.rejectedByRiskOrTier,
        combinationsInBand: searchResult.combinationsInBand,
        maxReachableOdds: searchResult.maxReachableOdds,
        maxReachableLegs: searchResult.maxReachableLegs,
        maxReachableMessage: searchResult.maxReachableMessage,
        timedOut: Boolean(searchResult.timedOut),
        elapsedMs: Date.now() - startTime,
        phaseMs: {
          beforeCandidates: candidatesStartedAt - startTime,
          candidates: candidatesDoneAt - candidatesStartedAt,
          abLookup: abDoneAt - candidatesDoneAt,
          search: searchDoneAt - abDoneAt,
          total: Date.now() - startTime,
        },
      },
    };

    const durationMs = Date.now() - startTime;
    void logApiResponseTime({
      route: '/api/v1/slips/build',
      method: 'POST',
      statusCode: 200,
      durationMs,
      rowCount: searchResult.slips.length,
      sport,
      meta: {
        targetOdds: rawTarget,
        day: activeDay,
        candidates: candidateOut.candidates.length,
        eligibleLegs: eligibleAfterRiskAndTier,
        timedOut: Boolean(searchResult.timedOut),
      },
    });

    return NextResponse.json(response, {
      status: 200,
      headers: { 'Cache-Control': 'no-store, max-age=0' },
    });
  } catch (err) {
    const safeMsg = sanitizeServerErrorMessage(err, 'Unexpected error while building slips.');
    console.error('[api/v1/slips/build POST] error:', safeMsg);
    void logApiResponseTime({
      route: '/api/v1/slips/build',
      method: 'POST',
      statusCode: 500,
      durationMs: Date.now() - startTime,
      rowCount: 0,
      sport,
      meta: { error: safeMsg },
    });
    return NextResponse.json(
      {
        error: 'Something went wrong on our side, try again',
        code: 'SLIP_BUILD_ERROR',
      },
      { status: 500, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  }
}
