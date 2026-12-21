const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value.trim());
}

// Pure-JS deterministic 128-bit hash (four FNV-1a style lanes) so uuid.ts works in both server and client bundles.
function hash128Hex(input: string): string {
  const seeds = [0x811c9dc5, 0x9e3779b1, 0x85ebca6b, 0xc2b2ae35];
  const out = seeds.map((seed, lane) => {
    let h = seed >>> 0;
    for (let i = 0; i < input.length; i++) {
      h ^= input.charCodeAt(i) ^ ((i + 1) * (lane + 17));
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    h ^= input.length >>> 0;
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
    return (h ^ (h >>> 16)) >>> 0;
  });
  return out.map((n) => n.toString(16).padStart(8, '0')).join('');
}

export function buildOddsSnapshotUuid(input: {
  match_id?: string | null;
  market_code?: string | null;
  selection?: string | null;
  bookmaker?: string | null;
  observed_at?: string | null;
  line?: number | string | null;
  [key: string]: unknown;
}): string {
  const key = [
    String(input.match_id ?? '').trim(),
    String(input.market_code ?? '').trim().toUpperCase(),
    String(input.selection ?? '').trim().toLowerCase(),
    String(input.bookmaker ?? '').trim().toLowerCase(),
    String(input.line ?? '').trim(),
    String(input.observed_at ?? '').trim(),
  ].join('|');

  const hash = hash128Hex(key);
  const p1 = hash.slice(0, 8);
  const p2 = hash.slice(8, 12);
  const p3 = '5' + hash.slice(13, 16);
  const variantNibble = ((parseInt(hash[16], 16) & 0x3) | 0x8).toString(16);
  const p4 = variantNibble + hash.slice(17, 20);
  const p5 = hash.slice(20, 32);
  return `${p1}-${p2}-${p3}-${p4}-${p5}`;
}
