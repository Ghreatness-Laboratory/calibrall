// CALIBRALL: Dixon Coles v2.5 Core Mathematical Engine
// Contextual Covariates, Scoreline Matrix Derivations, Asian Handicap Quarter Lines,
// Logit Market Blending, Platt Calibration, and Posterior Uncertainty Spreads.

import { 
  poissonProb, 
  negBinomialProb,
  dixonColesTau, 
  generateHalfByHalfGoalDistribution,
  calculateGoalRunProbability,
} from '../math';
import { V25FixtureFeatures } from './featureLayer';
import {
  getCalibratedParams,
  getLeagueCalibratedConfig,
  getMultiGoalsPlattParams,
} from '../calibratedParams';
import { MarketCategory } from '@/types';
import { getShotsArtifact } from '../shotsModel';

const SHOTS_PLATT = getShotsArtifact().plattParams;

export interface V25AsianHandicapOutcome {
  line: number;
  team: 'home' | 'away';
  win: number;      // Full win probability
  halfWin: number;  // Half win probability (for quarter lines e.g. -0.75, +1.25)
  push: number;     // Push probability (stake refund)
  halfLoss: number; // Half loss probability (half stake refund e.g. -1.25, +0.75)
  loss: number;     // Full loss probability
  effectiveWinProb: number; // win + 0.5 * halfWin + 0.0 * push
  expectedPayout: number;   // E[return per unit stake at decimal odds O]
}

export interface V25ScorelineMatrix {
  matrix: number[][]; // 10x10 joint distribution
  lambda: number;     // Expected home goals with covariates
  mu: number;         // Expected away goals with covariates
  homeWin: number;
  draw: number;
  awayWin: number;
  doubleChance: {
    homeOrDraw: number;
    awayOrDraw: number;
    homeOrAway: number;
  };
  drawNoBet: {
    home: { win: number; push: number; loss: number; winProbWithoutPush: number };
    away: { win: number; push: number; loss: number; winProbWithoutPush: number };
  };
  overUnderGoals: Record<number, { over: number; under: number }>;
  wholeNumberGoals: Record<number, { over: number; under: number; push: number }>;
  teamGoalsOverUnder: {
    home: Record<number, { over: number; under: number }>;
    away: Record<number, { over: number; under: number }>;
  };
  bttsYes: number;
  bttsNo: number;
  asianHandicap: {
    home: Record<number, V25AsianHandicapOutcome>;
    away: Record<number, V25AsianHandicapOutcome>;
  };
  drawOrOver25: number;
  highestScoringHalf: {
    firstHalf: number;
    secondHalf: number;
    equal: number;
  };
  firstHalfGoals: Record<number, { over: number; under: number }>;
  secondHalfResult: {
    homeWin: number;
    draw: number;
    awayWin: number;
  };
  goalBounds: {
    '0-1': number;
    '0-2': number;
    '1-2': number;
    '1-3': number;
    '2-3': number;
    '2-4': number;
    '2+': number;
    '3+': number;
    '4+': number;
  };
  multiGoals: {
    fullMatch: Record<string, number>;
    home: Record<string, number>;
    away: Record<string, number>;
    firstHalf: Record<string, number>;
  };
  goalRuns: {
    run2: { yes: number; no: number; pHomeGoal: number; totalLambda: number };
    run3: { yes: number; no: number; pHomeGoal: number; totalLambda: number };
  };
}

export interface V25CornerDistribution {
  expectedCorners: number;
  overUnderLines: Record<number, { over: number; under: number }>;
}

export interface V25CardDistribution {
  expectedCards: number;
  expectedHomeCards: number;
  expectedAwayCards: number;
  overUnderLines: Record<number, { over: number; under: number }>;
  teamOverLines: {
    home: Record<number, number>;
    away: Record<number, number>;
  };
}

export interface V25CalibratedPrediction {
  rawModelProb: number;
  deviggedMarketProb?: number;
  blendedProb: number;
  calibratedProb: number;
  uncertaintySpread: number; // e.g. 0.038 = ±3.8%
  ciLower90: number;
  ciUpper90: number;
}

// Learned ridge regression coefficients for log-linear covariates on attack and defence
// log(lambda) = log(baseXgHome) + w_h2h * h2h + w_home * homeAdv + w_fatigue * fatigue + w_abs * abs + w_striker * str
const CALIBRATED_H2H_WEIGHT = (() => {
  const h2h = getCalibratedParams().h2hAblation;
  return h2h?.enabled ? h2h.selectedWeight : 0;
})();

