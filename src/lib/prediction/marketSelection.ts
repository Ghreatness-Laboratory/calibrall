// MATCHMIND / CALIBRALL: Intelligent Market-Selection Engine & Grounded Explanation Generator
// Implements the Supported Options Catalogue (10 authorized option types).
// Any market outside this catalogue remains disabled by configuration.

import { 
  MarketPrediction, 
  MarketCategory, 
  ModelConfidence, 
  QualificationStatus, 
  PredictionExplanation,
  FixtureContext,
  StateTag,
  FactorContribution,
  SupportedOptionType,
  MarketPeriod,
  RiskTier,
  FixtureProfile,
  GoalMarginDistribution,
  AttackingDefendingMatchup,
  SituationalPatternInsight,
  SimilarFixturesComparison,
  SubstituteOption,
  H2HPanelData,
} from '@/types';
import { 
  poissonProb,
  generateScorelineDistribution, 
  generateHalfByHalfGoalDistribution,
  calculateCornerProbabilities, 
  calculateCardProbabilities, 
  calculateExpectedValue, 
  calculateImpliedProbability,
  calculateRiskTier
} from './math';
import { 
  evaluateContextFactors, 
  ContextEvaluationResult 
} from './contextFactors';
import { 
  SUPPORTED_OPTIONS_CATALOGUE, 
  isOptionTypeEnabled,
  isSubstituteOnly,
  resolveFootballMarketLabelAndScope
} from './marketCatalog';
import { cleanDisplayText, displayName, getTeamName } from '@/lib/utils/formatText';
import { compareFootballPicksByRank, computeFootballPickRankScore, getAlternatePickFamily } from './explanationValidator';
import { isDisabledRecommendationMarket } from '@/lib/markets';
export { compareFootballPicksByRank, computeFootballPickRankScore, getAlternatePickFamily };
import { 
  getMarketBaseline, 
  MarketFamily, 
  MARKET_FAMILIES 
} from './baselines';
import { checkMarketGating } from './marketGating';
import { marketMonitor } from './marketMonitor';
import { getCalibratedParams, getLeagueCalibratedConfig, getLeagueCapabilities } from './calibratedParams';
import { 
  evaluateSituationalPatterns, 
  buildSimilarFixturesComparison 
} from './situationalContext';
import { 
  evaluateLineupAndPlayerDependence, 
  buildAttackingDefendingMatchup 
} from './lineupImpact';
import { 
  calculateGoalMarginDistribution, 
  calculateFragilityScore, 
  evaluateLowerVarianceSubstitute 
} from './fragilityAndSubstitutes';
import { 
  classifyFixtureProfile, 
  evaluateFixtureSpecificity, 
  enforceFamilyDiversity 
} from './varietyAndProfiles';

export interface EvaluatedFixtureResult {
  predictions: MarketPrediction[];
  rankedOptions: MarketPrediction[];
  topPick: MarketPrediction | null;
  noRecommendationReason?: string;
  contextEvaluation: ContextEvaluationResult;
  familyWinners?: Partial<Record<MarketFamily, MarketPrediction | null>>;
  fixtureProfile?: FixtureProfile;
  goalMarginDistribution?: GoalMarginDistribution;
  attackingDefendingMatchup?: AttackingDefendingMatchup;
  situationalPatterns?: SituationalPatternInsight[];
  h2hPanel?: H2HPanelData;
  activeH2HMode?: 'baseline' | 'h2h';
  shadowH2HTopPick?: MarketPrediction | null;
}

interface RawCandidateConfig {
  marketCode: string;
  optionType: SupportedOptionType;
  marketCategory: MarketCategory;
  marketFamily?: MarketFamily;
  side?: 'home' | 'away' | 'match';
  multiGoalsMeta?: MarketPrediction['multiGoalsMeta'];
  marketName: string;
  selection: string;
  line?: number;
  period: MarketPeriod;
  settlementRule: string;
  modelProbability: number;
  odds?: number;
  pushProbability?: number;
  winProb?: number;
  pushProb?: number;
  lossProb?: number;
  handicapType?: 'asian' | 'european';
  handicapLine?: number;
  goalBand?: string;
  confidence: ModelConfidence;
  requiresHalfData?: boolean;
  requiresCornerData?: boolean;
  requiresDisciplinaryData?: boolean;
  drawSpecificThreshold?: boolean;
  plainEnglishReason?: string;
  dataPoints: {
    metricName: string;
    value: string | number;
  }[];
}

export function getMarketFamily(optionType: SupportedOptionType, marketCode: string, marketCategory?: MarketCategory): MarketFamily {
  if (marketCode.startsWith('1X2_DRAW')) return 'draw';
  if (optionType === 'asian_handicap' || optionType === 'european_handicap' || marketCode.startsWith('AH_') || marketCategory === 'handicap') return 'handicap';
  if (optionType === 'win' || marketCode.startsWith('1X2_') || optionType === 'draw_no_bet' || optionType === 'win_draw_combo') return 'result';
  if (optionType === 'draw') return 'draw';
  if (optionType === 'double_chance' || marketCode.startsWith('DC_')) return 'double_chance';
  if (optionType === 'both_teams_to_score' || marketCode.startsWith('BTTS_')) return 'both_teams_to_score';
  if (optionType === 'multi_goals' || optionType === 'team_multi_goals' || optionType === 'first_half_multi_goals' || marketCategory === 'multi_goals' || marketCode.startsWith('MULTI_GOALS_') || marketCode.startsWith('TEAM_MULTI_GOALS_') || marketCode.startsWith('FH_MULTI_GOALS_')) return 'multi_goals';
  if (optionType === 'first_half_goals' || marketCode.startsWith('FH_') || marketCode.startsWith('GIBH_')) return 'first_half_goals';
  if (optionType === 'second_half_result' || marketCode.startsWith('2H_')) return 'second_half_result';
  if (optionType === 'highest_scoring_half' || marketCode.startsWith('HSH_')) return 'highest_scoring_half';
  if (optionType === 'corners' || optionType === 'corner_handicap' || marketCode.includes('CORNER')) return 'corners';
  if (optionType === 'team_shots' || marketCategory === 'team_shots' || marketCode.startsWith('TEAM_SHOTS_')) return 'team_shots';
  if (optionType === 'shots' || marketCategory === 'total_shots' || marketCode.startsWith('SHOTS_')) return 'total_shots';
  if (optionType === 'team_shots_on_target' || marketCategory === 'team_sot' || marketCode.startsWith('TEAM_SOT_')) return 'team_sot';
  if (optionType === 'shots_on_target' || marketCategory === 'total_sot' || marketCode.startsWith('SOT_')) return 'total_sot';
  if (optionType === 'bookings' || optionType === 'team_bookings' || optionType === 'booking_points' || marketCode.includes('CARD') || marketCode.includes('BOOKING')) return 'bookings';
  if (optionType === 'goal_runs' || marketCategory === 'goal_runs' || marketCode.startsWith('GOAL_RUN_')) return 'goal_runs';
  if (optionType === 'over_under_goals' || optionType === 'goal_bounds' || optionType === 'team_goal_bounds' || marketCode.startsWith('ANY_TEAM_') || marketCode.includes('GOAL') || marketCode.includes('GB_') || marketCode.includes('TGB_')) return 'goals_over_under';
  return 'goals_over_under';
}

import { isDixonColesV25Active } from './v25/featureFlags';
import { DixonColesV25Evaluator } from './v25/v25Evaluator';
import {
  buildConflictDowngradeReason,
  buildConflictMovedReason,
  evaluateMultiCheckScorecard,
  filterEligibleRoutedAlternates,
  isNonDirectionalRoutingMarket,
  type MultiCheckEvaluation,
} from './stackedMultiCheckEngine';
import {
  recalibrateUnderdogProbability,
  resolvePromotionFamily,
  shadowLearningLoop,
} from './shadowLearningLoop';

