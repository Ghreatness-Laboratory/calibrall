import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/supabase/serverAuth';
import { serverCache } from '@/lib/cache/serverCache';
import {
  formatTargetOddsCeilingText,
  getMaxLegsForTargetOdds,
  getSlipBuilderTierPolicy,
  getTargetOddsCeilingPct,
  normalizeSlipRiskLevel,
  SLIP_BUILDER_GLOBAL_BOUNDS,
  SLIP_RISK_RULES,
  type AccountTierId,
  type SlipRiskLevel,
} from '@/lib/tiers';
import {
  getSlipBuildUsageToday,
  incrementSlipBuildUsageToday,
} from '@/lib/slips/storage';
import { loadAndBuildSlipCandidates } from '@/lib/slips/candidateBuilder';
import {
  buildDailyBestFromCandidates,
  loadAndBuildDailyBest,
} from '@/lib/slips/dailyBest';
import { searchSlipsWithStats } from '@/lib/slips/slipSearch';
import { getSlipCalibrationTable } from '@/lib/slips/slipCalibration';
import {
  ensureDailyBestListSaved,
  getDailySlipRecordSummary,
  getSlipAbComparisonSummary,
  saveBand150SlipsToRecord,
} from '@/lib/slips/dailySlipRecord';
import { getGateStatusForTargetOdds } from '@/lib/slips/slipAbEvaluation';
import { getProviderSyncState, recordProviderCall } from '@/lib/data/providerCallLogger';
import { logApiResponseTime } from '@/lib/data/apiResponseLogger';
import { cleanDisplayText } from '@/lib/utils/formatText';
import {
  SLIP_MARKET_OPTIONS,
  type SlipApiErrorCode,
  type SlipBuildRequest,
  type SlipBuildResponse,
  type SlipCandidateLeg,
  type SlipDayFilter,
  type SlipMarketGroupKey,
  type SlipMinTierFilter,
  type SlipModeExpectationSummary,
  type SlipOddsBasis,
  type SlipSelectionMode,
  type SlipSportFilter,
} from '@/lib/slips/types';
import {
  formatTargetRangeMessage,
  parseTargetOddsInput,
} from '@/lib/slips/targetOddsInput';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const maxDuration = 55;

const ALLOWED_MARKET_KEYS = new Set<SlipMarketGroupKey>(SLIP_MARKET_OPTIONS.map((m) => m.key));
const ROUTE_TIME_BUDGET_MS = 8_000;
const CANDIDATE_BUDGET_MS = 1_200;
const SEARCH_BUDGET_MS = 650;
const SLIP_BUILD_CACHE_TTL_SEC = 600;

class SlipBuildTimeoutError extends Error {
  constructor(message = 'Slip build timed out') {
    super(message);
    this.name = 'SlipBuildTimeoutError';
  }
}

