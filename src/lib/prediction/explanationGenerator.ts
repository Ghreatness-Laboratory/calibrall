// CALIBRALL: Deterministic Template-Based Written Match Explanations
// Builds 2 to 4 sentence explanations strictly from ONE active pick object and real model data.
// Zero LLM calls, zero invented facts, zero hyphens/underscores in user-facing output.
// Enforces market-specific evidence boundaries (MARKET_EVIDENCE_FIELDS) and runtime validation.

import {
  ConfidenceTier,
  ExplanationDriverTile,
  Fixture,
  FixtureContext,
  H2HPanelData,
  MarketBoardEntry,
  MarketBoardReason,
  MarketPrediction,
  WrittenMatchAlternate,
  WrittenMatchExplanation,
} from '@/types';
import { cleanDisplayText, containsObjectObject, getTeamName } from '@/lib/utils/formatText';
import { getEquivalentCanonicalKey } from './marketMonitor';
import { getLeagueCalibratedConfig, getLeagueCapabilities } from './calibratedParams';
import {
  resolveBasketballMarketLabelAndScope,
  resolveFootballMarketLabelAndScope,
} from './marketCatalog';
import { isHighestScoringHalfDropped } from './featureFlags';
import {
  compareFootballPicksByRank,
  getAlternatePickFamily,
  getMarketEvidenceFamily,
  isEvidenceFieldAllowed,
  resolveBasketballTargetScope,
  resolveFootballTargetScope,
  validateExplanationConsistency,
  type FootballTargetScope,
  type MarketEvidenceFamily,
} from './explanationValidator';
import type { BasketballGameEvaluation, BasketballPickCandidate } from '@/lib/basketball/picker';
import {
  HSH_EXPERIMENTAL_MIN_PROBABILITY,
  isDisabledRecommendationMarket,
  isHighestScoringHalfMarket,
} from '@/lib/markets';

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function plural(n: number, singular: string, pluralWord: string): string {
  return `${n} ${n === 1 ? singular : pluralWord}`;
}

function tierToDisplayLabel(tier?: string | null): string {
  const upper = String(tier || '').toUpperCase();
  if (upper === 'HIGH' || upper === 'SAFE') return 'High';
  if (upper === 'MEDIUM' || upper === 'MODERATE') return 'Medium';
  return 'Low';
}

function pct(prob: number): string {
  return `${(prob * 100).toFixed(1)}%`;
}

function splitFirstSentence(fullSummary: string): string {
  const cleaned = cleanDisplayText(fullSummary).trim();
  if (!cleaned) return '';
  const match = cleaned.match(/^(.+?[.!?])(?:\s+|$)/);
  return match ? match[1].trim() : cleaned;
}

function getEffectiveFootballProb(p: MarketPrediction): number {
  return isFiniteNum(p.calibratedProbability) ? p.calibratedProbability : p.modelProbability;
}

function resolveThresholdForPrediction(p: MarketPrediction): number {
  if (
    p.optionType === 'multi_goals' ||
    p.optionType === 'team_multi_goals' ||
    p.optionType === 'first_half_multi_goals' ||
    p.optionType === 'goal_runs'
  ) {
    return 0.60;
  }
  return 0.70;
}

function classifyPredictionBoardReason(
  p: MarketPrediction,
  isTopPick: boolean,
  isThinHistory: boolean
): {
  recommended: boolean;
  isTopPick: boolean;
  isExperimental: boolean;
  experimentalLabel?: string;
  reasonNotRecommended?: MarketBoardReason;
} {
  if (isHighestScoringHalfMarket(p)) {
    // Never recommended or a top pick. Shown on Markets only, as Experimental and not validated.
    const hshProb = getEffectiveFootballProb(p);
    return {
      recommended: false,
      isTopPick: false,
      isExperimental: true,
      experimentalLabel: 'Experimental, not validated',
      reasonNotRecommended:
        isThinHistory
          ? 'not enough history'
          : hshProb < HSH_EXPERIMENTAL_MIN_PROBABILITY
          ? 'below the confidence threshold'
          : 'experimental, not validated',
    };
  }

  if (isDisabledRecommendationMarket(p)) {
    return {
      recommended: false,
      isTopPick: false,
      isExperimental: false,
      reasonNotRecommended: 'disabled by policy',
    };
  }

  if (isThinHistory) {
    const isExp = p.optionType === 'goal_runs' || Boolean(p.experimentalLabel);
    return {
      recommended: false,
      isTopPick: false,
      isExperimental: isExp,
      experimentalLabel: isExp ? (p.experimentalLabel || 'Experimental') : undefined,
      reasonNotRecommended: 'not enough history',
    };
  }

  const calProb = getEffectiveFootballProb(p);
  const threshold = resolveThresholdForPrediction(p);

  if (p.optionType === 'goal_runs' || p.marketCategory === 'goal_runs') {
    return {
      recommended: false,
      isTopPick: false,
      isExperimental: true,
      experimentalLabel: p.experimentalLabel || 'Experimental',
      reasonNotRecommended: calProb < threshold ? 'below the confidence threshold' : 'not enough history',
    };
  }

  if (isTopPick) {
    return {
      recommended: true,
      isTopPick: true,
      isExperimental: false,
    };
  }

  const isQualifiedAlt =
    p.isValidated &&
    !p.isSpeculative &&
    !p.sanityTripwire &&
    (p.rankingScore ?? 0) > 0 &&
    (p.qualificationStatus === 'QUALIFIED_VALUE' || p.qualificationStatus === 'QUALIFIED_PROBABILITY');

  if (isQualifiedAlt) {
    return {
      recommended: true,
      isTopPick: false,
      isExperimental: false,
    };
  }

  if (p.abstainReason && /no data|missing/i.test(p.abstainReason)) {
    return {
      recommended: false,
      isTopPick: false,
      isExperimental: false,
      reasonNotRecommended: 'no data for this market',
    };
  }

  if (p.isSpeculative) {
    return {
      recommended: false,
      isTopPick: false,
      isExperimental: Boolean(p.experimentalLabel),
      experimentalLabel: p.experimentalLabel,
      reasonNotRecommended: calProb < threshold ? 'below the confidence threshold' : 'disabled by policy',
    };
  }

  if (!p.isValidated) {
    const wfMatches = p.evidence?.walkForwardValidation?.matches ?? 30;
    return {
      recommended: false,
      isTopPick: false,
      isExperimental: false,
      reasonNotRecommended: wfMatches < 30 ? 'not enough history' : 'disabled by policy',
    };
  }

  return {
    recommended: false,
    isTopPick: false,
    isExperimental: false,
    reasonNotRecommended: 'below the confidence threshold',
  };
}

export function buildFootballMarketBoard(params: {
  fixture?: Fixture;
  predictions: MarketPrediction[];
  topPick: MarketPrediction | null;
  context?: FixtureContext;
  isThinHistory?: boolean;
  isStaleData?: boolean;
}): MarketBoardEntry[] {
  const { fixture, predictions, topPick, context, isThinHistory = false, isStaleData = false } = params;
  const compCode = fixture?.competition?.code || context?.competitionCode || 'PL';
  const cap = context?.leagueCapabilities || getLeagueCapabilities(compCode);
  const home = getTeamName(fixture ? fixture.homeTeam : context?.homeTeamName, 'Home');
  const away = getTeamName(fixture ? fixture.awayTeam : context?.awayTeamName, 'Away');

  const entries: MarketBoardEntry[] = [];
  const seenCodes = new Set<string>();

  const orderedPredictions = [...predictions].sort((a, b) => {
    const aIsTop = topPick && a.marketCode === topPick.marketCode ? 1 : 0;
    const bIsTop = topPick && b.marketCode === topPick.marketCode ? 1 : 0;
    if (bIsTop !== aIsTop) return bIsTop - aIsTop;
    return compareFootballPicksByRank(a, b);
  });

  for (const p of orderedPredictions) {
    if (seenCodes.has(p.marketCode)) continue;
    seenCodes.add(p.marketCode);
    const calProb = getEffectiveFootballProb(p);
    const isTop = Boolean(topPick && p.marketCode === topPick.marketCode);
    const classification = classifyPredictionBoardReason(p, isTop, isThinHistory);
    const scopedLabel = resolveFootballMarketLabelAndScope({
      marketCode: p.marketCode,
      optionType: p.optionType,
      marketCategory: p.marketCategory,
      rawMarketName: p.marketName,
      rawSelection: p.selection,
      homeTeam: home,
      awayTeam: away,
      line: p.line,
      period: p.period,
      side: p.side,
      multiGoalsMeta: p.multiGoalsMeta,
    });
    const resolvedScope =
      p.marketScope && !containsObjectObject(p.marketScope)
        ? cleanDisplayText(p.marketScope)
        : scopedLabel.marketScope;
    const isTeamLegacy =
      !p.selection.toLowerCase().includes('team ') &&
      (scopedLabel.marketScope !== 'Match goals' &&
        scopedLabel.marketScope !== 'Match multi goals' &&
        scopedLabel.marketScope !== 'Match corners' &&
        scopedLabel.marketScope !== 'Match cards' &&
        scopedLabel.marketName.toLowerCase().includes('team '));
    const h2hApplied = Boolean(
      (p.h2hWeightApplied ?? 0) > 0 &&
        isFiniteNum(p.h2hDelta) &&
        Math.abs(p.h2hDelta) >= 0.001
    );
    const calRounded = isFiniteNum(calProb) ? Number(calProb.toFixed(4)) : null;
    const rawWithoutH2H = isFiniteNum(p.baselineProbabilityWithoutH2H)
      ? Number(p.baselineProbabilityWithoutH2H.toFixed(4))
      : calRounded;
    const rawWithH2H = isFiniteNum(p.h2hAdjustedProbability)
      ? Number(p.h2hAdjustedProbability.toFixed(4))
      : calRounded;
    const probWithoutH2H = h2hApplied ? rawWithoutH2H : calRounded;
    const probWithH2H = h2hApplied ? rawWithH2H : calRounded;
    const deltaH2H = h2hApplied && probWithoutH2H !== null && probWithH2H !== null
      ? Number((probWithH2H - probWithoutH2H).toFixed(4))
      : 0;

    entries.push({
      marketCode: p.marketCode,
      marketName:
        p.marketName && !containsObjectObject(p.marketName)
          ? cleanDisplayText(p.marketName)
          : scopedLabel.marketName,
      marketScope: resolvedScope,
      optionType: p.optionType,
      marketCategory: p.marketCategory,
      selection:
        isTeamLegacy || containsObjectObject(p.selection)
          ? scopedLabel.selection
          : cleanDisplayText(p.selection),
      calibratedProbability: calRounded,
      recommended: classification.recommended,
      isTopPick: classification.isTopPick,
      isExperimental: classification.isExperimental,
      experimentalLabel: classification.experimentalLabel,
      reasonNotRecommended: classification.reasonNotRecommended,
      probabilityWithoutH2H: probWithoutH2H,
      probabilityWithH2H: probWithH2H,
      h2hDelta: deltaH2H,
      h2hPromoted: Boolean(p.h2hPromotedForMarket),
      confidenceTier: p.confidenceTier,
      line: p.line,
      isValidated: p.isValidated,
    });
  }

  // Always disclose disabled-by-policy Under cards market
  if (!seenCodes.has('CARDS_UNDER')) {
    seenCodes.add('CARDS_UNDER');
    entries.push({
      marketCode: 'CARDS_UNDER',
      marketName: 'Match cards (Under)',
      marketScope: 'Match cards',
      optionType: 'bookings',
      marketCategory: 'bookings',
      selection: 'Match cards: Under cards',
      calibratedProbability: null,
      recommended: false,
      isTopPick: false,
      isExperimental: false,
      reasonNotRecommended: 'disabled by policy',
    });
  }

  // Ensure every supported market family appears even if omitted due to thin history or league capability gaps
  const ensureFallbackMarket = (
    predicate: (p: MarketPrediction) => boolean,
    fallback: Omit<MarketBoardEntry, 'recommended' | 'isExperimental' | 'isTopPick'> & {
      reasonWhenNoData: MarketBoardReason;
      isExperimental?: boolean;
      experimentalLabel?: string;
    }
  ) => {
    if (predictions.some(predicate) || seenCodes.has(fallback.marketCode)) return;
    seenCodes.add(fallback.marketCode);
    const fbScoped = resolveFootballMarketLabelAndScope({
      marketCode: fallback.marketCode,
      optionType: fallback.optionType,
      marketCategory: fallback.marketCategory,
      rawMarketName: fallback.marketName,
      rawSelection: fallback.selection,
      homeTeam: home,
      awayTeam: away,
    });
    entries.push({
      marketCode: fallback.marketCode,
      marketName: cleanDisplayText(fbScoped.marketName || fallback.marketName),
      marketScope: fallback.marketScope || fbScoped.marketScope,
      optionType: fallback.optionType,
      marketCategory: fallback.marketCategory,
      selection: cleanDisplayText(fbScoped.selection || fallback.selection),
      calibratedProbability: null,
      recommended: false,
      isTopPick: false,
      isExperimental: Boolean(fallback.isExperimental),
      experimentalLabel: fallback.isExperimental ? (fallback.experimentalLabel || 'Experimental') : undefined,
      reasonNotRecommended: isThinHistory
        ? 'not enough history'
        : isStaleData
        ? 'no data for this market'
        : fallback.reasonWhenNoData,
    });
  };

  ensureFallbackMarket((p) => p.optionType === 'win', {
    marketCode: '1X2_HOME',
    marketName: 'Match result',
    optionType: 'win',
    selection: `${home} win`,
    marketCategory: 'match_result',
    calibratedProbability: null,
    reasonWhenNoData: 'not enough history',
  });
  ensureFallbackMarket((p) => p.optionType === 'draw', {
    marketCode: '1X2_DRAW',
    marketName: 'Match result',
    optionType: 'draw',
    selection: 'Draw',
    marketCategory: 'match_result',
    calibratedProbability: null,
    reasonWhenNoData: 'not enough history',
  });
  ensureFallbackMarket((p) => p.optionType === 'double_chance', {
    marketCode: 'DC_1X',
    marketName: 'Double chance',
    optionType: 'double_chance',
    selection: `${home} or draw`,
    marketCategory: 'double_chance',
    calibratedProbability: null,
    reasonWhenNoData: 'not enough history',
  });
  ensureFallbackMarket((p) => p.optionType === 'over_under_goals' && p.marketCategory === 'total_goals', {
    marketCode: 'TOTAL_GOALS_O25',
    marketName: 'Over / under goals',
    optionType: 'over_under_goals',
    selection: 'Over 2.5 goals',
    marketCategory: 'total_goals',
    calibratedProbability: null,
    reasonWhenNoData: 'not enough history',
  });
  ensureFallbackMarket((p) => p.optionType === 'both_teams_to_score', {
    marketCode: 'BTTS_YES',
    marketName: 'Both teams to score',
    optionType: 'both_teams_to_score',
    selection: 'BTTS: yes',
    marketCategory: 'btts',
    calibratedProbability: null,
    reasonWhenNoData: 'not enough history',
  });
  ensureFallbackMarket((p) => p.optionType === 'asian_handicap', {
    marketCode: 'AH_HOME_0',
    marketName: 'Asian handicap',
    optionType: 'asian_handicap',
    selection: `${home} 0`,
    marketCategory: 'handicap',
    calibratedProbability: null,
    reasonWhenNoData: 'not enough history',
  });
  ensureFallbackMarket((p) => p.optionType === 'corners', {
    marketCode: 'CORNERS_O95',
    marketName: 'Corners',
    optionType: 'corners',
    selection: 'Over 9.5 corners',
    marketCategory: 'total_corners',
    calibratedProbability: null,
    reasonWhenNoData: cap.hasCorners ? 'not enough history' : 'no data for this market',
  });
  ensureFallbackMarket((p) => p.optionType === 'bookings', {
    marketCode: 'CARDS_O45',
    marketName: 'Cards (Over)',
    optionType: 'bookings',
    selection: 'Over 4.5 cards',
    marketCategory: 'bookings',
    calibratedProbability: null,
    reasonWhenNoData: cap.hasCards ? 'not enough history' : 'no data for this market',
  });
  if (!isHighestScoringHalfDropped()) {
    ensureFallbackMarket((p) => p.optionType === 'highest_scoring_half', {
      marketCode: 'HSH_2ND',
      marketName: 'Highest scoring half',
      optionType: 'highest_scoring_half',
      selection: 'Highest scoring half: 2nd half',
      marketCategory: 'half_time',
      calibratedProbability: null,
      reasonWhenNoData: cap.hasHalfTimeGoals ? 'not enough history' : 'no data for this market',
    });
  }
  ensureFallbackMarket((p) => p.optionType === 'first_half_goals', {
    marketCode: 'FH_GOALS_O05',
    marketName: '1st half goals',
    optionType: 'first_half_goals',
    selection: '1st half over 0.5 goals',
    marketCategory: 'half_time',
    calibratedProbability: null,
    reasonWhenNoData: cap.hasHalfTimeGoals ? 'not enough history' : 'no data for this market',
  });
  ensureFallbackMarket((p) => p.optionType === 'second_half_result', {
    marketCode: '2H_RESULT_HOME',
    marketName: '2nd half result',
    optionType: 'second_half_result',
    selection: `2nd half: ${home} win`,
    marketCategory: 'half_time',
    calibratedProbability: null,
    reasonWhenNoData: cap.hasHalfTimeGoals ? 'not enough history' : 'no data for this market',
  });
  ensureFallbackMarket((p) => p.optionType === 'multi_goals', {
    marketCode: 'MULTI_GOALS_1_3',
    marketName: 'Multi goals',
    optionType: 'multi_goals',
    selection: 'Multi goals 1 to 3',
    marketCategory: 'multi_goals',
    calibratedProbability: null,
    reasonWhenNoData: 'not enough history',
  });
  ensureFallbackMarket((p) => p.optionType === 'first_half_multi_goals', {
    marketCode: 'FH_MULTI_GOALS_0_1',
    marketName: '1st half multi goals',
    optionType: 'first_half_multi_goals',
    selection: '1st half multi goals 0 to 1',
    marketCategory: 'multi_goals',
    calibratedProbability: null,
    reasonWhenNoData: cap.hasHalfTimeGoals ? 'not enough history' : 'no data for this market',
  });
  ensureFallbackMarket((p) => p.optionType === 'goal_runs', {
    marketCode: 'GOAL_RUN_2_YES',
    marketName: 'Any team scores 2 goals in a row',
    optionType: 'goal_runs',
    selection: 'Any team scores 2 goals in a row: Yes',
    marketCategory: 'goal_runs',
    calibratedProbability: null,
    isExperimental: true,
    experimentalLabel: 'Experimental',
    reasonWhenNoData: 'not enough history',
  });

  return entries;
}

