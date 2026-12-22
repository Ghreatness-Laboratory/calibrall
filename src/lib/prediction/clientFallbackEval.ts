// CALIBRALL: Browser-Safe Football Evaluation Fallback & Pure Helper Utilities
// Zero server, database, Supabase, or model parameter JSON imports.

import type {
  ConfidenceTier,
  Fixture,
  FixtureLineupState,
  MarketPrediction,
  PickRevisionRecord,
  SupportedOptionType,
  WrittenMatchExplanation,
} from '@/types';
import type { ContextEvaluationResult } from '@/lib/prediction/contextFactors';
import { cleanDisplayText, displayName } from '@/lib/utils/formatText';

export interface ClientFootballEvaluationPayload {
  topPick: MarketPrediction | null;
  predictions: MarketPrediction[];
  noRecommendationReason?: string;
  writtenExplanation?: WrittenMatchExplanation;
  contextEvaluation?: ContextEvaluationResult;
  rankedOptions?: MarketPrediction[];
  lineupState?: FixtureLineupState | null;
  pickRevisions?: PickRevisionRecord[];
}

export interface DerbyMatchInfo {
  name: string;
  rivals: [string, string];
  intensityMultiplier: number;
}

const KNOWN_DERBIES: DerbyMatchInfo[] = [
  { name: 'North London Derby', rivals: ['Arsenal', 'Tottenham'], intensityMultiplier: 1.25 },
  { name: 'Manchester Derby', rivals: ['Manchester City', 'Manchester United'], intensityMultiplier: 1.22 },
  { name: 'Merseyside Derby', rivals: ['Liverpool', 'Everton'], intensityMultiplier: 1.25 },
  { name: 'London Derby', rivals: ['Arsenal', 'Chelsea'], intensityMultiplier: 1.18 },
  { name: 'North West Derby', rivals: ['Manchester United', 'Liverpool'], intensityMultiplier: 1.22 },
  { name: 'El Clásico', rivals: ['Real Madrid', 'Barcelona'], intensityMultiplier: 1.28 },
  { name: 'Madrid Derby', rivals: ['Real Madrid', 'Atlético Madrid'], intensityMultiplier: 1.24 },
  { name: 'Der Klassiker', rivals: ['Bayern München', 'Borussia Dortmund'], intensityMultiplier: 1.20 },
  { name: 'Derby della Madonnina', rivals: ['Inter', 'Milan'], intensityMultiplier: 1.25 },
  { name: "Derby d'Italia", rivals: ['Juventus', 'Inter'], intensityMultiplier: 1.24 },
  { name: 'Derby della Capitale', rivals: ['Roma', 'Lazio'], intensityMultiplier: 1.28 },
];

export function checkDerby(homeTeam: string, awayTeam: string): DerbyMatchInfo | null {
  const normHome = (homeTeam || '').toLowerCase();
  const normAway = (awayTeam || '').toLowerCase();
  for (const d of KNOWN_DERBIES) {
    const r0 = d.rivals[0].toLowerCase();
    const r1 = d.rivals[1].toLowerCase();
    if ((normHome.includes(r0) && normAway.includes(r1)) || (normHome.includes(r1) && normAway.includes(r0))) {
      return d;
    }
  }
  return null;
}

function isAbstainWrittenExplanation(expl?: WrittenMatchExplanation | null): boolean {
  if (!expl) return false;
  if (expl.activePickMarketCode) return false;
  const status = expl.reasoning?.status;
  if (status === 'abstain' || status === 'thin_history') return true;
  const summaryLower = (expl.oneLineSummary || expl.fullSummary || '').toLowerCase();
  return (
    summaryLower.startsWith('no qualified pick') ||
    summaryLower.startsWith('not enough history') ||
    summaryLower.startsWith('abstained for')
  );
}

function inferOptionTypeFromMarketCode(code: string): SupportedOptionType {
  if (code.startsWith('TEAM_CARDS_')) return 'team_bookings';
  if (code.startsWith('BOOKING_POINTS_')) return 'booking_points';
  if (code.startsWith('CARDS_') || code.includes('BOOKING')) return 'bookings';
  if (code.startsWith('CORNER_HANDICAP_')) return 'corner_handicap';
  if (code.includes('CORNER')) return 'corners';
  if (code.startsWith('FH_MULTI_GOALS_')) return 'first_half_multi_goals';
  if (code.startsWith('TEAM_MULTI_GOALS_')) return 'team_multi_goals';
  if (code.startsWith('MULTI_GOALS_')) return 'multi_goals';
  if (code.startsWith('GOAL_RUN_')) return 'goal_runs';
  if (code.startsWith('FH_GOALS_')) return 'first_half_goals';
  if (code.startsWith('2H_')) return 'second_half_result';
  if (code.startsWith('HSH_')) return 'highest_scoring_half';
  if (code.startsWith('BTTS_')) return 'both_teams_to_score';
  if (code.startsWith('DC_')) return 'double_chance';
  if (code.startsWith('DNB_')) return 'draw_no_bet';
  if (code.startsWith('AH_')) return 'asian_handicap';
  if (code.startsWith('1X2_DRAW')) return 'draw';
  if (code.startsWith('1X2_')) return 'win';
  return 'over_under_goals';
}

