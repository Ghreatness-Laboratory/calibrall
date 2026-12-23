import assert from 'node:assert/strict';
import {
  cleanDisplayText,
  containsObjectObject,
  displayName,
  getTeamAbbreviation,
  getTeamName,
  repairObjectObjectText,
} from '../src/lib/utils/formatText';
import {
  resolveBasketballMarketLabelAndScope,
  resolveFootballMarketLabelAndScope,
} from '../src/lib/prediction/marketCatalog';
import {
  formatSlipScopedSelectionLabel,
  mapBookmakerMarketToCanonical,
} from '../src/lib/slips/marketDictionary';
import {
  generateBasketballExplanation,
  generateFootballExplanation,
} from '../src/lib/prediction/explanationGenerator';
import { validateExplanationConsistency } from '../src/lib/prediction/explanationValidator';
import { getVerifiedPickMeaning } from '../src/lib/prediction/pickPlainEnglish';
import { resolveBasketballTeamDisplayName } from '../src/lib/basketball/teamDisplay';
import type { Fixture, MarketPrediction, SupportedOptionType } from '../src/types';

const BAD_OBJ = '[object Object]';

function assertCleanOutput(label: string, value: unknown): void {
  const s = typeof value === 'string' ? value : JSON.stringify(value ?? '');
  assert.ok(!s.includes(BAD_OBJ), `${label} contains "${BAD_OBJ}": ${s}`);
  assert.ok(!/\bundefined\b/i.test(s), `${label} contains "undefined": ${s}`);
}

const footballFixture: Fixture = {
  id: 'fix_test_1',
  providerId: 'fix_test_1',
  competitionId: 'comp_pl',
  competition: { id: 'comp_pl', code: 'PL', name: 'Premier League', sport: 'football' },
  homeTeam: { id: 'team_arsenal', name: 'Arsenal', shortName: 'Arsenal', tla: 'ARS', crestUrl: '/crests/arsenal.webp' },
  awayTeam: { id: 'team_chelsea', name: 'Chelsea', shortName: 'Chelsea', tla: 'CHE', crestUrl: '/crests/chelsea.webp' },
  kickoffTime: '2026-12-23T15:00:00Z',
  status: 'TIMED',
};

const basketballFixture: Fixture = {
  id: 'bb_test_1',
  providerId: 'bb_test_1',
  competitionId: 'comp_ncaab',
  competition: { id: 'comp_ncaab', code: 'NCAAB', name: 'NCAAB', sport: 'basketball' },
  homeTeam: { id: 'bb_duke', name: 'Duke Blue Devils', shortName: 'Duke', tla: 'DUKE', crestUrl: '/crests/duke.webp' },
  awayTeam: { id: 'bb_unc', name: 'North Carolina Tar Heels', shortName: 'UNC', tla: 'UNC', crestUrl: '/crests/unc.webp' },
  kickoffTime: '2026-12-23T23:00:00Z',
  status: 'SCHEDULED',
};

// 1. Core helpers accept strings, Team objects, partial objects, nested objects, and poisoned strings
assert.equal(getTeamName('Arsenal'), 'Arsenal');
assert.equal(getTeamName(footballFixture.homeTeam), 'Arsenal');
assert.equal(getTeamName({ shortName: 'Wolves', name: 'Wolverhampton Wanderers' }), 'Wolves');
assert.equal(getTeamName({ name: 'Bayern Munich' }), 'Bayern Munich');
assert.equal(getTeamName({ shortName: BAD_OBJ, name: 'Brighton' }), 'Brighton');
assert.equal(getTeamName({}), 'Team');
assert.equal(displayName(footballFixture.homeTeam), 'Arsenal');
assert.equal(displayName({ shortName: 'Spurs', name: 'Tottenham Hotspur' }), 'Spurs');
assert.equal(cleanDisplayText(footballFixture.awayTeam), 'Chelsea');
assert.equal(getTeamAbbreviation({ name: 'Arsenal' }), 'ARS');
assert.equal(resolveBasketballTeamDisplayName(basketballFixture.homeTeam), 'Duke Blue Devils');
assert.equal(containsObjectObject(`${BAD_OBJ} multi goals`), true);
assert.equal(repairObjectObjectText(`${BAD_OBJ} multi goals`, footballFixture.homeTeam, footballFixture.awayTeam, 'home'), 'Arsenal multi goals');
assert.equal(repairObjectObjectText(`${BAD_OBJ} team goals: Over 1.5`, footballFixture.homeTeam, footballFixture.awayTeam, 'away'), 'Chelsea team goals: Over 1.5');
assert.equal(repairObjectObjectText(`${BAD_OBJ} vs ${BAD_OBJ}`, footballFixture.homeTeam, footballFixture.awayTeam), 'Arsenal vs Chelsea');

