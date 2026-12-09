import type { SlipBuildStyle, SlipRiskLevel } from '@/lib/tiers';
import {
  BOLD_LEG_CONFIG,
  normalizeSlipRiskLevel,
  SLIP_BUILDER_GLOBAL_BOUNDS,
  SLIP_RISK_RULES,
} from '@/lib/tiers';
import { isDisabledRecommendationMarket } from '@/lib/markets';
import { canonicalizeCompetitionId } from '@/lib/data/competitionSearch';
import { matchesDayFilter } from '@/lib/utils/dateWindow';
import { cleanDisplayText } from '@/lib/utils/formatText';
import type {
  BuiltSlip,
  SlipBuildRequest,
  SlipCalibrationLegRow,
  SlipCalibrationStatus,
  SlipCandidateLeg,
  SlipMinTierFilter,
} from './types';

import { SLIP_MODEL_CONFIG } from './slipModelConfig';

export interface CalibratedSlipProbabilityResult {
  rawJointProbability: number;
  correlationAdjustedProbability: number;
  correlationMultiplier: number;
  correlationBreakdownText: string;
  calibratedProbability: number;
  estimatedHitChancePct: number;
  calibrationFactor: number;
  calibrationStatus: SlipCalibrationStatus;
  calibrationSampleSize: number;
  calibrationMessage: string | null;
  penaltiesApplied: string[];
}

export function roundOdds(val: number): number {
  return Math.round(val * 100) / 100;
}

export function roundProb(val: number): number {
  return Math.round(val * 100000) / 100000;
}