function buildBasketballMarketBoard(params: {
  evaluation: BasketballGameEvaluation;
  topPick: BasketballPickCandidate | null;
  homeTeam?: string;
  awayTeam?: string;
}): MarketBoardEntry[] {
  const { evaluation, topPick, homeTeam, awayTeam } = params;
  const picks = evaluation.picks || [];
  const entries: MarketBoardEntry[] = [];
  const seenCodes = new Set<string>();

  const ordered = [...picks].sort((a, b) => {
    const aTop = topPick && a.marketCode === topPick.marketCode ? 1 : 0;
    const bTop = topPick && b.marketCode === topPick.marketCode ? 1 : 0;
    if (bTop !== aTop) return bTop - aTop;
    return b.calibratedProbability - a.calibratedProbability;
  });

  for (const p of ordered) {
    if (seenCodes.has(p.marketCode)) continue;
    seenCodes.add(p.marketCode);
    const isTop = Boolean(topPick && p.marketCode === topPick.marketCode);
    const isQual = p.tier !== 'ABSTAIN' && p.tier !== 'SPECULATIVE';
    const isRecommended = isTop || isQual;
    let reason: MarketBoardReason | undefined = undefined;
    if (!isRecommended) {
      if (evaluation.needsHistory) {
        reason = 'not enough history';
      } else {
        reason = 'below the confidence threshold';
      }
    }
    const scopedLabel = resolveBasketballMarketLabelAndScope({
      marketCategory: p.marketCategory,
      side: p.side,
      isOver: !/\bunder\b/i.test(p.selection),
      line: p.line,
      rawSelection: p.selection,
      homeTeam,
      awayTeam,
    });
    entries.push({
      marketCode: p.marketCode,
      marketName: scopedLabel.marketName,
      marketScope: p.marketScope || scopedLabel.marketScope,
      optionType: p.marketCategory,
      marketCategory: p.marketCategory,
      selection: scopedLabel.selection,
      calibratedProbability: isFiniteNum(p.calibratedProbability)
        ? Number(p.calibratedProbability.toFixed(4))
        : null,
      recommended: isRecommended,
      isTopPick: isTop,
      isExperimental: false,
      reasonNotRecommended: reason,
    });
  }

  return entries;
}

function deriveFootballHeadlineReason(
  topPick: MarketPrediction | null,
  predictions: MarketPrediction[],
  explicitReason?: string
): string | undefined {
  const raw = explicitReason || topPick?.headlineSelectionReason;
  if (raw && raw.trim().length > 0) return cleanDisplayText(raw.trim());
  if (!topPick) return undefined;

  const topProb = getEffectiveFootballProb(topPick);
  const hasPricedEv = Boolean(
    isFiniteNum(topPick.marketOdds) &&
      topPick.marketOdds > 1.0 &&
      isFiniteNum(topPick.expectedValue) &&
      topPick.expectedValue > 0
  );

  const higherProbAlt = predictions.find(
    (p) =>
      p.marketCode !== topPick.marketCode &&
      isFiniteNum(getEffectiveFootballProb(p)) &&
      getEffectiveFootballProb(p) > topProb + 0.0025
  );

  if (higherProbAlt) {
    if (hasPricedEv) {
      const evPct = ((topPick.expectedValue ?? 0) * 100).toFixed(1);
      return cleanDisplayText(
        `Selected ahead of higher probability alternates because verified market odds (${topPick.marketOdds!.toFixed(
          2
        )}) generate +${evPct}% expected value.`
      );
    }
    const baseRef = Math.max(0.05, topPick.competitionBaseRate ?? topPick.baselineProbability ?? 0.5);
    const relLiftPct = Math.max(0, ((topProb - baseRef) / baseRef) * 100).toFixed(0);
    return cleanDisplayText(
      `Selected ahead of higher probability alternates because its +${relLiftPct}% lift over league base rate and calibrated confidence outrank raw probability alone.`
    );
  }
  return undefined;
}

export function selectTopFootballAlternates(
  predictions: MarketPrediction[],
  topPick: MarketPrediction | null,
  options?: { headlineSelectionReason?: string; homeTeam?: string; awayTeam?: string }
): WrittenMatchAlternate[] {
  const seenCodes = new Set<string>();
  const seenSelections = new Set<string>();
  const seenCanonicalKeys = new Set<string>();
  const seenFamilies = new Set<string>();

  if (topPick) {
    seenCodes.add(topPick.marketCode);
    seenSelections.add(cleanDisplayText(topPick.selection).toLowerCase());
    seenCanonicalKeys.add(getEquivalentCanonicalKey(topPick.marketCode, topPick.selection));
    seenFamilies.add(getAlternatePickFamily(topPick));
  }

  const topProb = topPick ? getEffectiveFootballProb(topPick) : null;
  const hasSelectionReason = Boolean(
    options?.headlineSelectionReason || topPick?.headlineSelectionReason
  );

  const isQualifiedAlt = (p: MarketPrediction): boolean =>
    Boolean(p.isValidated !== false) &&
    !p.sanityTripwire &&
    !p.isSpeculative &&
    p.confidenceTier !== 'LOW' &&
    (p.qualificationStatus === 'QUALIFIED_VALUE' || p.qualificationStatus === 'QUALIFIED_PROBABILITY') &&
    (p.rankingScore ?? 0) > 0;

  const isSecondaryValidAlt = (p: MarketPrediction): boolean =>
    Boolean(p.isValidated !== false) &&
    !p.sanityTripwire &&
    !p.isSpeculative &&
    p.confidenceTier !== 'LOW' &&
    getEffectiveFootballProb(p) >= 0.55;

  const altTier = (p: MarketPrediction): number =>
    isQualifiedAlt(p) ? 0 : isSecondaryValidAlt(p) ? 1 : 2;

  const sorted = [...predictions].sort((a, b) => {
    const tierDiff = altTier(a) - altTier(b);
    if (tierDiff !== 0) return tierDiff;
    const checksDiff = (b.scorecardChecksPassed ?? -1) - (a.scorecardChecksPassed ?? -1);
    if (checksDiff !== 0) return checksDiff;
    return compareFootballPicksByRank(a, b);
  });

  const out: WrittenMatchAlternate[] = [];
  for (const p of sorted) {
    if (out.length >= 2) break;
    if (isDisabledRecommendationMarket(p)) continue;
    if (seenCodes.has(p.marketCode)) continue;
    if (p.isSpeculative) continue;
    if (p.marketCategory === 'multi_goals' && (p.rankingScore ?? 0) <= 0) continue;

    const altFamily = getAlternatePickFamily(p);
    if (seenFamilies.has(altFamily)) continue;

    const scopedLabel = resolveFootballMarketLabelAndScope({
      marketCode: p.marketCode,
      optionType: p.optionType,
      marketCategory: p.marketCategory,
      rawMarketName: p.marketName,
      rawSelection: p.selection,
      homeTeam: options?.homeTeam,
      awayTeam: options?.awayTeam,
      line: p.line,
      period: p.period,
      side: p.side,
      multiGoalsMeta: p.multiGoalsMeta,
    });
    const isTeamLegacy =
      !p.selection.toLowerCase().includes('team ') &&
      scopedLabel.marketName.toLowerCase().includes('team ');

    const selClean =
      isTeamLegacy || containsObjectObject(p.selection)
        ? scopedLabel.selection
        : cleanDisplayText(p.selection);
    const selLower = selClean.toLowerCase();
    if (seenSelections.has(selLower)) continue;

    const canonKey = getEquivalentCanonicalKey(p.marketCode, selClean);
    if (canonKey && canonKey !== 'UNKNOWN' && seenCanonicalKeys.has(canonKey)) continue;

    const effProb = getEffectiveFootballProb(p);
    if (!isFiniteNum(effProb) || effProb <= 0) continue;

    if (!hasSelectionReason && topProb !== null && effProb - topProb > 0.0025) {
      continue;
    }

    seenCodes.add(p.marketCode);
    seenSelections.add(selLower);
    seenFamilies.add(altFamily);
    if (canonKey && canonKey !== 'UNKNOWN') seenCanonicalKeys.add(canonKey);

    out.push({
      marketCode: p.marketCode,
      marketName:
        p.marketName && !containsObjectObject(p.marketName)
          ? cleanDisplayText(p.marketName)
          : scopedLabel.marketName,
      marketScope:
        p.marketScope && !containsObjectObject(p.marketScope)
          ? cleanDisplayText(p.marketScope)
          : scopedLabel.marketScope,
      selection: selClean,
      probability: Number(effProb.toFixed(4)),
      confidenceTier: p.confidenceTier,
      ...(typeof p.scorecardChecksPassed === 'number'
        ? { checksPassed: p.scorecardChecksPassed, totalChecks: p.scorecardTotalChecks ?? 7 }
        : {}),
    });
  }
  return out;
}

