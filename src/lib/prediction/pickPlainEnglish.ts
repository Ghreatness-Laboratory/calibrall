import { MarketBoardEntry, MarketPrediction, WrittenMatchExplanation } from '@/types';
import { cleanDisplayText, displayName } from '@/lib/utils/formatText';
import { getOptionTypeLabel } from '@/lib/prediction/marketCatalog';

function pluralGoals(n: number): string {
  return n === 1 ? '1 goal' : `${n} goals`;
}

function pluralCorners(n: number): string {
  return n === 1 ? '1 corner' : `${n} corners`;
}

function pluralCards(n: number): string {
  return n === 1 ? '1 card' : `${n} cards`;
}

function pluralShots(n: number): string {
  return n === 1 ? '1 shot' : `${n} shots`;
}

function pluralSot(n: number): string {
  return n === 1 ? '1 shot on target' : `${n} shots on target`;
}

function formatLineNumber(n: number): string {
  if (Number.isInteger(n)) return String(n);
  return String(Number(n.toFixed(2)));
}

export function formatSignedHandicapLine(line: number): string {
  if (Math.abs(line) < 1e-6) return '0';
  const formatted = formatLineNumber(Math.abs(line));
  return line > 0 ? `+${formatted}` : `\u2212${formatted}`;
}

export function parseAhLineFromPrediction(p: {
  marketCode?: string;
  handicapLine?: number;
  line?: number | null;
}): number | null {
  if (typeof p.handicapLine === 'number' && Number.isFinite(p.handicapLine)) {
    return p.handicapLine;
  }
  if (typeof p.line === 'number' && Number.isFinite(p.line)) {
    return p.line;
  }
  const code = String(p.marketCode || '').toUpperCase();
  // Format 1: AH_HOME_P1_25, AH_AWAY_M0_75, AH_HOME_P0, AH_AWAY_M1
  const v25Match = code.match(/^AH_(?:HOME|AWAY)_(P|M)(\d+(?:_\d+)?)$/);
  if (v25Match) {
    const sign = v25Match[1] === 'M' ? -1 : 1;
    const num = Number(v25Match[2].replace('_', '.'));
    return Number.isFinite(num) ? sign * num : null;
  }
  // Format 2: AH_HOME_-1.5, AH_AWAY_0.5
  const legacyMatch = code.match(/^AH_(?:HOME|AWAY)_(-?\d+(?:\.\d+)?)$/);
  if (legacyMatch) {
    const num = Number(legacyMatch[1]);
    return Number.isFinite(num) ? num : null;
  }
  return null;
}

function parseOuLineFromCodeOrLine(code: string, fallbackLine?: number | null): number | null {
  if (typeof fallbackLine === 'number' && Number.isFinite(fallbackLine)) {
    return fallbackLine;
  }
  const match = code.match(/_(?:O|U)(\d+)(?:_PUSH)?$/i);
  if (!match) return null;
  const digits = match[1];
  if (digits.length === 2 || digits.length === 3) {
    const parsed = Number(digits) / 10;
    return Number.isFinite(parsed) ? parsed : null;
  }
  const parsed = Number(digits);
  return Number.isFinite(parsed) ? parsed : null;
}

function buildOverUnderSentence(params: {
  subject: string;
  direction: 'over' | 'under';
  line: number;
  unitPlural: (n: number) => string;
  extraRuleNote?: string;
}): string {
  const { subject, direction, line, unitPlural, extraRuleNote } = params;
  const isWhole = Math.abs(line % 1) < 1e-6;
  const noteSuffix = extraRuleNote ? ` ${extraRuleNote}` : '';

  if (direction === 'over') {
    if (isWhole) {
      const n = Math.round(line);
      const minWin = n + 1;
      const maxLose = n - 1;
      const loseText =
        maxLose <= 0
          ? unitPlural(0)
          : maxLose === 1
          ? `0 or ${unitPlural(1)}`
          : `${maxLose} or fewer`;
      return cleanDisplayText(
        `${subject} reaches ${minWin} or more${noteSuffix}. Exactly ${unitPlural(n)} refunds the stake (push); ${loseText} loses.`
      );
    }
    const minWin = Math.floor(line) + 1;
    const maxLose = Math.floor(line);
    const loseText =
      maxLose <= 0
        ? unitPlural(0)
        : maxLose === 1
        ? `0 or ${unitPlural(1)}`
        : `${maxLose} or fewer`;
    return cleanDisplayText(
      `${subject} reaches ${minWin} or more${noteSuffix}. ${loseText} loses.`
    );
  }

  // Under
  if (isWhole) {
    const n = Math.round(line);
    const maxWin = n - 1;
    const minLose = n + 1;
    const winText =
      maxWin <= 0
        ? unitPlural(0)
        : maxWin === 1
        ? `0 or ${unitPlural(1)}`
        : `${maxWin} or fewer`;
    return cleanDisplayText(
      `${subject} stays at ${winText}${noteSuffix}. Exactly ${unitPlural(n)} refunds the stake (push); ${minLose} or more loses.`
    );
  }
  const maxWin = Math.floor(line);
  const minLose = Math.floor(line) + 1;
  const winText =
    maxWin <= 0
      ? unitPlural(0)
      : maxWin === 1
      ? `0 or ${unitPlural(1)}`
      : `${maxWin} or fewer`;
  return cleanDisplayText(
    `${subject} stays at ${winText}${noteSuffix}. ${minLose} or more loses.`
  );
}