// 2. Every football market code / family tested with Team OBJECTS passed defensively
const footballCases: Array<{
  marketCode: string;
  optionType?: SupportedOptionType;
  marketCategory?: string;
  rawMarketName?: string;
  rawSelection: string;
  side?: string;
  line?: number;
  period?: string;
  multiGoalsMeta?: { scope: 'full_match' | 'home' | 'away' | 'first_half'; minGoals: number; maxGoals: number; span: number; band: string; expectedTotalGoals: number };
  expectSubstring?: string;
}> = [
  // Match result / DC / DNB
  { marketCode: '1X2_HOME', optionType: 'win', rawSelection: 'Arsenal win', expectSubstring: 'Arsenal' },
  { marketCode: '1X2_DRAW', optionType: 'draw', rawSelection: 'Draw' },
  { marketCode: '1X2_AWAY', optionType: 'win', rawSelection: 'Chelsea win', expectSubstring: 'Chelsea' },
  { marketCode: 'DC_1X', optionType: 'double_chance', rawSelection: 'Arsenal or Draw', expectSubstring: 'Arsenal' },
  { marketCode: 'DC_X2', optionType: 'double_chance', rawSelection: 'Chelsea or Draw', expectSubstring: 'Chelsea' },
  { marketCode: 'DC_12', optionType: 'double_chance', rawSelection: 'Arsenal or Chelsea', expectSubstring: 'Arsenal' },
  { marketCode: 'DNB_HOME', optionType: 'draw_no_bet', rawSelection: 'Arsenal DNB', expectSubstring: 'Arsenal' },
  { marketCode: 'DNB_AWAY', optionType: 'draw_no_bet', rawSelection: 'Chelsea DNB', expectSubstring: 'Chelsea' },
  // Match & team totals
  { marketCode: 'TOTAL_GOALS_O25', optionType: 'over_under_goals', rawSelection: 'Over 2.5 goals', line: 2.5 },
  { marketCode: 'TOTAL_GOALS_U25', optionType: 'over_under_goals', rawSelection: 'Under 2.5 goals', line: 2.5 },
  { marketCode: 'TOTAL_GOALS_O20_PUSH', optionType: 'over_under_goals', rawSelection: 'Over 2.0 goals (push at 2)', line: 2.0 },
  { marketCode: 'TEAM_GOALS_HOME_O15', optionType: 'over_under_goals', marketCategory: 'team_goals', rawSelection: `${BAD_OBJ} team goals: Over 1.5`, line: 1.5, expectSubstring: 'Arsenal' },
  { marketCode: 'TEAM_GOALS_AWAY_U15', optionType: 'over_under_goals', marketCategory: 'team_goals', rawSelection: `${BAD_OBJ} team goals: Under 1.5`, line: 1.5, expectSubstring: 'Chelsea' },
  { marketCode: 'FH_GOALS_O05', optionType: 'first_half_goals', rawSelection: 'Over 0.5', line: 0.5, period: 'FIRST_HALF' },
  { marketCode: 'FH_GOALS_HOME_O05', optionType: 'first_half_goals', rawSelection: 'Over 0.5', line: 0.5, period: 'FIRST_HALF', side: 'home', expectSubstring: 'Arsenal' },
  // Multi goals (match, team, 1st half)
  { marketCode: 'MULTI_GOALS_1_3', optionType: 'multi_goals', rawSelection: 'Match multi goals 1 to 3' },
  { marketCode: 'TEAM_MULTI_GOALS_HOME_0_1', optionType: 'team_multi_goals', rawSelection: `${BAD_OBJ} multi goals 0 to 1`, side: 'home', multiGoalsMeta: { scope: 'home', minGoals: 0, maxGoals: 1, span: 2, band: '0 to 1', expectedTotalGoals: 1.4 }, expectSubstring: 'Arsenal' },
  { marketCode: 'TEAM_MULTI_GOALS_AWAY_1_2', optionType: 'team_multi_goals', rawSelection: `${BAD_OBJ} multi goals 1 to 2`, side: 'away', multiGoalsMeta: { scope: 'away', minGoals: 1, maxGoals: 2, span: 2, band: '1 to 2', expectedTotalGoals: 1.2 }, expectSubstring: 'Chelsea' },
  { marketCode: 'FH_MULTI_GOALS_0_1', optionType: 'first_half_multi_goals', rawSelection: '1st half multi goals 0 to 1', period: 'FIRST_HALF' },
  { marketCode: 'FH_TMG_HOME_0_1', optionType: 'first_half_multi_goals', rawSelection: '0 to 1', period: 'FIRST_HALF', side: 'home', expectSubstring: 'Arsenal' },
  // Goal bounds / BTTS / GIBH / Any team 2+
  { marketCode: 'GB_2_3', optionType: 'goal_bounds', rawSelection: '2-3 Goals' },
  { marketCode: 'TGB_HOME_1_2', optionType: 'team_goal_bounds', rawSelection: '1-2 Goals', side: 'home', expectSubstring: 'Arsenal' },
  { marketCode: 'TGB_AWAY_0_1', optionType: 'team_goal_bounds', rawSelection: '0-1 Goals', side: 'away', expectSubstring: 'Chelsea' },
  { marketCode: 'BTTS_YES', optionType: 'both_teams_to_score', rawSelection: 'BTTS Yes' },
  { marketCode: 'GIBH_YES', rawSelection: 'Goal in both halves: Yes' },
  { marketCode: 'ANY_TEAM_2PLUS_YES', rawSelection: 'Any team 2+ goals: Yes', expectSubstring: 'Any team 2+' },
  { marketCode: 'ANY_TEAM_3PLUS_NO', rawSelection: 'Any team 3+ goals: No', expectSubstring: 'Any team 3+' },
  { marketCode: 'GOAL_RUN_2_YES', optionType: 'goal_runs', rawSelection: 'Any team scores 2 goals in a row: Yes' },
  { marketCode: 'FH_GB_0_1', rawSelection: '0-1 goals', period: 'FIRST_HALF' },
  // Asian & European Handicap
  { marketCode: 'AH_HOME_P125', optionType: 'asian_handicap', rawSelection: 'Arsenal +1.25', line: 1.25, expectSubstring: 'Arsenal' },
  { marketCode: 'AH_AWAY_M075', optionType: 'asian_handicap', rawSelection: 'Chelsea -0.75', line: -0.75, expectSubstring: 'Chelsea' },
  { marketCode: 'EH_HOME_M1', optionType: 'european_handicap', rawSelection: 'Arsenal Win (-1)', line: -1, expectSubstring: 'Arsenal' },
  // Corners (1X2, handicap, team, match)
  { marketCode: 'CORNERS_1X2_HOME', optionType: 'corners', rawSelection: 'Corners 1X2: Home most corners', expectSubstring: 'Arsenal most corners' },
  { marketCode: 'CORNERS_1X2_DRAW', optionType: 'corners', rawSelection: 'Corners 1X2: Equal corners (Draw)' },
  { marketCode: 'CORNERS_1X2_AWAY', optionType: 'corners', rawSelection: 'Corners 1X2: Away most corners', expectSubstring: 'Chelsea most corners' },
  { marketCode: 'CORNER_HANDICAP_HOME_M15', optionType: 'corner_handicap', rawSelection: 'Arsenal -1.5 Corners', line: -1.5, expectSubstring: 'Arsenal' },
  { marketCode: 'TEAM_CORNERS_HOME_O45', optionType: 'corners', marketCategory: 'team_corners', rawSelection: `${BAD_OBJ} Over 4.5`, line: 4.5, expectSubstring: 'Arsenal' },
  { marketCode: 'TEAM_CORNERS_AWAY_U45', optionType: 'corners', marketCategory: 'team_corners', rawSelection: `${BAD_OBJ} Under 4.5`, line: 4.5, expectSubstring: 'Chelsea' },
  { marketCode: 'TOTAL_CORNERS_O95', optionType: 'corners', rawSelection: 'Over 9.5 Corners', line: 9.5 },
  // Cards & Booking Points
  { marketCode: 'CARDS_O35', optionType: 'bookings', rawSelection: 'Over 3.5 Cards', line: 3.5 },
  { marketCode: 'TEAM_CARDS_HOME_O15', optionType: 'team_bookings', rawSelection: `${BAD_OBJ} Over 1.5`, line: 1.5, expectSubstring: 'Arsenal' },
  { marketCode: 'TEAM_CARDS_AWAY_O25', optionType: 'team_bookings', rawSelection: `${BAD_OBJ} Over 2.5`, line: 2.5, expectSubstring: 'Chelsea' },
  { marketCode: 'BOOKING_POINTS_O35', optionType: 'booking_points', rawSelection: 'Over 35.5', line: 35.5 },
  // Shots & SOT
  { marketCode: 'SHOTS_O235', optionType: 'shots', rawSelection: 'Over 23.5', line: 23.5 },
  { marketCode: 'TEAM_SHOTS_HOME_O115', optionType: 'team_shots', rawSelection: 'Over 11.5', line: 11.5, expectSubstring: 'Arsenal' },
  { marketCode: 'SOT_O85', optionType: 'shots_on_target', rawSelection: 'Over 8.5', line: 8.5 },
  { marketCode: 'TEAM_SOT_AWAY_O35', optionType: 'team_shots_on_target', rawSelection: 'Over 3.5', line: 3.5, expectSubstring: 'Chelsea' },
  // Combos & Halves
  { marketCode: 'HSH_2H', optionType: 'highest_scoring_half', rawSelection: 'Highest Scoring Half: 2nd Half' },
  { marketCode: '2H_RESULT_HOME', optionType: 'second_half_result', rawSelection: 'Arsenal to Win 2nd Half', expectSubstring: 'Arsenal' },
  { marketCode: 'COMBO_BTTS_YES_O25', optionType: 'win_draw_combo', rawSelection: 'BTTS Yes & Over 2.5' },
  { marketCode: 'COMBO_1X_O15', optionType: 'win_draw_combo', rawSelection: 'Arsenal or Draw & Over 1.5 Goals', expectSubstring: 'Arsenal' },
];