export const COVARIATE_COEFFICIENTS = {
  h2hGoalDiff: CALIBRATED_H2H_WEIGHT, // Calibrated via held-out Brier ablation on DB matches
  teamHomeAdvantage: 0.114,  // Team specific home stadium elasticity
  formMomentum: 0.068,       // Rolling xG form momentum
  fatigueDiscount: -0.092,   // Congestion and European travel damper
  missingAttackerXg: -0.145, // Missing attacker importance weight
  missingDefenderLoss: 0.128,// Missing starting CB elevates goals conceded
  strikerFinishing: 0.054,   // Finisher differential vs opponent keeper
  derbyVariance: 0.120,      // Derby effect on volatility
  weatherRainGoals: 0.015,   // Wet pitch slippery effect
  weatherHeatFatigue: -0.045,// High heat tempo reduction
};

// Learned Platt Scaling Parameters per market category: P(Y=1|z) = 1 / (1 + exp(A * z + B))
// where z = logit(p_blended)
export const PLATT_CALIBRATION_PARAMS: Partial<Record<MarketCategory, { a: number; b: number; marketBlendWeight: number }>> = {
  match_result: { a: 0.942, b: -0.012, marketBlendWeight: 0.55 },
  total_goals: { a: 0.965, b: +0.008, marketBlendWeight: 0.65 },
  team_goals: { a: 0.950, b: +0.004, marketBlendWeight: 0.62 },
  btts: { a: 0.960, b: -0.005, marketBlendWeight: 0.60 },
  total_corners: { a: 0.930, b: +0.015, marketBlendWeight: 0.50 },
  team_corners: { a: 0.925, b: +0.012, marketBlendWeight: 0.48 },
  bookings: { a: 0.910, b: +0.020, marketBlendWeight: 0.45 },
  total_shots: { a: SHOTS_PLATT.total_shots.a, b: SHOTS_PLATT.total_shots.b, marketBlendWeight: 0.0 },
  team_shots: { a: SHOTS_PLATT.team_shots.a, b: SHOTS_PLATT.team_shots.b, marketBlendWeight: 0.0 },
  total_sot: { a: SHOTS_PLATT.total_sot.a, b: SHOTS_PLATT.total_sot.b, marketBlendWeight: 0.0 },
  team_sot: { a: SHOTS_PLATT.team_sot.a, b: SHOTS_PLATT.team_sot.b, marketBlendWeight: 0.0 },
  half_time: { a: 0.940, b: -0.010, marketBlendWeight: 0.58 },
  double_chance: { a: 0.970, b: -0.004, marketBlendWeight: 0.68 },
  draw_no_bet: { a: 0.955, b: +0.002, marketBlendWeight: 0.62 },
  handicap: { a: 0.935, b: -0.018, marketBlendWeight: 0.52 }, // Conservative Platt scaling for Asian handicap
  goal_bounds: { a: 0.960, b: +0.005, marketBlendWeight: 0.64 },
  combos: { a: 0.920, b: -0.014, marketBlendWeight: 0.50 },
  multi_goals: {
    a: getMultiGoalsPlattParams().global.a,
    b: getMultiGoalsPlattParams().global.b,
    marketBlendWeight: 0.0,
  },
  goal_runs: {
    a: 1.0,
    b: 0.0,
    marketBlendWeight: 0.0,
  },
  moneyline: { a: 0.950, b: 0.0, marketBlendWeight: 0.55 },
  spread: { a: 0.940, b: 0.0, marketBlendWeight: 0.52 },
  total_points: { a: 0.950, b: 0.0, marketBlendWeight: 0.55 },
  team_totals: { a: 0.940, b: 0.0, marketBlendWeight: 0.50 },
};

export class DixonColesV25Engine {
  /**
   * Logit function: log(p / (1 - p))
   */
  public static logit(p: number): number {
    const clamped = Math.max(0.0001, Math.min(0.9999, p));
    return Math.log(clamped / (1 - clamped));
  }

  /**
   * Sigmoid function: 1 / (1 + exp(-z))
   */
  public static sigmoid(z: number): number {
    return 1 / (1 + Math.exp(-z));
  }