function inferMarketFamily(optionType: SupportedOptionType, code: string): string {
  if (optionType === 'corners' || optionType === 'corner_handicap') return 'corners';
  if (optionType === 'bookings' || optionType === 'team_bookings' || optionType === 'booking_points') return 'bookings';
  if (optionType === 'multi_goals' || optionType === 'team_multi_goals' || optionType === 'first_half_multi_goals') return 'multi_goals';
  if (optionType === 'goal_runs') return 'goal_runs';
  if (optionType === 'win' || optionType === 'draw' || optionType === 'double_chance' || optionType === 'draw_no_bet') return 'result';
  if (code.startsWith('BTTS_')) return 'btts';
  return 'goals';
}

/**
 * Reconstructs a lightweight football evaluation strictly from stored `fixture.writtenExplanation`
 * when an offline localStorage cache lacks `footballEvaluations[fixture.id]`.
 */
export function synthesizeClientFallbackFootballEval(
  fixture: Fixture
): ClientFootballEvaluationPayload {
  const expl = fixture.writtenExplanation;
  if (!expl) {
    return {
      topPick: null,
      predictions: [],
      noRecommendationReason: fixture.noRecommendationReason || fixture.serverStats?.noRecommendationReason,
    };
  }

  if (isAbstainWrittenExplanation(expl)) {
    return {
      topPick: null,
      predictions: [],
      noRecommendationReason: cleanDisplayText(
        String(expl.reasoning?.reason || fixture.noRecommendationReason || 'No qualified pick')
      ),
      writtenExplanation: expl,
    };
  }

  const predictions: MarketPrediction[] = [];
  let topPick: MarketPrediction | null = null;

  if (expl.activePickMarketCode && expl.activePickSelection) {
    const prob =
      typeof expl.activePickProbability === 'number' && Number.isFinite(expl.activePickProbability)
        ? expl.activePickProbability
        : typeof expl.calibratedProbability === 'number' && Number.isFinite(expl.calibratedProbability)
        ? expl.calibratedProbability
        : null;

    if (prob !== null) {
      const code = expl.activePickMarketCode;
      const optionType = inferOptionTypeFromMarketCode(code);
      const storedTop = expl.reasoning?.topPick;
      const marketCategory = storedTop?.marketCategory || 'total_goals';
      const tier = expl.activePickTier || expl.confidenceTier || 'MEDIUM';

      topPick = {
        id: `${fixture.id}_${code}`,
        fixtureId: fixture.id,
        marketCode: code,
        optionType,
        marketCategory,
        marketFamily: inferMarketFamily(optionType, code),
        marketScope: expl.activePickMarketScope
          ? cleanDisplayText(expl.activePickMarketScope)
          : storedTop?.marketScope
          ? cleanDisplayText(storedTop.marketScope)
          : undefined,
        marketName: storedTop?.marketName
          ? cleanDisplayText(storedTop.marketName)
          : cleanDisplayText(expl.activePickMarketScope || code),
        selection: cleanDisplayText(expl.activePickSelection),
        line: typeof storedTop?.line === 'number' ? storedTop.line : undefined,
        period: storedTop?.period || 'REGULAR_TIME',
        settlementRule: cleanDisplayText(expl.activePickSelection),
        modelProbability: Number(prob.toFixed(4)),
        rawModelProbability:
          typeof expl.rawProbability === 'number' && Number.isFinite(expl.rawProbability)
            ? Number(expl.rawProbability.toFixed(4))
            : Number(prob.toFixed(4)),
        calibratedProbability: Number(prob.toFixed(4)),
        baselineProbability: Number(prob.toFixed(4)),
        edgeOverBaseline: 0,
        isValidated: true,
        validationStatus: 'validated',
        riskTier: tier === 'HIGH' ? 'SAFE' : tier === 'MEDIUM' ? 'MODERATE' : 'RISKY',
        confidenceTier: tier as ConfidenceTier,
        confidenceScore: Math.round(prob * 100),
        plainEnglishReason: cleanDisplayText(expl.oneLineSummary),
        isTopPick: true,
        headlineSelectionReason: expl.headlineSelectionReason
          ? cleanDisplayText(expl.headlineSelectionReason)
          : undefined,
        modelConfidence: tier === 'HIGH' ? 'HIGH' : tier === 'MEDIUM' ? 'MODERATE' : 'LOW',
        qualificationStatus: 'QUALIFIED_PROBABILITY',
        rankingScore: Number((prob * 100).toFixed(2)),
        settlementStatus: 'PENDING',
        evidenceTier: tier === 'HIGH' ? 'Tier 2: High Probability' : 'Tier 3: Qualified Probability',
        dataQualityScore: 0.85,
        isProbabilityBasedAnalysis: true,
        stateTags: [],
        lineupStatus: 'pre-lineup',
        topFactorContributions: [],
        ...(expl.reasoning?.cardsEvidence || fixture.serverStats?.homeVenueCardedSample
          ? {
              evidence: {
                ...(expl.reasoning?.cardsEvidence
                  ? { cardsEvidence: expl.reasoning.cardsEvidence }
                  : {}),
              },
            }
          : {}),
        writtenExplanation: expl,
      };
      predictions.push(topPick);
    }
  }

  return {
    topPick,
    predictions,
    noRecommendationReason: topPick
      ? undefined
      : cleanDisplayText(String(fixture.noRecommendationReason || expl.oneLineSummary || 'No qualified pick')),
    writtenExplanation: expl,
  };
}