for (const tc of footballCases) {
  const res = resolveFootballMarketLabelAndScope({
    marketCode: tc.marketCode,
    optionType: tc.optionType,
    marketCategory: tc.marketCategory,
    rawMarketName: tc.rawMarketName,
    rawSelection: tc.rawSelection,
    homeTeam: footballFixture.homeTeam as unknown as string,
    awayTeam: footballFixture.awayTeam as unknown as string,
    side: tc.side,
    line: tc.line,
    period: tc.period,
    multiGoalsMeta: tc.multiGoalsMeta,
  });
  assertCleanOutput(`football:${tc.marketCode}`, res);
  if (tc.expectSubstring) {
    assert.ok(
      res.selection.includes(tc.expectSubstring),
      `football:${tc.marketCode} expected "${tc.expectSubstring}" in "${res.selection}"`
    );
  }
  const meaning = getVerifiedPickMeaning({
    prediction: {
      marketCode: tc.marketCode,
      optionType: tc.optionType || 'over_under_goals',
      marketName: res.marketName,
      selection: res.selection,
      line: tc.line,
      period: tc.period,
      multiGoalsMeta: tc.multiGoalsMeta,
      side: tc.side,
    } as MarketPrediction,
    homeTeamName: footballFixture.homeTeam as unknown as string,
    awayTeamName: footballFixture.awayTeam as unknown as string,
  });
  assertCleanOutput(`meaning:${tc.marketCode}`, meaning);
}