function buildFootballDriverTiles(params: {
  family: MarketEvidenceFamily;
  fbScope: FootballTargetScope;
  topPick: MarketPrediction | null;
  home: string;
  away: string;
  homeSamples: number | null;
  awaySamples: number | null;
  context?: FixtureContext;
  expCornersHome: number | null;
  expCornersAway: number | null;
  expCards: number | null;
  homeXg: number | null;
  awayXg: number | null;
  totalXg: number | null;
  rawHomeAvgScored: number | null;
  rawHomeAvgConceded: number | null;
  rawAwayAvgScored: number | null;
  rawAwayAvgConceded: number | null;
  h2hMeetingsCount: number;
  h2hAvgTotalGoals: number | null;
  h2hCardsMeetingsCount: number;
  h2hAvgTotalCards: number | null;
  h2hCornersMeetingsCount: number;
  h2hAvgTotalCorners: number | null;
  leagueCardsBaseline: number | null;
  firstHalfShare: number;
}): ExplanationDriverTile[] {
  const {
    family,
    fbScope,
    topPick,
    home,
    away,
    homeSamples,
    awaySamples,
    context,
    expCornersHome,
    expCornersAway,
    expCards,
    homeXg,
    awayXg,
    totalXg,
    rawHomeAvgScored,
    rawHomeAvgConceded,
    rawAwayAvgScored,
    rawAwayAvgConceded,
    h2hMeetingsCount,
    h2hAvgTotalGoals,
    h2hCardsMeetingsCount,
    h2hAvgTotalCards,
    h2hCornersMeetingsCount,
    h2hAvgTotalCorners,
    leagueCardsBaseline,
    firstHalfShare,
  } = params;

  const tiles: ExplanationDriverTile[] = [];
  const sampleLabel =
    homeSamples !== null && awaySamples !== null
      ? `${homeSamples}H / ${awaySamples}A matches`
      : null;

  if (family === 'cards') {
    if (fbScope.isTeamScoped) {
      const isHomeTarget = fbScope.scopeKind !== 'away';
      const targetTeam = isHomeTarget ? home : away;
      const targetAvgCards = isHomeTarget ? context?.homeAvgCardsFor : context?.awayAvgCardsFor;
      const targetWin = isHomeTarget ? context?.homeCardsWindow : context?.awayCardsWindow;
      const targetSamples = isHomeTarget ? homeSamples : awaySamples;
      if (expCards !== null) {
        const explicitSide = isHomeTarget ? context?.expectedCardsHome : context?.expectedCardsAway;
        const hRate = context?.homeCardForRating;
        const aRate = context?.awayCardForRating;
        const share =
          isFiniteNum(hRate) && isFiniteNum(aRate) && hRate + aRate > 0
            ? (isHomeTarget ? hRate : aRate) / (hRate + aRate)
            : isHomeTarget
            ? 0.48
            : 0.52;
        const sideExp = isFiniteNum(explicitSide) && explicitSide > 0 ? explicitSide : expCards * share;
        tiles.push({
          label: `${targetTeam} cards proj`,
          value: `${sideExp.toFixed(1)} cards`,
        });
      }
      if (context?.refereeAnnounced && context.referee && isFiniteNum(context.refereeShrunkRate)) {
        tiles.push({
          label: `Ref (${cleanDisplayText(context.referee)})`,
          value: `${context.refereeShrunkRate.toFixed(2)} shadow`,
        });
      } else if (leagueCardsBaseline !== null) {
        tiles.push({
          label: 'League card avg',
          value: `${leagueCardsBaseline.toFixed(2)} cards/match`,
        });
      }
      if (isFiniteNum(targetAvgCards)) {
        const winSuffix = isFiniteNum(targetWin) && targetWin > 0 ? ` (${targetWin}m)` : '';
        tiles.push({
          label: `${targetTeam} cards${winSuffix}`,
          value: `${targetAvgCards.toFixed(2)} / match`,
        });
      }
      if (targetSamples !== null) {
        tiles.push({ label: 'Sample depth', value: `${targetSamples} matches` });
      } else if (sampleLabel) {
        tiles.push({ label: 'Sample depth', value: sampleLabel });
      }
      return tiles.slice(0, 4);
    }

    if (expCards !== null) {
      tiles.push({ label: 'Projected cards', value: `${expCards.toFixed(1)} total` });
    }
    if (context?.refereeAnnounced && context.referee && isFiniteNum(context.refereeShrunkRate)) {
      tiles.push({
        label: `Ref (${cleanDisplayText(context.referee)})`,
        value: `${context.refereeShrunkRate.toFixed(2)} shadow`,
      });
    } else if (leagueCardsBaseline !== null) {
      tiles.push({
        label: 'League card avg',
        value: `${leagueCardsBaseline.toFixed(2)} cards/match`,
      });
    }

    if (isFiniteNum(context?.homeAvgCardsFor) && isFiniteNum(context?.awayAvgCardsFor)) {
      const winSuffix =
        isFiniteNum(context?.homeCardsWindow) && context.homeCardsWindow > 0
          ? ` (${context.homeCardsWindow}m)`
          : '';
      tiles.push({
        label: `Team cards${winSuffix}`,
        value: `${context.homeAvgCardsFor.toFixed(2)} vs ${context.awayAvgCardsFor.toFixed(2)}`,
      });
    }

    if (h2hCardsMeetingsCount >= 3 && h2hAvgTotalCards !== null) {
      tiles.push({
        label: `H2H cards (${h2hCardsMeetingsCount})`,
        value: `${h2hAvgTotalCards.toFixed(2)} / match`,
      });
    }

    if (sampleLabel) {
      tiles.push({ label: 'Sample depth', value: sampleLabel });
    }
    return tiles.slice(0, 4);
  }

  if (family === 'corners') {
    if (fbScope.isTeamScoped) {
      const isHomeTarget = fbScope.scopeKind !== 'away';
      const targetTeam = isHomeTarget ? home : away;
      const oppTeam = isHomeTarget ? away : home;
      const targetExp = isHomeTarget ? expCornersHome : expCornersAway;
      const targetFor = isHomeTarget ? context?.homeAvgCornersFor : context?.awayAvgCornersFor;
      const oppAgainst = isHomeTarget ? context?.awayAvgCornersAgainst : context?.homeAvgCornersAgainst;
      if (targetExp !== null) {
        tiles.push({
          label: `${targetTeam} corners`,
          value: `${targetExp.toFixed(1)} exp`,
        });
      }
      if (isFiniteNum(targetFor)) {
        tiles.push({
          label: `${targetTeam} won avg`,
          value: `${targetFor.toFixed(1)} / match`,
        });
      }
      if (isFiniteNum(oppAgainst)) {
        tiles.push({
          label: `${oppTeam} conceded`,
          value: `${oppAgainst.toFixed(1)} / match`,
        });
      }
      if (sampleLabel) {
        tiles.push({ label: 'Sample depth', value: sampleLabel });
      }
      return tiles.slice(0, 4);
    }

    if (expCornersHome !== null && expCornersAway !== null) {
      tiles.push({
        label: 'Projected corners',
        value: `${(expCornersHome + expCornersAway).toFixed(1)} total`,
      });
    }
    if (isFiniteNum(context?.homeAvgCornersFor) && isFiniteNum(context?.awayAvgCornersFor)) {
      tiles.push({
        label: 'Corners won avg',
        value: `${context.homeAvgCornersFor.toFixed(1)} vs ${context.awayAvgCornersFor.toFixed(1)}`,
      });
    }
    if (h2hCornersMeetingsCount >= 3 && h2hAvgTotalCorners !== null) {
      tiles.push({
        label: `H2H corners (${h2hCornersMeetingsCount})`,
        value: `${h2hAvgTotalCorners.toFixed(2)} / match`,
      });
    } else if (expCornersHome !== null && expCornersAway !== null) {
      tiles.push({
        label: 'Corner split',
        value: `${expCornersHome.toFixed(1)}H / ${expCornersAway.toFixed(1)}A`,
      });
    }
    if (sampleLabel) {
      tiles.push({ label: 'Sample depth', value: sampleLabel });
    }
    return tiles.slice(0, 4);
  }

  // Goal runs: expected goals for each team, total expected goals, streak probability
  if (family === 'goal_runs') {
    if (homeXg !== null && awayXg !== null && totalXg !== null) {
      tiles.push({
        label: 'Expected goals',
        value: `${homeXg.toFixed(2)} + ${awayXg.toFixed(2)} (${totalXg.toFixed(2)})`,
      });
    }
    const streakProbVal =
      topPick?.goalRunsMeta?.streakProb ??
      (topPick ? getEffectiveFootballProb(topPick) : null);
    const streakLen = topPick?.goalRunsMeta?.streakLength ?? 2;
    if (streakProbVal !== null && isFiniteNum(streakProbVal)) {
      tiles.push({
        label: `${streakLen} in a row streak prob`,
        value: `${(streakProbVal * 100).toFixed(1)}%`,
      });
    }
    tiles.push({
      label: 'Model assumption',
      value: 'No in game score effects',
    });
    if (sampleLabel) {
      tiles.push({ label: 'Sample depth', value: sampleLabel });
    }
    return tiles.slice(0, 4);
  }

  // Team-scoped goals / team multi goals / team goal bounds
  if (fbScope.isTeamScoped) {
    const isHomeTarget = fbScope.scopeKind !== 'away';
    const targetTeam = isHomeTarget ? home : away;
    const oppTeam = isHomeTarget ? away : home;
    const targetXg = isHomeTarget ? homeXg : awayXg;
    const targetScored = isHomeTarget ? rawHomeAvgScored : rawAwayAvgScored;
    const targetConceded = isHomeTarget ? rawHomeAvgConceded : rawAwayAvgConceded;
    const oppConceded = isHomeTarget ? rawAwayAvgConceded : rawHomeAvgConceded;

    if (targetXg !== null) {
      tiles.push({
        label: `${targetTeam} xG`,
        value: `${targetXg.toFixed(2)} xG`,
      });
    }
    if (
      family === 'multi_goals' &&
      topPick?.multiGoalsMeta &&
      isFiniteNum(topPick.multiGoalsMeta.last10Hits) &&
      isFiniteNum(topPick.multiGoalsMeta.last10Total) &&
      topPick.multiGoalsMeta.last10Total > 0
    ) {
      tiles.push({
        label: `Band ${cleanDisplayText(topPick.multiGoalsMeta.band)} hits`,
        value: `${topPick.multiGoalsMeta.last10Hits} of ${topPick.multiGoalsMeta.last10Total} matches`,
      });
    } else if (targetScored !== null) {
      tiles.push({
        label: `${targetTeam} scoring`,
        value:
          targetConceded !== null
            ? `${targetScored.toFixed(1)} for / ${targetConceded.toFixed(1)} against`
            : `${targetScored.toFixed(1)} / match`,
      });
    }
    if (oppConceded !== null) {
      tiles.push({
        label: `${oppTeam} defence`,
        value: `${oppConceded.toFixed(1)} conceded / match`,
      });
    }
    if (sampleLabel) {
      tiles.push({ label: 'Sample depth', value: sampleLabel });
    }
    return tiles.slice(0, 4);
  }

  // First-half match-scoped goals / multi goals
  if (fbScope.isFirstHalf) {
    if (homeXg !== null && awayXg !== null) {
      const fhH = Number((homeXg * firstHalfShare).toFixed(2));
      const fhA = Number((awayXg * firstHalfShare).toFixed(2));
      const fhTot = topPick?.multiGoalsMeta?.expectedTotalGoals ?? Number((fhH + fhA).toFixed(2));
      tiles.push({
        label: '1st half xG',
        value: `${fhH.toFixed(2)} + ${fhA.toFixed(2)} (${fhTot.toFixed(2)})`,
      });
    }
    if (
      family === 'multi_goals' &&
      topPick?.multiGoalsMeta &&
      isFiniteNum(topPick.multiGoalsMeta.last10Hits) &&
      isFiniteNum(topPick.multiGoalsMeta.last10Total) &&
      topPick.multiGoalsMeta.last10Total > 0
    ) {
      tiles.push({
        label: `Band ${cleanDisplayText(topPick.multiGoalsMeta.band)} hits`,
        value: `${topPick.multiGoalsMeta.last10Hits} of ${topPick.multiGoalsMeta.last10Total} matches`,
      });
    } else if (rawHomeAvgScored !== null && rawAwayAvgScored !== null) {
      tiles.push({
        label: 'Full match scoring avg',
        value: `${rawHomeAvgScored.toFixed(1)} vs ${rawAwayAvgScored.toFixed(1)} / match`,
      });
    }
    if (sampleLabel) {
      tiles.push({ label: 'Sample depth', value: sampleLabel });
    }
    return tiles.slice(0, 4);
  }

  // Match Goals, multi_goals, btts, handicap, result, 2nd half / HSH
  if (homeXg !== null && awayXg !== null && totalXg !== null) {
    tiles.push({
      label: 'Expected goals',
      value: `${homeXg.toFixed(2)} + ${awayXg.toFixed(2)} (${totalXg.toFixed(2)})`,
    });
  }

  if (
    family === 'multi_goals' &&
    topPick?.multiGoalsMeta &&
    isFiniteNum(topPick.multiGoalsMeta.last10Hits) &&
    isFiniteNum(topPick.multiGoalsMeta.last10Total) &&
    topPick.multiGoalsMeta.last10Total > 0
  ) {
    tiles.push({
      label: `Band ${cleanDisplayText(topPick.multiGoalsMeta.band)} hits`,
      value: `${topPick.multiGoalsMeta.last10Hits} of ${topPick.multiGoalsMeta.last10Total} matches`,
    });
  } else if (rawHomeAvgScored !== null && rawAwayAvgScored !== null) {
    tiles.push({
      label: 'Scoring avg',
      value: `${rawHomeAvgScored.toFixed(1)} vs ${rawAwayAvgScored.toFixed(1)} / match`,
    });
  }

  if (h2hMeetingsCount >= 3 && h2hAvgTotalGoals !== null) {
    tiles.push({
      label: `H2H goals (${h2hMeetingsCount})`,
      value: `${h2hAvgTotalGoals.toFixed(2)} / match`,
    });
  }

  if (sampleLabel) {
    tiles.push({ label: 'Sample depth', value: sampleLabel });
  }
  return tiles.slice(0, 4);
}

