// CALIBRALL: Basketball Multi-Market Pick Evaluator, Joint Ladders & Recommendation Engine
// Authorized market families (strictly NO quarter markets):
//   Full game: moneyline, spread, game_total, home_total, away_total
//   1st half (only where half scores exist): h1_moneyline, h1_spread, h1_game_total, h1_team_total
// All probabilities derive from the joint bivariate normal (H, A) model and pass through
// per-family post-hoc calibration. Never claims edge/value without a live bookmaker quote.

import {
  BasketballLeague,
  BasketballMarketCategory,
  BasketballMarketCode,
  BASKETBALL_AUTHORIZED_MARKETS,
  BASKETBALL_CATEGORY_LABELS,
} from './markets';
import {
  GameProjection,
  computeNormalOverUnder,
  computeSpreadHomeCover,
  getDistributionForCategory,
  normCdf,
} from './model';
import { calibrateBasketballProbability } from './calibratedParams';
import { cleanDisplayText } from '../utils/formatText';
import { resolveBasketballMarketLabelAndScope } from '../prediction/marketCatalog';
import type { WrittenMatchExplanation } from '@/types';

export type BasketballPickTier = 'HIGH' | 'MEDIUM' | 'SPECULATIVE' | 'ABSTAIN';

export interface BbOddsQuote {
  id: string;
  game_id: string;
  league: BasketballLeague;
  market_category: BasketballMarketCategory;
  side: 'game' | 'home' | 'away';
  line: number;
  over_odds: number | null;
  under_odds: number | null;
  bookmaker: string;
  observed_at: string;
}

export interface BasketballLineLadderOption {
  marketCode: BasketballMarketCode;
  marketCategory: BasketballMarketCategory;
  side: 'game' | 'home' | 'away';
  selection: string;
  line: number;
  rawProbability: number;
  calibratedProbability: number;
  probIntervalPct: number;
  fairOdds: number;
  tier: BasketballPickTier;
  isExperimental: boolean;
}

export interface BasketballCheckedMarketStatus {
  marketCategory: BasketballMarketCategory;
  label: string;
  status: 'PASSED' | 'DROPPED';
  reason: string;
}

export interface BasketballPickCandidate {
  gameId: string;
  league: BasketballLeague;
  season: string;
  kickoffUtc: string | null;
  marketCode: BasketballMarketCode;
  marketCategory: BasketballMarketCategory;
  marketScope: string;
  side: 'game' | 'home' | 'away';
  selection: string;
  line: number;
  projectedMean: number;
  projectedStd: number;
  intervalPts: number; // ± 90% interval half-width in points
  probIntervalPct: number; // ± probability uncertainty interval in percentage points
  rawProbability: number;
  calibratedProbability: number;
  calibratorType?: string;
  calibratorVersion?: string;
  fairOdds: number; // 1 / calibratedProbability (no live price)
  marketOdds: number | null;
  impliedProbability: number | null;
  expectedValue: number | null; // Strictly null when isModelLine === true
  isModelLine: boolean;
  priceSource: string; // Bookmaker name or "Fair odds (no live price)"
  bookmakerName?: string | null;
  oddsRecordedAt?: string | null;
  tier: BasketballPickTier;
  modelConfidence: 'VERY_HIGH' | 'HIGH' | 'MODERATE' | 'LOW';
  qualificationStatus:
    | 'QUALIFIED_VALUE'
    | 'QUALIFIED_PROBABILITY'
    | 'UNQUALIFIED_MARGINAL'
    | 'UNQUALIFIED_HIGH_UNCERTAINTY'
    | 'NO_RECOMMENDATION';
  passedBaselineGate: boolean;
  isExperimental?: boolean;
  isTopPick: boolean;
  evidenceLine: string;
  abstainReason: string | null;
  lineLadder?: BasketballLineLadderOption[];
}

export interface BasketballGameEvaluation {
  gameId: string;
  league: BasketballLeague;
  projection: GameProjection;
  needsHistory: boolean;
  isEarlySeason?: boolean;
  earlySeasonLabel?: 'Early season' | null;
  abstentionReason: string | null;
  topPick: BasketballPickCandidate | null;
  recommendedAlternatives?: BasketballPickCandidate[]; // 2–3 strong alternatives ("Also strong: ...")
  picks: BasketballPickCandidate[];
  checkedMarkets?: BasketballCheckedMarketStatus[];
  writtenExplanation?: WrittenMatchExplanation;
  predictionLocked?: boolean;
  lockedLabel?: string;
}

export const MODEL_LINE_PRICE_LABEL = 'Fair odds (no live price)';
export const BASKETBALL_MODEL_VERSION = 'bb_joint_v2.0';

