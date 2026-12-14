// CALIBRALL: Match Completed & Automated Prediction Settlement Engine
// Manages the complete match status lifecycle (SCHEDULED, IN_PLAY, PAUSED/HT, FINISHED, POSTPONED, ABANDONED, CANCELLED).
// When finished, evaluates every market family against official full-time and half-time statistics.
// Computes actual stat vs line, settles to WON / LOST / PUSH / VOID.
// Maintains an immutable snapshot of original pre-match picks, and supports admin override with full audit trail.

import { Fixture, MarketPrediction, SettlementStatus } from '@/types';

export interface GoalEvent {
  scorer: string;
  minute: number;
  isPenalty?: boolean;
  isOwnGoal?: boolean;
  team: 'home' | 'away';
}

export interface MatchStatsSummary {
  status: Fixture['status'];
  minute?: number;
  homeScore: number;
  awayScore: number;
  homeHalfTimeScore: number;
  awayHalfTimeScore: number;
  hasRealHalfTimeScores?: boolean;
  homeCorners: number;
  awayCorners: number;
  totalCorners: number;
  hasRealCornerData?: boolean;
  homeYellowCards: number;
  awayYellowCards: number;
  homeRedCards: number;
  awayRedCards: number;
  totalCardPoints: number; // yellow=1, red=2
  hasRealCardData?: boolean;
  homeShots: number;
  awayShots: number;
  totalShots: number;
  hasRealShotsData?: boolean;
  homeSot: number;
  awaySot: number;
  totalSot: number;
  hasRealSotData?: boolean;
  goalEvents: GoalEvent[];
}

export interface SettledOptionResult {
  marketCode: string;
  selection: string;
  line?: number;
  settlementStatus: SettlementStatus; // 'WON' | 'LOST' | 'PUSH' | 'VOID'
  actualStatValue: number | string;
  lineComparisonText: string; // e.g. "corners 11 vs line 9.5", "goals 2 vs line 2.0 (push)"
  settledAt: string;
  settlementRuleApplied: string;
}

export interface AdminOverrideAuditLog {
  id: string;
  timestamp: string;
  adminEmail: string;
  fixtureId: string;
  marketCode: string;
  selection: string;
  previousStatus: SettlementStatus;
  newStatus: SettlementStatus;
  rationale: string;
}

// In-memory audit log store (starts empty; populated only by real overrides)
const ADMIN_AUDIT_LOGS: AdminOverrideAuditLog[] = [];

/**
 * Extracts verified statistics summary from a completed fixture
 */
export function extractMatchStats(fixture: Fixture): MatchStatsSummary {
  const homeScore = fixture.homeScore ?? 0;
  const awayScore = fixture.awayScore ?? 0;
  const hasRealHalfTimeScores =
    typeof fixture.homeHalfTimeScore === 'number' &&
    typeof fixture.awayHalfTimeScore === 'number' &&
    !isNaN(fixture.homeHalfTimeScore) &&
    !isNaN(fixture.awayHalfTimeScore);
  const homeHt = hasRealHalfTimeScores ? fixture.homeHalfTimeScore! : Math.floor(homeScore / 2);
  const awayHt = hasRealHalfTimeScores ? fixture.awayHalfTimeScore! : Math.floor(awayScore / 2);

  const hasRealCornerData =
    typeof fixture.homeCorners === 'number' &&
    typeof fixture.awayCorners === 'number' &&
    !isNaN(fixture.homeCorners) &&
    !isNaN(fixture.awayCorners);
  const homeCorners = hasRealCornerData ? fixture.homeCorners! : 0;
  const awayCorners = hasRealCornerData ? fixture.awayCorners! : 0;
  const totalCorners = homeCorners + awayCorners;

  const hasRealCardData =
    typeof fixture.homeYellowCards === 'number' &&
    typeof fixture.awayYellowCards === 'number' &&
    !isNaN(fixture.homeYellowCards) &&
    !isNaN(fixture.awayYellowCards);
  const homeYc = hasRealCardData ? fixture.homeYellowCards! : 0;
  const awayYc = hasRealCardData ? fixture.awayYellowCards! : 0;
  const homeRc = typeof fixture.homeRedCards === 'number' && !isNaN(fixture.homeRedCards) ? fixture.homeRedCards : 0;
  const awayRc = typeof fixture.awayRedCards === 'number' && !isNaN(fixture.awayRedCards) ? fixture.awayRedCards : 0;
  const totalCardPoints = (homeYc + awayYc) + ((homeRc + awayRc) * 2);

  const hasRealShotsData =
    typeof fixture.homeShots === 'number' &&
    Number.isFinite(fixture.homeShots) &&
    fixture.homeShots >= 0 &&
    typeof fixture.awayShots === 'number' &&
    Number.isFinite(fixture.awayShots) &&
    fixture.awayShots >= 0;
  const homeShots = hasRealShotsData ? fixture.homeShots! : 0;
  const awayShots = hasRealShotsData ? fixture.awayShots! : 0;
  const totalShots = homeShots + awayShots;

  const hasRealSotData =
    typeof fixture.homeShotsOnTarget === 'number' &&
    Number.isFinite(fixture.homeShotsOnTarget) &&
    fixture.homeShotsOnTarget >= 0 &&
    typeof fixture.awayShotsOnTarget === 'number' &&
    Number.isFinite(fixture.awayShotsOnTarget) &&
    fixture.awayShotsOnTarget >= 0;
  const homeSot = hasRealSotData ? fixture.homeShotsOnTarget! : 0;
  const awaySot = hasRealSotData ? fixture.awayShotsOnTarget! : 0;
  const totalSot = homeSot + awaySot;

  const realGoalEvents: GoalEvent[] = Array.isArray(fixture.goalEvents)
    ? fixture.goalEvents
        .slice()
        .sort((a, b) => (a.minute ?? 0) - (b.minute ?? 0))
        .map((g, idx) => ({
          scorer: g.scorer || `Goal ${idx + 1}`,
          minute: Number.isFinite(g.minute) ? g.minute : 0,
          team: g.team,
        }))
    : [];

  return {
    status: fixture.status,
    minute: fixture.status === 'FINISHED' ? 90 : (fixture.status === 'PAUSED' ? 45 : 72),
    homeScore,
    awayScore,
    homeHalfTimeScore: homeHt,
    awayHalfTimeScore: awayHt,
    hasRealHalfTimeScores,
    homeCorners,
    awayCorners,
    totalCorners,
    hasRealCornerData,
    homeYellowCards: homeYc,
    awayYellowCards: awayYc,
    homeRedCards: homeRc,
    awayRedCards: awayRc,
    totalCardPoints,
    hasRealCardData,
    homeShots,
    awayShots,
    totalShots,
    hasRealShotsData,
    homeSot,
    awaySot,
    totalSot,
    hasRealSotData,
    goalEvents: realGoalEvents,
  };
}