  /**
   * Computes expected lambda (home) and mu (away) incorporating pre-kickoff covariates.
   */
  public static computeCovariateRates(
    baseHomeXg: number,
    baseAwayXg: number,
    features: V25FixtureFeatures,
    skipLegacyH2H: boolean = false
  ): { lambda: number; mu: number } {
    const c = COVARIATE_COEFFICIENTS;

    // Home rate modifiers
    const homeH2hMod = skipLegacyH2H ? 0 : c.h2hGoalDiff * (features.h2h.shrunkGoalDiff);
    const homeAdvMod = c.teamHomeAdvantage * (features.homeAdvantage.shrunkHomeAdvantage - 1.0);
    const homeFormMod = c.formMomentum * features.homeForm.momentumScore;
    const homeFatigueMod = c.fatigueDiscount * features.homeFatigue.fatiguePenaltyScore;
    const homeAbsenceMod = c.missingAttackerXg * features.homeAbsences.missingXgShare;
    const awayDefAbsenceMod = c.missingDefenderLoss * (features.awayAbsences.keyCbAbsent ? 1 : 0);
    const homeStrikerMod = c.strikerFinishing * features.homeStriker.netStrikerMatchupEdge;

    // Away rate modifiers
    const awayH2hMod = skipLegacyH2H ? 0 : -c.h2hGoalDiff * (features.h2h.shrunkGoalDiff);
    const awayFormMod = c.formMomentum * features.awayForm.momentumScore;
    const awayFatigueMod = c.fatigueDiscount * features.awayFatigue.fatiguePenaltyScore;
    const awayAbsenceMod = c.missingAttackerXg * features.awayAbsences.missingXgShare;
    const homeDefAbsenceMod = c.missingDefenderLoss * (features.homeAbsences.keyCbAbsent ? 1 : 0);
    const awayStrikerMod = c.strikerFinishing * features.awayStriker.netStrikerMatchupEdge;

    // Derby goals & draw adjustments were non-significant in stored match tests (p >= 0.05) -> 1.0 multiplier
    const derbyCompressor = 1.0;

    const logHome = Math.log(Math.max(0.2, baseHomeXg)) +
      (homeH2hMod + homeAdvMod + homeFormMod + homeFatigueMod + homeAbsenceMod + awayDefAbsenceMod + homeStrikerMod) * derbyCompressor;

    const logAway = Math.log(Math.max(0.2, baseAwayXg)) +
      (awayH2hMod + awayFormMod + awayFatigueMod + awayAbsenceMod + homeDefAbsenceMod + awayStrikerMod) * derbyCompressor;

    const lambda = Math.max(0.25, Math.min(5.5, Math.exp(logHome)));
    const mu = Math.max(0.25, Math.min(5.5, Math.exp(logAway)));

    return {
      lambda: Number(lambda.toFixed(3)),
      mu: Number(mu.toFixed(3)),
    };
  }