function roundHalfPoint(x: number): number {
  return Math.round(x - 0.5) + 0.5;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function computeFairOdds(p: number): number {
  const safe = clamp(p, 0.01, 0.99);
  return Math.round((1 / safe) * 100) / 100;
}

/**
 * Estimates honest ± probability interval (percentage points) from distribution spread,
 * sample size, and early-season flag.
 */
function computeProbIntervalPct(proj: GameProjection, distStd: number, cat: BasketballMarketCategory): number {
  const minGames = Math.max(1, Math.min(proj.homeGamesPlayed, proj.awayGamesPlayed));
  const sampleComponent = 12 / Math.sqrt(Math.max(4, minGames)); // ~6% at 4g, ~3.4% at 12g, ~2% at 36g
  const varianceScale =
    cat === 'moneyline' || cat === 'h1_moneyline' ? 0.14 : 0.11;
  const earlyBonus = proj.isEarlySeason ? 2.5 : 0;
  const raw = sampleComponent + Math.min(5.0, distStd * varianceScale) + earlyBonus;
  return Math.round(clamp(raw, 2.5, 14.0) * 10) / 10;
}

/**
 * Normalized variance score used as tie-break (lower = steadier market).
 */
function computeVarianceTieBreakScore(p: BasketballPickCandidate): number {
  const bernoulliVar = p.calibratedProbability * (1 - p.calibratedProbability);
  // Slight preference for full-game markets over higher-variance 1H markets on exact ties
  const periodFactor = p.marketCategory.startsWith('h1_') ? 1.12 : 1.0;
  const spreadFactor = p.marketCategory === 'moneyline' ? 0.96 : p.marketCategory === 'game_total' ? 1.0 : 1.03;
  return bernoulliVar * periodFactor * spreadFactor * Math.max(0.5, p.probIntervalPct / 5);
}

function buildEvidenceLine(
  proj: GameProjection,
  homeName: string,
  awayName: string,
  cat: BasketballMarketCategory,
  side: 'game' | 'home' | 'away',
  line: number,
  mean: number,
  std: number,
  isOverOrHome: boolean,
  marketOdds: number | null
): string {
  const parts: string[] = [];
  const hLabel = cleanDisplayText(homeName);
  const aLabel = cleanDisplayText(awayName);

  if (cat === 'moneyline' || cat === 'h1_moneyline') {
    const scope = cat === 'h1_moneyline' ? '1st half margin' : 'margin';
    const picked = side === 'away' ? aLabel : hLabel;
    const favMargin = side === 'away' ? -mean : mean;
    parts.push(
      `Projected ${scope} favors ${picked} by ${Math.abs(favMargin).toFixed(1)} pts (spread σ ${std.toFixed(1)})`
    );
  } else if (cat === 'spread' || cat === 'h1_spread') {
    const scope = cat === 'h1_spread' ? '1st half margin' : 'margin';
    const picked = side === 'away' ? aLabel : hLabel;
    const signedLine = `${line > 0 ? '+' : ''}${line.toFixed(1)}`;
    parts.push(
      `Model projects ${hLabel} ${mean >= 0 ? '+' : ''}${mean.toFixed(1)} ${scope} vs ${picked} ${signedLine} (σ ${std.toFixed(1)})`
    );
  } else if (cat === 'h1_game_total' || cat === 'h1_team_total') {
    const sharePct = (proj.h1ShareApplied * 100).toFixed(1);
    if (cat === 'h1_game_total') {
      parts.push(
        `1st half projects ${proj.h1HomeMean.toFixed(1)} to ${proj.h1AwayMean.toFixed(1)} (${sharePct}% league H1 share)`
      );
    } else if (side === 'home') {
      parts.push(
        `${hLabel} 1st half projects ${mean.toFixed(1)} pts across ${proj.homeH1GamesPlayed} H1 games (${sharePct}% share)`
      );
    } else {
      parts.push(
        `${aLabel} 1st half projects ${mean.toFixed(1)} pts across ${proj.awayH1GamesPlayed} H1 games (${sharePct}% share)`
      );
    }
  } else if (cat === 'home_total') {
    if (proj.homeAvgScored !== null && proj.awayAvgAllowed !== null) {
      parts.push(
        `${hLabel} averages ${proj.homeAvgScored.toFixed(1)} pts over ${proj.homeGamesPlayed} games vs ${aLabel} allowing ${proj.awayAvgAllowed.toFixed(1)}`
      );
    }
  } else if (cat === 'away_total') {
    if (proj.awayAvgScored !== null && proj.homeAvgAllowed !== null) {
      parts.push(
        `${aLabel} averages ${proj.awayAvgScored.toFixed(1)} pts over ${proj.awayGamesPlayed} games vs ${hLabel} allowing ${proj.homeAvgAllowed.toFixed(1)}`
      );
    }
  } else {
    if (
      proj.homeAvgScored !== null &&
      proj.homeAvgAllowed !== null &&
      proj.awayAvgScored !== null &&
      proj.awayAvgAllowed !== null
    ) {
      parts.push(
        `${hLabel} (${proj.homeAvgScored.toFixed(1)} for, ${proj.homeAvgAllowed.toFixed(1)} against) vs ${aLabel} (${proj.awayAvgScored.toFixed(1)} for, ${proj.awayAvgAllowed.toFixed(1)} against)`
      );
    }
  }

  if (Math.abs(proj.paceAdjustment) >= 0.4 && cat !== 'moneyline' && cat !== 'spread') {
    parts.push(
      `tempo adjustment ${proj.paceAdjustment > 0 ? '+' : ''}${proj.paceAdjustment.toFixed(1)} pts`
    );
  }

  if (proj.neutral) {
    parts.push('neutral court (0 home edge)');
  }

  if (proj.homeIsB2B || proj.awayIsB2B) {
    const b2bTeams = [
      proj.homeIsB2B ? hLabel : null,
      proj.awayIsB2B ? aLabel : null,
    ].filter(Boolean);
    parts.push(`back to back spot for ${b2bTeams.join(' and ')}`);
  }

  if (proj.isEarlySeason) {
    parts.push(`Early season: regressed prior-season ratings with wider ±${(1.6449 * proj.gameTotalStd).toFixed(1)} pt interval`);
  }

  if (cat !== 'moneyline' && cat !== 'h1_moneyline' && cat !== 'spread' && cat !== 'h1_spread') {
    const directionWord = isOverOrHome ? 'above' : 'below';
    parts.push(
      `model projects ${mean.toFixed(1)} ${directionWord} ${line.toFixed(1)}${
        marketOdds ? ` at ${marketOdds.toFixed(2)} decimal odds` : ''
      }`
    );
  } else if (marketOdds) {
    parts.push(`quoted at ${marketOdds.toFixed(2)} decimal odds`);
  }

  return parts.join('; ');
}

function getMarketCodeForCategory(
  cat: BasketballMarketCategory,
  side: 'game' | 'home' | 'away',
  isOverOrHome: boolean
): BasketballMarketCode {
  switch (cat) {
    case 'moneyline':
      return isOverOrHome ? 'ML_HOME' : 'ML_AWAY';
    case 'spread':
      return isOverOrHome ? 'SPREAD_HOME' : 'SPREAD_AWAY';
    case 'h1_moneyline':
      return isOverOrHome ? 'H1_ML_HOME' : 'H1_ML_AWAY';
    case 'h1_spread':
      return isOverOrHome ? 'H1_SPREAD_HOME' : 'H1_SPREAD_AWAY';
    case 'game_total':
      return isOverOrHome ? 'GAME_TOTAL_OVER' : 'GAME_TOTAL_UNDER';
    case 'home_total':
      return isOverOrHome ? 'HOME_TOTAL_OVER' : 'HOME_TOTAL_UNDER';
    case 'away_total':
      return isOverOrHome ? 'AWAY_TOTAL_OVER' : 'AWAY_TOTAL_UNDER';
    case 'h1_game_total':
      return isOverOrHome ? 'H1_TOTAL_OVER' : 'H1_TOTAL_UNDER';
    case 'h1_team_total':
      if (side === 'away') {
        return isOverOrHome ? 'H1_AWAY_TOTAL_OVER' : 'H1_AWAY_TOTAL_UNDER';
      }
      return isOverOrHome ? 'H1_HOME_TOTAL_OVER' : 'H1_HOME_TOTAL_UNDER';
  }
}

function computeTierAndQualification(
  calibratedProb: number,
  passedBaseline: boolean,
  needsHistory: boolean,
  expectedValue: number | null,
  hasRealOdds: boolean
): {
  tier: BasketballPickTier;
  modelConfidence: 'VERY_HIGH' | 'HIGH' | 'MODERATE' | 'LOW';
  qualificationStatus: BasketballPickCandidate['qualificationStatus'];
} {
  if (needsHistory) {
    return {
      tier: 'ABSTAIN',
      modelConfidence: 'LOW',
      qualificationStatus: 'NO_RECOMMENDATION',
    };
  }

  if (!passedBaseline) {
    return {
      tier: 'SPECULATIVE',
      modelConfidence: 'LOW',
      qualificationStatus: 'UNQUALIFIED_MARGINAL',
    };
  }

  if (calibratedProb >= 0.60) {
    const modelConfidence = calibratedProb >= 0.66 ? 'VERY_HIGH' : 'HIGH';
    const qualificationStatus =
      hasRealOdds && expectedValue !== null && expectedValue >= 0.02
        ? 'QUALIFIED_VALUE'
        : 'QUALIFIED_PROBABILITY';
    return {
      tier: 'HIGH',
      modelConfidence,
      qualificationStatus,
    };
  }

  if (calibratedProb >= 0.54) {
    return {
      tier: 'MEDIUM',
      modelConfidence: 'MODERATE',
      qualificationStatus:
        hasRealOdds && expectedValue !== null && expectedValue >= 0.02
          ? 'QUALIFIED_VALUE'
          : 'QUALIFIED_PROBABILITY',
    };
  }

  return {
    tier: 'SPECULATIVE',
    modelConfidence: 'LOW',
    qualificationStatus: 'UNQUALIFIED_MARGINAL',
  };
}

/**
 * Evaluates a single basketball game across all 9 authorized families (zero quarters)
 * derived strictly from the joint bivariate normal (H, A) distribution.
 */
export function evaluateBasketballGameMarkets(params: {
  gameId: string;
  league: BasketballLeague;
  season: string;
  kickoffUtc: string | null;
  homeName: string;
  awayName: string;
  projection: GameProjection;
  oddsSnapshots?: BbOddsQuote[];
}): BasketballGameEvaluation {
  const { gameId, league, season, kickoffUtc, homeName, awayName, projection, oddsSnapshots = [] } = params;

  const allChecked: BasketballCheckedMarketStatus[] = [];

  if (projection.needsHistory) {
    const reason = projection.abstentionReason || 'Needs history';
    for (const cat of Object.keys(BASKETBALL_CATEGORY_LABELS) as BasketballMarketCategory[]) {
      allChecked.push({
        marketCategory: cat,
        label: BASKETBALL_CATEGORY_LABELS[cat],
        status: 'DROPPED',
        reason,
      });
    }
    return {
      gameId,
      league,
      projection,
      needsHistory: true,
      abstentionReason: reason,
      topPick: null,
      recommendedAlternatives: [],
      picks: [],
      checkedMarkets: allChecked,
    };
  }

  const slotList: Array<{ category: BasketballMarketCategory; side: 'game' | 'home' | 'away' }> = [
    { category: 'moneyline', side: 'game' },
    { category: 'spread', side: 'game' },
    { category: 'game_total', side: 'game' },
    { category: 'home_total', side: 'home' },
    { category: 'away_total', side: 'away' },
    { category: 'h1_moneyline', side: 'game' },
    { category: 'h1_spread', side: 'game' },
    { category: 'h1_game_total', side: 'game' },
    { category: 'h1_team_total', side: 'home' },
    { category: 'h1_team_total', side: 'away' },
  ];

  const picks: BasketballPickCandidate[] = [];
  const droppedByCat = new Map<BasketballMarketCategory, string>();

  for (const slot of slotList) {
    const dist = getDistributionForCategory(projection, slot.category, slot.side);
    if (dist.abstained) {
      droppedByCat.set(
        slot.category,
        dist.abstainReason || '1st half box score history unavailable'
      );
      continue;
    }

    const probIntervalPct = computeProbIntervalPct(projection, dist.std, slot.category);
    const intervalPts = Math.round(1.6449 * dist.std * 10) / 10;

    // 1. MONEYLINE (full game & 1st half)
    if (slot.category === 'moneyline' || slot.category === 'h1_moneyline') {
      const rawHomeWin = clamp(normCdf(dist.mean / Math.max(2, dist.std)), 0.005, 0.995);
      const rawAwayWin = clamp(1 - rawHomeWin, 0.005, 0.995);
      const calHome = calibrateBasketballProbability(league, slot.category, rawHomeWin);
      const calAway = calibrateBasketballProbability(league, slot.category, rawAwayWin);

      // Keep probabilities mutually consistent while calibrated
      const pickHome = calHome.calibratedProbability >= calAway.calibratedProbability;
      const chosenCal = pickHome ? calHome : calAway;
      const chosenRaw = pickHome ? rawHomeWin : rawAwayWin;
      const chosenSide: 'home' | 'away' = pickHome ? 'home' : 'away';
      const isExperimental = !chosenCal.passedBaseline;
      const tierInfo = computeTierAndQualification(
        chosenCal.calibratedProbability,
        chosenCal.passedBaseline,
        false,
        null,
        false
      );
      const scopedLabel = resolveBasketballMarketLabelAndScope({
        marketCode: getMarketCodeForCategory(slot.category, chosenSide, pickHome),
        marketCategory: slot.category,
        side: chosenSide,
        homeTeam: homeName,
        awayTeam: awayName,
      });

      const oppLabel = resolveBasketballMarketLabelAndScope({
        marketCode: getMarketCodeForCategory(slot.category, pickHome ? 'away' : 'home', !pickHome),
        marketCategory: slot.category,
        side: pickHome ? 'away' : 'home',
        homeTeam: homeName,
        awayTeam: awayName,
      });

      const altCal = pickHome ? calAway : calHome;
      const altTier = computeTierAndQualification(altCal.calibratedProbability, altCal.passedBaseline, false, null, false);
      const ladder: BasketballLineLadderOption[] = [
        {
          marketCode: getMarketCodeForCategory(slot.category, chosenSide, pickHome),
          marketCategory: slot.category,
          side: chosenSide,
          selection: scopedLabel.selection,
          line: 0,
          rawProbability: Math.round(chosenRaw * 10000) / 10000,
          calibratedProbability: chosenCal.calibratedProbability,
          probIntervalPct,
          fairOdds: computeFairOdds(chosenCal.calibratedProbability),
          tier: tierInfo.tier,
          isExperimental,
        },
        {
          marketCode: getMarketCodeForCategory(slot.category, pickHome ? 'away' : 'home', !pickHome),
          marketCategory: slot.category,
          side: pickHome ? 'away' : 'home',
          selection: oppLabel.selection,
          line: 0,
          rawProbability: Math.round((pickHome ? rawAwayWin : rawHomeWin) * 10000) / 10000,
          calibratedProbability: altCal.calibratedProbability,
          probIntervalPct,
          fairOdds: computeFairOdds(altCal.calibratedProbability),
          tier: altTier.tier,
          isExperimental: !altCal.passedBaseline,
        },
      ];

      picks.push({
        gameId,
        league,
        season,
        kickoffUtc,
        marketCode: getMarketCodeForCategory(slot.category, chosenSide, pickHome),
        marketCategory: slot.category,
        marketScope: scopedLabel.marketScope,
        side: chosenSide,
        selection: scopedLabel.selection,
        line: 0,
        projectedMean: Math.round(dist.mean * 100) / 100,
        projectedStd: Math.round(dist.std * 100) / 100,
        intervalPts,
        probIntervalPct,
        rawProbability: Math.round(chosenRaw * 10000) / 10000,
        calibratedProbability: chosenCal.calibratedProbability,
        calibratorType: chosenCal.calibratorType,
        calibratorVersion: chosenCal.calibratorVersion,
        fairOdds: computeFairOdds(chosenCal.calibratedProbability),
        marketOdds: null,
        impliedProbability: null,
        expectedValue: null,
        isModelLine: true,
        priceSource: MODEL_LINE_PRICE_LABEL,
        bookmakerName: null,
        oddsRecordedAt: null,
        tier: tierInfo.tier,
        modelConfidence: tierInfo.modelConfidence,
        qualificationStatus: tierInfo.qualificationStatus,
        passedBaselineGate: chosenCal.passedBaseline,
        isExperimental,
        isTopPick: false,
        evidenceLine: buildEvidenceLine(
          projection,
          homeName,
          awayName,
          slot.category,
          chosenSide,
          0,
          dist.mean,
          dist.std,
          pickHome,
          null
        ),
        abstainReason: null,
        lineLadder: ladder,
      });
      continue;
    }

    // 2. SPREAD / HANDICAP LADDER (full game & 1st half)
    if (slot.category === 'spread' || slot.category === 'h1_spread') {
      const isH1 = slot.category === 'h1_spread';
      // Center half-point spread line around projected negative margin (if home +5.2, balanced line is -5.5)
      const baseHomeSpread = -roundHalfPoint(dist.mean);
      const offsets = isH1 ? [-4, -3, -2, -1, 0, 1, 2, 3, 4] : [-6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6];
      const ladderChoices: Array<{
        homeLine: number;
        displayLine: number;
        isHome: boolean;
        rawProb: number;
        calProb: number;
        calibratorType: string;
        calibratorVersion: string;
        passedBaseline: boolean;
        score: number;
      }> = [];
      const lineLadder: BasketballLineLadderOption[] = [];

      for (const offset of offsets) {
        const homeLine = baseHomeSpread + offset;
        if (Math.abs(homeLine) > (isH1 ? 12.5 : 22.5)) continue;
        const cov = computeSpreadHomeCover(dist.mean, dist.std, homeLine);

        for (const isHome of [true, false] as const) {
          const rawP = isHome ? cov.pHomeCover : cov.pAwayCover;
          const displayLine = isHome ? homeLine : -homeLine;
          const cal = calibrateBasketballProbability(league, slot.category, rawP);
          const side: 'home' | 'away' = isHome ? 'home' : 'away';
          const code = getMarketCodeForCategory(slot.category, side, isHome);
          const lbl = resolveBasketballMarketLabelAndScope({
            marketCode: code,
            marketCategory: slot.category,
            side,
            line: displayLine,
            homeTeam: homeName,
            awayTeam: awayName,
          });
          const tInfo = computeTierAndQualification(cal.calibratedProbability, cal.passedBaseline, false, null, false);

          // Record compact ladder around balanced line (keep actionable 30–82% range)
          if (cal.calibratedProbability >= 0.30 && cal.calibratedProbability <= 0.82 && Math.abs(offset) <= (isH1 ? 3 : 5)) {
            lineLadder.push({
              marketCode: code,
              marketCategory: slot.category,
              side,
              selection: lbl.selection,
              line: displayLine,
              rawProbability: Math.round(rawP * 10000) / 10000,
              calibratedProbability: cal.calibratedProbability,
              probIntervalPct,
              fairOdds: computeFairOdds(cal.calibratedProbability),
              tier: tInfo.tier,
              isExperimental: !cal.passedBaseline,
            });
          }

          if (cal.calibratedProbability < 0.52 || cal.calibratedProbability > 0.72) continue;
          const distFromMean = Math.abs(homeLine - -dist.mean) / Math.max(2, dist.std);
          const clears60Bonus = cal.calibratedProbability >= 0.60 ? 0.12 : 0;
          const score = cal.calibratedProbability + clears60Bonus - 0.18 * distFromMean;

          ladderChoices.push({
            homeLine,
            displayLine,
            isHome,
            rawProb: rawP,
            calProb: cal.calibratedProbability,
            calibratorType: cal.calibratorType,
            calibratorVersion: cal.calibratorVersion,
            passedBaseline: cal.passedBaseline,
            score,
          });
        }
      }

      if (ladderChoices.length === 0) {
        const fallbackHomeLine = baseHomeSpread;
        const cov = computeSpreadHomeCover(dist.mean, dist.std, fallbackHomeLine);
        const isHome = cov.pHomeCover >= cov.pAwayCover;
        const rawP = Math.max(cov.pHomeCover, cov.pAwayCover);
        const cal = calibrateBasketballProbability(league, slot.category, rawP);
        ladderChoices.push({
          homeLine: fallbackHomeLine,
          displayLine: isHome ? fallbackHomeLine : -fallbackHomeLine,
          isHome,
          rawProb: rawP,
          calProb: cal.calibratedProbability,
          calibratorType: cal.calibratorType,
          calibratorVersion: cal.calibratorVersion,
          passedBaseline: cal.passedBaseline,
          score: cal.calibratedProbability,
        });
      }

      ladderChoices.sort((a, b) => b.score - a.score || b.calProb - a.calProb);
      const best = ladderChoices[0];
      const chosenSide: 'home' | 'away' = best.isHome ? 'home' : 'away';
      const code = getMarketCodeForCategory(slot.category, chosenSide, best.isHome);
      const scopedLabel = resolveBasketballMarketLabelAndScope({
        marketCode: code,
        marketCategory: slot.category,
        side: chosenSide,
        line: best.displayLine,
        homeTeam: homeName,
        awayTeam: awayName,
      });
      const tierInfo = computeTierAndQualification(best.calProb, best.passedBaseline, false, null, false);
      lineLadder.sort((a, b) => Math.abs(a.calibratedProbability - 0.58) - Math.abs(b.calibratedProbability - 0.58));

      picks.push({
        gameId,
        league,
        season,
        kickoffUtc,
        marketCode: code,
        marketCategory: slot.category,
        marketScope: scopedLabel.marketScope,
        side: chosenSide,
        selection: scopedLabel.selection,
        line: best.displayLine,
        projectedMean: Math.round(dist.mean * 100) / 100,
        projectedStd: Math.round(dist.std * 100) / 100,
        intervalPts,
        probIntervalPct,
        rawProbability: Math.round(best.rawProb * 10000) / 10000,
        calibratedProbability: best.calProb,
        calibratorType: best.calibratorType,
        calibratorVersion: best.calibratorVersion,
        fairOdds: computeFairOdds(best.calProb),
        marketOdds: null,
        impliedProbability: null,
        expectedValue: null,
        isModelLine: true,
        priceSource: MODEL_LINE_PRICE_LABEL,
        bookmakerName: null,
        oddsRecordedAt: null,
        tier: tierInfo.tier,
        modelConfidence: tierInfo.modelConfidence,
        qualificationStatus: tierInfo.qualificationStatus,
        passedBaselineGate: best.passedBaseline,
        isExperimental: !best.passedBaseline,
        isTopPick: false,
        evidenceLine: buildEvidenceLine(
          projection,
          homeName,
          awayName,
          slot.category,
          chosenSide,
          best.displayLine,
          dist.mean,
          dist.std,
          best.isHome,
          null
        ),
        abstainReason: null,
        lineLadder: lineLadder.slice(0, 14),
      });
      continue;
    }

    // 3. TOTALS & TEAM TOTALS (full game & 1st half)
    const matchingQuotes = oddsSnapshots.filter(
      (q) => q.market_category === slot.category && q.side === slot.side
    );

    if (matchingQuotes.length > 0) {
      const bestQuote = matchingQuotes[0];
      const ou = computeNormalOverUnder(dist.mean, dist.std, Number(bestQuote.line));

      const calOver = calibrateBasketballProbability(league, slot.category, ou.pOverCond);
      const calUnder = calibrateBasketballProbability(league, slot.category, ou.pUnderCond);

      const buildEV = (pCond: number, pPush: number, decOdds: number | null): number | null => {
        if (!decOdds || !Number.isFinite(decOdds) || decOdds <= 1.01) return null;
        const pWin = pCond * (1 - pPush);
        return Math.round((pWin * decOdds + pPush - 1) * 10000) / 10000;
      };

      const candidates = [
        {
          isOver: true,
          rawProb: ou.pOverCond,
          calProb: calOver.calibratedProbability,
          calibratorType: calOver.calibratorType,
          calibratorVersion: calOver.calibratorVersion,
          odds: bestQuote.over_odds,
          ev: buildEV(calOver.calibratedProbability, ou.pPush, bestQuote.over_odds),
          impliedProb: bestQuote.over_odds && bestQuote.over_odds > 1.01 ? Math.round((1 / bestQuote.over_odds) * 10000) / 10000 : null,
          passedBaseline: calOver.passedBaseline,
        },
        {
          isOver: false,
          rawProb: ou.pUnderCond,
          calProb: calUnder.calibratedProbability,
          calibratorType: calUnder.calibratorType,
          calibratorVersion: calUnder.calibratorVersion,
          odds: bestQuote.under_odds,
          ev: buildEV(calUnder.calibratedProbability, ou.pPush, bestQuote.under_odds),
          impliedProb: bestQuote.under_odds && bestQuote.under_odds > 1.01 ? Math.round((1 / bestQuote.under_odds) * 10000) / 10000 : null,
          passedBaseline: calUnder.passedBaseline,
        },
      ];

      candidates.sort((a, b) => {
        if (a.ev !== null && b.ev !== null && Math.abs(b.ev - a.ev) > 0.015) {
          return b.ev - a.ev;
        }
        return b.calProb - a.calProb;
      });

      const chosen = candidates[0];
      const hasPrice = chosen.odds !== null && chosen.odds > 1.01;
      const tierInfo = computeTierAndQualification(
        chosen.calProb,
        chosen.passedBaseline,
        false,
        chosen.ev,
        hasPrice
      );
      const scopedLabel = resolveBasketballMarketLabelAndScope({
        marketCategory: slot.category,
        side: slot.side,
        isOver: chosen.isOver,
        line: Number(bestQuote.line),
        homeTeam: homeName,
        awayTeam: awayName,
      });

      picks.push({
        gameId,
        league,
        season,
        kickoffUtc,
        marketCode: getMarketCodeForCategory(slot.category, slot.side, chosen.isOver),
        marketCategory: slot.category,
        marketScope: scopedLabel.marketScope,
        side: slot.side,
        selection: scopedLabel.selection,
        line: Number(bestQuote.line),
        projectedMean: Math.round(dist.mean * 100) / 100,
        projectedStd: Math.round(dist.std * 100) / 100,
        intervalPts,
        probIntervalPct,
        rawProbability: Math.round(chosen.rawProb * 10000) / 10000,
        calibratedProbability: chosen.calProb,
        calibratorType: chosen.calibratorType,
        calibratorVersion: chosen.calibratorVersion,
        fairOdds: computeFairOdds(chosen.calProb),
        marketOdds: hasPrice ? chosen.odds : null,
        impliedProbability: hasPrice ? chosen.impliedProb : null,
        expectedValue: hasPrice ? chosen.ev : null,
        isModelLine: !hasPrice,
        priceSource: hasPrice ? bestQuote.bookmaker : MODEL_LINE_PRICE_LABEL,
        bookmakerName: hasPrice ? bestQuote.bookmaker : null,
        oddsRecordedAt: hasPrice ? bestQuote.observed_at : null,
        tier: tierInfo.tier,
        modelConfidence: tierInfo.modelConfidence,
        qualificationStatus: tierInfo.qualificationStatus,
        passedBaselineGate: chosen.passedBaseline,
        isExperimental: !chosen.passedBaseline,
        isTopPick: false,
        evidenceLine: buildEvidenceLine(
          projection,
          homeName,
          awayName,
          slot.category,
          slot.side,
          Number(bestQuote.line),
          dist.mean,
          dist.std,
          chosen.isOver,
          hasPrice ? chosen.odds : null
        ),
        abstainReason: null,
      });
    } else {
      const baseLine = roundHalfPoint(dist.mean);
      const isH1 = slot.category.startsWith('h1_');
      const stepOffsets = isH1 ? [-4, -3, -2, -1, 0, 1, 2, 3, 4] : [-6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6];
      const ladderChoices: Array<{
        line: number;
        isOver: boolean;
        rawProb: number;
        calProb: number;
        calibratorType: string;
        calibratorVersion: string;
        passedBaseline: boolean;
        score: number;
      }> = [];
      const lineLadder: BasketballLineLadderOption[] = [];

      for (const offset of stepOffsets) {
        const line = baseLine + offset;
        if (line <= 5) continue;
        const ou = computeNormalOverUnder(dist.mean, dist.std, line);

        for (const isOver of [true, false] as const) {
          const rawP = isOver ? ou.pOver : ou.pUnder;
          const cal = calibrateBasketballProbability(league, slot.category, rawP);
          const code = getMarketCodeForCategory(slot.category, slot.side, isOver);
          const lbl = resolveBasketballMarketLabelAndScope({
            marketCode: code,
            marketCategory: slot.category,
            side: slot.side,
            isOver,
            line,
            homeTeam: homeName,
            awayTeam: awayName,
          });
          const tInfo = computeTierAndQualification(cal.calibratedProbability, cal.passedBaseline, false, null, false);

          if (cal.calibratedProbability >= 0.35 && cal.calibratedProbability <= 0.80 && Math.abs(offset) <= (isH1 ? 3 : 4)) {
            lineLadder.push({
              marketCode: code,
              marketCategory: slot.category,
              side: slot.side,
              selection: lbl.selection,
              line,
              rawProbability: Math.round(rawP * 10000) / 10000,
              calibratedProbability: cal.calibratedProbability,
              probIntervalPct,
              fairOdds: computeFairOdds(cal.calibratedProbability),
              tier: tInfo.tier,
              isExperimental: !cal.passedBaseline,
            });
          }

          if (cal.calibratedProbability < 0.52 || cal.calibratedProbability > 0.72) continue;

          const distFromMean = Math.abs(line - dist.mean) / Math.max(2, dist.std);
          const clears60Bonus = cal.calibratedProbability >= 0.60 ? 0.12 : 0;
          const score = cal.calibratedProbability + clears60Bonus - 0.18 * distFromMean;

          ladderChoices.push({
            line,
            isOver,
            rawProb: rawP,
            calProb: cal.calibratedProbability,
            calibratorType: cal.calibratorType,
            calibratorVersion: cal.calibratorVersion,
            passedBaseline: cal.passedBaseline,
            score,
          });
        }
      }

      if (ladderChoices.length === 0) {
        const fallbackLine = dist.mean >= baseLine ? baseLine - 1 : baseLine + 1;
        const ou = computeNormalOverUnder(dist.mean, dist.std, Math.max(5.5, fallbackLine));
        const isOver = ou.pOver >= ou.pUnder;
        const rawP = Math.max(ou.pOver, ou.pUnder);
        const cal = calibrateBasketballProbability(league, slot.category, rawP);
        ladderChoices.push({
          line: Math.max(5.5, fallbackLine),
          isOver,
          rawProb: rawP,
          calProb: cal.calibratedProbability,
          calibratorType: cal.calibratorType,
          calibratorVersion: cal.calibratorVersion,
          passedBaseline: cal.passedBaseline,
          score: cal.calibratedProbability,
        });
      }

      ladderChoices.sort((a, b) => b.score - a.score || b.calProb - a.calProb);
      const best = ladderChoices[0];
      const tierInfo = computeTierAndQualification(
        best.calProb,
        best.passedBaseline,
        false,
        null,
        false
      );
      const scopedLabel = resolveBasketballMarketLabelAndScope({
        marketCategory: slot.category,
        side: slot.side,
        isOver: best.isOver,
        line: best.line,
        homeTeam: homeName,
        awayTeam: awayName,
      });
      lineLadder.sort((a, b) => Math.abs(a.calibratedProbability - 0.58) - Math.abs(b.calibratedProbability - 0.58));

      picks.push({
        gameId,
        league,
        season,
        kickoffUtc,
        marketCode: getMarketCodeForCategory(slot.category, slot.side, best.isOver),
        marketCategory: slot.category,
        marketScope: scopedLabel.marketScope,
        side: slot.side,
        selection: scopedLabel.selection,
        line: best.line,
        projectedMean: Math.round(dist.mean * 100) / 100,
        projectedStd: Math.round(dist.std * 100) / 100,
        intervalPts,
        probIntervalPct,
        rawProbability: Math.round(best.rawProb * 10000) / 10000,
        calibratedProbability: best.calProb,
        calibratorType: best.calibratorType,
        calibratorVersion: best.calibratorVersion,
        fairOdds: computeFairOdds(best.calProb),
        marketOdds: null,
        impliedProbability: null,
        expectedValue: null,
        isModelLine: true,
        priceSource: MODEL_LINE_PRICE_LABEL,
        bookmakerName: null,
        oddsRecordedAt: null,
        tier: tierInfo.tier,
        modelConfidence: tierInfo.modelConfidence,
        qualificationStatus: tierInfo.qualificationStatus,
        passedBaselineGate: best.passedBaseline,
        isExperimental: !best.passedBaseline,
        isTopPick: false,
        evidenceLine: buildEvidenceLine(
          projection,
          homeName,
          awayName,
          slot.category,
          slot.side,
          best.line,
          dist.mean,
          dist.std,
          best.isOver,
          null
        ),
        abstainReason: null,
        lineLadder: lineLadder.slice(0, 14),
      });
    }
  }

  // Recommendation ranking:
  //   1. Eligible validated picks (passedBaseline && HIGH/MEDIUM) ahead of Experimental/Speculative
  //   2. Highest calibrated probability
  //   3. Tie-break within 0.5% favors lower-variance market
  picks.sort((a, b) => {
    const aElig = a.passedBaselineGate && (a.tier === 'HIGH' || a.tier === 'MEDIUM') ? 1 : 0;
    const bElig = b.passedBaselineGate && (b.tier === 'HIGH' || b.tier === 'MEDIUM') ? 1 : 0;
    if (bElig !== aElig) return bElig - aElig;

    const probDiff = b.calibratedProbability - a.calibratedProbability;
    if (Math.abs(probDiff) > 0.005) return probDiff;

    return computeVarianceTieBreakScore(a) - computeVarianceTieBreakScore(b);
  });

  const eligiblePicks = picks.filter(
    (p) => p.passedBaselineGate && (p.tier === 'HIGH' || p.tier === 'MEDIUM')
  );
  const eligibleTop = eligiblePicks[0] || null;
  if (eligibleTop) {
    eligibleTop.isTopPick = true;
  }

  // Pick 2 to 3 distinct strong alternatives ("Also strong: ...")
  const recommendedAlternatives: BasketballPickCandidate[] = [];
  if (eligibleTop) {
    const usedCats = new Set<string>([eligibleTop.marketCategory]);
    for (const cand of eligiblePicks.slice(1)) {
      if (recommendedAlternatives.length >= 3) break;
      if (usedCats.has(cand.marketCategory)) continue;
      recommendedAlternatives.push(cand);
      usedCats.add(cand.marketCategory);
    }
    // If fewer than 2 distinct categories passed, fill from remaining eligible picks
    if (recommendedAlternatives.length < 2) {
      for (const cand of eligiblePicks.slice(1)) {
        if (recommendedAlternatives.length >= 3) break;
        if (recommendedAlternatives.some((r) => r.marketCode === cand.marketCode && r.line === cand.line)) {
          continue;
        }
        recommendedAlternatives.push(cand);
      }
    }
  }

  // Record exact checked/dropped status per family so empty states explain clearly
  const checkedCats = Object.keys(BASKETBALL_CATEGORY_LABELS) as BasketballMarketCategory[];
  for (const cat of checkedCats) {
    const catPicks = picks.filter((p) => p.marketCategory === cat);
    if (catPicks.length === 0) {
      allChecked.push({
        marketCategory: cat,
        label: BASKETBALL_CATEGORY_LABELS[cat],
        status: 'DROPPED',
        reason: droppedByCat.get(cat) || 'Insufficient data for this market',
      });
      continue;
    }
    const anyPassed = catPicks.some(
      (p) => p.passedBaselineGate && (p.tier === 'HIGH' || p.tier === 'MEDIUM')
    );
    if (anyPassed) {
      allChecked.push({
        marketCategory: cat,
        label: BASKETBALL_CATEGORY_LABELS[cat],
        status: 'PASSED',
        reason: 'Passed calibration, interval, and baseline gates',
      });
    } else {
      const sample = catPicks[0];
      allChecked.push({
        marketCategory: cat,
        label: BASKETBALL_CATEGORY_LABELS[cat],
        status: 'DROPPED',
        reason: !sample.passedBaselineGate
          ? 'Experimental (did not beat baseline)'
          : `Probability ${(sample.calibratedProbability * 100).toFixed(1)}% below 54.0% threshold`,
      });
    }
  }

  return {
    gameId,
    league,
    projection,
    needsHistory: false,
    isEarlySeason: projection.isEarlySeason,
    earlySeasonLabel: projection.earlySeasonLabel,
    abstentionReason: null,
    topPick: eligibleTop,
    recommendedAlternatives,
    picks,
    checkedMarkets: allChecked,
  };
}

/**
 * Enforces max 40% of the slate's top picks in any single market category.
 */
export function selectDiversifiedBasketballSlatePicks(
  evaluations: BasketballGameEvaluation[],
  maxCategoryShare: number = 0.40
): BasketballGameEvaluation[] {
  const withTop = evaluations.filter((e) => e.topPick !== null && e.picks.length > 0);
  if (withTop.length <= 2) return evaluations;

  const maxPerCategory = Math.max(1, Math.floor(withTop.length * maxCategoryShare));

  const cloned = evaluations.map((e) => ({
    ...e,
    picks: e.picks.map((p) => ({ ...p, isTopPick: false })),
    topPick: null as BasketballPickCandidate | null,
    recommendedAlternatives: [] as BasketballPickCandidate[],
  }));

  const activeCounts = new Map<BasketballMarketCategory, number>();
  const rankedIndices = cloned
    .map((ev, idx) => ({
      idx,
      bestProb:
        ev.picks.find((p) => p.passedBaselineGate && (p.tier === 'HIGH' || p.tier === 'MEDIUM'))
          ?.calibratedProbability || 0,
    }))
    .filter((x) => x.bestProb > 0)
    .sort((a, b) => b.bestProb - a.bestProb)
    .map((x) => x.idx);

  for (const idx of rankedIndices) {
    const ev = cloned[idx];
    const eligible = ev.picks.filter(
      (p) => p.passedBaselineGate && (p.tier === 'HIGH' || p.tier === 'MEDIUM')
    );
    if (eligible.length === 0) continue;

    let chosen = eligible.find(
      (p) => (activeCounts.get(p.marketCategory) || 0) < maxPerCategory
    );
    if (!chosen) {
      chosen = [...eligible].sort(
        (a, b) =>
          (activeCounts.get(a.marketCategory) || 0) - (activeCounts.get(b.marketCategory) || 0) ||
          b.calibratedProbability - a.calibratedProbability
      )[0];
    }

    if (chosen) {
      chosen.isTopPick = true;
      ev.topPick = chosen;
      activeCounts.set(chosen.marketCategory, (activeCounts.get(chosen.marketCategory) || 0) + 1);

      const alts: BasketballPickCandidate[] = [];
      const used = new Set<string>([chosen.marketCategory]);
      for (const c of eligible) {
        if (c.marketCode === chosen.marketCode && c.line === chosen.line) continue;
        if (alts.length >= 3) break;
        if (used.has(c.marketCategory)) continue;
        alts.push(c);
        used.add(c.marketCategory);
      }
      ev.recommendedAlternatives = alts;
    }
  }

  return cloned;
}

export function getAuthorizedBasketballMarketsCount(): number {
  return BASKETBALL_AUTHORIZED_MARKETS.length;
}
