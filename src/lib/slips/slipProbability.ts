import type { SlipBuildStyle, SlipRiskLevel } from '@/lib/tiers';
import {
  BOLD_LEG_CONFIG,
  normalizeSlipRiskLevel,
  SLIP_BUILDER_GLOBAL_BOUNDS,
  SLIP_RISK_RULES,
} from '@/lib/tiers';
import { isDisabledRecommendationMarket } from '@/lib/markets';
import {
  isBothTeamsCardsMarketCode,
  isBothTeamsCardsPromoted,
} from '@/lib/prediction/bothTeamsCards';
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
  SlipVariantKey,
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

function formatSlipKickoffUtcLabel(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return 'upcoming kickoff';
  const d = new Date(ms);
  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  const month = months[d.getUTCMonth()] || 'UTC';
  const day = d.getUTCDate();
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return cleanDisplayText(`${day} ${month} ${hh}:${mm} UTC`);
}

function computeHitChanceRangePct(
  legs: SlipCandidateLeg[],
  estimatedHitChancePct: number
): [number, number] {
  if (legs.length === 0) {
    return [estimatedHitChancePct, estimatedHitChancePct];
  }
  let relVarSum = 0;
  for (const l of legs) {
    const p = Math.max(0.05, Math.min(0.985, Number(l.calibratedProbability) || 0.5));
    const sampleN = Math.max(12, Number(l.sampleMatchesCount ?? 20));
    const spreadHalf =
      typeof l.uncertaintySpread === 'number' && Number.isFinite(l.uncertaintySpread) && l.uncertaintySpread > 0
        ? Math.min(0.14, Math.max(0.015, l.uncertaintySpread * 0.5))
        : Math.min(0.11, Math.max(0.015, 1.28 * Math.sqrt((p * (1 - p)) / sampleN)));
    const rel = spreadHalf / p;
    relVarSum += rel * rel;
  }
  const jointRelHalf = Math.min(0.55, Math.max(0.03, Math.sqrt(relVarSum)));
  const round1Pct = (v: number) => Math.round(v * 10) / 10;
  const lowPct = Math.min(
    estimatedHitChancePct,
    round1Pct(Math.max(0.1, estimatedHitChancePct * (1 - jointRelHalf)))
  );
  const highPct = Math.max(
    estimatedHitChancePct,
    round1Pct(Math.min(99.0, estimatedHitChancePct * (1 + jointRelHalf)))
  );
  return [lowPct, highPct];
}

const SAME_MATCH_CARD_CORR_MULT = 0.90;

function isCardMarketLeg(leg: Pick<SlipCandidateLeg, 'marketCode' | 'marketGroup'>): boolean {
  const code = String(leg.marketCode || '').toUpperCase();
  return (
    leg.marketGroup === 'cards' ||
    code.startsWith('CARDS_') ||
    code.startsWith('TEAM_CARDS_') ||
    code.startsWith('BOOKING_POINTS_')
  );
}

