const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value.trim());
}

function hashHex32(str: string): string {
  const seeds = [0x811c9dc5, 0x01000193, 0x9e3779b9, 0x85ebca6b];
  const out: string[] = [];
  for (let s = 0; s < seeds.length; s++) {
    let h = seeds[s] >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
      h ^= (h >>> 13) >>> 0;
    }
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
    h = (h ^ (h >>> 16)) >>> 0;
    out.push(h.toString(16).padStart(8, '0'));
  }
  return out.join('');
}

export function buildOddsSnapshotUuid(input: {
  matchId?: string;
  match_id?: string;
  fixtureId?: string;
  bookmaker?: string;
  marketCode?: string;
  market_code?: string;
  selection?: string;
  source?: string;
  snapshotType?: string;
  snapshot_type?: string;
  observedAt?: string;
  observed_at?: string;
  [key: string]: any;
}): string {
  const key = [
    input.matchId || input.match_id || input.fixtureId || '',
    input.bookmaker || '',
    input.marketCode || input.market_code || '',
    input.selection || '',
    input.source || '',
    input.snapshotType || input.snapshot_type || '',
    input.observedAt || input.observed_at || '',
  ].join('|');

  const hash = hashHex32(key);
  const part1 = hash.slice(0, 8);
  const part2 = hash.slice(8, 12);
  const part3 = `5${hash.slice(13, 16)}`;
  const variantNibble = ((parseInt(hash[16], 16) & 0x3) | 0x8).toString(16);
  const part4 = `${variantNibble}${hash.slice(17, 20)}`;
  const part5 = hash.slice(20, 32);
  return `${part1}-${part2}-${part3}-${part4}-${part5}`;
}
