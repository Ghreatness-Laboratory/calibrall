const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

function fnv1a32(input: string, seed: number): number {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

export function buildOddsSnapshotUuid(input: {
  match_id: string;
  market_code: string;
  selection: string;
  bookmaker: string;
  source?: string | null;
}): string {
  const canonical = [
    String(input.match_id || '').trim().toLowerCase(),
    String(input.market_code || '').trim().toUpperCase(),
    String(input.selection || '').trim().toLowerCase(),
    String(input.bookmaker || '').trim().toLowerCase(),
    String(input.source || '').trim().toLowerCase(),
  ].join('|');

  const p0 = fnv1a32(`0:${canonical}`, 0x811c9dc5);
  const p1 = fnv1a32(`1:${canonical}`, 0x9e3779b9);
  const p2 = fnv1a32(`2:${canonical}`, 0x85ebca6b);
  const p3 = fnv1a32(`3:${canonical}`, 0xc2b2ae35);

  const bytes = new Uint8Array(16);
  const parts = [p0, p1, p2, p3];
  for (let i = 0; i < 4; i++) {
    const v = parts[i];
    bytes[i * 4] = (v >>> 24) & 0xff;
    bytes[i * 4 + 1] = (v >>> 16) & 0xff;
    bytes[i * 4 + 2] = (v >>> 8) & 0xff;
    bytes[i * 4 + 3] = v & 0xff;
  }

  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  let hex = '';
  for (let i = 0; i < 16; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}