export function generateFootballExplanation(params: {
  fixture: Fixture;
  evaluation: {
    topPick: MarketPrediction | null;
    predictions: MarketPrediction[];
    noRecommendationReason?: string;
    h2hPanel?: H2HPanelData;
    activeH2HMode?: 'baseline' | 'h2h';
    shadowH2HTopPick?: MarketPrediction | null;
  };
  context?: FixtureContext;
  headlineSelectionReason?: string;
}): WrittenMatchExplanation {
  const { fixture, evaluation, context } = params;
  const home = getTeamName(fixture.homeTeam, 'Home');
  const away = getTeamName(fixture.awayTeam, 'Away');

  const rawHomeSamples =
    context?.homeSampleMatches ??
    fixture.homeTeam?.storedMatchCount ??
    fixture.serverStats?.homeSampleMatches ??
    context?.sampleSizeMatches;
  const rawAwaySamples =
    context?.awaySampleMatches ??
    fixture.awayTeam?.storedMatchCount ??
    fixture.serverStats?.awaySampleMatches ??
    context?.sampleSizeMatches;

  const homeSamples = isFiniteNum(rawHomeSamples) ? rawHomeSamples : null;
  const awaySamples = isFiniteNum(rawAwaySamples) ? rawAwaySamples : null;

  const rawAbstainText = cleanDisplayText(
    evaluation.noRecommendationReason ||
      context?.noRecommendationReason ||
      fixture.serverStats?.noRecommendationReason ||
      ''
  );
  const isStaleDataAbstain =
    /^data out of date\b/i.test(rawAbstainText) ||
    /\blast match was \d+ days? ago\b/i.test(rawAbstainText) ||
    /\bin last 120 days\b/i.test(rawAbstainText);

  const hasBothSampleCounts = homeSamples !== null && awaySamples !== null;
  const failedHistoryThreshold =
    (homeSamples !== null && homeSamples < 10) || (awaySamples !== null && awaySamples < 10);
  const missingRealStrength =
    !isStaleDataAbstain &&
    (context?.hasRealTeamStrength === false ||
      ((Boolean(fixture.insufficientData) || Boolean(context?.insufficientData)) && !hasBothSampleCounts) ||
      /^insufficient data\b/i.test(rawAbstainText));

  const isThinHistory = failedHistoryThreshold || missingRealStrength;

  if (isThinHistory) {
    const sampleClause =
      homeSamples !== null && awaySamples !== null
        ? `: ${home} has ${plural(homeSamples, 'stored match', 'stored matches')} and ${away} has ${plural(
            awaySamples,
            'stored match',
            'stored matches'
          )} (minimum 10 required)`
        : ' (minimum 10 verified matches per club required)';
    const s1 = cleanDisplayText(
      `Not enough history to recommend a market for ${home} vs ${away}${sampleClause}.`
    );
    let s2 =
      rawAbstainText ||
      'At least 10 recent verified matches per club are required before publishing a calibrated recommendation or probability range.';
    if (s2 && !/[.!?]$/.test(s2)) s2 += '.';
    const fullSummary = `${s1} ${s2}`;
    const thinTiles: ExplanationDriverTile[] = [];
    if (homeSamples !== null && awaySamples !== null) {
      thinTiles.push({
        label: 'Sample depth',
        value: `${homeSamples}H / ${awaySamples}A (min 10 required)`,
      });
    }
    const thinMarketBoard = buildFootballMarketBoard({
      fixture,
      predictions: evaluation.predictions || [],
      topPick: null,
      context,
      isThinHistory: true,
    });
    return {
      oneLineSummary: s1,
      fullSummary,
      driverTiles: thinTiles,
      marketBoard: thinMarketBoard,
      validationPassed: true,
      fallbackApplied: false,
      reasoning: {
        sport: 'football',
        status: 'thin_history',
        homeTeam: home,
        awayTeam: away,
        homeSampleMatches: homeSamples,
        awaySampleMatches: awaySamples,
        minRequiredMatches: 10,
        reason: s2.replace(/\.$/, ''),
      },
      alternates: [],
      generatedAt: new Date().toISOString(),
    };
  }

  if (isStaleDataAbstain || fixture.insufficientData || context?.insufficientData) {
    const rawDetail = rawAbstainText.replace(/^data out of date:\s*/i, '').replace(/\.$/, '').trim();
    const staleDetail = rawDetail ? rawDetail.replace(/^[a-z]/, c => c.toUpperCase()) : '';
    const s1 = cleanDisplayText(
      staleDetail
        ? `Abstained for ${home} vs ${away} because ${staleDetail}.`
        : `Abstained for ${home} vs ${away} because league match recency checks failed.`
    );
    const s2 = cleanDisplayText(
      'Model requires recent match activity within 21 days and at least 5 matches in the last 120 days before issuing a calibrated projection.'
    );
    const fullSummary = `${s1} ${s2}`;
    const staleTiles: ExplanationDriverTile[] = staleDetail
      ? [{ label: 'Data recency', value: cleanDisplayText(staleDetail) }]
      : [{ label: 'Data recency', value: 'Recency gate failed' }];
    const staleMarketBoard = buildFootballMarketBoard({
      fixture,
      predictions: [],
      topPick: null,
      context,
      isThinHistory: false,
      isStaleData: true,
    });
    return {
      oneLineSummary: s1,
      fullSummary,
      driverTiles: staleTiles,
      marketBoard: staleMarketBoard,
      validationPassed: true,
      fallbackApplied: false,
      reasoning: {
        sport: 'football',
        status: 'abstain',
        abstainCategory: 'stale_data',
        homeTeam: home,
        awayTeam: away,
        homeSampleMatches: homeSamples,
        awaySampleMatches: awaySamples,
        reason: cleanDisplayText(rawAbstainText || 'Recent match recency gate failed'),
      },
      alternates: [],
      generatedAt: new Date().toISOString(),
    };
  }

  const topPick =
    evaluation.topPick && !isDisabledRecommendationMarket(evaluation.topPick)
      ? evaluation.topPick
      : null;
  const family: MarketEvidenceFamily = getMarketEvidenceFamily(topPick, 'football');
  const fbScope = resolveFootballTargetScope(topPick, home, away);
  const firstHalfShare =
    getLeagueCalibratedConfig(context?.competitionCode || fixture.competition?.code)?.halves
      ?.firstHalfGoalShare ?? 0.439;
  const allow = (field: Parameters<typeof isEvidenceFieldAllowed>[1]) =>
    isEvidenceFieldAllowed(family, field);

  const scopedTopLabel = topPick
    ? resolveFootballMarketLabelAndScope({
        marketCode: topPick.marketCode,
        optionType: topPick.optionType,
        marketCategory: topPick.marketCategory,
        rawMarketName: topPick.marketName,
        rawSelection: topPick.selection,
        homeTeam: home,
        awayTeam: away,
        line: topPick.line,
        period: topPick.period,
        side: topPick.side,
        multiGoalsMeta: topPick.multiGoalsMeta,
      })
    : null;
  const topMarketScope = topPick
    ? topPick.marketScope && !containsObjectObject(topPick.marketScope)
      ? cleanDisplayText(topPick.marketScope)
      : scopedTopLabel?.marketScope
    : undefined;
  const shouldNormalizeTopSelection = Boolean(
    topPick &&
      scopedTopLabel &&
      (containsObjectObject(topPick.selection) ||
        (fbScope.isTeamScoped && !topPick.selection.toLowerCase().includes('team ')) ||
        (fbScope.isFirstHalf && !topPick.selection.includes(':')))
  );

  const headlineReason = deriveFootballHeadlineReason(
    topPick,
    evaluation.predictions || [],
    params.headlineSelectionReason
  );
  const alternates = selectTopFootballAlternates(evaluation.predictions || [], topPick, {
    headlineSelectionReason: headlineReason,
    homeTeam: home,
    awayTeam: away,
  });

  const rawProb = topPick
    ? isFiniteNum(topPick.rawModelProbability)
      ? topPick.rawModelProbability
      : topPick.modelProbability
    : undefined;
  const calProb = topPick ? getEffectiveFootballProb(topPick) : undefined;
  const probsDiffer =
    isFiniteNum(rawProb) && isFiniteNum(calProb) && Math.abs(rawProb - calProb) >= 0.001;

  let derivedConfidenceReason = topPick?.confidenceReason
    ? cleanDisplayText(topPick.confidenceReason)
    : undefined;
  if (!derivedConfidenceReason && topPick?.confidenceTier === 'LOW') {
    if (homeSamples !== null && homeSamples < 10) {
      derivedConfidenceReason = cleanDisplayText(`only ${plural(homeSamples, 'recent match', 'recent matches')} for ${home}`);
    } else if (awaySamples !== null && awaySamples < 10) {
      derivedConfidenceReason = cleanDisplayText(`only ${plural(awaySamples, 'recent match', 'recent matches')} for ${away}`);
    } else if (topPick.isSpeculative) {
      derivedConfidenceReason = cleanDisplayText('speculative league gate until sample stabilizes');
    } else if (isFiniteNum(topPick.uncertaintySpread) && topPick.uncertaintySpread > 0.075) {
      derivedConfidenceReason = cleanDisplayText(
        `uncertainty cap exceeded (±${(topPick.uncertaintySpread * 100).toFixed(1)}% spread)`
      );
    } else if (isFiniteNum(topPick.dataCompletenessScore) && topPick.dataCompletenessScore < 0.65) {
      derivedConfidenceReason = cleanDisplayText(
        `limited data coverage (${Math.round(topPick.dataCompletenessScore * 100)}%)`
      );
    } else if (Array.isArray(topPick.riskFlags) && topPick.riskFlags.length > 0) {
      derivedConfidenceReason = cleanDisplayText(topPick.riskFlags[0]);
    } else if (calProb !== undefined && calProb < 0.55) {
      derivedConfidenceReason = cleanDisplayText(`calibrated probability ${(calProb * 100).toFixed(1)}% below 55.0%`);
    } else {
      derivedConfidenceReason = cleanDisplayText('elevated projection variance or uncertainty cap');
    }
  }

  let sentence1 = '';
  const cleanTopSel = topPick
    ? shouldNormalizeTopSelection && scopedTopLabel
      ? scopedTopLabel.selection
      : cleanDisplayText(topPick.selection)
    : '';
  if (topPick && isFiniteNum(calProb)) {
    const tierLabel = tierToDisplayLabel(topPick.confidenceTier);
    const tierClause =
      topPick.confidenceTier === 'LOW' && derivedConfidenceReason
        ? `${tierLabel} confidence: ${derivedConfidenceReason}`
        : `${tierLabel} confidence`;
    const calibrationClause =
      probsDiffer && isFiniteNum(rawProb)
        ? `; raw model ${pct(rawProb)} vs calibrated ${pct(calProb)}`
        : '';
    sentence1 = cleanDisplayText(
      `Model recommends ${cleanTopSel} at ${pct(calProb)} (${tierClause})${calibrationClause}.`
    );
  } else {
    if (rawAbstainText) {
      const cleanedNoPick = rawAbstainText
        .replace(new RegExp(`^no (?:qualified pick|pick selected|strong recommendation) for\\s+[^:]+:\\s*`, 'i'), '')
        .replace(/\.$/, '');
      sentence1 = cleanDisplayText(
        `No qualified pick for ${home} vs ${away}: ${cleanedNoPick}.`
      );
    } else {
      sentence1 = cleanDisplayText(
        `No qualified pick for ${home} vs ${away} because evaluated lines stayed below probability and edge thresholds.`
      );
    }
  }

  // Raw model metrics extracted carefully by market family
  const rawHomeXg = context?.homeXg ?? fixture.serverStats?.homeXg;
  const rawAwayXg = context?.awayXg ?? fixture.serverStats?.awayXg;
  const hasXg = isFiniteNum(rawHomeXg) && isFiniteNum(rawAwayXg);
  const homeXg = hasXg ? rawHomeXg : null;
  const awayXg = hasXg ? rawAwayXg : null;
  const totalXg = homeXg !== null && awayXg !== null ? Number((homeXg + awayXg).toFixed(2)) : null;

  const rawHomeAvgScored = isFiniteNum(context?.homeAvgScored ?? fixture.serverStats?.homeAvgScored)
    ? (context?.homeAvgScored ?? fixture.serverStats?.homeAvgScored)!
    : null;
  const rawHomeAvgConceded = isFiniteNum(context?.homeAvgConceded ?? fixture.serverStats?.homeAvgConceded)
    ? (context?.homeAvgConceded ?? fixture.serverStats?.homeAvgConceded)!
    : null;
  const rawAwayAvgScored = isFiniteNum(context?.awayAvgScored ?? fixture.serverStats?.awayAvgScored)
    ? (context?.awayAvgScored ?? fixture.serverStats?.awayAvgScored)!
    : null;
  const rawAwayAvgConceded = isFiniteNum(context?.awayAvgConceded ?? fixture.serverStats?.awayAvgConceded)
    ? (context?.awayAvgConceded ?? fixture.serverStats?.awayAvgConceded)!
    : null;
  const hasTeamAverages =
    rawHomeAvgScored !== null &&
    rawHomeAvgConceded !== null &&
    rawAwayAvgScored !== null &&
    rawAwayAvgConceded !== null;

  const h2hMeetingsCount = isFiniteNum(context?.h2hMeetingsCount ?? fixture.serverStats?.h2hMeetingsCount)
    ? (context?.h2hMeetingsCount ?? fixture.serverStats?.h2hMeetingsCount)!
    : 0;
  const h2hAvgTotalGoals = isFiniteNum(context?.h2hAvgTotalGoals ?? fixture.serverStats?.h2hAvgTotalGoals)
    ? (context?.h2hAvgTotalGoals ?? fixture.serverStats?.h2hAvgTotalGoals)!
    : null;

  const h2hCardsMeetingsCount = isFiniteNum(context?.h2hCardsMeetingsCount)
    ? context.h2hCardsMeetingsCount
    : 0;
  const h2hAvgTotalCards = isFiniteNum(context?.h2hAvgTotalCards)
    ? context.h2hAvgTotalCards
    : null;

  const h2hCornersMeetingsCount = isFiniteNum(context?.h2hCornersMeetingsCount)
    ? context.h2hCornersMeetingsCount
    : 0;
  const h2hAvgTotalCorners = isFiniteNum(context?.h2hAvgTotalCorners)
    ? context.h2hAvgTotalCorners
    : null;

  const expCornersHome = isFiniteNum(context?.expectedCornersHome) ? context.expectedCornersHome : null;
  const expCornersAway = isFiniteNum(context?.expectedCornersAway) ? context.expectedCornersAway : null;
  const expCards = isFiniteNum(context?.expectedCards) ? context.expectedCards : null;

  const leagueCardsBaseline = isFiniteNum(context?.rollingCardsBaseline?.avgTotalCards)
    ? context.rollingCardsBaseline.avgTotalCards
    : isFiniteNum(context?.refereeLeagueBaseline)
    ? context.refereeLeagueBaseline
    : isFiniteNum(fixture.competition?.avgCardsPerGame) && fixture.competition.avgCardsPerGame > 0
    ? fixture.competition.avgCardsPerGame
    : null;

  // Sentence 2: STRICTLY market-aware drivers using real unweighted per-match averages
  let sentence2Body = '';

  if (family === 'corners' && expCornersHome !== null && expCornersAway !== null) {
    if (fbScope.isTeamScoped) {
      const isHomeTarget = fbScope.scopeKind !== 'away';
      const targetTeam = isHomeTarget ? home : away;
      const oppTeam = isHomeTarget ? away : home;
      const targetExp = isHomeTarget ? expCornersHome : expCornersAway;
      const targetFor = isHomeTarget ? context?.homeAvgCornersFor : context?.awayAvgCornersFor;
      const targetWin = isHomeTarget ? context?.homeCornersWindow : context?.awayCornersWindow;
      const oppAgainst = isHomeTarget ? context?.awayAvgCornersAgainst : context?.homeAvgCornersAgainst;
      const oppWin = isHomeTarget ? context?.awayCornersWindow : context?.homeCornersWindow;

      const cornerAvgParts: string[] = [];
      if (isFiniteNum(targetFor) && isFiniteNum(targetWin) && targetWin > 0) {
        cornerAvgParts.push(
          `${targetTeam} winning ${targetFor.toFixed(1)} corners per match over the last ${targetWin}`
        );
      }
      if (isFiniteNum(oppAgainst) && isFiniteNum(oppWin) && oppWin > 0) {
        cornerAvgParts.push(
          `${oppTeam} conceding ${oppAgainst.toFixed(1)} corners per match over the last ${oppWin}`
        );
      }
      const avgClause = cornerAvgParts.length > 0 ? `, with ${cornerAvgParts.join(' and ')}` : '';
      sentence2Body = `Model projects ${targetExp.toFixed(1)} corners for ${targetTeam}${avgClause}`;
    } else {
      const totalCornersProj = expCornersHome + expCornersAway;
      const cornerAvgParts: string[] = [];

      if (
        allow('homeAvgCornersFor') &&
        isFiniteNum(context?.homeAvgCornersFor) &&
        isFiniteNum(context?.homeCornersWindow) &&
        context.homeCornersWindow > 0
      ) {
        const againstClause = isFiniteNum(context.homeAvgCornersAgainst)
          ? ` and conceding ${context.homeAvgCornersAgainst.toFixed(1)}`
          : '';
        cornerAvgParts.push(
          `${home} winning ${context.homeAvgCornersFor.toFixed(1)}${againstClause} corners per match over the last ${context.homeCornersWindow}`
        );
      }

      if (
        allow('awayAvgCornersFor') &&
        isFiniteNum(context?.awayAvgCornersFor) &&
        isFiniteNum(context?.awayCornersWindow) &&
        context.awayCornersWindow > 0
      ) {
        const againstClause = isFiniteNum(context.awayAvgCornersAgainst)
          ? ` and conceding ${context.awayAvgCornersAgainst.toFixed(1)}`
          : '';
        cornerAvgParts.push(
          `${away} winning ${context.awayAvgCornersFor.toFixed(1)}${againstClause} corners per match over the last ${context.awayCornersWindow}`
        );
      }

      const avgClause = cornerAvgParts.length > 0 ? `, with ${cornerAvgParts.join(' and ')}` : '';
      sentence2Body = `Model projects ${expCornersHome.toFixed(1)} corners for ${home} and ${expCornersAway.toFixed(
        1
      )} for ${away} (${totalCornersProj.toFixed(1)} total corners)${avgClause}`;

      if (allow('h2hAvgTotalCorners') && h2hCornersMeetingsCount >= 3 && h2hAvgTotalCorners !== null) {
        sentence2Body += `; their last ${plural(
          h2hCornersMeetingsCount,
          'head to head meeting',
          'head to head meetings'
        )} averaged ${h2hAvgTotalCorners.toFixed(2)} corners`;
      }
    }
  } else if (family === 'cards' && expCards !== null) {
    if (fbScope.isTeamScoped) {
      const isHomeTarget = fbScope.scopeKind !== 'away';
      const targetTeam = isHomeTarget ? home : away;
      const oppTeam = isHomeTarget ? away : home;
      const targetFor = isHomeTarget ? context?.homeAvgCardsFor : context?.awayAvgCardsFor;
      const targetWin = isHomeTarget ? context?.homeCardsWindow : context?.awayCardsWindow;
      const targetYellow = isHomeTarget ? context?.homeAvgYellowCards : context?.awayAvgYellowCards;
      const targetRed = isHomeTarget ? context?.homeAvgRedCards : context?.awayAvgRedCards;
      const oppDrawn = isHomeTarget ? context?.awayAvgCardsAgainst : context?.homeAvgCardsAgainst;

      const explicitSide = isHomeTarget ? context?.expectedCardsHome : context?.expectedCardsAway;
      const hRate = context?.homeCardForRating;
      const aRate = context?.awayCardForRating;
      const share =
        isFiniteNum(hRate) && isFiniteNum(aRate) && hRate + aRate > 0
          ? (isHomeTarget ? hRate : aRate) / (hRate + aRate)
          : isHomeTarget
          ? 0.48
          : 0.52;
      const targetExpCards =
        isFiniteNum(explicitSide) && explicitSide > 0 ? explicitSide : expCards * share;

      const teamCardParts: string[] = [];
      if (isFiniteNum(targetFor) && isFiniteNum(targetWin) && targetWin > 0) {
        const yrClause =
          isFiniteNum(targetYellow) && isFiniteNum(targetRed)
            ? ` (${targetYellow.toFixed(2)} yellow, ${targetRed.toFixed(2)} red)`
            : '';
        teamCardParts.push(
          `${targetTeam} averages ${targetFor.toFixed(2)} cards per match over the last ${targetWin}${yrClause}`
        );
      }
      if (isFiniteNum(oppDrawn)) {
        teamCardParts.push(`${oppTeam} draws ${oppDrawn.toFixed(2)} cards per match`);
      }
      const teamClause = teamCardParts.length > 0 ? `, as ${teamCardParts.join(' while ')}` : '';
      sentence2Body = `Model projects ${targetExpCards.toFixed(1)} cards for ${targetTeam}${teamClause}`;
      if (allow('h2hAvgTotalCards') && h2hCardsMeetingsCount >= 3 && h2hAvgTotalCards !== null) {
        const lgAvg = isFiniteNum(leagueCardsBaseline) ? `, league average ${leagueCardsBaseline.toFixed(1)}` : '';
        const adjSuffix = isFiniteNum(context?.pairCardsMultiplier) && context.pairCardsMultiplier !== 1.0
          ? ', adjusted for sample size'
          : '';
        sentence2Body += `; last ${h2hCardsMeetingsCount} ${h2hCardsMeetingsCount === 1 ? 'meeting' : 'meetings'} averaged ${h2hAvgTotalCards.toFixed(1)} cards${lgAvg}${adjSuffix}`;
      }
    } else {
      const teamCardParts: string[] = [];

      if (
        allow('homeAvgCardsFor') &&
        isFiniteNum(context?.homeAvgCardsFor) &&
        isFiniteNum(context?.homeCardsWindow) &&
        context.homeCardsWindow > 0
      ) {
        const yrClause =
          isFiniteNum(context.homeAvgYellowCards) && isFiniteNum(context.homeAvgRedCards)
            ? ` (${context.homeAvgYellowCards.toFixed(2)} yellow, ${context.homeAvgRedCards.toFixed(2)} red)`
            : '';
        const drawnClause =
          allow('homeAvgCardsAgainst') && isFiniteNum(context.homeAvgCardsAgainst)
            ? ` and drawing ${context.homeAvgCardsAgainst.toFixed(2)}`
            : '';
        teamCardParts.push(
          `${home} averages ${context.homeAvgCardsFor.toFixed(2)} cards per match over the last ${
            context.homeCardsWindow
          }${yrClause}${drawnClause}`
        );
      }

      if (
        allow('awayAvgCardsFor') &&
        isFiniteNum(context?.awayAvgCardsFor) &&
        isFiniteNum(context?.awayCardsWindow) &&
        context.awayCardsWindow > 0
      ) {
        const yrClause =
          isFiniteNum(context.awayAvgYellowCards) && isFiniteNum(context.awayAvgRedCards)
            ? ` (${context.awayAvgYellowCards.toFixed(2)} yellow, ${context.awayAvgRedCards.toFixed(2)} red)`
            : '';
        const drawnClause =
          allow('awayAvgCardsAgainst') && isFiniteNum(context.awayAvgCardsAgainst)
            ? ` and drawing ${context.awayAvgCardsAgainst.toFixed(2)}`
            : '';
        teamCardParts.push(
          `${away} averages ${context.awayAvgCardsFor.toFixed(2)} cards per match over the last ${
            context.awayCardsWindow
          }${yrClause}${drawnClause}`
        );
      }

      const teamClause = teamCardParts.length > 0 ? `, as ${teamCardParts.join(' and ')}` : '';
      sentence2Body = `Model projects ${expCards.toFixed(1)} total cards${teamClause}`;

      if (allow('h2hAvgTotalCards') && h2hCardsMeetingsCount >= 3 && h2hAvgTotalCards !== null) {
        const lgAvg = isFiniteNum(leagueCardsBaseline) ? `, league average ${leagueCardsBaseline.toFixed(1)}` : '';
        const adjSuffix = isFiniteNum(context?.pairCardsMultiplier) && context.pairCardsMultiplier !== 1.0
          ? ', adjusted for sample size'
          : '';
        sentence2Body += `; last ${h2hCardsMeetingsCount} ${h2hCardsMeetingsCount === 1 ? 'meeting' : 'meetings'} averaged ${h2hAvgTotalCards.toFixed(1)} cards${lgAvg}${adjSuffix}`;
      }
    }
  } else if (family === 'goal_runs') {
    const grHomeXg = topPick?.goalRunsMeta?.homeXg ?? homeXg;
    const grAwayXg = topPick?.goalRunsMeta?.awayXg ?? awayXg;
    const grTotalXg = topPick?.goalRunsMeta?.totalXg ?? totalXg;
    const streakLen = topPick?.goalRunsMeta?.streakLength ?? 2;
    const streakProbVal = topPick?.goalRunsMeta?.streakProb ?? calProb;
    if (grHomeXg !== null && grAwayXg !== null && grTotalXg !== null && isFiniteNum(streakProbVal)) {
      sentence2Body = `Expected goals are ${grHomeXg.toFixed(2)} for ${home} and ${grAwayXg.toFixed(
        2
      )} for ${away} (${grTotalXg.toFixed(2)} total xG), giving ${(streakProbVal * 100).toFixed(
        1
      )}% streak probability for ${streakLen} consecutive unanswered goals assuming Poisson totals with no in game score effects`;
    } else if (homeXg !== null && awayXg !== null && totalXg !== null) {
      sentence2Body = `Expected goals are ${homeXg.toFixed(2)} for ${home} and ${awayXg.toFixed(
        2
      )} for ${away} (${totalXg.toFixed(2)} total xG), assuming Poisson totals with no in game score effects`;
    }
  } else if (fbScope.isTeamScoped) {
    // Strictly team-scoped goals / team multi goals / team goal bounds
    const isHomeTarget = fbScope.scopeKind !== 'away';
    const targetTeam = isHomeTarget ? home : away;
    const oppTeam = isHomeTarget ? away : home;
    const targetXg = isHomeTarget ? homeXg : awayXg;
    const targetScored = isHomeTarget ? rawHomeAvgScored : rawAwayAvgScored;
    const targetConceded = isHomeTarget ? rawHomeAvgConceded : rawAwayAvgConceded;
    const oppConceded = isHomeTarget ? rawAwayAvgConceded : rawHomeAvgConceded;

    if (targetScored !== null && oppConceded !== null) {
      const concededClause = targetConceded !== null ? ` and ${targetConceded.toFixed(1)} conceded` : '';
      const xgClause = targetXg !== null ? ` (${targetXg.toFixed(2)} xG)` : '';
      sentence2Body = `${targetTeam} averages ${targetScored.toFixed(1)} scored${concededClause}${xgClause} against ${oppTeam} defence conceding ${oppConceded.toFixed(1)} goals`;
    } else if (targetXg !== null) {
      sentence2Body = `Dixon Coles projects ${targetXg.toFixed(2)} expected goals for ${targetTeam}`;
    }

    if (
      allow('multiGoalsMeta') &&
      topPick?.multiGoalsMeta &&
      isFiniteNum(topPick.multiGoalsMeta.last10Hits) &&
      isFiniteNum(topPick.multiGoalsMeta.last10Total) &&
      topPick.multiGoalsMeta.last10Total > 0
    ) {
      const bandClause = `${targetTeam} landed in ${topPick.multiGoalsMeta.band} goals in ${topPick.multiGoalsMeta.last10Hits} of ${topPick.multiGoalsMeta.last10Total} matches`;
      sentence2Body = sentence2Body
        ? `${sentence2Body}; ${bandClause}`
        : `${bandClause.charAt(0).toUpperCase() + bandClause.slice(1)}`;
    }
  } else if (fbScope.isFirstHalf) {
    // Strictly 1st-half match-scoped goals / 1st-half multi goals (never full-match 90m combined xG)
    const fhHomeXg = homeXg !== null ? Number((homeXg * firstHalfShare).toFixed(2)) : null;
    const fhAwayXg = awayXg !== null ? Number((awayXg * firstHalfShare).toFixed(2)) : null;
    const fhTotalXg =
      topPick?.multiGoalsMeta?.expectedTotalGoals ??
      (fhHomeXg !== null && fhAwayXg !== null ? Number((fhHomeXg + fhAwayXg).toFixed(2)) : null);
    if (fhHomeXg !== null && fhAwayXg !== null && fhTotalXg !== null) {
      sentence2Body = `Model projects ${fhTotalXg.toFixed(2)} 1st half xG (${fhHomeXg.toFixed(
        2
      )} for ${home} and ${fhAwayXg.toFixed(2)} for ${away})`;
    } else if (hasTeamAverages) {
      sentence2Body = `${home} averages ${rawHomeAvgScored!.toFixed(1)} scored and ${rawHomeAvgConceded!.toFixed(
        1
      )} conceded while ${away} averages ${rawAwayAvgScored!.toFixed(1)} scored and ${rawAwayAvgConceded!.toFixed(
        1
      )} conceded`;
    }
  } else {
    // Full-match Goals / Multi-goals / BTTS / AH / Result / 2nd Half / HSH
    if (allow('homeAvgScored') && hasTeamAverages) {
      const xgHomeClause = allow('homeXg') && homeXg !== null ? ` (${homeXg.toFixed(2)} xG)` : '';
      const xgAwayClause =
        allow('awayXg') && awayXg !== null && totalXg !== null
          ? ` (${awayXg.toFixed(2)} xG, ${totalXg.toFixed(2)} total xG)`
          : '';
      sentence2Body = `${home} averages ${rawHomeAvgScored!.toFixed(1)} scored and ${rawHomeAvgConceded!.toFixed(
        1
      )} conceded${xgHomeClause} while ${away} averages ${rawAwayAvgScored!.toFixed(
        1
      )} scored and ${rawAwayAvgConceded!.toFixed(1)} conceded${xgAwayClause}`;
    } else if (allow('homeXg') && homeXg !== null && awayXg !== null && totalXg !== null) {
      sentence2Body = `Dixon Coles projections put expected goals at ${homeXg.toFixed(
        2
      )} for ${home} and ${awayXg.toFixed(2)} for ${away} (${totalXg.toFixed(2)} combined xG)`;
    }

    if (allow('h2hAvgTotalGoals') && h2hMeetingsCount >= 3 && h2hAvgTotalGoals !== null) {
      const h2hClause = `${plural(
        h2hMeetingsCount,
        'head to head meeting',
        'head to head meetings'
      )} averaged ${h2hAvgTotalGoals.toFixed(2)} total goals`;
      if (sentence2Body) {
        sentence2Body += `; ${h2hClause}`;
      } else {
        sentence2Body = `Across ${h2hClause}`;
      }
    }

    if (
      allow('multiGoalsMeta') &&
      topPick?.multiGoalsMeta &&
      isFiniteNum(topPick.multiGoalsMeta.last10Hits) &&
      isFiniteNum(topPick.multiGoalsMeta.last10Total) &&
      topPick.multiGoalsMeta.last10Total > 0
    ) {
      const bandClause = `recent matches landed in ${topPick.multiGoalsMeta.band} goals in ${topPick.multiGoalsMeta.last10Hits} of ${topPick.multiGoalsMeta.last10Total}`;
      sentence2Body = sentence2Body
        ? `${sentence2Body}; ${bandClause}`
        : `${bandClause.charAt(0).toUpperCase() + bandClause.slice(1)}`;
    }
  }

  const sentence2 = sentence2Body ? cleanDisplayText(`${sentence2Body}.`) : '';

  // Sentence 3: STRICTLY market-aware context drivers
  const stateTags = context?.stateTags || [];
  const hasScheduleCongestion =
    stateTags.includes('fixture-congested') || stateTags.includes('high-fatigue');
  const hasKeyAbsences = stateTags.includes('key-absences');
  const isLowScoringTendency =
    !fbScope.isTeamScoped &&
    !fbScope.isFirstHalf &&
    allow('lowScoringTendency') &&
    totalXg !== null &&
    totalXg > 0 &&
    totalXg < 2.2;
  const isModerateSample =
    homeSamples !== null && awaySamples !== null && (homeSamples < 15 || awaySamples < 15);

  const contextDrivers: string[] = [];

  if (allow('referee')) {
    if (
      context?.refereeAnnounced &&
      context.referee &&
      isFiniteNum(context.refereeShrunkRate) &&
      isFiniteNum(context.refereeLeagueBaseline)
    ) {
      contextDrivers.push(
        `referee ${cleanDisplayText(context.referee)} averages ${context.refereeShrunkRate.toFixed(
          2
        )} cards vs ${context.refereeLeagueBaseline.toFixed(2)} league baseline in shadow tracking`
      );
    } else if (family === 'cards') {
      contextDrivers.push('referee assignment is not announced yet');
    }
  }

  if (
    family === 'cards' &&
    isFiniteNum(context?.standingsPosGap) &&
    isFiniteNum(context?.standingsPosGapCardsMultiplier) &&
    Math.abs(context.standingsPosGapCardsMultiplier - 1) >= 0.004
  ) {
    const pct = Math.abs((context.standingsPosGapCardsMultiplier - 1) * 100).toFixed(1);
    const dir = context.standingsPosGapCardsMultiplier >= 1 ? 'raises' : 'trims';
    contextDrivers.push(`league table gap of ${context.standingsPosGap} places ${dir} cards by ${pct}%`);
  }

  if (
    family === 'result' &&
    context?.standingsContext &&
    Math.abs(context.standingsContext.motivationHomeShift) >= 0.01
  ) {
    const favoredSide = context.standingsContext.asymmetricMotivation === 'home' ? home : away;
    contextDrivers.push(`late season table stakes favor ${favoredSide}`);
  }

  if (allow('homeAdvantageDelta')) {
    const fmtSigned = (n: number) => `${n >= 0 ? '+' : '\u2212'}${Math.abs(n).toFixed(2)}`;
    if (family === 'cards') {
      if (expCards !== null) {
        contextDrivers.push(`cards model applies +0.00 home venue adjustment`);
      }
    } else if (family === 'corners') {
      if (expCornersHome !== null && expCornersAway !== null) {
        const cfg = getLeagueCalibratedConfig(context?.competitionCode || fixture.competition?.code);
        const lh = context?.leagueAvgHomeCorners ?? cfg?.corners?.avgHomeCorners ?? 5.4;
        const la = context?.leagueAvgAwayCorners ?? cfg?.corners?.avgAwayCorners ?? 4.6;
        const nm = (lh + la) / 2;
        const haCorners =
          topPick?.homeAdvantageUnit === 'corners' && isFiniteNum(topPick.homeAdvantageDelta)
            ? topPick.homeAdvantageDelta
            : isFiniteNum(context?.homeAdvantageCornersDelta)
            ? context.homeAdvantageCornersDelta
            : lh > 0
            ? Number((expCornersHome * (1 - nm / lh)).toFixed(2))
            : null;
        if (haCorners !== null) {
          contextDrivers.push(`home advantage adds ${fmtSigned(haCorners)} corners for ${home}`);
        }
      }
    } else if (homeXg !== null && awayXg !== null) {
      const cfg = getLeagueCalibratedConfig(context?.competitionCode || fixture.competition?.code);
      const lh = context?.leagueAvgHomeGoals ?? cfg?.goals?.avgHomeGoals ?? 1.45;
      const la = context?.leagueAvgAwayGoals ?? cfg?.goals?.avgAwayGoals ?? 1.20;
      const nm = (lh + la) / 2;
      const haGoals =
        (topPick?.homeAdvantageUnit === 'goals' || topPick?.homeAdvantageUnit === undefined) &&
        isFiniteNum(topPick?.homeAdvantageDelta)
          ? topPick.homeAdvantageDelta
          : isFiniteNum(context?.homeAdvantageGoalsDelta)
          ? context.homeAdvantageGoalsDelta
          : lh > 0
          ? Number((homeXg * (1 - nm / lh)).toFixed(2))
          : null;
      if (haGoals !== null) {
        contextDrivers.push(`home advantage adds ${fmtSigned(haGoals)} goals for ${home}`);
      }
      if (
        context?.shadowVenueRatings?.active &&
        isFiniteNum(context.shadowVenueRatings.venueGoalsDiffVsAverage)
      ) {
        contextDrivers.push(
          `${home} at home: ${fmtSigned(context.shadowVenueRatings.venueGoalsDiffVsAverage)} goals vs their average`
        );
      }
    }
  }

  if (allow('isDerby') && context?.isDerby && family !== 'cards') {
    contextDrivers.push('derby rivalry intensity applies');
  }

  if (
    allow('homeAvgFoulsCommitted') &&
    isFiniteNum(context?.homeAvgFoulsCommitted) &&
    isFiniteNum(context?.awayAvgFoulsCommitted) &&
    isFiniteNum(context?.foulsSampleCount) &&
    context.foulsSampleCount >= 5
  ) {
    contextDrivers.push(
      `clubs commit ${context.homeAvgFoulsCommitted.toFixed(1)} and ${context.awayAvgFoulsCommitted.toFixed(
        1
      )} fouls per match`
    );
  }

  if (allow('scheduleFatigue')) {
    if (context?.factors?.schedule_fatigue?.isMeasured && context.factors.schedule_fatigue.description) {
      contextDrivers.push(cleanDisplayText(context.factors.schedule_fatigue.description).replace(/\.$/, ''));
    } else if (hasScheduleCongestion) {
      contextDrivers.push('fixture congestion raises rotation risk');
    }
  }

  if (allow('squadAbsences') && hasKeyAbsences) {
    contextDrivers.push('squad absences weigh on attacking output');
  }

  if (isLowScoringTendency && totalXg !== null) {
    contextDrivers.push(`low scoring projection (${totalXg.toFixed(2)} combined xG)`);
  }

  if (allow('sampleDepth') && isModerateSample && homeSamples !== null && awaySamples !== null) {
    contextDrivers.push(`moderate sample depth (${homeSamples} vs ${awaySamples} matches)`);
  }

  if (
    topPick?.h2hConflictDetected &&
    topPick.h2hConflictReason &&
    (evaluation.activeH2HMode === 'h2h' || topPick.evidence?.h2h?.activeMode === 'h2h') &&
    family !== 'cards' &&
    family !== 'corners'
  ) {
    contextDrivers.push(cleanDisplayText(topPick.h2hConflictReason).replace(/\.$/, ''));
  }

  let sentence3Context = '';
  if (contextDrivers.length > 0) {
    const joined = contextDrivers.slice(0, 3).join('; ');
    sentence3Context = cleanDisplayText(`${joined.charAt(0).toUpperCase() + joined.slice(1)}.`);
  }

  // Sentence 4: Complete, well-formed market price & team news sentence (NEVER truncated mid-sentence)
  let sentence4Market = '';
  if (topPick) {
    const lineupKnown = context?.lineupConfirmed !== undefined;
    const teamNewsClause = lineupKnown
      ? context.lineupConfirmed
        ? 'team news is confirmed'
        : 'team news is not confirmed yet'
      : '';

    const isMultiGoalsPick =
      topPick.optionType === 'multi_goals' ||
      topPick.optionType === 'team_multi_goals' ||
      topPick.optionType === 'first_half_multi_goals' ||
      topPick.marketCategory === 'multi_goals';
    const thresholdPct = isMultiGoalsPick ? '60.0%' : '70.0%';

    let marketBody = '';
    if (topPick.optionType === 'goal_runs' || topPick.marketCategory === 'goal_runs') {
      marketBody = `Experimental speculative market (probability only, no bookmaker price or EV, no in game score effects assumed) until 100 picks settle with real goal order data`;
    } else if (isFiniteNum(topPick.marketOdds) && topPick.marketOdds > 1 && isFiniteNum(topPick.expectedValue)) {
      const evPct = (topPick.expectedValue * 100).toFixed(1);
      const evSign = topPick.expectedValue >= 0 ? '+' : '\u2212';
      marketBody = `Backed by ${topPick.marketOdds.toFixed(2)} market odds (${evSign}${Math.abs(
        Number(evPct)
      ).toFixed(1)}% EV)`;
    } else {
      const ladderChosen = Boolean(
        topPick.evidence?.whyLineChosen && /highest line clearing/i.test(topPick.evidence.whyLineChosen)
      );
      marketBody = ladderChosen
        ? `No bookmaker price is available, so this is a model line only and is the highest line clearing our ${thresholdPct} confidence threshold`
        : `No bookmaker price is available, so this is a model line only clearing our ${thresholdPct} confidence threshold`;
    }

    if (
      allow('multiGoalsMeta') &&
      topPick.multiGoalsMeta &&
      isFiniteNum(topPick.multiGoalsMeta.span) &&
      isFiniteNum(topPick.multiGoalsMeta.expectedTotalGoals)
    ) {
      marketBody += `; selected band ${topPick.multiGoalsMeta.band} keeps range width at ${topPick.multiGoalsMeta.span} around ${topPick.multiGoalsMeta.expectedTotalGoals.toFixed(
        2
      )} expected goals`;
    }

    if (teamNewsClause) {
      marketBody += `; ${teamNewsClause}`;
    }
    sentence4Market = cleanDisplayText(`${marketBody}.`);
  } else {
    sentence4Market = cleanDisplayText(
      'All candidate lines were checked against walk forward validation, calibrated probability hurdles, and value gates before abstaining.'
    );
  }

  const parts = [sentence1, sentence2, sentence3Context, sentence4Market].filter(Boolean);
  const fullSummary = parts.slice(0, 4).join(' ');

  const driverTiles = buildFootballDriverTiles({
    family,
    fbScope,
    topPick,
    home,
    away,
    homeSamples,
    awaySamples,
    context,
    expCornersHome,
    expCornersAway,
    expCards,
    homeXg,
    awayXg,
    totalXg,
    rawHomeAvgScored,
    rawHomeAvgConceded,
    rawAwayAvgScored,
    rawAwayAvgConceded,
    h2hMeetingsCount,
    h2hAvgTotalGoals,
    h2hCardsMeetingsCount,
    h2hAvgTotalCards,
    h2hCornersMeetingsCount,
    h2hAvgTotalCorners,
    leagueCardsBaseline,
    firstHalfShare,
  });

  // Market-scoped reasoning payload (zero cross-market leakage)
  const reasoning: Record<string, any> = {
    sport: 'football',
    marketEvidenceFamily: family,
    marketScope: topMarketScope || null,
    status: topPick ? 'recommended' : 'abstain',
    ...(topPick ? {} : { reason: rawAbstainText || 'No evaluated market cleared calibrated probability and value gates' }),
    homeTeam: home,
    awayTeam: away,
    homeSampleMatches: homeSamples,
    awaySampleMatches: awaySamples,
    lineupConfirmed: Boolean(context?.lineupConfirmed),
    stateTags,
    moderateSampleRisk: isModerateSample,
    topPick: topPick
      ? {
          marketCode: topPick.marketCode,
          marketScope: topMarketScope || null,
          selection: cleanTopSel,
          probability: isFiniteNum(calProb) ? Number(calProb.toFixed(4)) : null,
          rawProbability: isFiniteNum(rawProb) ? Number(rawProb.toFixed(4)) : null,
          calibratedProbability: isFiniteNum(calProb) ? Number(calProb.toFixed(4)) : null,
          confidenceTier: topPick.confidenceTier,
          confidenceReason: derivedConfidenceReason || null,
          priceSource: cleanDisplayText(
            topPick.priceSource || (topPick.marketOdds ? 'Verified Odds' : 'Model line, no market price')
          ),
          marketOdds: topPick.marketOdds ?? null,
          expectedValue: topPick.expectedValue ?? null,
          ...(allow('multiGoalsMeta') ? { multiGoalsMeta: topPick.multiGoalsMeta ?? null } : {}),
          ...(allow('goalRunsMeta') ? { goalRunsMeta: topPick.goalRunsMeta ?? null } : {}),
        }
      : null,
  };

  if (family === 'cards') {
    if (fbScope.isTeamScoped) {
      const isHomeTarget = fbScope.scopeKind !== 'away';
      reasoning.targetTeam = isHomeTarget ? home : away;
      const hRate = context?.homeCardForRating;
      const aRate = context?.awayCardForRating;
      const share =
        isFiniteNum(hRate) && isFiniteNum(aRate) && hRate + aRate > 0
          ? (isHomeTarget ? hRate : aRate) / (hRate + aRate)
          : isHomeTarget
          ? 0.48
          : 0.52;
      reasoning.expectedTeamCards = expCards !== null ? Number((expCards * share).toFixed(2)) : null;
      reasoning.targetAvgCardsFor = isHomeTarget
        ? (isFiniteNum(context?.homeAvgCardsFor) ? context.homeAvgCardsFor : null)
        : (isFiniteNum(context?.awayAvgCardsFor) ? context.awayAvgCardsFor : null);
      reasoning.targetCardsWindow = isHomeTarget
        ? (context?.homeCardsWindow ?? null)
        : (context?.awayCardsWindow ?? null);
    } else {
      reasoning.expectedCards = expCards !== null ? Number(expCards.toFixed(2)) : null;
      reasoning.homeAvgCardsFor = isFiniteNum(context?.homeAvgCardsFor) ? context.homeAvgCardsFor : null;
      reasoning.awayAvgCardsFor = isFiniteNum(context?.awayAvgCardsFor) ? context.awayAvgCardsFor : null;
      reasoning.homeAvgYellowCards = isFiniteNum(context?.homeAvgYellowCards) ? context.homeAvgYellowCards : null;
      reasoning.awayAvgYellowCards = isFiniteNum(context?.awayAvgYellowCards) ? context.awayAvgYellowCards : null;
      reasoning.homeAvgRedCards = isFiniteNum(context?.homeAvgRedCards) ? context.homeAvgRedCards : null;
      reasoning.awayAvgRedCards = isFiniteNum(context?.awayAvgRedCards) ? context.awayAvgRedCards : null;
      reasoning.homeCardsWindow = context?.homeCardsWindow ?? null;
      reasoning.awayCardsWindow = context?.awayCardsWindow ?? null;
      reasoning.h2hCardsMeetingsCount = h2hCardsMeetingsCount >= 3 ? h2hCardsMeetingsCount : 0;
      reasoning.h2hAvgTotalCards = h2hCardsMeetingsCount >= 3 ? h2hAvgTotalCards : null;
    }
    reasoning.referee =
      context?.refereeAnnounced && context.referee ? cleanDisplayText(context.referee) : null;
    reasoning.refereeShrunkRate =
      context?.refereeAnnounced && isFiniteNum(context.refereeShrunkRate)
        ? context.refereeShrunkRate
        : null;
    reasoning.refereeLeagueBaseline = leagueCardsBaseline;
    reasoning.isDerby = Boolean(context?.isDerby);
  } else if (family === 'corners') {
    if (fbScope.isTeamScoped) {
      const isHomeTarget = fbScope.scopeKind !== 'away';
      reasoning.targetTeam = isHomeTarget ? home : away;
      reasoning.expectedTeamCorners = isHomeTarget
        ? (expCornersHome !== null ? Number(expCornersHome.toFixed(2)) : null)
        : (expCornersAway !== null ? Number(expCornersAway.toFixed(2)) : null);
      reasoning.targetAvgCornersFor = isHomeTarget
        ? (isFiniteNum(context?.homeAvgCornersFor) ? context.homeAvgCornersFor : null)
        : (isFiniteNum(context?.awayAvgCornersFor) ? context.awayAvgCornersFor : null);
      reasoning.opponentAvgCornersAgainst = isHomeTarget
        ? (isFiniteNum(context?.awayAvgCornersAgainst) ? context.awayAvgCornersAgainst : null)
        : (isFiniteNum(context?.homeAvgCornersAgainst) ? context.homeAvgCornersAgainst : null);
    } else {
      reasoning.expectedCornersHome = expCornersHome !== null ? Number(expCornersHome.toFixed(2)) : null;
      reasoning.expectedCornersAway = expCornersAway !== null ? Number(expCornersAway.toFixed(2)) : null;
      reasoning.homeAvgCornersFor = isFiniteNum(context?.homeAvgCornersFor) ? context.homeAvgCornersFor : null;
      reasoning.homeAvgCornersAgainst = isFiniteNum(context?.homeAvgCornersAgainst)
        ? context.homeAvgCornersAgainst
        : null;
      reasoning.awayAvgCornersFor = isFiniteNum(context?.awayAvgCornersFor) ? context.awayAvgCornersFor : null;
      reasoning.awayAvgCornersAgainst = isFiniteNum(context?.awayAvgCornersAgainst)
        ? context.awayAvgCornersAgainst
        : null;
      reasoning.h2hCornersMeetingsCount = h2hCornersMeetingsCount >= 3 ? h2hCornersMeetingsCount : 0;
      reasoning.h2hAvgTotalCorners = h2hCornersMeetingsCount >= 3 ? h2hAvgTotalCorners : null;
    }
  } else if (family === 'goal_runs') {
    reasoning.homeXg = topPick?.goalRunsMeta?.homeXg ?? (homeXg !== null ? Number(homeXg.toFixed(2)) : null);
    reasoning.awayXg = topPick?.goalRunsMeta?.awayXg ?? (awayXg !== null ? Number(awayXg.toFixed(2)) : null);
    reasoning.totalXg = topPick?.goalRunsMeta?.totalXg ?? totalXg;
    reasoning.goalRunsMeta = topPick?.goalRunsMeta ?? null;
  } else if (fbScope.isTeamScoped) {
    const isHomeTarget = fbScope.scopeKind !== 'away';
    reasoning.targetTeam = isHomeTarget ? home : away;
    reasoning.targetXg = isHomeTarget
      ? (homeXg !== null ? Number(homeXg.toFixed(2)) : null)
      : (awayXg !== null ? Number(awayXg.toFixed(2)) : null);
    reasoning.targetAvgScored = isHomeTarget ? rawHomeAvgScored : rawAwayAvgScored;
    reasoning.targetAvgConceded = isHomeTarget ? rawHomeAvgConceded : rawAwayAvgConceded;
    reasoning.opponentAvgConceded = isHomeTarget ? rawAwayAvgConceded : rawHomeAvgConceded;
  } else if (fbScope.isFirstHalf) {
    reasoning.firstHalfHomeXg = homeXg !== null ? Number((homeXg * firstHalfShare).toFixed(2)) : null;
    reasoning.firstHalfAwayXg = awayXg !== null ? Number((awayXg * firstHalfShare).toFixed(2)) : null;
    reasoning.firstHalfTotalXg =
      homeXg !== null && awayXg !== null ? Number(((homeXg + awayXg) * firstHalfShare).toFixed(2)) : null;
  } else {
    reasoning.homeXg = homeXg !== null ? Number(homeXg.toFixed(2)) : null;
    reasoning.awayXg = awayXg !== null ? Number(awayXg.toFixed(2)) : null;
    reasoning.totalXg = totalXg;
    reasoning.homeAvgScored = hasTeamAverages ? rawHomeAvgScored : null;
    reasoning.homeAvgConceded = hasTeamAverages ? rawHomeAvgConceded : null;
    reasoning.awayAvgScored = hasTeamAverages ? rawAwayAvgScored : null;
    reasoning.awayAvgConceded = hasTeamAverages ? rawAwayAvgConceded : null;
    reasoning.lowScoringTendency = isLowScoringTendency;
    reasoning.h2hMeetingsCount = h2hMeetingsCount >= 3 ? h2hMeetingsCount : 0;
    reasoning.h2hAvgTotalGoals = h2hMeetingsCount >= 3 ? h2hAvgTotalGoals : null;
  }

  const marketBoard = buildFootballMarketBoard({
    fixture,
    predictions: evaluation.predictions || [],
    topPick,
    context,
    isThinHistory: false,
  });

  const refPredForH2H = topPick || (evaluation.predictions && evaluation.predictions[0]) || null;
  const evH2H = refPredForH2H?.evidence?.h2h;
  const resolvedMeetingsCount =
    evaluation.h2hPanel?.meetingsCount ?? evH2H?.meetingsCount ?? h2hMeetingsCount;
  const minMeetingsReq = evaluation.h2hPanel?.minMeetings ?? 3;
  const resolvedSufficientH2H = resolvedMeetingsCount >= minMeetingsReq;
  const resolvedMode: 'baseline' | 'h2h' =
    evaluation.h2hPanel?.activeMode ?? evaluation.activeH2HMode ?? evH2H?.activeMode ?? 'baseline';

  const derivedH2HPanel: H2HPanelData = evaluation.h2hPanel
    ? {
        ...evaluation.h2hPanel,
        resultsSummary: cleanDisplayText(evaluation.h2hPanel.resultsSummary),
        sameVenueSummary: evaluation.h2hPanel.sameVenueSummary
          ? cleanDisplayText(evaluation.h2hPanel.sameVenueSummary)
          : undefined,
        effectLine: cleanDisplayText(evaluation.h2hPanel.effectLine),
        conflictRiskLine: evaluation.h2hPanel.conflictRiskLine
          ? cleanDisplayText(evaluation.h2hPanel.conflictRiskLine)
          : undefined,
      }
    : {
        meetingsCount: resolvedMeetingsCount,
        minMeetings: minMeetingsReq,
        sufficientHistory: resolvedSufficientH2H,
        resultsSummary: cleanDisplayText(
          evH2H?.resultsSummary ||
            (resolvedMeetingsCount > 0
              ? `${resolvedMeetingsCount} recent ${resolvedMeetingsCount === 1 ? 'meeting' : 'meetings'}`
              : '0 meetings in the last 5 years')
        ),
        sameVenueSummary: evH2H?.sameVenueSummary
          ? cleanDisplayText(evH2H.sameVenueSummary)
          : undefined,
        avgTotalGoals:
          evH2H?.avgTotalGoals !== undefined
            ? evH2H.avgTotalGoals
            : h2hMeetingsCount > 0
            ? h2hAvgTotalGoals
            : null,
        avgTotalCorners: evH2H?.avgTotalCorners ?? h2hAvgTotalCorners,
        avgTotalCards: evH2H?.avgTotalCards ?? h2hAvgTotalCards,
        bttsRate: evH2H?.bttsRate ?? null,
        over15Rate: evH2H?.over15Rate ?? null,
        over25Rate: evH2H?.over25Rate ?? null,
        over35Rate: evH2H?.over35Rate ?? null,
        weightStrength: !resolvedSufficientH2H
          ? 'none'
          : ((evH2H?.weightStrength as H2HPanelData['weightStrength']) || 'none'),
        effectLine: !resolvedSufficientH2H
          ? 'Not enough meetings to use H2H'
          : cleanDisplayText(
              evH2H?.effectLine ||
                (refPredForH2H && isFiniteNum(calProb)
                  ? `H2H weight on this pick: none, kept at ${pct(calProb)}`
                  : 'H2H weight on this pick: none')
            ),
        conflictDetected: Boolean(refPredForH2H?.h2hConflictDetected),
        conflictRiskLine: refPredForH2H?.h2hConflictReason
          ? cleanDisplayText(refPredForH2H.h2hConflictReason)
          : undefined,
        activeMode: resolvedMode,
        baselineProbWithoutH2H: refPredForH2H?.baselineProbabilityWithoutH2H,
        h2hProbWithH2H: refPredForH2H?.h2hAdjustedProbability,
      };

  const shadowPick = evaluation.shadowH2HTopPick;
  const h2hShadowSummary =
    shadowPick !== undefined
      ? {
          activeMode: resolvedMode,
          baselineHeadline: topPick ? cleanDisplayText(topPick.selection) : undefined,
          h2hHeadline: shadowPick ? cleanDisplayText(shadowPick.selection) : undefined,
          changedByH2H: Boolean(
            (topPick?.marketCode || null) !== (shadowPick?.marketCode || null)
          ),
          meetingsCount: resolvedMeetingsCount,
        }
      : undefined;

  let output: WrittenMatchExplanation = {
    oneLineSummary: splitFirstSentence(sentence1) || sentence1,
    fullSummary,
    driverTiles,
    marketBoard,
    h2hPanel: derivedH2HPanel,
    h2hShadowSummary,
    headlineSelectionReason: headlineReason,
    activePickMarketCode: topPick?.marketCode,
    activePickMarketScope: topMarketScope,
    activePickSelection: cleanTopSel || undefined,
    activePickProbability: isFiniteNum(calProb) ? Number(calProb.toFixed(4)) : undefined,
    activePickTier: topPick?.confidenceTier,
    confidenceTier: topPick?.confidenceTier,
    confidenceReason: derivedConfidenceReason,
    rawProbability: isFiniteNum(rawProb) ? Number(rawProb.toFixed(4)) : undefined,
    calibratedProbability: isFiniteNum(calProb) ? Number(calProb.toFixed(4)) : undefined,
    reasoning,
    alternates,
    generatedAt: new Date().toISOString(),
  };

  // Runtime consistency guard: never allow divergent header/text/tiles/evidence
  const validation = validateExplanationConsistency({
    sport: 'football',
    homeTeam: home,
    awayTeam: away,
    activePick:
      topPick && isFiniteNum(calProb)
        ? {
            marketCode: topPick.marketCode,
            selection: cleanTopSel,
            probability: calProb,
            confidenceTier: topPick.confidenceTier,
            optionType: topPick.optionType,
            marketCategory: topPick.marketCategory,
            marketFamily: topPick.marketFamily,
            period: topPick.period,
            side: topPick.side,
            multiGoalsMeta: topPick.multiGoalsMeta,
          }
        : null,
    explanation: output,
    isThinHistory: false,
  });

  if (!validation.valid && validation.safeFallbackOneLine && validation.safeFallbackFull) {
    output = {
      ...output,
      oneLineSummary: validation.safeFallbackOneLine,
      fullSummary: validation.safeFallbackFull,
      validationPassed: false,
      validationIssues: validation.issues.map((i) => i.code),
      fallbackApplied: true,
    };
  } else {
    output.validationPassed = true;
    output.fallbackApplied = false;
  }

  return output;
}

