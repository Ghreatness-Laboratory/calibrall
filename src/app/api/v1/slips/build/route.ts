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
import { searchSlipsWithStats } from '@/lib/slips/slipSearch';
import { getSlipCalibrationTable } from '@/lib/slips/slipCalibration';
import { getSlipAbComparisonSummary, recordBuiltSlip } from '@/lib/slips/dailySlipRecord';
import { buildControlSlipForCandidatePool, getGateStatusForTargetOdds } from '@/lib/slips/slipAbEvaluation';
import { getProviderSyncState, recordProviderCall } from '@/lib/data/providerCallLogger';
import { logApiResponseTime } from '@/lib/data/apiResponseLogger';
import { cleanDisplayText } from '@/lib/utils/formatText';
import {
  SLIP_MARKET_OPTIONS,
  type SlipApiErrorCode,
  type SlipBuildRequest,
  type SlipBuildResponse,
  type SlipDayFilter,
  type SlipMarketGroupKey,
  type SlipMinTierFilter,
  type SlipModeExpectationSummary,
  type SlipOddsBasis,
  type SlipSelectionMode,
  type SlipSportFilter,
} from '@/lib/slips/types';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const maxDuration = 55;

const ALLOWED_MARKET_KEYS = new Set<SlipMarketGroupKey>(SLIP_MARKET_OPTIONS.map((m) => m.key));
const ROUTE_TIME_BUDGET_MS = 18_000;
const CANDIDATE_BUDGET_MS = 9_000;
const SEARCH_BUDGET_MS = 3_500;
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
  const rawTarget = Number(rawBody?.targetOdds);
  const targetOdds = Number.isFinite(rawTarget)
    ? Math.max(
        SLIP_BUILDER_GLOBAL_BOUNDS.minTargetOdds,
        Math.min(SLIP_BUILDER_GLOBAL_BOUNDS.maxTargetOdds, rawTarget)
      )
    : 2.0;

  const day: SlipDayFilter =
    rawBody?.day === 'tomorrow'
      ? 'tomorrow'
      : rawBody?.day === 'today_tomorrow'
      ? 'today_tomorrow'
      : 'today';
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
  const maxLegs = Number.isFinite(rawMaxLegs)
    ? Math.max(
        SLIP_BUILDER_GLOBAL_BOUNDS.minLegs,
        Math.min(SLIP_BUILDER_GLOBAL_BOUNDS.maxLegs, Math.round(rawMaxLegs))
      )
    : getMaxLegsForTargetOdds(targetOdds, undefined, riskLevel);

  const minTier: SlipMinTierFilter = rawBody?.minTier === 'HIGH' ? 'HIGH' : 'MEDIUM';
  const includeLowTier = Boolean(rawBody?.includeLowTier);
  const oddsBasis: SlipOddsBasis = rawBody?.oddsBasis === 'model_fair' ? 'model_fair' : 'real';
  const selectionMode: SlipSelectionMode =
    rawBody?.selectionMode === 'builder'
      ? 'builder'
      : rawBody?.selectionMode === 'fixtures'
      ? 'fixtures'
      : 'auto';

  return {
    targetOdds: Math.round(targetOdds * 100) / 100,
    day,
    sport,
    competitionIds,
    markets,
    maxLegs,
    style,
    riskLevel,
    minTier,
    includeLowTier,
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

  const todayIso = new Date().toISOString().slice(0, 10);
  const [usedToday, abComparison] = await Promise.all([
    auth.session.isAdmin ? Promise.resolve(0) : getSlipBuildUsageToday(auth.session.user.id, todayIso),
    getSlipAbComparisonSummary(),
  ]);
  const { quota } = buildQuotaSummary({
    effectiveTier: auth.session.effectiveTier,
    isAdmin: auth.session.isAdmin,
    buildsUsedToday: usedToday,
  });

  return NextResponse.json(
    { quota, abComparison },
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
        req,
        bestPriceComparison: policy.bestPriceComparison,
        desiredVariant,
      }),
      'utf8'
    )
    .digest('hex');
  const buildCacheKey = `slip_build_res:v4:${reqHash}`;
  const cachedResponse = await serverCache.get<SlipBuildResponse>(buildCacheKey);
  if (cachedResponse) {
    let nextUsedToday = usedToday;
    if (!isAdmin && Array.isArray(cachedResponse.slips) && cachedResponse.slips.length > 0) {
      nextUsedToday = await incrementSlipBuildUsageToday(session.user.id, todayIso);
    }
    const { quota: updatedQuota } = buildQuotaSummary({
      effectiveTier: session.effectiveTier,
      isAdmin,
      buildsUsedToday: nextUsedToday,
    });
    return NextResponse.json(
      {
        ...cachedResponse,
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
        includeLowTier: Boolean(req.includeLowTier),
        riskLevel: req.riskLevel,
        maxPriceAgeMinutes: req.maxPriceAgeMinutes,
      };

      const builderSearchResult = searchSlipsWithStats(candOut.candidates, {
        targetOdds: req.targetOdds,
        maxLegs: req.maxLegs,
        style: req.style,
        riskLevel: req.riskLevel,
        minTier: req.minTier,
        includeLowTier: Boolean(req.includeLowTier),
        maxResults: 3,
        nowIso: new Date(nowMs).toISOString(),
        calibrationRows: calibrationTable.byLegCount,
        allowClosestFallback: true,
        selectionScope: 'builder',
        filterValidationRequest,
        timeBudgetMs: Math.max(800, searchBudgetMs - 700),
      });

      const controlSearchResult = searchSlipsWithStats(candOut.candidates, {
        targetOdds: req.targetOdds,
        maxLegs: req.maxLegs,
        style: req.style,
        riskLevel: req.riskLevel,
        minTier: req.minTier,
        includeLowTier: Boolean(req.includeLowTier),
        maxResults: 3,
        nowIso: new Date(nowMs).toISOString(),
        calibrationRows: calibrationTable.byLegCount,
        allowClosestFallback: true,
        selectionScope: 'fixtures_only',
        filterValidationRequest,
        timeBudgetMs: 900,
      });

      const controlTopOdds = controlSearchResult.slips[0]?.combinedOdds ?? 0;
      const builderTopOdds = builderSearchResult.slips[0]?.combinedOdds ?? 0;
      const controlUnderTarget =
        controlSearchResult.slips.length === 0 || Boolean(controlSearchResult.usedClosestFallback);
      const builderBetterForTarget =
        builderSearchResult.slips.length > 0 &&
        (!builderSearchResult.usedClosestFallback || builderTopOdds > controlTopOdds + 0.01);
      const useBuilderAsServed =
        desiredVariant === 'builder' ||
        (req.selectionMode !== 'fixtures' && controlUnderTarget && builderBetterForTarget);
      const searchResult = useBuilderAsServed ? builderSearchResult : controlSearchResult;
      const actualServedVariant: 'builder' | 'control' = useBuilderAsServed ? 'builder' : 'control';

      const shadowControlSlip =
        controlSearchResult.slips[0] ??
        (builderSearchResult.slips[0]
          ? buildControlSlipForCandidatePool({
              builderSlip: builderSearchResult.slips[0],
              candidates: candOut.candidates,
              searchOptions: {
                targetOdds: req.targetOdds,
                maxLegs: req.maxLegs,
                style: req.style,
                riskLevel: req.riskLevel,
                minTier: req.minTier,
                includeLowTier: Boolean(req.includeLowTier),
                nowIso: new Date(nowMs).toISOString(),
                calibrationRows: calibrationTable.byLegCount,
                filterValidationRequest,
                timeBudgetMs: 600,
              },
            })
          : null);

      // Compute honest per-mode expectations across Lower risk, Balanced, and Risky
      const ceilingPct = Math.round(getTargetOddsCeilingPct(req.targetOdds) * 10) / 10;
      const ceilingText = cleanDisplayText(formatTargetOddsCeilingText(req.targetOdds));
      const noFreshRealMode =
        req.oddsBasis === 'real' && (candOut.diagnostics.realPricedMatches ?? 0) === 0;
      const expectationScope = actualServedVariant === 'builder' ? 'builder' : 'fixtures_only';

      const modeExpectations: SlipModeExpectationSummary[] = (
        ['safe', 'balanced', 'bold'] as SlipRiskLevel[]
      ).map((rl) => {
        const rule = SLIP_RISK_RULES[rl];
        const modeMaxLegs = getMaxLegsForTargetOdds(req.targetOdds, undefined, rl);
        if (noFreshRealMode || candOut.candidates.length === 0) {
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
        const quickOut = searchSlipsWithStats(candOut.candidates, {
          targetOdds: req.targetOdds,
          maxLegs: modeMaxLegs,
          style: rl,
          riskLevel: rl,
          minTier: req.minTier,
          includeLowTier: Boolean(req.includeLowTier),
          maxResults: 1,
          nowIso: new Date(nowMs).toISOString(),
          calibrationRows: calibrationTable.byLegCount,
          allowClosestFallback: false,
          selectionScope: expectationScope,
          filterValidationRequest: { ...filterValidationRequest, riskLevel: rl },
          timeBudgetMs: 250,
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
        builderTopSlip: builderSearchResult.slips[0] ?? null,
        shadowControlSlip,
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
      builderTopSlip,
      shadowControlSlip,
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
    const dayText =
      req.day === 'tomorrow'
        ? 'tomorrow'
        : req.day === 'today_tomorrow'
        ? 'today and tomorrow'
        : 'today';

    let finalSlips = searchResult.slips;
    let emptyMessage: string | null = null;
    let noticeMessage: string | null = null;
    let errorCode: SlipApiErrorCode | null = null;
    let emptyReasonCode = candOut.diagnostics.emptyReasonCode ?? null;
    let canSuggestModelFair = false;

    const baseExcl = candOut.diagnostics.filterExclusions;
    const dayExcluded = req.day === 'today_tomorrow' ? 0 : (baseExcl?.dayExcluded ?? 0);
    const tierExcluded = searchResult.tierExcludedMatches ?? 0;
    const riskExcluded = searchResult.riskExcludedMatches ?? 0;
    const pricesExcluded =
      req.oddsBasis === 'real'
        ? (baseExcl?.pricesExcluded ??
          Math.max(
            0,
            (candOut.diagnostics.modelFairAvailableMatches ?? 0) -
              (candOut.diagnostics.realPricedMatches ?? 0)
          ))
        : 0;
    const filterExclusionSummaryLines = [
      cleanDisplayText(
        dayExcluded > 0
          ? `Day: ${dayExcluded} upcoming ${
              dayExcluded === 1 ? 'fixture' : 'fixtures'
            } excluded for tomorrow`
          : `Day: 0 upcoming fixtures excluded (${dayText})`
      ),
      cleanDisplayText(
        tierExcluded > 0
          ? `Tier: ${tierExcluded} ${
              tierExcluded === 1 ? 'fixture' : 'fixtures'
            } excluded (${
              req.minTier === 'HIGH'
                ? 'High tier only excludes Medium and Low'
                : 'Low tier excluded'
            })`
          : `Tier: 0 extra fixtures excluded (${
              req.includeLowTier ? 'Low tier included' : 'Low tier excluded'
            })`
      ),
      cleanDisplayText(
        riskExcluded > 0
          ? `Risk: ${riskExcluded} ${
              riskExcluded === 1 ? 'fixture' : 'fixtures'
            } excluded by ${riskRule.label} gates (${minProbPct}%+ primary legs)`
          : `Risk: 0 extra fixtures excluded (${riskRule.label} keeps ${minProbPct}%+ primary legs, up to ${req.maxLegs} legs)`
      ),
      cleanDisplayText(
        pricesExcluded > 0
          ? `Prices: ${pricesExcluded} ${
              pricesExcluded === 1 ? 'fixture' : 'fixtures'
            } excluded without fresh real bookmaker prices (${candOut.diagnostics.rejectedStalePrices} stale quotes)`
          : `Prices: 0 fixtures excluded (${
              req.oddsBasis === 'real' ? 'Real prices only' : 'Model fair included'
            })`
      ),
    ];

    if (req.oddsBasis === 'real' && (candOut.diagnostics.realPricedMatches ?? 0) === 0) {
      finalSlips = [];
      emptyMessage = cleanDisplayText(
        `No fresh live bookmaker prices stored for ${dayText} yet (last updated ${lastUpdatedHHMM}). No slip built without fresh prices.`
      );
      errorCode = 'NO_FRESH_PRICES';
      emptyReasonCode = 'NO_REAL_PRICES';
      canSuggestModelFair = (candOut.diagnostics.modelFairAvailableMatches ?? 0) >= 2;
    } else if (finalSlips.length > 0 && searchResult.usedClosestFallback) {
      const closestSlip = finalSlips[0];
      noticeMessage = cleanDisplayText(
        closestSlip.closestWarningText ||
          `No ${riskLabelLower} combination (${minProbPct}%+ legs, max ${req.maxLegs} legs) reaches ${targetFormatted} ${dayText}. Closest available is shown without padding weak legs.`
      );
      emptyMessage = noticeMessage;
      errorCode = 'NO_VALID_COMBINATION';
      emptyReasonCode = 'NO_COMBINATIONS_IN_BAND';
    } else if (finalSlips.length === 0) {
      errorCode = 'NO_VALID_COMBINATION';
      if ((candOut.diagnostics.upcomingFixtures ?? 0) === 0) {
        emptyReasonCode = 'NO_UPCOMING_GAMES';
        emptyMessage = cleanDisplayText(`No upcoming scheduled fixtures available ${dayText}.`);
      } else if ((candOut.diagnostics.qualifiedMatches ?? 0) === 0) {
        emptyReasonCode = 'NO_QUALIFIED_MATCHES';
        emptyMessage = cleanDisplayText(`No matches passed pre kickoff quality gates ${dayText}.`);
      } else if (searchResult.eligibleMatches < 1) {
        emptyReasonCode = 'FEWER_THAN_TWO_ELIGIBLE';
        emptyMessage = cleanDisplayText(
          `No legs met the ${riskRule.label} threshold (${minProbPct}%+ probability) ${dayText}. Weak legs are never padded.`
        );
      } else {
        emptyReasonCode = 'NO_COMBINATIONS_IN_BAND';
        emptyMessage = cleanDisplayText(
          `No ${riskLabelLower} combination (${minProbPct}%+ legs, max ${req.maxLegs} legs) reaches ${targetFormatted} ${dayText}. Weak legs are never padded.`
        );
      }
      canSuggestModelFair =
        req.oddsBasis === 'real' && (candOut.diagnostics.modelFairAvailableMatches ?? 0) >= 2;
    }

    // Track every built slip and shadow A/B pair through settlement in the Slip record
    if (finalSlips.length > 0 && errorCode !== 'NO_FRESH_PRICES') {
      try {
        await recordBuiltSlip(finalSlips[0], req.oddsBasis, new Date(nowMs), {
          builderSlip: builderTopSlip ?? finalSlips[0],
          controlSlip: shadowControlSlip,
          servedVariant: actualServedVariant,
        });
      } catch {
        // Non-fatal: recording failure never blocks returning built slips
      }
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

    const response: SlipBuildResponse = {
      slips: finalSlips,
      bestByLegCount: errorCode === 'NO_FRESH_PRICES' ? undefined : searchResult.bestByLegCount,
      bandTradeoffText: errorCode === 'NO_FRESH_PRICES' ? null : (searchResult.bandTradeoffText ?? null),
      modeExpectations,
      boldCandidates: searchResult.boldCandidates,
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
        filterExclusions: {
          dayExcluded,
          tierExcluded,
          riskExcluded,
          pricesExcluded,
          summaryLines: filterExclusionSummaryLines,
        },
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
      },
      abComparison,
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
