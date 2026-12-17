const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUuid(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  return UUID_REGEX.test(value.trim());
}

function deterministic16Bytes(key: string): Uint8Array {
  if (typeof process !== 'undefined' && typeof (process as any).getBuiltinModule === 'function') {
    try {
      const nodeCrypto = (process as any).getBuiltinModule('node:crypto');
      if (nodeCrypto?.createHash) {
        const hash = nodeCrypto.createHash('sha256').update(key).digest();
        return Uint8Array.from(hash.subarray(0, 16));
      }
    } catch {
      // Fall back to pure JS deterministic hash
    }
  }

  // Deterministic 128-bit FNV-1a / Murmur-style 4x32-bit mix (browser-safe)
  const seeds = [0x811c9dc5, 0x01000193, 0x9e3779b9, 0x85ebca6b];
  for (let i = 0; i < key.length; i++) {
    const ch = key.charCodeAt(i);
    for (let s = 0; s < 4; s++) {
      let h = seeds[s] ^ (ch + s * 31);
      h = Math.imul(h, 0x01000193) >>> 0;
      h ^= h >>> 13;
      seeds[s] = Math.imul(h, 0x85ebca6b) >>> 0;
    }
  }
  const bytes = new Uint8Array(16);
  for (let s = 0; s < 4; s++) {
    const v = seeds[s];
    bytes[s * 4] = (v >>> 24) & 0xff;
    bytes[s * 4 + 1] = (v >>> 16) & 0xff;
    bytes[s * 4 + 2] = (v >>> 8) & 0xff;
    bytes[s * 4 + 3] = v & 0xff;
  }
  return bytes;
}

export function buildOddsSnapshotUuid(input: {
  match_id: string;
  market_code: string;
  selection: string;
  bookmaker: string;
  source: string;
}): string {
  const key = [
    String(input.match_id || '').trim(),
    String(input.market_code || '').trim().toUpperCase(),
    String(input.selection || '').trim(),
    String(input.bookmaker || '').trim().toLowerCase(),
    String(input.source || '').trim().toLowerCase(),
  ].join('|');

  const bytes = deterministic16Bytes(key);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}
