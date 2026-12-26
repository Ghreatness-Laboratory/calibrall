const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value.trim());
}

function hashSegment(input: string, seed: number): string {
  let h = seed >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

export function buildOddsSnapshotUuid(input: {
  match_id?: string | null;
  market_code?: string | null;
  selection?: string | null;
  bookmaker?: string | null;
  captured_at?: string | null;
  [key: string]: any;
}): string {
  const key = [
    input.match_id ?? '',
    input.market_code ?? '',
    input.selection ?? '',
    input.bookmaker ?? '',
    input.captured_at ?? '',
  ].join('|');
  const h1 = hashSegment(key, 0x811c9dc5);
  const h2 = hashSegment(key, 0x01000193);
  const h3 = hashSegment(key, 0x9e3779b9);
  const h4 = hashSegment(key, 0x85ebca6b);
  const hex = (h1 + h2 + h3 + h4).slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