function buildAsianHandicapSentence(team: string, opp: string, line: number): string | null {
  if (!Number.isFinite(line)) return null;
  const roundedQuarter = Math.round(line * 4) / 4;
  if (Math.abs(line - roundedQuarter) > 1e-4) return null;

  const isWhole = Math.abs(roundedQuarter % 1) < 1e-6;
  const isHalf = Math.abs((Math.abs(roundedQuarter) * 2) % 2 - 1) < 1e-6;
  const isQuarter = Math.abs((Math.abs(roundedQuarter) * 4) % 2 - 1) < 1e-6;

  // Whole line: 0, +1, -1, +2, -2, ...
  if (isWhole) {
    const n = Math.round(roundedQuarter);
    if (n === 0) {
      return cleanDisplayText(
        `${team} wins in regular time. A draw refunds the stake (push). ${opp} winning loses.`
      );
    }
    if (n > 0) {
      const cushion = n - 1;
      const winPart =
        cushion === 0
          ? `${team} wins or draws.`
          : cushion === 1
          ? `${team} wins, draws, or loses by only 1 goal.`
          : `${team} wins, draws, or loses by ${cushion} or fewer goals.`;
      return cleanDisplayText(
        `${winPart} Losing by exactly ${pluralGoals(n)} refunds the stake (push). Losing by ${n + 1} or more loses.`
      );
    }
    const reqMargin = Math.abs(n);
    const losePart =
      reqMargin === 1
        ? 'Drawing or losing loses.'
        : `Winning by ${reqMargin - 1} or fewer, drawing, or losing loses.`;
    return cleanDisplayText(
      `${team} wins by ${reqMargin + 1} or more goals. Winning by exactly ${pluralGoals(reqMargin)} refunds the stake (push). ${losePart}`
    );
  }

  // Half line: -0.5, +0.5, -1.5, +1.5, ...
  if (isHalf) {
    if (roundedQuarter > 0) {
      const maxLoss = Math.floor(roundedQuarter);
      if (maxLoss === 0) {
        return cleanDisplayText(
          `${team} wins or draws in regular time. Losing loses.`
        );
      }
      if (maxLoss === 1) {
        return cleanDisplayText(
          `${team} wins, draws, or loses by only 1 goal. Losing by 2 or more loses.`
        );
      }
      return cleanDisplayText(
        `${team} wins, draws, or loses by ${maxLoss} or fewer goals. Losing by ${maxLoss + 1} or more loses.`
      );
    }
    const need = Math.ceil(Math.abs(roundedQuarter));
    if (need === 1) {
      return cleanDisplayText(
        `${team} wins in regular time. A draw or ${opp} win loses.`
      );
    }
    return cleanDisplayText(
      `${team} wins by ${need} or more goals. Winning by fewer than ${need}, drawing, or losing loses.`
    );
  }

  // Quarter line: +0.25, +0.75, +1.25, -0.25, -0.75, -1.25, ...
  if (isQuarter) {
    if (roundedQuarter > 0) {
      // Positive .25 (e.g. +0.25, +1.25, +2.25) -> half_won at -floor, full win above
      const frac = roundedQuarter - Math.floor(roundedQuarter);
      if (Math.abs(frac - 0.25) < 1e-4) {
        const k = Math.floor(roundedQuarter);
        if (k === 0) {
          return cleanDisplayText(
            `${team} wins for a full win. A draw pays half (half wins, half refunds). Losing loses.`
          );
        }
        const winPart =
          k === 1
            ? `${team} wins, draws, or loses by only 1 goal.`
            : `${team} wins, draws, or loses by ${k} or fewer goals.`;
        return cleanDisplayText(
          `${winPart} Losing by exactly ${k} pays half. Losing by ${k + 1} or more loses.`
        );
      }
      // Positive .75 (e.g. +0.75, +1.75) -> full win up to -k, half_lost at -(k+1), lost at -(k+2)
      const k = Math.floor(roundedQuarter);
      const winPart =
        k === 0
          ? `${team} wins or draws.`
          : k === 1
          ? `${team} wins, draws, or loses by only 1 goal.`
          : `${team} wins, draws, or loses by ${k} or fewer goals.`;
      return cleanDisplayText(
        `${winPart} Losing by exactly ${pluralGoals(k + 1)} loses half (half refunds, half loses). Losing by ${k + 2} or more loses.`
      );
    }

    // Negative quarter lines
    const absVal = Math.abs(roundedQuarter);
    const frac = absVal - Math.floor(absVal);
    const k = Math.floor(absVal);
    if (Math.abs(frac - 0.25) < 1e-4) {
      // -0.25, -1.25, -2.25 -> full win >= k+1, half_lost at k, lost < k
      if (k === 0) {
        return cleanDisplayText(
          `${team} wins in regular time. A draw loses half (half refunds, half loses). Losing loses.`
        );
      }
      const loseRest =
        k === 1 ? 'Drawing or losing loses.' : `Winning by fewer than ${k}, drawing, or losing loses.`;
      return cleanDisplayText(
        `${team} wins by ${k + 1} or more goals. Winning by exactly ${pluralGoals(k)} loses half (half refunds, half loses). ${loseRest}`
      );
    }
    // -0.75, -1.75 -> full win >= k+2, half_won at k+1, lost <= k
    const loseRest =
      k === 0 ? 'Drawing or losing loses.' : `Winning by ${k} or fewer, drawing, or losing loses.`;
    return cleanDisplayText(
      `${team} wins by ${k + 2} or more goals. Winning by exactly ${pluralGoals(k + 1)} pays half. ${loseRest}`
    );
  }

  return null;
}

