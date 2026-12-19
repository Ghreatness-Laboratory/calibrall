const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value: string | null | undefined): boolean {
  if (typeof value !== 'string') return false;
  return UUID_REGEX.test(value.trim());
}

function sha256HexFallback(input: string): string {
  // Deterministic 64-hex-char digest used only in browser bundles where node:crypto is unavailable
  const h = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ];
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    for (let j = 0; j < 8; j++) {
      h[j] = Math.imul(h[j] ^ (ch + j * 31 + i), 0x01000193) >>> 0;
      h[j] = ((h[j] << 5) | (h[j] >>> 27)) >>> 0;
    }
  }
  return h.map((v) => v.toString(16).padStart(8, '0')).join('');
}

function hashKeyHex(key: string): string {
  if (typeof window === 'undefined') {
    try {
      const req = eval('require') as NodeRequire;
      const nodeCrypto = req('node:crypto') as typeof import('node:crypto');
      return nodeCrypto.createHash('sha256').update(key).digest('hex');
    } catch {
      // fall through to deterministic fallback
    }
  }
  return sha256HexFallback(key);
}

export function buildOddsSnapshotUuid(input: {
  match_id: string;
  market_code: string;
  selection?: string | null;
  bookmaker?: string | null;
  source?: string | null;
}): string {
  const key = [
    String(input.match_id || '').trim().toLowerCase(),
    String(input.market_code || '').trim().toUpperCase(),
    String(input.selection || '').trim().toLowerCase(),
    String(input.bookmaker || '').trim().toLowerCase(),
    String(input.source || '').trim().toLowerCase(),
  ].join('|');

  const hash = hashKeyHex(key);
  // Deterministic UUID v5-shaped string
  const timeLow = hash.slice(0, 8);
  const timeMid = hash.slice(8, 12);
  const timeHi = '5' + hash.slice(13, 16);
  const clockSeq = ((parseInt(hash.slice(16, 18), 16) & 0x3f) | 0x80)
    .toString(16)
    .padStart(2, '0') + hash.slice(18, 20);
  const node = hash.slice(20, 32);
  return `${timeLow}-${timeMid}-${timeHi}-${clockSeq}-${node}`.toLowerCase();
}
