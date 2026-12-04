import { SLIP_BUILDER_GLOBAL_BOUNDS } from '@/lib/tiers';
import { cleanDisplayText } from '@/lib/utils/formatText';
import { computeCalibratedSlipProbabilityFromRows, roundOdds } from './slipProbability';
import type {
  ConfirmedScannedSlipLeg,
  ModelHitTone,
  Stage2CalibrationRowCompact,
  Stage2LegAnalysis,
  Stage2SlipSummaryMetrics,
  Stage2SuggestionToggleMap,
  Stage2WeakestLegInfo,
} from './scannerTypes';
import type { SlipCandidateLeg } from './types';

export const HONEST_SLIP_NOTICE = 'No slip is safe';
export const RESPONSIBLE_GAMBLING_LINE = '18+ · Gamble responsibly · No guaranteed outcomes';

export function computeBreakEvenPct(odds: number | null | undefined): number | null {
  if (typeof odds !== 'number' || !Number.isFinite(odds) || odds <= 1) return null;
  return Math.round((1 / odds) * 1000) / 10;
}

export function getModelHitTone(
  modelHitPct: number | null | undefined,
  breakEvenPct: number | null | undefined
): ModelHitTone {
  if (
    typeof modelHitPct !== 'number' ||
    !Number.isFinite(modelHitPct) ||
    typeof breakEvenPct !== 'number' ||
    !Number.isFinite(breakEvenPct)
  ) {
    return 'neutral';
  }
  const modelRounded = Number(modelHitPct.toFixed(1));
  const beRounded = Number(breakEvenPct.toFixed(1));
  if (modelRounded > beRounded) return 'green';
  if (beRounded - modelRounded <= 3.0) return 'amber';
  return 'red';
}

export function getSafeBuilderTargetOdds(params: {
  combinedOdds?: number | null;
  totalOddsRead?: number | null;
}): number {
  const candidate =
    typeof params.combinedOdds === 'number' && Number.isFinite(params.combinedOdds) && params.combinedOdds > 1
      ? params.combinedOdds
      : typeof params.totalOddsRead === 'number' && Number.isFinite(params.totalOddsRead) && params.totalOddsRead > 1
      ? params.totalOddsRead
      : 2.0;
  const clamped = Math.max(
    SLIP_BUILDER_GLOBAL_BOUNDS.minTargetOdds,
    Math.min(SLIP_BUILDER_GLOBAL_BOUNDS.maxTargetOdds, candidate)
  );
  return roundOdds(clamped);
}

export function computeProductOdds(oddsList: Array<number | null | undefined>): number | null {
  if (oddsList.length === 0) return null;
  let product = 1;
  for (const raw of oddsList) {
    if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 1) {
      return null;
    }
    product *= raw;
  }
  return roundOdds(product);
}

export function buildDefaultToggles(
  legs: Stage2LegAnalysis[],
  preset: 'safer' | 'balanced'
): Stage2SuggestionToggleMap {
  const map: Stage2SuggestionToggleMap = {};
  for (const leg of legs) {
    if (leg.verdict === 'REMOVE') {
      map[leg.legId] = true;
    } else if (leg.verdict === 'CHANGE' && leg.alternative) {
      map[leg.legId] = preset === 'balanced';
    }
  }
  return map;
}

interface EffectiveLegEntry {
  leg: Stage2LegAnalysis;
  useAlternative: boolean;
  odds: number | null;
  isModelFair: boolean;
  calibratedProbability: number | null;
  selectionLabel: string;
  marketCode: string;
  tier: 'HIGH' | 'MEDIUM';
  isThinHistory: boolean;
  sampleMatchesCount: number;
  teamNewsPending: boolean;
}

