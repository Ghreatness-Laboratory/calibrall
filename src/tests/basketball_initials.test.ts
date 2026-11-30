import assert from 'assert';
import {
  NBA_CANONICAL_TEAMS,
  NCAAB_CANONICAL_TEAMS,
  EUROLEAGUE_CANONICAL_TEAMS,
  getCanonicalBasketballAbbr,
  resolveBasketballTeam,
  resolveUniqueTeamInitialsMap,
  CanonicalBasketballTeam,
} from '../lib/basketball/canonicalTeams';

function testLeagueHasZeroCollisions(leagueName: string, teams: CanonicalBasketballTeam[]): void {
  const seen = new Map<string, CanonicalBasketballTeam>();
  for (const t of teams) {
    const abbr = getCanonicalBasketballAbbr(t.league, t.id, t.name, t.provider_ids.abbr);
    assert(abbr.length >= 2, `[${leagueName}] Team ${t.name} produced too-short abbr "${abbr}"`);
    assert(/^[A-Z0-9]+$/.test(abbr), `[${leagueName}] Team ${t.name} abbr "${abbr}" must be alphanumeric`);
    const prev = seen.get(abbr);
    assert(
      !prev,
      `[${leagueName}] Duplicate team initials "${abbr}" between "${prev?.name}" (${prev?.id}) and "${t.name}" (${t.id})`
    );
    seen.set(abbr, t);
  }
}

// 1. Canonical datasets must have 0 same-league collisions
testLeagueHasZeroCollisions('NBA', NBA_CANONICAL_TEAMS);
testLeagueHasZeroCollisions('NCAAB', NCAAB_CANONICAL_TEAMS);
testLeagueHasZeroCollisions('EUROLEAGUE', EUROLEAGUE_CANONICAL_TEAMS);

// 2. Specific official short names/abbreviations required
const byu = resolveBasketballTeam('NCAAB', { name: 'BYU Cougars' }) || resolveBasketballTeam('NCAAB', { name: 'BYU' });
const uga = resolveBasketballTeam('NCAAB', { name: 'Georgia Bulldogs' }) || resolveBasketballTeam('NCAAB', { name: 'Georgia' });
const bc = resolveBasketballTeam('NCAAB', { name: 'Boston College Eagles' }) || resolveBasketballTeam('NCAAB', { name: 'Boston College' });
const bcu = resolveBasketballTeam('NCAAB', { name: 'Bethune-Cookman Wildcats' }) || resolveBasketballTeam('NCAAB', { name: 'Bethune-Cookman' });

assert(byu && getCanonicalBasketballAbbr(byu.league, byu.id, byu.name) === 'BYU', `Expected BYU, got ${byu?.id}:${byu?.provider_ids.abbr}`);
assert(uga && getCanonicalBasketballAbbr(uga.league, uga.id, uga.name) === 'UGA', `Expected UGA, got ${uga?.id}:${uga?.provider_ids.abbr}`);
assert(bc && getCanonicalBasketballAbbr(bc.league, bc.id, bc.name) === 'BC', `Expected BC for Boston College, got ${bc?.id}:${bc?.provider_ids.abbr}`);
assert(bcu && getCanonicalBasketballAbbr(bcu.league, bcu.id, bcu.name) === 'BCU', `Expected BCU for Bethune-Cookman, got ${bcu?.id}:${bcu?.provider_ids.abbr}`);

// 3. Synthetic collision resolution within the same league must disambiguate with longer codes
const collidingTeams = [
  { id: 't1', league: 'NCAAB', name: 'California Golden Bears', abbr: 'CAL' },
  { id: 't2', league: 'NCAAB', name: 'California Baptist Lancers', abbr: 'CAL' },
  { id: 't3', league: 'NCAAB', name: 'Cal Poly Mustangs', abbr: 'CAL' },
];

const resolved = resolveUniqueTeamInitialsMap(collidingTeams);
const codes = Array.from(resolved.values());
assert.strictEqual(new Set(codes).size, collidingTeams.length, `Expected unique codes for colliding teams, got ${codes.join(', ')}`);
assert.strictEqual(resolved.get('t1'), 'CAL');
assert(codes[1].length >= 4 && codes[2].length >= 4, `Expected longer disambiguation codes, got ${codes.join(', ')}`);

console.log(
  `[PASS] basketball_initials: NBA(${NBA_CANONICAL_TEAMS.length}), NCAAB(${NCAAB_CANONICAL_TEAMS.length}), EUROLEAGUE(${EUROLEAGUE_CANONICAL_TEAMS.length}) verified with 0 collisions.`
);