/**
 * Returns a verified plain-English settlement sentence for a football market prediction,
 * verified directly against src/lib/prediction/settlementEngine.ts.
 * Returns null if no verified settlement template exists (caller should hide the box).
 */
export function getVerifiedPickMeaning(params: {
  prediction: Pick<
    MarketPrediction,
    'marketCode' | 'optionType' | 'marketCategory' | 'selection' | 'line' | 'handicapLine' | 'period' | 'multiGoalsMeta'
  >;
  homeTeamName: string;
  awayTeamName: string;
}): string | null {
  const { prediction } = params;
  const code = String(prediction.marketCode || '').toUpperCase();
  const home = cleanDisplayText(displayName(params.homeTeamName) || params.homeTeamName || 'Home');
  const away = cleanDisplayText(displayName(params.awayTeamName) || params.awayTeamName || 'Away');

  // 1. 1X2 (Regular Time)
  if (code === '1X2_HOME' || code === 'MATCH_RESULT_HOME') {
    return cleanDisplayText(`${home} wins in regular time (90 minutes plus stoppage time).`);
  }
  if (code === '1X2_AWAY' || code === 'MATCH_RESULT_AWAY') {
    return cleanDisplayText(`${away} wins in regular time (90 minutes plus stoppage time).`);
  }
  if (code === '1X2_DRAW' || code === 'MATCH_RESULT_DRAW') {
    return cleanDisplayText('The match finishes level after regular time (90 minutes plus stoppage time).');
  }

  // 2. Double Chance
  if (code === 'DC_1X') {
    return cleanDisplayText(`${home} wins or draws in regular time. Loses only if ${away} wins.`);
  }
  if (code === 'DC_X2') {
    return cleanDisplayText(`${away} wins or draws in regular time. Loses only if ${home} wins.`);
  }
  if (code === 'DC_12') {
    return cleanDisplayText(`Either ${home} or ${away} wins in regular time. Loses only if the match ends in a draw.`);
  }

  // 3. Draw No Bet
  if (code === 'DNB_HOME') {
    return cleanDisplayText(`${home} wins in regular time. A draw refunds the stake (push); ${away} win loses.`);
  }
  if (code === 'DNB_AWAY') {
    return cleanDisplayText(`${away} wins in regular time. A draw refunds the stake (push); ${home} win loses.`);
  }

  // 4. Asian Handicap (whole, half, quarter)
  if (code.startsWith('AH_') || prediction.optionType === 'asian_handicap') {
    const line = parseAhLineFromPrediction(prediction);
    if (line === null) return null;
    const isAway = code.includes('AWAY') || code.includes('_DOG_');
    const team = isAway ? away : home;
    const opp = isAway ? home : away;
    return buildAsianHandicapSentence(team, opp, line);
  }

  // 5. European Handicap (3-way, no push)
  if (code === 'EH_HOME_M1') {
    return cleanDisplayText(
      `${home} wins regular time by 2 or more goals (3 way handicap; winning by 1, drawing, or losing loses).`
    );
  }
  if (code === 'EH_AWAY_P1') {
    return cleanDisplayText(
      `${away} wins or draws in regular time (3 way +1 handicap; no push).`
    );
  }
  if (code === 'EH_HOME_P1') {
    return cleanDisplayText(
      `${home} wins or draws in regular time (3 way +1 handicap; no push).`
    );
  }

  // 6. Both Teams to Score
  if (code === 'BTTS_YES') {
    return cleanDisplayText(`Both ${home} and ${away} score at least 1 goal in regular time.`);
  }
  if (code === 'BTTS_NO') {
    return cleanDisplayText('At least one team fails to score in regular time (at least one clean sheet).');
  }

  // 7. Team Goals Over/Under
  if (code.startsWith('TEAM_GOALS_HOME_') || code.startsWith('TEAM_GOALS_AWAY_')) {
    const isHome = code.startsWith('TEAM_GOALS_HOME_');
    const team = isHome ? home : away;
    const line = parseOuLineFromCodeOrLine(code, prediction.line);
    if (line === null) return null;
    const direction = code.includes('_U') ? 'under' : 'over';
    return buildOverUnderSentence({
      subject: `${team} regular time scoring`,
      direction,
      line,
      unitPlural: pluralGoals,
    });
  }

  // 8. Total Goals Over/Under
  if (code.startsWith('TOTAL_GOALS_')) {
    const line = parseOuLineFromCodeOrLine(code, prediction.line);
    if (line === null) return null;
    const direction = code.includes('_U') ? 'under' : 'over';
    return buildOverUnderSentence({
      subject: 'Combined regular time total',
      direction,
      line,
      unitPlural: pluralGoals,
    });
  }

  // 9. Unverified Goal Bounds (GB_* / TGB_*) -> settlementEngine has no branch and settles VOID
  if (code.startsWith('GB_') || code.startsWith('TGB_')) {
    return null;
  }

  // 10. Multi Goals (Full match, Team, First Half)
  if (
    code.startsWith('MULTI_GOALS_') ||
    code.startsWith('TEAM_MULTI_GOALS_') ||
    code.startsWith('FH_MULTI_GOALS_')
  ) {
    const match = code.match(/(\d+)_(\d+)$/);
    const minG = match ? parseInt(match[1], 10) : prediction.multiGoalsMeta?.minGoals;
    const maxG = match ? parseInt(match[2], 10) : prediction.multiGoalsMeta?.maxGoals;
    if (typeof minG !== 'number' || typeof maxG !== 'number' || !Number.isFinite(minG) || !Number.isFinite(maxG)) {
      return null;
    }
    if (code.startsWith('FH_MULTI_GOALS_')) {
      return cleanDisplayText(
        `Total 1st half goals finish between ${minG} and ${maxG} inclusive. Any other 1st half tally loses.`
      );
    }
    if (code.startsWith('TEAM_MULTI_GOALS_HOME_')) {
      return cleanDisplayText(
        `${home} scores between ${minG} and ${maxG} regular time goals inclusive. Outside that range loses.`
      );
    }
    if (code.startsWith('TEAM_MULTI_GOALS_AWAY_')) {
      return cleanDisplayText(
        `${away} scores between ${minG} and ${maxG} regular time goals inclusive. Outside that range loses.`
      );
    }
    return cleanDisplayText(
      `Combined regular time goals finish between ${minG} and ${maxG} inclusive. Fewer than ${minG} or more than ${maxG} loses.`
    );
  }

  // 11. Any Team 2+ / 3+ Goals
  if (code === 'ANY_TEAM_2PLUS_YES' || code === 'ANY_TEAM_3PLUS_YES') {
    const k = code.includes('3PLUS') ? 3 : 2;
    return cleanDisplayText(
      `Either ${home} or ${away} scores ${k} or more regular time goals on its own.`
    );
  }
  if (code === 'ANY_TEAM_2PLUS_NO' || code === 'ANY_TEAM_3PLUS_NO') {
    const k = code.includes('3PLUS') ? 3 : 2;
    return cleanDisplayText(
      `Neither team reaches ${k} regular time goals (both score ${k - 1} or fewer).`
    );
  }

  // 12. Corners 1X2 & Total Corners Over/Under (Team corners & Corner handicap lack separate settlementEngine branches -> return null)
  if (code.startsWith('TEAM_CORNERS_') || code.startsWith('CORNER_HANDICAP_')) {
    return null;
  }
  if (code === 'CORNERS_1X2_HOME') {
    return cleanDisplayText(
      `${home} takes more regular time corners than ${away}. Equal corners or ${away} taking more loses.`
    );
  }
  if (code === 'CORNERS_1X2_AWAY') {
    return cleanDisplayText(
      `${away} takes more regular time corners than ${home}. Equal corners or ${home} taking more loses.`
    );
  }
  if (code === 'CORNERS_1X2_DRAW') {
    return cleanDisplayText(
      `${home} and ${away} finish regular time with the exact same number of corners.`
    );
  }
  if (code.startsWith('CORNERS_O') || code.startsWith('CORNERS_U') || code.startsWith('TOTAL_CORNERS_O') || code.startsWith('TOTAL_CORNERS_U')) {
    const line = parseOuLineFromCodeOrLine(code, prediction.line);
    if (line === null) return null;
    const direction = code.includes('_U') ? 'under' : 'over';
    return buildOverUnderSentence({
      subject: 'Combined regular time corners',
      direction,
      line,
      unitPlural: pluralCorners,
    });
  }

  // 13. Cards (Team cards & Booking points lack separate settlementEngine branches -> return null)
  if (code.startsWith('TEAM_CARDS_') || code.startsWith('BOOKING_POINTS_')) {
    return null;
  }
  if (code === 'CARDS_BOTH_TEAMS_YES') {
    return cleanDisplayText(
      `Both ${home} and ${away} receive at least 1 card (yellow or red) in regular time.`
    );
  }
  if (code === 'CARDS_BOTH_TEAMS_NO') {
    return cleanDisplayText(
      'At least one team finishes regular time without receiving a yellow or red card.'
    );
  }
  if (code.startsWith('CARDS_O') || code.startsWith('CARDS_U')) {
    const line = parseOuLineFromCodeOrLine(code, prediction.line);
    if (line === null) return null;
    const direction = code.includes('_U') ? 'under' : 'over';
    return buildOverUnderSentence({
      subject: 'Total regular time card count (yellow counts as 1, red as 2)',
      direction,
      line,
      unitPlural: pluralCards,
    });
  }

  // 13b. Shots & Shots on Target (Match & Team)
  if (code.startsWith('TEAM_SHOTS_HOME_') || code.startsWith('TEAM_SHOTS_AWAY_')) {
    const isHome = code.startsWith('TEAM_SHOTS_HOME_');
    const team = isHome ? home : away;
    const line = parseOuLineFromCodeOrLine(code, prediction.line);
    if (line === null) return null;
    const direction = code.includes('_U') ? 'under' : 'over';
    const base = buildOverUnderSentence({
      subject: `${team} regular time shots`,
      direction,
      line,
      unitPlural: pluralShots,
    });
    return cleanDisplayText(`${base} Counts all shots by the team, including blocked ones.`);
  }
  if (code.startsWith('SHOTS_O') || code.startsWith('SHOTS_U')) {
    const line = parseOuLineFromCodeOrLine(code, prediction.line);
    if (line === null) return null;
    const direction = code.includes('_U') ? 'under' : 'over';
    const base = buildOverUnderSentence({
      subject: 'Combined regular time shots',
      direction,
      line,
      unitPlural: pluralShots,
    });
    return cleanDisplayText(`${base} Counts all shots by the team, including blocked ones.`);
  }
  if (code.startsWith('TEAM_SOT_HOME_') || code.startsWith('TEAM_SOT_AWAY_')) {
    const isHome = code.startsWith('TEAM_SOT_HOME_');
    const team = isHome ? home : away;
    const line = parseOuLineFromCodeOrLine(code, prediction.line);
    if (line === null) return null;
    const direction = code.includes('_U') ? 'under' : 'over';
    const base = buildOverUnderSentence({
      subject: `${team} regular time shots on target`,
      direction,
      line,
      unitPlural: pluralSot,
    });
    return cleanDisplayText(`${base} Counts shots that hit the target or were saved, not blocked.`);
  }
  if (code.startsWith('SOT_O') || code.startsWith('SOT_U')) {
    const line = parseOuLineFromCodeOrLine(code, prediction.line);
    if (line === null) return null;
    const direction = code.includes('_U') ? 'under' : 'over';
    const base = buildOverUnderSentence({
      subject: 'Combined regular time shots on target',
      direction,
      line,
      unitPlural: pluralSot,
    });
    return cleanDisplayText(`${base} Counts shots that hit the target or were saved, not blocked.`);
  }

  // 14. Half Markets
  if (code === 'GIBH_YES') {
    return cleanDisplayText(
      'At least 1 goal is scored in the 1st half and at least 1 goal is scored in the 2nd half.'
    );
  }
  if (code === 'GIBH_NO') {
    return cleanDisplayText('At least one half ends with 0 goals scored.');
  }
  if (code.startsWith('FH_GB_')) {
    const suffix = code.replace('FH_GB_', '');
    if (suffix === '0') return 'Exactly 0 goals are scored in the 1st half.';
    if (suffix === '1') return 'Exactly 1 goal is scored in the 1st half.';
    if (suffix === '2') return 'Exactly 2 goals are scored in the 1st half.';
    if (suffix === '3PLUS') return '3 or more goals are scored in the 1st half.';
    const bandMatch = suffix.match(/^(\d+)_(\d+)$/);
    if (bandMatch) {
      return cleanDisplayText(
        `Total 1st half goals finish between ${bandMatch[1]} and ${bandMatch[2]} inclusive.`
      );
    }
    return null;
  }
  if (code.startsWith('FH_GOALS_O') || code.startsWith('FH_GOALS_U')) {
    const line = parseOuLineFromCodeOrLine(code, prediction.line);
    if (line === null) return null;
    const direction = code.includes('_U') ? 'under' : 'over';
    return buildOverUnderSentence({
      subject: 'Total 1st half goals',
      direction,
      line,
      unitPlural: pluralGoals,
    });
  }
  if (code === 'HSH_1ST') {
    return 'More regular time goals are scored in the 1st half than in the 2nd half.';
  }
  if (code === 'HSH_2ND') {
    return 'More regular time goals are scored in the 2nd half than in the 1st half.';
  }
  if (code === 'HSH_EQUAL') {
    return 'The 1st half and 2nd half finish with the exact same number of goals.';
  }
  if (code === '2H_RESULT_HOME') {
    return cleanDisplayText(
      `Settled on 2nd half goals only: ${home} scores more goals than ${away} after half time.`
    );
  }
  if (code === '2H_RESULT_AWAY') {
    return cleanDisplayText(
      `Settled on 2nd half goals only: ${away} scores more goals than ${home} after half time.`
    );
  }
  if (code === '2H_RESULT_DRAW') {
    return cleanDisplayText(
      `Settled on 2nd half goals only: ${home} and ${away} score the same number of goals after half time.`
    );
  }
  if (code === '2H_DC_1X') {
    return cleanDisplayText(
      `Settled on 2nd half goals only: ${home} scores at least as many goals as ${away} after half time.`
    );
  }
  if (code === '2H_DC_X2') {
    return cleanDisplayText(
      `Settled on 2nd half goals only: ${away} scores at least as many goals as ${home} after half time.`
    );
  }
  if (code === '2H_DC_12') {
    return cleanDisplayText(
      'Settled on 2nd half goals only: one team scores more goals than the other after half time (not level).'
    );
  }

  // 15. Combos
  if (code === 'COMBO_DRAW_OR_O25') {
    return cleanDisplayText(
      'Regular time finishes in a draw OR total regular time goals reach 3 or more.'
    );
  }
  if (code === 'COMBO_BTTS_YES_O25') {
    return cleanDisplayText(
      `Both ${home} and ${away} score at least 1 goal AND total regular time goals reach 3 or more.`
    );
  }
  if (code === 'COMBO_BTTS_NO_U25') {
    return cleanDisplayText(
      'At least one team fails to score AND total regular time goals stay at 2 or fewer.'
    );
  }
  if (code === 'COMBO_1X_O15') {
    return cleanDisplayText(
      `${home} wins or draws AND total regular time goals reach 2 or more.`
    );
  }
  if (code === 'COMBO_X2_O15') {
    return cleanDisplayText(
      `${away} wins or draws AND total regular time goals reach 2 or more.`
    );
  }
  if (code === 'COMBO_1_O15') {
    return cleanDisplayText(
      `${home} wins regular time AND total regular time goals reach 2 or more.`
    );
  }
  if (code === 'COMBO_1_BTTS') {
    return cleanDisplayText(
      `${home} wins regular time AND both ${home} and ${away} score at least 1 goal.`
    );
  }
  if (code === 'COMBO_1X_U35') {
    return cleanDisplayText(
      `${home} wins or draws AND total regular time goals stay at 3 or fewer.`
    );
  }

  // 16. Goal Runs
  if (code === 'GOAL_RUN_2_YES' || code === 'GOAL_RUN_3_YES') {
    const k = code.includes('GOAL_RUN_3_') ? 3 : 2;
    return cleanDisplayText(
      `Either ${home} or ${away} scores ${k} consecutive unanswered goals during regular time.`
    );
  }
  if (code === 'GOAL_RUN_2_NO' || code === 'GOAL_RUN_3_NO') {
    const k = code.includes('GOAL_RUN_3_') ? 3 : 2;
    return cleanDisplayText(
      `Neither team scores ${k} consecutive unanswered goals during regular time.`
    );
  }

  return null;
}