// 3. Every basketball market category with Team OBJECTS passed defensively
const bbCategories: Array<{
  marketCode: string;
  marketCategory: string;
  side?: 'game' | 'home' | 'away';
  isOver?: boolean;
  line: number;
  rawSelection: string;
  expectSubstring?: string;
}> = [
  { marketCode: 'ML_HOME', marketCategory: 'moneyline', side: 'home', line: 0, rawSelection: 'Home win', expectSubstring: 'Duke' },
  { marketCode: 'ML_AWAY', marketCategory: 'moneyline', side: 'away', line: 0, rawSelection: 'Away win', expectSubstring: 'UNC' },
  { marketCode: 'H1_ML_HOME', marketCategory: 'h1_moneyline', side: 'home', line: 0, rawSelection: '1H Home', expectSubstring: 'Duke' },
  { marketCode: 'SPREAD_HOME', marketCategory: 'spread', side: 'home', line: -4.5, rawSelection: 'Home -4.5', expectSubstring: 'Duke' },
  { marketCode: 'H1_SPREAD_AWAY', marketCategory: 'h1_spread', side: 'away', line: 2.5, rawSelection: 'Away +2.5', expectSubstring: 'UNC' },
  { marketCode: 'HOME_TOTAL_OVER', marketCategory: 'home_total', side: 'home', isOver: true, line: 78.5, rawSelection: 'Over 78.5', expectSubstring: 'Duke' },
  { marketCode: 'AWAY_TOTAL_UNDER', marketCategory: 'away_total', side: 'away', isOver: false, line: 72.5, rawSelection: 'Under 72.5', expectSubstring: 'UNC' },
  { marketCode: 'H1_HOME_TOTAL_OVER', marketCategory: 'h1_team_total', side: 'home', isOver: true, line: 38.5, rawSelection: 'Over 38.5', expectSubstring: 'Duke' },
  { marketCode: 'H1_AWAY_TOTAL_UNDER', marketCategory: 'h1_team_total', side: 'away', isOver: false, line: 35.5, rawSelection: 'Under 35.5', expectSubstring: 'UNC' },
  { marketCode: 'H1_GAME_TOTAL_OVER', marketCategory: 'h1_game_total', side: 'game', isOver: true, line: 71.5, rawSelection: 'Over 71.5' },
  { marketCode: 'GAME_TOTAL_UNDER', marketCategory: 'game_total', side: 'game', isOver: false, line: 148.5, rawSelection: 'Under 148.5' },
];

