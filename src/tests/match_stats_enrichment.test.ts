import assert from 'node:assert/strict';
import { findStoredMatchStats, matchNameKey } from '../lib/prediction/matchStatsEnrichment';

const rows = [
  { competition_code: 'PL', kickoff_date: '2026-12-30', home_team_name: 'Newcastle United', away_team_name: 'Bournemouth', home_corners: 7, away_corners: 4, home_yellow_cards: 2, away_yellow_cards: 1, home_red_cards: 0, away_red_cards: 0 },
  { competition_code: 'PL', kickoff_date: '2026-12-30', home_team_name: 'Fulham', away_team_name: 'Leeds', home_corners: null, away_corners: null, home_yellow_cards: null, away_yellow_cards: null },
];
assert.equal(matchNameKey('AFC Bournemouth'), 'bournemouth');
const hit = findStoredMatchStats({ competition_code: 'PL', kickoff_time: '2026-12-30T20:15:00+00:00', home_team_name: 'Newcastle United FC', away_team_name: 'AFC Bournemouth' }, rows);
assert.deepEqual(hit, { homeCorners: 7, awayCorners: 4, homeYellowCards: 2, awayYellowCards: 1, homeRedCards: 0, awayRedCards: 0 });
// Missing numbers in the stored row are never invented.
assert.equal(findStoredMatchStats({ competition_code: 'PL', kickoff_time: '2026-12-30T15:00:00Z', home_team_name: 'Fulham FC', away_team_name: 'Leeds United' }, rows), null);
// Different day or different teams: no match.
assert.equal(findStoredMatchStats({ competition_code: 'PL', kickoff_time: '2026-12-29T20:00:00Z', home_team_name: 'Newcastle United', away_team_name: 'Bournemouth' }, rows), null);
console.log('match_stats_enrichment OK');