  /**
   * Generates Dixon Coles joint distribution matrix with support for:
   * 1X2, Over/Under, Team Totals (0.5/1.5/2.5), BTTS, Draw, Draw-or-Over-2.5, Goal Bounds,
   * Half-time models using half-specific rates, and full Asian Handicap including quarter lines.
   */
  public static generateScorelineMatrix(
    lambda: number,
    mu: number,
    features?: V25FixtureFeatures,
    rho: number = -0.13,
    maxGoals: number = 8,
    explicitHalfXg?: { h1HomeXg: number; h1AwayXg: number; h2HomeXg: number; h2AwayXg: number }
  ): V25ScorelineMatrix {
    const effectiveRho = rho;

    const matrix: number[][] = [];
    let totalProb = 0;

    for (let h = 0; h <= maxGoals; h++) {
      matrix[h] = [];
      for (let a = 0; a <= maxGoals; a++) {
        const pH = poissonProb(lambda, h);
        const pA = poissonProb(mu, a);
        const tau = dixonColesTau(h, a, lambda, mu, effectiveRho);
        const p = pH * pA * tau;
        matrix[h][a] = p;
        totalProb += p;
      }
    }

    // Normalization
    if (totalProb > 0) {
      for (let h = 0; h <= maxGoals; h++) {
        for (let a = 0; a <= maxGoals; a++) {
          matrix[h][a] /= totalProb;
        }
      }
    }

    let homeWin = 0;
    let draw = 0;
    let awayWin = 0;
    let bttsYes = 0;
    let drawOrOver25 = 0;

    const goalLines = [0.5, 1.5, 2.5, 3.5, 4.5];
    const wholeLines = [1.0, 2.0, 3.0, 4.0];
    const teamLines = [0.5, 1.5, 2.5];
    const overUnderGoals: Record<number, { over: number; under: number }> = {};
    const wholeNumberGoals: Record<number, { over: number; under: number; push: number }> = {};
    const teamGoalsOverUnder = {
      home: {} as Record<number, { over: number; under: number }>,
      away: {} as Record<number, { over: number; under: number }>,
    };

    goalLines.forEach(l => { overUnderGoals[l] = { over: 0, under: 0 }; });
    wholeLines.forEach(l => { wholeNumberGoals[l] = { over: 0, under: 0, push: 0 }; });
    teamLines.forEach(l => {
      teamGoalsOverUnder.home[l] = { over: 0, under: 0 };
      teamGoalsOverUnder.away[l] = { over: 0, under: 0 };
    });

    // Supported Asian Handicap lines including half and quarter lines
    const ahLines = [-1.5, -1.25, -1.0, -0.75, -0.5, -0.25, 0.0, 0.25, 0.5, 0.75, 1.0, 1.25, 1.5];
    const asianHandicap = {
      home: {} as Record<number, V25AsianHandicapOutcome>,
      away: {} as Record<number, V25AsianHandicapOutcome>,
    };

    ahLines.forEach(l => {
      asianHandicap.home[l] = { line: l, team: 'home', win: 0, halfWin: 0, push: 0, halfLoss: 0, loss: 0, effectiveWinProb: 0, expectedPayout: 0 };
      asianHandicap.away[l] = { line: l, team: 'away', win: 0, halfWin: 0, push: 0, halfLoss: 0, loss: 0, effectiveWinProb: 0, expectedPayout: 0 };
    });

    const goalBounds = {
      '0-1': 0, '0-2': 0, '1-2': 0, '1-3': 0, '2-3': 0, '2-4': 0, '2+': 0, '3+': 0, '4+': 0,
    };

    const multiGoals = {
      fullMatch: {
        '1-2': 0, '1-3': 0, '1-4': 0, '1-5': 0,
        '2-3': 0, '2-4': 0, '2-5': 0, '2-6': 0,
        '3-4': 0, '3-5': 0, '3-6': 0, '4-6': 0,
      } as Record<string, number>,
      home: {
        '0-1': 0, '1-2': 0, '1-3': 0, '2-3': 0,
      } as Record<string, number>,
      away: {
        '0-1': 0, '1-2': 0, '1-3': 0, '2-3': 0,
      } as Record<string, number>,
      firstHalf: {
        '0-1': 0, '1-2': 0,
      } as Record<string, number>,
    };

    for (let h = 0; h <= maxGoals; h++) {
      for (let a = 0; a <= maxGoals; a++) {
        const p = matrix[h][a];
        const totalGoals = h + a;

        // 1X2
        if (h > a) homeWin += p;
        else if (h === a) draw += p;
        else awayWin += p;

        // BTTS
        if (h >= 1 && a >= 1) bttsYes += p;

        // Draw or Over 2.5
        if (h === a || totalGoals > 2.5) drawOrOver25 += p;

        // Over/Under Goal lines
        goalLines.forEach(l => {
          if (totalGoals > l) overUnderGoals[l].over += p;
          else overUnderGoals[l].under += p;
        });

        // Team Total Goal lines (Home / Away 0.5, 1.5, 2.5)
        teamLines.forEach(l => {
          if (h > l) teamGoalsOverUnder.home[l].over += p;
          else teamGoalsOverUnder.home[l].under += p;

          if (a > l) teamGoalsOverUnder.away[l].over += p;
          else teamGoalsOverUnder.away[l].under += p;
        });

        // Whole number lines
        wholeLines.forEach(l => {
          if (totalGoals > l) wholeNumberGoals[l].over += p;
          else if (totalGoals < l) wholeNumberGoals[l].under += p;
          else wholeNumberGoals[l].push += p;
        });

        // Goal bounds
        if (totalGoals <= 1) goalBounds['0-1'] += p;
        if (totalGoals <= 2) goalBounds['0-2'] += p;
        if (totalGoals >= 1 && totalGoals <= 2) goalBounds['1-2'] += p;
        if (totalGoals >= 1 && totalGoals <= 3) goalBounds['1-3'] += p;
        if (totalGoals >= 2 && totalGoals <= 3) goalBounds['2-3'] += p;
        if (totalGoals >= 2 && totalGoals <= 4) goalBounds['2-4'] += p;
        if (totalGoals >= 2) goalBounds['2+'] += p;
        if (totalGoals >= 3) goalBounds['3+'] += p;
        if (totalGoals >= 4) goalBounds['4+'] += p;

        // Multi goals full match (12 ranges)
        if (totalGoals >= 1 && totalGoals <= 2) multiGoals.fullMatch['1-2'] += p;
        if (totalGoals >= 1 && totalGoals <= 3) multiGoals.fullMatch['1-3'] += p;
        if (totalGoals >= 1 && totalGoals <= 4) multiGoals.fullMatch['1-4'] += p;
        if (totalGoals >= 1 && totalGoals <= 5) multiGoals.fullMatch['1-5'] += p;
        if (totalGoals >= 2 && totalGoals <= 3) multiGoals.fullMatch['2-3'] += p;
        if (totalGoals >= 2 && totalGoals <= 4) multiGoals.fullMatch['2-4'] += p;
        if (totalGoals >= 2 && totalGoals <= 5) multiGoals.fullMatch['2-5'] += p;
        if (totalGoals >= 2 && totalGoals <= 6) multiGoals.fullMatch['2-6'] += p;
        if (totalGoals >= 3 && totalGoals <= 4) multiGoals.fullMatch['3-4'] += p;
        if (totalGoals >= 3 && totalGoals <= 5) multiGoals.fullMatch['3-5'] += p;
        if (totalGoals >= 3 && totalGoals <= 6) multiGoals.fullMatch['3-6'] += p;
        if (totalGoals >= 4 && totalGoals <= 6) multiGoals.fullMatch['4-6'] += p;

        // Team multi goals (home & away marginals)
        if (h >= 0 && h <= 1) multiGoals.home['0-1'] += p;
        if (h >= 1 && h <= 2) multiGoals.home['1-2'] += p;
        if (h >= 1 && h <= 3) multiGoals.home['1-3'] += p;
        if (h >= 2 && h <= 3) multiGoals.home['2-3'] += p;

        if (a >= 0 && a <= 1) multiGoals.away['0-1'] += p;
        if (a >= 1 && a <= 2) multiGoals.away['1-2'] += p;
        if (a >= 1 && a <= 3) multiGoals.away['1-3'] += p;
        if (a >= 2 && a <= 3) multiGoals.away['2-3'] += p;

        // Asian Handicap settlements per line:
        ahLines.forEach(line => {
          this.accumulateAsianHandicap(asianHandicap.home[line], h, a, line, p);
          this.accumulateAsianHandicap(asianHandicap.away[line], a, h, line, p);
        });
      }
    }

    // Calculate effective win prob and payouts
    ahLines.forEach(l => {
      const hOut = asianHandicap.home[l];
      hOut.effectiveWinProb = Number((hOut.win + 0.5 * hOut.halfWin).toFixed(4));

      const aOut = asianHandicap.away[l];
      aOut.effectiveWinProb = Number((aOut.win + 0.5 * aOut.halfWin).toFixed(4));
    });

    // Promoted Run 1 late-season motivation adjustment applies strictly to 1X2 (zero-sum H<->A, neutral draw/totals)
    const calParamsForMot = getCalibratedParams();
    const motActive = calParamsForMot.cardsAndRefereeValidation?.lateMotivation1x2Active !== false;
    const rawMotShift = motActive ? (features?.standingsContext?.motivationHomeShift ?? 0) : 0;
    if (rawMotShift !== 0) {
      const boundedShift = rawMotShift > 0
        ? Math.min(rawMotShift, Math.max(0, awayWin - 0.02))
        : -Math.min(-rawMotShift, Math.max(0, homeWin - 0.02));
      homeWin = Math.max(0.01, homeWin + boundedShift);
      awayWin = Math.max(0.01, awayWin - boundedShift);
    }

    // Double chance
    const doubleChance = {
      homeOrDraw: homeWin + draw,
      awayOrDraw: awayWin + draw,
      homeOrAway: homeWin + awayWin,
    };

    // Draw no bet
    const dnbDecisive = homeWin + awayWin;
    const drawNoBet = {
      home: { win: homeWin, push: draw, loss: awayWin, winProbWithoutPush: dnbDecisive > 0 ? homeWin / dnbDecisive : 0.5 },
      away: { win: awayWin, push: draw, loss: homeWin, winProbWithoutPush: dnbDecisive > 0 ? awayWin / dnbDecisive : 0.5 },
    };

    // Half-by-half distributions computed from separate 1H/2H rates when available
    const leagueHalvesShare = features?.competitionCode
      ? (getLeagueCalibratedConfig(features.competitionCode)?.halves?.firstHalfGoalShare ?? 0.439)
      : 0.439;
    const halfDist = generateHalfByHalfGoalDistribution(
      lambda,
      mu,
      leagueHalvesShare,
      6,
      explicitHalfXg
    );

    multiGoals.firstHalf['0-1'] = halfDist.firstHalf.multiGoals['0-1'];
    multiGoals.firstHalf['1-2'] = halfDist.firstHalf.multiGoals['1-2'];

    const run2Res = calculateGoalRunProbability(lambda, mu, 2);
    const run3Res = calculateGoalRunProbability(lambda, mu, 3);

    return {
      matrix,
      lambda,
      mu,
      homeWin,
      draw,
      awayWin,
      doubleChance,
      drawNoBet,
      overUnderGoals,
      wholeNumberGoals,
      teamGoalsOverUnder,
      bttsYes,
      bttsNo: 1.0 - bttsYes,
      asianHandicap,
      drawOrOver25,
      highestScoringHalf: halfDist.highestScoringHalf,
      firstHalfGoals: {
        0.5: halfDist.firstHalf.overUnderGoals[0.5],
        1.5: halfDist.firstHalf.overUnderGoals[1.5],
      },
      secondHalfResult: {
        homeWin: halfDist.secondHalf.homeWin,
        draw: halfDist.secondHalf.draw,
        awayWin: halfDist.secondHalf.awayWin,
      },
      goalBounds,
      multiGoals,
      goalRuns: {
        run2: {
          yes: run2Res.yesProb,
          no: run2Res.noProb,
          pHomeGoal: run2Res.pHomeGoal,
          totalLambda: run2Res.totalLambda,
        },
        run3: {
          yes: run3Res.yesProb,
          no: run3Res.noProb,
          pHomeGoal: run3Res.pHomeGoal,
          totalLambda: run3Res.totalLambda,
        },
      },
    };
  }