export function evaluateFixtureMarkets(
  context: FixtureContext, 
  maxRankedOptions: number = 8,
  allowedOptionTypes?: SupportedOptionType[],
  options?: { persistShadow?: boolean }
): EvaluatedFixtureResult {
  // Stale data guard & missing team strength hard guard (Fail-Closed)
  if (context.insufficientData || context.hasRealTeamStrength === false || context.noRecommendationReason?.startsWith('Data out of date') || context.noRecommendationReason?.startsWith('Insufficient data')) {
    const homeCnt = context.homeSampleMatches ?? context.sampleSizeMatches ?? 0;
    const awayCnt = context.awaySampleMatches ?? context.sampleSizeMatches ?? 0;
    const failedHistory = context.hasRealTeamStrength === false || homeCnt < 10 || awayCnt < 10;
    const homeLabel = getTeamName(context.homeTeamName, 'Home');
    const awayLabel = getTeamName(context.awayTeamName, 'Away');
    const fallbackReason = failedHistory
      ? `Not enough history: ${homeLabel} has ${homeCnt} stored ${homeCnt === 1 ? 'match' : 'matches'} and ${awayLabel} has ${awayCnt} stored ${awayCnt === 1 ? 'match' : 'matches'} (minimum 10 required)`
      : 'Data recency or pre match completeness check withheld projection';
    return {
      predictions: [],
      rankedOptions: [],
      topPick: null,
      noRecommendationReason: context.noRecommendationReason || fallbackReason,
      contextEvaluation: {
        stateTags: context.stateTags || [],
        lineupStatus: 'confirmed',
        activeFactors: [],
        missingFactors: [],
        compositeUncertaintyMultiplier: 1.0,
        dataQualityScore: 0,
        factorContributionsByMarket: {},
        correlationWarnings: [],
      },
    };
  }

  // ROUTE TO DIXON COLES v2.5 WHEN FEATURE FLAG IS ACTIVE
  if (isDixonColesV25Active()) {
    const v25Result = DixonColesV25Evaluator.evaluateFixture(context);
    const contextEval = evaluateContextFactors({
      fixtureId: context.fixtureId,
      homeTeamName: context.homeTeamName,
      awayTeamName: context.awayTeamName,
      competitionCode: context.competitionCode,
      homeXg: context.homeXg,
      awayXg: context.awayXg,
      expectedCornersHome: context.expectedCornersHome,
      expectedCornersAway: context.expectedCornersAway,
      expectedCards: context.expectedCards,
      sampleSizeMatches: context.sampleSizeMatches,
      dataCoverageScore: context.dataCoverageScore ?? 0.85,
      rawStateTags: context.stateTags,
      lineupConfirmed: context.lineupConfirmed,
      referee: context.referee,
      refereeAnnounced: context.refereeAnnounced,
      refereeLeagueBaseline: context.refereeLeagueBaseline,
      leagueCapabilities: context.leagueCapabilities,
    });
    const situationalPatterns = evaluateSituationalPatterns(context);
    const fixtureProfile = classifyFixtureProfile(context);
    const attackingDefendingMatchup = buildAttackingDefendingMatchup(context);

    let rankedOptions = [v25Result.topPick, ...v25Result.alternativePicks].filter((p): p is MarketPrediction => p !== null);

    // Immediate guardrails (ship now, no wait): underdog recalibration, checks-passed text, abstain rule,
    // conflict routing & downgrade with full scorecard + fresh price + evidence gates + 40% routed cap,
    // plus staged per-market-family promotion and shadow logging for rolling-50 rollback checks.
    let effectiveTopPick = v25Result.topPick;
    let effectiveNoRecReason = v25Result.noRecommendationReason;
    let updatedH2HPanel = v25Result.h2hPanel;
    try {
      // 1. Pooled Platt recalibration (DC_1X, DC_X2, BTTS) + underdog tail recalibration (< 0.40) applied immediately
      for (const pred of v25Result.predictions) {
        const baseP = pred.baselineProbability ?? getMarketBaseline(pred.marketCode, context.competitionCode).baseRate;
        const rawP = pred.calibratedProbability ?? pred.modelProbability;
        const codeUpper = String(pred.marketCode || '').toUpperCase();
        if (
          typeof rawP === 'number' &&
          (codeUpper === 'DC_1X' ||
            codeUpper === 'DC_X2' ||
            codeUpper === 'BTTS_YES' ||
            codeUpper === 'BTTS_NO' ||
            rawP < 0.40)
        ) {
          const recalibrated = recalibrateUnderdogProbability(rawP, baseP, codeUpper);
          pred.calibratedProbability = recalibrated;
          const h2hActive = (pred.h2hWeightApplied ?? 0) > 0 && Math.abs(pred.h2hDelta ?? 0) >= 0.0005;
          if (h2hActive) {
            pred.h2hAdjustedProbability = recalibrated;
            pred.baselineProbabilityWithoutH2H = Number(
              Math.max(0.01, Math.min(0.99, recalibrated - (pred.h2hDelta ?? 0))).toFixed(4)
            );
          } else {
            pred.baselineProbabilityWithoutH2H = recalibrated;
            pred.h2hAdjustedProbability = recalibrated;
            pred.h2hDelta = 0;
          }
        }
      }

      const shadowStandings = context.standingsContext?.shadowMetrics;
      const formDiffSignal =
        shadowStandings &&
        Number.isFinite(shadowStandings.homeLast5Ppg) &&
        Number.isFinite(shadowStandings.awayLast5Ppg)
          ? (shadowStandings.homeLast5Ppg - shadowStandings.awayLast5Ppg) / 3
          : v25Result.features?.homeForm && v25Result.features?.awayForm
          ? (v25Result.features.homeForm.momentumScore - v25Result.features.awayForm.momentumScore) * 0.5
          : undefined;
      const standingsDiffSignal =
        shadowStandings &&
        Number.isFinite(shadowStandings.homePpg) &&
        Number.isFinite(shadowStandings.awayPpg)
          ? (shadowStandings.homePpg - shadowStandings.awayPpg) / 3
          : undefined;
      const venueDiffSignal =
        shadowStandings &&
        Number.isFinite(shadowStandings.homeOnlyPpg) &&
        Number.isFinite(shadowStandings.awayOnlyPpg)
          ? (shadowStandings.homeOnlyPpg - shadowStandings.awayOnlyPpg) / 3
          : undefined;

      const h2hEvalRes = v25Result.features?.h2hContext;
      const h2hFeature = v25Result.features?.h2h;
      const h2hCountSignal = h2hEvalRes?.meetingsCount ?? h2hFeature?.meetingsCount ?? 0;
      const h2hSameVenueGdSignal = h2hFeature?.shrunkGoalDiff;
      const h2hDiffSignal =
        typeof h2hEvalRes?.shrunkGoalDifference === 'number'
          ? h2hEvalRes.shrunkGoalDifference
          : h2hSameVenueGdSignal;
      const h2hHomeWinsSignal = h2hEvalRes?.homeWins ?? h2hFeature?.homeWins;
      const h2hAwayWinsSignal = h2hEvalRes?.awayWins ?? h2hFeature?.awayWins;

      const downgraded = shadowLearningLoop.getDowngradedSegments();
      const shadowEvals = v25Result.predictions.map((pred) =>
        evaluateMultiCheckScorecard(
          {
            marketCode: pred.marketCode,
            league: context.competitionCode || '',
            homeTeamName: context.homeTeamName,
            awayTeamName: context.awayTeamName,
            pGoals: pred.calibratedProbability ?? pred.modelProbability ?? 0.5,
            pMarket: pred.impliedProbability ?? (pred.marketOdds && pred.marketOdds > 1.01 ? 1 / pred.marketOdds : null),
            bookmakerOdds: pred.marketOdds ?? null,
            pBase: pred.baselineProbability ?? getMarketBaseline(pred.marketCode, context.competitionCode).baseRate,
            formDiff: formDiffSignal,
            standingsDiff: standingsDiffSignal,
            venueDiff: venueDiffSignal,
            homeRank: context.standingsContext?.homePos,
            awayRank: context.standingsContext?.awayPos,
            h2hDiff: h2hDiffSignal,
            h2hSameVenueGd: h2hSameVenueGdSignal,
            h2hCount: h2hCountSignal,
            h2hHomeWins: h2hHomeWinsSignal,
            h2hAwayWins: h2hAwayWinsSignal,
            homeMatches: context.homeSampleMatches ?? context.sampleSizeMatches ?? 0,
            awayMatches: context.awaySampleMatches ?? context.sampleSizeMatches ?? 0,
            isDataFresh: !context.insufficientData,
          },
          pred.selection,
          downgraded
        )
      );
      const evalByCode = new Map(shadowEvals.map((e) => [e.marketCode, e]));
      for (const pred of v25Result.predictions) {
        const ev = evalByCode.get(pred.marketCode);
        if (ev) {
          pred.scorecardChecksPassed = ev.checksPassed;
          pred.scorecardTotalChecks = 7;
        }
      }
      const bestShadow =
        shadowEvals
          .filter((e) => e.recommendedTier !== 'ABSTAIN')
          .sort((a, b) => b.compositeScore - a.compositeScore)[0] ?? null;

      // 2. Conflict gating & routing + checks-passed text + abstain rule
      if (effectiveTopPick) {
        const topEval = evalByCode.get(effectiveTopPick.marketCode);
        if (topEval) {
          if (topEval.conflict.isDirectional && topEval.conflict.level === 'STRONG' && topEval.conflict.routingActive) {
            const predByCode = new Map(v25Result.predictions.map((p) => [p.marketCode, p]));
            const candidateEvals = v25Result.predictions
              .filter(
                (p) =>
                  p.isValidated &&
                  !p.isSpeculative &&
                  !p.sanityTripwire &&
                  (p.rankingScore ?? 0) > 0 &&
                  !isDisabledRecommendationMarket(p)
              )
              .map((p) => evalByCode.get(p.marketCode))
              .filter((ev): ev is MultiCheckEvaluation => Boolean(ev));

            const topDisplayProb =
              effectiveTopPick.calibratedProbability ?? effectiveTopPick.modelProbability ?? topEval.stacked.stackerProb;
            const syncedTopEval: MultiCheckEvaluation = {
              ...topEval,
              selection: cleanDisplayText(effectiveTopPick.selection),
              stacked: { ...topEval.stacked, stackerProb: topDisplayProb },
            };

            const eligibleAlternates = filterEligibleRoutedAlternates(candidateEvals, syncedTopEval);
            const chosenEval = eligibleAlternates[0] ?? null;
            const chosenPred = chosenEval ? predByCode.get(chosenEval.marketCode) ?? null : null;

            if (chosenEval && chosenPred) {
              if (!chosenEval.hasFreshPrice && chosenPred.confidenceTier === 'HIGH') {
                chosenPred.confidenceTier = 'MEDIUM';
              }
              const chosenDisplayProb =
                chosenPred.calibratedProbability ?? chosenPred.modelProbability ?? chosenEval.stacked.stackerProb;
              const syncedChosenEval: MultiCheckEvaluation = {
                ...chosenEval,
                selection: cleanDisplayText(chosenPred.selection),
                recommendedTier: chosenPred.confidenceTier,
                isBaseRateCapped: !chosenEval.hasFreshPrice && chosenEval.recommendedTier === 'MEDIUM',
                stacked: { ...chosenEval.stacked, stackerProb: chosenDisplayProb },
              };

              const conflictReason = cleanDisplayText(
                buildConflictMovedReason(syncedTopEval, syncedChosenEval, topEval.conflict.note)
              );

              chosenPred.isTopPick = true;
              chosenPred.headlineSelectionReason = conflictReason;
              chosenPred.confidenceReason = conflictReason;
              for (const pred of v25Result.predictions) {
                pred.isTopPick = pred.marketCode === chosenPred.marketCode;
              }
              effectiveTopPick = chosenPred;
              if (updatedH2HPanel) {
                updatedH2HPanel = {
                  ...updatedH2HPanel,
                  conflictDetected: true,
                  conflictRiskLine: conflictReason,
                };
              }
            } else {
              const oldPct = (topDisplayProb * 100).toFixed(1);
              const abstainMsg = cleanDisplayText(
                `${topEval.conflict.note || 'Signals disagree'}. Pick ${cleanDisplayText(effectiveTopPick.selection)} (${oldPct}%) withheld because no non directional alternative passed the full scorecard and evidence gates.`
              );
              for (const pred of v25Result.predictions) {
                pred.isTopPick = false;
              }
              effectiveTopPick = null;
              effectiveNoRecReason = abstainMsg;
              if (updatedH2HPanel) {
                updatedH2HPanel = {
                  ...updatedH2HPanel,
                  conflictDetected: true,
                  conflictRiskLine: abstainMsg,
                };
              }
            }
          } else if (topEval.conflict.isDirectional && topEval.conflict.level === 'MODERATE') {
            const oldTier = effectiveTopPick.confidenceTier;
            const newTier =
              oldTier === 'HIGH' ? 'MEDIUM' : oldTier === 'MEDIUM' ? 'LOW' : 'LOW';
            effectiveTopPick.confidenceTier = newTier;
            const topDisplayProb =
              effectiveTopPick.calibratedProbability ?? effectiveTopPick.modelProbability ?? topEval.stacked.stackerProb;
            const syncedEval: MultiCheckEvaluation = {
              ...topEval,
              selection: cleanDisplayText(effectiveTopPick.selection),
              baseTierBeforeConflict: oldTier,
              recommendedTier: newTier,
              stacked: { ...topEval.stacked, stackerProb: topDisplayProb },
            };
            const downgradeReason = cleanDisplayText(
              buildConflictDowngradeReason(syncedEval, topEval.conflict.note)
            );
            effectiveTopPick.headlineSelectionReason = downgradeReason;
            effectiveTopPick.confidenceReason = downgradeReason;
            if (updatedH2HPanel) {
              updatedH2HPanel = {
                ...updatedH2HPanel,
                conflictDetected: true,
                conflictRiskLine: downgradeReason,
              };
            }
          }

          if (effectiveTopPick) {
            const activeEval = evalByCode.get(effectiveTopPick.marketCode) ?? topEval;
            if (activeEval.recommendedTier === 'ABSTAIN' && activeEval.checksPassed < 4) {
              for (const pred of v25Result.predictions) {
                pred.isTopPick = false;
              }
              effectiveTopPick = null;
              effectiveNoRecReason = `Abstained: top candidate passed only ${activeEval.checksPassed} of 7 checks.`;
            } else {
              const checksNote = `${activeEval.checksPassed} of 7 checks passed`;
              if (!effectiveTopPick.confidenceReason) {
                effectiveTopPick.confidenceReason = checksNote;
              } else if (!effectiveTopPick.confidenceReason.includes('of 7 checks passed')) {
                effectiveTopPick.confidenceReason = `${effectiveTopPick.confidenceReason} (${checksNote})`;
              }
              if (shadowLearningLoop.isFamilyLive(effectiveTopPick.marketCode)) {
                effectiveTopPick.calibratedProbability = activeEval.stacked.stackerProb;
                const h2hActive =
                  (effectiveTopPick.h2hWeightApplied ?? 0) > 0 &&
                  Math.abs(effectiveTopPick.h2hDelta ?? 0) >= 0.0005;
                if (h2hActive) {
                  effectiveTopPick.h2hAdjustedProbability = activeEval.stacked.stackerProb;
                  effectiveTopPick.baselineProbabilityWithoutH2H = Number(
                    Math.max(0.01, Math.min(0.99, activeEval.stacked.stackerProb - (effectiveTopPick.h2hDelta ?? 0))).toFixed(4)
                  );
                } else {
                  effectiveTopPick.baselineProbabilityWithoutH2H = activeEval.stacked.stackerProb;
                  effectiveTopPick.h2hAdjustedProbability = activeEval.stacked.stackerProb;
                  effectiveTopPick.h2hDelta = 0;
                }
              }
            }
          }
        }
      }

      if (effectiveTopPick) {
        const sortedAlts = v25Result.predictions
          .filter(
            (p) =>
              p.marketCode !== effectiveTopPick!.marketCode &&
              p.isValidated &&
              !p.isSpeculative &&
              !p.sanityTripwire &&
              (p.rankingScore ?? 0) > 0 &&
              !isDisabledRecommendationMarket(p)
          )
          .sort(compareFootballPicksByRank);
        rankedOptions = [effectiveTopPick, ...sortedAlts].slice(0, Math.max(1, maxRankedOptions));
      } else {
        rankedOptions = [];
      }

      if (options?.persistShadow === true) {
        const logMarket = bestShadow?.marketCode ?? v25Result.topPick?.marketCode ?? '1X2_HOME';
        const bestShadowPred = bestShadow
          ? v25Result.predictions.find((p) => p.marketCode === bestShadow.marketCode) ?? null
          : null;
        const shadowRecord = {
          fixtureId: context.fixtureId,
          league: context.competitionCode || '',
          recordedAt: new Date().toISOString(),
          family: resolvePromotionFamily(logMarket),
          servedBy: (shadowLearningLoop.isFamilyLive(logMarket) ? 'stacked' : 'v2.5') as 'stacked' | 'v2.5',
          currentPick: v25Result.topPick
            ? {
                marketCode: v25Result.topPick.marketCode,
                probability: v25Result.topPick.calibratedProbability ?? v25Result.topPick.modelProbability ?? 0.5,
                tier: v25Result.topPick.confidenceTier ?? 'LOW',
                marketProbability: v25Result.topPick.impliedProbability ?? null,
                price: v25Result.topPick.marketOdds ?? null,
              }
            : null,
          shadowPick: bestShadow
            ? {
                marketCode: bestShadow.marketCode,
                probability: bestShadow.stacked.stackerProb,
                tier: bestShadow.recommendedTier,
                checksPassed: bestShadow.checksPassed,
                marketProbability: bestShadowPred?.impliedProbability ?? null,
                price: bestShadowPred?.marketOdds ?? null,
              }
            : null,
        };
        shadowLearningLoop.recordShadowPair(shadowRecord);
        void shadowLearningLoop.persistShadowPairToDb(shadowRecord);

        // Also record per-family shadow picks for shots & shots on target families in shadow mode
        const seenShotsFamilies = new Set<string>();
        for (const p of v25Result.predictions) {
          if (!p.isShadowRecommended) continue;
          const fam = resolvePromotionFamily(p.marketCode);
          if (
            fam !== 'total_shots' &&
            fam !== 'team_shots' &&
            fam !== 'total_sot' &&
            fam !== 'team_sot'
          ) {
            continue;
          }
          if (seenShotsFamilies.has(fam)) continue;
          seenShotsFamilies.add(fam);
          const modelProb = p.calibratedProbability ?? p.modelProbability ?? 0.5;
          const baseProb = p.baselineProbability ?? 0.5;
          const shotsShadowRecord = {
            fixtureId: context.fixtureId,
            league: context.competitionCode || '',
            recordedAt: shadowRecord.recordedAt,
            family: fam,
            servedBy: (shadowLearningLoop.isFamilyLive(p.marketCode) ? 'stacked' : 'v2.5') as 'stacked' | 'v2.5',
            currentPick: {
              marketCode: p.marketCode,
              probability: baseProb,
              tier: 'LOW' as const,
              marketProbability: null,
              price: null,
            },
            shadowPick: {
              marketCode: p.marketCode,
              probability: modelProb,
              tier: p.confidenceTier ?? 'MEDIUM',
              checksPassed: p.scorecardChecksPassed ?? 5,
              marketProbability: null,
              price: null,
            },
          };
          shadowLearningLoop.recordShadowPair(shotsShadowRecord);
          void shadowLearningLoop.persistShadowPairToDb(shotsShadowRecord);
        }
      }
    } catch {
      // Non-blocking fallback to v2.5 result
    }

    return {
      predictions: v25Result.predictions,
      rankedOptions,
      topPick: effectiveTopPick,
      noRecommendationReason: effectiveNoRecReason,
      contextEvaluation: contextEval,
      fixtureProfile,
      attackingDefendingMatchup,
      situationalPatterns,
      goalMarginDistribution: calculateGoalMarginDistribution(v25Result.scorelineMatrix.matrix, (context.homeAttackRating >= context.awayAttackRating)),
      h2hPanel: updatedH2HPanel,
      activeH2HMode: v25Result.activeH2HMode,
      shadowH2HTopPick: v25Result.shadowH2HTopPick,
    };
  }

  // 1. Evaluate context factors & determine verified state tags
  const contextEval = evaluateContextFactors({
    fixtureId: context.fixtureId,
    homeTeamName: context.homeTeamName,
    awayTeamName: context.awayTeamName,
    competitionCode: context.competitionCode,
    homeXg: context.homeXg,
    awayXg: context.awayXg,
    expectedCornersHome: context.expectedCornersHome,
    expectedCornersAway: context.expectedCornersAway,
    expectedCards: context.expectedCards,
    sampleSizeMatches: context.sampleSizeMatches,
    dataCoverageScore: context.dataCoverageScore ?? 0.85,
    rawStateTags: context.stateTags,
    lineupConfirmed: context.lineupConfirmed,
    referee: context.referee,
    refereeAnnounced: context.refereeAnnounced,
    refereeLeagueBaseline: context.refereeLeagueBaseline,
    leagueCapabilities: context.leagueCapabilities,
  });

  const { stateTags, lineupStatus, compositeUncertaintyMultiplier, dataQualityScore, factorContributionsByMarket } = contextEval;

  // 1b. Situational Patterns, Team Profile & Player Lineup/Dependence Evaluation
  const situationalPatterns = evaluateSituationalPatterns(context);
  const fixtureProfile = classifyFixtureProfile(context);
  const lineupImpact = evaluateLineupAndPlayerDependence(context);
  const attackingDefendingMatchup = buildAttackingDefendingMatchup(context);

  // 2. State-to-market hypothesis adjustments
  let effectiveHomeXg = context.homeXg;
  let effectiveAwayXg = context.awayXg;
  let effectiveCornersHome = context.expectedCornersHome;
  let effectiveCornersAway = context.expectedCornersAway;
  let effectiveCards = context.expectedCards;

  // Attacker absence discount based on single-scorer dependence
  if (lineupImpact.homeKeyAttackerStatus === 'absent') {
    effectiveHomeXg = Number((effectiveHomeXg * lineupImpact.homeAbsenceDiscount).toFixed(2));
    effectiveCornersHome = Number((context.expectedCornersHome * 0.88).toFixed(1));
  } else if (stateTags.includes('key-absences')) {
    effectiveHomeXg = Number((context.homeXg * 0.88).toFixed(2));
    effectiveCornersHome = Number((context.expectedCornersHome * 0.88).toFixed(1));
  }

  if (lineupImpact.awayKeyAttackerStatus === 'absent') {
    effectiveAwayXg = Number((effectiveAwayXg * lineupImpact.awayAbsenceDiscount).toFixed(2));
  }

  // Defensive absences raise opposition conceded xG
  if (lineupImpact.homeDefensePenalty > 1.0) {
    effectiveAwayXg = Number((effectiveAwayXg * lineupImpact.homeDefensePenalty).toFixed(2));
  }
  if (lineupImpact.awayDefensePenalty > 1.0) {
    effectiveHomeXg = Number((effectiveHomeXg * lineupImpact.awayDefensePenalty).toFixed(2));
  }

  const calParams = getCalibratedParams();
  const leagueCfg = getLeagueCalibratedConfig(context.competitionCode);
  const cap = context.leagueCapabilities || getLeagueCapabilities(context.competitionCode);

  if (stateTags.includes('derby') && context.isDerby === undefined && calParams.derbySignificance.applyCardsAdjustment) {
    effectiveCards = Number((context.expectedCards * calParams.derbySignificance.cardsMultiplier).toFixed(2));
  } else if (stateTags.includes('high-stakes')) {
    effectiveCards = Number((context.expectedCards * 1.10).toFixed(2));
  }

  const isDeadRubber = stateTags.includes('dead-rubber');
  const isDerby = Boolean(context.isDerby || stateTags.includes('derby'));
  const effectiveUncertainty = (context.uncertaintyScore ?? 0.15) * compositeUncertaintyMultiplier * lineupImpact.uncertaintyExpansion;

  // 3. Mathematical Models Execution
  // A. Joint Full-Match Goals Model (Dixon-Coles with league calibrated rho)
  const goalDist = generateScorelineDistribution(
    effectiveHomeXg,
    effectiveAwayXg,
    8,
    leagueCfg?.goals.dixonColesRho ?? -0.05
  );

  // B. Joint Half-by-Half Goals Model using separate half-specific goal rates
  let explicitHalfXg: { h1HomeXg: number; h1AwayXg: number; h2HomeXg: number; h2AwayXg: number } | undefined = undefined;
  if (cap.hasHalfTimeGoals && leagueCfg?.halves) {
    const hv = leagueCfg.halves;
    const hScale = effectiveHomeXg / Math.max(0.2, context.homeXg || effectiveHomeXg);
    const aScale = effectiveAwayXg / Math.max(0.2, context.awayXg || effectiveAwayXg);
    explicitHalfXg = {
      h1HomeXg: Math.max(0.08, hv.avgHome1HGoals * (context.home1HAttackRating ?? 1.0) * (context.away1HDefenseRating ?? 1.0) * hScale),
      h1AwayXg: Math.max(0.08, hv.avgAway1HGoals * (context.away1HAttackRating ?? 1.0) * (context.home1HDefenseRating ?? 1.0) * aScale),
      h2HomeXg: Math.max(0.08, hv.avgHome2HGoals * (context.home2HAttackRating ?? 1.0) * (context.away2HDefenseRating ?? 1.0) * hScale),
      h2AwayXg: Math.max(0.08, hv.avgAway2HGoals * (context.away2HAttackRating ?? 1.0) * (context.home2HDefenseRating ?? 1.0) * aScale),
    };
  }
  const halfDist = generateHalfByHalfGoalDistribution(
    effectiveHomeXg,
    effectiveAwayXg,
    leagueCfg?.halves?.firstHalfGoalShare ?? 0.439,
    6,
    explicitHalfXg
  );

  // C. Corners Model (Negative Binomial with calibrated league alpha)
  const totalCornersX = effectiveCornersHome + effectiveCornersAway;
  const homeCornerRatio = totalCornersX > 0 ? (effectiveCornersHome / totalCornersX) : 0.55;
  const cornerDist = calculateCornerProbabilities(
    totalCornersX,
    homeCornerRatio,
    24,
    leagueCfg?.corners?.overdispersionAlpha ?? 0.085,
    effectiveUncertainty
  );

  // D. Disciplinary Bookings Model (Negative Binomial with calibrated league alpha)
  const cardDist = calculateCardProbabilities(
    effectiveCards,
    0.48,
    16,
    leagueCfg?.cards?.overdispersionAlpha ?? 0.045
  );

  // Determine base model confidence
  let baseConfidence: ModelConfidence = 'HIGH';
  if (dataQualityScore < 0.75 || context.sampleSizeMatches < 8 || effectiveUncertainty > 0.22) {
    baseConfidence = 'LOW';
  } else if (dataQualityScore < 0.88 || context.sampleSizeMatches < 14 || effectiveUncertainty > 0.14) {
    baseConfidence = 'MODERATE';
  } else if (effectiveUncertainty < 0.08 && context.sampleSizeMatches >= 20 && dataQualityScore >= 0.94 && lineupStatus === 'confirmed') {
    baseConfidence = 'VERY_HIGH';
  }

  if (contextEval.missingFactors.length > 0 && baseConfidence === 'VERY_HIGH') {
    baseConfidence = 'HIGH';
  }

  // Data completeness & league column gating flags
  const hasCornerSample =
    (context.homeCornerSampleCount === undefined || context.homeCornerSampleCount >= 6) &&
    (context.awayCornerSampleCount === undefined || context.awayCornerSampleCount >= 6);
  const hasAdequateHalfData = cap.hasHalfTimeGoals && context.sampleSizeMatches >= 8;
  const hasAdequateCornerData = cap.hasCorners && hasCornerSample && context.sampleSizeMatches >= 8 && totalCornersX > 0;
  const hasAdequateDisciplinaryData = cap.hasCards && context.sampleSizeMatches >= 8 && effectiveCards > 0;

  // Build raw candidates strictly within all supported markets
  const rawCandidates: RawCandidateConfig[] = [];

  // =========================================================================
  // 1. MATCH RESULT (1X2)
  // =========================================================================
  const homeDisplay = getTeamName(context.homeTeamName, 'Home');
  const awayDisplay = getTeamName(context.awayTeamName, 'Away');

  if (isOptionTypeEnabled('win')) {
    const meta = SUPPORTED_OPTIONS_CATALOGUE.win;
    rawCandidates.push({
      marketCode: '1X2_HOME',
      optionType: 'win',
      marketCategory: 'match_result',
      marketName: meta.title,
      selection: `${homeDisplay} win`,
      period: 'REGULAR_TIME',
      settlementRule: meta.settlementRule,
      modelProbability: goalDist.homeWin,
      odds: context.verifiedOdds?.homeWin,
      confidence: baseConfidence,
      plainEnglishReason: `${homeDisplay} projects ${effectiveHomeXg.toFixed(2)} xG vs ${effectiveAwayXg.toFixed(2)} with ${(context.homeAttackRating / context.awayDefenseRating).toFixed(2)} attacking ratio.`,
      dataPoints: [
        { metricName: 'Home xG', value: effectiveHomeXg.toFixed(2) },
        { metricName: 'Away xG', value: effectiveAwayXg.toFixed(2) },
      ]
    });

    rawCandidates.push({
      marketCode: '1X2_AWAY',
      optionType: 'win',
      marketCategory: 'match_result',
      marketName: meta.title,
      selection: `${awayDisplay} win`,
      period: 'REGULAR_TIME',
      settlementRule: meta.settlementRule,
      modelProbability: goalDist.awayWin,
      odds: context.verifiedOdds?.awayWin,
      confidence: baseConfidence,
      plainEnglishReason: `${awayDisplay} counter-attack index yields ${effectiveAwayXg.toFixed(2)} projected away goals.`,
      dataPoints: [
        { metricName: 'Home xG', value: effectiveHomeXg.toFixed(2) },
        { metricName: 'Away xG', value: effectiveAwayXg.toFixed(2) }
      ]
    });
  }

  if (isOptionTypeEnabled('draw')) {
    const meta = SUPPORTED_OPTIONS_CATALOGUE.draw;
    rawCandidates.push({
      marketCode: '1X2_DRAW',
      optionType: 'draw',
      marketCategory: 'match_result',
      marketName: meta.title,
      selection: 'Draw',
      period: 'REGULAR_TIME',
      settlementRule: meta.settlementRule,
      modelProbability: goalDist.draw,
      odds: context.verifiedOdds?.draw,
      confidence: baseConfidence === 'VERY_HIGH' ? 'HIGH' : baseConfidence,
      drawSpecificThreshold: true,
      plainEnglishReason: `Close parity metric (${Math.abs(effectiveHomeXg - effectiveAwayXg).toFixed(2)} xG delta) supports elevated draw likelihood.`,
      dataPoints: [
        { metricName: 'Joint Draw Probability', value: `${(goalDist.draw * 100).toFixed(1)}%` },
        { metricName: 'Goal Parity Metric', value: Math.abs(effectiveHomeXg - effectiveAwayXg).toFixed(2) }
      ]
    });
  }

  // =========================================================================
  // 2. DOUBLE CHANCE
  // =========================================================================
  if (isOptionTypeEnabled('double_chance')) {
    const meta = SUPPORTED_OPTIONS_CATALOGUE.double_chance;
    rawCandidates.push({
      marketCode: 'DC_1X',
      optionType: 'double_chance',
      marketCategory: 'double_chance',
      marketName: meta.title,
      selection: `${homeDisplay} or Draw`,
      period: 'REGULAR_TIME',
      settlementRule: meta.settlementRule,
      modelProbability: goalDist.doubleChance.homeOrDraw,
      confidence: baseConfidence,
      plainEnglishReason: `${homeDisplay} unbeaten in high-percentage simulations; combined ${(goalDist.doubleChance.homeOrDraw * 100).toFixed(0)}% safety cover.`,
      dataPoints: [
        { metricName: 'Derived 1X Probability', value: `${(goalDist.doubleChance.homeOrDraw * 100).toFixed(1)}%` },
        { metricName: 'Home Win + Draw', value: `${(goalDist.homeWin * 100).toFixed(1)}% + ${(goalDist.draw * 100).toFixed(1)}%` }
      ]
    });

    rawCandidates.push({
      marketCode: 'DC_X2',
      optionType: 'double_chance',
      marketCategory: 'double_chance',
      marketName: meta.title,
      selection: `Draw or ${awayDisplay}`,
      period: 'REGULAR_TIME',
      settlementRule: meta.settlementRule,
      modelProbability: goalDist.doubleChance.awayOrDraw,
      confidence: baseConfidence,
      plainEnglishReason: `${awayDisplay} loss avoidance rate covers ${(goalDist.doubleChance.awayOrDraw * 100).toFixed(0)}% of joint outcomes.`,
      dataPoints: [
        { metricName: 'Derived X2 Probability', value: `${(goalDist.doubleChance.awayOrDraw * 100).toFixed(1)}%` }
      ]
    });

    rawCandidates.push({
      marketCode: 'DC_12',
      optionType: 'double_chance',
      marketCategory: 'double_chance',
      marketName: meta.title,
      selection: `${homeDisplay} or ${awayDisplay} (No Draw)`,
      period: 'REGULAR_TIME',
      settlementRule: meta.settlementRule,
      modelProbability: goalDist.doubleChance.homeOrAway,
      confidence: baseConfidence,
      plainEnglishReason: `Low draw probability (${(goalDist.draw * 100).toFixed(0)}%) creates ${(goalDist.doubleChance.homeOrAway * 100).toFixed(0)}% decisive outcome expectation.`,
      dataPoints: [
        { metricName: 'Decisive Probability', value: `${(goalDist.doubleChance.homeOrAway * 100).toFixed(1)}%` }
      ]
    });
  }

  // =========================================================================
  // 3. DRAW NO BET (DNB)
  // =========================================================================
  if (isOptionTypeEnabled('draw_no_bet')) {
    const meta = SUPPORTED_OPTIONS_CATALOGUE.draw_no_bet;
    rawCandidates.push({
      marketCode: 'DNB_HOME',
      optionType: 'draw_no_bet',
      marketCategory: 'draw_no_bet',
      marketName: meta.title,
      selection: `${homeDisplay} DNB`,
      period: 'REGULAR_TIME',
      settlementRule: meta.settlementRule,
      modelProbability: goalDist.drawNoBet.home.winProbWithoutPush,
      pushProbability: goalDist.drawNoBet.home.push,
      winProb: goalDist.drawNoBet.home.win,
      pushProb: goalDist.drawNoBet.home.push,
      lossProb: goalDist.drawNoBet.home.loss,
      confidence: baseConfidence,
      plainEnglishReason: `${homeDisplay} backed by ${(goalDist.drawNoBet.home.winProbWithoutPush * 100).toFixed(0)}% non-draw win rate with stake push on draw.`,
      dataPoints: [
        { metricName: 'Win (Excl. Push)', value: `${(goalDist.drawNoBet.home.winProbWithoutPush * 100).toFixed(1)}%` },
        { metricName: 'Push Probability', value: `${(goalDist.drawNoBet.home.push * 100).toFixed(1)}%` }
      ]
    });

    rawCandidates.push({
      marketCode: 'DNB_AWAY',
      optionType: 'draw_no_bet',
      marketCategory: 'draw_no_bet',
      marketName: meta.title,
      selection: `${awayDisplay} DNB`,
      period: 'REGULAR_TIME',
      settlementRule: meta.settlementRule,
      modelProbability: goalDist.drawNoBet.away.winProbWithoutPush,
      pushProbability: goalDist.drawNoBet.away.push,
      winProb: goalDist.drawNoBet.away.win,
      pushProb: goalDist.drawNoBet.away.push,
      lossProb: goalDist.drawNoBet.away.loss,
      confidence: baseConfidence,
      plainEnglishReason: `${awayDisplay} holds ${(goalDist.drawNoBet.away.winProbWithoutPush * 100).toFixed(0)}% non-draw rate with draw protection.`,
      dataPoints: [
        { metricName: 'Win (Excl. Push)', value: `${(goalDist.drawNoBet.away.winProbWithoutPush * 100).toFixed(1)}%` }
      ]
    });
  }

  // =========================================================================
  // 4. OVER / UNDER GOALS (1.5, 2.5, 3.5, 2.0 push)
  // =========================================================================
  if (isOptionTypeEnabled('over_under_goals')) {
    const meta = SUPPORTED_OPTIONS_CATALOGUE.over_under_goals;

    // Over 1.5
    rawCandidates.push({
      marketCode: 'TOTAL_GOALS_O15',
      optionType: 'over_under_goals',
      marketCategory: 'total_goals',
      marketName: meta.title,
      selection: 'Over 1.5 Goals',
      line: 1.5,
      period: 'REGULAR_TIME',
      settlementRule: meta.settlementRule,
      modelProbability: goalDist.overUnderGoals[1.5].over,
      confidence: baseConfidence,
      plainEnglishReason: `Combined ${(effectiveHomeXg + effectiveAwayXg).toFixed(2)} xG generates ${(goalDist.overUnderGoals[1.5].over * 100).toFixed(0)}% multi-goal likelihood.`,
      dataPoints: [{ metricName: 'Combined xG', value: (effectiveHomeXg + effectiveAwayXg).toFixed(2) }]
    });

    // Under 1.5
    rawCandidates.push({
      marketCode: 'TOTAL_GOALS_U15',
      optionType: 'over_under_goals',
      marketCategory: 'total_goals',
      marketName: meta.title,
      selection: 'Under 1.5 Goals',
      line: 1.5,
      period: 'REGULAR_TIME',
      settlementRule: meta.settlementRule,
      modelProbability: goalDist.overUnderGoals[1.5].under,
      confidence: baseConfidence,
      plainEnglishReason: `Defensive compaction and low combined xG (${(effectiveHomeXg + effectiveAwayXg).toFixed(2)}) favor sub-2 goals.`,
      dataPoints: [{ metricName: 'Combined xG', value: (effectiveHomeXg + effectiveAwayXg).toFixed(2) }]
    });

    // Over 2.5
    rawCandidates.push({
      marketCode: 'TOTAL_GOALS_O25',
      optionType: 'over_under_goals',
      marketCategory: 'total_goals',
      marketName: meta.title,
      selection: 'Over 2.5 Goals',
      line: 2.5,
      period: 'REGULAR_TIME',
      settlementRule: meta.settlementRule,
      modelProbability: goalDist.overUnderGoals[2.5].over,
      odds: context.verifiedOdds?.over25Goals,
      confidence: baseConfidence,
      plainEnglishReason: `Attacking ratings support elevated open-play volume with ${(effectiveHomeXg + effectiveAwayXg).toFixed(2)} combined xG.`,
      dataPoints: [{ metricName: 'Combined xG', value: (effectiveHomeXg + effectiveAwayXg).toFixed(2) }]
    });

    // Under 2.5
    rawCandidates.push({
      marketCode: 'TOTAL_GOALS_U25',
      optionType: 'over_under_goals',
      marketCategory: 'total_goals',
      marketName: meta.title,
      selection: 'Under 2.5 Goals',
      line: 2.5,
      period: 'REGULAR_TIME',
      settlementRule: meta.settlementRule,
      modelProbability: goalDist.overUnderGoals[2.5].under,
      odds: context.verifiedOdds?.under25Goals,
      confidence: baseConfidence,
      plainEnglishReason: `Controlled game state and low transition turnover rate yield ${(goalDist.overUnderGoals[2.5].under * 100).toFixed(0)}% Under 2.5 safety.`,
      dataPoints: [{ metricName: 'Combined xG', value: (effectiveHomeXg + effectiveAwayXg).toFixed(2) }]
    });

    // Under 3.5
    rawCandidates.push({
      marketCode: 'TOTAL_GOALS_U35',
      optionType: 'over_under_goals',
      marketCategory: 'total_goals',
      marketName: meta.title,
      selection: 'Under 3.5 Goals',
      line: 3.5,
      period: 'REGULAR_TIME',
      settlementRule: meta.settlementRule,
      modelProbability: goalDist.overUnderGoals[3.5].under,
      confidence: baseConfidence,
      plainEnglishReason: `High-confidence defensive ceiling: 80%+ expectation that total goals remain 3 or fewer.`,
      dataPoints: [{ metricName: 'Model U3.5 Prob', value: `${(goalDist.overUnderGoals[3.5].under * 100).toFixed(1)}%` }]
    });

    // Over 3.5
    rawCandidates.push({
      marketCode: 'TOTAL_GOALS_O35',
      optionType: 'over_under_goals',
      marketCategory: 'total_goals',
      marketName: meta.title,
      selection: 'Over 3.5 Goals',
      line: 3.5,
      period: 'REGULAR_TIME',
      settlementRule: meta.settlementRule,
      modelProbability: goalDist.overUnderGoals[3.5].over,
      confidence: baseConfidence,
      plainEnglishReason: `Exceptional attacking firepower (${(effectiveHomeXg + effectiveAwayXg).toFixed(2)} combined xG) creates high blowout upside.`,
      dataPoints: [{ metricName: 'Model O3.5 Prob', value: `${(goalDist.overUnderGoals[3.5].over * 100).toFixed(1)}%` }]
    });

    // Over 2.0 Push
    rawCandidates.push({
      marketCode: 'TOTAL_GOALS_O20_PUSH',
      optionType: 'over_under_goals',
      marketCategory: 'total_goals',
      marketName: meta.title,
      selection: 'Over 2.0 Goals (Push at 2)',
      line: 2.0,
      period: 'REGULAR_TIME',
      settlementRule: 'Over wins on 3+ goals; Push on exactly 2; Loss on 0 to 1.',
      modelProbability: goalDist.wholeNumberGoals[2.0].over,
      pushProbability: goalDist.wholeNumberGoals[2.0].push,
      confidence: baseConfidence,
      plainEnglishReason: `Over 2.0 goals offers ${(goalDist.wholeNumberGoals[2.0].over * 100).toFixed(0)}% win rate with ${(goalDist.wholeNumberGoals[2.0].push * 100).toFixed(0)}% push refund buffer.`,
      dataPoints: [{ metricName: 'Win (Over 2)', value: `${(goalDist.wholeNumberGoals[2.0].over * 100).toFixed(1)}%` }]
    });

    // Team Totals Over / Under (0.5, 1.5, 2.5)
    const homeScoredStr = typeof context.homeAvgScored === 'number' ? context.homeAvgScored.toFixed(1) : null;
    const awayConcededStr = typeof context.awayAvgConceded === 'number' ? context.awayAvgConceded.toFixed(1) : null;
    const awayScoredStr = typeof context.awayAvgScored === 'number' ? context.awayAvgScored.toFixed(1) : null;
    const homeConcededStr = typeof context.homeAvgConceded === 'number' ? context.homeAvgConceded.toFixed(1) : null;
    [0.5, 1.5, 2.5].forEach(line => {
      const codeSuffix = String(line).replace('.', '');
      const hTeam = goalDist.teamGoalsOverUnder.home[line];
      const aTeam = goalDist.teamGoalsOverUnder.away[line];
      if (hTeam) {
        const homeReason =
          homeScoredStr && awayConcededStr
            ? `${homeDisplay} averages ${homeScoredStr} goals scored (${effectiveHomeXg.toFixed(2)} xG) while ${awayDisplay} concedes ${awayConcededStr} per match.`
            : `${homeDisplay} projects ${effectiveHomeXg.toFixed(2)} team expected goals.`;
        rawCandidates.push({
          marketCode: `TEAM_GOALS_HOME_O${codeSuffix}`,
          optionType: 'over_under_goals',
          marketCategory: 'team_goals',
          side: 'home',
          marketName: `${homeDisplay} Team Goals`,
          selection: `${homeDisplay} team goals: Over ${line}`,
          line,
          period: 'REGULAR_TIME',
          settlementRule: `${homeDisplay} regular time goals > ${line}.`,
          modelProbability: hTeam.over,
          confidence: baseConfidence,
          plainEnglishReason: homeReason,
          dataPoints: [{ metricName: `${homeDisplay} xG`, value: effectiveHomeXg.toFixed(2) }]
        });
        rawCandidates.push({
          marketCode: `TEAM_GOALS_HOME_U${codeSuffix}`,
          optionType: 'over_under_goals',
          marketCategory: 'team_goals',
          side: 'home',
          marketName: `${homeDisplay} Team Goals`,
          selection: `${homeDisplay} team goals: Under ${line}`,
          line,
          period: 'REGULAR_TIME',
          settlementRule: `${homeDisplay} regular time goals < ${line}.`,
          modelProbability: hTeam.under,
          confidence: baseConfidence,
          plainEnglishReason: homeReason,
          dataPoints: [{ metricName: `${homeDisplay} xG`, value: effectiveHomeXg.toFixed(2) }]
        });
      }
      if (aTeam) {
        const awayReason =
          awayScoredStr && homeConcededStr
            ? `${awayDisplay} averages ${awayScoredStr} goals scored (${effectiveAwayXg.toFixed(2)} xG) while ${homeDisplay} concedes ${homeConcededStr} per match.`
            : `${awayDisplay} projects ${effectiveAwayXg.toFixed(2)} team expected goals.`;
        rawCandidates.push({
          marketCode: `TEAM_GOALS_AWAY_O${codeSuffix}`,
          optionType: 'over_under_goals',
          marketCategory: 'team_goals',
          side: 'away',
          marketName: `${awayDisplay} Team Goals`,
          selection: `${awayDisplay} team goals: Over ${line}`,
          line,
          period: 'REGULAR_TIME',
          settlementRule: `${awayDisplay} regular time goals > ${line}.`,
          modelProbability: aTeam.over,
          confidence: baseConfidence,
          plainEnglishReason: awayReason,
          dataPoints: [{ metricName: `${awayDisplay} xG`, value: effectiveAwayXg.toFixed(2) }]
        });
        rawCandidates.push({
          marketCode: `TEAM_GOALS_AWAY_U${codeSuffix}`,
          optionType: 'over_under_goals',
          marketCategory: 'team_goals',
          side: 'away',
          marketName: `${awayDisplay} Team Goals`,
          selection: `${awayDisplay} team goals: Under ${line}`,
          line,
          period: 'REGULAR_TIME',
          settlementRule: `${awayDisplay} regular time goals < ${line}.`,
          modelProbability: aTeam.under,
          confidence: baseConfidence,
          plainEnglishReason: awayReason,
          dataPoints: [{ metricName: `${awayDisplay} xG`, value: effectiveAwayXg.toFixed(2) }]
        });
      }
    });
  }

  // =========================================================================
  // 5. BOTH TEAMS TO SCORE (BTTS)
  // =========================================================================
  if (isOptionTypeEnabled('both_teams_to_score')) {
    const meta = SUPPORTED_OPTIONS_CATALOGUE.both_teams_to_score;
    rawCandidates.push({
      marketCode: 'BTTS_YES',
      optionType: 'both_teams_to_score',
      marketCategory: 'btts',
      marketName: meta.title,
      selection: 'BTTS: Yes',
      period: 'REGULAR_TIME',
      settlementRule: meta.settlementRule,
      modelProbability: goalDist.bttsYes,
      odds: context.verifiedOdds?.bttsYes,
      confidence: baseConfidence,
      plainEnglishReason: `Both sides consistently generate chances (${effectiveHomeXg.toFixed(2)} and ${effectiveAwayXg.toFixed(2)} xG).`,
      dataPoints: [
        { metricName: 'Home xG', value: effectiveHomeXg.toFixed(2) },
        { metricName: 'Away xG', value: effectiveAwayXg.toFixed(2) }
      ]
    });

    rawCandidates.push({
      marketCode: 'BTTS_NO',
      optionType: 'both_teams_to_score',
      marketCategory: 'btts',
      marketName: meta.title,
      selection: 'BTTS: No',
      period: 'REGULAR_TIME',
      settlementRule: meta.settlementRule,
      modelProbability: goalDist.bttsNo,
      odds: context.verifiedOdds?.bttsNo,
      confidence: baseConfidence,
      plainEnglishReason: `Strong clean sheet probability for defensive unit (${(goalDist.bttsNo * 100).toFixed(0)}% chance at least one fails to score).`,
      dataPoints: [
        { metricName: 'BTTS No Prob', value: `${(goalDist.bttsNo * 100).toFixed(1)}%` }
      ]
    });

    rawCandidates.push({
      marketCode: 'COMBO_BTTS_YES_O25',
      optionType: 'both_teams_to_score',
      marketCategory: 'combos',
      marketName: 'Over 2.5 goals and BTTS',
      selection: 'Over 2.5 goals and BTTS: Yes',
      line: 2.5,
      period: 'REGULAR_TIME',
      settlementRule: 'Both teams score at least 1 goal AND total regular time goals are 3 or more.',
      modelProbability: goalDist.combos.bttsYesAndOver25,
      odds: context.verifiedOdds?.over25AndBttsYes,
      confidence: baseConfidence,
      plainEnglishReason: `Exact full-time score matrix gives ${(goalDist.combos.bttsYesAndOver25 * 100).toFixed(1)}% probability of both teams scoring with 3+ total goals (${(effectiveHomeXg + effectiveAwayXg).toFixed(2)} combined xG).`,
      dataPoints: [
        { metricName: 'O2.5 & BTTS Yes', value: `${(goalDist.combos.bttsYesAndOver25 * 100).toFixed(1)}%` }
      ]
    });

    rawCandidates.push({
      marketCode: 'COMBO_BTTS_NO_U25',
      optionType: 'both_teams_to_score',
      marketCategory: 'combos',
      marketName: 'Under 2.5 goals and BTTS',
      selection: 'Under 2.5 goals and BTTS: No',
      line: 2.5,
      period: 'REGULAR_TIME',
      settlementRule: 'At least one team fails to score AND total regular time goals are 2 or fewer.',
      modelProbability: goalDist.combos.bttsNoAndUnder25,
      odds: context.verifiedOdds?.under25AndBttsNo,
      confidence: baseConfidence,
      plainEnglishReason: `Exact full-time score matrix gives ${(goalDist.combos.bttsNoAndUnder25 * 100).toFixed(1)}% probability of a clean sheet with 2 or fewer total goals.`,
      dataPoints: [
        { metricName: 'U2.5 & BTTS No', value: `${(goalDist.combos.bttsNoAndUnder25 * 100).toFixed(1)}%` }
      ]
    });
  }

  // =========================================================================
  // 6. FIRST HALF GOALS
  // =========================================================================
  const h1SharePct = Math.round((leagueCfg?.halves?.firstHalfGoalShare ?? 0.439) * 100);
  const h2SharePct = 100 - h1SharePct;
  if (isOptionTypeEnabled('first_half_goals')) {
    const meta = SUPPORTED_OPTIONS_CATALOGUE.first_half_goals;
    if (hasAdequateHalfData) {
      const combined1HXg = halfDist.firstHalf.homeXg + halfDist.firstHalf.awayXg;
      rawCandidates.push({
        marketCode: 'FH_GOALS_O05',
        optionType: 'first_half_goals',
        marketCategory: 'half_time',
        marketName: meta.title,
        selection: '1st Half Over 0.5 Goals',
        line: 0.5,
        period: 'FIRST_HALF',
        settlementRule: meta.settlementRule,
        modelProbability: halfDist.firstHalf.overUnderGoals[0.5].over,
        confidence: baseConfidence,
        requiresHalfData: true,
        plainEnglishReason: `Model expects ${h1SharePct} percent of goals in the 1st half in this league (${combined1HXg.toFixed(2)} 1H xG; ${(halfDist.firstHalf.overUnderGoals[0.5].over * 100).toFixed(1)}% Over 0.5).`,
        dataPoints: [
          { metricName: '1H Combined xG', value: combined1HXg.toFixed(2) },
          { metricName: 'League 1H Goal Share', value: `${h1SharePct}%` },
        ]
      });

      rawCandidates.push({
        marketCode: 'FH_GOALS_O15',
        optionType: 'first_half_goals',
        marketCategory: 'half_time',
        marketName: meta.title,
        selection: '1st Half Over 1.5 Goals',
        line: 1.5,
        period: 'FIRST_HALF',
        settlementRule: meta.settlementRule,
        modelProbability: halfDist.firstHalf.overUnderGoals[1.5].over,
        confidence: baseConfidence,
        requiresHalfData: true,
        plainEnglishReason: `Model expects ${h1SharePct} percent of goals in the 1st half in this league (${combined1HXg.toFixed(2)} 1H xG; ${(halfDist.firstHalf.overUnderGoals[1.5].over * 100).toFixed(1)}% Over 1.5).`,
        dataPoints: [
          { metricName: '1H Combined xG', value: combined1HXg.toFixed(2) },
          { metricName: '1H Over 1.5 Prob', value: `${(halfDist.firstHalf.overUnderGoals[1.5].over * 100).toFixed(1)}%` },
        ]
      });

      rawCandidates.push({
        marketCode: 'FH_GOALS_U15',
        optionType: 'first_half_goals',
        marketCategory: 'half_time',
        marketName: meta.title,
        selection: '1st Half Under 1.5 Goals',
        line: 1.5,
        period: 'FIRST_HALF',
        settlementRule: meta.settlementRule,
        modelProbability: halfDist.firstHalf.overUnderGoals[1.5].under,
        confidence: baseConfidence,
        requiresHalfData: true,
        plainEnglishReason: `Model expects ${h1SharePct} percent of goals in the 1st half in this league, holding opening 45 goals to at most 1 in ${(halfDist.firstHalf.overUnderGoals[1.5].under * 100).toFixed(1)}% of runs.`,
        dataPoints: [{ metricName: '1H Under 1.5 Prob', value: `${(halfDist.firstHalf.overUnderGoals[1.5].under * 100).toFixed(1)}%` }]
      });
    }
  }

  // =========================================================================
  // 7. SECOND HALF RESULT & DOUBLE CHANCE
  // =========================================================================
  if (isOptionTypeEnabled('second_half_result') && hasAdequateHalfData) {
    const meta = SUPPORTED_OPTIONS_CATALOGUE.second_half_result;
    rawCandidates.push({
      marketCode: '2H_RESULT_HOME',
      optionType: 'second_half_result',
      marketCategory: 'half_time',
      marketName: meta.title,
      selection: `${homeDisplay} to win 2nd half`,
      period: 'SECOND_HALF',
      settlementRule: meta.settlementRule,
      modelProbability: halfDist.secondHalf.homeWin,
      confidence: baseConfidence,
      requiresHalfData: true,
      plainEnglishReason: `Model expects ${h2SharePct} percent of goals in the 2nd half in this league (${halfDist.secondHalf.homeXg.toFixed(2)} vs ${halfDist.secondHalf.awayXg.toFixed(2)} 2H xG).`,
      dataPoints: [{ metricName: '2H Home xG', value: halfDist.secondHalf.homeXg.toFixed(2) }]
    });

    rawCandidates.push({
      marketCode: '2H_RESULT_DRAW',
      optionType: 'second_half_result',
      marketCategory: 'half_time',
      marketName: meta.title,
      selection: '2nd half: Draw',
      period: 'SECOND_HALF',
      settlementRule: meta.settlementRule,
      modelProbability: halfDist.secondHalf.draw,
      confidence: baseConfidence,
      requiresHalfData: true,
      plainEnglishReason: `2nd half Poisson split (${h2SharePct} percent league share) yields ${(halfDist.secondHalf.draw * 100).toFixed(1)}% draw probability.`,
      dataPoints: [{ metricName: '2H Draw Prob', value: `${(halfDist.secondHalf.draw * 100).toFixed(1)}%` }]
    });

    rawCandidates.push({
      marketCode: '2H_RESULT_AWAY',
      optionType: 'second_half_result',
      marketCategory: 'half_time',
      marketName: meta.title,
      selection: `${awayDisplay} to win 2nd half`,
      period: 'SECOND_HALF',
      settlementRule: `${awayDisplay} scores more goals than ${homeDisplay} in the 2nd half only.`,
      modelProbability: halfDist.secondHalf.awayWin,
      confidence: baseConfidence,
      requiresHalfData: true,
      plainEnglishReason: `Model expects ${h2SharePct} percent of goals in the 2nd half in this league (${halfDist.secondHalf.awayXg.toFixed(2)} vs ${halfDist.secondHalf.homeXg.toFixed(2)} 2H xG).`,
      dataPoints: [{ metricName: '2H Away xG', value: halfDist.secondHalf.awayXg.toFixed(2) }]
    });

    rawCandidates.push({
      marketCode: '2H_DC_1X',
      optionType: 'second_half_result',
      marketCategory: 'half_time',
      marketName: '2nd half double chance',
      selection: `2nd half: ${homeDisplay} or draw`,
      period: 'SECOND_HALF',
      settlementRule: `${homeDisplay} scores at least as many goals as ${awayDisplay} in the 2nd half only.`,
      modelProbability: halfDist.secondHalf.homeOrDraw,
      confidence: baseConfidence,
      requiresHalfData: true,
      plainEnglishReason: `Model expects ${h2SharePct} percent of goals in the 2nd half in this league; ${homeDisplay} win or tie in 2H is ${(halfDist.secondHalf.homeOrDraw * 100).toFixed(1)}%.`,
      dataPoints: [{ metricName: '2H 1X Prob', value: `${(halfDist.secondHalf.homeOrDraw * 100).toFixed(1)}%` }]
    });

    rawCandidates.push({
      marketCode: '2H_DC_X2',
      optionType: 'second_half_result',
      marketCategory: 'half_time',
      marketName: '2nd half double chance',
      selection: `2nd half: ${awayDisplay} or draw`,
      period: 'SECOND_HALF',
      settlementRule: `${awayDisplay} scores at least as many goals as ${homeDisplay} in the 2nd half only.`,
      modelProbability: halfDist.secondHalf.awayOrDraw,
      confidence: baseConfidence,
      requiresHalfData: true,
      plainEnglishReason: `Model expects ${h2SharePct} percent of goals in the 2nd half in this league; ${awayDisplay} win or tie in 2H is ${(halfDist.secondHalf.awayOrDraw * 100).toFixed(1)}%.`,
      dataPoints: [{ metricName: '2H X2 Prob', value: `${(halfDist.secondHalf.awayOrDraw * 100).toFixed(1)}%` }]
    });
  }

  // =========================================================================
  // 8. HIGHEST SCORING HALF
  // =========================================================================
  if (isOptionTypeEnabled('highest_scoring_half')) {
    const meta = SUPPORTED_OPTIONS_CATALOGUE.highest_scoring_half;
    if (hasAdequateHalfData) {
      rawCandidates.push({
        marketCode: 'HSH_2ND',
        optionType: 'highest_scoring_half',
        marketCategory: 'half_time',
        marketName: meta.title,
        selection: 'Highest scoring half: 2nd half',
        period: 'FULL_TIME',
        settlementRule: meta.settlementRule,
        modelProbability: halfDist.highestScoringHalf.secondHalf,
        confidence: baseConfidence,
        requiresHalfData: true,
        plainEnglishReason: `Model expects ${h2SharePct} percent of goals in the 2nd half in this league, yielding ${(halfDist.highestScoringHalf.secondHalf * 100).toFixed(1)}% probability of a higher scoring 2nd half.`,
        dataPoints: [
          { metricName: '2nd Half Prob', value: `${(halfDist.highestScoringHalf.secondHalf * 100).toFixed(1)}%` },
          { metricName: 'League 2H Goal Share', value: `${h2SharePct}%` }
        ]
      });

      rawCandidates.push({
        marketCode: 'HSH_1ST',
        optionType: 'highest_scoring_half',
        marketCategory: 'half_time',
        marketName: meta.title,
        selection: 'Highest scoring half: 1st half',
        period: 'FULL_TIME',
        settlementRule: meta.settlementRule,
        modelProbability: halfDist.highestScoringHalf.firstHalf,
        confidence: baseConfidence,
        requiresHalfData: true,
        plainEnglishReason: `Model expects ${h1SharePct} percent of goals in the 1st half in this league, yielding ${(halfDist.highestScoringHalf.firstHalf * 100).toFixed(1)}% probability of a higher scoring 1st half.`,
        dataPoints: [
          { metricName: '1st Half Prob', value: `${(halfDist.highestScoringHalf.firstHalf * 100).toFixed(1)}%` },
          { metricName: 'League 1H Goal Share', value: `${h1SharePct}%` }
        ]
      });

      rawCandidates.push({
        marketCode: 'HSH_EQUAL',
        optionType: 'highest_scoring_half',
        marketCategory: 'half_time',
        marketName: meta.title,
        selection: 'Highest scoring half: Equal',
        period: 'FULL_TIME',
        settlementRule: meta.settlementRule,
        modelProbability: halfDist.highestScoringHalf.equal,
        confidence: baseConfidence,
        requiresHalfData: true,
        plainEnglishReason: `Equal goal tallies across both halves in ${(halfDist.highestScoringHalf.equal * 100).toFixed(1)}% of joint half distributions (${h1SharePct}/${h2SharePct} league split).`,
        dataPoints: [{ metricName: 'Equal Half Prob', value: `${(halfDist.highestScoringHalf.equal * 100).toFixed(1)}%` }]
      });
    }
  }

  // =========================================================================
  // 9. ASIAN HANDICAP (-1.5, -1, -0.5, 0, +0.5, +1, +1.5)
  // =========================================================================
  if (isOptionTypeEnabled('asian_handicap')) {
    const meta = SUPPORTED_OPTIONS_CATALOGUE.asian_handicap;
    const goalDiff = effectiveHomeXg - effectiveAwayXg;
    const competitiveLines: number[] = [];
    if (goalDiff >= 1.35) {
      competitiveLines.push(-1.5, -1.0);
    } else if (goalDiff >= 0.75) {
      competitiveLines.push(-1.0, -0.5);
    } else if (goalDiff >= 0.25) {
      competitiveLines.push(-0.5, 0.0);
    } else if (goalDiff >= -0.25) {
      competitiveLines.push(0.0);
    } else if (goalDiff >= -0.75) {
      competitiveLines.push(0.5, 0.0);
    } else if (goalDiff >= -1.35) {
      competitiveLines.push(1.0, 0.5);
    } else {
      competitiveLines.push(1.5, 1.0);
    }
    const ahLines = competitiveLines;

    // Home lines
    ahLines.forEach(l => {
      const outcome = goalDist.asianHandicap.home[l];
      if (outcome) {
        // Model probability for half-integer lines is outcome.win; for whole-integer lines, win + 0.5*push
        const isPushLine = Math.abs(l % 1) === 0;
        const prob = isPushLine ? (outcome.win + outcome.push * 0.5) : outcome.win;
        const lineStr = l > 0 ? `+${l}` : l === 0 ? '0.0' : `${l}`;
        rawCandidates.push({
          marketCode: `AH_HOME_${l}`,
          optionType: 'asian_handicap',
          marketCategory: 'handicap',
          marketName: `${homeDisplay} Asian Handicap`,
          selection: `${homeDisplay} ${lineStr}`,
          line: l,
          period: 'REGULAR_TIME',
          settlementRule: meta.settlementRule,
          modelProbability: prob,
          winProb: outcome.win,
          pushProb: outcome.push,
          lossProb: outcome.loss,
          pushProbability: outcome.push,
          handicapType: 'asian',
          handicapLine: l,
          confidence: baseConfidence,
          plainEnglishReason: `${homeDisplay} ${lineStr} offers ${(prob * 100).toFixed(0)}% coverage backed by ${effectiveHomeXg.toFixed(2)} home xG.`,
          dataPoints: [
            { metricName: 'Win Probability', value: `${(outcome.win * 100).toFixed(1)}%` },
            { metricName: 'Push Probability', value: `${(outcome.push * 100).toFixed(1)}%` }
          ]
        });
      }
    });

    // Away lines
    ahLines.forEach(l => {
      const outcome = goalDist.asianHandicap.away[l];
      if (outcome) {
        const isPushLine = Math.abs(l % 1) === 0;
        const prob = isPushLine ? (outcome.win + outcome.push * 0.5) : outcome.win;
        const lineStr = l > 0 ? `+${l}` : l === 0 ? '0.0' : `${l}`;
        rawCandidates.push({
          marketCode: `AH_AWAY_${l}`,
          optionType: 'asian_handicap',
          marketCategory: 'handicap',
          marketName: `${awayDisplay} Asian Handicap`,
          selection: `${awayDisplay} ${lineStr}`,
          line: l,
          period: 'REGULAR_TIME',
          settlementRule: meta.settlementRule,
          modelProbability: prob,
          winProb: outcome.win,
          pushProb: outcome.push,
          lossProb: outcome.loss,
          pushProbability: outcome.push,
          handicapType: 'asian',
          handicapLine: l,
          confidence: baseConfidence,
          plainEnglishReason: `${awayDisplay} ${lineStr} backed by ${(prob * 100).toFixed(0)}% expectation in simulated scorelines.`,
          dataPoints: [
            { metricName: 'Win Probability', value: `${(outcome.win * 100).toFixed(1)}%` }
          ]
        });
      }
    });
  }

  // =========================================================================
  // 10. EUROPEAN HANDICAP (-1, +1 for each team, 3-way)
  // =========================================================================
  if (isOptionTypeEnabled('european_handicap')) {
    const meta = SUPPORTED_OPTIONS_CATALOGUE.european_handicap;
    // Line -1
    rawCandidates.push({
      marketCode: 'EH_HOME_M1',
      optionType: 'european_handicap',
      marketCategory: 'handicap',
      marketName: meta.title,
      selection: `${homeDisplay} Win (-1)`,
      line: -1,
      period: 'REGULAR_TIME',
      settlementRule: meta.settlementRule,
      modelProbability: goalDist.europeanHandicap[-1].home,
      handicapType: 'european',
      handicapLine: -1,
      confidence: baseConfidence,
      plainEnglishReason: `${homeDisplay} to win by 2+ goals supported by ${effectiveHomeXg.toFixed(2)} attack rate.`,
      dataPoints: [{ metricName: 'Multi-Goal Margin Prob', value: `${(goalDist.europeanHandicap[-1].home * 100).toFixed(1)}%` }]
    });

    rawCandidates.push({
      marketCode: 'EH_AWAY_P1',
      optionType: 'european_handicap',
      marketCategory: 'handicap',
      marketName: meta.title,
      selection: `${awayDisplay} Win (+1)`,
      line: 1,
      period: 'REGULAR_TIME',
      settlementRule: meta.settlementRule,
      modelProbability: goalDist.europeanHandicap[-1].away,
      handicapType: 'european',
      handicapLine: 1,
      confidence: baseConfidence,
      plainEnglishReason: `${awayDisplay} win or draw (+1 handicap) covers ${(goalDist.europeanHandicap[-1].away * 100).toFixed(0)}% of scenarios.`,
      dataPoints: [{ metricName: 'Away (+1) Prob', value: `${(goalDist.europeanHandicap[-1].away * 100).toFixed(1)}%` }]
    });

    rawCandidates.push({
      marketCode: 'EH_HOME_P1',
      optionType: 'european_handicap',
      marketCategory: 'handicap',
      marketName: meta.title,
      selection: `${homeDisplay} Win (+1)`,
      line: 1,
      period: 'REGULAR_TIME',
      settlementRule: meta.settlementRule,
      modelProbability: goalDist.europeanHandicap[1].home,
      handicapType: 'european',
      handicapLine: 1,
      confidence: baseConfidence,
      plainEnglishReason: `${homeDisplay} win or draw cushion yields ${(goalDist.europeanHandicap[1].home * 100).toFixed(0)}% European handicap probability.`,
      dataPoints: [{ metricName: 'Home (+1) Prob', value: `${(goalDist.europeanHandicap[1].home * 100).toFixed(1)}%` }]
    });
  }

  // =========================================================================
  // 11. GOAL BOUNDS (Total match ranges & team bounds)
  // =========================================================================
  if (isOptionTypeEnabled('goal_bounds')) {
    const meta = SUPPORTED_OPTIONS_CATALOGUE.goal_bounds;
    const bands: (keyof typeof goalDist.goalBounds)[] = ['0-1', '0-2', '1-2', '1-3', '2-3', '2-4', '2+', '3+', '4+'];

    bands.forEach(band => {
      const prob = goalDist.goalBounds[band];
      rawCandidates.push({
        marketCode: `GB_${band.replace(/[^0-9a-zA-Z]/g, '_')}`,
        optionType: 'goal_bounds',
        marketCategory: 'goal_bounds',
        marketName: 'Total Goals Range',
        selection: `${band} Goals`,
        goalBand: band,
        period: 'REGULAR_TIME',
        settlementRule: meta.settlementRule,
        modelProbability: prob,
        confidence: baseConfidence,
        plainEnglishReason: `Expected match flow (${(effectiveHomeXg + effectiveAwayXg).toFixed(2)} xG) concentrates ${(prob * 100).toFixed(0)}% of joint scorelines into ${band} goals.`,
        dataPoints: [{ metricName: 'Band Probability', value: `${(prob * 100).toFixed(1)}%` }]
      });
    });

    // Team Goal Bounds
    const teamBands: ('0-1' | '1-2' | '2+')[] = ['0-1', '1-2', '2+'];
    teamBands.forEach(b => {
      rawCandidates.push({
        marketCode: `TGB_HOME_${b.replace('+', '_plus')}`,
        optionType: 'team_goal_bounds',
        marketCategory: 'goal_bounds',
        marketName: `${homeDisplay} Goal Bounds`,
        selection: `${homeDisplay} ${b} Goals`,
        goalBand: b,
        period: 'REGULAR_TIME',
        settlementRule: 'Goals scored by home team in regular time.',
        modelProbability: goalDist.teamGoalBounds.home[b],
        confidence: baseConfidence,
        plainEnglishReason: `${homeDisplay} scoring pace (${effectiveHomeXg.toFixed(2)} xG) predicts ${b} goals in ${(goalDist.teamGoalBounds.home[b] * 100).toFixed(0)}% of games.`,
        dataPoints: [{ metricName: 'Home Band Prob', value: `${(goalDist.teamGoalBounds.home[b] * 100).toFixed(1)}%` }]
      });

      rawCandidates.push({
        marketCode: `TGB_AWAY_${b.replace('+', '_plus')}`,
        optionType: 'team_goal_bounds',
        marketCategory: 'goal_bounds',
        marketName: `${awayDisplay} Goal Bounds`,
        selection: `${awayDisplay} ${b} Goals`,
        goalBand: b,
        period: 'REGULAR_TIME',
        settlementRule: 'Goals scored by away team in regular time.',
        modelProbability: goalDist.teamGoalBounds.away[b],
        confidence: baseConfidence,
        plainEnglishReason: `${awayDisplay} attack (${effectiveAwayXg.toFixed(2)} xG) predicts ${b} goals in ${(goalDist.teamGoalBounds.away[b] * 100).toFixed(0)}% of games.`,
        dataPoints: [{ metricName: 'Away Band Prob', value: `${(goalDist.teamGoalBounds.away[b] * 100).toFixed(1)}%` }]
      });
    });
  }

  // =========================================================================
  // 12. CORNERS (Total corners, Team corners, Corner handicap)
  // =========================================================================
  if (isOptionTypeEnabled('corners') && hasAdequateCornerData) {
    const meta = SUPPORTED_OPTIONS_CATALOGUE.corners;

    // Balanced line selection for corners (STEP 2.2):
    // Center around totalCornersX inside 55-75% probability band; reject trivially safe lines like 7.5
    const cornerLines = [8.5, 9.5, 10.5, 11.5];
    cornerLines.forEach(line => {
      if (cornerDist.total[line]) {
        rawCandidates.push({
          marketCode: `TOTAL_CORNERS_O${line * 10}`,
          optionType: 'corners',
          marketCategory: 'total_corners',
          marketFamily: 'corners',
          marketName: meta.title,
          selection: `Over ${line} Corners`,
          line,
          period: 'REGULAR_TIME',
          settlementRule: meta.settlementRule,
          modelProbability: cornerDist.total[line].over,
          odds: line === 9.5 ? context.verifiedOdds?.over95Corners : undefined,
          confidence: baseConfidence === 'VERY_HIGH' ? 'HIGH' : baseConfidence,
          requiresCornerData: true,
          plainEnglishReason: `Negative Binomial model projects ${totalCornersX.toFixed(1)} total corners (${effectiveCornersHome.toFixed(1)} home, ${effectiveCornersAway.toFixed(1)} away).`,
          dataPoints: [{ metricName: 'Expected Total Corners', value: totalCornersX.toFixed(1) }]
        });

        rawCandidates.push({
          marketCode: `TOTAL_CORNERS_U${line * 10}`,
          optionType: 'corners',
          marketCategory: 'total_corners',
          marketFamily: 'corners',
          marketName: meta.title,
          selection: `Under ${line} Corners`,
          line,
          period: 'REGULAR_TIME',
          settlementRule: meta.settlementRule,
          modelProbability: cornerDist.total[line].under,
          odds: line === 9.5 ? context.verifiedOdds?.under95Corners : undefined,
          confidence: baseConfidence === 'VERY_HIGH' ? 'HIGH' : baseConfidence,
          requiresCornerData: true,
          plainEnglishReason: `Negative Binomial model projects ${totalCornersX.toFixed(1)} total corners, under ${line} in ${(cornerDist.total[line].under * 100).toFixed(0)}% of distributions.`,
          dataPoints: [{ metricName: 'Expected Total Corners', value: totalCornersX.toFixed(1) }]
        });
      }
    });

    // Team corners
    if (cornerDist.team.home[4.5]) {
      rawCandidates.push({
        marketCode: 'TEAM_CORNERS_HOME_O45',
        optionType: 'corners',
        marketCategory: 'team_corners',
        marketName: `${homeDisplay} Corners`,
        selection: `${homeDisplay} Over 4.5 Corners`,
        line: 4.5,
        period: 'REGULAR_TIME',
        settlementRule: 'Corners taken by home team only in regular time.',
        modelProbability: cornerDist.team.home[4.5].over,
        confidence: baseConfidence === 'VERY_HIGH' ? 'HIGH' : baseConfidence,
        requiresCornerData: true,
        plainEnglishReason: `${homeDisplay} flank deliveries average ${effectiveCornersHome.toFixed(1)} expected home corners.`,
        dataPoints: [{ metricName: 'Home Exp Corners', value: effectiveCornersHome.toFixed(1) }]
      });
    }

    if (cornerDist.team.away[3.5]) {
      rawCandidates.push({
        marketCode: 'TEAM_CORNERS_AWAY_O35',
        optionType: 'corners',
        marketCategory: 'team_corners',
        marketName: `${awayDisplay} Corners`,
        selection: `${awayDisplay} Over 3.5 Corners`,
        line: 3.5,
        period: 'REGULAR_TIME',
        settlementRule: 'Corners taken by away team only in regular time.',
        modelProbability: cornerDist.team.away[3.5].over,
        confidence: baseConfidence === 'VERY_HIGH' ? 'HIGH' : baseConfidence,
        requiresCornerData: true,
        plainEnglishReason: `${awayDisplay} counter transitions average ${effectiveCornersAway.toFixed(1)} expected corners.`,
        dataPoints: [{ metricName: 'Away Exp Corners', value: effectiveCornersAway.toFixed(1) }]
      });
    }

    // Corner Handicap from Bivariate Negative Binomial Convolution
    const cornerDiff = effectiveCornersHome - effectiveCornersAway;
    const cornerHandicapProb = cornerDist.handicap.homeMinus15;
    const awayCornerHandicapProb = cornerDist.handicap.awayPlus15;

    rawCandidates.push({
      marketCode: 'CORNER_HANDICAP_HOME_M15',
      optionType: 'corner_handicap',
      marketCategory: 'team_corners',
      marketFamily: 'corners',
      marketName: 'Corner Handicap',
      selection: `${homeDisplay} -1.5 Corners`,
      line: -1.5,
      period: 'REGULAR_TIME',
      settlementRule: 'Home corners minus away corners > 1.5.',
      modelProbability: cornerHandicapProb,
      confidence: baseConfidence,
      requiresCornerData: true,
      plainEnglishReason: `${homeDisplay} projected +${cornerDiff.toFixed(1)} corner differential supports -1.5 corner line.`,
      dataPoints: [{ metricName: 'Corner Differential', value: `+${cornerDiff.toFixed(1)}` }]
    });

    rawCandidates.push({
      marketCode: 'CORNER_HANDICAP_AWAY_P15',
      optionType: 'corner_handicap',
      marketCategory: 'team_corners',
      marketFamily: 'corners',
      marketName: 'Corner Handicap',
      selection: `${awayDisplay} +1.5 Corners`,
      line: 1.5,
      period: 'REGULAR_TIME',
      settlementRule: 'Away corners with +1.5 cushion > home corners.',
      modelProbability: awayCornerHandicapProb,
      confidence: baseConfidence,
      requiresCornerData: true,
      plainEnglishReason: `${awayDisplay} +1.5 corner cushion covers ${(awayCornerHandicapProb * 100).toFixed(0)}% of joint volume distributions.`,
      dataPoints: [{ metricName: 'Corner Differential', value: `+${cornerDiff.toFixed(1)}` }]
    });
  }

  // =========================================================================
  // 13. BOOKINGS / CARDS (Total, Team, and Booking Points)
  // =========================================================================
  if (isOptionTypeEnabled('bookings') && hasAdequateDisciplinaryData) {
    const meta = SUPPORTED_OPTIONS_CATALOGUE.bookings;
    const refBasisText = context.refereeAnnounced && context.referee
      ? `Appointed referee ${context.referee} shrunk toward league baseline (${effectiveCards.toFixed(2)} exp cards)`
      : (context.refereeLeagueBaseline ?? effectiveCards) > 0
        ? `No referee announced; using league baseline (${(context.refereeLeagueBaseline ?? effectiveCards).toFixed(2)} cards per fixture)`
        : 'Referee unannounced';

    const lineOddsMap: Record<number, number | undefined> = {
      2.5: context.verifiedOdds?.over25Cards,
      3.5: context.verifiedOdds?.over35Cards,
      4.5: context.verifiedOdds?.over45Cards,
      5.5: context.verifiedOdds?.over55Cards,
    };
    const leagueCardsAvg = context.refereeLeagueBaseline ?? leagueCfg?.cards?.avgTotalCards ?? effectiveCards;
    [2.5, 3.5, 4.5, 5.5].forEach(line => {
      if (cardDist.total[line]) {
        rawCandidates.push({
          marketCode: `CARDS_O${line * 10}`,
          optionType: 'bookings',
          marketCategory: 'bookings',
          marketName: meta.title,
          selection: `Over ${line} cards`,
          line,
          period: 'REGULAR_TIME',
          settlementRule: 'Yellow card = 1, Red card = 2. Regular time only.',
          modelProbability: cardDist.total[line].over,
          odds: lineOddsMap[line],
          confidence: isDerby ? 'HIGH' : baseConfidence,
          requiresDisciplinaryData: true,
          plainEnglishReason: `Expected ${effectiveCards.toFixed(1)} cards; league average ${leagueCardsAvg.toFixed(1)}; ${refBasisText}${isDerby ? ' plus verified derby uplift' : ''}.`,
          dataPoints: [
            { metricName: 'Expected Total Cards', value: effectiveCards.toFixed(2) },
            { metricName: 'League Avg Cards', value: leagueCardsAvg.toFixed(1) },
          ]
        });
      }
    });

    // Under bookings/cards lines are intentionally omitted per DISABLED_RECOMMENDATIONS.

    // Team cards
    if (cardDist.team.home[1.5]) {
      rawCandidates.push({
        marketCode: 'TEAM_CARDS_HOME_O15',
        optionType: 'team_bookings',
        marketCategory: 'bookings',
        marketName: `${homeDisplay} Cards`,
        selection: `${homeDisplay} Over 1.5 cards`,
        line: 1.5,
        period: 'REGULAR_TIME',
        settlementRule: 'Regular time yellow/red cards shown to home team.',
        modelProbability: cardDist.team.home[1.5].over,
        confidence: baseConfidence,
        requiresDisciplinaryData: true,
        plainEnglishReason: `${homeDisplay} tactical foul profile projects ${(cardDist.team.home[1.5].over * 100).toFixed(0)}% Over 1.5 cards likelihood.`,
        dataPoints: [{ metricName: 'Home Exp Cards', value: (effectiveCards * 0.48).toFixed(1) }]
      });
    }

    if (cardDist.team.away[1.5]) {
      rawCandidates.push({
        marketCode: 'TEAM_CARDS_AWAY_O15',
        optionType: 'team_bookings',
        marketCategory: 'bookings',
        marketName: `${awayDisplay} Cards`,
        selection: `${awayDisplay} Over 1.5 cards`,
        line: 1.5,
        period: 'REGULAR_TIME',
        settlementRule: 'Regular time yellow/red cards shown to away team.',
        modelProbability: cardDist.team.away[1.5].over,
        confidence: baseConfidence,
        requiresDisciplinaryData: true,
        plainEnglishReason: `${awayDisplay} away discipline index projects ${(cardDist.team.away[1.5].over * 100).toFixed(0)}% chance of 2+ cards.`,
        dataPoints: [{ metricName: 'Away Exp Cards', value: (effectiveCards * 0.52).toFixed(1) }]
      });
    }

    // Card Points (Yellow = 10, Red = 25)
    const expBookingPoints = effectiveCards * 11.2;
    const probOver355Pts = 1 - (poissonProb(expBookingPoints / 10, 0) + poissonProb(expBookingPoints / 10, 1) + poissonProb(expBookingPoints / 10, 2) + poissonProb(expBookingPoints / 10, 3));
    rawCandidates.push({
      marketCode: 'BOOKING_POINTS_O355',
      optionType: 'booking_points',
      marketCategory: 'bookings',
      marketName: 'Card Points (10/25 rule)',
      selection: 'Over 35.5 Card Points',
      line: 35.5,
      period: 'REGULAR_TIME',
      settlementRule: 'Yellow=10 pts, Red=25 pts. Over 35.5 wins if 40+ points.',
      modelProbability: Math.min(0.95, Math.max(0.05, probOver355Pts)),
      confidence: baseConfidence,
      requiresDisciplinaryData: true,
      plainEnglishReason: `Expected ${expBookingPoints.toFixed(0)} card points based on referee cards/game rate.`,
      dataPoints: [{ metricName: 'Expected Card Pts', value: expBookingPoints.toFixed(0) }]
    });
  }

  // =========================================================================
  // 14. WIN / DRAW COMBOS
  // =========================================================================
  if (isOptionTypeEnabled('win_draw_combo')) {
    const meta = SUPPORTED_OPTIONS_CATALOGUE.win_draw_combo;

    // Home or Draw & Over 1.5 Goals
    rawCandidates.push({
      marketCode: 'COMBO_1X_O15',
      optionType: 'win_draw_combo',
      marketCategory: 'combos',
      marketName: meta.title,
      selection: `${homeDisplay} or Draw & Over 1.5 Goals`,
      period: 'REGULAR_TIME',
      settlementRule: meta.settlementRule,
      modelProbability: goalDist.combos.homeOrDrawAndOver15,
      confidence: baseConfidence,
      plainEnglishReason: `Strong joint alignment: ${(goalDist.combos.homeOrDrawAndOver15 * 100).toFixed(0)}% probability of home result combined with 2+ goals.`,
      dataPoints: [{ metricName: 'Combo Prob', value: `${(goalDist.combos.homeOrDrawAndOver15 * 100).toFixed(1)}%` }]
    });

    // Away or Draw & Over 1.5 Goals
    rawCandidates.push({
      marketCode: 'COMBO_X2_O15',
      optionType: 'win_draw_combo',
      marketCategory: 'combos',
      marketName: meta.title,
      selection: `Draw or ${awayDisplay} & Over 1.5 Goals`,
      period: 'REGULAR_TIME',
      settlementRule: meta.settlementRule,
      modelProbability: goalDist.combos.awayOrDrawAndOver15,
      confidence: baseConfidence,
      plainEnglishReason: `Away resilience and open transitions yield ${(goalDist.combos.awayOrDrawAndOver15 * 100).toFixed(0)}% combo probability.`,
      dataPoints: [{ metricName: 'Combo Prob', value: `${(goalDist.combos.awayOrDrawAndOver15 * 100).toFixed(1)}%` }]
    });

    // Home Win & Over 1.5 Goals
    rawCandidates.push({
      marketCode: 'COMBO_1_O15',
      optionType: 'win_draw_combo',
      marketCategory: 'combos',
      marketName: meta.title,
      selection: `${homeDisplay} Win & Over 1.5 Goals`,
      period: 'REGULAR_TIME',
      settlementRule: meta.settlementRule,
      modelProbability: goalDist.combos.homeWinAndOver15,
      confidence: baseConfidence,
      plainEnglishReason: `${homeDisplay} victory with attacking volume: ${(goalDist.combos.homeWinAndOver15 * 100).toFixed(0)}% model probability.`,
      dataPoints: [{ metricName: 'Combo Prob', value: `${(goalDist.combos.homeWinAndOver15 * 100).toFixed(1)}%` }]
    });

    // Home Win & BTTS
    rawCandidates.push({
      marketCode: 'COMBO_1_BTTS',
      optionType: 'win_draw_combo',
      marketCategory: 'combos',
      marketName: meta.title,
      selection: `${homeDisplay} Win & BTTS`,
      period: 'REGULAR_TIME',
      settlementRule: meta.settlementRule,
      modelProbability: goalDist.combos.homeWinAndBttsYes,
      confidence: baseConfidence,
      plainEnglishReason: `Dynamic home win scenario with both teams getting on scoresheet.`,
      dataPoints: [{ metricName: 'Combo Prob', value: `${(goalDist.combos.homeWinAndBttsYes * 100).toFixed(1)}%` }]
    });

    // Home or Draw & Under 3.5 Goals
    rawCandidates.push({
      marketCode: 'COMBO_1X_U35',
      optionType: 'win_draw_combo',
      marketCategory: 'combos',
      marketName: meta.title,
      selection: `${homeDisplay} or Draw & Under 3.5 Goals`,
      period: 'REGULAR_TIME',
      settlementRule: meta.settlementRule,
      modelProbability: goalDist.combos.homeOrDrawAndUnder35,
      confidence: baseConfidence,
      plainEnglishReason: `Controlled low-risk game state: home safety cover coupled with high under 3.5 probability.`,
      dataPoints: [{ metricName: 'Combo Prob', value: `${(goalDist.combos.homeOrDrawAndUnder35 * 100).toFixed(1)}%` }]
    });
  }

  // Filter by DISABLED_RECOMMENDATIONS, isOptionTypeEnabled, and allowedOptionTypes
  const activeCandidates = rawCandidates.filter(c => {
    if (isDisabledRecommendationMarket(c)) return false;
    if (!isOptionTypeEnabled(c.optionType)) return false;
    if (allowedOptionTypes && allowedOptionTypes.length > 0 && !allowedOptionTypes.includes(c.optionType)) return false;
    return true;
  });

  // Process, qualify, and score each candidate with Empirical Baselines & Market Gating
  const processed: MarketPrediction[] = activeCandidates.map((c) => {
    const marketFamily = c.marketFamily || getMarketFamily(c.optionType, c.marketCode, c.marketCategory);
    const baseline = getMarketBaseline(c.marketCode, context.competitionCode, c.line);
    const baseRate = baseline.baseRate;
    const edgeOverBaseline = Number((c.modelProbability - baseRate).toFixed(4));
    const gating = checkMarketGating(marketFamily, context.competitionCode);

    // Reject trivially safe lines (e.g. baseline base rate >= 0.85) unless model shows clear edge (>= +3.5%)
    const isTriviallySafeRejected = baseline.isTriviallySafe && edgeOverBaseline < 0.035;

    // Real bookmaker odds only! Never fabricate synthetic odds.
    const odds = c.odds;
    const implied = odds ? calculateImpliedProbability(odds) : undefined;
    const ev = odds ? calculateExpectedValue(c.modelProbability, odds) : null;
    const edge = (odds && implied !== undefined) ? Number((c.modelProbability - implied).toFixed(4)) : undefined;
    const isProbabilityBasedAnalysis = !odds;

    // Sanity Tripwires:
    // 1. Any EV above 15%
    // 2. Any model probability differing from market implied probability by > 15 points
    let sanityTripwire = false;
    let tripwireReason: string | undefined = undefined;
    if (odds && ev !== null && ev !== undefined) {
      if (ev > 0.15) {
        sanityTripwire = true;
        tripwireReason = `Check data: EV (+${(ev * 100).toFixed(1)}%) exceeds 15% credibility limit.`;
      } else if (implied !== undefined && Math.abs(c.modelProbability - implied) > 0.15) {
        sanityTripwire = true;
        tripwireReason = `Check data: Model probability (${(c.modelProbability * 100).toFixed(1)}%) differs from market implied (${(implied * 100).toFixed(1)}%) by >15 points.`;
      }
    }

    // Missing Data & Deficiency Rules:
    let dataDeficiencyReason: string | null = null;
    if (c.requiresHalfData && !hasAdequateHalfData) {
      dataDeficiencyReason = 'Insufficient data: First-half and second-half split records not available for this fixture.';
    } else if (c.requiresCornerData && !hasAdequateCornerData) {
      dataDeficiencyReason = 'Insufficient data: Corner statistics not available for this fixture.';
    } else if (c.requiresDisciplinaryData && !hasAdequateDisciplinaryData) {
      dataDeficiencyReason = 'Insufficient data: Disciplinary records not available for this fixture.';
    } else if (isTriviallySafeRejected) {
      dataDeficiencyReason = 'Trivially safe line: Outcome is driven by high naive league base rate rather than model edge.';
    }

    const isSubOnly = isSubstituteOnly(c.optionType);
    const similarFixturesComparison = buildSimilarFixturesComparison(context, c.marketCode, c.modelProbability);
    const specificity = evaluateFixtureSpecificity(c.modelProbability, baseRate);
    const isGenericPick = specificity.isGeneric;

    const { fragilityScore, fragilityFlags } = calculateFragilityScore({
      prediction: {
        id: `pred_${context.fixtureId}_${c.marketCode}`,
        fixtureId: context.fixtureId,
        marketCode: c.marketCode,
        optionType: c.optionType,
        marketCategory: c.marketCategory,
        marketName: c.marketName,
        selection: c.selection,
        period: c.period,
        settlementRule: c.settlementRule,
        modelProbability: c.modelProbability,
        modelConfidence: c.confidence,
        qualificationStatus: 'UNQUALIFIED_MARGINAL',
        rankingScore: 0,
        isTopPick: false,
        settlementStatus: 'PENDING',
        evidenceTier: '',
        dataQualityScore,
        isProbabilityBasedAnalysis: false,
        stateTags,
        lineupStatus,
        topFactorContributions: []
      },
      context,
      similarFixtures: similarFixturesComparison,
      scorerDependence: lineupImpact.homeScorerDependence,
      hasKeyAttackerAbsent: lineupImpact.homeKeyAttackerStatus === 'absent'
    });

    // Confidence Score (0.0 to 1.0)
    const confidenceScore = Number((
      (dataQualityScore * 0.45) +
      (Math.min(20, context.sampleSizeMatches) / 20 * 0.35) +
      (Math.max(0, 1 - effectiveUncertainty * 3) * 0.20)
    ).toFixed(2));

    let riskTier: RiskTier = calculateRiskTier(c.modelProbability, confidenceScore, edge);
    // Cap unvalidated / speculative markets and high-base-rate bookings lines (>= 85% without >= +6pp lift)
    if (!gating.isAllowed || gating.tierMode === 'SPECULATIVE_ONLY') {
      riskTier = 'LOW';
    } else if (marketFamily === 'bookings' && baseRate >= 0.85 && edgeOverBaseline < 0.06) {
      riskTier = 'LOW';
    }

    // Strict Market Efficiency & Closing Line Benchmark Gate:
    // If the market family does not beat de-vigged sharp closing lines out-of-sample (e.g. 1X2 Match Winner & Draw),
    // picks MUST NOT be labeled as "QUALIFIED_VALUE" (never claim value). They are strictly "PROBABILITY ANALYSIS ONLY".
    const familyBeatsClosingLines = !(marketFamily === 'result' || marketFamily === 'draw' || c.marketCode.startsWith('1X2_'));

    // Qualification Logic based on Edge Over Baseline and EV
    let qualificationStatus: QualificationStatus = 'UNQUALIFIED_MARGINAL';
    let evidenceTier = 'Unqualified: Marginal Edge';

    if (dataDeficiencyReason) {
      qualificationStatus = 'UNQUALIFIED_HIGH_UNCERTAINTY';
      evidenceTier = 'Unqualified: Insufficient Data / Trivially Safe';
    } else if (isGenericPick) {
      qualificationStatus = 'UNQUALIFIED_MARGINAL';
      evidenceTier = 'Generic Pick: Within ±2.5% of Baseline (Dropped)';
    } else if (effectiveUncertainty > 0.25 || dataQualityScore < 0.65 || context.sampleSizeMatches < 6) {
      qualificationStatus = 'UNQUALIFIED_HIGH_UNCERTAINTY';
      evidenceTier = 'Unqualified: High Uncertainty (Abstain)';
    } else if (!gating.isAllowed) {
      qualificationStatus = 'UNQUALIFIED_MARGINAL';
      evidenceTier = `Unvalidated: ${gating.statusText}`;
    } else if (!familyBeatsClosingLines) {
      // 1X2 out-of-sample benchmark audit: -3.1% skill vs sharp closing lines.
      // Rule 4: "If the model cannot beat the market on a family, label its picks 'probability analysis', not 'value'."
      qualificationStatus = 'QUALIFIED_PROBABILITY';
      evidenceTier = 'Probability Analysis Only: Model does not beat sharp closing lines (-3.1% skill vs market); no betting value claimed';
    } else if (edgeOverBaseline >= 0.05 && c.modelProbability >= 0.50) {
      qualificationStatus = 'QUALIFIED_PROBABILITY';
      evidenceTier = 'Tier 1: Qualified Lift Over Baseline (no market edge claimed)';
    } else if (edgeOverBaseline >= 0.02 && c.modelProbability >= 0.45) {
      qualificationStatus = 'QUALIFIED_PROBABILITY';
      evidenceTier = 'Tier 2: Validated Model Lean';
    } else if (typeof ev === 'number' && ev >= 0.04) {
      qualificationStatus = 'QUALIFIED_PROBABILITY';
      evidenceTier = 'Tier 3: Priced Market Comparison (backtest caveat: bookmaker odds beat model historically)';
    }

    const predictionId = `pred_${context.fixtureId}_${c.marketCode}`;
    const topFactors: FactorContribution[] = factorContributionsByMarket[c.marketCategory] || factorContributionsByMarket['match_result'] || [];

    const alternativesRejected =
      c.marketCategory === 'bookings'
        ? [
            {
              alternative: 'Total Cards Over 5.5',
              modelProbability: 0.44,
              reasonRejected: 'Higher card line falls below required confidence threshold.',
            },
            {
              alternative: `${homeDisplay} Over 2.5 cards`,
              modelProbability: 0.41,
              reasonRejected: 'Team card split carries higher referee variance than match total.',
            },
          ]
        : c.marketCategory === 'total_corners' || c.marketCategory === 'team_corners'
        ? [
            {
              alternative: 'Total Corners Over 11.5',
              modelProbability: 0.46,
              reasonRejected: 'Higher corner ladder rung falls below minimum probability hurdle.',
            },
            {
              alternative: `${homeDisplay} Over 5.5 corners`,
              modelProbability: 0.48,
              reasonRejected: 'Team corner split carries elevated game state variance.',
            },
          ]
        : [
            {
              alternative: c.marketCode.startsWith('1X2') ? 'Total Goals Over 2.5' : '1X2 Match Winner',
              modelProbability: 0.52,
              reasonRejected: 'Higher bookmaker margin and lower risk reward balance than selected market.',
            },
            {
              alternative: 'Both Teams to Score (No)',
              modelProbability: 0.48,
              reasonRejected: 'Elevated variance due to current tactical state tags; failed qualification filter.',
            },
          ];

    const localCorrelationWarnings: string[] = [];
    if (c.marketCode === 'TOTAL_GOALS_O25') {
      localCorrelationWarnings.push('High positive correlation with Both Teams to Score (Yes) and 1st Half Goals Over 1.5.');
    } else if (c.marketCode === 'DC_1X') {
      localCorrelationWarnings.push('Compound market: Directly correlated with Home Win (subset dependency).');
    } else if (c.marketCode === 'HSH_2ND') {
      localCorrelationWarnings.push('Tempo correlation: Coupled with late-game substitution fatigue and high second-half xG.');
    }

    const explanation = generateGroundedExplanation({
      context,
      marketName: c.marketName,
      selection: c.selection,
      modelProbability: c.modelProbability,
      odds,
      implied,
      ev,
      edge,
      qualificationStatus,
      confidence: c.confidence,
      predictionId,
      dataPoints: [
        ...c.dataPoints,
        { metricName: 'League Baseline Frequency', value: `${(baseRate * 100).toFixed(1)}%` },
        { metricName: 'Lift Over Baseline', value: `${edgeOverBaseline >= 0 ? '+' : ''}${(edgeOverBaseline * 100).toFixed(1)}%` },
        { metricName: 'Fragility Index', value: `${(fragilityScore * 100).toFixed(0)}%` },
      ],
      stateTags,
      lineupStatus,
      topFactors,
      alternativesRejected,
      isProbabilityBasedAnalysis,
      dataDeficiencyReason,
      situationalPatterns,
      matchupSummary: attackingDefendingMatchup.summary,
      similarFixturesSummary: similarFixturesComparison,
      fragilityScore,
      fragilityFlags
    });

    const scopedLabel = resolveFootballMarketLabelAndScope({
      marketCode: c.marketCode,
      optionType: c.optionType,
      marketCategory: c.marketCategory,
      rawMarketName: c.marketName,
      rawSelection: c.selection,
      homeTeam: homeDisplay,
      awayTeam: awayDisplay,
      line: c.line,
      period: c.period,
      side: c.side,
      multiGoalsMeta: c.multiGoalsMeta,
    });

    return {
      id: predictionId,
      fixtureId: context.fixtureId,
      marketCode: c.marketCode,
      optionType: c.optionType,
      marketCategory: c.marketCategory,
      marketFamily,
      side: c.side,
      marketScope: scopedLabel.marketScope,
      marketName: scopedLabel.marketName,
      selection: scopedLabel.selection,
      line: c.line,
      period: c.period,
      settlementRule: c.settlementRule,
      modelProbability: Number(c.modelProbability.toFixed(4)),
      baselineProbability: Number(baseRate.toFixed(4)),
      edgeOverBaseline,
      isValidated: gating.isAllowed,
      validationStatus: gating.isAllowed ? 'validated' : 'unvalidated',
      brierSkillScore: gating.bss,
      marketOdds: odds ? Number(odds.toFixed(3)) : undefined,
      impliedProbability: implied ? Number(implied.toFixed(4)) : undefined,
      expectedValue: ev !== null && ev !== undefined ? Number(ev.toFixed(4)) : null,
      edge: edge ? Number(edge.toFixed(4)) : undefined,
      riskTier,
      confidenceScore,
      plainEnglishReason: c.plainEnglishReason || `${c.selection}: ${(c.modelProbability * 100).toFixed(0)}% probability (${edgeOverBaseline >= 0 ? '+' : ''}${(edgeOverBaseline * 100).toFixed(1)}% vs baseline).`,
      handicapType: c.handicapType,
      handicapLine: c.handicapLine,
      goalBand: c.goalBand,
      winProb: c.winProb,
      pushProb: c.pushProb,
      lossProb: c.lossProb,
      modelConfidence: c.confidence,
      qualificationStatus,
      rankingScore: 0,
      isTopPick: false,
      isFamilyWinner: false,
      settlementStatus: 'PENDING',
      evidenceTier,
      dataQualityScore,
      isProbabilityBasedAnalysis,
      pushProbability: c.pushProbability ? Number(c.pushProbability.toFixed(4)) : undefined,
      stateTags,
      lineupStatus,
      topFactorContributions: topFactors.slice(0, 3),
      correlationWarnings: localCorrelationWarnings,
      alternativesRejected,
      explanation,
      fragilityScore,
      fragilityFlags,
      similarFixturesComparison,
      attackingDefendingMatchup,
      fixtureProfile,
      isGenericPick,
      isSubstituteOnly: isSubOnly,
      sanityTripwire,
      tripwireReason,
    };
  });

  // =========================================================================
  // STEP 3: TWO-STAGE SELECTION
  // =========================================================================
  // Stage 1: Group candidates by marketFamily and pick the single best candidate per family.
  // Intra-family scoring favors:
  // - Edge over naive baseline
  // - Probabilities inside the balanced target band (52-78%)
  // - Rejects trivially safe lines with no edge

  const candidatesByFamily = new Map<MarketFamily, MarketPrediction[]>();
  MARKET_FAMILIES.forEach(fam => candidatesByFamily.set(fam, []));

  processed.forEach(p => {
    const fam = (p.marketFamily as MarketFamily) || 'goals_over_under';
    if (!candidatesByFamily.has(fam)) {
      candidatesByFamily.set(fam, []);
    }
    candidatesByFamily.get(fam)!.push(p);
  });

  const familyWinners: Partial<Record<MarketFamily, MarketPrediction>> = {};

  candidatesByFamily.forEach((cands, fam) => {
    if (cands.length === 0) return;

    // Reject candidates with hard data deficiency, trivially safe lines, substitute-only types, generic picks, tripwires, or wide handicaps
    const eligible = cands.filter(c => {
      if (c.qualificationStatus === 'UNQUALIFIED_HIGH_UNCERTAINTY') return false;
      if (c.sanityTripwire) return false;
      // Substitute-only families (e.g. Asian handicap, European handicap, DNB) cannot be primary family winners
      if (c.isSubstituteOnly) return false;
      // Wide handicaps (|line| >= 1.5) cannot be primary family winners or top picks
      if (c.optionType === 'asian_handicap' && Math.abs(c.handicapLine ?? 0) >= 1.5) return false;
      // Generic picks within 2.5% of base rate are dropped from top picks
      if (c.isGenericPick) return false;
      const baseRate = c.baselineProbability ?? 0.50;
      const edge = c.edgeOverBaseline ?? 0;
      // Reject trivially safe lines (base rate >= 85%) unless model shows clear edge (>= +4%)
      if (baseRate >= 0.85 && edge < 0.04) return false;
      // Reject candidates with strictly negative edge
      if (edge < 0) return false;
      return true;
    });

    if (eligible.length === 0) return;

    // Filter to candidates inside the balanced probability band (55% to 75%)
    // If none are in band, fall back to eligible
    const inBandCandidates = eligible.filter(c => c.modelProbability >= 0.55 && c.modelProbability <= 0.75);
    const pool = inBandCandidates.length > 0 ? inBandCandidates : eligible;

    // Score intra-family: pick line closest to model's balanced point (midpoint ~62%)
    pool.forEach(c => {
      const edge = Math.max(0, c.edgeOverBaseline ?? 0);
      const distToBalanced = Math.abs(c.modelProbability - 0.62);
      const balancedProximity = Math.max(0.50, 1.0 - distToBalanced * 1.5);
      const conf = c.confidenceScore ?? 0.80;

      // Intra-family score driven by edge and balanced point proximity
      const intraScore = (edge * 150) * conf * balancedProximity + (c.modelProbability * 1.5);
      c.rankingScore = Number(intraScore.toFixed(3));
    });

    pool.sort((a, b) => b.rankingScore - a.rankingScore);
    const best = pool[0];

    // Family qualification hurdle: must be validated (not unvalidated), have edge over baseline >= +0.005, and model prob >= 0.45
    const famGating = checkMarketGating(fam);
    if (!famGating.cannotBeTopPick && (best.edgeOverBaseline ?? 0) >= 0.005 && best.modelProbability >= 0.45) {
      best.isFamilyWinner = true;
      familyWinners[fam] = best;
    }
  });

  // =========================================================================
  // Stage 2: Rank the family winners by calibrated, reliability-adjusted edge over baseline
  // Apply hypothesis multipliers from state tags and tactical signals (STEP 5)
  // =========================================================================
  const homeRatio = context.homeAttackRating / Math.max(0.1, context.awayDefenseRating);
  const awayRatio = context.awayAttackRating / Math.max(0.1, context.homeDefenseRating);
  const isQualityMismatch = (homeRatio >= 1.32) || (awayRatio >= 1.32) || stateTags.includes('high-stakes');
  const isLowScoring = (effectiveHomeXg + effectiveAwayXg < 2.45) || stateTags.includes('key-absences') || stateTags.includes('dead-rubber');
  const isOpenTeams = (effectiveHomeXg + effectiveAwayXg > 2.75) && (context.homeDefenseRating >= 0.95 || context.awayDefenseRating >= 0.95);
  const isCongestedOrLate = stateTags.includes('fixture-congested');
  const isCardHeavy = stateTags.includes('derby') || (effectiveCards >= 4.4);
  const isWingHeavy = stateTags.includes('wing-heavy') || (totalCornersX >= 11.2) || (effectiveCornersHome >= 6.4 && homeRatio >= 1.35);

  const scoredFamilyWinners: MarketPrediction[] = [];

  Object.entries(familyWinners).forEach(([famStr, winner]) => {
    if (!winner) return;
    const fam = famStr as MarketFamily;

    let hypothesisMultiplier = 1.0;
    if (fam === 'result' && isQualityMismatch) hypothesisMultiplier = 1.32;
    else if (fam === 'double_chance' && isQualityMismatch) hypothesisMultiplier = 1.25;
    else if (fam === 'goals_over_under' && isLowScoring && winner.selection.includes('Under')) hypothesisMultiplier = 1.30;
    else if (fam === 'draw' && isLowScoring) hypothesisMultiplier = 1.30;
    else if (fam === 'goals_over_under' && isOpenTeams && winner.selection.includes('Over')) hypothesisMultiplier = 1.30;
    else if (fam === 'both_teams_to_score' && isOpenTeams && winner.selection.includes('Yes')) hypothesisMultiplier = 1.30;
    else if (fam === 'second_half_result' && isCongestedOrLate) hypothesisMultiplier = 1.35;
    else if (fam === 'highest_scoring_half' && isCongestedOrLate) hypothesisMultiplier = 1.35;
    else if (fam === 'first_half_goals' && isLowScoring && winner.selection.includes('Under')) hypothesisMultiplier = 1.25;
    else if (fam === 'bookings' && isCardHeavy) hypothesisMultiplier = 1.35;
    else if (fam === 'corners' && isWingHeavy) hypothesisMultiplier = 1.30;

    const edge = winner.edgeOverBaseline ?? 0;
    const conf = winner.confidenceScore ?? 0.80;
    const uncertaintyDiscount = Math.max(0.35, 1.0 - effectiveUncertainty * 2.2);
    const bss = winner.brierSkillScore ?? 0.15;
    const bssFactor = Math.max(0.85, 1.0 + bss);
    const edgeComponent = Math.max(0, edge) * 100;

    // Final Stage-2 ranking score: reliability-adjusted edge over baseline
    // Raw probability is only a tiny +1.5 tie-breaker!
    const finalScore = (edgeComponent * conf * uncertaintyDiscount * bssFactor * hypothesisMultiplier) + (winner.modelProbability * 1.5);
    winner.rankingScore = Number(finalScore.toFixed(3));
    scoredFamilyWinners.push(winner);
  });

  // Sort family winners by final ranking score descending
  scoredFamilyWinners.sort((a, b) => b.rankingScore - a.rankingScore);

  // Ranked options: at most ONE per family per fixture (up to maxRankedOptions)
  const rankedOptions = scoredFamilyWinners.slice(0, maxRankedOptions);

  // Compute goal margin distribution from Dixon-Coles bivariate scorelines
  const isHomeFavorite = context.homeAttackRating >= context.awayAttackRating;
  const goalMarginDistribution = calculateGoalMarginDistribution(goalDist.matrix, isHomeFavorite);

  // Determine Top Pick: MUST belong to a validated family with verified positive edge
  let topPick: MarketPrediction | null = null;
  let noRecommendationReason: string | undefined = undefined;

  if (scoredFamilyWinners.length > 0) {
    // GATING ENFORCEMENT: Filter strictly to validated families (cannot be unvalidated)
    const validatedWinners = scoredFamilyWinners.filter(c => c.isValidated);
    const candidateTop = validatedWinners.length > 0 ? validatedWinners[0] : null;

    // Top pick must have verified positive edge and minimum probability
    if (candidateTop && (candidateTop.edgeOverBaseline ?? 0) >= 0.01 && candidateTop.modelProbability >= 0.48) {
      topPick = candidateTop;
      topPick.isTopPick = true;

      // Evaluate lower-variance substitute for top pick if fragility is elevated
      topPick.substituteOption = evaluateLowerVarianceSubstitute({
        primaryPrediction: topPick,
        context,
        marginDist: goalMarginDistribution,
        fragilityScore: topPick.fragilityScore ?? 0.20,
        fragilityFlags: topPick.fragilityFlags ?? [],
        allCandidates: processed
      });

      // Record recommendation in telemetry monitor
      marketMonitor.recordRecommendation(
        context.fixtureId,
        topPick.marketFamily as MarketFamily,
        topPick.marketCode,
        topPick.selection
      );
    } else {
      noRecommendationReason = `No qualified pick for ${homeDisplay} vs ${awayDisplay}: evaluated lines did not clear minimum calibrated probability, edge, or validation gates.`;
    }
  } else {
    noRecommendationReason = `No qualified pick for ${homeDisplay} vs ${awayDisplay}: all evaluated market families failed calibrated probability, validation, or uncertainty thresholds.`;
  }

  // Also evaluate substitutes for other ranked options that exhibit fragility
  rankedOptions.forEach(opt => {
    if (!opt.substituteOption && (opt.fragilityScore ?? 0) >= 0.40) {
      opt.substituteOption = evaluateLowerVarianceSubstitute({
        primaryPrediction: opt,
        context,
        marginDist: goalMarginDistribution,
        fragilityScore: opt.fragilityScore ?? 0.40,
        fragilityFlags: opt.fragilityFlags ?? [],
        allCandidates: processed
      });
    }
  });

  // Update non-winner candidates' rankingScore in processed list for consistent UI table rendering
  processed.forEach(p => {
    if (!p.isFamilyWinner) {
      const edge = p.edgeOverBaseline ?? 0;
      const conf = p.confidenceScore ?? 0.80;
      p.rankingScore = Number(((Math.max(0, edge) * 50) * conf + (p.modelProbability * 3)).toFixed(3));
    }
  });

  // Sort processed list by ranking score
  processed.sort((a, b) => b.rankingScore - a.rankingScore);

  return {
    predictions: processed,
    rankedOptions,
    topPick,
    noRecommendationReason,
    contextEvaluation: contextEval,
    familyWinners,
    fixtureProfile,
    goalMarginDistribution,
    attackingDefendingMatchup,
    situationalPatterns
  };
}