function formatLastUpdatedHHMM(isoString: string | null | undefined): string {
  if (!isoString) return 'unknown';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return 'unknown';
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

function buildQuotaSummary(params: {
  effectiveTier: AccountTierId;
  isAdmin: boolean;
  buildsUsedToday: number;
}) {
  const policy = getSlipBuilderTierPolicy(params.effectiveTier, params.isAdmin);
  const used = params.isAdmin ? 0 : Math.max(0, params.buildsUsedToday);
  const remaining =
    policy.dailyBuildLimit === null ? null : Math.max(0, policy.dailyBuildLimit - used);

  return {
    policy,
    quota: {
      tier: policy.tier,
      isAdmin: params.isAdmin,
      dailyBuildLimit: policy.dailyBuildLimit,
      buildsUsedToday: used,
      buildsRemainingToday: remaining,
      maxTargetOdds: policy.maxTargetOdds,
      allowedStyles: policy.allowedStyles,
      bestPriceComparison: policy.bestPriceComparison,
    },
  };
}

function normalizeBuildRequest(rawBody: any): SlipBuildRequest {
  const bandId: '1.50_to_1.55' | '1.55_to_1.60' | null =
    rawBody?.bandId === '1.50_to_1.55'
      ? '1.50_to_1.55'
      : rawBody?.bandId === '1.55_to_1.60'
      ? '1.55_to_1.60'
      : null;
  const isLowBand = bandId === '1.50_to_1.55' || bandId === '1.55_to_1.60';
  const rawTarget = parseTargetOddsInput(rawBody?.targetOdds);
  const targetOdds =
    bandId === '1.50_to_1.55'
      ? 1.53
      : bandId === '1.55_to_1.60'
      ? 1.58
      : Number.isFinite(rawTarget)
      ? Math.max(
          SLIP_BUILDER_GLOBAL_BOUNDS.minTargetOdds,
          Math.min(SLIP_BUILDER_GLOBAL_BOUNDS.maxTargetOdds, rawTarget)
        )
      : 2.0;

  const day: SlipDayFilter = rawBody?.day === 'tomorrow' ? 'tomorrow' : 'today';
  const sport: SlipSportFilter =
    rawBody?.sport === 'basketball'
      ? 'basketball'
      : rawBody?.sport === 'all'
      ? 'all'
      : 'football';

  const competitionIds = Array.isArray(rawBody?.competitionIds)
    ? rawBody.competitionIds
        .map((id: unknown) => String(id || '').trim())
        .filter((id: string) => Boolean(id) && id.toLowerCase() !== 'all')
    : [];

  const markets = Array.isArray(rawBody?.markets)
    ? rawBody.markets
        .map((m: unknown) => String(m || '').trim() as SlipMarketGroupKey)
        .filter((m: SlipMarketGroupKey) => ALLOWED_MARKET_KEYS.has(m))
    : [];

  const riskLevel = normalizeSlipRiskLevel(rawBody?.riskLevel ?? rawBody?.style);
  const style = rawBody?.style === 'safest' && riskLevel === 'safe' ? 'safest' : riskLevel;

  const rawMaxLegs = Number(rawBody?.maxLegs);
  const maxLegs = isLowBand
    ? Number.isFinite(rawMaxLegs)
      ? Math.max(1, Math.min(3, Math.round(rawMaxLegs)))
      : 3
    : Number.isFinite(rawMaxLegs)
    ? Math.max(
        SLIP_BUILDER_GLOBAL_BOUNDS.minLegs,
        Math.min(SLIP_BUILDER_GLOBAL_BOUNDS.maxLegs, Math.round(rawMaxLegs))
      )
    : getMaxLegsForTargetOdds(targetOdds, undefined, riskLevel);

  const minTier: SlipMinTierFilter = rawBody?.minTier === 'HIGH' ? 'HIGH' : 'MEDIUM';
  const oddsBasis: SlipOddsBasis =
    rawBody?.oddsBasis === 'model_fair' ? 'model_fair' : 'real';
  const selectionMode: SlipSelectionMode =
    rawBody?.selectionMode === 'builder'
      ? 'builder'
      : rawBody?.selectionMode === 'fixtures'
      ? 'fixtures'
      : 'auto';

  return {
    targetOdds: Math.round(targetOdds * 100) / 100,
    bandId,
    day,
    sport,
    competitionIds,
    markets,
    maxLegs,
    style,
    riskLevel,
    minTier,
    oddsBasis,
    selectionMode,
    maxPriceAgeMinutes: SLIP_BUILDER_GLOBAL_BOUNDS.maxPriceAgeMinutes,
  };
}

async function resolveLatestObservedAt(candidateObservedAt?: string | null): Promise<string | null> {
  if (candidateObservedAt) return candidateObservedAt;
  try {
    const oddsState = await getProviderSyncState('provider:the-odds-api');
    return oddsState?.lastSuccessAt || oddsState?.lastAttemptAt || null;
  } catch {
    return null;
  }
}

export async function GET(request: Request) {
  const auth = await requireApiUser(request);
  if (!auth.authorized) {
    return auth.errorResponse;
  }

  const url = new URL(request.url);
  const rawN = Number(url.searchParams.get('dailyBestN'));
  const requestedN = Number.isFinite(rawN) && rawN > 0 ? Math.round(rawN) : null;
  const sportParam = url.searchParams.get('sport');
  const sport: SlipSportFilter =
    sportParam === 'basketball'
      ? 'basketball'
      : sportParam === 'football'
      ? 'football'
      : 'all';

  const nowMs = Date.now();
  const todayIso = new Date(nowMs).toISOString().slice(0, 10);
  const [usedToday, abComparison, dailyBestOut] = await Promise.all([
    auth.session.isAdmin ? Promise.resolve(0) : getSlipBuildUsageToday(auth.session.user.id, todayIso),
    getSlipAbComparisonSummary(),
    loadAndBuildDailyBest({ requestedN, sport, nowMs }).catch(() => null),
  ]);

  let dailyBest = dailyBestOut?.dailyBest;
  if (dailyBest && dailyBest.picks.length > 0 && dailyBestOut) {
    try {
      const savedId = await ensureDailyBestListSaved({
        dailyBest,
        candidates: dailyBestOut.candidates,
        now: new Date(nowMs),
      });
      if (savedId) {
        dailyBest = {
          ...dailyBest,
          savedRecordId: savedId,
          savedToRecord: true,
        };
      }
    } catch {
      // Non-fatal
    }
  }

  const recordSummary = await getDailySlipRecordSummary().catch(() => null);
  const { quota } = buildQuotaSummary({
    effectiveTier: auth.session.effectiveTier,
    isAdmin: auth.session.isAdmin,
    buildsUsedToday: usedToday,
  });

  return NextResponse.json(
    {
      quota,
      abComparison,
      dailyBest,
      bandRecords: recordSummary?.bandRecords ?? [],
    },
    { headers: { 'Cache-Control': 'no-store, max-age=0' } }
  );
}

export async function POST(request: Request) {
  const t0 = Date.now();
  const auth = await requireApiUser(request);
  if (!auth.authorized) {
    return auth.errorResponse;
  }

  const { session } = auth;
  const isAdmin = Boolean(session.isAdmin);
  const todayIso = new Date(t0).toISOString().slice(0, 10);

  let rawBody: any = {};
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: 'Something went wrong on our side, try again', code: 'SERVER_ERROR' },
      { status: 400, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  }

  const explicitTargetProvided =
    rawBody?.targetOdds !== undefined &&
    rawBody?.targetOdds !== null &&
    String(rawBody.targetOdds).trim() !== '';
  const hasExplicitLowBand =
    rawBody?.bandId === '1.50_to_1.55' || rawBody?.bandId === '1.55_to_1.60';
  if (explicitTargetProvided && !hasExplicitLowBand) {
    const parsedExplicitTarget = parseTargetOddsInput(rawBody.targetOdds);
    if (
      !Number.isFinite(parsedExplicitTarget) ||
      parsedExplicitTarget < SLIP_BUILDER_GLOBAL_BOUNDS.minTargetOdds ||
      parsedExplicitTarget > SLIP_BUILDER_GLOBAL_BOUNDS.maxTargetOdds
    ) {
      return NextResponse.json(
        { error: formatTargetRangeMessage(), code: 'SERVER_ERROR' },
        { status: 400, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      );
    }
  }

  const req = normalizeBuildRequest(rawBody);
  const usedToday = isAdmin ? 0 : await getSlipBuildUsageToday(session.user.id, todayIso);
  const { policy, quota } = buildQuotaSummary({
    effectiveTier: session.effectiveTier,
    isAdmin,
    buildsUsedToday: usedToday,
  });

  // Tier restrictions apply ONLY to non-admin accounts
  if (!isAdmin) {
    if (policy.dailyBuildLimit !== null && usedToday >= policy.dailyBuildLimit) {
      return NextResponse.json(
        {
          error: `Daily limit of ${policy.dailyBuildLimit} slip ${
            policy.dailyBuildLimit === 1 ? 'build' : 'builds'
          } reached on your plan.`,
          code: 'TIER_DAILY_LIMIT_REACHED' satisfies SlipApiErrorCode,
          tierRestricted: true,
          quota,
        },
        { status: 403, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      );
    }

    if (req.targetOdds > policy.maxTargetOdds + 1e-6) {
      return NextResponse.json(
        {
          error: `Your plan supports targets up to ${policy.maxTargetOdds.toLocaleString('en-US')} odds.`,
          code: 'TIER_TARGET_RESTRICTED' satisfies SlipApiErrorCode,
          tierRestricted: true,
          quota,
        },
        { status: 403, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      );
    }

    if (!policy.allowedStyles.includes(req.riskLevel)) {
      return NextResponse.json(
        {
          error: `${SLIP_RISK_RULES[req.riskLevel].label} risk slips require a higher plan.`,
          code: 'TIER_STYLE_RESTRICTED' satisfies SlipApiErrorCode,
          tierRestricted: true,
          quota,
        },
        { status: 403, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      );
    }
  }

  const abComparison = await getSlipAbComparisonSummary(new Date(t0));
  const abGate = getGateStatusForTargetOdds(req.targetOdds, abComparison);
  const desiredVariant: 'builder' | 'control' =
    req.selectionMode === 'builder'
      ? 'builder'
      : req.selectionMode === 'fixtures'
      ? 'control'
      : abGate.servedVariant;

  const reqHash = crypto
    .createHash('sha256')
    .update(
      JSON.stringify({
        req: {
          ...req,
          competitionIds: [...req.competitionIds].sort(),
          markets: [...req.markets].sort(),
        },
        bestPriceComparison: policy.bestPriceComparison,
        desiredVariant,
      }),
      'utf8'
    )
    .digest('hex');
  const buildCacheKey = `slip_build_res:v8:${reqHash}`;
  const cachedResponse = await serverCache.get<SlipBuildResponse>(buildCacheKey);
  if (cachedResponse) {
    let nextUsedToday = usedToday;
    if (!isAdmin && Array.isArray(cachedResponse.slips) && cachedResponse.slips.length > 0) {
      nextUsedToday = await incrementSlipBuildUsageToday(session.user.id, todayIso);
    }
    const bookableSlips = Array.isArray(cachedResponse.slips)
      ? cachedResponse.slips.filter((s) => s.isBookable && !s.includesModelFairOdds)
      : [];
    if (req.bandId === '1.50_to_1.55' && bookableSlips.length > 0) {
      await saveBand150SlipsToRecord(bookableSlips, new Date(t0)).catch(() => {});
    }
    const bandRecords = (await getDailySlipRecordSummary().catch(() => null))?.bandRecords ?? cachedResponse.bandRecords ?? [];
    const { quota: updatedQuota } = buildQuotaSummary({
      effectiveTier: session.effectiveTier,
      isAdmin,
      buildsUsedToday: nextUsedToday,
    });
    return NextResponse.json(
      {
        ...cachedResponse,
        bandRecords,
        diagnostics: {
          ...cachedResponse.diagnostics,
          searchDurationMs: 0,
          cacheHit: true,
        },
        quota: updatedQuota,
        generatedAt: new Date(t0).toISOString(),
      },
      {
        status: 200,
        headers: { 'Cache-Control': 'no-store, max-age=0' },
      }
    );
  }

  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
  const isBand150 = req.bandId === '1.50_to_1.55';
  const isBand155 = req.bandId === '1.55_to_1.60';
  const isLowBand = isBand150 || isBand155;

  try {
    const buildWork = async () => {
      const nowMs = Date.now();
      const candOut = await loadAndBuildSlipCandidates({
        day: req.day,
        sport: req.sport,
        competitionIds: req.competitionIds,
        markets: req.markets,
        oddsBasis: req.oddsBasis,
        bestPriceComparison: policy.bestPriceComparison,
        maxPriceAgeMinutes: req.maxPriceAgeMinutes,
        nowMs,
        candidateDeadlineMs: t0 + CANDIDATE_BUDGET_MS,
      });

      const calibrationTable = getSlipCalibrationTable();
      const searchStartMs = Date.now();
      const remainingBeforeRouteTimeout = Math.max(2_000, t0 + ROUTE_TIME_BUDGET_MS - searchStartMs - 1_500);
      const searchBudgetMs = Math.min(SEARCH_BUDGET_MS, remainingBeforeRouteTimeout);

      const filterValidationRequest = {
        day: req.day,
        sport: req.sport,
        competitionIds: req.competitionIds,
        markets: req.markets,
        oddsBasis: req.oddsBasis,
        minTier: req.minTier,
        riskLevel: req.riskLevel,
        maxPriceAgeMinutes: req.maxPriceAgeMinutes,
      };

      const builderSearchResult = searchSlipsWithStats(candOut.candidates, {
        targetOdds: req.targetOdds,
        bandId: req.bandId,
        minLegs: 1,
        maxLegs: isLowBand ? Math.min(3, req.maxLegs) : req.maxLegs,
        minCombinedOdds: isBand150 ? 1.50 : isBand155 ? 1.55 : undefined,
        maxCombinedOdds: isBand150 ? 1.55 : isBand155 ? 1.60 : undefined,
        style: req.style,
        riskLevel: req.riskLevel,
        minTier: req.minTier,
        oddsBasis: req.oddsBasis,
        maxResults: 3,
        nowIso: new Date(nowMs).toISOString(),
        calibrationRows: calibrationTable.byLegCount,
        allowClosestFallback: true,
        selectionScope: 'builder',
        filterValidationRequest,
        timeBudgetMs: Math.min(480, searchBudgetMs),
      });

      const controlSearchResult =
        desiredVariant === 'control'
          ? searchSlipsWithStats(candOut.candidates, {
              targetOdds: req.targetOdds,
              bandId: req.bandId,
              minLegs: 1,
              maxLegs: isLowBand ? Math.min(3, req.maxLegs) : req.maxLegs,
              minCombinedOdds: isBand150 ? 1.50 : isBand155 ? 1.55 : undefined,
              maxCombinedOdds: isBand150 ? 1.55 : isBand155 ? 1.60 : undefined,
              style: req.style,
              riskLevel: req.riskLevel,
              minTier: req.minTier,
              oddsBasis: req.oddsBasis,
              maxResults: 3,
              nowIso: new Date(nowMs).toISOString(),
              calibrationRows: calibrationTable.byLegCount,
              allowClosestFallback: true,
              selectionScope: 'fixtures_only',
              filterValidationRequest,
              timeBudgetMs: 260,
            })
          : {
              ...builderSearchResult,
              slips: [],
              variantSlips: [],
            };

      const useBuilderAsServed =
        desiredVariant === 'builder' ||
        controlSearchResult.slips.length === 0 ||
        (builderSearchResult.slips.length > 0 && req.markets.length > 0);
      const searchResult = useBuilderAsServed ? builderSearchResult : controlSearchResult;
      const actualServedVariant: 'builder' | 'control' = useBuilderAsServed ? 'builder' : 'control';

      // Compute honest per-mode expectations across Safe, Balanced, and Risky
      const ceilingPct = Math.round(getTargetOddsCeilingPct(req.targetOdds) * 10) / 10;
      const ceilingText = cleanDisplayText(formatTargetOddsCeilingText(req.targetOdds));
      const expectationScope = actualServedVariant === 'builder' ? 'builder' : 'fixtures_only';

      const modeExpectations: SlipModeExpectationSummary[] = isLowBand
        ? []
        : (['safe', 'balanced', 'bold'] as SlipRiskLevel[]).map((rl) => {
            const rule = SLIP_RISK_RULES[rl];
            const modeMaxLegs = getMaxLegsForTargetOdds(req.targetOdds, undefined, rl);
            if (candOut.candidates.length === 0) {
              return {
                riskLevel: rl,
                label: rule.label,
                minLegProbPct: Math.round(rule.minCalibratedProbability * 100),
                maxLegs: modeMaxLegs,
                ceilingPct,
                ceilingText,
                predictedHitChancePct: null,
                reachableInBand: false,
              };
            }
            if (rl === req.riskLevel) {
              return {
                riskLevel: rl,
                label: rule.label,
                minLegProbPct: Math.round(rule.minCalibratedProbability * 100),
                maxLegs: req.maxLegs,
                ceilingPct,
                ceilingText,
                predictedHitChancePct: searchResult.slips[0]?.estimatedHitChancePct ?? null,
                reachableInBand:
                  searchResult.slips.length > 0 && !searchResult.usedClosestFallback,
              };
            }
            if (Date.now() - t0 >= 1_350) {
              return {
                riskLevel: rl,
                label: rule.label,
                minLegProbPct: Math.round(rule.minCalibratedProbability * 100),
                maxLegs: modeMaxLegs,
                ceilingPct,
                ceilingText,
                predictedHitChancePct: null,
                reachableInBand: false,
              };
            }
            const quickOut = searchSlipsWithStats(candOut.candidates, {
              targetOdds: req.targetOdds,
              maxLegs: modeMaxLegs,
              style: rl,
              riskLevel: rl,
              minTier: req.minTier,
              oddsBasis: req.oddsBasis,
              maxResults: 1,
              nowIso: new Date(nowMs).toISOString(),
              calibrationRows: calibrationTable.byLegCount,
              allowClosestFallback: false,
              selectionScope: expectationScope,
              filterValidationRequest: { ...filterValidationRequest, riskLevel: rl },
              timeBudgetMs: 120,
            });
            return {
              riskLevel: rl,
              label: rule.label,
              minLegProbPct: Math.round(rule.minCalibratedProbability * 100),
              maxLegs: modeMaxLegs,
              ceilingPct,
              ceilingText,
              predictedHitChancePct: quickOut.slips[0]?.estimatedHitChancePct ?? null,
              reachableInBand: quickOut.slips.length > 0,
            };
          });

      return {
        nowMs,
        candOut,
        calibrationTable,
        searchStartMs,
        searchResult,
        actualServedVariant,
        modeExpectations,
      };
    };

    const routeTimeoutPromise = new Promise<never>((_, reject) => {
      timeoutHandle = setTimeout(() => reject(new SlipBuildTimeoutError()), ROUTE_TIME_BUDGET_MS);
    });

    const {
      nowMs,
      candOut,
      calibrationTable,
      searchStartMs,
      searchResult,
      actualServedVariant,
      modeExpectations,
    } = await Promise.race([buildWork(), routeTimeoutPromise]);
    if (timeoutHandle) clearTimeout(timeoutHandle);

    const totalDurationMs = Math.max(0, Date.now() - t0);
    const searchDurationMs = Math.max(0, Date.now() - searchStartMs);

    if (searchResult.timedOut && searchResult.slips.length === 0) {
      await recordProviderCall({
        timestamp: new Date().toISOString(),
        provider: 'slip_builder',
        endpoint: '/api/v1/slips/build',
        method: 'POST',
        statusCode: 504,
        ok: false,
        latencyMs: totalDurationMs,
        syncMode: `${req.day}:${req.sport}:${req.riskLevel}`,
        quotaHeaders: {},
        quotaRemaining: null,
        responseBody: 'Search time budget exceeded with 0 slips found',
        error: 'TIMEOUT: Search exceeded time budget with no candidate slip',
      });

      return NextResponse.json(
        {
          error: 'Taking too long, try a smaller target or fewer legs',
          code: 'TIMEOUT' satisfies SlipApiErrorCode,
        },
        { status: 504, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      );
    }

    const latestObservedIso = await resolveLatestObservedAt(candOut.diagnostics.latestOddsObservedAt);
    const lastUpdatedHHMM = formatLastUpdatedHHMM(latestObservedIso);
    const riskRule = SLIP_RISK_RULES[req.riskLevel];
    const riskLabelLower = riskRule.label.toLowerCase();
    const minProbPct = Math.round(riskRule.minCalibratedProbability * 100);
    const targetFormatted = req.targetOdds.toFixed(2);
    const dayText = req.day === 'tomorrow' ? 'tomorrow' : 'today';

    let finalSlips = searchResult.slips;
    let emptyMessage: string | null = null;
    let noticeMessage: string | null = null;
    let errorCode: SlipApiErrorCode | null = null;
    let emptyReasonCode = candOut.diagnostics.emptyReasonCode ?? null;
    let canSuggestModelFair = false;

    if (isBand150 && finalSlips.length > 0) {
      const bookableSlips = finalSlips.filter((s) => s.isBookable && !s.includesModelFairOdds);
      if (bookableSlips.length > 0) {
        await saveBand150SlipsToRecord(bookableSlips, new Date(nowMs)).catch(() => {});
      }
    }

    if (finalSlips.length > 0 && searchResult.usedClosestFallback) {
      const closestSlip = finalSlips[0];
      noticeMessage = cleanDisplayText(
        closestSlip.closestWarningText ||
          `No ${riskLabelLower} combination (${minProbPct}%+ legs, max ${req.maxLegs} legs) reaches ${targetFormatted} ${dayText}. Closest available is shown from today's eligible picks.`
      );
      emptyMessage = null;
    } else if (finalSlips.length === 0) {
      errorCode = 'NO_VALID_COMBINATION';
      if ((candOut.diagnostics.upcomingFixtures ?? 0) === 0) {
        emptyReasonCode = 'NO_UPCOMING_GAMES';
        emptyMessage =
          req.day === 'today'
            ? "Not available: all of today's matches have started or finished."
            : 'Not available: no scheduled matches tomorrow.';
      } else if ((candOut.diagnostics.qualifiedMatches ?? 0) === 0) {
        emptyReasonCode = 'NO_QUALIFIED_MATCHES';
        emptyMessage = cleanDisplayText(
          `Not available: no matches passed pre-kickoff quality or active market filters ${dayText}.`
        );
      } else {
        emptyReasonCode = 'FEWER_THAN_TWO_ELIGIBLE';
        emptyMessage = cleanDisplayText(
          `Not available: no eligible picks met the ${riskRule.label} tier/probability filter ${dayText}.`
        );
      }
      canSuggestModelFair = false;
    }

    // Build fixtureAlternatives lookup for Make it safer / Push odds up buttons
    const variantSlips = isLowBand ? undefined : searchResult.variantSlips;
    const activeMatchIds = new Set<string>();
    for (const s of finalSlips) {
      for (const l of s.legs) activeMatchIds.add(l.matchId);
    }
    if (variantSlips) {
      for (const v of variantSlips) {
        if (v.slip) {
          for (const l of v.slip.legs) activeMatchIds.add(l.matchId);
        }
      }
    }
    const fixtureAlternatives: Record<string, SlipCandidateLeg[]> = {};
    for (const cand of candOut.candidates) {
      if (!activeMatchIds.has(cand.matchId)) continue;
      if (!fixtureAlternatives[cand.matchId]) {
        fixtureAlternatives[cand.matchId] = [];
      }
      fixtureAlternatives[cand.matchId].push(cand);
    }

    let nextUsedToday = usedToday;
    if (!isAdmin && finalSlips.length > 0) {
      nextUsedToday = await incrementSlipBuildUsageToday(session.user.id, todayIso);
    }
    const { quota: updatedQuota } = buildQuotaSummary({
      effectiveTier: session.effectiveTier,
      isAdmin,
      buildsUsedToday: nextUsedToday,
    });
    const bandRecords =
      (await getDailySlipRecordSummary().catch(() => null))?.bandRecords ?? [];

    let dailyBest =
      req.day === 'today' &&
      req.competitionIds.length === 0 &&
      req.markets.length === 0 &&
      req.oddsBasis === 'real'
        ? buildDailyBestFromCandidates(candOut.candidates, {
            nowMs,
            upcomingFixturesToday: candOut.diagnostics.upcomingFixtures,
          })
        : (await loadAndBuildDailyBest({ sport: req.sport, nowMs }).catch(() => null))
            ?.dailyBest;
    if (dailyBest && dailyBest.picks.length > 0 && req.day === 'today' && req.competitionIds.length === 0 && req.markets.length === 0 && req.oddsBasis === 'real') {
      try {
        const savedId = await ensureDailyBestListSaved({
          dailyBest,
          candidates: candOut.candidates,
          now: new Date(nowMs),
        });
        if (savedId) {
          dailyBest = {
            ...dailyBest,
            savedRecordId: savedId,
            savedToRecord: true,
          };
        }
      } catch {
        // Non-fatal
      }
    }

    const response: SlipBuildResponse = {
      slips: finalSlips,
      variantSlips,
      fixtureAlternatives,
      bestByLegCount: isLowBand ? undefined : searchResult.bestByLegCount,
      bandTradeoffText: isLowBand ? null : searchResult.bandTradeoffText ?? null,
      modeExpectations,
      boldCandidates: isLowBand ? [] : searchResult.boldCandidates,
      emptyMessage,
      noticeMessage,
      errorCode,
      request: req,
      diagnostics: {
        ...candOut.diagnostics,
        eligibleAfterRiskAndTier: searchResult.eligibleLegs,
        rejectedByRiskOrTier: searchResult.rejectedByRiskOrTier,
        searchDurationMs,
        combinationsInBand: searchResult.combinationsInBand,
        usedClosestFallback: searchResult.usedClosestFallback,
        maxReachableOdds: searchResult.maxReachableOdds,
        maxReachableLegs: searchResult.maxReachableLegs,
        maxReachableMessage: searchResult.maxReachableMessage,
        emptyReasonCode,
        canSuggestModelFair,
        latestOddsObservedAt: latestObservedIso,
        timedOut: Boolean(searchResult.timedOut),
        cacheHit: false,
      },
      calibrationTableSummary: {
        generatedAt: calibrationTable.generatedAt,
        totalSimulatedSlips: calibrationTable.totalSimulatedSlips,
        distinctMatchdays: calibrationTable.distinctMatchdays,
        byLegCount: calibrationTable.byLegCount,
      },
      quota: updatedQuota,
      abGate: {
        ...abGate,
        servedVariant: actualServedVariant,
        statusLabel:
          actualServedVariant === 'control' && !abGate.reverted
            ? 'Fixtures picks preview'
            : actualServedVariant === 'builder' && abGate.reverted
            ? 'Previewing Builder picks'
            : abGate.statusLabel,
      },
      abComparison,
      dailyBest,
      bandRecords,
      generatedAt: new Date(nowMs).toISOString(),
    };

    await serverCache.set(buildCacheKey, response, SLIP_BUILD_CACHE_TTL_SEC);

    if (totalDurationMs > 300) {
      void logApiResponseTime({
        route: '/api/v1/slips/build',
        method: 'POST',
        statusCode: 200,
        durationMs: totalDurationMs,
        rowCount: finalSlips.length,
        sport: req.sport,
        meta: {
          targetOdds: req.targetOdds,
          day: req.day,
          riskLevel: req.riskLevel,
          realPricedMatches: candOut.diagnostics.realPricedMatches ?? 0,
          timedOut: Boolean(searchResult.timedOut),
        },
      }).catch(() => {});
    }

    return NextResponse.json(response, {
      status: 200,
      headers: { 'Cache-Control': 'no-store, max-age=0' },
    });
  } catch (err: any) {
    if (timeoutHandle) clearTimeout(timeoutHandle);
    const latencyMs = Math.max(0, Date.now() - t0);
    const isTimeout = err instanceof SlipBuildTimeoutError;
    const statusCode = isTimeout ? 504 : 500;
    const realErrMsg = err?.message || String(err) || 'Unknown slip builder error';
    const stackSnippet =
      typeof err?.stack === 'string' ? err.stack.split('\n').slice(0, 4).join(' | ') : realErrMsg;

    await recordProviderCall({
      timestamp: new Date().toISOString(),
      provider: 'slip_builder',
      endpoint: '/api/v1/slips/build',
      method: 'POST',
      statusCode,
      ok: false,
      latencyMs,
      syncMode: `${req.day}:${req.sport}:${req.riskLevel}`,
      quotaHeaders: {},
      quotaRemaining: null,
      responseBody: realErrMsg.slice(0, 500),
      error: stackSnippet.slice(0, 500),
    });

    if (isTimeout) {
      return NextResponse.json(
        {
          error: 'Taking too long, try a smaller target or fewer legs',
          code: 'TIMEOUT' satisfies SlipApiErrorCode,
        },
        { status: 504, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      );
    }

    return NextResponse.json(
      {
        error: 'Something went wrong on our side, try again',
        code: 'SERVER_ERROR' satisfies SlipApiErrorCode,
      },
      { status: 500, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  }
}