export interface NextStricterLineResult {
  label: string;
  probabilityPct: number;
}

interface CandidateProb {
  marketCode: string;
  prob: number;
  line?: number | null;
  handicapLine?: number;
}

function collectCandidateProbs(
  predictions: MarketPrediction[],
  marketBoard?: MarketBoardEntry[]
): CandidateProb[] {
  const byCode = new Map<string, CandidateProb>();
  for (const p of predictions) {
    const prob = p.calibratedProbability ?? p.modelProbability;
    if (typeof prob === 'number' && Number.isFinite(prob) && prob > 0 && prob <= 1) {
      byCode.set(p.marketCode.toUpperCase(), {
        marketCode: p.marketCode.toUpperCase(),
        prob,
        line: p.line,
        handicapLine: p.handicapLine,
      });
    }
  }
  if (Array.isArray(marketBoard)) {
    for (const entry of marketBoard) {
      const code = String(entry.marketCode || '').toUpperCase();
      if (!code || byCode.has(code)) continue;
      const prob = entry.calibratedProbability ?? entry.probability;
      if (typeof prob === 'number' && Number.isFinite(prob) && prob > 0 && prob <= 1) {
        byCode.set(code, {
          marketCode: code,
          prob,
          line: entry.line,
        });
      }
    }
  }
  return Array.from(byCode.values());
}

