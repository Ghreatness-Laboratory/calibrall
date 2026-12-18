const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

function fnv1a32(str: string, seed: number): number {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export function buildOddsSnapshotUuid(input: {
  match_id: string;
  market_code: string;
  selection: string;
  bookmaker: string;
  source: string;
}): string {
  const seed = [
    String(input.match_id || '').trim().toLowerCase(),
    String(input.market_code || '').trim().toUpperCase(),
    String(input.selection || '').trim().toLowerCase(),
    String(input.bookmaker || '').trim().toLowerCase(),
    String(input.source || '').trim().toLowerCase(),
  ].join('|');

  const h1 = fnv1a32(seed, 0x811c9dc5);
  const h2 = fnv1a32(seed + '|2', 0x9e3779b9);
  const h3 = fnv1a32(seed + '|3', 0x85ebca6b);
  const h4 = fnv1a32(seed + '|4', 0xc2b2ae35);

  const bytes = new Uint8Array(16);
  const words = [h1, h2, h3, h4];
  for (let i = 0; i < 4; i++) {
    bytes[i * 4] = (words[i] >>> 24) & 0xff;
    bytes[i * 4 + 1] = (words[i] >>> 16) & 0xff;
    bytes[i * 4 + 2] = (words[i] >>> 8) & 0xff;
    bytes[i * 4 + 3] = words[i] & 0xff;
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}