/**
 * Lightweight browser-safe explanation builder when a user selects a non-headline
 * market focus chip (such as Multi goals or Goal runs) on the Fixtures board.
 */
export function buildFocusedPickExplanation(
  fixture: Fixture,
  focusedPick: MarketPrediction,
  baseExplanation?: WrittenMatchExplanation
): WrittenMatchExplanation {
  const home = cleanDisplayText(displayName(fixture.homeTeam));
  const away = cleanDisplayText(displayName(fixture.awayTeam));
  const prob = focusedPick.calibratedProbability ?? focusedPick.modelProbability;
  const probPct = `${(prob * 100).toFixed(1)}%`;
  const sel = cleanDisplayText(focusedPick.selection);
  const scope = cleanDisplayText(focusedPick.marketScope || focusedPick.marketName || '');
  const summary = focusedPick.plainEnglishReason
    ? cleanDisplayText(focusedPick.plainEnglishReason)
    : `${sel} for ${home} vs ${away}${scope ? ` (${scope})` : ''} carries a ${probPct} calibrated probability.`;

  const tier = focusedPick.confidenceTier || (prob >= 0.7 ? 'HIGH' : prob >= 0.55 ? 'MEDIUM' : 'LOW');

  if (baseExplanation?.tierLocked) {
    return {
      ...baseExplanation,
      activePickMarketCode: focusedPick.marketCode,
      activePickSelection: sel,
      activePickMarketScope: scope || baseExplanation.activePickMarketScope,
      activePickProbability: prob,
      activePickTier: tier,
      calibratedProbability: prob,
      confidenceTier: tier,
      oneLineSummary: baseExplanation.dailySummaryLimitReached ? baseExplanation.oneLineSummary : summary,
      fullSummary: '',
      driverTiles: [],
      reasoning: {},
      alternates: [],
      marketBoard: [],
      tierLocked: true,
      dailySummaryLimitReached: Boolean(baseExplanation.dailySummaryLimitReached),
      generatedAt: baseExplanation.generatedAt || new Date().toISOString(),
    };
  }

  return {
    ...(baseExplanation || {
      fixtureId: fixture.id,
      modelVersion: 'calibrall_client_focus',
      headlineSelectionReason: focusedPick.headlineSelectionReason,
      driverTiles: [],
      alternates: [],
      marketBoard: [],
      reasoning: {},
      generatedAt: new Date().toISOString(),
    }),
    fixtureId: fixture.id,
    activePickMarketCode: focusedPick.marketCode,
    activePickSelection: sel,
    activePickMarketScope: scope || baseExplanation?.activePickMarketScope,
    activePickProbability: prob,
    activePickTier: tier,
    calibratedProbability: prob,
    confidenceTier: tier,
    oneLineSummary: summary,
    fullSummary: summary,
    tierLocked: baseExplanation?.tierLocked,
    dailySummaryLimitReached: baseExplanation?.dailySummaryLimitReached,
    generatedAt: baseExplanation?.generatedAt || new Date().toISOString(),
  };
}