function toCalibrationCandidateLeg(entry: EffectiveLegEntry): SlipCandidateLeg | null {
  if (entry.calibratedProbability === null || !Number.isFinite(entry.calibratedProbability)) {
    return null;
  }
  const matchLabel = `${entry.leg.homeTeam} vs ${entry.leg.awayTeam}`.trim();
  return {
    matchId: `${entry.leg.homeTeam}_${entry.leg.awayTeam}_${entry.leg.kickoffTime || entry.leg.legId}`,
    sport: 'football',
    matchLabel,
    homeTeamId: entry.leg.homeTeam.toLowerCase(),
    awayTeamId: entry.leg.awayTeam.toLowerCase(),
    homeTeamName: entry.leg.homeTeam,
    awayTeamName: entry.leg.awayTeam,
    competitionId: entry.leg.competitionId || entry.leg.competitionCode || entry.leg.league || 'football',
    competitionCode: entry.leg.competitionCode || entry.leg.league || 'FB',
    competitionName: entry.leg.league || entry.leg.competitionCode || 'Football',
    kickoffTime: entry.leg.kickoffTime || '',
    marketCode: entry.marketCode,
    marketGroup: 'total_goals',
    marketScope: 'Full match',
    marketName: entry.leg.canonicalLabel || entry.leg.rawMarketText || 'Market',
    selection: entry.selectionLabel,
    line: entry.useAlternative && entry.leg.alternative ? entry.leg.alternative.line : entry.leg.line,
    decimalOdds: entry.odds ?? Math.max(1.02, roundOdds(1 / Math.max(0.05, entry.calibratedProbability))),
    oddsSourceType: entry.isModelFair ? 'model_fair' : 'real_bookmaker',
    bookmakerName: entry.isModelFair ? 'Model fair odds' : 'Slip odds',
    observedAt: null,
    priceAgeMinutes: null,
    priceAgeLabel: entry.isModelFair ? 'Model fair odds' : 'User slip odds',
    calibratedProbability: entry.calibratedProbability,
    impliedProbability: null,
    marketEdge: null,
    expectedValue: null,
    confidenceTier: entry.tier,
    isTopPick: false,
    isExperimental: false,
    isBold: entry.calibratedProbability < 0.6,
    sampleMatchesCount: entry.sampleMatchesCount,
    isThinHistory: entry.isThinHistory,
    highUncertainty: entry.leg.dataQualityScore !== null ? entry.leg.dataQualityScore < 0.72 : false,
    teamNewsLowered: entry.teamNewsPending,
    teamNewsNote: entry.teamNewsPending ? 'Team news pending' : null,
    oneLineWhy: '',
    bookmakerQuotes: [],
    bestQuoteApplied: false,
  };
}