export function formatOddsNumber(val: number): string {
  const n = Number(val);
  if (!Number.isFinite(n)) return '0.0';
  if (n >= 100) {
    return Math.round(n).toLocaleString('en-US');
  }
  return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function computeCorrelationAdjustment(legs: SlipCandidateLeg[]): {
  correlationMultiplier: number;
  extraSameLeagueSameDayPairs: number;
  extraHeavyFavoritePairs: number;
  extraTotalOverPairs: number;
} {
  const corrCfg = SLIP_MODEL_CONFIG.sameLeagueSameDayCorrelation;
  const pairMult = corrCfg?.perPairDiscountMultiplier ?? 0.985;
  const favMult = corrCfg?.favoritePairDiscountMultiplier ?? 0.985;

  const leagueDayAll = new Map<string, number>();
  const leagueDayFav = new Map<string, number>();
  const leagueDayOver = new Map<string, number>();

  let extraSameLeagueSameDayPairs = 0;
  let extraHeavyFavoritePairs = 0;
  let extraTotalOverPairs = 0;

  for (const l of legs) {
    const dayKey = String(l.kickoffTime || '').slice(0, 10) || 'unknown';
    const key = `${l.competitionId.toLowerCase()}::${dayKey}`;

    const allCount = (leagueDayAll.get(key) || 0) + 1;
    leagueDayAll.set(key, allCount);
    if (allCount >= 2) extraSameLeagueSameDayPairs++;

    if (l.calibratedProbability >= 0.65) {
      const favCount = (leagueDayFav.get(key) || 0) + 1;
      leagueDayFav.set(key, favCount);
      if (favCount >= 2) extraHeavyFavoritePairs++;
    }

    if (
      String(l.marketCode || '').toUpperCase().startsWith('TOTAL_GOALS_O') ||
      l.marketGroup === 'btts'
    ) {
      const overCount = (leagueDayOver.get(key) || 0) + 1;
      leagueDayOver.set(key, overCount);
      if (overCount >= 2) extraTotalOverPairs++;
    }
  }

  let mult = 1.0;
  if (extraSameLeagueSameDayPairs > 0) {
    mult *= Math.pow(pairMult, extraSameLeagueSameDayPairs);
  }
  if (extraHeavyFavoritePairs > 0) {
    // Additional penalty specifically when stacking heavy favorites in the same league & slate
    mult *= Math.pow(favMult, Math.max(0, extraHeavyFavoritePairs - 0) * 0.5);
  }
  if (extraTotalOverPairs > 0) {
    mult *= Math.pow(0.992, extraTotalOverPairs);
  }

  return {
    correlationMultiplier: roundProb(Math.max(0.75, Math.min(1.0, mult))),
    extraSameLeagueSameDayPairs,
    extraHeavyFavoritePairs,
    extraTotalOverPairs,
  };
}

export function computeCalibratedSlipProbabilityFromRows(
  legs: SlipCandidateLeg[],
  calibrationRows?: SlipCalibrationLegRow[]
): CalibratedSlipProbabilityResult {
  const rawJointProbability = Math.max(
    1e-7,
    Math.min(0.99, legs.reduce((acc, l) => acc * l.calibratedProbability, 1))
  );

  const usesUpgradedProbs = legs.some((l) => Boolean(l.probabilitySource));
  const row = calibrationRows?.find((r) => r.legsCount === legs.length);

  let calibrationFactor = 1.0;
  let calibrationStatus: SlipCalibrationStatus = usesUpgradedProbs
    ? 'calibrated'
    : 'uncalibrated_small_sample';
  const calibrationSampleSize = usesUpgradedProbs ? 0 : (row?.sampleSlips ?? 0);
  let calibrationMessage: string | null = usesUpgradedProbs
    ? null
    : 'Not enough history to calibrate, using uncorrected estimate';

  if (!usesUpgradedProbs && row && row.status === 'calibrated') {
    calibrationFactor = row.calibrationFactor;
    calibrationStatus = 'calibrated';
    calibrationMessage = cleanDisplayText(
      `Calibration factor ${calibrationFactor.toFixed(2)} from ${row.sampleSlips} historical ${
        legs.length
      } leg slips`
    );
  }

  const corrInfo = computeCorrelationAdjustment(legs);
  const correlationMultiplier = corrInfo.correlationMultiplier;
  const correlationAdjustedProbability = Math.max(
    0.00001,
    Math.min(0.99, roundProb(rawJointProbability * correlationMultiplier))
  );

  const rawPctText = (rawJointProbability * 100).toFixed(rawJointProbability * 100 < 1 ? 2 : 1);
  const corrPctText = (correlationAdjustedProbability * 100).toFixed(
    correlationAdjustedProbability * 100 < 1 ? 2 : 1
  );
  const correlationBreakdownText =
    corrInfo.extraSameLeagueSameDayPairs > 0
      ? cleanDisplayText(
          `Product ${rawPctText}% · Correlation factor x${correlationMultiplier.toFixed(
            3
          )} (${corrInfo.extraSameLeagueSameDayPairs} same league day ${
            corrInfo.extraSameLeagueSameDayPairs === 1 ? 'pair' : 'pairs'
          }) → ${corrPctText}%`
        )
      : cleanDisplayText(
          `Product ${rawPctText}% · Independent leagues (x1.000) → ${corrPctText}%`
        );

  let adjusted = rawJointProbability * calibrationFactor * correlationMultiplier;
  const penaltiesApplied: string[] = [];

  if (calibrationStatus === 'calibrated' && Math.abs(calibrationFactor - 1.0) >= 0.01) {
    penaltiesApplied.push(`Leg count calibration factor ${calibrationFactor.toFixed(2)}`);
  }

  if (corrInfo.extraSameLeagueSameDayPairs > 0) {
    penaltiesApplied.push(
      `Same league and day correlation adjustment x${correlationMultiplier.toFixed(3)} (${
        corrInfo.extraSameLeagueSameDayPairs
      } ${corrInfo.extraSameLeagueSameDayPairs === 1 ? 'pair' : 'pairs'})`
    );
  }

  const teamNewsPendingCount = legs.filter(
    (l) => l.teamNewsLowered || Boolean(l.teamNewsNote)
  ).length;
  if (teamNewsPendingCount > 0) {
    const teamNewsFactor = Math.max(0.90, Math.pow(0.975, teamNewsPendingCount));
    adjusted *= teamNewsFactor;
    penaltiesApplied.push(`Team news pending penalty (${teamNewsPendingCount})`);
  }

  const thinOrUncertainCount = legs.filter(
    (l) =>
      l.isThinHistory ||
      l.highUncertainty ||
      (typeof l.sampleMatchesCount === 'number' && l.sampleMatchesCount < 12)
  ).length;
  if (thinOrUncertainCount > 0) {
    const thinFactor = Math.max(0.85, Math.pow(0.955, thinOrUncertainCount));
    adjusted *= thinFactor;
    penaltiesApplied.push(`Thin history or uncertainty penalty (${thinOrUncertainCount})`);
  }

  const ultraShortCount = legs.filter(
    (l) => l.isUltraShort || l.decimalOdds < SLIP_BUILDER_GLOBAL_BOUNDS.ultraShortOddsThreshold
  ).length;
  if (ultraShortCount > 0) {
    penaltiesApplied.push(`Ultra short leg below 1.10 included (${ultraShortCount})`);
  }

  const calibratedProbability = Math.max(
    0.00001,
    Math.min(0.99, roundProb(adjusted))
  );
  const estimatedHitChancePct = Math.round(calibratedProbability * 1000) / 10;

  return {
    rawJointProbability: roundProb(rawJointProbability),
    correlationAdjustedProbability,
    correlationMultiplier,
    correlationBreakdownText,
    calibratedProbability,
    estimatedHitChancePct,
    calibrationFactor,
    calibrationStatus,
    calibrationSampleSize,
    calibrationMessage,
    penaltiesApplied,
  };
}

export function formatTargetProximity(combinedOdds: number, targetOdds: number): {
  deltaPct: number;
  label: string;
} {
  const pct = ((combinedOdds - targetOdds) / Math.max(1, targetOdds)) * 100;
  const rounded = Math.round(pct * 10) / 10;
  if (Math.abs(rounded) < 0.5) {
    return { deltaPct: rounded, label: 'Right on target' };
  }
  if (rounded > 0) {
    return { deltaPct: rounded, label: `${rounded.toFixed(1)}% above target` };
  }
  return { deltaPct: rounded, label: `${Math.abs(rounded).toFixed(1)}% below target` };
}

export function buildSlipObject(params: {
  legs: SlipCandidateLeg[];
  rank: number;
  targetOdds: number;
  style: SlipBuildStyle;
  riskLevel: SlipRiskLevel;
  minTier: SlipMinTierFilter;
  nowIso: string;
  calibrationRows?: SlipCalibrationLegRow[];
  isClosestFallback?: boolean;
  closestWarningText?: string | null;
  isBestForTarget?: boolean;
  boldLegsAddedCount?: number;
  boldDeltaText?: string | null;
  bandTradeoffText?: string | null;
}): BuiltSlip {
  const sortedLegs = [...params.legs].sort(
    (a, b) => new Date(a.kickoffTime).getTime() - new Date(b.kickoffTime).getTime()
  );
  const rawCombinedOdds = sortedLegs.reduce((acc, l) => acc * l.decimalOdds, 1);
  const combinedOdds = roundOdds(rawCombinedOdds);

  const cal = computeCalibratedSlipProbabilityFromRows(sortedLegs, params.calibrationRows);

  let weakestLeg = sortedLegs[0];
  for (const l of sortedLegs) {
    if (l.calibratedProbability < weakestLeg.calibratedProbability) {
      weakestLeg = l;
    }
  }

  const includesModelFairOdds = sortedLegs.some((l) => l.oddsSourceType === 'model_fair');
  const realLegs = sortedLegs.filter(
    (l) => l.oddsSourceType === 'real_bookmaker' && l.marketEdge !== null
  );
  const averageMarketEdge =
    !includesModelFairOdds && realLegs.length === sortedLegs.length && realLegs.length > 0
      ? Math.round(
          (realLegs.reduce((s, l) => s + (l.marketEdge || 0), 0) / realLegs.length) * 10000
        ) / 10000
      : null;

  const jointFairProbability = Math.max(
    0.00001,
    Math.min(
      0.99,
      roundProb(
        sortedLegs.reduce((acc, l) => acc * (l.fairProbability ?? l.calibratedProbability), 1)
      )
    )
  );
  const impliedOddsProbability = Math.max(
    0.00001,
    Math.min(0.99, roundProb(1 / Math.max(1.01, combinedOdds)))
  );
  const rawMarginCostPct = (1 - jointFairProbability * combinedOdds) * 100;
  const totalMarginCostPct = Math.round(rawMarginCostPct * 10) / 10;

  const overrounds = sortedLegs
    .map((l) => l.overround)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0);
  const totalOverroundAvg =
    overrounds.length > 0
      ? Math.round((overrounds.reduce((s, x) => s + x, 0) / overrounds.length) * 10000) / 10000
      : null;

  const fairPctText = (jointFairProbability * 100).toFixed(jointFairProbability * 100 < 1 ? 2 : 1);
  const impliedPctText = (impliedOddsProbability * 100).toFixed(
    impliedOddsProbability * 100 < 1 ? 2 : 1
  );
  const signedMarginText =
    totalMarginCostPct >= 0
      ? `${totalMarginCostPct.toFixed(1)}%`
      : `\u2212${Math.abs(totalMarginCostPct).toFixed(1)}%`;
  const marginBreakdownText = !includesModelFairOdds
    ? cleanDisplayText(
        `Joint fair ${fairPctText}% vs 1 divided by odds ${impliedPctText}% (total margin cost ${signedMarginText})`
      )
    : cleanDisplayText(
        `Joint model estimate ${fairPctText}% vs 1 divided by odds ${impliedPctText}% (no live bookmaker margin)`
      );

  const prox = formatTargetProximity(combinedOdds, params.targetOdds);
  const isClosestFallback = Boolean(params.isClosestFallback);
  const closestLabel = isClosestFallback
    ? `Closest available: ${formatOddsNumber(combinedOdds)} odds (target ${formatOddsNumber(
        params.targetOdds
      )})`
    : null;

  const oneInX = Math.max(2, Math.round(1 / Math.max(0.00001, cal.calibratedProbability)));
  const oneInTargetBest = Math.max(2, Math.round(params.targetOdds));
  const isLotteryTarget = params.targetOdds >= 50 || combinedOdds >= 50;
  const showWinFrequency = params.targetOdds >= 10 || combinedOdds >= 10;
  const hitPctText = cal.estimatedHitChancePct.toFixed(cal.estimatedHitChancePct < 1 ? 2 : 1);
  const winFrequencyNote = showWinFrequency
    ? cleanDisplayText(
        `A ${formatOddsNumber(params.targetOdds)} slip lands about 1 time in ${oneInTargetBest.toLocaleString(
          'en-US'
        )} at best. After correlation adjustment, this slip wins about 1 time in ${oneInX.toLocaleString(
          'en-US'
        )} (${hitPctText}% hit chance).`
      )
    : null;
  const lotteryWarning = isLotteryTarget
    ? 'High odds accumulator warning: outcomes like this rarely land and behave like a long shot lottery ticket.'
    : null;
  const bookmakerCapNote =
    isLotteryTarget || sortedLegs.length >= 8
      ? 'Bookmakers cap maximum legs and maximum payout limits on large accumulators.'
      : null;

  const fairChancePct = Math.round((1 / Math.max(1.01, combinedOdds)) * 1000) / 10;

  return {
    slipId: `slip_${params.rank}_${sortedLegs
      .map((l) => `${l.matchId}_${l.marketCode}`)
      .join('_')
      .slice(0, 48)}`,
    rank: params.rank,
    style: params.style,
    riskLevel: params.riskLevel,
    minTier: params.minTier,
    legs: sortedLegs,
    legsCount: sortedLegs.length,
    combinedOdds,
    rawJointProbability: cal.rawJointProbability,
    correlationAdjustedProbability: cal.correlationAdjustedProbability,
    correlationMultiplier: cal.correlationMultiplier,
    correlationBreakdownText: cal.correlationBreakdownText,
    combinedProbability: cal.calibratedProbability,
    estimatedHitChancePct: cal.estimatedHitChancePct,
    jointFairProbability,
    impliedOddsProbability,
    totalMarginCostPct,
    totalOverroundAvg,
    marginBreakdownText,
    isBestForTarget: params.isBestForTarget,
    calibrationFactor: cal.calibrationFactor,
    calibrationStatus: cal.calibrationStatus,
    calibrationSampleSize: cal.calibrationSampleSize,
    calibrationMessage: cal.calibrationMessage,
    penaltiesApplied: cal.penaltiesApplied,
    targetOdds: roundOdds(params.targetOdds),
    targetDeltaPct: prox.deltaPct,
    targetProximityLabel: closestLabel || prox.label,
    isClosestFallback,
    closestLabel,
    closestWarningText: params.closestWarningText ?? null,
    winFrequencyNote,
    lotteryWarning,
    bookmakerCapNote,
    boldLegsAddedCount: params.boldLegsAddedCount ?? sortedLegs.filter((l) => l.isAddedBoldLeg).length,
    boldDeltaText: params.boldDeltaText ?? null,
    bandTradeoffText: params.bandTradeoffText ?? null,
    includesModelFairOdds,
    modelFairWarning: includesModelFairOdds
      ? 'Includes model estimates with no live bookmaker prices'
      : null,
    averageMarketEdge,
    weakestLegMatchId: weakestLeg.matchId,
    weakestLegMarketCode: weakestLeg.marketCode,
    independenceNote: cleanDisplayText(
      `Combined hit chance starts from joint product (${(cal.rawJointProbability * 100).toFixed(
        1
      )}%), adjusts for same league day correlation (x${cal.correlationMultiplier.toFixed(
        3
      )} to ${(cal.correlationAdjustedProbability * 100).toFixed(
        1
      )}%), then applies thin history and uncertainty checks.`
    ),
    honestNotice: cleanDisplayText(
      `Every slip carries loss risk. At combined odds of ${combinedOdds.toFixed(
        2
      )}, 1 divided by odds implies ${fairChancePct.toFixed(1)}%.`
    ),
    responsibleFooter: '18+ · Gamble responsibly',
    createdAt: params.nowIso,
  };
}