/**
 * Rebuilds `writtenExplanation` across a post-diversity slate so card, header,
 * explanation prose, driver tiles, and alternates always match the active pick.
 */
export function syncSlateExplanations<
  T extends {
    fixtureId: string;
    fixture: Fixture;
    topPick: MarketPrediction | null;
    predictions: MarketPrediction[];
    noRecommendationReason?: string;
    context?: FixtureContext;
    writtenExplanation?: WrittenMatchExplanation;
  }
>(items: T[]): T[] {
  return items.map((item) => {
    const existing = item.writtenExplanation ?? item.fixture.writtenExplanation;
    const isSignalConflict = Boolean(item.topPick?.headlineSelectionReason?.startsWith('Signals disagree:'));
    const syncedH2HPanel = existing?.h2hPanel
      ? {
          ...existing.h2hPanel,
          ...(isSignalConflict
            ? {
                conflictDetected: true,
                conflictRiskLine: cleanDisplayText(item.topPick!.headlineSelectionReason!),
              }
            : {}),
        }
      : undefined;
    const regenerated = generateFootballExplanation({
      fixture: item.fixture,
      evaluation: {
        topPick: item.topPick,
        predictions: item.predictions,
        noRecommendationReason: item.noRecommendationReason,
        ...(syncedH2HPanel ? { h2hPanel: syncedH2HPanel } : {}),
      },
      context: item.context,
      headlineSelectionReason: item.topPick?.headlineSelectionReason,
    });

    const synced: WrittenMatchExplanation = existing?.tierLocked
      ? {
          ...regenerated,
          oneLineSummary: existing.dailySummaryLimitReached
            ? existing.oneLineSummary
            : regenerated.oneLineSummary,
          fullSummary: '',
          driverTiles: [],
          marketBoard: [],
          h2hPanel: undefined,
          h2hShadowSummary: undefined,
          reasoning: {},
          alternates: [],
          tierLocked: true,
          dailySummaryLimitReached: Boolean(existing.dailySummaryLimitReached),
        }
      : existing
      ? {
          ...regenerated,
          tierLocked: existing.tierLocked,
          dailySummaryLimitReached: existing.dailySummaryLimitReached,
        }
      : regenerated;

    item.fixture.writtenExplanation = synced;
    return {
      ...item,
      writtenExplanation: synced,
    };
  });
}