export function recomputeSlipSummaryFromToggles(params: {
  variant: 'current' | 'safer' | 'balanced' | 'custom';
  title: string;
  subtitle: string;
  legs: Stage2LegAnalysis[];
  toggles: Stage2SuggestionToggleMap;
  calibrationRows: Stage2CalibrationRowCompact[];
  baselineHitChancePct?: number | null;
}): Stage2SlipSummaryMetrics {
  const { variant, title, subtitle, legs, toggles, calibrationRows, baselineHitChancePct } = params;

  const includedEntries: EffectiveLegEntry[] = [];
  const includedLegIds: string[] = [];
  const droppedLegIds: string[] = [];
  const swappedLegIds: string[] = [];

  for (const leg of legs) {
    const toggleOn = Boolean(toggles[leg.legId]);
    if (leg.verdict === 'CHANGE' && leg.alternative && toggleOn) {
      swappedLegIds.push(leg.legId);
      includedLegIds.push(leg.legId);
      includedEntries.push({
        leg,
        useAlternative: true,
        odds: leg.alternative.odds,
        isModelFair: leg.alternative.oddsSource === 'model_fair',
        calibratedProbability: leg.alternative.calibratedProbability,
        selectionLabel: leg.alternative.selection,
        marketCode: leg.alternative.marketCode,
        tier: leg.alternative.tier === 'HIGH' ? 'HIGH' : 'MEDIUM',
        isThinHistory: leg.isThinHistory,
        sampleMatchesCount: leg.sampleMatchesCount ?? 15,
        teamNewsPending: leg.teamNewsPending,
      });
      continue;
    }

    if (leg.verdict !== 'CANT_ANALYSE' && !(leg.verdict === 'CHANGE' && leg.alternative) && toggleOn) {
      droppedLegIds.push(leg.legId);
      continue;
    }

    includedLegIds.push(leg.legId);
    includedEntries.push({
      leg,
      useAlternative: false,
      odds: leg.slipOdds,
      isModelFair: false,
      calibratedProbability: leg.calibratedProbability,
      selectionLabel: leg.selection,
      marketCode: leg.marketCode || 'UNKNOWN',
      tier: leg.tier === 'HIGH' ? 'HIGH' : 'MEDIUM',
      isThinHistory: leg.isThinHistory,
      sampleMatchesCount: leg.sampleMatchesCount ?? 15,
      teamNewsPending: leg.teamNewsPending,
    });
  }

  const combinedOdds = computeProductOdds(includedEntries.map((e) => e.odds));
  const modelFairLegsCount = includedEntries.filter((e) => e.isModelFair).length;
  const combinedOddsIsEstimate = modelFairLegsCount > 0;

  const candidateLegs = includedEntries
    .map(toCalibrationCandidateLeg)
    .filter((c): c is SlipCandidateLeg => c !== null);

  const unanalysedLegsCount = includedEntries.filter(
    (e) => e.calibratedProbability === null
  ).length;

  let rawJointProbability: number | null = null;
  let rawJointPct: number | null = null;
  let estimatedHitChance: number | null = null;
  let estimatedHitChancePct: number | null = null;
  let calibrationStatus: 'calibrated' | 'uncalibrated_small_sample' = 'uncalibrated_small_sample';
  let calibrationFactor = 1.0;
  let penaltiesApplied: string[] = [];

  if (candidateLegs.length > 0) {
    const cal = computeCalibratedSlipProbabilityFromRows(candidateLegs, calibrationRows);
    rawJointProbability = cal.rawJointProbability;
    rawJointPct = Math.round(cal.rawJointProbability * 1000) / 10;
    estimatedHitChance = cal.calibratedProbability;
    estimatedHitChancePct = Math.round(cal.calibratedProbability * 1000) / 10;
    calibrationStatus = cal.calibrationStatus;
    calibrationFactor = cal.calibrationFactor;
    penaltiesApplied = cal.penaltiesApplied.map((p) => cleanDisplayText(p));
  }

  const breakEvenPct = computeBreakEvenPct(combinedOdds);
  const modelHitTone = getModelHitTone(estimatedHitChancePct, breakEvenPct);
  const adjustmentNote =
    rawJointPct !== null &&
    estimatedHitChancePct !== null &&
    Math.abs(rawJointPct - estimatedHitChancePct) >= 0.1
      ? 'Adjusted for correlation and uncertainty'
      : null;

  const hitChanceDeltaPctPoints =
    typeof baselineHitChancePct === 'number' &&
    Number.isFinite(baselineHitChancePct) &&
    estimatedHitChancePct !== null
      ? Math.round((estimatedHitChancePct - baselineHitChancePct) * 10) / 10
      : null;

  const weakestLegs: Stage2WeakestLegInfo[] = includedEntries
    .filter((e) => e.calibratedProbability !== null)
    .sort((a, b) => (a.calibratedProbability ?? 1) - (b.calibratedProbability ?? 1))
    .slice(0, candidateLegs.length >= 3 ? 2 : 1)
    .map((e) => ({
      legId: e.leg.legId,
      matchLabel: cleanDisplayText(`${e.leg.homeTeam} vs ${e.leg.awayTeam}`),
      selection: cleanDisplayText(e.selectionLabel),
      calibratedProbability: e.calibratedProbability as number,
    }));

  const resolvedSubtitle =
    unanalysedLegsCount > 0 && candidateLegs.length > 0
      ? cleanDisplayText(
          `${subtitle} · Hit chance covers ${candidateLegs.length} analysed ${
            candidateLegs.length === 1 ? 'leg' : 'legs'
          }; ${unanalysedLegsCount} ${unanalysedLegsCount === 1 ? 'leg' : 'legs'} could not be analysed`
        )
      : cleanDisplayText(subtitle);

  return {
    variant,
    title: cleanDisplayText(title),
    subtitle: resolvedSubtitle,
    legsCount: includedEntries.length,
    analysedLegsCount: candidateLegs.length,
    unanalysedLegsCount,
    includedLegIds,
    droppedLegIds,
    swappedLegIds,
    combinedOdds,
    combinedOddsIsEstimate,
    modelFairLegsCount,
    rawJointProbability,
    rawJointPct,
    estimatedHitChance,
    estimatedHitChancePct,
    breakEvenPct,
    modelHitTone,
    adjustmentNote,
    hitChanceDeltaPctPoints,
    calibrationStatus,
    calibrationFactor,
    penaltiesApplied,
    weakestLegs,
    honestNotice: HONEST_SLIP_NOTICE,
    responsibleFooter: RESPONSIBLE_GAMBLING_LINE,
  };
}