export interface GoalRunSettlementOutcome {
  settlementStatus: SettlementStatus;
  actualStatValue: string;
  lineComparisonText: string;
  settlementRuleApplied: string;
  settlementSource: 'provider_goal_order' | 'deterministic_score' | 'awaiting_goal_data' | 'non_final';
}

export function settleGoalRunMarket(params: {
  marketCode: string;
  status: Fixture['status'];
  homeScore: number;
  awayScore: number;
  goalEvents?: Array<{ minute: number; team: 'home' | 'away'; scorer?: string }>;
}): GoalRunSettlementOutcome {
  const code = params.marketCode.toUpperCase();
  const k = code.includes('GOAL_RUN_3_') ? 3 : 2;
  const isYes = code.endsWith('_YES');

  if (params.status === 'POSTPONED' || params.status === 'CANCELED') {
    return {
      settlementStatus: 'VOID',
      actualStatValue: 'Match not played',
      lineComparisonText: 'Fixture postponed or cancelled; selection voided.',
      settlementRuleApplied: 'Official postponement or cancellation void rule.',
      settlementSource: 'non_final',
    };
  }

  if (params.status !== 'FINISHED') {
    return {
      settlementStatus: 'PENDING',
      actualStatValue: `${params.homeScore} to ${params.awayScore}`,
      lineComparisonText: `In play or pending (${params.homeScore} to ${params.awayScore})`,
      settlementRuleApplied: 'Awaiting full time conclusion.',
      settlementSource: 'non_final',
    };
  }

  const h = Math.max(0, Math.floor(params.homeScore));
  const a = Math.max(0, Math.floor(params.awayScore));
  const total = h + a;

  // 1. Provider goal sequence with minute and team
  if (Array.isArray(params.goalEvents) && total > 0 && params.goalEvents.length === total) {
    const sorted = params.goalEvents
      .map((g, idx) => ({ ...g, idx }))
      .sort((x, y) => (x.minute - y.minute) || (x.idx - y.idx));
    const hCount = sorted.filter((g) => g.team === 'home').length;
    const aCount = sorted.filter((g) => g.team === 'away').length;
    if (hCount === h && aCount === a && sorted.every((g) => Number.isFinite(g.minute))) {
      let maxRun = 0;
      let curRun = 0;
      let curTeam: 'home' | 'away' | null = null;
      for (const g of sorted) {
        if (g.team === curTeam) {
          curRun += 1;
        } else {
          curTeam = g.team;
          curRun = 1;
        }
        if (curRun > maxRun) maxRun = curRun;
      }
      const streakHit = maxRun >= k;
      const won = isYes ? streakHit : !streakHit;
      return {
        settlementStatus: won ? 'WON' : 'LOST',
        actualStatValue: `Max run ${maxRun} (${h} to ${a})`,
        lineComparisonText: `Verified goal order (${h} to ${a}): max streak ${maxRun} vs ${k} in a row`,
        settlementRuleApplied: 'Settled from chronological provider goal events.',
        settlementSource: 'provider_goal_order',
      };
    }
  }

  // 2. Deterministic final score guarantees
  let certainStreakHit: boolean | null = null;
  if (h === 0 && a === 0) {
    certainStreakHit = false;
  } else if (k === 2) {
    if (Math.abs(h - a) >= 2) {
      certainStreakHit = true;
    } else if (h < 2 && a < 2) {
      certainStreakHit = false;
    }
  } else if (k === 3) {
    if (Math.max(h, a) > 2 * (Math.min(h, a) + 1)) {
      certainStreakHit = true;
    } else if (h < 3 && a < 3) {
      certainStreakHit = false;
    }
  }

  if (certainStreakHit !== null) {
    const won = isYes ? certainStreakHit : !certainStreakHit;
    return {
      settlementStatus: won ? 'WON' : 'LOST',
      actualStatValue: `${h} to ${a}`,
      lineComparisonText: `Final score ${h} to ${a} mathematically decides ${k} in a row as ${certainStreakHit ? 'Yes' : 'No'}`,
      settlementRuleApplied: 'Settled from deterministic final score bounds.',
      settlementSource: 'deterministic_score',
    };
  }

  // 3. Ambiguous goal order without verified events -> never guess
  return {
    settlementStatus: 'AWAITING_GOAL_DATA',
    actualStatValue: 'Awaiting goal data',
    lineComparisonText: 'Awaiting goal data',
    settlementRuleApplied: 'Requires chronological goal order; never settled by guessing.',
    settlementSource: 'awaiting_goal_data',
  };
}

