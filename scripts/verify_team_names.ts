import assert from 'node:assert/strict';
import {
  cleanDisplayText,
  displayName,
  getTeamAbbreviation,
  getTeamName,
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
import { resolveBasketballTeamDisplayName } from '../src/lib/basketball/teamDisplay';
import type { Fixture, MarketPrediction } from '../src/types';

const BAD = '[object Object]';

function assertNoObjectString(label: string, value: unknown): void {
  const s = typeof value === 'string' ? value : JSON.stringify(value ?? '');
  assert.ok(!s.includes(BAD), `${label} contains "${BAD}": ${s}`);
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
assert.equal(getTeamName({ shortName: BAD, name: 'Brighton' }), 'Brighton');
assert.equal(getTeamName({}), 'Team');
assert.equal(displayName(footballFixture.homeTeam), 'Arsenal');
assert.equal(displayName({ shortName: 'Spurs', name: 'Tottenham Hotspur' }), 'Spurs');
assert.equal(cleanDisplayText(footballFixture.awayTeam), 'Chelsea');
assert.equal(getTeamAbbreviation({ name: 'Arsenal' }), 'ARS');
assert.equal(resolveBasketballTeamDisplayName(basketballFixture.homeTeam), 'Duke Blue Devils');

// 2. Football market labels (including Corners 1X2 and AH +1.25) with Team objects passed defensively
const cornersLabel = resolveFootballMarketLabelAndScope({
  marketCode: 'CORNERS_1X2_HOME',
  rawMarketName: 'Corners 1X2',
  rawSelection: 'Corners 1X2: Home most corners',
  homeTeam: footballFixture.homeTeam as unknown as string,
  awayTeam: footballFixture.awayTeam as unknown as string,
});
assert.equal(cornersLabel.selection, 'Corners 1X2: Arsenal most corners');
assertNoObjectString('cornersLabel', cornersLabel);

const ahLabel = resolveFootballMarketLabelAndScope({
  marketCode: 'AH_HOME_P125',
  optionType: 'asian_handicap',
  rawMarketName: 'Asian Handicap',
  rawSelection: 'Arsenal +1.25',
  homeTeam: footballFixture.homeTeam as unknown as string,
  awayTeam: footballFixture.awayTeam as unknown as string,
  line: 1.25,
});
assertNoObjectString('ahLabel', ahLabel);
assert.ok(ahLabel.selection.includes('Arsenal'), `Expected Arsenal in "${ahLabel.selection}"`);

// 3. Basketball market labels with Team objects passed defensively
const bbLabel = resolveBasketballMarketLabelAndScope({
  marketCategory: 'team_total',
  side: 'home',
  isOver: true,
  line: 78.5,
  rawSelection: 'Over 78.5',
  homeTeam: basketballFixture.homeTeam as unknown as string,
  awayTeam: basketballFixture.awayTeam as unknown as string,
});
assertNoObjectString('bbLabel', bbLabel);

// 4. Slip dictionary labels with Team objects passed defensively
const slipCorners = mapBookmakerMarketToCanonical({
  rawMarketText: 'Corners 1X2',
  selection: 'Home',
  homeTeam: footballFixture.homeTeam as unknown as string,
  awayTeam: footballFixture.awayTeam as unknown as string,
});
assert.equal(slipCorners.normalizedSelection, 'Corners 1X2: Arsenal most corners');
assertNoObjectString('slipCorners', slipCorners);

const slipScoped = formatSlipScopedSelectionLabel({
  marketCode: 'CORNERS_1X2_AWAY',
  homeTeam: footballFixture.homeTeam as unknown as string,
  awayTeam: footballFixture.awayTeam as unknown as string,
});
assert.equal(slipScoped, 'Corners 1X2: Chelsea most corners');
assertNoObjectString('slipScoped', slipScoped);

// 5. Football & basketball explanation generation
const topPick: MarketPrediction = {
  marketCode: 'AH_HOME_P125',
  optionType: 'asian_handicap',
  marketName: 'Asian Handicap',
  selection: 'Arsenal +1.25',
  modelProbability: 0.68,
  calibratedProbability: 0.67,
  rawProbability: 0.68,
  confidenceTier: 'HIGH',
  qualificationStatus: 'QUALIFIED',
  line: 1.25,
};

const footballExpl = generateFootballExplanation({
  fixture: footballFixture,
  evaluation: {
    topPick,
    predictions: [topPick],
    noRecommendationReason: undefined,
  },
});
assertNoObjectString('footballExpl', footballExpl);
assert.ok(
  footballExpl.fullSummary?.includes('Arsenal') || footballExpl.oneLineSummary.includes('Arsenal'),
  'Expected Arsenal in football explanation'
);

const bbExpl = generateBasketballExplanation({
  fixture: basketballFixture,
  evaluation: {
    needsHistory: true,
    abstentionReason: 'Needs history: 0 games stored',
    candidates: [],
    topPick: null,
  } as any,
});
assertNoObjectString('bbExpl', bbExpl);

// 6. Fixture-card label rendering check (same pipeline used by FixtureCard & NBAGameCard)
const renderedCardLines = [
  `${getTeamName(footballFixture.homeTeam)} vs ${getTeamName(footballFixture.awayTeam)}`,
  cornersLabel.selection,
  ahLabel.selection,
  footballExpl.oneLineSummary,
  footballExpl.fullSummary || '',
  `${resolveBasketballTeamDisplayName(basketballFixture.homeTeam)} vs ${resolveBasketballTeamDisplayName(basketballFixture.awayTeam)}`,
  bbExpl.oneLineSummary,
];
for (const line of renderedCardLines) {
  assertNoObjectString('renderedCardLine', line);
}

console.log('[team-names-verify] OK: zero "[object Object]" across helpers, fixture cards, pick labels, slips, and explanations.');
