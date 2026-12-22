import assert from 'node:assert/strict';
import {
  countBasketballByLeague,
  matchesBasketballFilters,
  normalizeBasketballLeagueToCompId,
  type BasketballFilterableItem,
} from '../lib/basketball/fixtureFilter';
import { formatDateInTimeZone, matchesDayFilter } from '../lib/utils/dateWindow';

function run() {
  // 1. Timezone boundary check: 2026-12-22T03:00:00Z is Dec 22 in UTC, Dec 21 in America/Los_Angeles
  const now = new Date('2026-12-22T09:00:00Z');
  const lateEveningUsTip = '2026-12-22T03:00:00Z';

  assert.equal(formatDateInTimeZone(new Date(lateEveningUsTip), 'UTC'), '2026-12-22');
  assert.equal(formatDateInTimeZone(new Date(lateEveningUsTip), 'America/Los_Angeles'), '2026-12-21');
  assert.equal(matchesDayFilter(lateEveningUsTip, 'today', now, 'UTC'), true);
  assert.equal(matchesDayFilter(lateEveningUsTip, 'today', now, 'America/Los_Angeles'), false);
  assert.equal(matchesDayFilter(lateEveningUsTip, 'yesterday', now, 'America/Los_Angeles'), true);

  // 2. Canonical league normalization
  assert.equal(normalizeBasketballLeagueToCompId('NBA'), 'comp_nba');
  assert.equal(normalizeBasketballLeagueToCompId('ncaab'), 'comp_ncaab');
  assert.equal(normalizeBasketballLeagueToCompId('EuroLeague'), 'comp_euroleague');

  // 3. Shared filter & league count parity across all criteria
  const sampleItems: BasketballFilterableItem[] = [
    {
      id: 'g1',
      competitionId: 'comp_nba',
      kickoffTime: '2026-12-22T03:00:00Z', // Dec 21 LA, Dec 22 UTC (still within main >= now-24h)
      status: 'SCHEDULED',
      searchTerms: ['Los Angeles Lakers', 'Boston Celtics', 'NBA', 'National Basketball Association'],
    },
    {
      id: 'g2',
      competitionId: 'comp_nba',
      kickoffTime: '2026-12-22T23:30:00Z', // Dec 22 both LA & UTC
      status: 'TIMED',
      searchTerms: ['Denver Nuggets', 'Phoenix Suns', 'NBA', 'National Basketball Association'],
    },
    {
      id: 'g3',
      competitionId: 'comp_ncaab',
      kickoffTime: '2026-12-22T20:00:00Z', // Dec 22 both LA & UTC
      status: 'FINISHED',
      searchTerms: ['Duke Blue Devils', 'North Carolina Tar Heels', 'NCAAB'],
    },
    {
      id: 'g4',
      competitionId: 'comp_ncaab',
      kickoffTime: '2026-12-20T20:00:00Z', // Older than 24h -> results only
      status: 'FINISHED',
      searchTerms: ['Kentucky Wildcats', 'Kansas Jayhawks', 'NCAAB'],
    },
    {
      id: 'g5',
      competitionId: 'comp_euroleague',
      kickoffTime: '2026-12-23T18:00:00Z', // Tomorrow
      status: 'IN_PLAY',
      searchTerms: ['Real Madrid', 'Fenerbahce', 'EuroLeague'],
    },
    {
      // Game with no pick / missing history metadata must still appear
      id: 'g6',
      competitionId: 'comp_ncaab',
      kickoffTime: '2026-12-22T22:00:00Z',
      status: 'SCHEDULED',
      searchTerms: ['William & Mary Tribe', 'Elon Phoenix', 'NCAAB'],
    },
  ];

  const cases = [
    { day: 'today', status: 'ALL', view: 'main' as const, timeZone: 'UTC', searchQuery: '' },
    { day: 'today', status: 'ALL', view: 'main' as const, timeZone: 'America/Los_Angeles', searchQuery: '' },
    { day: 'today', status: 'TIMED', view: 'main' as const, timeZone: 'America/Los_Angeles', searchQuery: '' },
    { day: 'ALL', status: 'ALL', view: 'main' as const, timeZone: 'UTC', searchQuery: '' },
    { day: 'ALL', status: 'ALL', view: 'results' as const, timeZone: 'UTC', searchQuery: '' },
    { day: 'tomorrow', status: 'IN_PLAY', view: 'main' as const, timeZone: 'UTC', searchQuery: '' },
    { day: 'ALL', status: 'ALL', view: 'main' as const, timeZone: 'UTC', searchQuery: 'william & mary' },
  ];

  for (const c of cases) {
    const counts = countBasketballByLeague(sampleItems, { ...c, now });
    for (const compId of ['comp_nba', 'comp_ncaab', 'comp_euroleague'] as const) {
      const list = sampleItems.filter((item) =>
        matchesBasketballFilters(item, { ...c, competitionIds: [compId], now })
      );
      assert.equal(
        counts[compId],
        list.length,
        `Count mismatch for ${compId} under criteria ${JSON.stringify(c)}`
      );
    }
    const allFiltered = sampleItems.filter((item) =>
      matchesBasketballFilters(item, { ...c, competitionIds: null, now })
    );
    assert.equal(
      counts.comp_nba + counts.comp_ncaab + counts.comp_euroleague,
      allFiltered.length,
      `Total count mismatch under criteria ${JSON.stringify(c)}`
    );
  }

  // Confirm timezone changes today's NBA count cleanly (2 in UTC vs 1 in America/Los_Angeles)
  assert.equal(
    countBasketballByLeague(sampleItems, { day: 'today', status: 'ALL', view: 'main', timeZone: 'UTC', now }).comp_nba,
    2
  );
  assert.equal(
    countBasketballByLeague(sampleItems, { day: 'today', status: 'ALL', view: 'main', timeZone: 'America/Los_Angeles', now }).comp_nba,
    1
  );

  // Confirm TIMED filter matches both TIMED and SCHEDULED
  const nbaUpcoming = sampleItems.filter((item) =>
    matchesBasketballFilters(item, { competitionIds: ['comp_nba'], status: 'TIMED', view: 'main', now })
  );
  assert.equal(nbaUpcoming.length, 2);

  // Confirm game without picks (g6) is always included
  const williamMary = sampleItems.filter((item) =>
    matchesBasketballFilters(item, { searchQuery: 'william & mary', view: 'main', now })
  );
  assert.equal(williamMary.length, 1);
  assert.equal(williamMary[0].id, 'g6');

  console.log('basketball_fixture_filter.test.ts PASSED (all assertions green)');
}

run();
