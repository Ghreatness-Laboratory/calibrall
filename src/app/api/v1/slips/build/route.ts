import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/supabase/serverAuth';
import {
  getMaxLegsForTargetOdds,
  getSlipBuilderTierPolicy,
  normalizeSlipRiskLevel,
  SLIP_BUILDER_GLOBAL_BOUNDS,
  SLIP_RISK_RULES,
  SlipRiskLevel,
} from '@/lib/tiers';
import { loadAndBuildSlipCandidates } from '@/lib/slips/candidateBuilder';
import { searchSlipsWithStats, validateSlipAgainstFilters } from '@/lib/slips/slipSearch';
import { getSlipCalibrationTable } from '@/lib/slips/slipCalibration';
import { getSlipBuildUsageToday, incrementSlipBuildUsageToday } from '@/lib/slips/storage';
import type {
  SlipBuildRequest,
  SlipBuildResponse,
  SlipDayFilter,
  SlipMarketGroupKey,
  SlipMinTierFilter,
  SlipOddsBasis,
  SlipSportFilter,
} from '@/lib/slips/types';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

function todayUtcDateIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export async function GET(request: Request) {
  const auth = await requireApiUser(request);
  if (!auth.authorized) {
    return auth.errorResponse;
  }

  const policy = getSlipBuilderTierPolicy(auth.session.effectiveTier, auth.session.isAdmin);
  const buildsUsedToday = await getSlipBuildUsageToday(auth.session.user.id, todayUtcDateIso());
  const buildsRemainingToday =
    policy.dailyBuildLimit === null ? null : Math.max(0, policy.dailyBuildLimit - buildsUsedToday);

  return NextResponse.json(
    {
      quota: {
        tier: policy.tier,
        isAdmin: policy.isAdmin,
        dailyBuildLimit: policy.dailyBuildLimit,
        buildsUsedToday,
        buildsRemainingToday,
        maxTargetOdds: policy.maxTargetOdds,
        allowedStyles: policy.allowedStyles,
        bestPriceComparison: policy.bestPriceComparison,
      },
      bounds: SLIP_BUILDER_GLOBAL_BOUNDS,
      generatedAt: new Date().toISOString(),
    },
    {
      headers: {
        'Cache-Control': 'no-store, max-age=0',
      },
    }
  );
}