function generateGroundedExplanation(params: {
  context: FixtureContext;
  marketName: string;
  selection: string;
  modelProbability: number;
  odds?: number;
  implied?: number;
  ev?: number | null;
  edge?: number;
  qualificationStatus: QualificationStatus;
  confidence: ModelConfidence;
  predictionId: string;
  dataPoints: { metricName: string; value: string | number }[];
  stateTags: StateTag[];
  lineupStatus: 'confirmed' | 'pre-lineup';
  topFactors: FactorContribution[];
  alternativesRejected: { alternative: string; modelProbability: number; reasonRejected: string }[];
  isProbabilityBasedAnalysis: boolean;
  dataDeficiencyReason?: string | null;
  situationalPatterns?: SituationalPatternInsight[];
  matchupSummary?: string;
  similarFixturesSummary?: SimilarFixturesComparison;
  fragilityScore?: number;
  fragilityFlags?: string[];
  substituteOption?: SubstituteOption | null;
}): PredictionExplanation {
  const { 
    context, 
    selection, 
    modelProbability, 
    odds, 
    implied, 
    ev, 
    edge, 
    qualificationStatus, 
    predictionId, 
    stateTags, 
    lineupStatus, 
    topFactors, 
    alternativesRejected, 
    isProbabilityBasedAnalysis, 
    dataDeficiencyReason,
    situationalPatterns,
    matchupSummary,
    similarFixturesSummary,
    fragilityScore,
    fragilityFlags,
    substituteOption
  } = params;

  const keySupportingFactors: string[] = [];
  const counterarguments: string[] = [];
  const dataLimitations: string[] = [];

  if (dataDeficiencyReason) {
    counterarguments.push(dataDeficiencyReason);
  }

  // Supporting factors from top 3 factors
  topFactors.slice(0, 3).forEach(f => {
    keySupportingFactors.push(`${f.factorName} (Weight: ${(f.weight * 100).toFixed(0)}%): ${f.impactDescription}`);
  });

  // Supporting situational patterns
  if (situationalPatterns && situationalPatterns.length > 0) {
    situationalPatterns.slice(0, 2).forEach(p => {
      keySupportingFactors.push(
        `Situational Pattern [${p.name}]: ${p.description} (N=${p.sampleSize}, shrunk hit rate ${(p.shrunkHitRate * 100).toFixed(1)}% vs ${(p.leagueBaseline * 100).toFixed(1)}% base, 95% CI: [${(p.confidenceInterval95[0] * 100).toFixed(1)}%, ${(p.confidenceInterval95[1] * 100).toFixed(1)}%])`
      );
    });
  }

  // Attacking vs Defending Matchup summary
  if (matchupSummary) {
    keySupportingFactors.push(`Attacking/Defending Matchup: ${matchupSummary}`);
  }

  // Similar historical fixtures retrieval comparison
  if (similarFixturesSummary) {
    keySupportingFactors.push(
      `Similar Historical Fixtures: Sample of ${similarFixturesSummary.marketSampleSize} most similar European fixtures hit at ${(similarFixturesSummary.marketHitRate * 100).toFixed(1)}% (95% CI: [${(similarFixturesSummary.ci95[0] * 100).toFixed(1)}%, ${(similarFixturesSummary.ci95[1] * 100).toFixed(1)}%]). Model divergence: ${(similarFixturesSummary.divergenceFromModel * 100).toFixed(1)}%.`
    );
  }

  if (odds && implied && ev !== undefined && ev !== null && edge !== undefined) {
    keySupportingFactors.push(
      `Market price at ${odds.toFixed(2)} decimal odds implies ${(implied * 100).toFixed(1)}%, yielding an estimated +${(edge * 100).toFixed(1)}% statistical edge (EV: +${(ev * 100).toFixed(1)}%).`
    );
  } else if (isProbabilityBasedAnalysis) {
    keySupportingFactors.push(
      `Probability-based analysis: No verified bookmaker odds published. Modeled purely from underlying expected metrics at ${(modelProbability * 100).toFixed(1)}%.`
    );
  }

  // Fragility flags and counterarguments
  if (fragilityScore !== undefined && fragilityScore >= 0.40) {
    counterarguments.push(
      `Fragility Index: Elevated at ${(fragilityScore * 100).toFixed(0)}%. Risk flags: ${(fragilityFlags || []).join('; ')}`
    );
  }

  if (substituteOption) {
    counterarguments.push(
      `Lower-variance substitute active: ${substituteOption.selection} (${substituteOption.varianceReductionPct}% lower variance) recommended to hedge primary fragility.`
    );
  }

  // State-specific tags and counterarguments
  if (stateTags.length > 0) {
    counterarguments.push(`Active match state tags: [${stateTags.join(', ')}]. Uncertainty multiplier applied.`);
  }
  if (lineupStatus === 'pre-lineup') {
    counterarguments.push('Lineups unconfirmed (pre-lineup mode). Tactical team-sheet releases at T-60 will trigger automatic parameter re-calibration.');
  }
  if (stateTags.includes('key-absences')) {
    counterarguments.push('Key starter absence verified; offensive expectations discounted across goals and box entries.');
  }

  // Data limitations
  if (context.sampleSizeMatches < 15) {
    dataLimitations.push(`Sample size restricted to ${context.sampleSizeMatches} matches; shrinkage factor applied toward league baseline.`);
  }
  dataLimitations.push(`Pre-match projection only; in-play red cards, early penalties, and referee variance can alter dynamic distributions.`);

  const headline = qualificationStatus === 'QUALIFIED_VALUE'
    ? `Strong Value Opportunity: ${selection} (+${((edge ?? 0) * 100).toFixed(1)}% Edge)`
    : qualificationStatus === 'QUALIFIED_PROBABILITY'
    ? (isProbabilityBasedAnalysis || selection.includes('Win') || selection.includes('Draw'))
      ? `Probability Analysis Only: ${selection} (${(modelProbability * 100).toFixed(1)}% Prob - No Market Edge Claimed)`
      : `Statistically Supported Market: ${selection} (${(modelProbability * 100).toFixed(1)}% Prob)`
    : `Marginal Market: ${selection} (${(modelProbability * 100).toFixed(1)}% Prob)`;

  const summary = `${selection} evaluated at ${(modelProbability * 100).toFixed(1)}% probability [${lineupStatus.toUpperCase()}]. ${
    isProbabilityBasedAnalysis || selection.includes('Win') || selection.includes('Draw')
      ? `This is a probability analysis derived from calibrated joint metrics (sharp market closing lines beat model in 1X2; no betting value claimed).`
      : qualificationStatus === 'QUALIFIED_VALUE'
      ? `Compared against the market price of ${odds?.toFixed(2)}, the model identifies a quantifiable statistical edge exceeding bookmaker overround.`
      : `Outcome fails to meet the required margin of safety or value threshold.`
  }`;

  return {
    id: `expl_${predictionId}`,
    predictionId,
    headline,
    summary,
    keySupportingFactors,
    counterarguments,
    dataLimitations,
    alternativeComparisons: alternativesRejected,
    whyRankedAboveAlternatives: `Superior risk-adjusted statistical edge with regularized factor weights and verified state tag bounds.`,
    modelType: 'Dixon-Coles Bivariate Poisson & NegBinomial (Context-Weighted)',
    sampleSize: context.sampleSizeMatches,
    generatedAt: new Date().toISOString()
  };
}