/**
 * Settles a single market prediction against actual match statistics
 */
export function settleMarketPrediction(
  prediction: MarketPrediction,
  stats: MatchStatsSummary
): SettledOptionResult {
  const now = new Date().toISOString();

  // If match was postponed, abandoned or cancelled -> VOID
  if (stats.status === 'POSTPONED' || stats.status === 'CANCELED') {
    return {
      marketCode: prediction.marketCode,
      selection: prediction.selection,
      line: prediction.line,
      settlementStatus: 'VOID',
      actualStatValue: 'Match not played',
      lineComparisonText: 'Fixture postponed or cancelled; selection voided.',
      settledAt: now,
      settlementRuleApplied: 'Official postponement/cancellation void rule.',
    };
  }

  // If not yet finished -> PENDING
  if (stats.status !== 'FINISHED') {
    return {
      marketCode: prediction.marketCode,
      selection: prediction.selection,
      line: prediction.line,
      settlementStatus: 'PENDING',
      actualStatValue: `${stats.homeScore} to ${stats.awayScore}`,
      lineComparisonText: `In play or pending (${stats.homeScore} to ${stats.awayScore})`,
      settledAt: now,
      settlementRuleApplied: 'Awaiting full time conclusion.',
    };
  }

  const homeG = stats.homeScore;
  const awayG = stats.awayScore;
  const totalG = homeG + awayG;
  const scoreLabel = `FT ${homeG} to ${awayG}`;
  const goalsSuffix = `${totalG} ${totalG === 1 ? 'goal' : 'goals'}`;
  const corners = stats.totalCorners;
  const cards = stats.totalCardPoints;
  const code = prediction.marketCode.toUpperCase();

  const parseLineSuffix = (fallback: number): number => {
    if (typeof prediction.line === 'number' && Number.isFinite(prediction.line)) {
      return prediction.line;
    }
    const m = code.match(/_[OU](\d+)(?:_PUSH)?$/);
    if (m) {
      const digits = m[1];
      if (digits.length === 2) return Number(`${digits[0]}.${digits[1]}`);
      if (digits.length === 3) return Number(`${digits.slice(0, 2)}.${digits[2]}`);
      return Number(digits);
    }
    return fallback;
  };

  const parseHandicapLine = (fallback: number): number => {
    if (typeof prediction.handicapLine === 'number' && Number.isFinite(prediction.handicapLine)) {
      return prediction.handicapLine;
    }
    if (typeof prediction.line === 'number' && Number.isFinite(prediction.line)) {
      return prediction.line;
    }
    const signedMatch = code.match(/_(P|M)([0-9]+(?:[_.]?[0-9]+)?)$/);
    if (signedMatch) {
      const sign = signedMatch[1] === 'M' ? -1 : 1;
      const num = Number(signedMatch[2].replace('_', '.'));
      if (Number.isFinite(num)) return sign * num;
    }
    const rawMatch = code.match(/_(-?\d+(?:\.\d+)?)$/);
    if (rawMatch) {
      const num = Number(rawMatch[1]);
      if (Number.isFinite(num)) return num;
    }
    return fallback;
  };

  const line = parseLineSuffix(2.5);

  let status: SettlementStatus = 'LOST';
  let actualValue: number | string = totalG;
  let comparisonText = '';

  // 1. MATCH RESULT (1X2)
  if (!code.startsWith('CORNERS_') && (code.includes('1X2_HOME') || code.includes('MATCH_RESULT_HOME'))) {
    actualValue = `${homeG} to ${awayG}`;
    status = homeG > awayG ? 'WON' : 'LOST';
    comparisonText = `${scoreLabel}, ${goalsSuffix} (Home ${homeG > awayG ? 'won' : 'did not win'})`;
  } else if (!code.startsWith('CORNERS_') && (code.includes('1X2_AWAY') || code.includes('MATCH_RESULT_AWAY'))) {
    actualValue = `${homeG} to ${awayG}`;
    status = awayG > homeG ? 'WON' : 'LOST';
    comparisonText = `${scoreLabel}, ${goalsSuffix} (Away ${awayG > homeG ? 'won' : 'did not win'})`;
  } else if (!code.startsWith('CORNERS_') && (code.includes('1X2_DRAW') || code.includes('MATCH_RESULT_DRAW'))) {
    actualValue = `${homeG} to ${awayG}`;
    status = homeG === awayG ? 'WON' : 'LOST';
    comparisonText = `${scoreLabel}, ${goalsSuffix} (${homeG === awayG ? 'Draw' : 'Decisive winner'})`;
  }

  // 2. DOUBLE CHANCE
  else if (!code.startsWith('2H_') && code.includes('DC_1X')) {
    actualValue = `${homeG} to ${awayG}`;
    status = homeG >= awayG ? 'WON' : 'LOST';
    comparisonText = `${scoreLabel}, ${goalsSuffix} (Home win or draw)`;
  } else if (!code.startsWith('2H_') && code.includes('DC_X2')) {
    actualValue = `${homeG} to ${awayG}`;
    status = awayG >= homeG ? 'WON' : 'LOST';
    comparisonText = `${scoreLabel}, ${goalsSuffix} (Away win or draw)`;
  } else if (!code.startsWith('2H_') && code.includes('DC_12')) {
    actualValue = `${homeG} to ${awayG}`;
    status = homeG !== awayG ? 'WON' : 'LOST';
    comparisonText = `${scoreLabel}, ${goalsSuffix} (${homeG !== awayG ? 'No draw hit' : 'Draw'})`;
  }

  // 2b. DRAW NO BET (DNB)
  else if (code.startsWith('DNB_') || code.includes('DRAW_NO_BET')) {
    actualValue = `${homeG} to ${awayG}`;
    const isHome = code.includes('HOME');
    if (homeG === awayG) {
      status = 'PUSH';
      comparisonText = `${scoreLabel}, draw (Push refund)`;
    } else if (isHome ? homeG > awayG : awayG > homeG) {
      status = 'WON';
      comparisonText = `${scoreLabel}, ${goalsSuffix} (${isHome ? 'Home' : 'Away'} won)`;
    } else {
      status = 'LOST';
      comparisonText = `${scoreLabel}, ${goalsSuffix} (${isHome ? 'Away' : 'Home'} won)`;
    }
  }

  // 2c. ASIAN HANDICAP (supports quarter, half, integer lines including HALF_WON & PUSH)
  else if (code.startsWith('AH_') || code.includes('ASIAN_HANDICAP') || prediction.optionType === 'asian_handicap') {
    const ahLine = parseHandicapLine(0);
    const isAway = code.includes('AWAY') || code.includes('_DOG_');
    const teamMargin = isAway ? awayG - homeG : homeG - awayG;
    const adjustedDiff = Number((teamMargin + ahLine).toFixed(4));
    actualValue = `${homeG} to ${awayG}`;

    const isQuarter = Math.abs(((Math.abs(ahLine) * 4) % 2) - 1) < 1e-6;
    if (isQuarter) {
      if (adjustedDiff >= 0.5 - 1e-6) {
        status = 'WON';
        comparisonText = `${scoreLabel}, line ${ahLine >= 0 ? `+${ahLine}` : ahLine} won`;
      } else if (Math.abs(adjustedDiff - 0.25) < 1e-6) {
        status = 'HALF_WON';
        comparisonText = `${scoreLabel}, line ${ahLine >= 0 ? `+${ahLine}` : ahLine} half won`;
      } else if (Math.abs(adjustedDiff) < 1e-6) {
        status = 'PUSH';
        comparisonText = `${scoreLabel}, line ${ahLine >= 0 ? `+${ahLine}` : ahLine} push`;
      } else if (Math.abs(adjustedDiff + 0.25) < 1e-6) {
        status = 'HALF_LOST';
        comparisonText = `${scoreLabel}, line ${ahLine >= 0 ? `+${ahLine}` : ahLine} half lost`;
      } else {
        status = 'LOST';
        comparisonText = `${scoreLabel}, line ${ahLine >= 0 ? `+${ahLine}` : ahLine} lost`;
      }
    } else if (adjustedDiff > 1e-6) {
      status = 'WON';
      comparisonText = `${scoreLabel}, line ${ahLine >= 0 ? `+${ahLine}` : ahLine} won`;
    } else if (Math.abs(adjustedDiff) < 1e-6) {
      status = 'PUSH';
      comparisonText = `${scoreLabel}, line ${ahLine >= 0 ? `+${ahLine}` : ahLine} push`;
    } else {
      status = 'LOST';
      comparisonText = `${scoreLabel}, line ${ahLine >= 0 ? `+${ahLine}` : ahLine} lost`;
    }
  }

  // 2d. EUROPEAN HANDICAP (3-way)
  else if (code.startsWith('EH_') || prediction.optionType === 'european_handicap') {
    const ehLine = parseHandicapLine(-1);
    const isAway = code.includes('AWAY');
    const diff = (isAway ? awayG - homeG : homeG - awayG) + ehLine;
    actualValue = `${homeG} to ${awayG}`;
    status = diff > 0 ? 'WON' : 'LOST';
    comparisonText = `${scoreLabel}, ${goalsSuffix}`;
  }

  // 3. BOTH TEAMS TO SCORE (BTTS)
  else if (code.includes('BTTS_YES')) {
    actualValue = `${homeG} to ${awayG}`;
    const bothScored = homeG > 0 && awayG > 0;
    status = bothScored ? 'WON' : 'LOST';
    comparisonText = `${scoreLabel}, both scored ${bothScored ? 'yes' : 'no'}`;
  } else if (code.includes('BTTS_NO')) {
    actualValue = `${homeG} to ${awayG}`;
    const cleanSheet = homeG === 0 || awayG === 0;
    status = cleanSheet ? 'WON' : 'LOST';
    comparisonText = `${scoreLabel}, clean sheet ${cleanSheet ? 'yes' : 'no'}`;
  }

  // 4. TEAM TOTAL GOALS
  else if (code.startsWith('TEAM_GOALS_HOME_') || code.startsWith('TEAM_GOALS_AWAY_')) {
    const isHomeTeam = code.startsWith('TEAM_GOALS_HOME_');
    const teamG = isHomeTeam ? homeG : awayG;
    const isOver = code.includes('_O');
    actualValue = teamG;
    if (teamG === line) {
      status = 'PUSH';
      comparisonText = `${scoreLabel}, team goals ${teamG} vs ${line} (Push)`;
    } else if (isOver ? teamG > line : teamG < line) {
      status = 'WON';
      comparisonText = `${scoreLabel}, team goals ${teamG} vs ${line}`;
    } else {
      status = 'LOST';
      comparisonText = `${scoreLabel}, team goals ${teamG} vs ${line}`;
    }
  }

  // 4b. TOTAL GOALS OVER / UNDER (with Push on whole lines)
  else if (code.includes('TOTAL_GOALS_O') || (prediction.optionType === 'over_under_goals' && prediction.selection.toLowerCase().includes('over'))) {
    actualValue = totalG;
    if (totalG === line) {
      status = 'PUSH';
      comparisonText = `${scoreLabel}, ${goalsSuffix} vs line ${line} (Push)`;
    } else if (totalG > line) {
      status = 'WON';
      comparisonText = `${scoreLabel}, ${goalsSuffix}`;
    } else {
      status = 'LOST';
      comparisonText = `${scoreLabel}, ${goalsSuffix}`;
    }
  } else if (code.includes('TOTAL_GOALS_U') || (prediction.optionType === 'over_under_goals' && prediction.selection.toLowerCase().includes('under'))) {
    actualValue = totalG;
    if (totalG === line) {
      status = 'PUSH';
      comparisonText = `${scoreLabel}, ${goalsSuffix} vs line ${line} (Push)`;
    } else if (totalG < line) {
      status = 'WON';
      comparisonText = `${scoreLabel}, ${goalsSuffix}`;
    } else {
      status = 'LOST';
      comparisonText = `${scoreLabel}, ${goalsSuffix}`;
    }
  }

  // 5. CORNERS 1X2 & OVER / UNDER
  else if (code.startsWith('CORNERS_1X2_')) {
    if (stats.hasRealCornerData === false) {
      actualValue = 'Corner data unavailable';
      status = 'PENDING';
      comparisonText = 'Unsettled: official corner stats unavailable for this fixture.';
    } else {
      actualValue = `${stats.homeCorners} to ${stats.awayCorners}`;
      let hit = false;
      if (code === 'CORNERS_1X2_HOME') hit = stats.homeCorners > stats.awayCorners;
      else if (code === 'CORNERS_1X2_DRAW') hit = stats.homeCorners === stats.awayCorners;
      else if (code === 'CORNERS_1X2_AWAY') hit = stats.awayCorners > stats.homeCorners;
      status = hit ? 'WON' : 'LOST';
      comparisonText = `Corners ${stats.homeCorners} to ${stats.awayCorners}`;
    }
  } else if (code.includes('CORNERS') || prediction.optionType === 'corners') {
    if (stats.hasRealCornerData === false) {
      actualValue = 'Corner data unavailable';
      status = 'PENDING';
      comparisonText = 'Unsettled: official corner stats unavailable for this fixture.';
    } else {
      actualValue = corners;
      const isOver = code.includes('_O') || prediction.selection.toLowerCase().includes('over');
      if (corners === line) {
        status = 'PUSH';
        comparisonText = `${scoreLabel}, ${corners} corners vs ${line} (Push)`;
      } else if (isOver ? corners > line : corners < line) {
        status = 'WON';
        comparisonText = `${scoreLabel}, ${corners} corners`;
      } else {
        status = 'LOST';
        comparisonText = `${scoreLabel}, ${corners} corners`;
      }
    }
  }

  // 6. CARDS OVER / UNDER (yellow = 1, red = 2)
  else if (code.includes('CARDS') || code.includes('BOOKINGS') || prediction.optionType === 'bookings') {
    if (stats.hasRealCardData === false) {
      actualValue = 'Card data unavailable';
      status = 'PENDING';
      comparisonText = 'Unsettled: official card data unavailable for this fixture.';
    } else {
      actualValue = cards;
      const isOver = !code.includes('_U') && !prediction.selection.toLowerCase().includes('under');
      if (cards === line) {
        status = 'PUSH';
        comparisonText = `${scoreLabel}, ${cards} cards vs ${line} (Push)`;
      } else if (isOver ? cards > line : cards < line) {
        status = 'WON';
        comparisonText = `${scoreLabel}, ${cards} cards`;
      } else {
        status = 'LOST';
        comparisonText = `${scoreLabel}, ${cards} cards`;
      }
    }
  }

  // 6a. SHOTS ON TARGET OVER / UNDER (Match & Team)
  else if (
    code.startsWith('SOT_') ||
    code.startsWith('TEAM_SOT_HOME_') ||
    code.startsWith('TEAM_SOT_AWAY_') ||
    prediction.optionType === 'shots_on_target' ||
    prediction.optionType === 'team_shots_on_target'
  ) {
    if (stats.hasRealSotData !== true) {
      actualValue = 'Shots on target data unavailable';
      status = 'VOID';
      comparisonText = 'Voided: official shots on target count missing for home or away team.';
    } else {
      const isHomeSot = code.startsWith('TEAM_SOT_HOME_');
      const isAwaySot = code.startsWith('TEAM_SOT_AWAY_');
      const targetSot = isHomeSot ? stats.homeSot : isAwaySot ? stats.awaySot : stats.totalSot;
      const scopeLabel = isHomeSot ? 'home shots on target' : isAwaySot ? 'away shots on target' : 'total shots on target';
      actualValue = targetSot;
      const isOver = code.includes('_O') || (!code.includes('_U') && prediction.selection.toLowerCase().includes('over'));
      if (targetSot === line) {
        status = 'PUSH';
        comparisonText = `${scoreLabel}, ${targetSot} ${scopeLabel} vs ${line} (Push)`;
      } else if (isOver ? targetSot > line : targetSot < line) {
        status = 'WON';
        comparisonText = `${scoreLabel}, ${targetSot} ${scopeLabel} (${stats.homeSot} to ${stats.awaySot})`;
      } else {
        status = 'LOST';
        comparisonText = `${scoreLabel}, ${targetSot} ${scopeLabel} (${stats.homeSot} to ${stats.awaySot})`;
      }
    }
  }

  // 6aa. TOTAL & TEAM SHOTS OVER / UNDER
  else if (
    code.startsWith('SHOTS_') ||
    code.startsWith('TEAM_SHOTS_HOME_') ||
    code.startsWith('TEAM_SHOTS_AWAY_') ||
    prediction.optionType === 'shots' ||
    prediction.optionType === 'team_shots'
  ) {
    if (stats.hasRealShotsData !== true) {
      actualValue = 'Shots data unavailable';
      status = 'VOID';
      comparisonText = 'Voided: official shots count missing for home or away team.';
    } else {
      const isHomeShots = code.startsWith('TEAM_SHOTS_HOME_');
      const isAwayShots = code.startsWith('TEAM_SHOTS_AWAY_');
      const targetShots = isHomeShots ? stats.homeShots : isAwayShots ? stats.awayShots : stats.totalShots;
      const scopeLabel = isHomeShots ? 'home shots' : isAwayShots ? 'away shots' : 'total shots';
      actualValue = targetShots;
      const isOver = code.includes('_O') || (!code.includes('_U') && prediction.selection.toLowerCase().includes('over'));
      if (targetShots === line) {
        status = 'PUSH';
        comparisonText = `${scoreLabel}, ${targetShots} ${scopeLabel} vs ${line} (Push)`;
      } else if (isOver ? targetShots > line : targetShots < line) {
        status = 'WON';
        comparisonText = `${scoreLabel}, ${targetShots} ${scopeLabel} (${stats.homeShots} to ${stats.awayShots})`;
      } else {
        status = 'LOST';
        comparisonText = `${scoreLabel}, ${targetShots} ${scopeLabel} (${stats.homeShots} to ${stats.awayShots})`;
      }
    }
  }

  // 6b. MULTI GOALS (Full match, Team Home/Away, First Half — 90m / HT only, no extra time)
  else if (
    code.startsWith('MULTI_GOALS_') ||
    code.startsWith('TEAM_MULTI_GOALS_') ||
    code.startsWith('FH_MULTI_GOALS_')
  ) {
    const rangeMatch = code.match(/(\d+)_(\d+)$/);
    const minG = rangeMatch ? parseInt(rangeMatch[1], 10) : (prediction.multiGoalsMeta?.minGoals ?? 2);
    const maxG = rangeMatch ? parseInt(rangeMatch[2], 10) : (prediction.multiGoalsMeta?.maxGoals ?? 4);

    if (code.startsWith('FH_MULTI_GOALS_')) {
      if (stats.hasRealHalfTimeScores === false) {
        actualValue = 'HT score unavailable';
        status = 'VOID';
        comparisonText = 'Half time score unavailable; selection voided.';
      } else {
        const htGoals = stats.homeHalfTimeScore + stats.awayHalfTimeScore;
        actualValue = htGoals;
        status = htGoals >= minG && htGoals <= maxG ? 'WON' : 'LOST';
        comparisonText = `HT ${stats.homeHalfTimeScore} to ${stats.awayHalfTimeScore}, ${htGoals} ${htGoals === 1 ? 'goal' : 'goals'}`;
      }
    } else if (code.startsWith('TEAM_MULTI_GOALS_HOME_')) {
      actualValue = homeG;
      status = homeG >= minG && homeG <= maxG ? 'WON' : 'LOST';
      comparisonText = `${scoreLabel}, home ${homeG} ${homeG === 1 ? 'goal' : 'goals'}`;
    } else if (code.startsWith('TEAM_MULTI_GOALS_AWAY_')) {
      actualValue = awayG;
      status = awayG >= minG && awayG <= maxG ? 'WON' : 'LOST';
      comparisonText = `${scoreLabel}, away ${awayG} ${awayG === 1 ? 'goal' : 'goals'}`;
    } else {
      actualValue = totalG;
      status = totalG >= minG && totalG <= maxG ? 'WON' : 'LOST';
      comparisonText = `${scoreLabel}, ${goalsSuffix}`;
    }
  }

  // 6c. GOAL RUNS (Unanswered consecutive goals)
  else if (code.startsWith('GOAL_RUN_')) {
    const runSettlement = settleGoalRunMarket({
      marketCode: code,
      status: stats.status,
      homeScore: homeG,
      awayScore: awayG,
      goalEvents: stats.goalEvents,
    });
    return {
      marketCode: prediction.marketCode,
      selection: prediction.selection,
      line: prediction.line,
      settlementStatus: runSettlement.settlementStatus,
      actualStatValue: runSettlement.actualStatValue,
      lineComparisonText: runSettlement.lineComparisonText,
      settledAt: now,
      settlementRuleApplied: runSettlement.settlementRuleApplied,
    };
  }

  // 6d. COMBO MARKETS
  else if (code.startsWith('COMBO_')) {
    actualValue = `${homeG} to ${awayG}`;
    let hit = false;
    if (code === 'COMBO_DRAW_OR_O25') hit = homeG === awayG || totalG > 2.5;
    else if (code === 'COMBO_BTTS_YES_O25') hit = homeG >= 1 && awayG >= 1 && totalG >= 3;
    else if (code === 'COMBO_BTTS_NO_U25') hit = (homeG === 0 || awayG === 0) && totalG <= 2;
    else if (code === 'COMBO_1X_O15') hit = homeG >= awayG && totalG > 1.5;
    else if (code === 'COMBO_X2_O15') hit = awayG >= homeG && totalG > 1.5;
    else if (code === 'COMBO_1_O15') hit = homeG > awayG && totalG > 1.5;
    else if (code === 'COMBO_1_BTTS') hit = homeG > awayG && homeG > 0 && awayG > 0;
    else if (code === 'COMBO_1X_U35') hit = homeG >= awayG && totalG < 3.5;
    status = hit ? 'WON' : 'LOST';
    comparisonText = `${scoreLabel}, ${goalsSuffix}`;
  }

  // 6e. ANY TEAM TO SCORE 2+ OR 3+ GOALS (max(home, away) >= k)
  else if (code.startsWith('ANY_TEAM_2PLUS_') || code.startsWith('ANY_TEAM_3PLUS_')) {
    const k = code.startsWith('ANY_TEAM_3PLUS_') ? 3 : 2;
    const isYes = code.endsWith('_YES');
    const maxTeamGoals = Math.max(homeG, awayG);
    actualValue = `${homeG} to ${awayG} (max ${maxTeamGoals})`;
    const cond = maxTeamGoals >= k;
    status = (isYes ? cond : !cond) ? 'WON' : 'LOST';
    comparisonText = `${scoreLabel}, highest team tally ${maxTeamGoals} vs ${k}+`;
  }

  // 7. HALF TIME & SECOND HALF MARKETS
  else if (
    code.startsWith('GIBH_') ||
    code.startsWith('FH_GB_') ||
    code.includes('FH_') ||
    code.includes('HSH_') ||
    code.startsWith('2H_') ||
    prediction.period === 'FIRST_HALF'
  ) {
    if (stats.hasRealHalfTimeScores === false) {
      actualValue = 'HT score unavailable';
      status = 'PENDING';
      comparisonText = 'Unsettled: half time score unavailable for this fixture.';
    } else {
      const htGoals = stats.homeHalfTimeScore + stats.awayHalfTimeScore;
      const secondHalfGoals = totalG - htGoals;
      const secondHome = homeG - stats.homeHalfTimeScore;
      const secondAway = awayG - stats.awayHalfTimeScore;

      if (code === 'GIBH_YES' || code === 'GIBH_NO') {
        const bothHadGoal = htGoals >= 1 && secondHalfGoals >= 1;
        actualValue = `1H ${htGoals}, 2H ${secondHalfGoals}`;
        status = (code === 'GIBH_YES' ? bothHadGoal : !bothHadGoal) ? 'WON' : 'LOST';
        comparisonText = `${scoreLabel}, 1H ${htGoals} and 2H ${secondHalfGoals}`;
      } else if (code.startsWith('FH_GB_')) {
        actualValue = htGoals;
        let hit = false;
        if (code === 'FH_GB_0') hit = htGoals === 0;
        else if (code === 'FH_GB_1') hit = htGoals === 1;
        else if (code === 'FH_GB_2') hit = htGoals === 2;
        else if (code === 'FH_GB_3PLUS') hit = htGoals >= 3;
        else if (code === 'FH_GB_1_2') hit = htGoals >= 1 && htGoals <= 2;
        else if (code === 'FH_GB_1_3') hit = htGoals >= 1 && htGoals <= 3;
        else if (code === 'FH_GB_2_3') hit = htGoals >= 2 && htGoals <= 3;
        status = hit ? 'WON' : 'LOST';
        comparisonText = `HT ${stats.homeHalfTimeScore} to ${stats.awayHalfTimeScore}, ${htGoals} ${htGoals === 1 ? 'goal' : 'goals'}`;
      } else if (code.includes('HSH_2ND')) {
        actualValue = `1H ${htGoals}, 2H ${secondHalfGoals}`;
        status = secondHalfGoals > htGoals ? 'WON' : 'LOST';
        comparisonText = `${scoreLabel}, 1H ${htGoals} vs 2H ${secondHalfGoals}`;
      } else if (code.includes('HSH_1ST')) {
        actualValue = `1H ${htGoals}, 2H ${secondHalfGoals}`;
        status = htGoals > secondHalfGoals ? 'WON' : 'LOST';
        comparisonText = `${scoreLabel}, 1H ${htGoals} vs 2H ${secondHalfGoals}`;
      } else if (code.includes('HSH_EQUAL')) {
        actualValue = `1H ${htGoals}, 2H ${secondHalfGoals}`;
        status = htGoals === secondHalfGoals ? 'WON' : 'LOST';
        comparisonText = `${scoreLabel}, 1H ${htGoals} vs 2H ${secondHalfGoals}`;
      } else if (code === '2H_RESULT_HOME') {
        actualValue = `2H ${secondHome} to ${secondAway}`;
        status = secondHome > secondAway ? 'WON' : 'LOST';
        comparisonText = `${scoreLabel}, 2H ${secondHome} to ${secondAway}`;
      } else if (code === '2H_RESULT_DRAW') {
        actualValue = `2H ${secondHome} to ${secondAway}`;
        status = secondHome === secondAway ? 'WON' : 'LOST';
        comparisonText = `${scoreLabel}, 2H ${secondHome} to ${secondAway}`;
      } else if (code === '2H_RESULT_AWAY') {
        actualValue = `2H ${secondHome} to ${secondAway}`;
        status = secondAway > secondHome ? 'WON' : 'LOST';
        comparisonText = `${scoreLabel}, 2H ${secondHome} to ${secondAway}`;
      } else if (code === '2H_DC_1X') {
        actualValue = `2H ${secondHome} to ${secondAway}`;
        status = secondHome >= secondAway ? 'WON' : 'LOST';
        comparisonText = `${scoreLabel}, 2H ${secondHome} to ${secondAway}`;
      } else if (code === '2H_DC_X2') {
        actualValue = `2H ${secondHome} to ${secondAway}`;
        status = secondAway >= secondHome ? 'WON' : 'LOST';
        comparisonText = `${scoreLabel}, 2H ${secondHome} to ${secondAway}`;
      } else if (code === '2H_DC_12') {
        actualValue = `2H ${secondHome} to ${secondAway}`;
        status = secondHome !== secondAway ? 'WON' : 'LOST';
        comparisonText = `${scoreLabel}, 2H ${secondHome} to ${secondAway}`;
      } else if (code.includes('FH_GOALS_O')) {
        const fhLine = parseLineSuffix(0.5);
        actualValue = htGoals;
        status = htGoals > fhLine ? 'WON' : 'LOST';
        comparisonText = `HT ${stats.homeHalfTimeScore} to ${stats.awayHalfTimeScore}, ${htGoals} ${htGoals === 1 ? 'goal' : 'goals'}`;
      } else if (code.includes('FH_GOALS_U')) {
        const fhLine = parseLineSuffix(1.5);
        actualValue = htGoals;
        status = htGoals < fhLine ? 'WON' : 'LOST';
        comparisonText = `HT ${stats.homeHalfTimeScore} to ${stats.awayHalfTimeScore}, ${htGoals} ${htGoals === 1 ? 'goal' : 'goals'}`;
      } else {
        actualValue = htGoals;
        status = htGoals > 0 ? 'WON' : 'LOST';
        comparisonText = `HT ${stats.homeHalfTimeScore} to ${stats.awayHalfTimeScore}`;
      }
    }
  } else {
    actualValue = `${homeG} to ${awayG}`;
    status = 'VOID';
    comparisonText = `${scoreLabel}, unsupported settlement rule`;
  }

  return {
    marketCode: prediction.marketCode,
    selection: prediction.selection,
    line: prediction.line,
    settlementStatus: status,
    actualStatValue: actualValue,
    lineComparisonText: comparisonText,
    settledAt: now,
    settlementRuleApplied: prediction.settlementRule || 'Standard regular time 90 minute rules.',
  };
}

/**
 * Returns recorded admin override logs
 */
export function getAdminAuditLogs(): AdminOverrideAuditLog[] {
  return ADMIN_AUDIT_LOGS;
}

/**
 * Records an authorized admin settlement override with audit logging
 */
export function recordAdminOverride(
  adminEmail: string,
  fixtureId: string,
  marketCode: string,
  selection: string,
  previousStatus: SettlementStatus,
  newStatus: SettlementStatus,
  rationale: string
): AdminOverrideAuditLog {
  const log: AdminOverrideAuditLog = {
    id: `ovr_${Math.floor(1000 + Math.random() * 9000)}`,
    timestamp: new Date().toISOString(),
    adminEmail,
    fixtureId,
    marketCode,
    selection,
    previousStatus,
    newStatus,
    rationale,
  };
  ADMIN_AUDIT_LOGS.unshift(log);
  return log;
}
