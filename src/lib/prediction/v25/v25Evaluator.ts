// CALIBRALL: Dixon Coles v2.5 Fixture Evaluator
// Evaluates all authorized markets per fixture using contextual covariates,
// Platt calibration, match-specific competitive Asian handicaps, honest confidence tiers,
// per-prediction data completeness and uncertainty, sanity tripwires, and zero-force pick selection.

import {
  FixtureContext,
  MarketPrediction,
  SupportedOptionType,
  MarketCategory,
  MarketPeriod,
  QualificationStatus,
  PickEvidence,
  VerifiedMatchOdds,
  MultiGoalsMeta,
  GoalRunsMeta,
  H2HPanelData,
} from '@/types';
import { FeatureLayerEngine, V25FixtureFeatures } from './featureLayer';
import { DixonColesV25Engine, V25ScorelineMatrix, COVARIATE_COEFFICIENTS } from './dixonColesV25';
import { ConfidenceEngine } from './confidenceEngine';
import { WhyPanelGenerator } from './whyPanel';
import { cleanDisplayText, displayName, getTeamName } from '@/lib/utils/formatText';
import { formatSelectionName, isOptionTypeEnabled, resolveFootballMarketLabelAndScope } from '../marketCatalog';
import { isHighestScoringHalfDropped, isMultiGoalsEnabled } from './featureFlags';
import { getMarketBaseline } from '../baselines';
import { marketMonitor, getEquivalentCanonicalKey } from '../marketMonitor';
import { getMarketFamily, getAlternatePickFamily } from '../marketSelection';
import { calculateCorners1X2, poissonProb } from '../math';
import { compareFootballPicksByRank, computeFootballPickRankScore } from '../explanationValidator';
import { calculateFragilityScore } from '../fragilityAndSubstitutes';
import { applySideMarketShrink } from '../sideMarketShrink';
import { getCalibratedParams, getLeagueCalibratedConfig, getLeagueCapabilities } from '../calibratedParams';
import { checkMarketGating } from '../marketGating';
import { devigCompleteMarket } from '../oddsEngine';
import { isDisabledRecommendationMarket, isHighestScoringHalfMarket } from '@/lib/markets';
import {
  isLeagueShotsEnabled,
  evaluateShotsMarketsForFixture,
  SHOTS_PLAIN_ENGLISH,
  SOT_PLAIN_ENGLISH,
} from '../shotsModel';
import { shadowLearningLoop } from '../shadowLearningLoop';
import {
  classifyWeightStrength,
  computeH2HMarketAdjustment,
  DEFAULT_H2H_MIN_MEETINGS,
  H2HMarketAdjustmentResult,
  mapMarketCodeToH2HFamily,
} from '../h2hEngine';
import {
  getH2HCalibratedConfig,
  getH2HFamilyParams,
  getH2HRerankConfig,
  getLeagueH2HModeSync,
  isH2HPromotedForLeagueMarket,
} from '../h2hConfigStore';

export const PICK_CONFIDENCE_THRESHOLD = 0.70;
export const MULTI_GOALS_HIGH_THRESHOLD = 0.60;

export function getConfidenceThresholdForOption(optionType: SupportedOptionType): number {
  if (
    optionType === 'multi_goals' ||
    optionType === 'team_multi_goals' ||
    optionType === 'first_half_multi_goals' ||
    optionType === 'goal_runs'
  ) {
    return MULTI_GOALS_HIGH_THRESHOLD;
  }
  return PICK_CONFIDENCE_THRESHOLD;
}

export interface V25EvaluatedFixtureResult {
  engineVersion: 'v25.0';
  fixtureId: string;
  features: V25FixtureFeatures;
  scorelineMatrix: V25ScorelineMatrix;
  predictions: MarketPrediction[];
  topPick: MarketPrediction | null;
  alternativePicks: MarketPrediction[];
  noRecommendationReason?: string;
  dataCompletenessScore: number;
  h2hPanel?: H2HPanelData;
  activeH2HMode?: 'baseline' | 'h2h';
  shadowH2HTopPick?: MarketPrediction | null;
}

interface RawOptionCandidate {
  marketCode: string;
  optionType: SupportedOptionType;
  marketCategory: MarketCategory;
  marketName: string;
  selection: string;
  line?: number;
  period: MarketPeriod;
  settlementRule: string;
  rawProb: number;
  marketOdds?: number;
  deviggedProb?: number;
  pushProbability?: number;
  winProb?: number;
  halfWinProb?: number;
  pushProb?: number;
  halfLossProb?: number;
  lossProb?: number;
  handicapLine?: number;
  handicapType?: 'asian' | 'european';
  plainEnglishReason?: string;
  multiGoalsMeta?: MultiGoalsMeta;
  goalRunsMeta?: GoalRunsMeta;
  priceSource?: string;
  calibratedProbOverride?: number;
}

type LadderKind = 'over' | 'under' | 'ah';

interface LadderInfo {
  ladderKey: string;
  kind: LadderKind;
  numericValue: number;
}

function getLadderInfo(p: Pick<MarketPrediction, 'marketCode' | 'marketCategory' | 'optionType' | 'line' | 'handicapLine'>): LadderInfo | null {
  const code = p.marketCode;
  if (code.startsWith('TOTAL_GOALS_O') && p.line !== undefined) {
    return { ladderKey: 'total_goals_over', kind: 'over', numericValue: p.line };
  }
  if (code.startsWith('TOTAL_GOALS_U') && p.line !== undefined) {
    return { ladderKey: 'total_goals_under', kind: 'under', numericValue: p.line };
  }
  if (code.startsWith('TEAM_GOALS_HOME_O') && p.line !== undefined) {
    return { ladderKey: 'team_goals_home_over', kind: 'over', numericValue: p.line };
  }
  if (code.startsWith('TEAM_GOALS_HOME_U') && p.line !== undefined) {
    return { ladderKey: 'team_goals_home_under', kind: 'under', numericValue: p.line };
  }
  if (code.startsWith('TEAM_GOALS_AWAY_O') && p.line !== undefined) {
    return { ladderKey: 'team_goals_away_over', kind: 'over', numericValue: p.line };
  }
  if (code.startsWith('TEAM_GOALS_AWAY_U') && p.line !== undefined) {
    return { ladderKey: 'team_goals_away_under', kind: 'under', numericValue: p.line };
  }
  if (code.startsWith('FH_GOALS_O') && p.line !== undefined) {
    return { ladderKey: 'fh_goals_over', kind: 'over', numericValue: p.line };
  }
  if (code.startsWith('FH_GOALS_U') && p.line !== undefined) {
    return { ladderKey: 'fh_goals_under', kind: 'under', numericValue: p.line };
  }
  if (code.startsWith('CORNERS_O') && p.line !== undefined) {
    return { ladderKey: 'corners_over', kind: 'over', numericValue: p.line };
  }
  if (code.startsWith('CORNERS_U') && p.line !== undefined) {
    return { ladderKey: 'corners_under', kind: 'under', numericValue: p.line };
  }
  if (code.startsWith('CARDS_O') && p.line !== undefined) {
    return { ladderKey: 'cards_over', kind: 'over', numericValue: p.line };
  }
  if (code.startsWith('TEAM_CARDS_HOME_O') && p.line !== undefined) {
    return { ladderKey: 'team_cards_home_over', kind: 'over', numericValue: p.line };
  }
  if (code.startsWith('TEAM_CARDS_AWAY_O') && p.line !== undefined) {
    return { ladderKey: 'team_cards_away_over', kind: 'over', numericValue: p.line };
  }
  if (code.startsWith('CARDS_U') && p.line !== undefined) {
    return { ladderKey: 'cards_under', kind: 'under', numericValue: p.line };
  }
  if (p.optionType === 'asian_handicap' && p.handicapLine !== undefined) {
    const side = code.startsWith('AH_HOME_') ? 'home' : 'away';
    return { ladderKey: `ah_${side}`, kind: 'ah', numericValue: p.handicapLine };
  }
  if (code.startsWith('SHOTS_O') && p.line !== undefined) {
    return { ladderKey: 'total_shots_over', kind: 'over', numericValue: p.line };
  }
  if (code.startsWith('SHOTS_U') && p.line !== undefined) {
    return { ladderKey: 'total_shots_under', kind: 'under', numericValue: p.line };
  }
  if (code.startsWith('TEAM_SHOTS_HOME_O') && p.line !== undefined) {
    return { ladderKey: 'team_shots_home_over', kind: 'over', numericValue: p.line };
  }
  if (code.startsWith('TEAM_SHOTS_HOME_U') && p.line !== undefined) {
    return { ladderKey: 'team_shots_home_under', kind: 'under', numericValue: p.line };
  }
  if (code.startsWith('TEAM_SHOTS_AWAY_O') && p.line !== undefined) {
    return { ladderKey: 'team_shots_away_over', kind: 'over', numericValue: p.line };
  }
  if (code.startsWith('TEAM_SHOTS_AWAY_U') && p.line !== undefined) {
    return { ladderKey: 'team_shots_away_under', kind: 'under', numericValue: p.line };
  }
  if (code.startsWith('SOT_O') && p.line !== undefined) {
    return { ladderKey: 'total_sot_over', kind: 'over', numericValue: p.line };
  }
  if (code.startsWith('SOT_U') && p.line !== undefined) {
    return { ladderKey: 'total_sot_under', kind: 'under', numericValue: p.line };
  }
  if (code.startsWith('TEAM_SOT_HOME_O') && p.line !== undefined) {
    return { ladderKey: 'team_sot_home_over', kind: 'over', numericValue: p.line };
  }
  if (code.startsWith('TEAM_SOT_HOME_U') && p.line !== undefined) {
    return { ladderKey: 'team_sot_home_under', kind: 'under', numericValue: p.line };
  }
  if (code.startsWith('TEAM_SOT_AWAY_O') && p.line !== undefined) {
    return { ladderKey: 'team_sot_away_over', kind: 'over', numericValue: p.line };
  }
  if (code.startsWith('TEAM_SOT_AWAY_U') && p.line !== undefined) {
    return { ladderKey: 'team_sot_away_under', kind: 'under', numericValue: p.line };
  }
  if (p.optionType === 'multi_goals') {
    return { ladderKey: 'multi_goals_full', kind: 'over', numericValue: 0 };
  }
  if (p.optionType === 'team_multi_goals') {
    const side = code.startsWith('TEAM_MULTI_GOALS_HOME_') ? 'home' : 'away';
    return { ladderKey: `multi_goals_${side}`, kind: 'over', numericValue: 0 };
  }
  if (p.optionType === 'first_half_multi_goals') {
    return { ladderKey: 'multi_goals_first_half', kind: 'over', numericValue: 0 };
  }
  return null;
}

function resolveExactDeviggedProb(
  marketCode: string,
  marketOdds: number | undefined,
  odds: VerifiedMatchOdds,
  handicapLine?: number
): number | undefined {
  if (!marketOdds || marketOdds <= 1.0) return undefined;

  if (
    (marketCode === '1X2_HOME' || marketCode === '1X2_DRAW' || marketCode === '1X2_AWAY') &&
    odds.homeWin && odds.homeWin > 1.0 &&
    odds.draw && odds.draw > 1.0 &&
    odds.awayWin && odds.awayWin > 1.0
  ) {
    const { deviggedProbs } = devigCompleteMarket([odds.homeWin, odds.draw, odds.awayWin]);
    if (marketCode === '1X2_HOME') return deviggedProbs[0];
    if (marketCode === '1X2_DRAW') return deviggedProbs[1];
    return deviggedProbs[2];
  }

  if (
    (marketCode === 'TOTAL_GOALS_O25' || marketCode === 'TOTAL_GOALS_U25') &&
    odds.over25Goals && odds.over25Goals > 1.0 &&
    odds.under25Goals && odds.under25Goals > 1.0
  ) {
    const { deviggedProbs } = devigCompleteMarket([odds.over25Goals, odds.under25Goals]);
    return marketCode === 'TOTAL_GOALS_O25' ? deviggedProbs[0] : deviggedProbs[1];
  }

  if (
    (marketCode === 'BTTS_YES' || marketCode === 'BTTS_NO') &&
    odds.bttsYes && odds.bttsYes > 1.0 &&
    odds.bttsNo && odds.bttsNo > 1.0
  ) {
    const { deviggedProbs } = devigCompleteMarket([odds.bttsYes, odds.bttsNo]);
    return marketCode === 'BTTS_YES' ? deviggedProbs[0] : deviggedProbs[1];
  }

  if (
    (marketCode === 'CORNERS_O95' || marketCode === 'CORNERS_U95') &&
    odds.over95Corners && odds.over95Corners > 1.0 &&
    odds.under95Corners && odds.under95Corners > 1.0
  ) {
    const { deviggedProbs } = devigCompleteMarket([odds.over95Corners, odds.under95Corners]);
    return marketCode === 'CORNERS_O95' ? deviggedProbs[0] : deviggedProbs[1];
  }

  if (
    (marketCode === 'CARDS_O45' || marketCode === 'CARDS_U45') &&
    odds.over45Cards && odds.over45Cards > 1.0 &&
    odds.under45Cards && odds.under45Cards > 1.0
  ) {
    const { deviggedProbs } = devigCompleteMarket([odds.over45Cards, odds.under45Cards]);
    return marketCode === 'CARDS_O45' ? deviggedProbs[0] : deviggedProbs[1];
  }

  if (marketCode.startsWith('AH_') && handicapLine !== undefined) {
    const isHome = marketCode.startsWith('AH_HOME_');
    const hLine = isHome ? handicapLine : -handicapLine;
    const aLine = -hLine;
    const hPrice = odds.asianHandicapHome?.[String(hLine)] ?? (odds.asianHandicapHome as Record<number, number> | undefined)?.[hLine];
    const aPrice = odds.asianHandicapAway?.[String(aLine)] ?? (odds.asianHandicapAway as Record<number, number> | undefined)?.[aLine];
    if (hPrice && hPrice > 1.0 && aPrice && aPrice > 1.0) {
      const { deviggedProbs } = devigCompleteMarket([hPrice, aPrice]);
      return isHome ? deviggedProbs[0] : deviggedProbs[1];
    }
  }

  // Fallback when only one side of the book is available
  return Math.max(0.02, Math.min(0.98, (1 / marketOdds) / 1.05));
}

function buildH2HPanelData(
  features: V25FixtureFeatures,
  activeH2HMode: 'baseline' | 'h2h',
  refPred: MarketPrediction | null,
  context: FixtureContext
): H2HPanelData {
  const cfg = getH2HCalibratedConfig();
  const minMeetings = cfg.minMeetings ?? DEFAULT_H2H_MIN_MEETINGS;
  const bundle = features.h2hContext?.bundle;
  const meetingsCount = bundle?.meetingsCount ?? features.h2h.meetingsCount ?? 0;
  const sufficientHistory = meetingsCount >= minMeetings;

  const homeDisp = displayName(context.homeTeamName);
  const resultsSummary = cleanDisplayText(
    bundle?.resultsSummaryText ||
      (meetingsCount > 0
        ? `${meetingsCount} ${meetingsCount === 1 ? 'meeting' : 'meetings'} (${features.h2h.homeWins}W ${features.h2h.draws}D ${features.h2h.awayWins}L)`
        : '0 meetings in the last 5 years')
  );

  const sameVenueSummary =
    bundle && bundle.sameVenue.n > 0
      ? cleanDisplayText(
          `At ${homeDisp}: ${bundle.sameVenue.winsHome}W ${bundle.sameVenue.draws}D ${bundle.sameVenue.winsAway}L in ${bundle.sameVenue.n} ${bundle.sameVenue.n === 1 ? 'meeting' : 'meetings'}`
        )
      : undefined;

  const avgTotalGoals =
    bundle && meetingsCount > 0 ? Number(bundle.avgTotalGoals.toFixed(2)) : null;
  const avgTotalCorners =
    bundle && bundle.cornerMeetingsCount > 0 && bundle.avgTotalCorners !== null
      ? Number(bundle.avgTotalCorners.toFixed(2))
      : null;
  const avgTotalCards =
    bundle && bundle.cardMeetingsCount > 0 && bundle.avgTotalCards !== null
      ? Number(bundle.avgTotalCards.toFixed(2))
      : null;

  const refProb = refPred ? (refPred.calibratedProbability ?? refPred.modelProbability) : null;
  const weightStrength = !sufficientHistory
    ? 'none'
    : classifyWeightStrength(refPred?.h2hWeightApplied ?? 0, Boolean(refPred?.h2hConflictDetected));
  const effectLine = !sufficientHistory
    ? 'Not enough meetings to use H2H'
    : cleanDisplayText(
        refPred?.h2hEffectLine ||
          (refProb !== null
            ? `H2H weight on this pick: none, kept at ${(refProb * 100).toFixed(1)}%`
            : 'H2H weight on this pick: none')
      );

  return {
    meetingsCount,
    minMeetings,
    sufficientHistory,
    resultsSummary,
    sameVenueSummary,
    avgTotalGoals,
    avgTotalCorners,
    avgTotalCards,
    bttsRate: bundle?.bttsRate ?? null,
    over15Rate: bundle?.over15Rate ?? null,
    over25Rate: bundle?.over25Rate ?? null,
    over35Rate: bundle?.over35Rate ?? null,
    weightStrength,
    effectLine,
    conflictDetected: Boolean(refPred?.h2hConflictDetected),
    conflictRiskLine: refPred?.h2hConflictReason ? cleanDisplayText(refPred.h2hConflictReason) : undefined,
    activeMode: activeH2HMode,
    baselineProbWithoutH2H: refPred?.baselineProbabilityWithoutH2H,
    h2hProbWithH2H: refPred?.h2hAdjustedProbability,
  };
}

