import assert from 'assert';
import {
  createLeagueState,
  projectBasketballGame,
  updateLeagueStateWithGame,
  LEAGUE_HYPERPARAMS,
} from '../lib/basketball/model';
import { evaluateBasketballGameMarkets } from '../lib/basketball/picker';
import { buildFixtureFromEvaluation } from '../lib/basketball/readService';
import type { StoredBbGame } from '../lib/basketball/store';

function makeGame(
  id: string,
  gameDate: string,
  homeId: string,
  awayId: string,
  homePts: number | null,
  awayPts: number | null,
  status: 'SCHEDULED' | 'FINISHED' | 'POSTPONED' = 'FINISHED'
): StoredBbGame {
  return {
    id,
    league: 'NCAAB',
    season: '2026-27',
    game_date: gameDate,
    kickoff_utc: `${gameDate}T23:00:00Z`,
    home_id: homeId,
    away_id: awayId,
    neutral: false,
    status,
    home_pts: homePts,
    away_pts: awayPts,
    h1_home: homePts !== null ? Math.round(homePts * 0.48) : null,
    h1_away: awayPts !== null ? Math.round(awayPts * 0.48) : null,
    ot_periods: 0,
    q_scores: null,
    source: 'test',
  };
}

// 1. Two teams with ZERO games must never receive league-average fallbacks
{
  const state = createLeagueState('NCAAB');
  const g1 = makeGame('g_0_a', '2026-11-29', 'bbt_ncaab_duke', 'bbt_ncaab_unc', null, null, 'SCHEDULED');
  const g2 = makeGame('g_0_b', '2026-11-29', 'bbt_ncaab_kansas', 'bbt_ncaab_kentucky', null, null, 'SCHEDULED');
  const p1 = projectBasketballGame(state, g1);
  const p2 = projectBasketballGame(state, g2);

  assert.strictEqual(p1.homeGamesPlayed, 0);
  assert.strictEqual(p1.awayGamesPlayed, 0);
  assert.strictEqual(p1.homeAvgScored, null);
  assert.strictEqual(p1.homeAvgAllowed, null);
  assert.strictEqual(p1.awayAvgScored, null);
  assert.strictEqual(p1.awayAvgAllowed, null);
  assert.strictEqual(p1.needsHistory, true);
  assert(
    p1.abstentionReason?.includes(`home 0 of ${LEAGUE_HYPERPARAMS.NCAAB.minGames} games`) &&
      p1.abstentionReason?.includes(`away 0 of ${LEAGUE_HYPERPARAMS.NCAAB.minGames} games`),
    `Unexpected abstention reason: ${p1.abstentionReason}`
  );

  const ev = evaluateBasketballGameMarkets({
    gameId: g1.id,
    league: 'NCAAB',
    season: '2026-27',
    kickoffUtc: g1.kickoff_utc,
    homeName: 'Duke Blue Devils',
    awayName: 'North Carolina Tar Heels',
    projection: p1,
    oddsSnapshots: [],
  });
  const fixture = buildFixtureFromEvaluation(g1, ev, undefined, undefined, []);
  assert.strictEqual(fixture.basketballStats?.homeOff, null);
  assert.strictEqual(fixture.basketballStats?.homeDef, null);
  assert.strictEqual(fixture.basketballStats?.awayOff, null);
  assert.strictEqual(fixture.basketballStats?.awayDef, null);
  assert.strictEqual(fixture.basketballStats?.homeProjected, null);
  assert.strictEqual(fixture.basketballStats?.awayProjected, null);
  assert.strictEqual(fixture.basketballStats?.projectedTotal, null);
  assert.strictEqual(fixture.basketballStats?.h1ProjectedTotal, null);
  assert.strictEqual(p2.homeAvgScored, null);
}