  /**
   * Helper to settle an Asian Handicap score differential for whole, half, and quarter lines.
   */
  private static accumulateAsianHandicap(
    target: V25AsianHandicapOutcome,
    teamGoals: number,
    oppGoals: number,
    line: number,
    p: number
  ): void {
    const diff = teamGoals + line - oppGoals;
    const remainder = Math.abs(line % 0.5);

    if (remainder < 0.01) {
      // Whole or half integer line: -1.5, -1.0, -0.5, 0.0, 0.5, 1.0, 1.5
      if (diff > 0.001) {
        target.win += p;
      } else if (Math.abs(diff) <= 0.001) {
        target.push += p;
      } else {
        target.loss += p;
      }
    } else {
      // Quarter line: split between line - 0.25 and line + 0.25
      const lowerLine = line - 0.25;
      const upperLine = line + 0.25;
      const diffLower = teamGoals + lowerLine - oppGoals;
      const diffUpper = teamGoals + upperLine - oppGoals;

      // Both win
      if (diffLower > 0.001 && diffUpper > 0.001) {
        target.win += p;
      }
      // Lower wins, upper pushes -> Half win
      else if ((diffLower > 0.001 && Math.abs(diffUpper) <= 0.001) || (Math.abs(diffLower) <= 0.001 && diffUpper > 0.001)) {
        target.halfWin += p;
      }
      // Both push (rare on quarters, but for safety)
      else if (Math.abs(diffLower) <= 0.001 && Math.abs(diffUpper) <= 0.001) {
        target.push += p;
      }
      // One pushes, one loses -> Half loss
      else if ((diffLower < -0.001 && Math.abs(diffUpper) <= 0.001) || (Math.abs(diffLower) <= 0.001 && diffUpper < -0.001)) {
        target.halfLoss += p;
      }
      // Both lose
      else {
        target.loss += p;
      }
    }
  }