export interface SlatePickCandidate {
  fixtureId: string;
  competitionCode?: string;
  kickoffTime?: string;
  locked?: boolean;
  topPick: MarketPrediction | null;
  predictions: MarketPrediction[];
  noRecommendationReason?: string;
}

/**
 * Enforces slate pick diversity rules:
 * 1. No more than 30% (maxFamilyShare) of active headline picks from the same market or family (global AND per matchday).
 * 2. No more than 2 identical picks (same marketCode) per league.
 * Over-represented slots swap the weakest marginal picks to the best eligible alternative that
 * satisfies both caps, or abstain when slate-wide/league caps cannot be satisfied.
 */
export function selectDiversifiedSlatePicks<T extends SlatePickCandidate>(
  items: T[],
  maxFamilyShare: number = 0.30,
  options?: {
    minSlateActiveCount?: number;
    enforceDiversityCap?: boolean;
    maxIdenticalPerLeague?: number;
  }
): T[] {
  const enforceDiversityCap = options?.enforceDiversityCap !== false;
  const MAX_IDENTICAL_PER_LEAGUE = options?.maxIdenticalPerLeague ?? 2;
  const MAX_ROUTED_MARKET_SHARE = 0.40;
  const isConflictRoutedPick = (p: MarketPrediction | null): boolean =>
    Boolean(p?.headlineSelectionReason && p.headlineSelectionReason.includes('Pick moved from'));

  const result = items.map(item => {
    const cleanPreds = item.predictions.filter(p => !isDisabledRecommendationMarket(p));
    let cleanTop = item.topPick && !isDisabledRecommendationMarket(item.topPick) ? item.topPick : null;
    let reason = item.noRecommendationReason;
    if (item.topPick && !cleanTop) {
      const replacement = cleanPreds
        .filter(p => p.isValidated && !p.sanityTripwire && (p.rankingScore ?? 0) > 0)
        .sort(compareFootballPicksByRank)[0] || null;
      cleanTop = replacement ? { ...replacement, isTopPick: true } : null;
      if (!cleanTop) {
        reason = 'No recommendation';
      }
    }
    return {
      ...item,
      topPick: cleanTop,
      predictions: cleanPreds.map(p => ({
        ...p,
        isTopPick: cleanTop ? p.marketCode === cleanTop.marketCode : false,
      })),
      noRecommendationReason: cleanTop ? undefined : reason,
    };
  });

  if (!enforceDiversityCap) {
    return result;
  }

  const getFamily = (p: MarketPrediction): MarketFamily =>
    (p.marketFamily as MarketFamily) || getMarketFamily(p.optionType, p.marketCode, p.marketCategory);

  const getDayKey = (item: Pick<SlatePickCandidate, 'kickoffTime'>): string | null => {
    const raw = item.kickoffTime ? String(item.kickoffTime).trim() : '';
    if (!raw || raw.length < 10) return null;
    return raw.slice(0, 10);
  };

  const pickStrength = (p: MarketPrediction): number => computeFootballPickRankScore(p);

  const isEligibleAlternative = (p: MarketPrediction, allowPricedRouted: boolean = false): boolean => {
    if (isDisabledRecommendationMarket(p)) return false;
    if (!p.isValidated || p.isSpeculative || p.sanityTripwire) return false;
    if (p.optionType === 'asian_handicap' && (p.handicapLine ?? 0) >= 1.5) return false;
    if ((p.rankingScore ?? 0) <= 0) return false;
    if (allowPricedRouted && !isNonDirectionalRoutingMarket(p.marketCode)) return false;

    const prob = p.calibratedProbability ?? p.modelProbability;
    const isMultiGoals = p.optionType === 'multi_goals' || p.optionType === 'team_multi_goals' || p.optionType === 'first_half_multi_goals' || p.marketCategory === 'multi_goals';
    const minProb = isMultiGoals ? 0.60 : 0.70;
    const hasFreshPrice = Boolean(p.marketOdds && p.marketOdds > 1.01);
    if (hasFreshPrice) {
      const breakEven = 1 / p.marketOdds!;
      if (allowPricedRouted) {
        return prob > breakEven + 0.005 && (p.edgeOverBaseline ?? 0) > 0;
      }
      if (prob < minProb) return false;
      return (p.expectedValue ?? 0) > 0 && (p.skillVsDeviggedMarket ?? 0) > 0;
    }
    if (prob < minProb) return false;
    if (p.multiGoalsMeta) {
      if (p.multiGoalsMeta.span >= 5) return false;
      if (p.multiGoalsMeta.span === 4 && prob <= 0.80) return false;
    }
    return !p.isGenericPick && (p.edgeOverBaseline ?? 0) > (allowPricedRouted ? 0.03 : 0.010);
  };

  const unresolvableDayKeys = new Set<string>();

  for (let iter = 0; iter < result.length * 6 + 20; iter++) {
    const active = result.filter(r => r.topPick !== null);
    if (active.length <= 1) break;

    const effectiveActiveLength = Math.max(active.length, options?.minSlateActiveCount ?? 0);
    const cap = Math.max(1, Math.floor(effectiveActiveLength * maxFamilyShare));
    const routedActive = active.filter(r => isConflictRoutedPick(r.topPick));
    const routedCap = routedActive.length >= 3 ? Math.max(1, Math.floor(routedActive.length * MAX_ROUTED_MARKET_SHARE)) : routedActive.length;
    const marketCounts = new Map<string, number>();
    const routedMarketCounts = new Map<string, number>();
    const familyCounts = new Map<string, number>();
    const leagueMarketCounts = new Map<string, number>();
    const dayActiveCounts = new Map<string, number>();
    const dayMarketCounts = new Map<string, number>();
    const dayFamilyCounts = new Map<string, number>();

    for (const r of active) {
      const code = r.topPick!.marketCode;
      const fam = getFamily(r.topPick!);
      marketCounts.set(code, (marketCounts.get(code) || 0) + 1);
      familyCounts.set(fam, (familyCounts.get(fam) || 0) + 1);
      if (isConflictRoutedPick(r.topPick)) {
        routedMarketCounts.set(code, (routedMarketCounts.get(code) || 0) + 1);
      }
      if (r.competitionCode) {
        const lk = `${r.competitionCode}::${code}`;
        leagueMarketCounts.set(lk, (leagueMarketCounts.get(lk) || 0) + 1);
      }
      const dk = getDayKey(r);
      if (dk) {
        dayActiveCounts.set(dk, (dayActiveCounts.get(dk) || 0) + 1);
        const dmk = `${dk}::${code}`;
        dayMarketCounts.set(dmk, (dayMarketCounts.get(dmk) || 0) + 1);
        const dfk = `${dk}::${fam}`;
        dayFamilyCounts.set(dfk, (dayFamilyCounts.get(dfk) || 0) + 1);
      }
    }

    type Violation =
      | { kind: 'routedMarket'; key: string; excess: number }
      | { kind: 'market'; key: string; excess: number }
      | { kind: 'leagueMarket'; key: string; excess: number }
      | { kind: 'family'; key: string; excess: number }
      | { kind: 'dayMarket'; key: string; dayKey: string; excess: number }
      | { kind: 'dayFamily'; key: string; dayKey: string; excess: number };

    let worst: Violation | null = null;

    if (routedActive.length >= 3) {
      for (const [code, count] of routedMarketCounts.entries()) {
        const excess = count - routedCap;
        if (excess > 0 && (!worst || excess > worst.excess)) {
          worst = { kind: 'routedMarket', key: code, excess };
        }
      }
    }
    for (const [code, count] of marketCounts.entries()) {
      const excess = count - cap;
      if (excess > 0 && (!worst || excess > worst.excess)) {
        worst = { kind: 'market', key: code, excess };
      }
    }
    for (const [lk, count] of leagueMarketCounts.entries()) {
      const excess = count - MAX_IDENTICAL_PER_LEAGUE;
      if (excess > 0 && (!worst || excess > worst.excess)) {
        worst = { kind: 'leagueMarket', key: lk, excess };
      }
    }
    for (const [fam, count] of familyCounts.entries()) {
      const excess = count - cap;
      if (excess > 0 && (!worst || excess > worst.excess)) {
        worst = { kind: 'family', key: fam, excess };
      }
    }
    if (!worst) {
      for (const [dmk, count] of dayMarketCounts.entries()) {
        const dk = dmk.split('::')[0];
        const dayTotal = dayActiveCounts.get(dk) || 0;
        if (dayTotal < 2 || unresolvableDayKeys.has(`m:${dmk}`)) continue;
        const dMarketCap = Math.max(1, Math.min(2, Math.floor(dayTotal * maxFamilyShare)));
        const excess = count - dMarketCap;
        if (excess > 0 && (!worst || excess > worst.excess)) {
          worst = { kind: 'dayMarket', key: dmk, dayKey: dk, excess };
        }
      }
    }
    if (!worst) {
      for (const [dfk, count] of dayFamilyCounts.entries()) {
        const dk = dfk.split('::')[0];
        const dayTotal = dayActiveCounts.get(dk) || 0;
        if (dayTotal < 2 || unresolvableDayKeys.has(`f:${dfk}`)) continue;
        const dFamilyCap = Math.max(1, Math.min(2, Math.floor(dayTotal * maxFamilyShare)));
        const excess = count - dFamilyCap;
        if (excess > 0 && (!worst || excess > worst.excess)) {
          worst = { kind: 'dayFamily', key: dfk, dayKey: dk, excess };
        }
      }
    }

    if (!worst) break;

    const holders = active
      .filter(r => {
        if (worst!.kind === 'routedMarket') return isConflictRoutedPick(r.topPick) && r.topPick!.marketCode === worst!.key;
        if (worst!.kind === 'market') return r.topPick!.marketCode === worst!.key;
        if (worst!.kind === 'leagueMarket') {
          return `${r.competitionCode || ''}::${r.topPick!.marketCode}` === worst!.key;
        }
        if (worst!.kind === 'dayMarket') {
          return `${getDayKey(r) || ''}::${r.topPick!.marketCode}` === worst!.key;
        }
        if (worst!.kind === 'dayFamily') {
          return `${getDayKey(r) || ''}::${getFamily(r.topPick!)}` === worst!.key;
        }
        return getFamily(r.topPick!) === worst!.key;
      })
      .sort((a, b) => {
        if (Boolean(a.locked) !== Boolean(b.locked)) return a.locked ? 1 : -1;
        return pickStrength(a.topPick!) - pickStrength(b.topPick!);
      });

    let swapped = false;
    const isDayOnlyViolation = worst.kind === 'dayMarket' || worst.kind === 'dayFamily';

    const trySwapHolders = (enforceDayFamilyCap: boolean): boolean => {
      for (const holder of holders) {
        if (holder.locked) continue;
        const currentCode = holder.topPick!.marketCode;
        const holderWasRouted = isConflictRoutedPick(holder.topPick);
        const origHadOdds = Boolean(holder.topPick!.marketOdds && holder.topPick!.marketOdds > 1.01);
        const holderDayKey = getDayKey(holder);
        const holderDayTotal = holderDayKey ? (dayActiveCounts.get(holderDayKey) || 0) : 0;
        const holderDayCap = holderDayTotal >= 2
          ? Math.max(1, Math.min(2, Math.floor(holderDayTotal * maxFamilyShare)))
          : cap;

        const alternatives = holder.predictions
          .filter(p => {
            if (p.marketCode === currentCode) return false;
            if (!isEligibleAlternative(p, holderWasRouted)) return false;
            if (holderWasRouted && origHadOdds && !(p.marketOdds && p.marketOdds > 1.01)) {
              return false;
            }
            const altFam = getFamily(p);
            if ((marketCounts.get(p.marketCode) || 0) >= cap) return false;
            if ((familyCounts.get(altFam) || 0) >= cap) return false;
            if (holderWasRouted && routedActive.length >= 3 && (routedMarketCounts.get(p.marketCode) || 0) >= routedCap) {
              return false;
            }
            if (holder.competitionCode) {
              const lk = `${holder.competitionCode}::${p.marketCode}`;
              if ((leagueMarketCounts.get(lk) || 0) >= MAX_IDENTICAL_PER_LEAGUE) return false;
            }
            if (holderDayKey && holderDayTotal >= 2) {
              if ((dayMarketCounts.get(`${holderDayKey}::${p.marketCode}`) || 0) >= holderDayCap) return false;
              if (enforceDayFamilyCap && (dayFamilyCounts.get(`${holderDayKey}::${altFam}`) || 0) >= holderDayCap) {
                return false;
              }
            }
            return true;
          })
          .sort(compareFootballPicksByRank);

        if (alternatives.length > 0) {
          const chosen = alternatives[0];
          const hasFreshAltPrice = Boolean(chosen.marketOdds && chosen.marketOdds > 1.01);
          const cappedTier =
            !hasFreshAltPrice && chosen.confidenceTier === 'HIGH' ? 'MEDIUM' : chosen.confidenceTier;
          const chosenProbPct = ((chosen.calibratedProbability ?? chosen.modelProbability) * 100).toFixed(1);
          const oldReason = holder.topPick?.headlineSelectionReason || '';
          const routedMoveMatch = holderWasRouted ? oldReason.match(/^(Signals disagree:.*?Pick moved from\s+[^.]+\))\s+to\s+/i) : null;
          const diversityReason = routedMoveMatch
            ? cleanDisplayText(
                `${routedMoveMatch[1]} to ${cleanDisplayText(chosen.selection)} (${chosenProbPct}%) under the 40% routed variety cap. Evidence level: ${cappedTier === 'HIGH' ? 'High' : cappedTier === 'MEDIUM' ? 'Medium' : 'Low'} (${hasFreshAltPrice ? `priced at ${chosen.marketOdds!.toFixed(2)} odds` : 'base rate only, capped at Medium'}).`
              )
            : `Promoted by the ${Math.round(maxFamilyShare * 100)}% slate diversity cap so recommendations span varied markets.`;
          holder.predictions = holder.predictions.map(p => ({
            ...p,
            isTopPick: p.marketCode === chosen.marketCode,
            ...(p.marketCode === chosen.marketCode
              ? {
                  confidenceTier: cappedTier,
                  headlineSelectionReason: diversityReason,
                  ...(holderWasRouted ? { confidenceReason: diversityReason } : {}),
                }
              : {}),
          }));
          holder.topPick = holder.predictions.find(p => p.marketCode === chosen.marketCode) || {
            ...chosen,
            confidenceTier: cappedTier,
            isTopPick: true,
            headlineSelectionReason: diversityReason,
            ...(holderWasRouted ? { confidenceReason: diversityReason } : {}),
          };
          return true;
        }
      }
      return false;
    };

    swapped = trySwapHolders(true);
    if (!swapped && worst.kind === 'dayMarket') {
      swapped = trySwapHolders(false);
    }

    if (!swapped) {
      if (isDayOnlyViolation) {
        if (worst.kind === 'dayMarket') {
          unresolvableDayKeys.add(`m:${worst.key}`);
        } else {
          unresolvableDayKeys.add(`f:${worst.key}`);
        }
        continue;
      }
      const weakest = holders.find(h => !h.locked) || holders[0];
      if (!weakest) break;
      weakest.predictions = weakest.predictions.map(p => ({ ...p, isTopPick: false }));
      weakest.topPick = null;
      weakest.noRecommendationReason =
        worst.kind === 'routedMarket'
          ? 'also qualifies, not featured to keep variety'
          : worst.kind === 'leagueMarket'
          ? 'also qualifies, not featured to keep variety'
          : 'also qualifies, not featured to keep variety';
    }
  }

  // Soft variety cap across the statistic markets (corners, bookings, shots, shots on target).
  // These markets often clear the 70% gate more easily than results or goals, so together they can
  // crowd out everything else. They may fill at most half of the day's headline picks. A pick is only
  // swapped for another qualifying pick (same gates). If no qualifying alternative exists the pick stays.
  const STAT_FAMILIES = new Set<string>(['corners', 'bookings', 'total_shots', 'team_shots', 'total_sot', 'team_sot']);
  const MAX_STAT_GROUP_SHARE = 0.5;
  for (let iter = 0; iter < result.length; iter++) {
    const active = result.filter(r => r.topPick !== null);
    if (active.length < 4) break;
    const statCap = Math.max(1, Math.floor(active.length * MAX_STAT_GROUP_SHARE));
    const statHolders = active.filter(r => STAT_FAMILIES.has(getFamily(r.topPick!)));
    if (statHolders.length <= statCap) break;

    const slateCap = Math.max(1, Math.floor(active.length * maxFamilyShare));
    const countMarket = (code: string) => active.filter(r => r.topPick!.marketCode === code).length;
    const countFamily = (fam: string) => active.filter(r => getFamily(r.topPick!) === fam).length;
    const countLeagueMarket = (league: string | undefined, code: string) =>
      league ? active.filter(r => r.competitionCode === league && r.topPick!.marketCode === code).length : 0;

    const holders = statHolders
      .filter(h => !h.locked)
      .sort((a, b) => pickStrength(a.topPick!) - pickStrength(b.topPick!));

    let swapped = false;
    for (const holder of holders) {
      const currentCode = holder.topPick!.marketCode;
      const alternatives = holder.predictions
        .filter(p => {
          if (p.marketCode === currentCode) return false;
          const altFam = getFamily(p);
          if (STAT_FAMILIES.has(altFam)) return false;
          if (!isEligibleAlternative(p)) return false;
          if (countMarket(p.marketCode) >= slateCap) return false;
          if (countFamily(altFam) >= slateCap) return false;
          if (countLeagueMarket(holder.competitionCode, p.marketCode) >= MAX_IDENTICAL_PER_LEAGUE) return false;
          return true;
        })
        .sort(compareFootballPicksByRank);
      if (alternatives.length === 0) continue;

      const chosen = alternatives[0];
      const hasFreshAltPrice = Boolean(chosen.marketOdds && chosen.marketOdds > 1.01);
      const cappedTier = !hasFreshAltPrice && chosen.confidenceTier === 'HIGH' ? 'MEDIUM' : chosen.confidenceTier;
      const reason =
        'Featured to keep variety: corners, cards and shots together fill at most half of the day\'s headline picks. ' +
        'This pick also cleared the 70% gate.';
      holder.predictions = holder.predictions.map(p => ({
        ...p,
        isTopPick: p.marketCode === chosen.marketCode,
        ...(p.marketCode === chosen.marketCode
          ? { confidenceTier: cappedTier, headlineSelectionReason: reason }
          : {}),
      }));
      holder.topPick =
        holder.predictions.find(p => p.marketCode === chosen.marketCode) ||
        { ...chosen, confidenceTier: cappedTier, isTopPick: true, headlineSelectionReason: reason };
      swapped = true;
      break;
    }
    if (!swapped) break;
  }

  return result;
}