/**
 * Re-validates every leg in a built slip against ALL active filters and quality gates.
 * Drops any slip that violates any filter, gate, timing rule, price basis, or leg cap.
 */
export function validateSlipAgainstFilters(
  slip: BuiltSlip,
  request: Pick<
    SlipBuildRequest,
    'day' | 'sport' | 'competitionIds' | 'markets' | 'oddsBasis' | 'minTier' | 'includeLowTier' | 'riskLevel' | 'maxPriceAgeMinutes'
  >,
  options?: {
    nowMs?: number;
    skipDayFilter?: boolean;
    maxLegsAllowed?: number;
  }
): { valid: boolean; reasons: string[] } {
  const reasons: string[] = [];
  const nowMs = options?.nowMs ?? Date.now();
  const maxAge = request.maxPriceAgeMinutes ?? SLIP_BUILDER_GLOBAL_BOUNDS.maxPriceAgeMinutes;
  const risk = normalizeSlipRiskLevel(request.riskLevel);
  const riskCfg = SLIP_RISK_RULES[risk];

  if (slip.legs.length < SLIP_BUILDER_GLOBAL_BOUNDS.minLegs) {
    reasons.push(`Fewer than ${SLIP_BUILDER_GLOBAL_BOUNDS.minLegs} leg`);
  }
  if (
    typeof options?.maxLegsAllowed === 'number' &&
    slip.legs.length > options.maxLegsAllowed
  ) {
    reasons.push(`Exceeds max legs (${options.maxLegsAllowed})`);
  }

  const compSet =
    request.competitionIds && request.competitionIds.length > 0
      ? new Set(
          request.competitionIds
            .map((id) => (canonicalizeCompetitionId(id) || id.trim()).toLowerCase())
            .filter((id) => id && id !== 'all')
        )
      : null;

  const marketSet =
    request.markets && request.markets.length > 0 ? new Set(request.markets) : null;

  const seenMatches = new Set<string>();
  let under60Count = 0;
  const allowLowTier = Boolean(request.includeLowTier) || risk === 'bold';
  const hasWidenedLeg = slip.legs.some((l) => Boolean(l.isWidenedHigherPrice));

  for (const leg of slip.legs) {
    const isWidened = Boolean(leg.isWidenedHigherPrice);
    if (isDisabledRecommendationMarket(leg)) {
      reasons.push(`Disabled market ${leg.marketCode}`);
    }
    if (seenMatches.has(leg.matchId)) {
      reasons.push(`Duplicate match ${leg.matchId}`);
    }
    seenMatches.add(leg.matchId);

    const kickoffMs = Date.parse(leg.kickoffTime);
    if (!Number.isFinite(kickoffMs) || kickoffMs <= nowMs) {
      reasons.push(`Started or invalid kickoff for ${leg.matchId}`);
    }
    if (!options?.skipDayFilter && !matchesDayFilter(leg.kickoffTime, request.day)) {
      reasons.push(`Day mismatch (${request.day}) for ${leg.matchId}`);
    }
    if (request.sport !== 'all' && leg.sport !== request.sport) {
      reasons.push(`Sport mismatch (${request.sport}) for ${leg.matchId}`);
    }
    if (compSet && compSet.size > 0 && !compSet.has(leg.competitionId.toLowerCase())) {
      reasons.push(`League filter mismatch (${leg.competitionId})`);
    }
    if (marketSet && marketSet.size > 0 && !marketSet.has(leg.marketGroup)) {
      reasons.push(`Market filter mismatch (${leg.marketGroup})`);
    }
    if (request.minTier === 'HIGH' && leg.confidenceTier !== 'HIGH') {
      reasons.push(`Tier below HIGH (${leg.confidenceTier})`);
    } else if (leg.confidenceTier !== 'HIGH' && leg.confidenceTier !== 'MEDIUM' && leg.confidenceTier !== 'LOW') {
      reasons.push(`Unqualified tier (${leg.confidenceTier})`);
    }
    if (risk !== 'bold') {
      if (leg.confidenceTier === 'LOW' && !allowLowTier) {
        reasons.push(`Low tier allowed only in Risky mode or when Low tier is enabled (${leg.matchId})`);
      }
      if (leg.isSpeculative && !isWidened) {
        reasons.push(`Speculative pick allowed only in Risky mode (${leg.matchId})`);
      }
      if (leg.isExperimental || leg.marketGroup === 'goal_runs') {
        reasons.push(`Goal runs allowed only in Risky mode (${leg.matchId})`);
      }
      if (leg.passedBacktest === false && !isWidened) {
        reasons.push(`Unvalidated market allowed only in Risky mode (${leg.matchId})`);
      }
      if (leg.isRecommendedByFixtures === false && !isWidened) {
        reasons.push(`Non recommended pick allowed only in Risky mode (${leg.matchId})`);
      }
    }
    if (
      !Number.isFinite(leg.decimalOdds) ||
      leg.decimalOdds < SLIP_BUILDER_GLOBAL_BOUNDS.minLegOdds
    ) {
      reasons.push(`Odds below minimum ${SLIP_BUILDER_GLOBAL_BOUNDS.minLegOdds}`);
    }
    const legHardProbFloor = isWidened ? 0.45 - 1e-9 : SLIP_BUILDER_GLOBAL_BOUNDS.minCalibratedProbability;
    if (!Number.isFinite(leg.calibratedProbability) || leg.calibratedProbability < legHardProbFloor) {
      reasons.push(`Probability below ${isWidened ? '45%' : '50%'} hard floor`);
    }
    if (
      !leg.isAddedBoldLeg &&
      !isWidened &&
      leg.calibratedProbability < riskCfg.minCalibratedProbability - 1e-9
    ) {
      reasons.push(
        `Probability ${(leg.calibratedProbability * 100).toFixed(1)}% below ${riskCfg.label} floor`
      );
    }
    if (leg.calibratedProbability < 0.60 && !isWidened) {
      under60Count++;
    }
    if (request.oddsBasis === 'real') {
      if (leg.oddsSourceType !== 'real_bookmaker') {
        reasons.push(`Model fair leg in strict real price mode (${leg.matchId})`);
      } else if (
        leg.priceAgeMinutes === null ||
        leg.priceAgeMinutes === undefined ||
        leg.priceAgeMinutes > maxAge
      ) {
        reasons.push(`Stale price in real mode (${leg.priceAgeMinutes}m)`);
      }
    }
  }

  const maxAllowedUnder60 =
    riskCfg.maxUnder60Legs +
    (slip.legs.some((l) => l.isAddedBoldLeg) ? BOLD_LEG_CONFIG.maxAddedBoldLegs : 0);
  if (!hasWidenedLeg && under60Count > Math.max(riskCfg.maxUnder60Legs, maxAllowedUnder60)) {
    reasons.push(`Too many legs under 60% probability (${under60Count})`);
  }

  return { valid: reasons.length === 0, reasons };
}