export function computeCorrelationAdjustment(legs: SlipCandidateLeg[]): {
  correlationMultiplier: number;
  extraSameLeagueSameDayPairs: number;
  extraHeavyFavoritePairs: number;
  extraTotalOverPairs: number;
  extraSameMatchCardPairs: number;
} {
  const corrCfg = SLIP_MODEL_CONFIG.sameLeagueSameDayCorrelation;
  const pairMult = corrCfg?.perPairDiscountMultiplier ?? 0.985;
  const favMult = corrCfg?.favoritePairDiscountMultiplier ?? 0.985;

  const leagueDayAll = new Map<string, number>();
  const leagueDayFav = new Map<string, number>();
  const leagueDayOver = new Map<string, number>();
  const matchCardLegs = new Map<string, { totalCardLegs: number; hasBothTeamsCards: boolean }>();

  let extraSameLeagueSameDayPairs = 0;
  let extraHeavyFavoritePairs = 0;
  let extraTotalOverPairs = 0;
  let extraSameMatchCardPairs = 0;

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

    if (l.matchId && isCardMarketLeg(l)) {
      const prev = matchCardLegs.get(l.matchId) || {
        totalCardLegs: 0,
        hasBothTeamsCards: false,
      };
      const isBtc = isBothTeamsCardsMarketCode(l.marketCode);
      if (prev.totalCardLegs >= 1 && (isBtc || prev.hasBothTeamsCards)) {
        extraSameMatchCardPairs++;
      }
      matchCardLegs.set(l.matchId, {
        totalCardLegs: prev.totalCardLegs + 1,
        hasBothTeamsCards: prev.hasBothTeamsCards || isBtc,
      });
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
  if (extraSameMatchCardPairs > 0) {
    mult *= Math.pow(SAME_MATCH_CARD_CORR_MULT, extraSameMatchCardPairs);
  }

  return {
    correlationMultiplier: roundProb(Math.max(0.75, Math.min(1.0, mult))),
    extraSameLeagueSameDayPairs,
    extraHeavyFavoritePairs,
    extraTotalOverPairs,
    extraSameMatchCardPairs,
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
  const corrBreakdownParts: string[] = [];
  if (corrInfo.extraSameLeagueSameDayPairs > 0) {
    corrBreakdownParts.push(
      `${corrInfo.extraSameLeagueSameDayPairs} same league day ${
        corrInfo.extraSameLeagueSameDayPairs === 1 ? 'pair' : 'pairs'
      }`
    );
  }
  if (corrInfo.extraSameMatchCardPairs > 0) {
    corrBreakdownParts.push(
      `${corrInfo.extraSameMatchCardPairs} same match card ${
        corrInfo.extraSameMatchCardPairs === 1 ? 'pair' : 'pairs'
      }`
    );
  }
  const correlationBreakdownText =
    corrBreakdownParts.length > 0
      ? cleanDisplayText(
          `Product ${rawPctText}% · Correlation factor x${correlationMultiplier.toFixed(
            3
          )} (${corrBreakdownParts.join(', ')}) → ${corrPctText}%`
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
  if (corrInfo.extraSameMatchCardPairs > 0) {
    penaltiesApplied.push(
      `Same match card correlation penalty x${Math.pow(
        SAME_MATCH_CARD_CORR_MULT,
        corrInfo.extraSameMatchCardPairs
      ).toFixed(3)} (${corrInfo.extraSameMatchCardPairs} ${
        corrInfo.extraSameMatchCardPairs === 1 ? 'pair' : 'pairs'
      })`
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
  const estimatedHitChancePct =
    calibratedProbability < 0.001
      ? Math.round(calibratedProbability * 100000) / 1000
      : calibratedProbability < 0.01
      ? Math.round(calibratedProbability * 10000) / 100
      : Math.round(calibratedProbability * 1000) / 10;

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
  variant?: SlipVariantKey;
  variantLabel?: 'Safest' | 'Balanced' | 'Max odds';
  bandId?: '1.50_to_1.55' | '1.55_to_1.60' | null;
  mutationDelta?: BuiltSlip['mutationDelta'];
}): BuiltSlip {
  const sortedLegs = [...params.legs]
    .sort((a, b) => new Date(a.kickoffTime).getTime() - new Date(b.kickoffTime).getTime())
    .map((l) => {
      if (l.oddsSourceType === 'model_fair') {
        const minOdds =
          typeof l.minimumRequiredOdds === 'number' && Number.isFinite(l.minimumRequiredOdds)
            ? l.minimumRequiredOdds
            : Math.max(1.03, roundOdds(1 / Math.max(0.02, l.calibratedProbability)));
        return {
          ...l,
          oddsSourceLabel: 'Fair odds (no live price)' as const,
          minimumRequiredOdds: minOdds,
          bookmakerName: 'Fair odds (no live price)',
          priceAgeLabel: 'Fair odds (no live price)',
        };
      }
      return {
        ...l,
        oddsSourceLabel: 'Bookmaker price' as const,
        minimumRequiredOdds: null,
      };
    });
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
  const isBookable = !includesModelFairOdds;
  const oddsSourceLabel: 'Bookmaker price' | 'Fair odds (no live price)' = includesModelFairOdds
    ? 'Fair odds (no live price)'
    : 'Bookmaker price';
  const fairTotalOdds = includesModelFairOdds ? combinedOdds : null;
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
  const isHighTarget = params.targetOdds >= 50 || combinedOdds >= 50;
  const winFrequencyNote = isHighTarget
    ? `At ${formatOddsNumber(combinedOdds)} odds this slip wins about 1 time in ${oneInX.toLocaleString(
        'en-US'
      )} (estimated hit chance ${cal.estimatedHitChancePct.toFixed(2)}%)`
    : null;
  const lotteryWarning = isHighTarget
    ? 'High odds accumulator warning: outcomes like this rarely land and behave like a long shot lottery ticket.'
    : null;
  const bookmakerCapNote =
    isHighTarget || sortedLegs.length >= 8
      ? 'Bookmakers cap maximum legs and maximum payout limits on large accumulators.'
      : null;

  const fairChancePct = Math.round((1 / Math.max(1.01, combinedOdds)) * 1000) / 10;
  const hitChanceRangePct = computeHitChanceRangePct(sortedLegs, cal.estimatedHitChancePct);

  const firstKickoffUtc = sortedLegs[0]?.kickoffTime || params.nowIso;
  const locksAtText = cleanDisplayText(
    `Slip locks at ${formatSlipKickoffUtcLabel(firstKickoffUtc)}`
  );

  const nowMsParsed = Date.parse(params.nowIso);
  const refNowMs = Number.isFinite(nowMsParsed) ? nowMsParsed : Date.now();
  const soonLeg = sortedLegs.find((l) => {
    const kMs = Date.parse(l.kickoffTime);
    return Number.isFinite(kMs) && kMs > refNowMs && kMs - refNowMs <= 30 * 60_000;
  });
  let startsSoonNotice: string | null = null;
  if (soonLeg) {
    const kMs = Date.parse(soonLeg.kickoffTime);
    const mins = Math.max(1, Math.ceil((kMs - refNowMs) / 60_000));
    startsSoonNotice = cleanDisplayText(
      `Kickoff notice: ${soonLeg.matchLabel} starts in ${mins} ${mins === 1 ? 'minute' : 'minutes'}.`
    );
  }

  const weakestLegLabel =
    sortedLegs.length >= 2
      ? cleanDisplayText(`${weakestLeg.matchLabel} ${weakestLeg.selection}`)
      : undefined;
  const summaryPctNum =
    cal.estimatedHitChancePct >= 1
      ? Math.round(cal.estimatedHitChancePct)
      : Number(cal.estimatedHitChancePct.toFixed(1));
  const summaryLine = cleanDisplayText(
    sortedLegs.length === 1
      ? `1 leg, ${summaryPctNum}% chance.`
      : `${sortedLegs.length} legs, ${summaryPctNum}% chance. Weakest leg: ${weakestLegLabel}.`
  );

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
    hitChanceRangePct,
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
    targetProximityLabel:
      isClosestFallback
        ? closestLabel || prox.label
        : params.bandId === '1.50_to_1.55'
        ? 'Within 1.50 to 1.55 band'
        : params.bandId === '1.55_to_1.60'
        ? 'Within 1.55 to 1.60 band'
        : closestLabel || prox.label,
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
    isBookable,
    oddsSourceLabel,
    fairTotalOdds,
    modelFairWarning: includesModelFairOdds
      ? `Play only if your bookmaker offers at least ${combinedOdds.toFixed(2)}. Lower is not worth it.`
      : null,
    averageMarketEdge,
    weakestLegMatchId: weakestLeg.matchId,
    weakestLegMarketCode: weakestLeg.marketCode,
    weakestLegLabel,
    variant: params.variant,
    variantLabel: params.variantLabel,
    bandId: params.bandId ?? null,
    firstKickoffUtc,
    locksAtText,
    startsSoonNotice,
    summaryLine,
    mutationDelta: params.mutationDelta ?? null,
    independenceNote: cleanDisplayText(
      `Combined hit chance starts from joint product (${(cal.rawJointProbability * 100).toFixed(
        1
      )}%), adjusts for same league day correlation (x${cal.correlationMultiplier.toFixed(
        3
      )} to ${(cal.correlationAdjustedProbability * 100).toFixed(
        1
      )}%), then applies thin history and uncertainty checks.`
    ),
    honestNotice:
      params.bandId === '1.50_to_1.55' || params.bandId === '1.55_to_1.60'
        ? 'At these odds a slip lands about 2 times in 3 at best.'
        : cleanDisplayText(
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
    'day' | 'sport' | 'competitionIds' | 'markets' | 'oddsBasis' | 'minTier' | 'riskLevel' | 'maxPriceAgeMinutes'
  >,
  options?: {
    nowMs?: number;
    skipDayFilter?: boolean;
    maxLegsAllowed?: number;
    minLegsAllowed?: number;
    minCombinedOdds?: number;
    maxCombinedOdds?: number;
    minLegProbabilityOverride?: number;
    strictRealOnly?: boolean;
  }
): { valid: boolean; reasons: string[] } {
  const reasons: string[] = [];
  const nowMs = options?.nowMs ?? Date.now();
  const maxAge = request.maxPriceAgeMinutes ?? SLIP_BUILDER_GLOBAL_BOUNDS.maxPriceAgeMinutes;
  const risk = normalizeSlipRiskLevel(request.riskLevel);
  const riskCfg = SLIP_RISK_RULES[risk];
  const minLegProbFloor =
    typeof options?.minLegProbabilityOverride === 'number'
      ? options.minLegProbabilityOverride
      : riskCfg.minCalibratedProbability;

  if (slip.legs.length < (options?.minLegsAllowed ?? SLIP_BUILDER_GLOBAL_BOUNDS.minLegs)) {
    reasons.push(`Fewer than ${options?.minLegsAllowed ?? SLIP_BUILDER_GLOBAL_BOUNDS.minLegs} leg`);
  }
  if (
    typeof options?.maxLegsAllowed === 'number' &&
    slip.legs.length > options.maxLegsAllowed
  ) {
    reasons.push(`Exceeds max legs (${options.maxLegsAllowed})`);
  }
  if (
    typeof options?.minCombinedOdds === 'number' &&
    slip.combinedOdds < options.minCombinedOdds - 1e-9
  ) {
    reasons.push(`Combined odds ${slip.combinedOdds.toFixed(2)} below ${options.minCombinedOdds.toFixed(2)}`);
  }
  if (
    typeof options?.maxCombinedOdds === 'number' &&
    slip.combinedOdds > options.maxCombinedOdds + 1e-9
  ) {
    reasons.push(`Combined odds ${slip.combinedOdds.toFixed(2)} above ${options.maxCombinedOdds.toFixed(2)}`);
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

  for (const leg of slip.legs) {
    if (isDisabledRecommendationMarket(leg)) {
      reasons.push(`Disabled market ${leg.marketCode}`);
    }
    if (isBothTeamsCardsMarketCode(leg.marketCode) && !isBothTeamsCardsPromoted()) {
      reasons.push(`Shadow-only market ${leg.marketCode}`);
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
      if (leg.confidenceTier === 'LOW') {
        reasons.push(`Low tier allowed only in Risky mode (${leg.matchId})`);
      }
      if (leg.isSpeculative) {
        reasons.push(`Speculative pick allowed only in Risky mode (${leg.matchId})`);
      }
      if (leg.isExperimental || leg.marketGroup === 'goal_runs') {
        reasons.push(`Goal runs allowed only in Risky mode (${leg.matchId})`);
      }
      if (leg.passedBacktest === false) {
        reasons.push(`Unvalidated market allowed only in Risky mode (${leg.matchId})`);
      }
    }
    if (
      !Number.isFinite(leg.decimalOdds) ||
      leg.decimalOdds < SLIP_BUILDER_GLOBAL_BOUNDS.minLegOdds
    ) {
      reasons.push(`Odds below minimum ${SLIP_BUILDER_GLOBAL_BOUNDS.minLegOdds}`);
    }
    if (
      !Number.isFinite(leg.calibratedProbability) ||
      leg.calibratedProbability < SLIP_BUILDER_GLOBAL_BOUNDS.minCalibratedProbability
    ) {
      reasons.push(`Probability below 50% hard floor`);
    }
    if (
      !leg.isAddedBoldLeg &&
      leg.calibratedProbability < minLegProbFloor - 1e-9
    ) {
      reasons.push(
        `Probability ${(leg.calibratedProbability * 100).toFixed(1)}% below ${riskCfg.label} floor`
      );
    }
    if (leg.calibratedProbability < 0.60) {
      under60Count++;
    }
    if (options?.strictRealOnly) {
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
  if (under60Count > Math.max(riskCfg.maxUnder60Legs, maxAllowedUnder60)) {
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

function isCandidateEligibleForMutation(
  cand: SlipCandidateLeg,
  currentLeg: SlipCandidateLeg,
  slip: BuiltSlip,
  nowMs: number
): boolean {
  if (cand.matchId !== currentLeg.matchId) return false;
  if (cand.marketCode === currentLeg.marketCode && cand.selection === currentLeg.selection) {
    return false;
  }
  if (isDisabledRecommendationMarket(cand)) return false;
  if (isBothTeamsCardsMarketCode(cand.marketCode) && !isBothTeamsCardsPromoted()) return false;
  const kMs = Date.parse(cand.kickoffTime);
  if (Number.isFinite(kMs) && kMs <= nowMs) return false;
  if (
    !Number.isFinite(cand.decimalOdds) ||
    cand.decimalOdds < SLIP_BUILDER_GLOBAL_BOUNDS.minLegOdds
  ) {
    return false;
  }
  if (
    !Number.isFinite(cand.calibratedProbability) ||
    cand.calibratedProbability < SLIP_BUILDER_GLOBAL_BOUNDS.minCalibratedProbability
  ) {
    return false;
  }
  if (slip.minTier === 'HIGH' && cand.confidenceTier !== 'HIGH') {
    return false;
  }
  const risk = normalizeSlipRiskLevel(slip.riskLevel);
  const riskCfg = SLIP_RISK_RULES[risk];
  if (risk !== 'bold') {
    if (
      cand.confidenceTier === 'LOW' ||
      cand.isSpeculative === true ||
      cand.isExperimental === true ||
      cand.marketGroup === 'goal_runs' ||
      cand.passedBacktest === false
    ) {
      return false;
    }
  }
  if (cand.calibratedProbability < riskCfg.minCalibratedProbability - 1e-9) {
    return false;
  }
  const under60IfReplaced = slip.legs.reduce(
    (cnt, l) =>
      cnt +
      ((l.matchId === currentLeg.matchId ? cand.calibratedProbability : l.calibratedProbability) <
      0.6
        ? 1
        : 0),
    0
  );
  if (under60IfReplaced > riskCfg.maxUnder60Legs) {
    return false;
  }
  return true;
}

/**
 * Replaces the weakest leg on the slip with the best higher-probability alternative
 * for that same fixture, recomputing correlation and hit chance range.
 */
export function makeSlipSafer(
  slip: BuiltSlip,
  candidatePoolForFixtures: SlipCandidateLeg[],
  calibrationRows?: SlipCalibrationLegRow[],
  nowIso?: string
): BuiltSlip | null {
  if (!slip || slip.legs.length === 0) return null;
  const effNowIso = nowIso || slip.createdAt || new Date().toISOString();
  const nowMs = Date.parse(effNowIso) || Date.now();

  const weakestLeg =
    slip.legs.find(
      (l) =>
        l.matchId === slip.weakestLegMatchId &&
        l.marketCode === slip.weakestLegMarketCode
    ) ||
    [...slip.legs].sort((a, b) => a.calibratedProbability - b.calibratedProbability)[0];

  if (!weakestLeg) return null;

  const alternatives = candidatePoolForFixtures.filter(
    (cand) =>
      isCandidateEligibleForMutation(cand, weakestLeg, slip, nowMs) &&
      cand.calibratedProbability > weakestLeg.calibratedProbability + 0.001
  );

  if (alternatives.length === 0) return null;

  alternatives.sort((a, b) => {
    const probDiff = b.calibratedProbability - a.calibratedProbability;
    if (Math.abs(probDiff) > 0.002) return probDiff;
    if (a.oddsSourceType !== b.oddsSourceType) {
      return a.oddsSourceType === 'real_bookmaker' ? -1 : 1;
    }
    return b.decimalOdds - a.decimalOdds;
  });

  const bestAlt = alternatives[0];
  const beforeHitChancePct = slip.estimatedHitChancePct;
  const beforeOdds = slip.combinedOdds;

  const nextLegs = slip.legs.map((l) =>
    l.matchId === weakestLeg.matchId && l.marketCode === weakestLeg.marketCode
      ? bestAlt
      : l
  );

  const updated = buildSlipObject({
    legs: nextLegs,
    rank: slip.rank,
    targetOdds: slip.targetOdds,
    style: slip.style,
    riskLevel: slip.riskLevel,
    minTier: slip.minTier,
    nowIso: effNowIso,
    calibrationRows,
    isClosestFallback: slip.isClosestFallback,
    closestWarningText: slip.closestWarningText,
    isBestForTarget: slip.isBestForTarget,
    variant: slip.variant,
    variantLabel: slip.variantLabel,
    mutationDelta: {
      action: 'make_safer',
      beforeHitChancePct,
      afterHitChancePct: 0,
      beforeOdds,
      afterOdds: 0,
      fromLabel: cleanDisplayText(weakestLeg.selection),
      toLabel: cleanDisplayText(bestAlt.selection),
    },
  });

  updated.slipId = `${slip.slipId}_safer`;
  if (updated.mutationDelta) {
    updated.mutationDelta.afterHitChancePct = updated.estimatedHitChancePct;
    updated.mutationDelta.afterOdds = updated.combinedOdds;
  }
  return updated;
}

/**
 * Reverse of makeSlipSafer: swaps a leg with a higher-odds alternative for that same
 * fixture (picking the option with highest hit chance per odds boost) and recomputes correlation.
 */
export function pushSlipOddsUp(
  slip: BuiltSlip,
  candidatePoolForFixtures: SlipCandidateLeg[],
  calibrationRows?: SlipCalibrationLegRow[],
  nowIso?: string
): BuiltSlip | null {
  if (!slip || slip.legs.length === 0) return null;
  const effNowIso = nowIso || slip.createdAt || new Date().toISOString();
  const nowMs = Date.parse(effNowIso) || Date.now();

  let bestSwap: {
    oldLeg: SlipCandidateLeg;
    newLeg: SlipCandidateLeg;
    score: number;
  } | null = null;

  for (const currentLeg of slip.legs) {
    const alts = candidatePoolForFixtures.filter(
      (cand) =>
        isCandidateEligibleForMutation(cand, currentLeg, slip, nowMs) &&
        cand.decimalOdds > currentLeg.decimalOdds + 0.01
    );

    for (const alt of alts) {
      const probRatio = alt.calibratedProbability / Math.max(0.05, currentLeg.calibratedProbability);
      const oddsGain = alt.decimalOdds / Math.max(1.01, currentLeg.decimalOdds);
      // Prefer strong probability retention paired with a clear odds lift
      const swapScore = probRatio * 2.0 + Math.min(1.5, oddsGain - 1.0) * 0.5;
      if (!bestSwap || swapScore > bestSwap.score) {
        bestSwap = { oldLeg: currentLeg, newLeg: alt, score: swapScore };
      }
    }
  }

  if (!bestSwap) return null;

  const beforeHitChancePct = slip.estimatedHitChancePct;
  const beforeOdds = slip.combinedOdds;
  const nextLegs = slip.legs.map((l) =>
    l.matchId === bestSwap!.oldLeg.matchId && l.marketCode === bestSwap!.oldLeg.marketCode
      ? bestSwap!.newLeg
      : l
  );

  const updated = buildSlipObject({
    legs: nextLegs,
    rank: slip.rank,
    targetOdds: slip.targetOdds,
    style: slip.style,
    riskLevel: slip.riskLevel,
    minTier: slip.minTier,
    nowIso: effNowIso,
    calibrationRows,
    isClosestFallback: slip.isClosestFallback,
    closestWarningText: slip.closestWarningText,
    isBestForTarget: slip.isBestForTarget,
    variant: slip.variant,
    variantLabel: slip.variantLabel,
    mutationDelta: {
      action: 'push_odds_up',
      beforeHitChancePct,
      afterHitChancePct: 0,
      beforeOdds,
      afterOdds: 0,
      fromLabel: cleanDisplayText(bestSwap.oldLeg.selection),
      toLabel: cleanDisplayText(bestSwap.newLeg.selection),
    },
  });

  updated.slipId = `${slip.slipId}_oddsup`;
  if (updated.mutationDelta) {
    updated.mutationDelta.afterHitChancePct = updated.estimatedHitChancePct;
    updated.mutationDelta.afterOdds = updated.combinedOdds;
  }
  return updated;
}

