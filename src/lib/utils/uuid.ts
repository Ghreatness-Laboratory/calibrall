const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

function deterministicHex32(input: string): string {
  // Four independent 32-bit FNV-1a-style hashes -> 32 hex chars (browser & Node safe)
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  let h3 = 0x9e3779b9;
  let h4 = 0x85ebca6b;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ (c + i * 31), 0x85ebca6b);
    h3 = Math.imul(h3 ^ (c * 17 + i), 0xc2b2ae35);
    h4 = Math.imul(h4 ^ (c ^ (i << 3)), 0x27d4eb2f);
  }
  const toHex8 = (n: number) => (n >>> 0).toString(16).padStart(8, '0');
  return toHex8(h1) + toHex8(h2) + toHex8(h3) + toHex8(h4);
}

export function buildOddsSnapshotUuid(input: {
  match_id: string;
  market_code: string;
  selection?: string | null;
  bookmaker?: string | null;
  source?: string | null;
}): string {
  const raw = [
    input.match_id || '',
    input.market_code || '',
    input.selection || '',
    input.bookmaker || '',
    input.source || '',
  ]
    .map((s) => String(s).trim().toLowerCase())
    .join('|');
  const hex = deterministicHex32(raw).split('');
  hex[12] = '4';
  const variant = parseInt(hex[16], 16);
  hex[16] = ((variant & 0x3) | 0x8).toString(16);
  const s = hex.join('');
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20, 32)}`;
}