for (const bc of bbCategories) {
  const res = resolveBasketballMarketLabelAndScope({
    marketCode: bc.marketCode,
    marketCategory: bc.marketCategory,
    side: bc.side,
    isOver: bc.isOver,
    line: bc.line,
    rawSelection: bc.rawSelection,
    homeTeam: basketballFixture.homeTeam as unknown as string,
    awayTeam: basketballFixture.awayTeam as unknown as string,
  });
  assertCleanOutput(`basketball:${bc.marketCode}`, res);
  if (bc.expectSubstring) {
    assert.ok(
      res.selection.includes(bc.expectSubstring),
      `basketball:${bc.marketCode} expected "${bc.expectSubstring}" in "${res.selection}"`
    );
  }
}

// 4. Slip dictionary labels with Team OBJECTS passed defensively
const slipCorners = mapBookmakerMarketToCanonical({
  rawMarketText: 'Corners 1X2',
  selection: 'Home',
  homeTeam: footballFixture.homeTeam as unknown as string,
  awayTeam: footballFixture.awayTeam as unknown as string,
});
assert.equal(slipCorners.normalizedSelection, 'Corners 1X2: Arsenal most corners');
assertCleanOutput('slipCorners', slipCorners);

const slipScoped = formatSlipScopedSelectionLabel({
  marketCode: 'CORNERS_1X2_AWAY',
  homeTeam: footballFixture.homeTeam as unknown as string,
  awayTeam: footballFixture.awayTeam as unknown as string,
});
assert.equal(slipScoped, 'Corners 1X2: Chelsea most corners');
assertCleanOutput('slipScoped', slipScoped);