function deriveBasketballHeadlineReason(
  topPick: BasketballPickCandidate | null,
  picks: BasketballPickCandidate[],
  explicitReason?: string
): string | undefined {
  const direct = explicitReason || (topPick as any)?.headlineSelectionReason;
  if (typeof direct === 'string' && direct.trim().length > 0) {
    return cleanDisplayText(direct.trim());
  }
  if (!topPick) return undefined;
  const hasPricedEv = Boolean(
    !topPick.isModelLine &&
      isFiniteNum(topPick.marketOdds) &&
      topPick.marketOdds > 1.0 &&
      isFiniteNum(topPick.expectedValue) &&
      topPick.expectedValue > 0
  );
  if (hasPricedEv) {
    const higherProbAlt = picks.find(
      (p) =>
        p.marketCode !== topPick.marketCode &&
        p.tier !== 'ABSTAIN' &&
        isFiniteNum(p.calibratedProbability) &&
        p.calibratedProbability > topPick.calibratedProbability + 0.0025
    );
    if (higherProbAlt) {
      return cleanDisplayText(
        `Selected ahead of higher probability alternates because verified bookmaker odds (${topPick.marketOdds!.toFixed(
          2
        )}) generate +${(topPick.expectedValue! * 100).toFixed(1)}% expected value.`
      );
    }
  }
  return undefined;
}