export class DixonColesV25Evaluator {
  public static evaluateFixture(
    context: FixtureContext,
    options?: { isShadow?: boolean; isBaselineRef?: boolean }
  ): V25EvaluatedFixtureResult {
    const activeH2HMode: 'baseline' | 'h2h' =
      context.h2hModeOverride ?? getLeagueH2HModeSync(context.competitionCode);

    // 0. HARD RULE: If a fixture has no real team-strength input or data is stale (> 21 days), abstains.
    if (context.insufficientData || context.hasRealTeamStrength === false || context.noRecommendationReason?.startsWith('Data out of date')) {
      const features = FeatureLayerEngine.computeFixtureFeatures(context);
      const homeCnt = context.homeSampleMatches ?? context.sampleSizeMatches ?? 0;
      const awayCnt = context.awaySampleMatches ?? context.sampleSizeMatches ?? 0;
      const failedHistory = context.hasRealTeamStrength === false || homeCnt < 10 || awayCnt < 10;
      const fallbackReason = failedHistory
        ? cleanDisplayText(
            `Not enough history: ${displayName(context.homeTeamName)} has ${homeCnt} stored ${homeCnt === 1 ? 'match' : 'matches'} and ${displayName(context.awayTeamName)} has ${awayCnt} stored ${awayCnt === 1 ? 'match' : 'matches'} (minimum 10 required).`
          )
        : cleanDisplayText('Pre match data recency or completeness check withheld evaluation.');
      return {
        engineVersion: 'v25.0',
        fixtureId: context.fixtureId,
        features,
        scorelineMatrix: DixonColesV25Engine.generateScorelineMatrix(1.0, 1.0, features),
        predictions: [],
        topPick: null,
        alternativePicks: [],
        noRecommendationReason: context.noRecommendationReason ? cleanDisplayText(context.noRecommendationReason) : fallbackReason,
        dataCompletenessScore: 0,
        h2hPanel: buildH2HPanelData(features, activeH2HMode, null, context),
        activeH2HMode,
        shadowH2HTopPick: null,
      };
    }

    // 1. Pre-kickoff features (Zero temporal leakage)
    const features = FeatureLayerEngine.computeFixtureFeatures(context);
    const h2hCfg = getH2HCalibratedConfig();
    const minH2HMeetings = h2hCfg.minMeetings ?? DEFAULT_H2H_MIN_MEETINGS;
    const h2hBundle = features.h2hContext?.bundle;
    const hasSufficientH2H = Boolean(h2hBundle && h2hBundle.meetingsCount >= minH2HMeetings);

    // 2. Covariate-adjusted lambda and mu (skip legacy fixed 0.08 H2H only when H2H result model is promoted with weight > 0)
    const skipLegacyH2H =
      activeH2HMode === 'h2h' &&
      hasSufficientH2H &&
      isH2HPromotedForLeagueMarket(context.competitionCode, '1X2_HOME', 'result') &&
      getH2HFamilyParams(context.competitionCode, 'result').weight > 0;
    const { lambda, mu } = DixonColesV25Engine.computeCovariateRates(
      context.homeXg,
      context.awayXg,
      features,
      skipLegacyH2H
    );

    // 2b. League parameters and separate 1H/2H team goal rates
    const calParams = getCalibratedParams();
    const leagueCfg = getLeagueCalibratedConfig(context.competitionCode);
    const cap = context.leagueCapabilities || getLeagueCapabilities(context.competitionCode);
    const rho = leagueCfg?.goals.dixonColesRho ?? -0.05;

    let explicitHalfXg: { h1HomeXg: number; h1AwayXg: number; h2HomeXg: number; h2AwayXg: number } | undefined = undefined;
    if (cap.hasHalfTimeGoals && leagueCfg?.halves) {
      const hv = leagueCfg.halves;
      const homeScale = lambda / Math.max(0.2, context.homeXg || lambda);
      const awayScale = mu / Math.max(0.2, context.awayXg || mu);
      const h1Att = context.home1HAttackRating ?? 1.0;
      const a1Def = context.away1HDefenseRating ?? 1.0;
      const a1Att = context.away1HAttackRating ?? 1.0;
      const h1Def = context.home1HDefenseRating ?? 1.0;
      const h2Att = context.home2HAttackRating ?? 1.0;
      const a2Def = context.away2HDefenseRating ?? 1.0;
      const a2Att = context.away2HAttackRating ?? 1.0;
      const h2Def = context.home2HDefenseRating ?? 1.0;

      explicitHalfXg = {
        h1HomeXg: Math.max(0.08, hv.avgHome1HGoals * h1Att * a1Def * homeScale),
        h1AwayXg: Math.max(0.08, hv.avgAway1HGoals * a1Att * h1Def * awayScale),
        h2HomeXg: Math.max(0.08, hv.avgHome2HGoals * h2Att * a2Def * homeScale),
        h2AwayXg: Math.max(0.08, hv.avgAway2HGoals * a2Att * h2Def * awayScale),
      };
    }

    // 3. Scoreline joint distribution matrix
    const matrixResult = DixonColesV25Engine.generateScorelineMatrix(
      lambda,
      mu,
      features,
      rho,
      8,
      explicitHalfXg
    );

    // 4. Generate candidate markets across EVERY enabled market & line
    const candidates = this.buildCandidateList(context, matrixResult, features, lambda, mu);

    // Pre-compute common sample sizes & feature context for PickEvidence
    const homeSamples = context.homeSampleMatches ?? context.sampleSizeMatches ?? 0;
    const awaySamples = context.awaySampleMatches ?? context.sampleSizeMatches ?? 0;
    const leagueSamples = leagueCfg?.goals.sampleSize ?? cap.sampleSizeMatches ?? 0;
    const h2hMeetingsCount = features.h2h.meetingsCount;
    const h2hSummaryText = h2hMeetingsCount >= 3
      ? cleanDisplayText(`${h2hMeetingsCount} prior meetings (${features.h2h.homeWins}W ${features.h2h.draws}D ${features.h2h.awayWins}L), shrunk goal diff ${features.h2h.shrunkGoalDiff >= 0 ? '+' : ''}${features.h2h.shrunkGoalDiff.toFixed(2)}`)
      : 'No qualifying head to head sample of 3 or more meetings in stored window';

    const leagueHomeMeanGoals = context.leagueAvgHomeGoals ?? leagueCfg?.goals?.avgHomeGoals ?? 1.45;
    const leagueAwayMeanGoals = context.leagueAvgAwayGoals ?? leagueCfg?.goals?.avgAwayGoals ?? 1.20;
    const neutralGoalMean = (leagueHomeMeanGoals + leagueAwayMeanGoals) / 2;
    const baseNeutralHomeXg =
      leagueHomeMeanGoals > 0 ? Math.max(0.2, context.homeXg) * (neutralGoalMean / leagueHomeMeanGoals) : lambda;
    const haGoalsDelta =
      typeof context.homeAdvantageGoalsDelta === 'number' && Number.isFinite(context.homeAdvantageGoalsDelta)
        ? Number(context.homeAdvantageGoalsDelta.toFixed(2))
        : Number((lambda - baseNeutralHomeXg).toFixed(2));
    const haCornersDelta =
      typeof context.homeAdvantageCornersDelta === 'number' && Number.isFinite(context.homeAdvantageCornersDelta)
        ? Number(context.homeAdvantageCornersDelta.toFixed(2))
        : (() => {
            const lh = context.leagueAvgHomeCorners ?? leagueCfg?.corners?.avgHomeCorners ?? 5.4;
            const la = context.leagueAvgAwayCorners ?? leagueCfg?.corners?.avgAwayCorners ?? 4.6;
            const neutralCornerMean = (lh + la) / 2;
            const baseCornerHome = lh > 0 ? context.expectedCornersHome * (neutralCornerMean / lh) : context.expectedCornersHome;
            return Number((context.expectedCornersHome - baseCornerHome).toFixed(2));
          })();

    // 5. Calibrate, gate by walk-forward BSS, compute EV only on real odds
    const processed: MarketPrediction[] = [];
    const verifiedOdds = context.verifiedOdds || {};

    for (const cand of candidates) {
      const riskEval = ConfidenceEngine.evaluateRiskFlags(
        cand.optionType,
        cand.selection,
        features
      );

      // Per-prediction data completeness
      const baseCoverage = context.dataCoverageScore ?? 0.88;
      let predCompleteness = baseCoverage * 0.94;
      if (context.lineupConfirmed) predCompleteness += 0.035;
      if (context.sampleSizeMatches >= 20) predCompleteness += 0.035;
      else if (homeSamples < 10 || awaySamples < 10) predCompleteness -= 0.05;
      if (cand.marketOdds !== undefined) predCompleteness += 0.035;
      if (cand.marketCategory === 'total_corners' || cand.marketCategory === 'team_corners') predCompleteness -= 0.045;
      else if (
        cand.marketCategory === 'total_shots' ||
        cand.marketCategory === 'team_shots' ||
        cand.marketCategory === 'total_sot' ||
        cand.marketCategory === 'team_sot'
      ) predCompleteness -= 0.045;
      else if (cand.marketCategory === 'bookings') predCompleteness -= 0.055;
      else if (cand.marketCategory === 'handicap') predCompleteness -= 0.025;
      else if (cand.marketCategory === 'match_result') predCompleteness += 0.02;
      predCompleteness = Math.max(0.60, Math.min(0.98, Number(predCompleteness.toFixed(3))));

      // Per-prediction uncertainty spread
      const baseUncertainty = context.uncertaintyScore ?? 0.08;
      let categoryMultiplier = 1.0;
      switch (cand.marketCategory) {
        case 'double_chance': categoryMultiplier = 0.75; break;
        case 'match_result': categoryMultiplier = 0.90; break;
        case 'total_goals': categoryMultiplier = 0.95; break;
        case 'btts': categoryMultiplier = 1.00; break;
        case 'half_time': categoryMultiplier = 1.15; break;
        case 'handicap': categoryMultiplier = 1.20; break;
        case 'combos': categoryMultiplier = 1.25; break;
        case 'total_corners':
        case 'team_corners': categoryMultiplier = 1.40; break;
        case 'total_shots':
        case 'team_shots': categoryMultiplier = 1.35; break;
        case 'total_sot':
        case 'team_sot': categoryMultiplier = 1.40; break;
        case 'bookings': categoryMultiplier = 1.55; break;
        case 'goal_runs': categoryMultiplier = 1.15; break;
        default: categoryMultiplier = 1.05; break;
      }
      const baseMarketSpread = (baseUncertainty * 0.32 * categoryMultiplier) + 0.012;
      const samplePenalty = Math.max(0, 16 - context.sampleSizeMatches) * 0.003;
      const weatherPenalty = features.weather.isMissing ? 0.004 : 0;
      const riskPenalty = riskEval.downgradesCount * 0.008;
      const completenessPenalty = (1.0 - predCompleteness) * 0.055;
      const uncertaintySpread = Number(Math.min(0.12, Math.max(0.024,
        baseMarketSpread + completenessPenalty + samplePenalty + weatherPenalty + riskPenalty
      )).toFixed(4));

      // Market de-vigging and Platt calibration
      let deviggedMarketProb: number | undefined = cand.deviggedProb;
      let skillVsDeviggedMarket: number | null | undefined = undefined;
      let calProb = cand.rawProb;

      if (typeof cand.calibratedProbOverride === 'number') {
        calProb = cand.calibratedProbOverride;
        deviggedMarketProb = undefined;
        skillVsDeviggedMarket = null;
      } else if (cand.marketCategory === 'multi_goals' && cand.multiGoalsMeta) {
        const calibration = DixonColesV25Engine.calibrateMultiGoalsPrediction(
          cand.rawProb,
          cand.multiGoalsMeta.scope,
          features,
          riskEval.downgradesCount
        );
        calProb = calibration.calibratedProb;
        deviggedMarketProb = undefined;
        skillVsDeviggedMarket = null;
      } else if (cand.marketOdds && cand.marketOdds > 1.0) {
        if (deviggedMarketProb === undefined) {
          deviggedMarketProb = resolveExactDeviggedProb(cand.marketCode, cand.marketOdds, verifiedOdds, cand.handicapLine);
        }
        const calibration = DixonColesV25Engine.calibratePrediction(
          cand.rawProb,
          cand.marketCategory,
          cand.marketOdds,
          features,
          riskEval.downgradesCount,
          deviggedMarketProb
        );
        calProb = calibration.calibratedProb;
        deviggedMarketProb = calibration.deviggedMarketProb;
        if (deviggedMarketProb !== undefined) {
          skillVsDeviggedMarket = Number((calProb - deviggedMarketProb).toFixed(4));
        }
      } else {
        const calibration = DixonColesV25Engine.calibratePrediction(
          cand.rawProb,
          cand.marketCategory,
          undefined,
          features,
          riskEval.downgradesCount
        );
        calProb = calibration.calibratedProb;
        deviggedMarketProb = undefined;
        skillVsDeviggedMarket = null;
      }

      // Audit-based correction for over-confident side-versus-side markets (see sideMarketShrink.ts)
      calProb = applySideMarketShrink(cand.marketCode, calProb);

      // Per-market H2H residual adjustment & Conflict Rule evaluation
      const baselineProbWithoutH2H = Number(calProb.toFixed(4));
      const h2hFamily = mapMarketCodeToH2HFamily(cand.marketCode);
      const h2hPromoted = Boolean(
        h2hFamily && isH2HPromotedForLeagueMarket(context.competitionCode, cand.marketCode, h2hFamily)
      );
      let h2hAdj: H2HMarketAdjustmentResult | null = null;
      if (h2hBundle && h2hFamily) {
        const familyParams = getH2HFamilyParams(context.competitionCode, h2hFamily);
        h2hAdj = computeH2HMarketAdjustment({
          marketCode: cand.marketCode,
          baselineProb: baselineProbWithoutH2H,
          bundle: h2hBundle,
          homeTeam: context.homeTeamName,
          awayTeam: context.awayTeamName,
          familyParams,
          promotedForLeagueMarket: h2hPromoted,
        });
      }

      if (activeH2HMode === 'h2h' && hasSufficientH2H && h2hPromoted && h2hAdj) {
        calProb = h2hAdj.adjustedProb;
        if (cand.marketOdds && cand.marketOdds > 1.0 && deviggedMarketProb !== undefined) {
          skillVsDeviggedMarket = Number((calProb - deviggedMarketProb).toFixed(4));
        }
        if (h2hAdj.conflictDetected) {
          if (!riskEval.hasVenueH2HContradiction) {
            riskEval.downgradesCount += 1;
            riskEval.hasVenueH2HContradiction = true;
          }
          if (h2hAdj.conflictRiskLine && !riskEval.flags.includes(h2hAdj.conflictRiskLine)) {
            riskEval.flags.unshift(h2hAdj.conflictRiskLine);
          }
        }
      }

      // Walk-Forward Brier Skill Gate per (leagueGroup, marketFamily) and Multi Goals scope
      const fam = getMarketFamily(cand.optionType, cand.marketCode, cand.marketCategory);
      const gate = checkMarketGating(fam, context.competitionCode, 30, cand.multiGoalsMeta?.scope);

      // Promoted Run 1 H2H for EURO_NO_REF Total Goals O2.5/U2.5 (K=20, min 3 meetings)
      const o25H2hCount =
        typeof context.h2hMeetingsCount === 'number'
          ? context.h2hMeetingsCount
          : h2hBundle?.meetingsCount ?? 0;
      const o25H2hRate =
        typeof context.h2hOver25Rate === 'number'
          ? context.h2hOver25Rate
          : h2hBundle && h2hBundle.meetingsCount >= 3 && typeof h2hBundle.over25Rate === 'number'
          ? h2hBundle.over25Rate
          : null;
      if (
        context.h2hModeOverride !== 'baseline' &&
        gate.leagueGroup === 'EURO_NO_REF' &&
        (cand.marketCode === 'TOTAL_GOALS_O25' || cand.marketCode === 'TOTAL_GOALS_U25') &&
        o25H2hCount >= 3 &&
        o25H2hRate !== null &&
        Number.isFinite(o25H2hRate)
      ) {
        const nMeetings = o25H2hCount;
        const empiricalTarget = cand.marketCode === 'TOTAL_GOALS_O25'
          ? o25H2hRate
          : 1 - o25H2hRate;
        const K_H2H_O25 = 20;
        calProb = Number(
          Math.max(
            0.03,
            Math.min(0.97, ((nMeetings * empiricalTarget) + (K_H2H_O25 * calProb)) / (nMeetings + K_H2H_O25))
          ).toFixed(4)
        );
        if (cand.marketOdds && cand.marketOdds > 1.0 && deviggedMarketProb !== undefined) {
          skillVsDeviggedMarket = Number((calProb - deviggedMarketProb).toFixed(4));
        }
      }

      // Expected Value (p * odds - 1, or exact AH settlement when quarter/push applies) — strictly null without real odds
      let ev: number | null = null;
      let edge: number | undefined = undefined;
      let implied: number | undefined = undefined;
      let sanityTripwire = false;
      let tripwireReason: string | undefined = undefined;

      if (cand.marketOdds && cand.marketOdds > 1.0) {
        implied = Number((1 / cand.marketOdds).toFixed(4));
        if (cand.handicapType === 'asian' && cand.winProb !== undefined) {
          const o = cand.marketOdds;
          const exactEv =
            (cand.winProb * (o - 1)) +
            ((cand.halfWinProb ?? 0) * (o - 1) * 0.5) -
            ((cand.halfLossProb ?? 0) * 0.5) -
            (cand.lossProb ?? 0);
          ev = Number(exactEv.toFixed(4));
        } else {
          ev = Number(((calProb * cand.marketOdds) - 1.0).toFixed(4));
        }
        edge = deviggedMarketProb !== undefined
          ? Number((calProb - deviggedMarketProb).toFixed(4))
          : Number((calProb - implied).toFixed(4));

        if (ev > 0.15 || (deviggedMarketProb !== undefined && Math.abs(calProb - deviggedMarketProb) > 0.15)) {
          sanityTripwire = true;
          tripwireReason = ev > 0.15
            ? `EV (+${(ev * 100).toFixed(1)}%) exceeds 15% credibility limit. Check data.`
            : `Model probability (${(calProb * 100).toFixed(1)}%) differs from devigged market (${((deviggedMarketProb ?? 0) * 100).toFixed(1)}%) by >15 points. Check data.`;
        }
      } else {
        ev = null;
        edge = undefined;
        implied = undefined;
      }

      // Baseline comparison (include rolling contemporary card baseline when available)
      const baselineTeamStats = {
        ...((context as any).teamStats || {}),
        ...(context.rollingCardsBaseline ? { rollingCardsBaseline: context.rollingCardsBaseline } : {}),
      };
      const baselineResult = getMarketBaseline(cand.marketCode, context.competitionCode, cand.line, baselineTeamStats);
      const baseRate = baselineResult.baseRate;
      const edgeOverBaseline = Number((calProb - baseRate).toFixed(4));
      const isGenericPick = Math.abs(calProb - baseRate) <= 0.020;

      // Confidence assessment
      const confAssessment = ConfidenceEngine.evaluateConfidence(
        calProb,
        uncertaintySpread,
        predCompleteness,
        edge ?? (edgeOverBaseline > 0 ? edgeOverBaseline : 0.0),
        riskEval,
        cand.optionType
      );
      if (activeH2HMode === 'h2h' && hasSufficientH2H && h2hPromoted && h2hAdj?.conflictDetected) {
        if (confAssessment.confidenceTier === 'HIGH') {
          confAssessment.confidenceTier = 'MEDIUM';
        } else if (confAssessment.confidenceTier === 'MEDIUM') {
          confAssessment.confidenceTier = 'LOW';
        }
        if (h2hAdj.conflictRiskLine) {
          confAssessment.confidenceReasons.unshift(h2hAdj.conflictRiskLine);
        }
      }

      // Multi goals, Goal runs & Shots staged shadow overrides
      const candThreshold = getConfidenceThresholdForOption(cand.optionType);
      const isMultiGoalsCand = cand.marketCategory === 'multi_goals' && Boolean(cand.multiGoalsMeta);
      const isGoalRunsCand = cand.marketCategory === 'goal_runs' && Boolean(cand.goalRunsMeta);
      const isShotsFamilyCand =
        cand.marketCategory === 'total_shots' ||
        cand.marketCategory === 'team_shots' ||
        cand.marketCategory === 'total_sot' ||
        cand.marketCategory === 'team_sot';
      const isShadowShotsCand = isShotsFamilyCand && !shadowLearningLoop.isFamilyLive(cand.marketCode);
      const mgSpan = cand.multiGoalsMeta?.span ?? 0;
      const passesMultiGoalsTightness = !isMultiGoalsCand || (mgSpan <= 3 || (mgSpan === 4 && calProb > 0.80));
      const isSpeculativeOnlyLeague = isMultiGoalsCand && gate.tierMode === 'SPECULATIVE_ONLY';
      const isSpeculativeOnlyGoalRuns = isGoalRunsCand && gate.tierMode === 'SPECULATIVE_ONLY';
      const isExperimentalHsh = cand.optionType === 'highest_scoring_half';

      if (isSpeculativeOnlyLeague) {
        confAssessment.confidenceTier = 'LOW';
        confAssessment.confidenceReasons.unshift(`speculative only league gate in ${gate.leagueGroup}`);
      } else if (isShadowShotsCand) {
        if (confAssessment.confidenceTier === 'HIGH') {
          confAssessment.confidenceTier = 'MEDIUM';
        }
        confAssessment.confidenceReasons.unshift('shadow mode until 40 settled picks with positive 95% interval');
      } else if (isExperimentalHsh) {
        confAssessment.confidenceTier = 'LOW';
        confAssessment.confidenceReasons.unshift('experimental: highest scoring half is not validated');
      } else if (isSpeculativeOnlyGoalRuns) {
        if (confAssessment.confidenceTier === 'HIGH') {
          confAssessment.confidenceTier = 'MEDIUM';
        }
        confAssessment.confidenceReasons.unshift('experimental until 100 picks settle with real goal order data');
      } else if (!gate.isAllowed) {
        confAssessment.confidenceTier = 'LOW';
        confAssessment.confidenceReasons.unshift(`unvalidated walk-forward gate in ${gate.leagueGroup}`);
      } else if (
        cand.marketCategory === 'bookings' &&
        baseRate >= 0.85 &&
        edgeOverBaseline < 0.06 &&
        (confAssessment.confidenceTier === 'HIGH' || confAssessment.confidenceTier === 'MEDIUM')
      ) {
        confAssessment.confidenceTier = 'LOW';
        confAssessment.confidenceReasons.unshift(
          `league base rate ${(baseRate * 100).toFixed(0)}% exceeds 85% threshold without +6pp lift`
        );
      }

      // Market-benchmark, borderline-CI, and league-coverage tier caps (walk-forward verified on E0/E1/SP1/D1/I1/F1)
      const BACKTESTED_NEW_MARKET_LEAGUES = new Set(['PL', 'ELC', 'PD', 'BL1', 'SA', 'FL1']);
      const compUpper = (context.competitionCode || '').toUpperCase();
      const mCode = cand.marketCode;
      const isNewDerivableMarket =
        mCode.startsWith('GIBH_') ||
        mCode.startsWith('ANY_TEAM_') ||
        mCode.startsWith('FH_GB_') ||
        mCode.startsWith('2H_DC_') ||
        mCode.startsWith('2H_RESULT_') ||
        mCode.startsWith('HSH_') ||
        mCode.startsWith('FH_GOALS_') ||
        mCode.startsWith('CORNERS_1X2_') ||
        mCode.startsWith('COMBO_BTTS_');
      const failsPreMatchMarketBenchmark =
        mCode.startsWith('1X2_') ||
        mCode === 'DC_1X' ||
        mCode === 'DC_X2' ||
        mCode === 'DC_12' ||
        mCode === 'TOTAL_GOALS_O25' ||
        mCode === 'TOTAL_GOALS_U25' ||
        mCode.startsWith('AH_');
      const failsBaseRateCI =
        mCode === 'DC_12' ||
        mCode === 'BTTS_YES' ||
        mCode === 'BTTS_NO' ||
        mCode.startsWith('FH_GB_') ||
        mCode === '2H_DC_12' ||
        mCode.startsWith('ANY_TEAM_2PLUS_') ||
        mCode === 'CORNERS_1X2_DRAW';

      if (isNewDerivableMarket && !BACKTESTED_NEW_MARKET_LEAGUES.has(compUpper)) {
        confAssessment.confidenceTier = 'LOW';
        confAssessment.confidenceReasons.unshift(
          `speculative until ${compUpper || 'this league'} has at least 300 backtested matches`
        );
      } else if (failsBaseRateCI) {
        confAssessment.confidenceTier = 'LOW';
        confAssessment.confidenceReasons.unshift(
          'walk forward confidence interval does not beat base rate'
        );
      } else if ((mCode === 'GIBH_YES' || mCode === 'GIBH_NO') && confAssessment.confidenceTier === 'HIGH') {
        confAssessment.confidenceTier = 'MEDIUM';
        confAssessment.confidenceReasons.unshift(
          'capped at medium until forward shadow results confirm borderline interval'
        );
      } else if (failsPreMatchMarketBenchmark && confAssessment.confidenceTier === 'HIGH') {
        confAssessment.confidenceTier = 'MEDIUM';
        confAssessment.confidenceReasons.unshift(
          'beats league base rate only, not pre match bookmaker odds'
        );
      }

      const homeCleanName = displayName(context.homeTeamName);
      const awayCleanName = displayName(context.awayTeamName);
      let confidenceReasonText: string | undefined = undefined;
      if (confAssessment.confidenceTier === 'LOW') {
        if (homeSamples < 10) {
          confidenceReasonText = cleanDisplayText(`only ${homeSamples} recent matches for ${homeCleanName}`);
        } else if (awaySamples < 10) {
          confidenceReasonText = cleanDisplayText(`only ${awaySamples} recent matches for ${awayCleanName}`);
        } else if (confAssessment.confidenceReasons.length > 0) {
          confidenceReasonText = cleanDisplayText(confAssessment.confidenceReasons[0]);
        } else if (uncertaintySpread > 0.075) {
          confidenceReasonText = cleanDisplayText(`uncertainty cap exceeded (±${(uncertaintySpread * 100).toFixed(1)}% spread)`);
        } else if (riskEval.flags.length > 0) {
          confidenceReasonText = cleanDisplayText(riskEval.flags[0]);
        } else {
          confidenceReasonText = cleanDisplayText(`elevated projection variance (±${(uncertaintySpread * 100).toFixed(1)}% spread)`);
        }
      } else if (confAssessment.confidenceReasons.length > 0) {
        confidenceReasonText = cleanDisplayText(confAssessment.confidenceReasons[0]);
      }

      // Qualification Status
      let qualStatus: QualificationStatus = 'UNQUALIFIED_MARGINAL';
      const hasNonPositiveSkillVsMarket = Boolean(
        cand.marketOdds && cand.marketOdds > 1.0 && deviggedMarketProb !== undefined && (skillVsDeviggedMarket ?? 0) <= 0
      );

      if (!gate.isAllowed) {
        qualStatus = 'NO_RECOMMENDATION';
      } else if (sanityTripwire || !passesMultiGoalsTightness) {
        qualStatus = 'UNQUALIFIED_MARGINAL';
      } else if (isExperimentalHsh || isSpeculativeOnlyLeague || isSpeculativeOnlyGoalRuns || isShadowShotsCand) {
        qualStatus = 'PROBABILITY_ANALYSIS_ONLY';
      } else if (hasNonPositiveSkillVsMarket || (cand.marketOdds && (ev ?? 0) <= 0)) {
        qualStatus = 'PROBABILITY_ANALYSIS_ONLY';
      } else if (!confAssessment.isHandicapQualified) {
        qualStatus = 'NO_RECOMMENDATION';
      } else if (calProb < candThreshold) {
        qualStatus = 'UNQUALIFIED_MARGINAL';
      } else if (cand.marketOdds && (ev ?? 0) > 0) {
        qualStatus = 'QUALIFIED_VALUE';
      } else if (edgeOverBaseline > 0.010 && !isGenericPick) {
        qualStatus = 'QUALIFIED_PROBABILITY';
      }

      const isCandCards =
        cand.optionType === 'bookings' || cand.optionType === 'team_bookings' || cand.optionType === 'booking_points';
      const isCandCorners = cand.optionType === 'corners' || cand.optionType === 'corner_handicap';
      const candHaDelta = isCandCards ? 0 : isCandCorners ? haCornersDelta : haGoalsDelta;
      const candHaUnit: 'goals' | 'corners' | 'cards' = isCandCards ? 'cards' : isCandCorners ? 'corners' : 'goals';

      // Ranking score powered by lift over league base rate * calibrated confidence (+ real-odds EV edge)
      let rankingScore = 0;
      if (
        !gate.isAllowed ||
        sanityTripwire ||
        hasNonPositiveSkillVsMarket ||
        calProb < candThreshold ||
        !passesMultiGoalsTightness ||
        isExperimentalHsh ||
        isSpeculativeOnlyLeague ||
        isSpeculativeOnlyGoalRuns ||
        isShadowShotsCand
      ) {
        rankingScore = 0;
      } else if ((cand.marketOdds && (ev ?? 0) > 0) || (!cand.marketOdds && edgeOverBaseline > 0.010 && !isGenericPick)) {
        rankingScore = Number(
          computeFootballPickRankScore({
            optionType: cand.optionType,
            marketCode: cand.marketCode,
            marketCategory: cand.marketCategory,
            modelProbability: calProb,
            calibratedProbability: calProb,
            baselineProbability: baseRate,
            competitionBaseRate: baselineResult.competitionBaseRate,
            edgeOverBaseline,
            marketOdds: cand.marketOdds,
            expectedValue: ev,
            skillVsDeviggedMarket,
            confidenceScore: confAssessment.confidenceScore,
            uncertaintySpread,
          }).toFixed(3)
        );
      }

      const whyData = WhyPanelGenerator.generateWhyPanel(
        cand.optionType,
        cand.selection,
        calProb,
        uncertaintySpread,
        features,
        riskEval,
        { goalsDelta: haGoalsDelta, cornersDelta: haCornersDelta }
      );

      const fragility = calculateFragilityScore({
        prediction: {
          id: `pred_v25_${context.fixtureId}_${cand.marketCode}`,
          fixtureId: context.fixtureId,
          marketCode: cand.marketCode,
          optionType: cand.optionType,
          marketCategory: cand.marketCategory,
          marketName: cand.marketName,
          selection: formatSelectionName(cand.selection),
          period: cand.period,
          settlementRule: cand.settlementRule,
          modelProbability: calProb,
          rankingScore: 0,
          isTopPick: false,
          settlementStatus: 'PENDING',
          evidenceTier: '',
          dataQualityScore: predCompleteness,
          isProbabilityBasedAnalysis: !cand.marketOdds,
          stateTags: context.stateTags || [],
          lineupStatus: context.lineupConfirmed ? 'confirmed' : 'pre-lineup',
          modelConfidence: 'MODERATE',
          qualificationStatus: 'UNQUALIFIED_MARGINAL',
          topFactorContributions: [],
        },
        context,
        scorerDependence: features.homeAbsences.missingXgShare,
        hasKeyAttackerAbsent: features.homeAbsences.missingXgShare > 0.15,
      });

      const scopedCand = resolveFootballMarketLabelAndScope({
        marketCode: cand.marketCode,
        optionType: cand.optionType,
        marketCategory: cand.marketCategory,
        rawMarketName: cand.marketName,
        rawSelection: cand.selection,
        homeTeam: getTeamName(context.homeTeamName, 'Home'),
        awayTeam: getTeamName(context.awayTeamName, 'Away'),
        line: cand.line,
        period: cand.period,
        multiGoalsMeta: cand.multiGoalsMeta,
      });

      const candThresholdPct = (candThreshold * 100).toFixed(1);
      let multiGoalsEvidenceStr: string | undefined;
      let multiGoalsMetaWithHits = cand.multiGoalsMeta ? { ...cand.multiGoalsMeta } : undefined;
      if (isMultiGoalsCand && multiGoalsMetaWithHits) {
        const meta = multiGoalsMetaWithHits;
        const expGoals = meta.expectedTotalGoals.toFixed(1);
        const bandText = `${meta.minGoals} to ${meta.maxGoals} goals`;
        const pPct = (calProb * 100).toFixed(1);
        const homeNameStr = displayName(context.homeTeamName);
        const awayNameStr = displayName(context.awayTeamName);
        const hAvg = typeof context.homeAvgScored === 'number' && context.homeAvgScored > 0
          ? context.homeAvgScored.toFixed(1)
          : lambda.toFixed(1);
        const hCon = typeof context.homeAvgConceded === 'number' && context.homeAvgConceded > 0
          ? context.homeAvgConceded.toFixed(1)
          : mu.toFixed(1);
        const aAvg = typeof context.awayAvgScored === 'number' && context.awayAvgScored > 0
          ? context.awayAvgScored.toFixed(1)
          : mu.toFixed(1);
        const aCon = typeof context.awayAvgConceded === 'number' && context.awayAvgConceded > 0
          ? context.awayAvgConceded.toFixed(1)
          : lambda.toFixed(1);
        const hTotals = meta.scope === 'home'
          ? (context.homeRecentGoals || [])
          : meta.scope === 'away'
          ? (context.awayRecentGoals || [])
          : (context.homeRecentTotals || []);
        const aTotals = meta.scope === 'home' || meta.scope === 'away'
          ? []
          : (context.awayRecentTotals || []);
        let recentClause = '';
        if (meta.scope === 'full_match' && hTotals.length > 0 && aTotals.length > 0) {
          const hHits = hTotals.filter(g => g >= meta.minGoals && g <= meta.maxGoals).length;
          const aHits = aTotals.filter(g => g >= meta.minGoals && g <= meta.maxGoals).length;
          meta.last10Hits = hHits + aHits;
          meta.last10Total = hTotals.length + aTotals.length;
          recentClause = ` Home last ${hTotals.length} landed in ${bandText} in ${hHits} of ${hTotals.length}, away in ${aHits} of ${aTotals.length}.`;
        } else if (meta.scope === 'home' && hTotals.length > 0) {
          const hits = hTotals.filter(g => g >= meta.minGoals && g <= meta.maxGoals).length;
          meta.last10Hits = hits;
          meta.last10Total = hTotals.length;
          recentClause = ` ${homeNameStr} scored ${bandText} in ${hits} of last ${hTotals.length} matches.`;
        } else if (meta.scope === 'away' && hTotals.length > 0) {
          const hits = hTotals.filter(g => g >= meta.minGoals && g <= meta.maxGoals).length;
          meta.last10Hits = hits;
          meta.last10Total = hTotals.length;
          recentClause = ` ${awayNameStr} scored ${bandText} in ${hits} of last ${hTotals.length} matches.`;
        }
        const spanLabel = `range width ${meta.span}`;
        if (meta.scope === 'home') {
          multiGoalsEvidenceStr = `${homeNameStr} expects ${expGoals} goals. P(${bandText}) = ${pPct}% (${spanLabel}). ${homeNameStr} averages ${hAvg} scored and ${hCon} conceded, facing ${awayNameStr} defence conceding ${aCon}.${recentClause} Model line, no market price.`;
        } else if (meta.scope === 'away') {
          multiGoalsEvidenceStr = `${awayNameStr} expects ${expGoals} goals. P(${bandText}) = ${pPct}% (${spanLabel}). ${awayNameStr} averages ${aAvg} scored and ${aCon} conceded, facing ${homeNameStr} defence conceding ${hCon}.${recentClause} Model line, no market price.`;
        } else if (meta.scope === 'first_half') {
          multiGoalsEvidenceStr = `Model expects ${expGoals} 1st half goals. P(${bandText}) = ${pPct}% (${spanLabel}). 1st half goal expectation reflects half share of opening 45 minute play. Model line, no market price.`;
        } else {
          multiGoalsEvidenceStr = `Model expects ${expGoals} total goals. P(${bandText}) = ${pPct}% (${spanLabel}). Home averages ${hAvg} scored, away concedes ${aCon}.${recentClause} Model line, no market price.`;
        }
      }

      let goalRunsMetaUpdated = cand.goalRunsMeta ? { ...cand.goalRunsMeta, calibratedProb: Number(calProb.toFixed(4)) } : undefined;
      let goalRunsEvidenceStr: string | undefined;
      if (isGoalRunsCand && goalRunsMetaUpdated) {
        goalRunsEvidenceStr = cleanDisplayText(
          `Expected goals: ${goalRunsMetaUpdated.homeXg.toFixed(2)} home and ${goalRunsMetaUpdated.awayXg.toFixed(2)} away (${goalRunsMetaUpdated.totalXg.toFixed(2)} total). ` +
          `Streak probability for ${goalRunsMetaUpdated.streakLength} in a row is ${(goalRunsMetaUpdated.streakProb * 100).toFixed(1)}% (${(calProb * 100).toFixed(1)}% for ${goalRunsMetaUpdated.outcome}). ` +
          `Assumes Poisson totals with constant team share and no in game score effects. Probability only, no market price.`
        );
      }

      const whyLineDefault = cleanDisplayText(
        !gate.isAllowed
          ? `Rejected: ${fam} failed walk forward Brier skill gate in ${gate.leagueGroup} (BSS ${gate.bss >= 0 ? '+' : ''}${gate.bss.toFixed(4)}, 95% CI [${gate.ciLower.toFixed(4)}, ${gate.ciUpper.toFixed(4)}]).`
          : !passesMultiGoalsTightness
          ? `Rejected: range width ${mgSpan} fails tightness rule (max width 3, or width 4 above 80.0% calibrated).`
          : goalRunsEvidenceStr
          ? goalRunsEvidenceStr
          : multiGoalsEvidenceStr
          ? multiGoalsEvidenceStr
          : calProb < candThreshold
          ? `Below ${candThresholdPct}% confidence threshold (${(calProb * 100).toFixed(1)}% calibrated).`
          : cand.marketOdds
          ? `Cleared ${candThresholdPct}% threshold (${(calProb * 100).toFixed(1)}%) with real price @${cand.marketOdds.toFixed(2)} (devigged ${((deviggedMarketProb ?? 0) * 100).toFixed(1)}%, EV ${(ev ?? 0) >= 0 ? '+' : ''}${((ev ?? 0) * 100).toFixed(1)}%).`
          : `Cleared ${candThresholdPct}% threshold (${(calProb * 100).toFixed(1)}% vs ${(baseRate * 100).toFixed(1)}% baseline, +${(edgeOverBaseline * 100).toFixed(1)}% edge); no bookmaker odds stored so no EV claimed.`
      );

      const evidence: PickEvidence = {
        fittedStrengths: {
          homeAttack: Number((context.homeAttackRating ?? 1.0).toFixed(2)),
          homeDefense: Number((context.homeDefenseRating ?? 1.0).toFixed(2)),
          awayAttack: Number((context.awayAttackRating ?? 1.0).toFixed(2)),
          awayDefense: Number((context.awayDefenseRating ?? 1.0).toFixed(2)),
          homeXg: Number(lambda.toFixed(2)),
          awayXg: Number(mu.toFixed(2)),
          ...(cap.hasCorners && context.expectedCornersHome > 0 ? {
            expectedCornersHome: Number(context.expectedCornersHome.toFixed(2)),
            expectedCornersAway: Number(context.expectedCornersAway.toFixed(2)),
          } : {}),
          ...(isLeagueShotsEnabled(context.competitionCode) && cap.hasShots && typeof context.expectedShotsHome === 'number' && context.expectedShotsHome > 0 ? {
            expectedShotsHome: Number(context.expectedShotsHome.toFixed(2)),
            expectedShotsAway: Number((context.expectedShotsAway ?? 0).toFixed(2)),
            expectedSotHome: typeof context.expectedSotHome === 'number' ? Number(context.expectedSotHome.toFixed(2)) : undefined,
            expectedSotAway: typeof context.expectedSotAway === 'number' ? Number(context.expectedSotAway.toFixed(2)) : undefined,
          } : {}),
          ...(cap.hasCards && features.discipline.expectedTotalBookings > 0 ? {
            expectedCards: Number(features.discipline.expectedTotalBookings.toFixed(2)),
            expectedCardsHome: Number(features.discipline.expectedHomeCards.toFixed(2)),
            expectedCardsAway: Number(features.discipline.expectedAwayCards.toFixed(2)),
          } : {}),
        },
        expectedValue: ev,
        deviggedMarketProb: cand.marketOdds && deviggedMarketProb !== undefined ? Number(deviggedMarketProb.toFixed(4)) : null,
        sampleSizes: {
          homeMatches: homeSamples,
          awayMatches: awaySamples,
          leagueMatches: leagueSamples,
          walkForwardMatches: gate.matches,
          h2hMeetings: h2hMeetingsCount,
          ...(cap.hasCorners ? { cornersMatches: Math.min(context.homeCornerSampleCount ?? leagueCfg?.corners?.sampleSize ?? 0, context.awayCornerSampleCount ?? leagueCfg?.corners?.sampleSize ?? 0) || leagueCfg?.corners?.sampleSize } : {}),
          ...(isLeagueShotsEnabled(context.competitionCode) && cap.hasShots ? { shotsMatches: Math.min(context.homeShotsSampleCount ?? 0, context.awayShotsSampleCount ?? 0) || (context.homeShotsSampleCount ?? context.awayShotsSampleCount) } : {}),
          ...(cap.hasCards ? { cardsMatches: leagueCfg?.cards?.sampleSize } : {}),
          ...(features.discipline.refereeAnnounced ? { refereeMatches: features.discipline.refereeSampleSize } : {}),
        },
        referee: {
          announced: features.discipline.refereeAnnounced,
          name: features.discipline.refereeAnnounced ? cleanDisplayText(features.discipline.refereeName) : undefined,
          shrunkCardsPerMatch: features.discipline.refereeAnnounced ? Number(features.discipline.refereeCardsPerMatch.toFixed(2)) : undefined,
          leagueBaseline: features.discipline.refereeLeagueBaseline > 0 ? Number(features.discipline.refereeLeagueBaseline.toFixed(2)) : undefined,
          explanation: cleanDisplayText(features.discipline.refereeExplanation),
        },
        h2h: {
          meetingsCount: h2hBundle?.meetingsCount ?? h2hMeetingsCount,
          shrunkGoalDiff: Number(features.h2h.shrunkGoalDiff.toFixed(3)),
          weightApplied: activeH2HMode === 'h2h' && hasSufficientH2H && h2hAdj
            ? h2hAdj.weightApplied
            : COVARIATE_COEFFICIENTS.h2hGoalDiff,
          summary: h2hSummaryText,
          effectLine: h2hAdj?.effectLine,
          weightStrength: h2hAdj?.weightStrength ?? 'none',
          resultsSummary: h2hBundle?.resultsSummaryText,
          sameVenueSummary: h2hBundle && h2hBundle.sameVenue.n > 0
            ? cleanDisplayText(
                `At ${displayName(context.homeTeamName)}: ${h2hBundle.sameVenue.winsHome}W ${h2hBundle.sameVenue.draws}D ${h2hBundle.sameVenue.winsAway}L in ${h2hBundle.sameVenue.n} ${h2hBundle.sameVenue.n === 1 ? 'meeting' : 'meetings'}`
              )
            : undefined,
          avgTotalGoals: h2hBundle && h2hBundle.meetingsCount > 0 ? Number(h2hBundle.avgTotalGoals.toFixed(2)) : null,
          avgTotalCorners: h2hBundle && h2hBundle.cornerMeetingsCount > 0 && h2hBundle.avgTotalCorners !== null ? Number(h2hBundle.avgTotalCorners.toFixed(2)) : null,
          avgTotalCards: h2hBundle && h2hBundle.cardMeetingsCount > 0 && h2hBundle.avgTotalCards !== null ? Number(h2hBundle.avgTotalCards.toFixed(2)) : null,
          bttsRate: h2hBundle?.bttsRate ?? null,
          over15Rate: h2hBundle?.over15Rate ?? null,
          over25Rate: h2hBundle?.over25Rate ?? null,
          over35Rate: h2hBundle?.over35Rate ?? null,
          sufficientHistory: hasSufficientH2H,
          activeMode: activeH2HMode,
        },
        derby: {
          isDerby: features.isDerby,
          name: features.derbyName ? cleanDisplayText(features.derbyName) : undefined,
          source: features.derbySource ? cleanDisplayText(features.derbySource) : undefined,
          cardsMultiplierApplied: features.isDerby && calParams.derbySignificance.applyCardsAdjustment
            ? calParams.derbySignificance.cardsMultiplier
            : 1.0,
        },
        whyLineChosen: whyLineDefault,
        walkForwardValidation: {
          leagueGroup: gate.leagueGroup,
          market: fam,
          brierSkill: gate.bss,
          ci95Lower: gate.ciLower,
          ci95Upper: gate.ciUpper,
          matches: gate.matches,
          allowed: gate.isAllowed,
        },
      };

      const homeLabel = displayName(context.homeTeamName);
      const awayLabel = displayName(context.awayTeamName);
      const hasHistoryShortfall = homeSamples < 10 || awaySamples < 10;
      const teamContextPrefix = hasHistoryShortfall
        ? `${homeLabel} (${homeSamples} ${homeSamples === 1 ? 'match' : 'matches'} stored) vs ${awayLabel} (${awaySamples} ${awaySamples === 1 ? 'match' : 'matches'} stored; min 10 required): `
        : '';
      const abstainReasonText = !gate.isAllowed
        ? `${teamContextPrefix}${gate.statusText}`
        : !passesMultiGoalsTightness
        ? `${teamContextPrefix}Multi goals band width ${mgSpan} rejected by tightness filter.`
        : confAssessment.disqualificationReason
        ? `${teamContextPrefix}${confAssessment.disqualificationReason}`
        : calProb < candThreshold
        ? `${teamContextPrefix}Calibrated probability ${(calProb * 100).toFixed(1)}% below ${candThresholdPct}% threshold.`
        : undefined;

      const prediction: MarketPrediction = {
        id: `pred_v25_${context.fixtureId}_${cand.marketCode}`,
        fixtureId: context.fixtureId,
        marketCode: cand.marketCode,
        optionType: cand.optionType,
        marketCategory: cand.marketCategory,
        marketFamily: fam,
        marketScope: scopedCand.marketScope,
        marketName: scopedCand.marketName,
        selection: scopedCand.selection,
        line: cand.line,
        period: cand.period,
        settlementRule: cleanDisplayText(cand.settlementRule),
        modelProbability: calProb,
        marketOdds: cand.marketOdds,
        impliedProbability: implied,
        expectedValue: ev,
        edge,
        confidenceTier: confAssessment.confidenceTier,
        confidenceReason: confidenceReasonText,
        riskTier: confAssessment.confidenceTier,
        confidenceScore: confAssessment.confidenceScore,
        modelConfidence: confAssessment.confidenceTier === 'HIGH' ? 'HIGH' : confAssessment.confidenceTier === 'MEDIUM' ? 'MODERATE' : 'LOW',
        qualificationStatus: qualStatus,
        rankingScore,
        isTopPick: false,
        settlementStatus: 'PENDING',
        evidenceTier: isExperimentalHsh || isSpeculativeOnlyGoalRuns
          ? 'Experimental (Speculative)'
          : isShadowShotsCand
          ? 'Shadow (Staged Promotion)'
          : isSpeculativeOnlyLeague
          ? 'Speculative (Backtest Unvalidated)'
          : confAssessment.confidenceTier === 'HIGH'
          ? 'High Confidence Projection'
          : confAssessment.confidenceTier === 'MEDIUM'
          ? 'Medium Confidence Projection'
          : 'Low Confidence Projection',
        dataQualityScore: predCompleteness,
        dataCompletenessScore: predCompleteness,
        isProbabilityBasedAnalysis: !cand.marketOdds,
        pushProbability: cand.pushProbability,
        winProb: cand.winProb,
        pushProb: cand.pushProb,
        lossProb: cand.lossProb,
        plainEnglishReason: goalRunsEvidenceStr
          ? goalRunsEvidenceStr
          : multiGoalsEvidenceStr
          ? cleanDisplayText(multiGoalsEvidenceStr)
          : (cand.plainEnglishReason ? cleanDisplayText(cand.plainEnglishReason) : undefined),
        stateTags: context.stateTags || [],
        lineupStatus: context.lineupConfirmed ? 'confirmed' : 'pre-lineup',
        topFactorContributions: [],
        handicapType: cand.handicapType,
        handicapLine: cand.handicapLine,
        calibratedProbability: calProb,
        rawModelProbability: cand.rawProb,
        uncertaintySpread,
        ci90: [Number((calProb - uncertaintySpread * 1.645).toFixed(4)), Number((calProb + uncertaintySpread * 1.645).toFixed(4))],
        riskFlags: whyData.riskFlags.map(f => cleanDisplayText(f)),
        whyPanel: {
          factorsFor: whyData.factorsFor.map(f => cleanDisplayText(f)),
          factorsAgainst: whyData.factorsAgainst.map(f => cleanDisplayText(f)),
          riskFlags: whyData.riskFlags.map(f => cleanDisplayText(f)),
        },
        engineVersion: 'v25.0',
        abstainReason: abstainReasonText ? cleanDisplayText(abstainReasonText) : undefined,
        baselineProbability: baseRate,
        competitionBaseRate: baselineResult.competitionBaseRate,
        homeAdvantageDelta: candHaDelta,
        homeAdvantageUnit: candHaUnit,
        edgeOverBaseline,
        isGenericPick,
        isValidated: gate.isAllowed && !isExperimentalHsh && !isSpeculativeOnlyLeague && !isSpeculativeOnlyGoalRuns && !isShadowShotsCand,
        isSpeculative: isExperimentalHsh || isSpeculativeOnlyLeague || isSpeculativeOnlyGoalRuns || isShadowShotsCand,
        experimentalLabel: isGoalRunsCand ? 'Experimental' : isShadowShotsCand ? 'Shadow' : undefined,
        validationStatus: gate.isAllowed && !isExperimentalHsh && !isSpeculativeOnlyLeague && !isSpeculativeOnlyGoalRuns && !isShadowShotsCand ? 'validated' : 'unvalidated',
        brierSkillScore: gate.bss,
        sanityTripwire,
        tripwireReason: tripwireReason ? cleanDisplayText(tripwireReason) : undefined,
        fragilityScore: fragility.fragilityScore,
        fragilityFlags: whyData.riskFlags.concat(fragility.fragilityFlags).map(f => cleanDisplayText(f)),
        skillVsDeviggedMarket,
        deviggedMarketProb,
        equivalentCanonicalKey: getEquivalentCanonicalKey(cand.marketCode, cand.selection),
        evidence,
        multiGoalsMeta: multiGoalsMetaWithHits,
        goalRunsMeta: goalRunsMetaUpdated,
        bookmakerName:
          cand.marketOdds && cand.marketOdds > 1.0 && verifiedOdds.bookmakerName
            ? verifiedOdds.bookmakerName
            : undefined,
        oddsTimestamp:
          cand.marketOdds && cand.marketOdds > 1.0 && verifiedOdds.observedAt
            ? verifiedOdds.observedAt
            : undefined,
        priceSource:
          cand.marketOdds && cand.marketOdds > 1.0
            ? (cand.priceSource || verifiedOdds.bookmakerName || 'Verified odds')
            : (cand.priceSource || 'Probability only, no market price'),
        baselineProbabilityWithoutH2H: baselineProbWithoutH2H,
        h2hAdjustedProbability: h2hAdj ? h2hAdj.adjustedProb : baselineProbWithoutH2H,
        h2hDelta: h2hAdj ? h2hAdj.delta : 0,
        h2hWeightApplied: h2hAdj ? h2hAdj.weightApplied : 0,
        h2hSupportScore: h2hAdj ? h2hAdj.supportScore : 0,
        h2hConflictDetected: Boolean(h2hAdj?.conflictDetected),
        h2hConflictReason: h2hAdj?.conflictRiskLine ? cleanDisplayText(h2hAdj.conflictRiskLine) : undefined,
        h2hEffectLine: h2hAdj?.effectLine ? cleanDisplayText(h2hAdj.effectLine) : undefined,
        h2hPromotedForMarket: h2hPromoted,
        marketChoiceScore: undefined,
      };

      processed.push(prediction);
    }

    // 6. Strict Selection:
    //    - Must pass Walk-Forward Brier Skill Gate (CI lower > 0) for this leagueGroup
    //    - Must clear >= 70% calibrated probability threshold
    //    - Must not trigger sanity tripwire or handicap contradictions
    //    - Real odds picks must have positive EV (> 0) and positive skill vs devigged market
    //    - No-odds picks must beat baseline (> 0.01) and not be generic
    //    - No wide +1.5 cushion handicaps when tighter lines exist (never allow handicapLine >= 1.5 as recommendation)
    const rawEligible = processed.filter(p => {
      if (isDisabledRecommendationMarket(p)) return false;
      if (!p.isValidated) return false;
      if (p.sanityTripwire) return false;
      if (p.qualificationStatus === 'NO_RECOMMENDATION' || p.qualificationStatus === 'UNQUALIFIED_HIGH_UNCERTAINTY' || p.qualificationStatus === 'PROBABILITY_ANALYSIS_ONLY') {
        return false;
      }
      if (p.optionType === 'asian_handicap' && (p.handicapLine ?? 0) >= 1.5) return false;

      const pickProb = p.calibratedProbability ?? p.modelProbability;
      const threshold = getConfidenceThresholdForOption(p.optionType);
      if (pickProb < threshold) return false;

      if (p.multiGoalsMeta) {
        const span = p.multiGoalsMeta.span;
        if (span >= 5) return false;
        if (span === 4 && pickProb <= 0.80) return false;
      }

      if (p.marketOdds && p.marketOdds > 1.0) {
        return (p.expectedValue ?? 0) > 0 && (p.skillVsDeviggedMarket ?? 0) > 0;
      }

      if (p.isGenericPick) return false;
      return (p.edgeOverBaseline ?? 0) > 0.010;
    });

    // 7. No Default Lines: Collapse each directional ladder to ONLY the highest/strictest line clearing hurdle
    const allLadderCandidates = new Map<string, MarketPrediction[]>();
    for (const p of processed) {
      const li = getLadderInfo(p);
      if (li) {
        if (!allLadderCandidates.has(li.ladderKey)) allLadderCandidates.set(li.ladderKey, []);
        allLadderCandidates.get(li.ladderKey)!.push(p);
      }
    }

    const ladderWinners = new Map<string, MarketPrediction>();
    const nonLadderEligible: MarketPrediction[] = [];

    const scoreMultiGoalsCandidate = (p: MarketPrediction): number => {
      const span = p.multiGoalsMeta?.span ?? 3;
      const prob = p.calibratedProbability ?? p.modelProbability;
      const edge = p.edgeOverBaseline ?? 0;
      // Strongly prefer span <= 3 over span === 4; reward tighter span === 2 at >= 60%
      if (span >= 5) return -10;
      if (span === 4) return prob > 0.80 ? (prob * 0.5 + edge) : -10;
      const tightnessBonus = span === 2 ? 0.06 : 0.0;
      return 10 + prob + tightnessBonus + edge * 0.5;
    };

    for (const p of rawEligible) {
      const li = getLadderInfo(p);
      if (!li) {
        nonLadderEligible.push(p);
        continue;
      }
      const existing = ladderWinners.get(li.ladderKey);
      if (!existing) {
        ladderWinners.set(li.ladderKey, p);
        continue;
      }
      if (li.ladderKey.startsWith('multi_goals_')) {
        if (scoreMultiGoalsCandidate(p) > scoreMultiGoalsCandidate(existing)) {
          ladderWinners.set(li.ladderKey, p);
        }
        continue;
      }
      const existLi = getLadderInfo(existing)!;
      if (li.kind === 'over') {
        // Highest line wins (e.g. Over 2.5 beats Over 1.5 and Over 0.5)
        if (li.numericValue > existLi.numericValue) {
          ladderWinners.set(li.ladderKey, p);
        }
      } else {
        // Strictest / lowest line wins for Under (Under 2.5 beats Under 3.5) and AH (-0.5 beats +0.5)
        if (li.numericValue < existLi.numericValue) {
          ladderWinners.set(li.ladderKey, p);
        }
      }
    }

    // Annotate exact whyLineChosen on winning ladder picks showing rejected stricter & omitted easier lines
    for (const [ladderKey, winner] of ladderWinners.entries()) {
      if (ladderKey.startsWith('multi_goals_')) {
        const meta = winner.multiGoalsMeta;
        const wProbPct = ((winner.calibratedProbability ?? winner.modelProbability) * 100).toFixed(1);
        const text = cleanDisplayText(
          `${winner.plainEnglishReason || `Best tight Multi goals band clearing 60.0% (${wProbPct}%, range width ${meta?.span ?? 3}).`}`
        );
        if (winner.evidence) {
          winner.evidence.whyLineChosen = text;
        }
        continue;
      }
      const wLi = getLadderInfo(winner)!;
      const siblings = allLadderCandidates.get(ladderKey) || [];
      let nextStricter: MarketPrediction | null = null;
      for (const s of siblings) {
        const sLi = getLadderInfo(s)!;
        const isStricter = wLi.kind === 'over'
          ? sLi.numericValue > wLi.numericValue
          : sLi.numericValue < wLi.numericValue;
        if (!isStricter) continue;
        if (!nextStricter) {
          nextStricter = s;
        } else {
          const nsLi = getLadderInfo(nextStricter)!;
          const isCloser = wLi.kind === 'over'
            ? sLi.numericValue < nsLi.numericValue
            : sLi.numericValue > nsLi.numericValue;
          if (isCloser) nextStricter = s;
        }
      }

      const wProbPct = ((winner.calibratedProbability ?? winner.modelProbability) * 100).toFixed(1);
      let stricterNote = ' (strictest line on ladder)';
      if (nextStricter) {
        const nsProb = nextStricter.calibratedProbability ?? nextStricter.modelProbability;
        const nsProbPct = (nsProb * 100).toFixed(1);
        if (nsProb < PICK_CONFIDENCE_THRESHOLD) {
          stricterNote = `; next stricter line ${nextStricter.selection} fell below 70.0% (${nsProbPct}%)`;
        } else {
          let rejectReason = 'did not clear qualification rules';
          if (!nextStricter.isValidated) {
            rejectReason = 'failed walk forward validation gate';
          } else if (nextStricter.sanityTripwire) {
            rejectReason = 'triggered sanity check';
          } else if (nextStricter.optionType === 'asian_handicap' && (nextStricter.handicapLine ?? 0) >= 1.5) {
            rejectReason = 'exceeded handicap cushion limit';
          } else if (nextStricter.qualificationStatus === 'UNQUALIFIED_HIGH_UNCERTAINTY') {
            rejectReason = 'exceeded uncertainty cap';
          } else if (nextStricter.marketOdds && nextStricter.marketOdds > 1.0 && (nextStricter.expectedValue ?? 0) <= 0) {
            rejectReason = `had non positive EV (${((nextStricter.expectedValue ?? 0) * 100).toFixed(1)}%)`;
          } else if (nextStricter.marketOdds && nextStricter.marketOdds > 1.0 && (nextStricter.skillVsDeviggedMarket ?? 0) <= 0) {
            rejectReason = 'trailed devigged market price';
          } else if ((nextStricter.edgeOverBaseline ?? 0) <= 0.010) {
            rejectReason = `lacked +1.0% edge over baseline (+${((nextStricter.edgeOverBaseline ?? 0) * 100).toFixed(1)}%)`;
          } else if (nextStricter.isGenericPick) {
            rejectReason = 'was excluded as a generic line';
          }
          stricterNote = `; next stricter line ${nextStricter.selection} (${nsProbPct}%) ${rejectReason}`;
        }
      }
      const oddsNote = winner.marketOdds && winner.expectedValue !== null && winner.expectedValue !== undefined
        ? ` Priced @${winner.marketOdds.toFixed(2)} vs ${((winner.deviggedMarketProb ?? 0) * 100).toFixed(1)}% devigged prob (EV +${(winner.expectedValue * 100).toFixed(1)}%).`
        : ' Probability analysis only (no odds stored).';
      const text = cleanDisplayText(
        `Highest line clearing 70.0% (${wProbPct}%)${stricterNote}.${oddsNote}`
      );
      if (winner.evidence) {
        winner.evidence.whyLineChosen = text;
      }
      winner.plainEnglishReason = winner.plainEnglishReason
        ? cleanDisplayText(`${winner.plainEnglishReason} Highest line clearing 70.0% (${wProbPct}%)${stricterNote}.`)
        : text;
    }

    // Also run highest-line-clearing-threshold collapse on shadow shots ladders so shadow logging
    // records the exact winning line per ladder without promoting shadow picks live.
    const shadowLadderWinners = new Map<string, MarketPrediction>();
    for (const p of processed) {
      const isShotsCat =
        p.marketCategory === 'total_shots' ||
        p.marketCategory === 'team_shots' ||
        p.marketCategory === 'total_sot' ||
        p.marketCategory === 'team_sot';
      if (!isShotsCat || !p.isSpeculative) continue;
      if (p.sanityTripwire || p.isGenericPick || (p.edgeOverBaseline ?? 0) <= 0.010) continue;
      if (!p.evidence?.walkForwardValidation?.allowed) continue;
      const pickProb = p.calibratedProbability ?? p.modelProbability;
      if (pickProb < PICK_CONFIDENCE_THRESHOLD) continue;
      const li = getLadderInfo(p);
      if (!li) continue;
      const existing = shadowLadderWinners.get(li.ladderKey);
      if (!existing) {
        shadowLadderWinners.set(li.ladderKey, p);
      } else {
        const existLi = getLadderInfo(existing)!;
        if (li.kind === 'over' ? li.numericValue > existLi.numericValue : li.numericValue < existLi.numericValue) {
          shadowLadderWinners.set(li.ladderKey, p);
        }
      }
    }
    for (const [ladderKey, winner] of shadowLadderWinners.entries()) {
      winner.isShadowRecommended = true;
      const wLi = getLadderInfo(winner)!;
      const siblings = allLadderCandidates.get(ladderKey) || [];
      let nextStricter: MarketPrediction | null = null;
      for (const s of siblings) {
        const sLi = getLadderInfo(s)!;
        const isStricter = wLi.kind === 'over' ? sLi.numericValue > wLi.numericValue : sLi.numericValue < wLi.numericValue;
        if (!isStricter) continue;
        if (!nextStricter) nextStricter = s;
        else {
          const nsLi = getLadderInfo(nextStricter)!;
          if (wLi.kind === 'over' ? sLi.numericValue < nsLi.numericValue : sLi.numericValue > nsLi.numericValue) {
            nextStricter = s;
          }
        }
      }
      const wProbPct = ((winner.calibratedProbability ?? winner.modelProbability) * 100).toFixed(1);
      let stricterNote = ' (strictest line on ladder)';
      if (nextStricter) {
        const nsProb = nextStricter.calibratedProbability ?? nextStricter.modelProbability;
        stricterNote = `; next stricter line ${nextStricter.selection} fell below 70.0% (${(nsProb * 100).toFixed(1)}%)`;
      }
      const text = cleanDisplayText(`Shadow mode: highest line clearing 70.0% (${wProbPct}%)${stricterNote}.`);
      if (winner.evidence) {
        winner.evidence.whyLineChosen = text;
      }
    }

    // Also update whyLineChosen on non-ladder eligible picks
    for (const p of nonLadderEligible) {
      const pPct = ((p.calibratedProbability ?? p.modelProbability) * 100).toFixed(1);
      const text = p.marketOdds && p.expectedValue !== null && p.expectedValue !== undefined
        ? cleanDisplayText(`Cleared 70.0% confidence threshold (${pPct}%) with real odds @${p.marketOdds.toFixed(2)} vs ${((p.deviggedMarketProb ?? 0) * 100).toFixed(1)}% devigged market prob (EV +${(p.expectedValue * 100).toFixed(1)}%).`)
        : cleanDisplayText(`Cleared 70.0% confidence threshold (${pPct}% vs ${((p.baselineProbability ?? 0) * 100).toFixed(1)}% causal baseline, +${((p.edgeOverBaseline ?? 0) * 100).toFixed(1)}% edge); no bookmaker odds stored so no EV claimed.`);
      if (p.evidence) {
        p.evidence.whyLineChosen = text;
      }
    }

    // 8. Rank surviving picks using the unified comparator shared with alternates & slate diversity:
    // qualified real-odds +EV picks rank first by EV descending; unpriced picks rank by calibratedProbability descending.
    const eligibleTopPicks = [...ladderWinners.values(), ...nonLadderEligible].sort(compareFootballPicksByRank);

    // Guarded H2H headline re-ranking:
    // A baseline headline pick may be replaced only if the new pick has a calibrated probability
    // within maxProbDrop (3pp) of the old one OR a clearly higher lift (>= minLiftGainForLowerProb),
    // and NEVER by a lower-probability pick just because H2H "supports" it.
    if (
      activeH2HMode === 'h2h' &&
      hasSufficientH2H &&
      !options?.isBaselineRef &&
      eligibleTopPicks.length > 0
    ) {
      const rerankCfg = getH2HRerankConfig();
      const baselineRef = DixonColesV25Evaluator.evaluateFixture(
        { ...context, h2hModeOverride: 'baseline' },
        { isShadow: true, isBaselineRef: true }
      );
      const oldPick = baselineRef.topPick;
      if (oldPick) {
        const oldProb = oldPick.calibratedProbability ?? oldPick.modelProbability;
        const oldLift = oldPick.edgeOverBaseline ?? 0;
        const oldSurvivorIdx = eligibleTopPicks.findIndex(p => p.marketCode === oldPick.marketCode);
        const oldSurvivor = oldSurvivorIdx >= 0 ? eligibleTopPicks[oldSurvivorIdx] : null;

        let challenger = eligibleTopPicks[0];
        if (challenger.marketCode === oldPick.marketCode) {
          const oldHasEv = Boolean(oldSurvivor?.marketOdds && (oldSurvivor.expectedValue ?? 0) > 0);
          const promotedBetterLift = eligibleTopPicks.find(p => {
            if (p.marketCode === oldPick.marketCode) return false;
            if (!p.h2hPromotedForMarket || (p.h2hDelta ?? 0) <= 0) return false;
            const pHasEv = Boolean(p.marketOdds && (p.expectedValue ?? 0) > 0);
            if (oldHasEv && !pHasEv) return false;
            if (oldHasEv && pHasEv && (p.expectedValue ?? 0) <= (oldSurvivor?.expectedValue ?? 0)) return false;
            const pProb = p.calibratedProbability ?? p.modelProbability;
            const pLift = p.edgeOverBaseline ?? 0;
            const probDrop = oldProb - pProb;
            const liftGain = pLift - oldLift;
            return (
              (probDrop <= rerankCfg.maxProbDrop + 1e-6 && liftGain >= rerankCfg.minLiftGainForLowerProb) ||
              (pProb >= oldProb - 1e-6 && pLift > oldLift)
            );
          });
          if (promotedBetterLift) {
            const idx = eligibleTopPicks.indexOf(promotedBetterLift);
            eligibleTopPicks.splice(idx, 1);
            eligibleTopPicks.unshift(promotedBetterLift);
            challenger = promotedBetterLift;
          }
        }

        if (challenger.marketCode !== oldPick.marketCode && oldSurvivor) {
          const newProb = challenger.calibratedProbability ?? challenger.modelProbability;
          const newLift = challenger.edgeOverBaseline ?? 0;
          const probDrop = oldProb - newProb;
          const liftGain = newLift - oldLift;

          const hasRealEvEdge = Boolean(
            challenger.marketOdds &&
              (challenger.expectedValue ?? 0) > (oldSurvivor.expectedValue ?? 0)
          );
          const hasPromotedHigherLift = Boolean(
            challenger.h2hPromotedForMarket &&
              (challenger.h2hDelta ?? 0) > 0 &&
              liftGain >= rerankCfg.minLiftGainForLowerProb
          );

          const passesGuard =
            newProb >= oldProb - 1e-6 ||
            ((hasRealEvEdge || hasPromotedHigherLift) &&
              (probDrop <= rerankCfg.maxProbDrop + 1e-6 ||
                liftGain >= rerankCfg.minLiftGainForLowerProb));

          if (!passesGuard) {
            eligibleTopPicks.splice(oldSurvivorIdx, 1);
            eligibleTopPicks.unshift(oldSurvivor);
          } else if (newProb < oldProb - 0.0025 && hasPromotedHigherLift && !challenger.headlineSelectionReason) {
            challenger.headlineSelectionReason = cleanDisplayText(
              `Selected ahead of higher probability alternates because H2H adjusted lift over baseline (+${(newLift * 100).toFixed(1)}% vs +${(oldLift * 100).toFixed(1)}%) clears the replacement rule.`
            );
          }
        }
      }
    }

    // Zero rankingScore on non-eligible or defeated ladder rungs, then assign strictly ordered rankingScore to eligible winners
    processed.forEach(p => { p.rankingScore = 0; });
    eligibleTopPicks.forEach((p, idx) => {
      p.rankingScore = Number((2000 - idx).toFixed(3));
    });

    let topPick: MarketPrediction | null = null;
    const alternativePicks: MarketPrediction[] = [];
    let noRecommendationReason: string | undefined = undefined;

    if (eligibleTopPicks.length > 0) {
      topPick = eligibleTopPicks[0];
      topPick.isTopPick = true;
      const topProb = topPick.calibratedProbability ?? topPick.modelProbability;
      const higherProbAlt = eligibleTopPicks.slice(1).find(
        (alt) => (alt.calibratedProbability ?? alt.modelProbability) > topProb + 0.0025
      );
      if (higherProbAlt && !topPick.headlineSelectionReason) {
        if (topPick.marketOdds && (topPick.expectedValue ?? 0) > 0) {
          topPick.headlineSelectionReason = cleanDisplayText(
            `Selected ahead of higher probability alternates because verified bookmaker odds (${topPick.marketOdds.toFixed(2)}) yield +${((topPick.expectedValue ?? 0) * 100).toFixed(1)}% expected value.`
          );
        } else {
          const baseRef = Math.max(0.05, topPick.competitionBaseRate ?? topPick.baselineProbability ?? 0.5);
          const relLiftPct = Math.max(0, ((topProb - baseRef) / baseRef) * 100).toFixed(0);
          const altPct = ((higherProbAlt.calibratedProbability ?? higherProbAlt.modelProbability) * 100).toFixed(1);
          topPick.headlineSelectionReason = cleanDisplayText(
            `Selected ahead of higher probability alternates (${altPct}%) due to +${relLiftPct}% lift over league base rate and calibrated confidence.`
          );
        }
      }

      const fam = getMarketFamily(topPick.optionType, topPick.marketCode, topPick.marketCategory);
      if (!options?.isShadow) {
        marketMonitor.recordRecommendation(
          context.fixtureId,
          fam,
          topPick.marketCode,
          topPick.selection
        );
      }

      const pickedFamilies = new Set<string>([getAlternatePickFamily(topPick)]);
      const pickedEquivKeys = new Set<string>([getEquivalentCanonicalKey(topPick.marketCode, topPick.selection)]);

      for (let i = 1; i < eligibleTopPicks.length && alternativePicks.length < 4; i++) {
        const alt = eligibleTopPicks[i];
        const altFamily = getAlternatePickFamily(alt);
        const altEquivKey = getEquivalentCanonicalKey(alt.marketCode, alt.selection);
        if (!pickedFamilies.has(altFamily) && !pickedEquivKeys.has(altEquivKey)) {
          alternativePicks.push(alt);
          pickedFamilies.add(altFamily);
          pickedEquivKeys.add(altEquivKey);
        }
      }
    } else {
      const activeCands = processed.filter(p => !isDisabledRecommendationMarket(p) && !p.isSpeculative);
      const wfValidated = activeCands.filter(p => p.isValidated);
      const probCands = wfValidated.filter(p => {
        const prob = p.calibratedProbability ?? p.modelProbability;
        return prob >= getConfidenceThresholdForOption(p.optionType);
      });
      const qualityCands = probCands.filter(p => {
        if (p.sanityTripwire) return false;
        if (p.qualificationStatus === 'NO_RECOMMENDATION' || p.qualificationStatus === 'UNQUALIFIED_HIGH_UNCERTAINTY' || p.qualificationStatus === 'PROBABILITY_ANALYSIS_ONLY') return false;
        if (p.optionType === 'asian_handicap' && (p.handicapLine ?? 0) >= 1.5) return false;
        if (p.multiGoalsMeta) {
          if (p.multiGoalsMeta.span >= 5) return false;
          if (p.multiGoalsMeta.span === 4 && (p.calibratedProbability ?? p.modelProbability) <= 0.80) return false;
        }
        return true;
      });

      const homeNameDisp = displayName(context.homeTeamName);
      const awayNameDisp = displayName(context.awayTeamName);
      const gateNotes: string[] = [];

      if (activeCands.length === 0) {
        gateNotes.push('no active market candidates were eligible for this competition');
      } else if (wfValidated.length === 0) {
        gateNotes.push('all candidate markets failed walk forward Brier skill validation for this league');
      } else if (probCands.length === 0) {
        const bestCand = [...wfValidated].sort(
          (a, b) => (b.calibratedProbability ?? b.modelProbability) - (a.calibratedProbability ?? a.modelProbability)
        )[0];
        const bestPct = ((bestCand.calibratedProbability ?? bestCand.modelProbability) * 100).toFixed(1);
        const reqPct = (getConfidenceThresholdForOption(bestCand.optionType) * 100).toFixed(1);
        gateNotes.push(`no validated market reached its calibrated probability threshold (top candidate was ${bestPct}% vs ${reqPct}% required)`);
      } else if (qualityCands.length === 0) {
        const hasTightnessBlock = probCands.some(p => p.multiGoalsMeta && (p.multiGoalsMeta.span >= 5 || (p.multiGoalsMeta.span === 4 && (p.calibratedProbability ?? p.modelProbability) <= 0.80)));
        const hasUncertaintyBlock = probCands.some(p => p.qualificationStatus === 'UNQUALIFIED_HIGH_UNCERTAINTY');
        const hasSanityBlock = probCands.some(p => p.sanityTripwire);
        if (hasUncertaintyBlock) gateNotes.push('high uncertainty cap disqualified candidates above the probability hurdle');
        if (hasTightnessBlock) gateNotes.push('Multi goals candidates failed range width tightness rules');
        if (hasSanityBlock) gateNotes.push('candidates triggered model consistency checks');
        if (gateNotes.length === 0) gateNotes.push('candidates failed qualification and handicap cushion rules');
      } else {
        const pricedBlocked = qualityCands.some(p => p.marketOdds && p.marketOdds > 1.0 && ((p.expectedValue ?? 0) <= 0 || (p.skillVsDeviggedMarket ?? 0) <= 0));
        const genericBlocked = qualityCands.some(p => !p.marketOdds && p.isGenericPick);
        const edgeBlocked = qualityCands.some(p => !p.marketOdds && !p.isGenericPick && (p.edgeOverBaseline ?? 0) <= 0.010);
        if (pricedBlocked) gateNotes.push('priced lines offered negative expected value or trailed devigged market odds');
        if (genericBlocked) gateNotes.push('unpriced favourites failed the +2.0% generic lift rule over causal baseline');
        if (edgeBlocked) gateNotes.push('unpriced candidates did not clear the +1.0% minimum edge over causal baseline');
        if (gateNotes.length === 0) gateNotes.push('evaluated markets did not clear minimum edge and value gates');
      }

      noRecommendationReason = cleanDisplayText(`No qualified pick for ${homeNameDisp} vs ${awayNameDisp}: ${gateNotes.join('; ')}.`);
    }

    // Sort all processed predictions: eligible first in exact EV/edge rank, then remaining by calProb
    processed.sort((a, b) => {
      if (b.rankingScore !== a.rankingScore) return b.rankingScore - a.rankingScore;
      return (b.calibratedProbability ?? b.modelProbability) - (a.calibratedProbability ?? a.modelProbability);
    });

    const h2hPanel = buildH2HPanelData(
      features,
      activeH2HMode,
      topPick || processed[0] || null,
      context
    );

    let shadowH2HTopPick: MarketPrediction | null | undefined = undefined;
    if (!options?.isShadow && context.h2hModeOverride === undefined) {
      if (activeH2HMode === 'baseline') {
        shadowH2HTopPick = DixonColesV25Evaluator.evaluateFixture(
          { ...context, h2hModeOverride: 'h2h' },
          { isShadow: true }
        ).topPick;
      } else {
        shadowH2HTopPick = topPick;
      }
    } else if (context.h2hModeOverride === 'h2h') {
      shadowH2HTopPick = topPick;
    }

    return {
      engineVersion: 'v25.0',
      fixtureId: context.fixtureId,
      features,
      scorelineMatrix: matrixResult,
      predictions: processed,
      topPick,
      alternativePicks,
      noRecommendationReason,
      dataCompletenessScore: features.dataCompletenessScore,
      h2hPanel,
      activeH2HMode,
      shadowH2HTopPick,
    };
  }