export function buildConfirmedLegsFromToggles(
  analysis: {
    legs: Stage2LegAnalysis[];
  },
  confirmedLegsById: Map<string, ConfirmedScannedSlipLeg>,
  toggles: Stage2SuggestionToggleMap
): ConfirmedScannedSlipLeg[] {
  const out: ConfirmedScannedSlipLeg[] = [];
  for (const leg of analysis.legs) {
    const toggleOn = Boolean(toggles[leg.legId]);
    const base = confirmedLegsById.get(leg.legId);
    if (leg.verdict === 'CHANGE' && leg.alternative && toggleOn) {
      out.push({
        id: leg.legId,
        homeTeam: leg.homeTeam,
        awayTeam: leg.awayTeam,
        league: leg.league,
        kickoffDateTime: leg.kickoffTime || base?.kickoffDateTime || '',
        rawMarketText: leg.alternative.marketName,
        selection: leg.alternative.selection,
        line: leg.alternative.line,
        odds: leg.alternative.odds,
        marketCode: leg.alternative.marketCode,
        marketFamily: leg.alternative.marketFamily,
        canonicalLabel: leg.alternative.marketName,
        marketStatus: 'mapped',
        matchStatus: base?.matchStatus || 'matched',
        matchConfidence: base?.matchConfidence ?? 1,
        matchedFixtureId: base?.matchedFixtureId ?? null,
        matchedCompetitionCode: leg.competitionCode,
        matchedKickoffTime: leg.kickoffTime,
      });
      continue;
    }
    if (leg.verdict !== 'CANT_ANALYSE' && !(leg.verdict === 'CHANGE' && leg.alternative) && toggleOn) {
      continue;
    }
    if (base) {
      out.push(base);
    } else {
      out.push({
        id: leg.legId,
        homeTeam: leg.homeTeam,
        awayTeam: leg.awayTeam,
        league: leg.league,
        kickoffDateTime: leg.kickoffTime || '',
        rawMarketText: leg.rawMarketText,
        selection: leg.selection,
        line: leg.line,
        odds: leg.slipOdds,
        marketCode: leg.marketCode,
        marketFamily: leg.marketFamily,
        canonicalLabel: leg.canonicalLabel,
        marketStatus: leg.isUnsupportedOrUncovered ? 'unsupported' : 'mapped',
        matchStatus: leg.alreadyStarted ? 'already_started_or_finished' : 'matched',
        matchConfidence: 1,
        matchedFixtureId: null,
        matchedCompetitionCode: leg.competitionCode,
        matchedKickoffTime: leg.kickoffTime,
      });
    }
  }
  return out;
}

export function formatImprovedSlipAsText(params: {
  summary: Stage2SlipSummaryMetrics;
  legs: Stage2LegAnalysis[];
  toggles: Stage2SuggestionToggleMap;
  bookmakerName?: string | null;
}): string {
  const { summary, legs, toggles, bookmakerName } = params;
  const lines: string[] = [];
  const headerPrefix = bookmakerName ? `${cleanDisplayText(bookmakerName)} · ` : '';
  lines.push(`${headerPrefix}${summary.title}`);
  lines.push(
    `Legs: ${summary.legsCount} | Combined odds: ${
      summary.combinedOdds !== null
        ? `${summary.combinedOdds.toFixed(2)}${summary.combinedOddsIsEstimate ? ' (estimate)' : ''}`
        : 'N/A'
    } | Estimated hit chance: ${
      summary.estimatedHitChancePct !== null ? `${summary.estimatedHitChancePct.toFixed(1)}%` : 'N/A'
    }`
  );
  lines.push('');

  let legNum = 0;
  for (const leg of legs) {
    const toggleOn = Boolean(toggles[leg.legId]);
    if (leg.verdict !== 'CANT_ANALYSE' && !(leg.verdict === 'CHANGE' && leg.alternative) && toggleOn) {
      continue;
    }

    legNum++;
    if (leg.verdict === 'CHANGE' && leg.alternative && toggleOn) {
      const alt = leg.alternative;
      lines.push(
        `${legNum}. ${cleanDisplayText(leg.homeTeam)} vs ${cleanDisplayText(leg.awayTeam)} | ${cleanDisplayText(
          alt.selection
        )} | ${(alt.calibratedProbability * 100).toFixed(1)}% | ${alt.odds.toFixed(2)} (${cleanDisplayText(
          alt.priceLabel
        )})`
      );
    } else {
      const oddsStr = leg.slipOdds !== null ? leg.slipOdds.toFixed(2) : 'N/A';
      const probStr =
        leg.calibratedProbability !== null
          ? `${(leg.calibratedProbability * 100).toFixed(1)}%`
          : "Can't analyse";
      lines.push(
        `${legNum}. ${cleanDisplayText(leg.homeTeam)} vs ${cleanDisplayText(leg.awayTeam)} | ${cleanDisplayText(
          leg.selection
        )} | ${probStr} | ${oddsStr}`
      );
    }
  }

  lines.push('');
  lines.push(`${HONEST_SLIP_NOTICE}. ${RESPONSIBLE_GAMBLING_LINE}`);
  return lines.join('\n');
}