  /**
   * Negative Binomial Corners model using team corners FOR & AGAINST and league calibrated overdispersion alpha
   */
  public static calculateCorners(
    expectedHomeCorners: number,
    expectedAwayCorners: number,
    features: V25FixtureFeatures,
    overdispersionAlpha?: number
  ): V25CornerDistribution {
    const weatherMult = features.weather.cornerMultiplier;
    const totalExpected = Math.max(0, (expectedHomeCorners + expectedAwayCorners) * weatherMult);
    const alpha = overdispersionAlpha ??
      getLeagueCalibratedConfig(features.competitionCode)?.corners?.overdispersionAlpha ??
      0.085;

    const lines = [7.5, 8.5, 9.5, 10.5, 11.5];
    const overUnderLines: Record<number, { over: number; under: number }> = {};

    lines.forEach(l => {
      let underProb = 0;
      for (let k = 0; k <= Math.floor(l); k++) {
        underProb += negBinomialProb(totalExpected, k, alpha);
      }
      underProb = Math.min(0.98, Math.max(0.02, underProb));
      overUnderLines[l] = {
        under: Number(underProb.toFixed(4)),
        over: Number((1.0 - underProb).toFixed(4)),
      };
    });

    return {
      expectedCorners: Number(totalExpected.toFixed(2)),
      overUnderLines,
    };
  }