  /**
   * Builds candidate options across EVERY enabled market & line, strictly gated by league/team column availability.
   * Real odds are assigned ONLY when stored on context.verifiedOdds (NO synthetic or fake odds).
   */
  private static buildCandidateList(
    context: FixtureContext,
    matrix: V25ScorelineMatrix,
    features: V25FixtureFeatures,
    lambda: number,
    mu: number
  ): RawOptionCandidate[] {
    const list: RawOptionCandidate[] = [];
    const odds = context.verifiedOdds || {};
    const cap = context.leagueCapabilities || getLeagueCapabilities(context.competitionCode);

    const home = getTeamName(context.homeTeamName, 'Home');
    const away = getTeamName(context.awayTeamName, 'Away');

    // 1. 1X2 Match Result
    list.push({
      marketCode: '1X2_HOME',
      optionType: 'win',
      marketCategory: 'match_result',
      marketName: 'Match Result',
      selection: `${home} win`,
      period: 'REGULAR_TIME',
      settlementRule: 'Regular time 90 mins.',
      rawProb: matrix.homeWin,
      marketOdds: odds.homeWin,
    });
    list.push({
      marketCode: '1X2_DRAW',
      optionType: 'draw',
      marketCategory: 'match_result',
      marketName: 'Match Result (Draw)',
      selection: 'Draw',
      period: 'REGULAR_TIME',
      settlementRule: 'Regular time draw.',
      rawProb: matrix.draw,
      marketOdds: odds.draw,
    });
    list.push({
      marketCode: '1X2_AWAY',
      optionType: 'win',
      marketCategory: 'match_result',
      marketName: 'Match Result',
      selection: `${away} win`,
      period: 'REGULAR_TIME',
      settlementRule: 'Regular time 90 mins.',
      rawProb: matrix.awayWin,
      marketOdds: odds.awayWin,
    });

    // 2. Double Chance (NO synthetic derived bookmaker odds!)
    const drawPctStr = (matrix.draw * 100).toFixed(1);
    const homeWinPctStr = (matrix.homeWin * 100).toFixed(1);
    const awayWinPctStr = (matrix.awayWin * 100).toFixed(1);
    list.push({
      marketCode: 'DC_1X',
      optionType: 'double_chance',
      marketCategory: 'double_chance',
      marketName: 'Double Chance',
      selection: `${home} or Draw`,
      period: 'REGULAR_TIME',
      settlementRule: 'Wins if home victory or draw.',
      rawProb: matrix.doubleChance.homeOrDraw,
      marketOdds: undefined,
      plainEnglishReason: `Chosen over a straight ${home} win (${homeWinPctStr}%) to cover the ${drawPctStr}% draw probability, lifting coverage to ${(matrix.doubleChance.homeOrDraw * 100).toFixed(1)}% (${lambda.toFixed(2)} vs ${mu.toFixed(2)} expected goals).`,
    });
    list.push({
      marketCode: 'DC_X2',
      optionType: 'double_chance',
      marketCategory: 'double_chance',
      marketName: 'Double Chance',
      selection: `${away} or Draw`,
      period: 'REGULAR_TIME',
      settlementRule: 'Wins if away victory or draw.',
      rawProb: matrix.doubleChance.awayOrDraw,
      marketOdds: undefined,
      plainEnglishReason: `Chosen over a straight ${away} win (${awayWinPctStr}%) to cover the ${drawPctStr}% draw probability, lifting coverage to ${(matrix.doubleChance.awayOrDraw * 100).toFixed(1)}% (${mu.toFixed(2)} vs ${lambda.toFixed(2)} expected goals).`,
    });
    list.push({
      marketCode: 'DC_12',
      optionType: 'double_chance',
      marketCategory: 'double_chance',
      marketName: 'Double Chance',
      selection: `${home} or ${away}`,
      period: 'REGULAR_TIME',
      settlementRule: 'Wins if match does not end in a draw.',
      rawProb: matrix.doubleChance.homeOrAway,
      marketOdds: undefined,
      plainEnglishReason: `Chosen over a single side win (${home} ${homeWinPctStr}%, ${away} ${awayWinPctStr}%) because draw risk is only ${drawPctStr}%, covering ${(matrix.doubleChance.homeOrAway * 100).toFixed(1)}% of outcomes.`,
    });

    // 3. Over / Under Goals across ALL lines [0.5, 1.5, 2.5, 3.5, 4.5]
    [0.5, 1.5, 2.5, 3.5, 4.5].forEach(line => {
      const g = matrix.overUnderGoals[line];
      if (g) {
        list.push({
          marketCode: `TOTAL_GOALS_O${String(line).replace('.', '')}`,
          optionType: 'over_under_goals',
          marketCategory: 'total_goals',
          marketName: `Over / Under ${line} Goals`,
          selection: `Over ${line} goals`,
          line,
          period: 'REGULAR_TIME',
          settlementRule: `Combined match goals > ${line}.`,
          rawProb: g.over,
          marketOdds: line === 2.5 ? odds.over25Goals : undefined,
        });
        list.push({
          marketCode: `TOTAL_GOALS_U${String(line).replace('.', '')}`,
          optionType: 'over_under_goals',
          marketCategory: 'total_goals',
          marketName: `Over / Under ${line} Goals`,
          selection: `Under ${line} goals`,
          line,
          period: 'REGULAR_TIME',
          settlementRule: `Combined match goals < ${line}.`,
          rawProb: g.under,
          marketOdds: line === 2.5 ? odds.under25Goals : undefined,
        });
      }
    });

    // 3b. Team Totals Over / Under Goals (0.5, 1.5, 2.5)
    const homeDefClause = typeof context.awayAvgConceded === 'number' && context.awayAvgConceded > 0
      ? `, against ${away} conceding ${context.awayAvgConceded.toFixed(1)} per match`
      : '';
    const homeScoredClause = typeof context.homeAvgScored === 'number' && context.homeAvgScored > 0
      ? ` (${context.homeAvgScored.toFixed(1)} scored, ${typeof context.homeAvgConceded === 'number' ? `${context.homeAvgConceded.toFixed(1)} conceded` : 'trailing rate'})`
      : '';
    const awayDefClause = typeof context.homeAvgConceded === 'number' && context.homeAvgConceded > 0
      ? `, against ${home} conceding ${context.homeAvgConceded.toFixed(1)} per match`
      : '';
    const awayScoredClause = typeof context.awayAvgScored === 'number' && context.awayAvgScored > 0
      ? ` (${context.awayAvgScored.toFixed(1)} scored, ${typeof context.awayAvgConceded === 'number' ? `${context.awayAvgConceded.toFixed(1)} conceded` : 'trailing rate'})`
      : '';

    [0.5, 1.5, 2.5].forEach(line => {
      const codeSuffix = String(line).replace('.', '');
      const hTeam = matrix.teamGoalsOverUnder.home[line];
      if (hTeam) {
        list.push({
          marketCode: `TEAM_GOALS_HOME_O${codeSuffix}`,
          optionType: 'over_under_goals',
          marketCategory: 'team_goals',
          marketName: `${home} team goals`,
          selection: `${home} team goals: Over ${line}`,
          line,
          period: 'REGULAR_TIME',
          settlementRule: `${home} regular time goals > ${line}.`,
          rawProb: hTeam.over,
          marketOdds: undefined,
          plainEnglishReason: `${home} expected goals ${lambda.toFixed(2)} xG${homeScoredClause}${homeDefClause} yields ${(hTeam.over * 100).toFixed(1)}% chance of over ${line}.`,
        });
        list.push({
          marketCode: `TEAM_GOALS_HOME_U${codeSuffix}`,
          optionType: 'over_under_goals',
          marketCategory: 'team_goals',
          marketName: `${home} team goals`,
          selection: `${home} team goals: Under ${line}`,
          line,
          period: 'REGULAR_TIME',
          settlementRule: `${home} regular time goals < ${line}.`,
          rawProb: hTeam.under,
          marketOdds: undefined,
          plainEnglishReason: `${home} expected goals ${lambda.toFixed(2)} xG${homeScoredClause}${homeDefClause} yields ${(hTeam.under * 100).toFixed(1)}% chance of under ${line}.`,
        });
      }

      const aTeam = matrix.teamGoalsOverUnder.away[line];
      if (aTeam) {
        list.push({
          marketCode: `TEAM_GOALS_AWAY_O${codeSuffix}`,
          optionType: 'over_under_goals',
          marketCategory: 'team_goals',
          marketName: `${away} team goals`,
          selection: `${away} team goals: Over ${line}`,
          line,
          period: 'REGULAR_TIME',
          settlementRule: `${away} regular time goals > ${line}.`,
          rawProb: aTeam.over,
          marketOdds: undefined,
          plainEnglishReason: `${away} expected goals ${mu.toFixed(2)} xG${awayScoredClause}${awayDefClause} yields ${(aTeam.over * 100).toFixed(1)}% chance of over ${line}.`,
        });
        list.push({
          marketCode: `TEAM_GOALS_AWAY_U${codeSuffix}`,
          optionType: 'over_under_goals',
          marketCategory: 'team_goals',
          marketName: `${away} team goals`,
          selection: `${away} team goals: Under ${line}`,
          line,
          period: 'REGULAR_TIME',
          settlementRule: `${away} regular time goals < ${line}.`,
          rawProb: aTeam.under,
          marketOdds: undefined,
          plainEnglishReason: `${away} expected goals ${mu.toFixed(2)} xG${awayScoredClause}${awayDefClause} yields ${(aTeam.under * 100).toFixed(1)}% chance of under ${line}.`,
        });
      }
    });

    // 3c. Any team to score 2+ / 3+ goals (exact full time score matrix, distinct from consecutive goal runs)
    let pAnyTeam2Plus = 0;
    let pAnyTeam3Plus = 0;
    for (let h = 0; h < matrix.matrix.length; h++) {
      const row = matrix.matrix[h];
      for (let a = 0; a < row.length; a++) {
        const p = row[a];
        const mx = Math.max(h, a);
        if (mx >= 2) pAnyTeam2Plus += p;
        if (mx >= 3) pAnyTeam3Plus += p;
      }
    }
    pAnyTeam2Plus = Math.max(0.001, Math.min(0.999, pAnyTeam2Plus));
    pAnyTeam3Plus = Math.max(0.001, Math.min(0.999, pAnyTeam3Plus));
    list.push({
      marketCode: 'ANY_TEAM_2PLUS_YES',
      optionType: 'over_under_goals',
      marketCategory: 'total_goals',
      marketName: 'Any team to score 2 or more goals',
      selection: 'Any team 2+ goals: Yes',
      line: 2,
      period: 'REGULAR_TIME',
      settlementRule: 'At least one team scores 2 or more regular time goals (max of home and away goals >= 2).',
      rawProb: pAnyTeam2Plus,
      marketOdds: undefined,
      plainEnglishReason: `Scoreline matrix (${home} ${lambda.toFixed(2)} xG, ${away} ${mu.toFixed(2)} xG) puts a ${(pAnyTeam2Plus * 100).toFixed(1)}% probability on either team scoring 2 or more goals.`,
    });
    list.push({
      marketCode: 'ANY_TEAM_2PLUS_NO',
      optionType: 'over_under_goals',
      marketCategory: 'total_goals',
      marketName: 'Any team to score 2 or more goals',
      selection: 'Any team 2+ goals: No',
      line: 2,
      period: 'REGULAR_TIME',
      settlementRule: 'Neither team scores 2 or more regular time goals (only 0:0, 1:0, 0:1, 1:1).',
      rawProb: 1 - pAnyTeam2Plus,
      marketOdds: undefined,
      plainEnglishReason: `Scoreline matrix (${home} ${lambda.toFixed(2)} xG, ${away} ${mu.toFixed(2)} xG) gives a ${((1 - pAnyTeam2Plus) * 100).toFixed(1)}% chance that neither side reaches 2 goals.`,
    });
    list.push({
      marketCode: 'ANY_TEAM_3PLUS_YES',
      optionType: 'over_under_goals',
      marketCategory: 'total_goals',
      marketName: 'Any team to score 3 or more goals',
      selection: 'Any team 3+ goals: Yes',
      line: 3,
      period: 'REGULAR_TIME',
      settlementRule: 'At least one team scores 3 or more regular time goals (max of home and away goals >= 3).',
      rawProb: pAnyTeam3Plus,
      marketOdds: undefined,
      plainEnglishReason: `Scoreline matrix (${home} ${lambda.toFixed(2)} xG, ${away} ${mu.toFixed(2)} xG) puts a ${(pAnyTeam3Plus * 100).toFixed(1)}% probability on either team scoring 3 or more goals.`,
    });
    list.push({
      marketCode: 'ANY_TEAM_3PLUS_NO',
      optionType: 'over_under_goals',
      marketCategory: 'total_goals',
      marketName: 'Any team to score 3 or more goals',
      selection: 'Any team 3+ goals: No',
      line: 3,
      period: 'REGULAR_TIME',
      settlementRule: 'Neither team scores 3 or more regular time goals.',
      rawProb: 1 - pAnyTeam3Plus,
      marketOdds: undefined,
      plainEnglishReason: `Scoreline matrix (${home} ${lambda.toFixed(2)} xG, ${away} ${mu.toFixed(2)} xG) gives a ${((1 - pAnyTeam3Plus) * 100).toFixed(1)}% chance that neither side reaches 3 goals.`,
    });

    // 4. Both Teams to Score (BTTS)
    const homeGoalProbPct = ((matrix.teamGoalsOverUnder.home[0.5]?.over ?? (1 - Math.exp(-lambda))) * 100).toFixed(1);
    const awayGoalProbPct = ((matrix.teamGoalsOverUnder.away[0.5]?.over ?? (1 - Math.exp(-mu))) * 100).toFixed(1);
    const bttsFormNote =
      typeof context.homeAvgScored === 'number' && typeof context.awayAvgScored === 'number'
        ? ` Recent scoring rates: ${home} ${context.homeAvgScored.toFixed(1)} at home venue context, ${away} ${context.awayAvgScored.toFixed(1)} away.`
        : '';
    list.push({
      marketCode: 'BTTS_YES',
      optionType: 'both_teams_to_score',
      marketCategory: 'btts',
      marketName: 'Both Teams to Score',
      selection: 'BTTS: Yes',
      period: 'REGULAR_TIME',
      settlementRule: 'Both teams score at least 1 goal.',
      rawProb: matrix.bttsYes,
      marketOdds: odds.bttsYes,
      plainEnglishReason: `Home advantage and venue adjusted expected goals (${home} ${lambda.toFixed(2)} xG, ${homeGoalProbPct}% to score; ${away} ${mu.toFixed(2)} xG, ${awayGoalProbPct}% to score) give ${(matrix.bttsYes * 100).toFixed(1)}% for both teams to score.${bttsFormNote}`,
    });
    list.push({
      marketCode: 'BTTS_NO',
      optionType: 'both_teams_to_score',
      marketCategory: 'btts',
      marketName: 'Both Teams to Score',
      selection: 'BTTS: No',
      period: 'REGULAR_TIME',
      settlementRule: 'At least one team clean sheet.',
      rawProb: matrix.bttsNo,
      marketOdds: odds.bttsNo,
      plainEnglishReason: `Venue and form adjusted expected goals (${home} ${lambda.toFixed(2)} xG, ${away} ${mu.toFixed(2)} xG) give ${(matrix.bttsNo * 100).toFixed(1)}% chance of at least one clean sheet.${bttsFormNote}`,
    });

    // 4b. BTTS & Over/Under 2.5 Goals Combos (exact full-time scoreline matrix)
    let pBttsYesO25 = 0;
    let pBttsNoU25 = 0;
    for (let h = 0; h < matrix.matrix.length; h++) {
      const row = matrix.matrix[h];
      for (let a = 0; a < row.length; a++) {
        const p = row[a];
        if (h >= 1 && a >= 1 && h + a >= 3) pBttsYesO25 += p;
        if ((h === 0 || a === 0) && h + a <= 2) pBttsNoU25 += p;
      }
    }
    list.push({
      marketCode: 'COMBO_BTTS_YES_O25',
      optionType: 'both_teams_to_score',
      marketCategory: 'combos',
      marketName: 'Over 2.5 goals and BTTS',
      selection: 'Over 2.5 goals and BTTS: Yes',
      line: 2.5,
      period: 'REGULAR_TIME',
      settlementRule: 'Both teams score at least 1 goal AND total regular time goals are 3 or more.',
      rawProb: pBttsYesO25,
      marketOdds: odds.over25AndBttsYes,
      plainEnglishReason: `Exact full time score matrix gives ${(pBttsYesO25 * 100).toFixed(1)}% probability of both teams scoring with 3 or more total goals.`,
    });
    list.push({
      marketCode: 'COMBO_BTTS_NO_U25',
      optionType: 'both_teams_to_score',
      marketCategory: 'combos',
      marketName: 'Under 2.5 goals and BTTS',
      selection: 'Under 2.5 goals and BTTS: No',
      line: 2.5,
      period: 'REGULAR_TIME',
      settlementRule: 'At least one team fails to score AND total regular time goals are 2 or fewer.',
      rawProb: pBttsNoU25,
      marketOdds: odds.under25AndBttsNo,
      plainEnglishReason: `Exact full time score matrix gives ${(pBttsNoU25 * 100).toFixed(1)}% probability of a clean sheet with 2 or fewer total goals.`,
    });

    // 5. Draw or Over 2.5 Goals (Combo) - NO fake odds
    list.push({
      marketCode: 'COMBO_DRAW_OR_O25',
      optionType: 'double_chance',
      marketCategory: 'combos',
      marketName: 'Draw or Over 2.5 Goals',
      selection: 'Draw or Over 2.5 goals',
      period: 'REGULAR_TIME',
      settlementRule: 'Settles won if match ends in a draw OR if total match goals exceed 2.5.',
      rawProb: matrix.drawOrOver25,
      marketOdds: undefined,
    });

    // 6. Asian Handicap: Compute ALL 13 half, whole, and quarter lines [-1.5 .. +1.5]
    // Price is populated ONLY when a real bookmaker price exists for that exact line.
    const allAhLines = [-1.5, -1.25, -1.0, -0.75, -0.5, -0.25, 0.0, 0.25, 0.5, 0.75, 1.0, 1.25, 1.5];
    allAhLines.forEach(line => {
      const hOutcome = matrix.asianHandicap.home[line];
      if (hOutcome) {
        const realHomeAhPrice =
          odds.asianHandicapHome?.[String(line)] ??
          (odds.asianHandicapHome as Record<number, number> | undefined)?.[line] ??
          undefined;
        list.push({
          marketCode: `AH_HOME_${line >= 0 ? `P${line}` : `M${Math.abs(line)}`}`.replace('.', '_'),
          optionType: 'asian_handicap',
          marketCategory: 'handicap',
          marketName: `Asian Handicap ${line > 0 ? `+${line}` : line}`,
          selection: `${home} ${line > 0 ? `+${line}` : line}`,
          line,
          handicapLine: line,
          handicapType: 'asian',
          period: 'REGULAR_TIME',
          settlementRule: `Asian handicap line ${line}. Win ${(hOutcome.win * 100).toFixed(1)}%, Half win ${(hOutcome.halfWin * 100).toFixed(1)}%, Push ${(hOutcome.push * 100).toFixed(1)}%, Half loss ${(hOutcome.halfLoss * 100).toFixed(1)}%.`,
          rawProb: hOutcome.effectiveWinProb,
          pushProbability: hOutcome.push,
          winProb: hOutcome.win,
          halfWinProb: hOutcome.halfWin,
          pushProb: hOutcome.push,
          halfLossProb: hOutcome.halfLoss,
          lossProb: hOutcome.loss,
          marketOdds: realHomeAhPrice && realHomeAhPrice > 1.0 ? realHomeAhPrice : undefined,
        });
      }

      const oppLine = -line === 0 ? 0 : -line;
      const aOutcome = matrix.asianHandicap.away[oppLine];
      if (aOutcome) {
        const realAwayAhPrice =
          odds.asianHandicapAway?.[String(oppLine)] ??
          (odds.asianHandicapAway as Record<number, number> | undefined)?.[oppLine] ??
          undefined;
        list.push({
          marketCode: `AH_AWAY_${oppLine >= 0 ? `P${oppLine}` : `M${Math.abs(oppLine)}`}`.replace('.', '_'),
          optionType: 'asian_handicap',
          marketCategory: 'handicap',
          marketName: `Asian Handicap ${oppLine > 0 ? `+${oppLine}` : oppLine}`,
          selection: `${away} ${oppLine > 0 ? `+${oppLine}` : oppLine}`,
          line: oppLine,
          handicapLine: oppLine,
          handicapType: 'asian',
          period: 'REGULAR_TIME',
          settlementRule: `Asian handicap line ${oppLine}. Win ${(aOutcome.win * 100).toFixed(1)}%, Half win ${(aOutcome.halfWin * 100).toFixed(1)}%, Push ${(aOutcome.push * 100).toFixed(1)}%, Half loss ${(aOutcome.halfLoss * 100).toFixed(1)}%.`,
          rawProb: aOutcome.effectiveWinProb,
          pushProbability: aOutcome.push,
          winProb: aOutcome.win,
          halfWinProb: aOutcome.halfWin,
          pushProb: aOutcome.push,
          halfLossProb: aOutcome.halfLoss,
          lossProb: aOutcome.loss,
          marketOdds: realAwayAhPrice && realAwayAhPrice > 1.0 ? realAwayAhPrice : undefined,
        });
      }
    });

    // 7. Corners (Full Match ONLY, Negative Binomial across [7.5, 8.5, 9.5, 10.5, 11.5])
    // NEVER builds first-half corners.
    const hasCornerSample =
      (context.homeCornerSampleCount === undefined || context.homeCornerSampleCount >= 6) &&
      (context.awayCornerSampleCount === undefined || context.awayCornerSampleCount >= 6);
    const totalCornersExpected = context.expectedCornersHome + context.expectedCornersAway;

    if (cap.hasCorners && hasCornerSample && totalCornersExpected > 0) {
      const corners = DixonColesV25Engine.calculateCorners(context.expectedCornersHome, context.expectedCornersAway, features);
      [7.5, 8.5, 9.5, 10.5, 11.5].forEach(cLine => {
        const dist = corners.overUnderLines[cLine];
        const codeSuf = String(cLine).replace('.', '');
        if (dist) {
          list.push({
            marketCode: `CORNERS_O${codeSuf}`,
            optionType: 'corners',
            marketCategory: 'total_corners',
            marketName: `Total Corners Over ${cLine}`,
            selection: `Over ${cLine} corners`,
            line: cLine,
            period: 'REGULAR_TIME',
            settlementRule: `Full match corners > ${cLine}.`,
            rawProb: dist.over,
            marketOdds: cLine === 9.5 ? odds.over95Corners : undefined,
            plainEnglishReason: `Negative Binomial corner model projects ${corners.expectedCorners.toFixed(1)} total corners from team corners for and against ratings.`,
          });
          list.push({
            marketCode: `CORNERS_U${codeSuf}`,
            optionType: 'corners',
            marketCategory: 'total_corners',
            marketName: `Total Corners Under ${cLine}`,
            selection: `Under ${cLine} corners`,
            line: cLine,
            period: 'REGULAR_TIME',
            settlementRule: `Full match corners < ${cLine}.`,
            rawProb: dist.under,
            marketOdds: cLine === 9.5 ? odds.under95Corners : undefined,
            plainEnglishReason: `Negative Binomial corner model projects ${corners.expectedCorners.toFixed(1)} total corners from team corners for and against ratings.`,
          });
        }
      });

      // 7b. Corners 1X2 (which team wins more corners, exact Negative Binomial convolution)
      const cWeatherMult = features.weather.cornerMultiplier;
      const expHomeCorners = Math.max(0.1, context.expectedCornersHome * cWeatherMult);
      const expAwayCorners = Math.max(0.1, context.expectedCornersAway * cWeatherMult);
      const cAlpha = getLeagueCalibratedConfig(context.competitionCode)?.corners?.overdispersionAlpha ?? 0.085;
      const c1x2 = calculateCorners1X2(expHomeCorners, expAwayCorners, cAlpha);
      list.push({
        marketCode: 'CORNERS_1X2_HOME',
        optionType: 'corners',
        marketCategory: 'total_corners',
        marketName: 'Corners 1X2',
        selection: `Corners 1X2: ${home} most corners`,
        period: 'REGULAR_TIME',
        settlementRule: `${home} wins more full time corners than ${away}.`,
        rawProb: c1x2.home,
        marketOdds: undefined,
        plainEnglishReason: `Negative Binomial corner rates project ${home} ${expHomeCorners.toFixed(1)} vs ${away} ${expAwayCorners.toFixed(1)} corners (${(c1x2.home * 100).toFixed(1)}% ${home} most corners).`,
      });
      list.push({
        marketCode: 'CORNERS_1X2_DRAW',
        optionType: 'corners',
        marketCategory: 'total_corners',
        marketName: 'Corners 1X2',
        selection: 'Corners 1X2: Equal corners (Draw)',
        period: 'REGULAR_TIME',
        settlementRule: `${home} and ${away} finish with equal full time corners.`,
        rawProb: c1x2.draw,
        marketOdds: undefined,
        plainEnglishReason: `Negative Binomial corner rates project ${home} ${expHomeCorners.toFixed(1)} vs ${away} ${expAwayCorners.toFixed(1)} corners (${(c1x2.draw * 100).toFixed(1)}% equal corner tally).`,
      });
      list.push({
        marketCode: 'CORNERS_1X2_AWAY',
        optionType: 'corners',
        marketCategory: 'total_corners',
        marketName: 'Corners 1X2',
        selection: `Corners 1X2: ${away} most corners`,
        period: 'REGULAR_TIME',
        settlementRule: `${away} wins more full time corners than ${home}.`,
        rawProb: c1x2.away,
        marketOdds: undefined,
        plainEnglishReason: `Negative Binomial corner rates project ${away} ${expAwayCorners.toFixed(1)} vs ${home} ${expHomeCorners.toFixed(1)} corners (${(c1x2.away * 100).toFixed(1)}% ${away} most corners).`,
      });
    }

    // 8. Total & Team Disciplinary Cards (Negative Binomial, strictly Over lines — zero under bookings)
    if (cap.hasCards && features.discipline.expectedTotalBookings > 0) {
      const cards = DixonColesV25Engine.calculateCards(features);
      const homeClean = getTeamName(context.homeTeamName, 'Home');
      const awayClean = getTeamName(context.awayTeamName, 'Away');
      const pairNote =
        features.discipline.pairCardsMultiplier !== 1.0 &&
        features.discipline.h2hCardsCount >= 3 &&
        typeof features.discipline.h2hRawAvgCards === 'number'
          ? ` Last ${features.discipline.h2hCardsCount} meetings averaged ${features.discipline.h2hRawAvgCards.toFixed(1)} cards vs ${features.discipline.cardsLeagueBaseline.toFixed(1)} league average, adjusted for sample size.`
          : '';
      const cardLineOdds: Record<number, number | undefined> = {
        2.5: odds.over25Cards,
        3.5: odds.over35Cards,
        4.5: odds.over45Cards,
        5.5: odds.over55Cards,
      };
      [2.5, 3.5, 4.5, 5.5, 6.5].forEach(kLine => {
        const dist = cards.overUnderLines[kLine];
        const codeSuf = String(kLine).replace('.', '');
        if (dist) {
          list.push({
            marketCode: `CARDS_O${codeSuf}`,
            optionType: 'bookings',
            marketCategory: 'bookings',
            marketName: `Total Cards Over ${kLine}`,
            selection: `Over ${kLine} cards`,
            line: kLine,
            period: 'REGULAR_TIME',
            settlementRule: `Yellow card = 1, Red card = 2. Total cards > ${kLine}.`,
            rawProb: dist.over,
            marketOdds: cardLineOdds[kLine],
            plainEnglishReason: `Negative Binomial cards model expects ${cards.expectedCards.toFixed(1)} cards (league average ${features.discipline.cardsLeagueBaseline.toFixed(1)}; ${homeClean} ${cards.expectedHomeCards.toFixed(1)}, ${awayClean} ${cards.expectedAwayCards.toFixed(1)}).${pairNote}`,
          });
        }
      });

      [1.5, 2.5].forEach(tLine => {
        const codeSuf = String(tLine).replace('.', '');
        const pHomeOver = cards.teamOverLines.home[tLine];
        if (typeof pHomeOver === 'number' && pHomeOver > 0) {
          list.push({
            marketCode: `TEAM_CARDS_HOME_O${codeSuf}`,
            optionType: 'team_bookings',
            marketCategory: 'bookings',
            marketName: `${homeClean} Total Cards Over ${tLine}`,
            selection: `${homeClean} Over ${tLine} cards`,
            line: tLine,
            period: 'REGULAR_TIME',
            settlementRule: `Yellow card = 1, Red card = 2. ${homeClean} cards > ${tLine}.`,
            rawProb: pHomeOver,
            marketOdds: undefined,
            plainEnglishReason: `${homeClean} projected for ${cards.expectedHomeCards.toFixed(2)} cards from own card issuance and ${awayClean} cards drawn.${pairNote}`,
          });
        }
        const pAwayOver = cards.teamOverLines.away[tLine];
        if (typeof pAwayOver === 'number' && pAwayOver > 0) {
          list.push({
            marketCode: `TEAM_CARDS_AWAY_O${codeSuf}`,
            optionType: 'team_bookings',
            marketCategory: 'bookings',
            marketName: `${awayClean} Total Cards Over ${tLine}`,
            selection: `${awayClean} Over ${tLine} cards`,
            line: tLine,
            period: 'REGULAR_TIME',
            settlementRule: `Yellow card = 1, Red card = 2. ${awayClean} cards > ${tLine}.`,
            rawProb: pAwayOver,
            marketOdds: undefined,
            plainEnglishReason: `${awayClean} projected for ${cards.expectedAwayCards.toFixed(2)} cards from own card issuance and ${homeClean} cards drawn.${pairNote}`,
          });
        }
      });
    }

    // 8b. Shots & Shots on Target (Negative Binomial + team attack/defence shot strengths + xG covariate + correlation; >= 85% coverage gate)
    const hasShotsSample =
      context.shotsEligible !== false &&
      (context.homeShotsSampleCount === undefined || context.homeShotsSampleCount >= 6) &&
      (context.awayShotsSampleCount === undefined || context.awayShotsSampleCount >= 6);
    if (isLeagueShotsEnabled(context.competitionCode) && cap.hasShots && cap.hasShotsOnTarget && hasShotsSample) {
      const shotsEval = evaluateShotsMarketsForFixture({
        competitionCode: context.competitionCode,
        homeXg: lambda,
        awayXg: mu,
        homeShotsForRatio: context.homeShotsForRatio,
        homeShotsAgainstRatio: context.homeShotsAgainstRatio,
        awayShotsForRatio: context.awayShotsForRatio,
        awayShotsAgainstRatio: context.awayShotsAgainstRatio,
        homeSotForRatio: context.homeSotForRatio,
        homeSotAgainstRatio: context.homeSotAgainstRatio,
        awaySotForRatio: context.awaySotForRatio,
        awaySotAgainstRatio: context.awaySotAgainstRatio,
        homeShotsSampleCount: context.homeShotsSampleCount ?? 12,
        awayShotsSampleCount: context.awayShotsSampleCount ?? 12,
      });
      if (shotsEval) {
        for (const row of shotsEval.totalShots) {
          const codeSuf = String(row.line).replace('.', '');
          list.push({
            marketCode: `SHOTS_O${codeSuf}`,
            optionType: 'shots',
            marketCategory: 'total_shots',
            marketName: `Match shots Over ${row.line}`,
            selection: `Over ${row.line} shots`,
            line: row.line,
            period: 'REGULAR_TIME',
            settlementRule: `${SHOTS_PLAIN_ENGLISH}. Regular time combined match shots > ${row.line}.`,
            rawProb: row.overRawProb,
            calibratedProbOverride: row.overProb,
            marketOdds: undefined,
            plainEnglishReason: `${SHOTS_PLAIN_ENGLISH}. Correlated Negative Binomial model projects ${shotsEval.expectedTotalShots.toFixed(1)} total shots (${home} ${shotsEval.expectedHomeShots.toFixed(1)}, ${away} ${shotsEval.expectedAwayShots.toFixed(1)}).`,
          });
          list.push({
            marketCode: `SHOTS_U${codeSuf}`,
            optionType: 'shots',
            marketCategory: 'total_shots',
            marketName: `Match shots Under ${row.line}`,
            selection: `Under ${row.line} shots`,
            line: row.line,
            period: 'REGULAR_TIME',
            settlementRule: `${SHOTS_PLAIN_ENGLISH}. Regular time combined match shots < ${row.line}.`,
            rawProb: Number((1 - row.overRawProb).toFixed(4)),
            calibratedProbOverride: row.underProb,
            marketOdds: undefined,
            plainEnglishReason: `${SHOTS_PLAIN_ENGLISH}. Correlated Negative Binomial model projects ${shotsEval.expectedTotalShots.toFixed(1)} total shots (${home} ${shotsEval.expectedHomeShots.toFixed(1)}, ${away} ${shotsEval.expectedAwayShots.toFixed(1)}).`,
          });
        }

        for (const row of shotsEval.homeTeamShots) {
          const codeSuf = String(row.line).replace('.', '');
          list.push({
            marketCode: `TEAM_SHOTS_HOME_O${codeSuf}`,
            optionType: 'team_shots',
            marketCategory: 'team_shots',
            marketName: `${home} shots Over ${row.line}`,
            selection: `${home} Over ${row.line} shots`,
            line: row.line,
            period: 'REGULAR_TIME',
            settlementRule: `${SHOTS_PLAIN_ENGLISH}. Regular time ${home} shots > ${row.line}.`,
            rawProb: row.overRawProb,
            calibratedProbOverride: row.overProb,
            marketOdds: undefined,
            plainEnglishReason: `${SHOTS_PLAIN_ENGLISH}. Negative Binomial shot model projects ${home} for ${shotsEval.expectedHomeShots.toFixed(1)} shots against ${away}.`,
          });
          list.push({
            marketCode: `TEAM_SHOTS_HOME_U${codeSuf}`,
            optionType: 'team_shots',
            marketCategory: 'team_shots',
            marketName: `${home} shots Under ${row.line}`,
            selection: `${home} Under ${row.line} shots`,
            line: row.line,
            period: 'REGULAR_TIME',
            settlementRule: `${SHOTS_PLAIN_ENGLISH}. Regular time ${home} shots < ${row.line}.`,
            rawProb: Number((1 - row.overRawProb).toFixed(4)),
            calibratedProbOverride: row.underProb,
            marketOdds: undefined,
            plainEnglishReason: `${SHOTS_PLAIN_ENGLISH}. Negative Binomial shot model projects ${home} for ${shotsEval.expectedHomeShots.toFixed(1)} shots against ${away}.`,
          });
        }

        for (const row of shotsEval.awayTeamShots) {
          const codeSuf = String(row.line).replace('.', '');
          list.push({
            marketCode: `TEAM_SHOTS_AWAY_O${codeSuf}`,
            optionType: 'team_shots',
            marketCategory: 'team_shots',
            marketName: `${away} shots Over ${row.line}`,
            selection: `${away} Over ${row.line} shots`,
            line: row.line,
            period: 'REGULAR_TIME',
            settlementRule: `${SHOTS_PLAIN_ENGLISH}. Regular time ${away} shots > ${row.line}.`,
            rawProb: row.overRawProb,
            calibratedProbOverride: row.overProb,
            marketOdds: undefined,
            plainEnglishReason: `${SHOTS_PLAIN_ENGLISH}. Negative Binomial shot model projects ${away} for ${shotsEval.expectedAwayShots.toFixed(1)} shots at ${home}.`,
          });
          list.push({
            marketCode: `TEAM_SHOTS_AWAY_U${codeSuf}`,
            optionType: 'team_shots',
            marketCategory: 'team_shots',
            marketName: `${away} shots Under ${row.line}`,
            selection: `${away} Under ${row.line} shots`,
            line: row.line,
            period: 'REGULAR_TIME',
            settlementRule: `${SHOTS_PLAIN_ENGLISH}. Regular time ${away} shots < ${row.line}.`,
            rawProb: Number((1 - row.overRawProb).toFixed(4)),
            calibratedProbOverride: row.underProb,
            marketOdds: undefined,
            plainEnglishReason: `${SHOTS_PLAIN_ENGLISH}. Negative Binomial shot model projects ${away} for ${shotsEval.expectedAwayShots.toFixed(1)} shots at ${home}.`,
          });
        }

        for (const row of shotsEval.totalSot) {
          const codeSuf = String(row.line).replace('.', '');
          list.push({
            marketCode: `SOT_O${codeSuf}`,
            optionType: 'shots_on_target',
            marketCategory: 'total_sot',
            marketName: `Match shots on target Over ${row.line}`,
            selection: `Over ${row.line} shots on target`,
            line: row.line,
            period: 'REGULAR_TIME',
            settlementRule: `Counts ${SOT_PLAIN_ENGLISH}. Regular time combined shots on target > ${row.line}.`,
            rawProb: row.overRawProb,
            calibratedProbOverride: row.overProb,
            marketOdds: undefined,
            plainEnglishReason: `Counts ${SOT_PLAIN_ENGLISH}. Correlated Negative Binomial model projects ${shotsEval.expectedTotalSot.toFixed(1)} total shots on target (${home} ${shotsEval.expectedHomeSot.toFixed(1)}, ${away} ${shotsEval.expectedAwaySot.toFixed(1)}).`,
          });
          list.push({
            marketCode: `SOT_U${codeSuf}`,
            optionType: 'shots_on_target',
            marketCategory: 'total_sot',
            marketName: `Match shots on target Under ${row.line}`,
            selection: `Under ${row.line} shots on target`,
            line: row.line,
            period: 'REGULAR_TIME',
            settlementRule: `Counts ${SOT_PLAIN_ENGLISH}. Regular time combined shots on target < ${row.line}.`,
            rawProb: Number((1 - row.overRawProb).toFixed(4)),
            calibratedProbOverride: row.underProb,
            marketOdds: undefined,
            plainEnglishReason: `Counts ${SOT_PLAIN_ENGLISH}. Correlated Negative Binomial model projects ${shotsEval.expectedTotalSot.toFixed(1)} total shots on target (${home} ${shotsEval.expectedHomeSot.toFixed(1)}, ${away} ${shotsEval.expectedAwaySot.toFixed(1)}).`,
          });
        }

        for (const row of shotsEval.homeTeamSot) {
          const codeSuf = String(row.line).replace('.', '');
          list.push({
            marketCode: `TEAM_SOT_HOME_O${codeSuf}`,
            optionType: 'team_shots_on_target',
            marketCategory: 'team_sot',
            marketName: `${home} shots on target Over ${row.line}`,
            selection: `${home} Over ${row.line} shots on target`,
            line: row.line,
            period: 'REGULAR_TIME',
            settlementRule: `Counts ${SOT_PLAIN_ENGLISH}. Regular time ${home} shots on target > ${row.line}.`,
            rawProb: row.overRawProb,
            calibratedProbOverride: row.overProb,
            marketOdds: undefined,
            plainEnglishReason: `Counts ${SOT_PLAIN_ENGLISH}. Direct Negative Binomial model projects ${home} for ${shotsEval.expectedHomeSot.toFixed(1)} shots on target.`,
          });
          list.push({
            marketCode: `TEAM_SOT_HOME_U${codeSuf}`,
            optionType: 'team_shots_on_target',
            marketCategory: 'team_sot',
            marketName: `${home} shots on target Under ${row.line}`,
            selection: `${home} Under ${row.line} shots on target`,
            line: row.line,
            period: 'REGULAR_TIME',
            settlementRule: `Counts ${SOT_PLAIN_ENGLISH}. Regular time ${home} shots on target < ${row.line}.`,
            rawProb: Number((1 - row.overRawProb).toFixed(4)),
            calibratedProbOverride: row.underProb,
            marketOdds: undefined,
            plainEnglishReason: `Counts ${SOT_PLAIN_ENGLISH}. Direct Negative Binomial model projects ${home} for ${shotsEval.expectedHomeSot.toFixed(1)} shots on target.`,
          });
        }

        for (const row of shotsEval.awayTeamSot) {
          const codeSuf = String(row.line).replace('.', '');
          list.push({
            marketCode: `TEAM_SOT_AWAY_O${codeSuf}`,
            optionType: 'team_shots_on_target',
            marketCategory: 'team_sot',
            marketName: `${away} shots on target Over ${row.line}`,
            selection: `${away} Over ${row.line} shots on target`,
            line: row.line,
            period: 'REGULAR_TIME',
            settlementRule: `Counts ${SOT_PLAIN_ENGLISH}. Regular time ${away} shots on target > ${row.line}.`,
            rawProb: row.overRawProb,
            calibratedProbOverride: row.overProb,
            marketOdds: undefined,
            plainEnglishReason: `Counts ${SOT_PLAIN_ENGLISH}. Direct Negative Binomial model projects ${away} for ${shotsEval.expectedAwaySot.toFixed(1)} shots on target.`,
          });
          list.push({
            marketCode: `TEAM_SOT_AWAY_U${codeSuf}`,
            optionType: 'team_shots_on_target',
            marketCategory: 'team_sot',
            marketName: `${away} shots on target Under ${row.line}`,
            selection: `${away} Under ${row.line} shots on target`,
            line: row.line,
            period: 'REGULAR_TIME',
            settlementRule: `Counts ${SOT_PLAIN_ENGLISH}. Regular time ${away} shots on target < ${row.line}.`,
            rawProb: Number((1 - row.overRawProb).toFixed(4)),
            calibratedProbOverride: row.underProb,
            marketOdds: undefined,
            plainEnglishReason: `Counts ${SOT_PLAIN_ENGLISH}. Direct Negative Binomial model projects ${away} for ${shotsEval.expectedAwaySot.toFixed(1)} shots on target.`,
          });
        }
      }
    }

    // 9 & 10. Half-time & Highest Scoring Half (Gated strictly on hasHalfTimeGoals)
    if (cap.hasHalfTimeGoals) {
      const h1Share = getLeagueCalibratedConfig(context.competitionCode)?.halves?.firstHalfGoalShare ?? 0.439;
      const h1SharePct = Math.round(h1Share * 100);
      const h2SharePct = 100 - h1SharePct;
      if (!isHighestScoringHalfDropped()) {
        list.push({
          marketCode: 'HSH_2ND',
          optionType: 'highest_scoring_half',
          marketCategory: 'half_time',
          marketName: 'Highest Scoring Half: 2nd Half',
          selection: 'Highest scoring half: 2nd half',
          period: 'FULL_TIME',
          settlementRule: '2nd half goals exceed 1st half goals.',
          rawProb: matrix.highestScoringHalf.secondHalf,
          marketOdds: undefined,
          plainEnglishReason: `Model expects ${h2SharePct} percent of goals in the 2nd half in this league (${(matrix.highestScoringHalf.secondHalf * 100).toFixed(1)}% probability of more goals after the interval).`,
        });
        list.push({
          marketCode: 'HSH_1ST',
          optionType: 'highest_scoring_half',
          marketCategory: 'half_time',
          marketName: 'Highest Scoring Half: 1st Half',
          selection: 'Highest scoring half: 1st half',
          period: 'FULL_TIME',
          settlementRule: '1st half goals exceed 2nd half goals.',
          rawProb: matrix.highestScoringHalf.firstHalf,
          marketOdds: undefined,
          plainEnglishReason: `Model expects ${h1SharePct} percent of goals in the 1st half in this league (${(matrix.highestScoringHalf.firstHalf * 100).toFixed(1)}% probability of a higher scoring first half).`,
        });
        list.push({
          marketCode: 'HSH_EQUAL',
          optionType: 'highest_scoring_half',
          marketCategory: 'half_time',
          marketName: 'Highest Scoring Half: Equal',
          selection: 'Highest scoring half: Equal',
          period: 'FULL_TIME',
          settlementRule: 'Equal goals scored in 1st and 2nd halves.',
          rawProb: matrix.highestScoringHalf.equal,
          marketOdds: undefined,
          plainEnglishReason: `Model expects ${h1SharePct} percent of goals in the 1st half and ${h2SharePct} percent in the 2nd half (${(matrix.highestScoringHalf.equal * 100).toFixed(1)}% equal half tally).`,
        });
      }

      [0.5, 1.5].forEach(fhLine => {
        const fh = matrix.firstHalfGoals[fhLine];
        const codeSuf = String(fhLine).replace('.', '');
        if (fh) {
          list.push({
            marketCode: `FH_GOALS_O${codeSuf}`,
            optionType: 'first_half_goals',
            marketCategory: 'half_time',
            marketName: `1st Half Over ${fhLine} Goals`,
            selection: `1st half over ${fhLine} goals`,
            line: fhLine,
            period: 'FIRST_HALF',
            settlementRule: `Goals scored in 1st half > ${fhLine}.`,
            rawProb: fh.over,
            marketOdds: undefined,
            plainEnglishReason: `Model expects ${h1SharePct} percent of goals in the 1st half in this league (${(fh.over * 100).toFixed(1)}% Over ${fhLine}).`,
          });
          list.push({
            marketCode: `FH_GOALS_U${codeSuf}`,
            optionType: 'first_half_goals',
            marketCategory: 'half_time',
            marketName: `1st Half Under ${fhLine} Goals`,
            selection: `1st half under ${fhLine} goals`,
            line: fhLine,
            period: 'FIRST_HALF',
            settlementRule: `Goals scored in 1st half < ${fhLine}.`,
            rawProb: fh.under,
            marketOdds: undefined,
            plainEnglishReason: `Model expects ${h1SharePct} percent of goals in the 1st half in this league (${(fh.under * 100).toFixed(1)}% Under ${fhLine}).`,
          });
        }
      });

      list.push({
        marketCode: '2H_RESULT_HOME',
        optionType: 'second_half_result',
        marketCategory: 'half_time',
        marketName: '2nd Half Result',
        selection: `2nd half: ${home} win`,
        period: 'SECOND_HALF',
        settlementRule: `${home} scores more goals than ${away} in 2nd half.`,
        rawProb: matrix.secondHalfResult.homeWin,
        marketOdds: undefined,
        plainEnglishReason: `Model expects ${h2SharePct} percent of goals in the 2nd half in this league (${(matrix.secondHalfResult.homeWin * 100).toFixed(1)}% ${home} 2H win).`,
      });
      list.push({
        marketCode: '2H_RESULT_DRAW',
        optionType: 'second_half_result',
        marketCategory: 'half_time',
        marketName: '2nd Half Result',
        selection: '2nd half: Draw',
        period: 'SECOND_HALF',
        settlementRule: 'Equal goals scored by both teams in 2nd half.',
        rawProb: matrix.secondHalfResult.draw,
        marketOdds: undefined,
        plainEnglishReason: `Model expects ${h2SharePct} percent of goals in the 2nd half in this league (${(matrix.secondHalfResult.draw * 100).toFixed(1)}% 2H draw).`,
      });
      list.push({
        marketCode: '2H_RESULT_AWAY',
        optionType: 'second_half_result',
        marketCategory: 'half_time',
        marketName: '2nd Half Result',
        selection: `2nd half: ${away} win`,
        period: 'SECOND_HALF',
        settlementRule: `${away} scores more goals than ${home} in 2nd half.`,
        rawProb: matrix.secondHalfResult.awayWin,
        marketOdds: undefined,
        plainEnglishReason: `Model expects ${h2SharePct} percent of goals in the 2nd half in this league (${(matrix.secondHalfResult.awayWin * 100).toFixed(1)}% ${away} 2H win).`,
      });
      const p2h1x = matrix.secondHalfResult.homeWin + matrix.secondHalfResult.draw;
      const p2hx2 = matrix.secondHalfResult.awayWin + matrix.secondHalfResult.draw;
      list.push({
        marketCode: '2H_DC_1X',
        optionType: 'second_half_result',
        marketCategory: 'half_time',
        marketName: '2nd Half Double Chance',
        selection: `2nd half: ${home} or draw`,
        period: 'SECOND_HALF',
        settlementRule: `${home} scores at least as many goals as ${away} in 2nd half.`,
        rawProb: p2h1x,
        marketOdds: undefined,
        plainEnglishReason: `Model expects ${h2SharePct} percent of goals in the 2nd half in this league (${(p2h1x * 100).toFixed(1)}% ${home} win or draw in 2H).`,
      });
      list.push({
        marketCode: '2H_DC_X2',
        optionType: 'second_half_result',
        marketCategory: 'half_time',
        marketName: '2nd Half Double Chance',
        selection: `2nd half: ${away} or draw`,
        period: 'SECOND_HALF',
        settlementRule: `${away} scores at least as many goals as ${home} in 2nd half.`,
        rawProb: p2hx2,
        marketOdds: undefined,
        plainEnglishReason: `Model expects ${h2SharePct} percent of goals in the 2nd half in this league (${(p2hx2 * 100).toFixed(1)}% ${away} win or draw in 2H).`,
      });
      const p2h12 = matrix.secondHalfResult.homeWin + matrix.secondHalfResult.awayWin;
      list.push({
        marketCode: '2H_DC_12',
        optionType: 'second_half_result',
        marketCategory: 'half_time',
        marketName: '2nd Half Double Chance',
        selection: `2nd half: ${home} or ${away}`,
        period: 'SECOND_HALF',
        settlementRule: '2nd half does not end level on 2nd half goals.',
        rawProb: p2h12,
        marketOdds: undefined,
        plainEnglishReason: `Model expects ${h2SharePct} percent of goals in the 2nd half in this league (${(p2h12 * 100).toFixed(1)}% non draw 2H result, covering ${(matrix.secondHalfResult.homeWin * 100).toFixed(1)}% home and ${(matrix.secondHalfResult.awayWin * 100).toFixed(1)}% away).`,
      });

      // 10b. Goal in both halves (Yes / No) from half-split Poisson model
      const totalLambdaHalf = Math.max(0.05, lambda + mu);
      const lambdaH1 = totalLambdaHalf * h1Share;
      const lambdaH2 = totalLambdaHalf * (1 - h1Share);
      const pH1Goal = 1 - Math.exp(-lambdaH1);
      const pH2Goal = 1 - Math.exp(-lambdaH2);
      const pGibhYes = Math.max(0.001, Math.min(0.999, pH1Goal * pH2Goal));
      list.push({
        marketCode: 'GIBH_YES',
        optionType: 'first_half_goals',
        marketCategory: 'half_time',
        marketName: 'Goal in both halves',
        selection: 'Goal in both halves: Yes',
        period: 'FULL_TIME',
        settlementRule: 'At least 1 goal scored in the 1st half and at least 1 goal scored in the 2nd half.',
        rawProb: pGibhYes,
        marketOdds: undefined,
        plainEnglishReason: `Half split expects ${lambdaH1.toFixed(2)} goals in 1st half (${(pH1Goal * 100).toFixed(1)}% for 1+) and ${lambdaH2.toFixed(2)} in 2nd half (${(pH2Goal * 100).toFixed(1)}% for 1+), giving ${(pGibhYes * 100).toFixed(1)}% for a goal in both halves.`,
      });
      list.push({
        marketCode: 'GIBH_NO',
        optionType: 'first_half_goals',
        marketCategory: 'half_time',
        marketName: 'Goal in both halves',
        selection: 'Goal in both halves: No',
        period: 'FULL_TIME',
        settlementRule: 'At least one half ends with 0 goals scored.',
        rawProb: 1 - pGibhYes,
        marketOdds: undefined,
        plainEnglishReason: `Half split expects ${lambdaH1.toFixed(2)} goals in 1st half and ${lambdaH2.toFixed(2)} in 2nd half, giving ${((1 - pGibhYes) * 100).toFixed(1)}% chance of at least one goalless half.`,
      });

      // 10c. 1st half goal bounds (0, 1, 2, 3+, 1 to 2, 1 to 3, 2 to 3 total 1st-half goals)
      const pFh0 = poissonProb(lambdaH1, 0);
      const pFh1 = poissonProb(lambdaH1, 1);
      const pFh2 = poissonProb(lambdaH1, 2);
      const pFh3 = poissonProb(lambdaH1, 3);
      const pFh3Plus = Math.max(0.001, 1 - (pFh0 + pFh1 + pFh2));
      const fhBounds: { code: string; label: string; prob: number; rule: string }[] = [
        { code: 'FH_GB_0', label: '0 goals', prob: pFh0, rule: 'Exactly 0 goals scored in the 1st half.' },
        { code: 'FH_GB_1', label: '1 goal', prob: pFh1, rule: 'Exactly 1 goal scored in the 1st half.' },
        { code: 'FH_GB_2', label: '2 goals', prob: pFh2, rule: 'Exactly 2 goals scored in the 1st half.' },
        { code: 'FH_GB_3PLUS', label: '3+ goals', prob: pFh3Plus, rule: '3 or more goals scored in the 1st half.' },
        { code: 'FH_GB_1_2', label: '1 to 2 goals', prob: pFh1 + pFh2, rule: '1 or 2 total goals scored in the 1st half.' },
        { code: 'FH_GB_1_3', label: '1 to 3 goals', prob: pFh1 + pFh2 + pFh3, rule: '1, 2, or 3 total goals scored in the 1st half.' },
        { code: 'FH_GB_2_3', label: '2 to 3 goals', prob: pFh2 + pFh3, rule: '2 or 3 total goals scored in the 1st half.' },
      ];
      for (const b of fhBounds) {
        const clamped = Math.max(0.001, Math.min(0.999, b.prob));
        list.push({
          marketCode: b.code,
          optionType: 'first_half_goals',
          marketCategory: 'half_time',
          marketName: '1st half goal bounds',
          selection: `1st half goals: ${b.label}`,
          period: 'FIRST_HALF',
          settlementRule: b.rule,
          rawProb: clamped,
          marketOdds: undefined,
          plainEnglishReason: `Half split expects ${lambdaH1.toFixed(2)} goals in the 1st half (${h1SharePct}% league share), giving ${(clamped * 100).toFixed(1)}% for ${b.label}.`,
        });
      }
    }

    // 11. MULTI GOALS (Full match 12 ranges, Team Home/Away 4 ranges each, optional 1st Half 2 ranges)
    if (isMultiGoalsEnabled()) {
      if (isOptionTypeEnabled('multi_goals')) {
        const fullMatchBands: [number, number][] = [
          [1, 2], [1, 3], [1, 4], [1, 5],
          [2, 3], [2, 4], [2, 5], [2, 6],
          [3, 4], [3, 5], [3, 6], [4, 6],
        ];
        for (const [minG, maxG] of fullMatchBands) {
          const bandKey = `${minG}-${maxG}`;
          const rawP = matrix.multiGoals.fullMatch[bandKey] ?? 0;
          const span = maxG - minG + 1;
          list.push({
            marketCode: `MULTI_GOALS_${minG}_${maxG}`,
            optionType: 'multi_goals',
            marketCategory: 'multi_goals',
            marketName: 'Multi goals',
            selection: `Multi goals ${minG} to ${maxG}`,
            period: 'REGULAR_TIME',
            settlementRule: `Regular time 90m total goals between ${minG} and ${maxG} inclusive excluding extra time.`,
            rawProb: rawP,
            marketOdds: undefined,
            priceSource: 'model line - no market price',
            multiGoalsMeta: {
              scope: 'full_match',
              minGoals: minG,
              maxGoals: maxG,
              span,
              band: `${minG} to ${maxG}`,
              expectedTotalGoals: Number((lambda + mu).toFixed(2)),
            },
          });
        }
      }

      if (isOptionTypeEnabled('team_multi_goals')) {
        const teamBands: [number, number][] = [[0, 1], [1, 2], [1, 3], [2, 3]];
        for (const [minG, maxG] of teamBands) {
          const bandKey = `${minG}-${maxG}`;
          const span = maxG - minG + 1;
          list.push({
            marketCode: `TEAM_MULTI_GOALS_HOME_${minG}_${maxG}`,
            optionType: 'team_multi_goals',
            marketCategory: 'multi_goals',
            marketName: `${home} multi goals`,
            selection: `${home} multi goals ${minG} to ${maxG}`,
            period: 'REGULAR_TIME',
            settlementRule: `${home} 90m regular time goals between ${minG} and ${maxG} inclusive excluding extra time.`,
            rawProb: matrix.multiGoals.home[bandKey] ?? 0,
            marketOdds: undefined,
            priceSource: 'model line - no market price',
            multiGoalsMeta: {
              scope: 'home',
              minGoals: minG,
              maxGoals: maxG,
              span,
              band: `${minG} to ${maxG}`,
              expectedTotalGoals: Number(lambda.toFixed(2)),
            },
          });
          list.push({
            marketCode: `TEAM_MULTI_GOALS_AWAY_${minG}_${maxG}`,
            optionType: 'team_multi_goals',
            marketCategory: 'multi_goals',
            marketName: `${away} multi goals`,
            selection: `${away} multi goals ${minG} to ${maxG}`,
            period: 'REGULAR_TIME',
            settlementRule: `${away} 90m regular time goals between ${minG} and ${maxG} inclusive excluding extra time.`,
            rawProb: matrix.multiGoals.away[bandKey] ?? 0,
            marketOdds: undefined,
            priceSource: 'model line - no market price',
            multiGoalsMeta: {
              scope: 'away',
              minGoals: minG,
              maxGoals: maxG,
              span,
              band: `${minG} to ${maxG}`,
              expectedTotalGoals: Number(mu.toFixed(2)),
            },
          });
        }
      }

      const hasExplicitHalfSample =
        cap.hasHalfTimeGoals &&
        (context.halfTimeSampleCount === undefined || context.halfTimeSampleCount >= 6);
      if (isOptionTypeEnabled('first_half_multi_goals') && hasExplicitHalfSample) {
        const halfBands: [number, number][] = [[0, 1], [1, 2]];
        const leagueHalvesShare = getLeagueCalibratedConfig(context.competitionCode)?.halves?.firstHalfGoalShare ?? 0.439;
        const expectedFirstHalfGoals = Number(((lambda + mu) * leagueHalvesShare).toFixed(2));
        for (const [minG, maxG] of halfBands) {
          const bandKey = `${minG}-${maxG}`;
          const span = maxG - minG + 1;
          list.push({
            marketCode: `FH_MULTI_GOALS_${minG}_${maxG}`,
            optionType: 'first_half_multi_goals',
            marketCategory: 'multi_goals',
            marketName: '1st half multi goals',
            selection: `1st half multi goals ${minG} to ${maxG}`,
            period: 'FIRST_HALF',
            settlementRule: `First half goals between ${minG} and ${maxG} inclusive.`,
            rawProb: matrix.multiGoals.firstHalf[bandKey] ?? 0,
            marketOdds: undefined,
            priceSource: 'model line - no market price',
            multiGoalsMeta: {
              scope: 'first_half',
              minGoals: minG,
              maxGoals: maxG,
              span,
              band: `${minG} to ${maxG}`,
              expectedTotalGoals: expectedFirstHalfGoals,
            },
          });
        }
      }
    }

    // 12. GOAL RUNS (Speculative Experimental, probability only, no bookmaker odds or EV)
    if (isOptionTypeEnabled('goal_runs') && matrix.goalRuns) {
      const runSpecs: Array<{ k: 2 | 3; data: { yes: number; no: number; pHomeGoal: number; totalLambda: number } }> = [
        { k: 2, data: matrix.goalRuns.run2 },
        { k: 3, data: matrix.goalRuns.run3 },
      ];
      const assumptionNote = 'Assumes Poisson goal totals with constant team share and no in game score effects.';
      for (const spec of runSpecs) {
        list.push({
          marketCode: `GOAL_RUN_${spec.k}_YES`,
          optionType: 'goal_runs',
          marketCategory: 'goal_runs',
          marketName: `Any team scores ${spec.k} goals in a row`,
          selection: `Any team scores ${spec.k} goals in a row: Yes`,
          period: 'REGULAR_TIME',
          settlementRule: `Regular time 90m only. Wins if either team scores ${spec.k} or more consecutive unanswered goals.`,
          rawProb: spec.data.yes,
          marketOdds: undefined,
          priceSource: 'Probability only, no market price',
          goalRunsMeta: {
            streakLength: spec.k,
            outcome: 'YES',
            homeXg: Number(lambda.toFixed(2)),
            awayXg: Number(mu.toFixed(2)),
            totalXg: Number((lambda + mu).toFixed(2)),
            pHomeGoal: Number(spec.data.pHomeGoal.toFixed(4)),
            streakProb: Number(spec.data.yes.toFixed(4)),
            calibratedProb: Number(spec.data.yes.toFixed(4)),
            assumptionNote,
          },
        });
        list.push({
          marketCode: `GOAL_RUN_${spec.k}_NO`,
          optionType: 'goal_runs',
          marketCategory: 'goal_runs',
          marketName: `Any team scores ${spec.k} goals in a row`,
          selection: `Any team scores ${spec.k} goals in a row: No`,
          period: 'REGULAR_TIME',
          settlementRule: `Regular time 90m only. Wins if neither team scores ${spec.k} consecutive unanswered goals.`,
          rawProb: spec.data.no,
          marketOdds: undefined,
          priceSource: 'Probability only, no market price',
          goalRunsMeta: {
            streakLength: spec.k,
            outcome: 'NO',
            homeXg: Number(lambda.toFixed(2)),
            awayXg: Number(mu.toFixed(2)),
            totalXg: Number((lambda + mu).toFixed(2)),
            pHomeGoal: Number(spec.data.pHomeGoal.toFixed(4)),
            streakProb: Number(spec.data.yes.toFixed(4)),
            calibratedProb: Number(spec.data.no.toFixed(4)),
            assumptionNote,
          },
        });
      }
    }

    // Highest scoring half is kept (as Experimental) so the Markets page can show it; it is
    // blocked from picks by the isDisabledRecommendationMarket filters downstream.
    return list.filter(candidate => isHighestScoringHalfMarket(candidate) || !isDisabledRecommendationMarket(candidate));
  }
}