export async function POST(request: Request) {
  const auth = await requireApiUser(request);
  if (!auth.authorized) {
    return auth.errorResponse;
  }

  const policy = getSlipBuilderTierPolicy(auth.session.effectiveTier, auth.session.isAdmin);
  const dateIso = todayUtcDateIso();
  const buildsUsedBefore = await getSlipBuildUsageToday(auth.session.user.id, dateIso);

  let body: any = {};
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request payload.' }, { status: 400 });
  }

  const rawTarget = Number(body?.targetOdds);
  if (
    !Number.isFinite(rawTarget) ||
    rawTarget < SLIP_BUILDER_GLOBAL_BOUNDS.minTargetOdds ||
    rawTarget > SLIP_BUILDER_GLOBAL_BOUNDS.maxTargetOdds
  ) {
    return NextResponse.json(
      {
        error: `Target odds must be between ${SLIP_BUILDER_GLOBAL_BOUNDS.minTargetOdds.toFixed(
          1
        )} and ${SLIP_BUILDER_GLOBAL_BOUNDS.maxTargetOdds.toLocaleString('en-US')}.`,
      },
      { status: 400 }
    );
  }

  if (rawTarget > policy.maxTargetOdds + 1e-6) {
    return NextResponse.json(
      {
        error: `${
          policy.tier === 'free' ? 'Free trial' : policy.tier === 'pro' ? 'Pro' : policy.tier
        } plan supports target odds up to ${policy.maxTargetOdds.toLocaleString(
          'en-US'
        )}. Upgrade to unlock targets up to ${SLIP_BUILDER_GLOBAL_BOUNDS.maxTargetOdds.toLocaleString(
          'en-US'
        )}.`,
        code: 'TIER_TARGET_LIMIT',
      },
      { status: 403 }
    );
  }

  const riskLevel: SlipRiskLevel = normalizeSlipRiskLevel(body?.riskLevel ?? body?.style);
  if (!policy.allowedStyles.includes(riskLevel)) {
    return NextResponse.json(
      {
        error: `${SLIP_RISK_RULES[riskLevel].label} risk level requires a higher plan.`,
        code: 'TIER_STYLE_LOCKED',
      },
      { status: 403 }
    );
  }

  if (policy.dailyBuildLimit !== null && buildsUsedBefore >= policy.dailyBuildLimit) {
    return NextResponse.json(
      {
        error: `Daily Slip Builder limit reached (${policy.dailyBuildLimit} ${
          policy.dailyBuildLimit === 1 ? 'build' : 'builds'
        } per day on your current plan).`,
        code: 'TIER_DAILY_LIMIT',
      },
      { status: 429 }
    );
  }

  const day: SlipDayFilter = body?.day === 'tomorrow' ? 'tomorrow' : 'today';
  const sport: SlipSportFilter =
    body?.sport === 'basketball' || body?.sport === 'all' ? body.sport : 'football';
  const oddsBasis: SlipOddsBasis = body?.oddsBasis === 'model_fair' ? 'model_fair' : 'real';
  const minTier: SlipMinTierFilter = body?.minTier === 'HIGH' ? 'HIGH' : 'MEDIUM';

  const scaledDefaultMaxLegs = getMaxLegsForTargetOdds(rawTarget);
  const hasExplicitMaxLegs =
    body?.maxLegs !== undefined &&
    body?.maxLegs !== null &&
    body?.maxLegs !== 'auto' &&
    Number.isFinite(Number(body?.maxLegs));
  const maxLegsRaw = hasExplicitMaxLegs ? Number(body.maxLegs) : scaledDefaultMaxLegs;
  const maxLegs = Math.max(
    SLIP_BUILDER_GLOBAL_BOUNDS.minLegs,
    Math.min(SLIP_BUILDER_GLOBAL_BOUNDS.maxLegs, Math.round(maxLegsRaw))
  );

  const maxPriceAgeMinutesRaw = Number(
    body?.maxPriceAgeMinutes ?? SLIP_BUILDER_GLOBAL_BOUNDS.maxPriceAgeMinutes
  );
  const maxPriceAgeMinutes = Math.max(
    15,
    Math.min(720, Math.round(Number.isFinite(maxPriceAgeMinutesRaw) ? maxPriceAgeMinutesRaw : 180))
  );

  const competitionIds = Array.isArray(body?.competitionIds)
    ? body.competitionIds.map((v: unknown) => String(v).trim()).filter(Boolean)
    : [];
  const markets = Array.isArray(body?.markets)
    ? (body.markets.map((v: unknown) => String(v).trim()).filter(Boolean) as SlipMarketGroupKey[])
    : [];

  const normalizedRequest: SlipBuildRequest = {
    targetOdds: Math.round(rawTarget * 100) / 100,
    day,
    sport,
    competitionIds,
    markets,
    maxLegs,
    style: riskLevel,
    riskLevel,
    minTier,
    oddsBasis,
    maxPriceAgeMinutes,
  };

  const t0 = Date.now();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const [buildOut, calibrationTable] = await Promise.all([
    loadAndBuildSlipCandidates({
      day: normalizedRequest.day,
      sport: normalizedRequest.sport,
      competitionIds: normalizedRequest.competitionIds,
      markets: normalizedRequest.markets,
      oddsBasis: normalizedRequest.oddsBasis,
      bestPriceComparison: policy.bestPriceComparison,
      maxPriceAgeMinutes,
      nowMs,
    }),
    Promise.resolve(getSlipCalibrationTable()),
  ]);

  const searchOut = searchSlipsWithStats(buildOut.candidates, {
    targetOdds: normalizedRequest.targetOdds,
    maxLegs: normalizedRequest.maxLegs,
    style: normalizedRequest.riskLevel,
    riskLevel: normalizedRequest.riskLevel,
    minTier: normalizedRequest.minTier,
    maxResults: 3,
    nowIso,
    calibrationRows: calibrationTable.byLegCount,
    allowClosestFallback: true,
    filterValidationRequest: normalizedRequest,
  });

  // Final authoritative server-side re-validation across ALL active filters
  const validatedSlips = searchOut.slips.filter((slip) => {
    const check = validateSlipAgainstFilters(slip, normalizedRequest, {
      nowMs,
      maxLegsAllowed: normalizedRequest.maxLegs,
    });
    return check.valid;
  });

  const buildsUsedToday =
    validatedSlips.length > 0
      ? await incrementSlipBuildUsageToday(auth.session.user.id, dateIso)
      : buildsUsedBefore;

  buildOut.diagnostics.searchDurationMs = Date.now() - t0;
  buildOut.diagnostics.combinationsInBand = searchOut.combinationsInBand;
  buildOut.diagnostics.eligibleAfterRiskAndTier = searchOut.eligibleLegs;
  buildOut.diagnostics.rejectedByRiskOrTier = searchOut.rejectedByRiskOrTier;
  buildOut.diagnostics.usedClosestFallback = searchOut.usedClosestFallback;
  buildOut.diagnostics.maxReachableOdds = searchOut.maxReachableOdds;
  buildOut.diagnostics.maxReachableLegs = searchOut.maxReachableLegs;
  buildOut.diagnostics.maxReachableMessage = searchOut.maxReachableMessage;

  const dayLabel = normalizedRequest.day === 'tomorrow' ? 'tomorrow' : 'today';
  const upcomingCount = buildOut.diagnostics.upcomingFixtures;
  const realPricedMatches = buildOut.diagnostics.realPricedMatches ?? 0;
  const modelFairMatches = buildOut.diagnostics.modelFairAvailableMatches ?? 0;
  const qualifiedMatches = buildOut.diagnostics.qualifiedMatches;
  const eligibleMatches = searchOut.eligibleMatches;
  const eligibleLegs = searchOut.eligibleLegs;
  const canSuggestModelFair =
    validatedSlips.length === 0 &&
    normalizedRequest.oddsBasis === 'real' &&
    modelFairMatches >= 2;

  let emptyReasonCode: NonNullable<SlipBuildResponse['diagnostics']['emptyReasonCode']> | null =
    null;
  let emptyMessage: string | null = null;

  if (validatedSlips.length === 0) {
    if (upcomingCount === 0) {
      emptyReasonCode = 'NO_UPCOMING_GAMES';
      emptyMessage = `No combination: 0 upcoming games matched your filters for ${dayLabel}. Try switching to ${
        normalizedRequest.day === 'today' ? 'Tomorrow' : 'Today'
      }, Both sports, or clearing league filters.`;
    } else if (normalizedRequest.oddsBasis === 'real' && realPricedMatches === 0) {
      emptyReasonCode = 'NO_REAL_PRICES';
      const staleNote =
        buildOut.diagnostics.rejectedStalePrices > 0
          ? ` (${buildOut.diagnostics.rejectedStalePrices} stale prices rejected)`
          : '';
      emptyMessage = `No combination: 0 of ${upcomingCount} upcoming games have a stored real bookmaker price ${dayLabel}${staleNote}.${
        canSuggestModelFair
          ? ` ${modelFairMatches} qualified games are available with model fair odds.`
          : ''
      }`;
    } else if (qualifiedMatches === 0) {
      emptyReasonCode = 'NO_QUALIFIED_MATCHES';
      emptyMessage = `No combination: 0 of ${upcomingCount} upcoming games passed pre match quality gates ${dayLabel} (${buildOut.diagnostics.rejectedAbstainedOrThin} abstained or had thin sample coverage).`;
    } else if (eligibleMatches < 2 || eligibleLegs < 2) {
      emptyReasonCode = 'FEWER_THAN_TWO_ELIGIBLE';
      const pricedInfo =
        normalizedRequest.oddsBasis === 'real' ? realPricedMatches : qualifiedMatches;
      emptyMessage = `No combination: fewer than 2 eligible matches (${eligibleMatches} eligible matches, ${eligibleLegs} eligible legs from ${pricedInfo} priced games) under ${SLIP_RISK_RULES[riskLevel].label} risk and ${minTier === 'HIGH' ? 'High' : 'Medium+'} tier filters.`;
    } else {
      emptyReasonCode = 'NO_COMBINATIONS_IN_BAND';
      const pricedCount =
        normalizedRequest.oddsBasis === 'real' ? realPricedMatches : qualifiedMatches;
      emptyMessage = `No combination found from ${eligibleMatches} eligible matches (${eligibleLegs} eligible legs, ${pricedCount} priced games).`;
    }
  }

  buildOut.diagnostics.emptyReasonCode = emptyReasonCode;
  buildOut.diagnostics.canSuggestModelFair = canSuggestModelFair;

  const responsePayload: SlipBuildResponse = {
    slips: validatedSlips,
    boldCandidates: searchOut.boldCandidates,
    emptyMessage,
    request: normalizedRequest,
    diagnostics: buildOut.diagnostics,
    calibrationTableSummary: {
      generatedAt: calibrationTable.generatedAt,
      totalSimulatedSlips: calibrationTable.totalSimulatedSlips,
      distinctMatchdays: calibrationTable.distinctMatchdays,
      byLegCount: calibrationTable.byLegCount,
    },
    quota: {
      tier: policy.tier,
      isAdmin: policy.isAdmin,
      dailyBuildLimit: policy.dailyBuildLimit,
      buildsUsedToday,
      buildsRemainingToday:
        policy.dailyBuildLimit === null
          ? null
          : Math.max(0, policy.dailyBuildLimit - buildsUsedToday),
      maxTargetOdds: policy.maxTargetOdds,
      allowedStyles: policy.allowedStyles,
      bestPriceComparison: policy.bestPriceComparison,
    },
    generatedAt: nowIso,
  };

  return NextResponse.json(responsePayload, {
    headers: {
      'Cache-Control': 'no-store, max-age=0',
    },
  });
}