export function pickBestBoldLegToAdd(
  slip: BuiltSlip,
  boldCandidates: SlipCandidateLeg[]
): SlipCandidateLeg | null {
  const existingAddedBold = slip.legs.filter((l) => l.isAddedBoldLeg || l.isBold).length;
  if (existingAddedBold >= BOLD_LEG_CONFIG.maxAddedBoldLegs) {
    return null;
  }

  const existingMatches = new Set(slip.legs.map((l) => l.matchId));
  const existingTeams = new Set<string>();
  for (const l of slip.legs) {
    if (l.homeTeamId) existingTeams.add(l.homeTeamId);
    if (l.awayTeamId) existingTeams.add(l.awayTeamId);
  }

  const eligible = boldCandidates.filter((c) => {
    if (existingMatches.has(c.matchId)) return false;
    if (existingTeams.has(c.homeTeamId) || existingTeams.has(c.awayTeamId)) return false;
    if (
      c.calibratedProbability < BOLD_LEG_CONFIG.minCalibratedProbability - 1e-9 ||
      c.calibratedProbability > BOLD_LEG_CONFIG.maxCalibratedProbability + 1e-9
    ) {
      return false;
    }
    return c.decimalOdds >= SLIP_BUILDER_GLOBAL_BOUNDS.minLegOdds;
  });

  if (eligible.length === 0) return null;

  eligible.sort((a, b) => {
    // Prefer real bookmaker odds, then highest calibrated probability within the 50-62% bold band, then highest edge/odds
    if (a.oddsSourceType !== b.oddsSourceType) {
      return a.oddsSourceType === 'real_bookmaker' ? -1 : 1;
    }
    const edgeDiff = (b.marketEdge ?? 0) - (a.marketEdge ?? 0);
    if (Math.abs(edgeDiff) > 0.008) return edgeDiff;
    if (Math.abs(b.calibratedProbability - a.calibratedProbability) > 0.005) {
      return b.calibratedProbability - a.calibratedProbability;
    }
    return b.decimalOdds - a.decimalOdds;
  });

  return {
    ...eligible[0],
    isBold: true,
    isAddedBoldLeg: true,
  };
}