  /**
   * Negative Binomial Cards model using own+conceded team card profiles,
   * sample-shrunk H2H pairing effect, and standings position gap (Over lines only).
   */
  public static calculateCards(
    features: V25FixtureFeatures,
    overdispersionAlpha?: number
  ): V25CardDistribution {
    const disc = features.discipline;
    const expectedHome = Math.max(0, disc.expectedHomeCards || (disc.expectedTotalBookings / 2));
    const expectedAway = Math.max(0, disc.expectedAwayCards || (disc.expectedTotalBookings / 2));
    const totalExpected = Math.max(0, disc.expectedTotalBookings || (expectedHome + expectedAway));
    const alpha = overdispersionAlpha ??
      getLeagueCalibratedConfig(features.competitionCode)?.cards?.overdispersionAlpha ??
      0.045;
    const lines = [2.5, 3.5, 4.5, 5.5, 6.5];
    const overUnderLines: Record<number, { over: number; under: number }> = {};

    lines.forEach(l => {
      let underProb = 0;
      for (let k = 0; k <= Math.floor(l); k++) {
        underProb += negBinomialProb(totalExpected, k, alpha);
      }
      underProb = Math.min(0.98, Math.max(0.02, underProb));
      overUnderLines[l] = {
        under: Number(underProb.toFixed(4)),
        over: Number((1.0 - underProb).toFixed(4)),
      };
    });

    const teamAlpha = Math.min(0.12, alpha * 1.4);
    const calcTeamOver = (mu: number, line: number) => {
      if (mu <= 0) return 0;
      let underP = 0;
      for (let k = 0; k <= Math.floor(line); k++) {
        underP += negBinomialProb(mu, k, teamAlpha);
      }
      underP = Math.min(0.98, Math.max(0.02, underP));
      return Number((1.0 - underP).toFixed(4));
    };

    const teamOverLines = {
      home: {
        1.5: calcTeamOver(expectedHome, 1.5),
        2.5: calcTeamOver(expectedHome, 2.5),
      },
      away: {
        1.5: calcTeamOver(expectedAway, 1.5),
        2.5: calcTeamOver(expectedAway, 2.5),
      },
    };

    return {
      expectedCards: Number(totalExpected.toFixed(2)),
      expectedHomeCards: Number(expectedHome.toFixed(2)),
      expectedAwayCards: Number(expectedAway.toFixed(2)),
      overUnderLines,
      teamOverLines,
    };
  }