export function selectTopBasketballAlternates(
  picks: BasketballPickCandidate[],
  topPick: BasketballPickCandidate | null,
  options?: { headlineSelectionReason?: string; homeTeam?: string; awayTeam?: string }
): WrittenMatchAlternate[] {
  const seenCodes = new Set<string>();
  const seenSelections = new Set<string>();
  if (topPick) {
    seenCodes.add(topPick.marketCode);
    seenSelections.add(cleanDisplayText(topPick.selection).toLowerCase());
  }

  const tierRank = (t: BasketballPickCandidate['tier']) =>
    t === 'HIGH' ? 3 : t === 'MEDIUM' ? 2 : t === 'SPECULATIVE' ? 1 : 0;

  const sorted = [...picks]
    .filter((p) => p.tier !== 'ABSTAIN')
    .sort((a, b) => {
      const tr = tierRank(b.tier) - tierRank(a.tier);
      if (tr !== 0) return tr;
      const evDiff = (b.expectedValue ?? -1) - (a.expectedValue ?? -1);
      if (b.expectedValue !== null && a.expectedValue !== null && Math.abs(evDiff) > 0.005) {
        return evDiff;
      }
      return b.calibratedProbability - a.calibratedProbability;
    });

  const hasReason = Boolean(options?.headlineSelectionReason);
  const topProb = topPick ? topPick.calibratedProbability : null;

  const out: WrittenMatchAlternate[] = [];
  for (const p of sorted) {
    if (out.length >= 2) break;
    if (seenCodes.has(p.marketCode)) continue;
    const scopedLabel = resolveBasketballMarketLabelAndScope({
      marketCategory: p.marketCategory,
      side: p.side,
      isOver: !/\bunder\b/i.test(p.selection),
      line: p.line,
      rawSelection: p.selection,
      homeTeam: options?.homeTeam,
      awayTeam: options?.awayTeam,
    });
    const selClean = scopedLabel.selection;
    if (seenSelections.has(selClean.toLowerCase())) continue;
    if (!isFiniteNum(p.calibratedProbability) || p.calibratedProbability <= 0) continue;
    if (!hasReason && topProb !== null && p.calibratedProbability - topProb > 0.0025) continue;

    seenCodes.add(p.marketCode);
    seenSelections.add(selClean.toLowerCase());
    out.push({
      marketCode: p.marketCode,
      marketName: scopedLabel.marketName,
      marketScope: p.marketScope || scopedLabel.marketScope,
      selection: selClean,
      probability: Number(p.calibratedProbability.toFixed(4)),
      confidenceTier: p.tier === 'HIGH' ? 'HIGH' : p.tier === 'MEDIUM' ? 'MEDIUM' : 'LOW',
    });
  }
  return out;
}