export function addBoldLegToSlip(
  slip: BuiltSlip,
  boldCandidates: SlipCandidateLeg[],
  calibrationRows?: SlipCalibrationLegRow[]
): BuiltSlip | null {
  const chosen = pickBestBoldLegToAdd(slip, boldCandidates);
  if (!chosen) return null;

  const beforeOdds = slip.combinedOdds;
  const beforePct = slip.estimatedHitChancePct;
  const nextLegs = [...slip.legs, chosen];
  const boldCount = nextLegs.filter((l) => l.isAddedBoldLeg).length;

  const updated = buildSlipObject({
    legs: nextLegs,
    rank: slip.rank,
    targetOdds: slip.targetOdds,
    style: slip.style,
    riskLevel: slip.riskLevel,
    minTier: slip.minTier,
    nowIso: slip.createdAt,
    calibrationRows,
    isClosestFallback: slip.isClosestFallback,
    boldLegsAddedCount: boldCount,
  });

  const fmtBoldPct = (pct: number) => (pct < 1 ? pct.toFixed(2) : pct.toFixed(0));
  updated.slipId = slip.slipId;
  updated.boldDeltaText = `Odds ${formatOddsNumber(beforeOdds)} to ${formatOddsNumber(
    updated.combinedOdds
  )}, hit chance ${fmtBoldPct(beforePct)}% to ${fmtBoldPct(updated.estimatedHitChancePct)}%`;
  return updated;
}

export function removeBoldLegsFromSlip(
  slip: BuiltSlip,
  calibrationRows?: SlipCalibrationLegRow[]
): BuiltSlip {
  const remaining = slip.legs.filter((l) => !l.isAddedBoldLeg);
  if (remaining.length === slip.legs.length || remaining.length < SLIP_BUILDER_GLOBAL_BOUNDS.minLegs) {
    return slip;
  }

  const updated = buildSlipObject({
    legs: remaining,
    rank: slip.rank,
    targetOdds: slip.targetOdds,
    style: slip.style,
    riskLevel: slip.riskLevel,
    minTier: slip.minTier,
    nowIso: slip.createdAt,
    calibrationRows,
    isClosestFallback: slip.isClosestFallback,
    boldLegsAddedCount: 0,
    boldDeltaText: null,
  });
  updated.slipId = slip.slipId;
  return updated;
}