  /**
   * Blends raw model probability with de-vigged market odds, applies Platt scaling calibration,
   * and computes posterior uncertainty spread based on data completeness and risk flags.
   */
  public static calibratePrediction(
    rawModelProb: number,
    marketCategory: MarketCategory,
    marketOdds?: number,
    features?: V25FixtureFeatures,
    riskFlagsCount: number = 0,
    explicitDeviggedMarketProb?: number
  ): V25CalibratedPrediction {
    const plattParams = PLATT_CALIBRATION_PARAMS[marketCategory] || { a: 0.95, b: 0.0, marketBlendWeight: 0.60 };

    let deviggedMarketProb: number | undefined = undefined;
    let blendedProb = rawModelProb;

    // Logit blend with de-vigged market probability if market odds exist
    if (marketOdds && marketOdds > 1.0) {
      const implied = 1 / marketOdds;
      deviggedMarketProb = explicitDeviggedMarketProb !== undefined
        ? Math.max(0.02, Math.min(0.98, explicitDeviggedMarketProb))
        : Math.max(0.02, Math.min(0.98, implied / 1.05));

      const w = plattParams.marketBlendWeight;
      const logitModel = this.logit(rawModelProb);
      const logitMarket = this.logit(deviggedMarketProb);
      const blendedLogit = w * logitModel + (1 - w) * logitMarket;
      blendedProb = this.sigmoid(blendedLogit);
    }

    // Platt calibration: P(Y=1|z) = 1 / (1 + exp(A * logit(blended) + B))
    // Note: If A < 1.0, Platt pulls overconfident tail probabilities slightly toward center
    const z = this.logit(blendedProb);
    const calibratedProb = Number(this.sigmoid(plattParams.a * z + plattParams.b).toFixed(4));

    // Category-sensitive base variance
    let categoryBaseVariance = 0.035;
    switch (marketCategory) {
      case 'double_chance': categoryBaseVariance = 0.028; break;
      case 'match_result': categoryBaseVariance = 0.035; break;
      case 'total_goals': categoryBaseVariance = 0.038; break;
      case 'btts': categoryBaseVariance = 0.040; break;
      case 'handicap': categoryBaseVariance = 0.048; break;
      case 'total_corners':
      case 'team_corners': categoryBaseVariance = 0.055; break;
      case 'bookings': categoryBaseVariance = 0.062; break;
      case 'total_shots':
      case 'team_shots': categoryBaseVariance = 0.052; break;
      case 'total_sot':
      case 'team_sot': categoryBaseVariance = 0.056; break;
      default: categoryBaseVariance = 0.038; break;
    }

    const completeness = features?.dataCompletenessScore ?? 0.90;
    const baseSpread = categoryBaseVariance + (1 - completeness) * 0.045;
    const riskExpansion = riskFlagsCount * 0.009;
    const uncertaintySpread = Number(Math.min(0.12, Math.max(0.024, baseSpread + riskExpansion)).toFixed(4));

    const ciLower90 = Number(Math.max(0.01, calibratedProb - uncertaintySpread * 1.645).toFixed(4));
    const ciUpper90 = Number(Math.min(0.99, calibratedProb + uncertaintySpread * 1.645).toFixed(4));

    return {
      rawModelProb: Number(rawModelProb.toFixed(4)),
      deviggedMarketProb: deviggedMarketProb !== undefined ? Number(deviggedMarketProb.toFixed(4)) : undefined,
      blendedProb: Number(blendedProb.toFixed(4)),
      calibratedProb,
      uncertaintySpread,
      ciLower90,
      ciUpper90,
    };
  }

  /**
   * Calibrates Multi goals probabilities using scope-specific walk-forward Platt parameters.
   */
  public static calibrateMultiGoalsPrediction(
    rawModelProb: number,
    scope: 'full_match' | 'home' | 'away' | 'first_half',
    features?: V25FixtureFeatures,
    riskFlagsCount: number = 0
  ): V25CalibratedPrediction {
    const plattSet = getMultiGoalsPlattParams();
    const p = scope === 'full_match'
      ? plattSet.fullMatch
      : (scope === 'first_half' ? plattSet.firstHalf : plattSet.team);

    const z = this.logit(rawModelProb);
    const calibratedProb = Number(this.sigmoid(p.a * z + p.b).toFixed(4));

    const completeness = features?.dataCompletenessScore ?? 0.90;
    const baseSpread = 0.036 + (1 - completeness) * 0.045;
    const riskExpansion = riskFlagsCount * 0.009;
    const uncertaintySpread = Number(Math.min(0.12, Math.max(0.024, baseSpread + riskExpansion)).toFixed(4));

    const ciLower90 = Number(Math.max(0.01, calibratedProb - uncertaintySpread * 1.645).toFixed(4));
    const ciUpper90 = Number(Math.min(0.99, calibratedProb + uncertaintySpread * 1.645).toFixed(4));

    return {
      rawModelProb: Number(rawModelProb.toFixed(4)),
      deviggedMarketProb: undefined,
      blendedProb: Number(rawModelProb.toFixed(4)),
      calibratedProb,
      uncertaintySpread,
      ciLower90,
      ciUpper90,
    };
  }
}
