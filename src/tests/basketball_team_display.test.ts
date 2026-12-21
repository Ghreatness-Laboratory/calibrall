import assert from 'node:assert/strict';
import {
  isInternalBasketballTeamId,
  resolveBasketballTeamDisplayName,
  resolveBasketballTeamShortName,
  resolveBasketballTeamLogoUrl,
  formatMatchLabelDisplayNames,
} from '../lib/basketball/teamDisplay';
import { fixtureMatchesSearchQuery } from '../lib/data/competitionSearch';
import { displayName, cleanDisplayText } from '../lib/utils/formatText';

const SAMPLE_CASES: Array<{
  id: string;
  expectedFull: string;
  expectedShort: string;
  expectBundledCrest: boolean;
}> = [
  { id: 'bbt_ncaab_william_mary_tribe', expectedFull: 'William & Mary Tribe', expectedShort: 'William & Mary', expectBundledCrest: true },
  { id: 'bbt_ncaab_nc_state_wolfpack', expectedFull: 'NC State Wolfpack', expectedShort: 'NC State', expectBundledCrest: true },
  { id: 'bbt_ncaab_ucf_knights', expectedFull: 'UCF Knights', expectedShort: 'UCF', expectBundledCrest: true },
  { id: 'bbt_ncaab_miami_hurricanes', expectedFull: 'Miami (FL) Hurricanes', expectedShort: 'Miami (FL)', expectBundledCrest: true },
  { id: 'bbt_ncaab_miami_oh_redhawks', expectedFull: 'Miami (OH) RedHawks', expectedShort: 'Miami (OH)', expectBundledCrest: true },
  { id: 'bbt_ncaab_texas_am_aggies', expectedFull: 'Texas A&M Aggies', expectedShort: 'Texas A&M', expectBundledCrest: true },
  { id: 'bbt_ncaab_texas_am_corpus_christi_islanders', expectedFull: 'Texas A&M-Corpus Christi Islanders', expectedShort: 'Texas A&M-CC', expectBundledCrest: true },
  { id: 'bbt_ncaab_alabama_am_bulldogs', expectedFull: 'Alabama A&M Bulldogs', expectedShort: 'Alabama A&M', expectBundledCrest: true },
  { id: 'bbt_ncaab_mount_st_marys_mountaineers', expectedFull: "Mount St. Mary's Mountaineers", expectedShort: "Mt. St. Mary's", expectBundledCrest: true },
  { id: 'bbt_ncaab_st_johns_red_storm', expectedFull: "St. John's Red Storm", expectedShort: "St. John's", expectBundledCrest: true },
  { id: 'bbt_ncaab_saint_marys_gaels', expectedFull: "Saint Mary's Gaels", expectedShort: "Saint Mary's", expectBundledCrest: true },
  { id: 'bbt_ncaab_uconn_huskies', expectedFull: 'UConn Huskies', expectedShort: 'UConn', expectBundledCrest: true },
  { id: 'bbt_nba_lac', expectedFull: 'LA Clippers', expectedShort: 'LA Clippers', expectBundledCrest: true },
  { id: 'bbt_nba_okc', expectedFull: 'Oklahoma City Thunder', expectedShort: 'OKC Thunder', expectBundledCrest: true },
  { id: 'bbt_euroleague_bar', expectedFull: 'FC Barcelona', expectedShort: 'FC Barcelona', expectBundledCrest: false },
];

assert.equal(SAMPLE_CASES.length, 15, 'Expected exactly 15 sample IDs');

for (const tc of SAMPLE_CASES) {
  assert.equal(isInternalBasketballTeamId(tc.id), true, `Should detect internal id: ${tc.id}`);
  const full = resolveBasketballTeamDisplayName(tc.id);
  const short = resolveBasketballTeamShortName(tc.id);
  const logo = resolveBasketballTeamLogoUrl(tc.id);

  assert.equal(full, tc.expectedFull, `Full name mismatch for ${tc.id}: got "${full}"`);
  assert.equal(short, tc.expectedShort, `Short name mismatch for ${tc.id}: got "${short}"`);
  assert.equal(full.includes('bbt_'), false, `Internal id leaked in full name: ${full}`);
  assert.equal(short.includes('bbt_'), false, `Internal id leaked in short name: ${short}`);
  assert.equal(displayName({ id: tc.id, name: tc.id }), tc.expectedFull);

  if (tc.expectBundledCrest) {
    assert.equal(logo, `/crests/${tc.id}.webp`, `Expected bundled crest for ${tc.id}, got ${logo}`);
  } else {
    assert.equal(logo, null, `Expected null fallback (no invented logo) for ${tc.id}, got ${logo}`);
  }
}

// Provider logo overrides bundled logo when present
assert.equal(
  resolveBasketballTeamLogoUrl('bbt_nba_okc', 'https://a.espncdn.com/i/teamlogos/nba/500/okc.png'),
  'https://a.espncdn.com/i/teamlogos/nba/500/okc.png'
);

// Embedded IDs in saved picks / slips / record match labels are cleaned
const cleanedLabel = formatMatchLabelDisplayNames(
  'bbt_ncaab_william_mary_tribe vs bbt_ncaab_texas_am_aggies'
);
assert.equal(cleanedLabel, 'William & Mary Tribe vs Texas A&M Aggies');
assert.equal(
  cleanDisplayText('bbt_ncaab_miami_hurricanes vs bbt_ncaab_nc_state_wolfpack'),
  'Miami (FL) Hurricanes vs NC State Wolfpack'
);

// Search matches display name even when fixture object still holds raw id
const rawFixture = {
  id: 'bbg_test_1',
  sport: 'basketball' as const,
  competition: { id: 'comp_ncaab', code: 'NCAAB', name: 'NCAA Men Division I', country: 'USA' },
  homeTeam: { id: 'bbt_ncaab_william_mary_tribe', name: 'bbt_ncaab_william_mary_tribe' },
  awayTeam: { id: 'bbt_ncaab_miami_hurricanes', name: 'bbt_ncaab_miami_hurricanes' },
  kickoffTime: new Date().toISOString(),
  status: 'SCHEDULED' as const,
};

assert.equal(fixtureMatchesSearchQuery(rawFixture, 'William & Mary'), true);
assert.equal(fixtureMatchesSearchQuery(rawFixture, 'Miami (FL)'), true);
assert.equal(fixtureMatchesSearchQuery(rawFixture, 'Duke'), false);

// Generic rule fallback for unknown bbt_ slug without inventing teams in catalog
assert.equal(
  resolveBasketballTeamDisplayName('bbt_ncaab_sample_state_hawks'),
  'Sample State Hawks'
);

console.log(`PASS: ${SAMPLE_CASES.length}/15 basketball team display IDs, logo resolution, label cleanup, and search verified.`);