// 5. Football & basketball explanation generation (including poisoned stored pick input)
const poisonedTeamMulti: MarketPrediction = {
  id: 'p_tmg',
  fixtureId: footballFixture.id,
  marketCode: 'TEAM_MULTI_GOALS_HOME_0_1',
  optionType: 'team_multi_goals',
  marketCategory: 'multi_goals',
  marketName: `${BAD_OBJ} multi goals`,
  marketScope: `${BAD_OBJ} multi goals`,
  selection: `${BAD_OBJ} team multi goals: 0 to 1`,
  modelProbability: 0.68,
  calibratedProbability: 0.67,
  rawProbability: 0.68,
  confidenceTier: 'HIGH',
  qualificationStatus: 'QUALIFIED',
  side: 'home',
  multiGoalsMeta: { scope: 'home', minGoals: 0, maxGoals: 1, span: 2, band: '0 to 1', expectedTotalGoals: 1.4 },
} as MarketPrediction;

const footballExpl = generateFootballExplanation({
  fixture: footballFixture,
  evaluation: {
    topPick: poisonedTeamMulti,
    predictions: [poisonedTeamMulti],
    noRecommendationReason: undefined,
  },
});
assertCleanOutput('footballExpl.oneLineSummary', footballExpl.oneLineSummary);
assertCleanOutput('footballExpl.fullSummary', footballExpl.fullSummary);
assertCleanOutput('footballExpl.activePickMarketScope', footballExpl.activePickMarketScope);
assertCleanOutput('footballExpl.activePickSelection', footballExpl.activePickSelection);
assertCleanOutput('footballExpl.driverTiles', footballExpl.driverTiles);
assertCleanOutput('footballExpl.alternates', footballExpl.alternates);
assertCleanOutput('footballExpl.marketBoard', footballExpl.marketBoard);
assert.ok(
  footballExpl.activePickSelection?.includes('Arsenal'),
  `Expected Arsenal in "${footballExpl.activePickSelection}"`
);

// Validation must explicitly reject "[object Object]"
const badCheck = validateExplanationConsistency({
  sport: 'football',
  homeTeam: 'Arsenal',
  awayTeam: 'Chelsea',
  activePick: {
    marketCode: 'TEAM_GOALS_HOME_O15',
    selection: `${BAD_OBJ} team goals: Over 1.5`,
    probability: 0.62,
    confidenceTier: 'MEDIUM',
  },
  explanation: {
    oneLineSummary: `Model recommends ${BAD_OBJ} team goals: Over 1.5 at 62.0%.`,
    fullSummary: `Model recommends ${BAD_OBJ} team goals: Over 1.5 at 62.0% (Medium confidence).`,
    generatedAt: new Date().toISOString(),
  },
});
assert.equal(badCheck.valid, false, 'Validator must fail on [object Object]');

const bbExpl = generateBasketballExplanation({
  fixture: basketballFixture,
  evaluation: {
    needsHistory: true,
    abstentionReason: 'Needs history: 0 games stored',
    candidates: [],
    topPick: null,
  } as any,
});
assertCleanOutput('bbExpl', bbExpl);

// 6. Rendered card lines check
const renderedCardLines = [
  `${getTeamName(footballFixture.homeTeam)} vs ${getTeamName(footballFixture.awayTeam)}`,
  footballExpl.activePickMarketScope || '',
  footballExpl.activePickSelection || '',
  footballExpl.oneLineSummary,
  footballExpl.fullSummary || '',
  `${resolveBasketballTeamDisplayName(basketballFixture.homeTeam)} vs ${resolveBasketballTeamDisplayName(basketballFixture.awayTeam)}`,
  bbExpl.oneLineSummary,
];
for (const line of renderedCardLines) {
  assertCleanOutput('renderedCardLine', line);
}

console.log(
  `[team-names-verify] OK: ${footballCases.length} football + ${bbCategories.length} basketball market codes, slips, validator, poisoned repair, and explanations free of "${BAD_OBJ}" and "undefined".`
);