export function generateBasketballExplanation(params: {
  fixture: Fixture;
  evaluation: BasketballGameEvaluation;
  activePickOverride?: BasketballPickCandidate | null;
}): WrittenMatchExplanation {
  const { fixture, evaluation, activePickOverride } = params;
  const home = getTeamName(fixture.homeTeam, 'Home');
  const away = getTeamName(fixture.awayTeam, 'Away');
  const proj = evaluation.projection;

  const homeGames = isFiniteNum(proj?.homeGamesPlayed) ? proj.homeGamesPlayed : null;
  const awayGames = isFiniteNum(proj?.awayGamesPlayed) ? proj.awayGamesPlayed : null;

  const rawBbReason = cleanDisplayText(evaluation.abstentionReason || '');
  const isBbStale = /\bout of date\b|\bstale\b|\bdays? ago\b/i.test(rawBbReason);
  if (evaluation.needsHistory) {
    if (isBbStale) {
      const s1 = cleanDisplayText(
        `Abstained for ${home} vs ${away}: ${rawBbReason.replace(/\.$/, '')}.`
      );
      const s2 = cleanDisplayText(
        'Recent game recency validation failed, so calibrated totals and team projections are withheld.'
      );
      return {
        oneLineSummary: s1,
        fullSummary: `${s1} ${s2}`,
        driverTiles: [{ label: 'Data recency', value: rawBbReason }],
        marketBoard: buildBasketballMarketBoard({ evaluation, topPick: null, homeTeam: home, awayTeam: away }),
        validationPassed: true,
        fallbackApplied: false,
        reasoning: {
          sport: 'basketball',
          status: 'abstain',
          abstainCategory: 'stale_data',
          league: evaluation.league,
          homeTeam: home,
          awayTeam: away,
          homeGamesPlayed: homeGames,
          awayGamesPlayed: awayGames,
          reason: rawBbReason,
        },
        alternates: [],
        generatedAt: new Date().toISOString(),
      };
    }
    const gamesClause =
      homeGames !== null && awayGames !== null
        ? `: ${home} has ${plural(homeGames, 'stored game', 'stored games')} and ${away} has ${plural(
            awayGames,
            'stored game',
            'stored games'
          )}`
        : '';
    const s1 = cleanDisplayText(
      `Not enough history to recommend a pick for ${home} vs ${away}${gamesClause}.`
    );
    let s2 =
      rawBbReason ||
      'Additional verified season games are needed before publishing calibrated totals.';
    if (s2 && !/[.!?]$/.test(s2)) s2 += '.';
    const thinTiles: ExplanationDriverTile[] = [];
    if (homeGames !== null && awayGames !== null) {
      thinTiles.push({ label: 'Sample depth', value: `${homeGames}H / ${awayGames}A games` });
    }
    return {
      oneLineSummary: s1,
      fullSummary: `${s1} ${s2}`,
      driverTiles: thinTiles,
      marketBoard: buildBasketballMarketBoard({ evaluation, topPick: null, homeTeam: home, awayTeam: away }),
      validationPassed: true,
      fallbackApplied: false,
      reasoning: {
        sport: 'basketball',
        status: 'thin_history',
        league: evaluation.league,
        homeTeam: home,
        awayTeam: away,
        homeGamesPlayed: homeGames,
        awayGamesPlayed: awayGames,
        reason: s2,
      },
      alternates: [],
      generatedAt: new Date().toISOString(),
    };
  }

  const topPick = activePickOverride !== undefined ? activePickOverride : evaluation.topPick;
  const bbScope = resolveBasketballTargetScope(topPick, home, away);
  const scopedTopBb = topPick
    ? resolveBasketballMarketLabelAndScope({
        marketCategory: topPick.marketCategory,
        side: topPick.side,
        isOver: !/\bunder\b/i.test(topPick.selection),
        line: topPick.line,
        rawSelection: topPick.selection,
        homeTeam: home,
        awayTeam: away,
      })
    : null;
  const topBbMarketScope = topPick
    ? topPick.marketScope || scopedTopBb?.marketScope
    : undefined;

  const bbHeadlineReason = deriveBasketballHeadlineReason(topPick, evaluation.picks || []);
  const alternates = selectTopBasketballAlternates(evaluation.picks || [], topPick, {
    headlineSelectionReason: bbHeadlineReason,
    homeTeam: home,
    awayTeam: away,
  });

  const cleanTopSel = scopedTopBb
    ? scopedTopBb.selection
    : topPick
    ? cleanDisplayText(topPick.selection)
    : '';
  const sentence1 =
    topPick && isFiniteNum(topPick.calibratedProbability)
      ? cleanDisplayText(
          `Model recommends ${cleanTopSel} at ${pct(topPick.calibratedProbability)} (${tierToDisplayLabel(
            topPick.tier
          )} confidence).`
        )
      : cleanDisplayText(
          `No qualified pick for ${home} vs ${away}: calibrated totals sit too close to available lines.`
        );

  const hasMeans =
    isFiniteNum(proj?.homeMean) &&
    isFiniteNum(proj?.awayMean) &&
    isFiniteNum(proj?.gameTotalMean);
  const hasStd = isFiniteNum(proj?.gameTotalStd);

  // Scope-matched basketball sentence2 (never mixes gameTotalMean or wrong team's avg into team/1H totals)
  let sentence2 = '';
  if (bbScope.isTeamScoped) {
    const isHomeTarget = bbScope.scopeKind === 'home';
    const targetTeam = isHomeTarget ? home : away;
    const oppTeam = isHomeTarget ? away : home;
    const targetScored = isHomeTarget ? proj?.homeAvgScored : proj?.awayAvgScored;
    const oppAllowed = isHomeTarget ? proj?.awayAvgAllowed : proj?.homeAvgAllowed;
    const hasScopedScoring = isFiniteNum(targetScored) && isFiniteNum(oppAllowed);

    if (bbScope.isFirstHalf) {
      const h1TargetMean = isFiniteNum(topPick?.projectedMean)
        ? topPick.projectedMean
        : isHomeTarget
        ? proj?.h1HomeMean
        : proj?.h1AwayMean;
      const shareClause = isFiniteNum(proj?.h1ShareApplied)
        ? ` (${(proj.h1ShareApplied * 100).toFixed(1)}% 1st half share)`
        : '';
      const avgClause =
        isFiniteNum(targetScored) && isFiniteNum(oppAllowed)
          ? `, with ${targetTeam} averaging ${targetScored.toFixed(1)} full game pts scored vs ${oppTeam} allowing ${oppAllowed.toFixed(1)} pts`
          : '';
      if (isFiniteNum(h1TargetMean)) {
        sentence2 = cleanDisplayText(
          `Model projects ${targetTeam} 1st half at ${h1TargetMean.toFixed(1)} pts${shareClause}${avgClause}.`
        );
      } else if (hasScopedScoring && isFiniteNum(targetScored) && isFiniteNum(oppAllowed)) {
        sentence2 = cleanDisplayText(
          `${targetTeam} averages ${targetScored.toFixed(1)} pts scored vs ${oppTeam} allowing ${oppAllowed.toFixed(1)} pts.`
        );
      }
    } else {
      const targetMean = isFiniteNum(topPick?.projectedMean)
        ? topPick.projectedMean
        : isHomeTarget
        ? proj?.homeMean
        : proj?.awayMean;
      const targetStd = topPick?.projectedStd;
      const stdClause = isFiniteNum(targetStd) ? ` (std ${targetStd.toFixed(1)} pts)` : '';
      const avgClause =
        isFiniteNum(targetScored) && isFiniteNum(oppAllowed)
          ? `, with ${targetTeam} averaging ${targetScored.toFixed(1)} pts scored vs ${oppTeam} allowing ${oppAllowed.toFixed(1)} pts`
          : '';
      if (isFiniteNum(targetMean)) {
        sentence2 = cleanDisplayText(
          `Model projects ${targetTeam} at ${targetMean.toFixed(1)} pts${stdClause}${avgClause}.`
        );
      } else if (hasScopedScoring && isFiniteNum(targetScored) && isFiniteNum(oppAllowed)) {
        sentence2 = cleanDisplayText(
          `${targetTeam} averages ${targetScored.toFixed(1)} pts scored vs ${oppTeam} allowing ${oppAllowed.toFixed(1)} pts.`
        );
      }
    }
  } else if (bbScope.isFirstHalf) {
    const h1Home = proj?.h1HomeMean;
    const h1Away = proj?.h1AwayMean;
    const h1Total = isFiniteNum(proj?.h1TotalMean) ? proj.h1TotalMean : topPick?.projectedMean;
    const h1Std = isFiniteNum(proj?.h1TotalStd) ? proj.h1TotalStd : topPick?.projectedStd;
    const stdClause = isFiniteNum(h1Std) ? `, std ${h1Std.toFixed(1)} pts` : '';
    const hScored = proj?.homeAvgScored;
    const aAllowed = proj?.awayAvgAllowed;
    const avgClause =
      isFiniteNum(hScored) && isFiniteNum(aAllowed)
        ? `, with ${home} averaging ${hScored.toFixed(1)} pts scored vs ${away} allowing ${aAllowed.toFixed(1)} pts`
        : '';
    if (
      isFiniteNum(h1Home) &&
      isFiniteNum(h1Away) &&
      isFiniteNum(h1Total) &&
      Math.abs(h1Home + h1Away - h1Total) <= 3.0
    ) {
      sentence2 = cleanDisplayText(
        `Model projects 1st half scoring at ${h1Home.toFixed(1)} for ${home} and ${h1Away.toFixed(
          1
        )} for ${away} (${h1Total.toFixed(1)} 1st half pts${stdClause})${avgClause}.`
      );
    } else if (isFiniteNum(h1Total)) {
      sentence2 = cleanDisplayText(
        `Model projects 1st half scoring at ${h1Total.toFixed(1)} pts${stdClause}${avgClause}.`
      );
    }
  } else {
    const hScored = proj?.homeAvgScored;
    const aAllowed = proj?.awayAvgAllowed;
    const hasTeamScoring = isFiniteNum(hScored) && isFiniteNum(aAllowed);
    if (hasMeans) {
      const stdClause = hasStd ? `, std ${proj.gameTotalStd.toFixed(1)} pts` : '';
      const avgClause =
        isFiniteNum(hScored) && isFiniteNum(aAllowed)
          ? `, with ${home} averaging ${hScored.toFixed(1)} pts scored vs ${away} allowing ${aAllowed.toFixed(
              1
            )} pts`
          : '';
      sentence2 = cleanDisplayText(
        `Model projects ${home} ${proj.homeMean.toFixed(1)} pts and ${away} ${proj.awayMean.toFixed(
          1
        )} pts (${proj.gameTotalMean.toFixed(1)} total pts${stdClause})${avgClause}.`
      );
    } else if (hasTeamScoring && isFiniteNum(hScored) && isFiniteNum(aAllowed)) {
      sentence2 = cleanDisplayText(
        `${home} averages ${hScored.toFixed(1)} points scored vs ${away} allowing ${aAllowed.toFixed(
          1
        )} points.`
      );
    }
  }

  const contextParts: string[] = [];
  if (isFiniteNum(proj?.paceAdjustment)) {
    const paceDeltaStr =
      proj.paceAdjustment >= 0
        ? `+${proj.paceAdjustment.toFixed(1)}`
        : `\u2212${Math.abs(proj.paceAdjustment).toFixed(1)}`;
    contextParts.push(
      Math.abs(proj.paceAdjustment) >= 0.3
        ? bbScope.isTeamScoped
          ? `pace matchup shifts team scoring by ${paceDeltaStr} pts`
          : `pace matchup shifts total by ${paceDeltaStr} pts`
        : `neutral pace matchup (${paceDeltaStr} pts)`
    );
  }

  const hasBothRest = isFiniteNum(proj?.homeRestDays) && isFiniteNum(proj?.awayRestDays);
  if (proj?.homeIsB2B && proj?.awayIsB2B) {
    contextParts.push(`both teams play on zero days rest in a back to back spot`);
  } else if (proj?.homeIsB2B) {
    const detail = hasBothRest ? ` (${proj.homeRestDays}d rest vs ${proj.awayRestDays}d for ${away})` : '';
    contextParts.push(`${home} plays on a back to back${detail}`);
  } else if (proj?.awayIsB2B) {
    const detail = hasBothRest ? ` (${proj.awayRestDays}d rest vs ${proj.homeRestDays}d for ${home})` : '';
    contextParts.push(`${away} plays on a back to back${detail}`);
  } else if (hasBothRest) {
    contextParts.push(
      `rest stands at ${plural(proj.homeRestDays!, 'day', 'days')} for ${home} and ${plural(
        proj.awayRestDays!,
        'day',
        'days'
      )} for ${away}`
    );
  }

  if (homeGames !== null && awayGames !== null && (homeGames < 10 || awayGames < 10)) {
    contextParts.push(`early sample risk (${homeGames} vs ${awayGames} games)`);
  }

  let contextSentence = '';
  if (contextParts.length > 0) {
    const joined = contextParts.join('; ');
    contextSentence = cleanDisplayText(`${joined.charAt(0).toUpperCase() + joined.slice(1)}.`);
  }

  let marketNote = '';
  const hasSportsbookTotal = isFiniteNum(fixture.basketballStats?.sportsbookTotal);
  const isFullGameTotal = !bbScope.isTeamScoped && !bbScope.isFirstHalf;
  const gameTotalStr =
    isFullGameTotal && isFiniteNum(proj?.gameTotalMean)
      ? ` (game total ${proj.gameTotalMean.toFixed(1)} pts)`
      : '';

  if (
    topPick &&
    !topPick.isModelLine &&
    isFiniteNum(topPick.marketOdds) &&
    isFiniteNum(topPick.projectedMean) &&
    isFiniteNum(topPick.line)
  ) {
    const evPart = isFiniteNum(topPick.expectedValue)
      ? ` (${topPick.expectedValue >= 0 ? '+' : '\u2212'}${Math.abs(topPick.expectedValue * 100).toFixed(1)}% EV)`
      : '';
    marketNote = `Model projects ${topPick.projectedMean.toFixed(1)} pts vs ${cleanDisplayText(
      topPick.priceSource
    )} line ${topPick.line.toFixed(1)} pts${gameTotalStr} at ${topPick.marketOdds.toFixed(2)} odds${evPart}.`;
  } else if (isFullGameTotal && hasSportsbookTotal && isFiniteNum(proj?.gameTotalMean)) {
    marketNote = `Model total ${proj.gameTotalMean.toFixed(1)} pts vs ${fixture.basketballStats!.sportsbookTotal!.toFixed(
      1
    )} pts posted total; no bookmaker price is available, so this is a model line only.`;
  } else if (topPick && isFiniteNum(topPick.projectedMean) && isFiniteNum(topPick.line)) {
    marketNote = `Model projects ${topPick.projectedMean.toFixed(1)} pts vs ${topPick.line.toFixed(
      1
    )} pts line${gameTotalStr}; no bookmaker price is available, so this is a model line only.`;
  } else if (evaluation.abstentionReason) {
    marketNote = cleanDisplayText(evaluation.abstentionReason);
    if (marketNote && !/[.!?]$/.test(marketNote)) marketNote += '.';
  }

  const fullSummary = [sentence1, sentence2, contextSentence, cleanDisplayText(marketNote)]
    .filter(Boolean)
    .slice(0, 4)
    .join(' ');

  const bbConfidenceTier: ConfidenceTier | undefined = topPick
    ? topPick.tier === 'HIGH'
      ? 'HIGH'
      : topPick.tier === 'MEDIUM'
      ? 'MEDIUM'
      : 'LOW'
    : undefined;
  const bbConfidenceReason =
    topPick && bbConfidenceTier === 'LOW'
      ? homeGames !== null && homeGames < 10
        ? cleanDisplayText(`only ${plural(homeGames, 'recent game', 'recent games')} for ${home}`)
        : awayGames !== null && awayGames < 10
        ? cleanDisplayText(`only ${plural(awayGames, 'recent game', 'recent games')} for ${away}`)
        : cleanDisplayText('small edge or elevated total variance')
      : undefined;

  const bbTiles: ExplanationDriverTile[] = [];
  if (bbScope.isTeamScoped) {
    const isHomeTarget = bbScope.scopeKind === 'home';
    const targetTeam = isHomeTarget ? home : away;
    const oppTeam = isHomeTarget ? away : home;
    const targetMean = bbScope.isFirstHalf
      ? isFiniteNum(topPick?.projectedMean)
        ? topPick.projectedMean
        : isHomeTarget
        ? proj?.h1HomeMean
        : proj?.h1AwayMean
      : isFiniteNum(topPick?.projectedMean)
      ? topPick.projectedMean
      : isHomeTarget
      ? proj?.homeMean
      : proj?.awayMean;
    const targetScored = isHomeTarget ? proj?.homeAvgScored : proj?.awayAvgScored;
    const oppAllowed = isHomeTarget ? proj?.awayAvgAllowed : proj?.homeAvgAllowed;

    if (isFiniteNum(targetMean)) {
      bbTiles.push({
        label: bbScope.isFirstHalf ? `${targetTeam} 1H proj` : `${targetTeam} proj`,
        value: `${targetMean.toFixed(1)} pts`,
      });
    }
    if (isFiniteNum(targetScored) && isFiniteNum(oppAllowed)) {
      bbTiles.push({
        label: `${targetTeam} vs ${oppTeam}`,
        value: `${targetScored.toFixed(1)} for / ${oppAllowed.toFixed(1)} allowed`,
      });
    }
  } else if (bbScope.isFirstHalf) {
    const h1Total = isFiniteNum(proj?.h1TotalMean) ? proj.h1TotalMean : topPick?.projectedMean;
    if (isFiniteNum(h1Total)) {
      bbTiles.push({ label: '1st half proj', value: `${h1Total.toFixed(1)} pts` });
    }
    if (isFiniteNum(proj?.h1HomeMean) && isFiniteNum(proj?.h1AwayMean)) {
      bbTiles.push({
        label: '1st half split',
        value: `${proj.h1HomeMean.toFixed(1)} / ${proj.h1AwayMean.toFixed(1)}`,
      });
    }
  } else {
    if (isFiniteNum(proj?.gameTotalMean)) {
      bbTiles.push({ label: 'Projected total', value: `${proj.gameTotalMean.toFixed(1)} pts` });
    }
    if (isFiniteNum(proj?.homeMean) && isFiniteNum(proj?.awayMean)) {
      bbTiles.push({
        label: 'Split projection',
        value: `${proj.homeMean.toFixed(1)} / ${proj.awayMean.toFixed(1)}`,
      });
    }
  }
  if (isFiniteNum(proj?.paceAdjustment)) {
    const sign = proj.paceAdjustment >= 0 ? '+' : '\u2212';
    bbTiles.push({
      label: 'Pace shift',
      value: `${sign}${Math.abs(proj.paceAdjustment).toFixed(1)} pts`,
    });
  }
  if (homeGames !== null && awayGames !== null) {
    bbTiles.push({ label: 'Sample depth', value: `${homeGames}H / ${awayGames}A games` });
  }

  let output: WrittenMatchExplanation = {
    oneLineSummary: splitFirstSentence(sentence1) || sentence1,
    fullSummary,
    driverTiles: bbTiles.slice(0, 4),
    marketBoard: buildBasketballMarketBoard({ evaluation, topPick, homeTeam: home, awayTeam: away }),
    headlineSelectionReason: bbHeadlineReason,
    activePickMarketCode: topPick?.marketCode,
    activePickMarketScope: topBbMarketScope,
    activePickSelection: cleanTopSel || undefined,
    activePickProbability:
      topPick && isFiniteNum(topPick.calibratedProbability)
        ? Number(topPick.calibratedProbability.toFixed(4))
        : undefined,
    activePickTier: bbConfidenceTier,
    confidenceTier: bbConfidenceTier,
    confidenceReason: bbConfidenceReason,
    rawProbability:
      topPick && isFiniteNum(topPick.calibratedProbability)
        ? Number(topPick.calibratedProbability.toFixed(4))
        : undefined,
    calibratedProbability:
      topPick && isFiniteNum(topPick.calibratedProbability)
        ? Number(topPick.calibratedProbability.toFixed(4))
        : undefined,
    reasoning: {
      sport: 'basketball',
      marketEvidenceFamily: 'basketball',
      marketScope: topBbMarketScope || null,
      status: topPick ? 'recommended' : 'abstain',
      league: evaluation.league,
      homeTeam: home,
      awayTeam: away,
      homeGamesPlayed: homeGames,
      awayGamesPlayed: awayGames,
      ...(bbScope.isTeamScoped
        ? {
            targetTeam: bbScope.scopeKind === 'away' ? away : home,
            targetProjected: isFiniteNum(topPick?.projectedMean)
              ? Number(topPick.projectedMean.toFixed(1))
              : null,
            targetAvgScored:
              bbScope.scopeKind === 'away'
                ? (isFiniteNum(proj?.awayAvgScored) ? Number(proj.awayAvgScored.toFixed(1)) : null)
                : (isFiniteNum(proj?.homeAvgScored) ? Number(proj.homeAvgScored.toFixed(1)) : null),
            opponentAvgAllowed:
              bbScope.scopeKind === 'away'
                ? (isFiniteNum(proj?.homeAvgAllowed) ? Number(proj.homeAvgAllowed.toFixed(1)) : null)
                : (isFiniteNum(proj?.awayAvgAllowed) ? Number(proj.awayAvgAllowed.toFixed(1)) : null),
          }
        : bbScope.isFirstHalf
        ? {
            h1HomeProjected: isFiniteNum(proj?.h1HomeMean) ? Number(proj.h1HomeMean.toFixed(1)) : null,
            h1AwayProjected: isFiniteNum(proj?.h1AwayMean) ? Number(proj.h1AwayMean.toFixed(1)) : null,
            h1ProjectedTotal: isFiniteNum(proj?.h1TotalMean) ? Number(proj.h1TotalMean.toFixed(1)) : null,
            h1ProjectedTotalStd: isFiniteNum(proj?.h1TotalStd) ? Number(proj.h1TotalStd.toFixed(1)) : null,
          }
        : {
            homeProjected: isFiniteNum(proj?.homeMean) ? Number(proj.homeMean.toFixed(1)) : null,
            awayProjected: isFiniteNum(proj?.awayMean) ? Number(proj.awayMean.toFixed(1)) : null,
            projectedTotal: isFiniteNum(proj?.gameTotalMean) ? Number(proj.gameTotalMean.toFixed(1)) : null,
            projectedTotalStd: isFiniteNum(proj?.gameTotalStd) ? Number(proj.gameTotalStd.toFixed(1)) : null,
            homeAvgScored: isFiniteNum(proj?.homeAvgScored) ? Number(proj.homeAvgScored.toFixed(1)) : null,
            awayAvgAllowed: isFiniteNum(proj?.awayAvgAllowed) ? Number(proj.awayAvgAllowed.toFixed(1)) : null,
            sportsbookTotal: hasSportsbookTotal ? fixture.basketballStats!.sportsbookTotal! : null,
          }),
      homePaceDelta: isFiniteNum(proj?.homePaceDelta) ? Number(proj.homePaceDelta.toFixed(2)) : null,
      awayPaceDelta: isFiniteNum(proj?.awayPaceDelta) ? Number(proj.awayPaceDelta.toFixed(2)) : null,
      paceAdjustment: isFiniteNum(proj?.paceAdjustment) ? Number(proj.paceAdjustment.toFixed(2)) : null,
      homeRestDays: isFiniteNum(proj?.homeRestDays) ? proj.homeRestDays : null,
      awayRestDays: isFiniteNum(proj?.awayRestDays) ? proj.awayRestDays : null,
      homeIsB2B: Boolean(proj?.homeIsB2B),
      awayIsB2B: Boolean(proj?.awayIsB2B),
      topPick: topPick
        ? {
            marketCode: topPick.marketCode,
            marketScope: topBbMarketScope || null,
            selection: cleanTopSel,
            line: topPick.line,
            probability: isFiniteNum(topPick.calibratedProbability)
              ? Number(topPick.calibratedProbability.toFixed(4))
              : null,
            tier: topPick.tier,
            isModelLine: topPick.isModelLine,
            priceSource: cleanDisplayText(topPick.priceSource),
            marketOdds: topPick.marketOdds,
            expectedValue: topPick.expectedValue,
          }
        : null,
    },
    alternates,
    generatedAt: new Date().toISOString(),
  };

  const validation = validateExplanationConsistency({
    sport: 'basketball',
    homeTeam: home,
    awayTeam: away,
    activePick:
      topPick && isFiniteNum(topPick.calibratedProbability)
        ? {
            marketCode: topPick.marketCode,
            selection: cleanTopSel,
            probability: topPick.calibratedProbability,
            confidenceTier: bbConfidenceTier,
            marketCategory: topPick.marketCategory,
            side: topPick.side,
          }
        : null,
    explanation: output,
    isThinHistory: false,
  });

  if (!validation.valid && validation.safeFallbackOneLine && validation.safeFallbackFull) {
    output = {
      ...output,
      oneLineSummary: validation.safeFallbackOneLine,
      fullSummary: validation.safeFallbackFull,
      validationPassed: false,
      validationIssues: validation.issues.map((i) => i.code),
      fallbackApplied: true,
    };
  } else {
    output.validationPassed = true;
    output.fallbackApplied = false;
  }

  return output;
}

/**
 * Generates an explanation dynamically anchored to a specific active basketball pick
 * (e.g., when a card filter selects a category pick different from the slate topPick).
 */
export function generateBasketballExplanationForPick(params: {
  fixture: Fixture;
  evaluation?: BasketballGameEvaluation;
  activePick: BasketballPickCandidate | null;
}): WrittenMatchExplanation | undefined {
  if (!params.evaluation) return params.fixture.writtenExplanation;
  return generateBasketballExplanation({
    fixture: params.fixture,
    evaluation: params.evaluation,
    activePickOverride: params.activePick,
  });
}
