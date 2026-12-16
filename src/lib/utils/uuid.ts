const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUuid(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  return UUID_REGEX.test(value.trim());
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
  selection?: string | null;
  bookmaker?: string | null;
  source?: string | null;
}): string {
  const canonical = [
    input.match_id || '',
    input.market_code || '',
    input.selection || '',
    input.bookmaker || '',
    input.source || '',
  ].join('|');

  const h0 = fnv1a32(`0:${canonical}`, 0x811c9dc5);
  const h1 = fnv1a32(`1:${canonical}`, 0x811c9dc5 ^ h0);
  const h2 = fnv1a32(`2:${canonical}`, 0x811c9dc5 ^ h1);
  const h3 = fnv1a32(`3:${canonical}`, 0x811c9dc5 ^ h2);

  const bytes = new Uint8Array(16);
  const words = [h0, h1, h2, h3];
  for (let i = 0; i < 4; i++) {
    const w = words[i];
    bytes[i * 4] = (w >>> 24) & 0xff;
    bytes[i * 4 + 1] = (w >>> 16) & 0xff;
    bytes[i * 4 + 2] = (w >>> 8) & 0xff;
    bytes[i * 4 + 3] = w & 0xff;
  }

  // Enforce RFC 4122 version 5 + variant 10 bits
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  let hex = '';
  for (let i = 0; i < 16; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }

  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}