/**
 * Finds the next stricter line in the same market ladder from real evaluated candidates.
 * Never fabricates probabilities; returns null if no stricter candidate exists.
 */
export function findNextStricterLine(params: {
  topPick: MarketPrediction;
  predictions: MarketPrediction[];
  marketBoard?: MarketBoardEntry[];
  homeTeamName: string;
  awayTeamName: string;
}): NextStricterLineResult | null {
  const { topPick, predictions, marketBoard, homeTeamName, awayTeamName } = params;
  const code = String(topPick.marketCode || '').toUpperCase();
  const candidates = collectCandidateProbs(predictions, marketBoard);
  const home = cleanDisplayText(displayName(homeTeamName) || homeTeamName || 'Home');
  const away = cleanDisplayText(displayName(awayTeamName) || awayTeamName || 'Away');

  // 1. Asian Handicap: stricter means smaller (more negative / less positive) line on same side
  if (code.startsWith('AH_HOME_') || code.startsWith('AH_AWAY_')) {
    const sidePrefix = code.startsWith('AH_HOME_') ? 'AH_HOME_' : 'AH_AWAY_';
    const curLine = parseAhLineFromPrediction(topPick);
    if (curLine === null) return null;
    const stricter = candidates
      .filter((c) => c.marketCode.startsWith(sidePrefix))
      .map((c) => ({ c, line: parseAhLineFromPrediction(c) }))
      .filter((item): item is { c: CandidateProb; line: number } => item.line !== null && item.line < curLine - 1e-4)
      .sort((a, b) => b.line - a.line);

    if (stricter.length > 0) {
      const next = stricter[0];
      const probPct = Number((next.c.prob * 100).toFixed(1));
      return {
        label: cleanDisplayText(`Next line ${formatSignedHandicapLine(next.line)}: ${probPct.toFixed(1)}%`),
        probabilityPct: probPct,
      };
    }
    return null;
  }

  // 2. Over/Under ladders (Goals, Team Goals, 1H Goals, Corners, Cards)
  const ouLadderPrefixes = [
    'TOTAL_GOALS_',
    'TEAM_GOALS_HOME_',
    'TEAM_GOALS_AWAY_',
    'FH_GOALS_',
    'TOTAL_CORNERS_',
    'CORNERS_',
    'CARDS_',
    'TEAM_CARDS_HOME_',
    'TEAM_CARDS_AWAY_',
    'SHOTS_',
    'TEAM_SHOTS_HOME_',
    'TEAM_SHOTS_AWAY_',
    'SOT_',
    'TEAM_SOT_HOME_',
    'TEAM_SOT_AWAY_',
  ];
  for (const prefix of ouLadderPrefixes) {
    const isOver = code.startsWith(`${prefix}O`);
    const isUnder = code.startsWith(`${prefix}U`);
    if (!isOver && !isUnder) continue;
    // Avoid mixing CORNERS_1X2_ or CARDS_BOTH_TEAMS_
    if (code.startsWith('CORNERS_1X2_') || code.startsWith('CARDS_BOTH_TEAMS_')) continue;

    const curLine = parseOuLineFromCodeOrLine(code, topPick.line);
    if (curLine === null) return null;
    const dirPrefix = `${prefix}${isOver ? 'O' : 'U'}`;
    const stricter = candidates
      .filter((c) => c.marketCode.startsWith(dirPrefix))
      .map((c) => ({ c, line: parseOuLineFromCodeOrLine(c.marketCode, c.line) }))
      .filter((item): item is { c: CandidateProb; line: number } => {
        if (item.line === null) return false;
        return isOver ? item.line > curLine + 1e-4 : item.line < curLine - 1e-4;
      })
      .sort((a, b) => (isOver ? a.line - b.line : b.line - a.line));

    if (stricter.length > 0) {
      const next = stricter[0];
      const probPct = Number((next.c.prob * 100).toFixed(1));
      const dirWord = isOver ? 'Over' : 'Under';
      return {
        label: cleanDisplayText(`Next line ${dirWord} ${formatLineNumber(next.line)}: ${probPct.toFixed(1)}%`),
        probabilityPct: probPct,
      };
    }
    return null;
  }

  // 3. Double Chance -> 1X2 Win
  if (code === 'DC_1X') {
    const next = candidates.find((c) => c.marketCode === '1X2_HOME');
    if (next) {
      const probPct = Number((next.prob * 100).toFixed(1));
      return { label: cleanDisplayText(`Next line ${home} win: ${probPct.toFixed(1)}%`), probabilityPct: probPct };
    }
  }
  if (code === 'DC_X2') {
    const next = candidates.find((c) => c.marketCode === '1X2_AWAY');
    if (next) {
      const probPct = Number((next.prob * 100).toFixed(1));
      return { label: cleanDisplayText(`Next line ${away} win: ${probPct.toFixed(1)}%`), probabilityPct: probPct };
    }
  }
  if (code === 'DNB_HOME') {
    const next = candidates.find((c) => c.marketCode === '1X2_HOME');
    if (next) {
      const probPct = Number((next.prob * 100).toFixed(1));
      return { label: cleanDisplayText(`Next line ${home} win: ${probPct.toFixed(1)}%`), probabilityPct: probPct };
    }
  }
  if (code === 'DNB_AWAY') {
    const next = candidates.find((c) => c.marketCode === '1X2_AWAY');
    if (next) {
      const probPct = Number((next.prob * 100).toFixed(1));
      return { label: cleanDisplayText(`Next line ${away} win: ${probPct.toFixed(1)}%`), probabilityPct: probPct };
    }
  }

  // 4. Multi Goals -> strictly contained narrower band in same scope
  const mgPrefixes = ['MULTI_GOALS_', 'TEAM_MULTI_GOALS_HOME_', 'TEAM_MULTI_GOALS_AWAY_', 'FH_MULTI_GOALS_'];
  for (const prefix of mgPrefixes) {
    if (!code.startsWith(prefix)) continue;
    const curMatch = code.match(/(\d+)_(\d+)$/);
    if (!curMatch) continue;
    const curMin = parseInt(curMatch[1], 10);
    const curMax = parseInt(curMatch[2], 10);
    const curSpan = curMax - curMin + 1;

    const stricter = candidates
      .filter((c) => c.marketCode.startsWith(prefix) && c.marketCode !== code)
      .map((c) => {
        const m = c.marketCode.match(/(\d+)_(\d+)$/);
        if (!m) return null;
        const min = parseInt(m[1], 10);
        const max = parseInt(m[2], 10);
        const span = max - min + 1;
        if (min >= curMin && max <= curMax && span < curSpan) {
          return { c, min, max, span };
        }
        return null;
      })
      .filter((x): x is { c: CandidateProb; min: number; max: number; span: number } => x !== null)
      .sort((a, b) => b.span - a.span || b.c.prob - a.c.prob);

    if (stricter.length > 0) {
      const next = stricter[0];
      const probPct = Number((next.c.prob * 100).toFixed(1));
      return {
        label: cleanDisplayText(`Next line ${next.min} to ${next.max}: ${probPct.toFixed(1)}%`),
        probabilityPct: probPct,
      };
    }
    return null;
  }

  return null;
}

