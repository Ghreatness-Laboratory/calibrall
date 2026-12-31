// CALIBRALL: Fill in missing corner and card counts from the stored `matches` table.
// The live results feed (Football-Data.org free tier) sends scores only. Corner and card
// counts come later from the football-data.co.uk backfill in `matches`. Real numbers only:
// if no matching stored row exists, nothing is filled in and the pick stays "Result pending".

export interface StoredMatchStatsRow {
  competition_code?: string | null;
  kickoff_date?: string | null;
  home_team_name?: string | null;
  away_team_name?: string | null;
  home_corners?: number | null;
  away_corners?: number | null;
  home_yellow_cards?: number | null;
  away_yellow_cards?: number | null;
  home_red_cards?: number | null;
  away_red_cards?: number | null;
}

export interface EnrichedMatchStats {
  homeCorners?: number;
  awayCorners?: number;
  homeYellowCards?: number;
  awayYellowCards?: number;
  homeRedCards?: number;
  awayRedCards?: number;
}

const CLUB_WORDS = new Set([
  'fc', 'afc', 'cf', 'sc', 'ac', 'as', 'ssc', 'fk', 'bv', 'cd', 'ud', 'sv', 'vfb', 'vfl', 'sk', 'kv', 'rc',
]);

export function matchNameKey(raw: string | null | undefined): string {
  if (!raw) return '';
  return String(raw)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !CLUB_WORDS.has(w))
    .join('');
}

function sameTeam(a: string, b: string): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short.length >= 5 && long.includes(short);
}

function isCount(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0;
}

export function dateKey(iso: string | null | undefined): string {
  return String(iso || '').slice(0, 10);
}

export function findStoredMatchStats(
  fixture: { competition_code?: string | null; kickoff_time?: string | null; home_team_name?: string | null; away_team_name?: string | null },
  rows: StoredMatchStatsRow[]
): EnrichedMatchStats | null {
  const date = dateKey(fixture.kickoff_time);
  const home = matchNameKey(fixture.home_team_name);
  const away = matchNameKey(fixture.away_team_name);
  if (!date || !home || !away) return null;
  const code = String(fixture.competition_code || '').toUpperCase();
  const hit = rows.find(
    (r) =>
      dateKey(r.kickoff_date) === date &&
      (!r.competition_code || !code || String(r.competition_code).toUpperCase() === code) &&
      sameTeam(home, matchNameKey(r.home_team_name)) &&
      sameTeam(away, matchNameKey(r.away_team_name))
  );
  if (!hit) return null;
  const out: EnrichedMatchStats = {};
  if (isCount(hit.home_corners) && isCount(hit.away_corners)) {
    out.homeCorners = hit.home_corners;
    out.awayCorners = hit.away_corners;
  }
  if (isCount(hit.home_yellow_cards) && isCount(hit.away_yellow_cards)) {
    out.homeYellowCards = hit.home_yellow_cards;
    out.awayYellowCards = hit.away_yellow_cards;
    if (isCount(hit.home_red_cards)) out.homeRedCards = hit.home_red_cards;
    if (isCount(hit.away_red_cards)) out.awayRedCards = hit.away_red_cards;
  }
  return Object.keys(out).length ? out : null;
}