// 2. Two teams with different real histories MUST NOT show identical averages or fallbacks
{
  const state = createLeagueState('NCAAB');
  const highTempoA = 'bbt_ncaab_gonzaga';
  const highTempoB = 'bbt_ncaab_byu';
  const grindC = 'bbt_ncaab_virginia';
  const grindD = 'bbt_ncaab_wisconsin';
  const spar = 'bbt_ncaab_st_johns';

  for (let i = 0; i < 8; i++) {
    const day = String(2 + i * 2).padStart(2, '0');
    updateLeagueStateWithGame(state, makeGame(`ha_${i}`, `2026-11-${day}`, highTempoA, spar, 89, 71));
    updateLeagueStateWithGame(state, makeGame(`hb_${i}`, `2026-11-${day}`, highTempoB, spar, 84, 74));
    updateLeagueStateWithGame(state, makeGame(`gc_${i}`, `2026-11-${day}`, grindC, spar, 63, 55));
    updateLeagueStateWithGame(state, makeGame(`gd_${i}`, `2026-11-${day}`, grindD, spar, 67, 61));
  }

  const fastGame = makeGame('g_fast', '2026-11-30', highTempoA, highTempoB, null, null, 'SCHEDULED');
  const slowGame = makeGame('g_slow', '2026-11-30', grindC, grindD, null, null, 'SCHEDULED');
  const pFast = projectBasketballGame(state, fastGame);
  const pSlow = projectBasketballGame(state, slowGame);

  assert.strictEqual(pFast.needsHistory, false);
  assert.strictEqual(pSlow.needsHistory, false);
  assert.strictEqual(pFast.homeAvgScored, 89);
  assert.strictEqual(pFast.homeAvgAllowed, 71);
  assert.strictEqual(pFast.awayAvgScored, 84);
  assert.strictEqual(pSlow.homeAvgScored, 63);
  assert.strictEqual(pSlow.homeAvgAllowed, 55);
  assert.strictEqual(pSlow.awayAvgScored, 67);
  assert.notStrictEqual(
    pFast.homeAvgScored,
    pSlow.homeAvgScored,
    'Two teams with distinct scoring histories must never show identical averages'
  );
  assert.notStrictEqual(
    pFast.homeAvgAllowed,
    pSlow.homeAvgAllowed,
    'Two teams with distinct defensive histories must never show identical averages'
  );
  assert.notStrictEqual(
    Math.round(pFast.gameTotalMean * 10),
    Math.round(pSlow.gameTotalMean * 10),
    'Projected game totals must reflect real team histories'
  );
}

// 3. Partial history (1 of 6 games) exposes real average for that side & exact Needs history message
{
  const state = createLeagueState('NCAAB');
  const oneGameTeam = 'bbt_ncaab_west_georgia';
  const zeroGameTeam = 'bbt_ncaab_southern_indiana';
  const opp = 'bbt_ncaab_lipscomb';

  updateLeagueStateWithGame(state, makeGame('g_one', '2026-11-10', oneGameTeam, opp, 77, 81));
  const target = makeGame('g_partial', '2026-11-30', oneGameTeam, zeroGameTeam, null, null, 'SCHEDULED');
  const pPartial = projectBasketballGame(state, target);

  assert.strictEqual(pPartial.homeGamesPlayed, 1);
  assert.strictEqual(pPartial.awayGamesPlayed, 0);
  assert.strictEqual(pPartial.homeAvgScored, 77);
  assert.strictEqual(pPartial.homeAvgAllowed, 81);
  assert.strictEqual(pPartial.awayAvgScored, null);
  assert.strictEqual(pPartial.needsHistory, true);
  assert(
    pPartial.abstentionReason === 'Needs history (home 1 of 6 games, away 0 of 6 games)',
    `Expected exact Needs history message, got "${pPartial.abstentionReason}"`
  );
}

// 4. Finished unpicked game carries explicit noPickReason and never fabricates a top pick
{
  const state = createLeagueState('NBA');
  const fin = makeGame('g_fin', '2026-11-28', 'bbt_nba_bos', 'bbt_nba_nyk', 112, 105, 'FINISHED');
  fin.league = 'NBA';
  const proj = projectBasketballGame(state, fin);
  const ev = evaluateBasketballGameMarkets({
    gameId: fin.id,
    league: 'NBA',
    season: '2026-27',
    kickoffUtc: fin.kickoff_utc,
    homeName: 'Boston Celtics',
    awayName: 'New York Knicks',
    projection: proj,
    oddsSnapshots: [],
  });
  ev.topPick = null;
  const fixture = buildFixtureFromEvaluation(fin, ev, undefined, undefined, [], undefined, {
    noPickReason: 'No pre-tipoff pick was recorded',
  });
  assert.strictEqual(fixture.status, 'FINISHED');
  assert.strictEqual(fixture.basketballStats?.storedPickSelection, null);
  assert.strictEqual(fixture.basketballStats?.noPickReason, 'No pre-tipoff pick was recorded');
}

console.log('[PASS] basketball_placeholders: zero-history, distinct histories, partial history, and finished unpicked handling verified.');