/**
 * Resolves a concise, muted market label for the Model pick card (e.g. "Asian handicap", "Match goals").
 */
export function getModelPickMarketLabel(
  prediction: MarketPrediction,
  explanation?: WrittenMatchExplanation | null
): string {
  const code = String(prediction.marketCode || '').toUpperCase();
  if (code.startsWith('AH_') || prediction.optionType === 'asian_handicap') {
    return 'Asian handicap';
  }
  if (code.startsWith('EH_') || prediction.optionType === 'european_handicap') {
    return 'European handicap';
  }
  if (code.startsWith('DC_') || prediction.optionType === 'double_chance') {
    return 'Double chance';
  }
  if (code.startsWith('DNB_') || prediction.optionType === 'draw_no_bet') {
    return 'Draw no bet';
  }
  if (code.startsWith('1X2_') || prediction.optionType === 'win' || prediction.optionType === 'draw') {
    return 'Match result (1X2)';
  }
  if (code.startsWith('BTTS_') || prediction.optionType === 'both_teams_to_score') {
    return 'Both teams to score';
  }
  const scope = explanation?.activePickMarketScope || prediction.marketScope;
  if (scope) return cleanDisplayText(scope);
  const optLabel = getOptionTypeLabel(prediction.optionType);
  if (optLabel) return cleanDisplayText(optLabel);
  return cleanDisplayText(prediction.marketName || 'Market');
}

export function formatHeaderUpdatedTime(
  primaryIso?: string | null,
  fallbackText?: string | null
): string | null {
  const candidates = [primaryIso, fallbackText];
  for (const raw of candidates) {
    if (!raw || typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed || trimmed === 'never') continue;
    const d = new Date(trimmed);
    if (!isNaN(d.getTime())) {
      const hh = String(d.getHours()).padStart(2, '0');
      const mm = String(d.getMinutes()).padStart(2, '0');
      return `Updated ${hh}:${mm}`;
    }
    const hhmmMatch = trimmed.match(/\b(\d{2}:\d{2})\b/);
    if (hhmmMatch) {
      return `Updated ${hhmmMatch[1]}`;
    }
  }
  return null;
}
