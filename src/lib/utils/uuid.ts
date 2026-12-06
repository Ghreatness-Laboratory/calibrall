// Deterministic RFC 4122 UUID v5 & UUID format validation helpers.
// Pure TypeScript SHA-1 so this module works identically in Node.js and edge/client bundlers.

export const ODDS_SNAPSHOT_UUID_NAMESPACE = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

function parseUuidToBytes(uuid: string): Uint8Array {
  const clean = uuid.trim().replace(/-/g, '').toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(clean)) {
    throw new Error(`Invalid UUID namespace: "${uuid}"`);
  }
  const out = new Uint8Array(16);
  for (let i = 0; i < 16; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function formatBytesAsUuid(bytes: Uint8Array): string {
  const hex: string[] = [];
  for (let i = 0; i < 16; i++) {
    hex.push(bytes[i].toString(16).padStart(2, '0'));
  }
  return `${hex.slice(0, 4).join('')}-${hex.slice(4, 6).join('')}-${hex.slice(6, 8).join('')}-${hex.slice(8, 10).join('')}-${hex.slice(10, 16).join('')}`;
}

function encodeUtf8(str: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str);
  }
  return Buffer.from(str, 'utf8');
}

function sha1Bytes(data: Uint8Array): Uint8Array {
  const bitLen = data.length * 8;
  const paddedLen = Math.ceil((data.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(data, 0);
  padded[data.length] = 0x80;

  const highBits = Math.floor(bitLen / 0x100000000);
  const lowBits = bitLen >>> 0;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, highBits, false);
  view.setUint32(paddedLen - 4, lowBits, false);

  let h0 = 0x67452301;
  let h1 = 0xefcdab89;
  let h2 = 0x98badcfe;
  let h3 = 0x10325476;
  let h4 = 0xc3d2e1f0;

  const w = new Uint32Array(80);
  const rotl = (v: number, n: number) => ((v << n) | (v >>> (32 - n))) >>> 0;

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 80; i++) {
      w[i] = rotl(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;

    for (let i = 0; i < 80; i++) {
      let f = 0;
      let k = 0;
      if (i < 20) {
        f = (b & c) | (~b & d);
        k = 0x5a827999;
      } else if (i < 40) {
        f = b ^ c ^ d;
        k = 0x6ed9eba1;
      } else if (i < 60) {
        f = (b & c) | (b & d) | (c & d);
        k = 0x8f1bbcdc;
      } else {
        f = b ^ c ^ d;
        k = 0xca62c1d6;
      }

      const temp = (rotl(a, 5) + f + e + k + w[i]) >>> 0;
      e = d;
      d = c;
      c = rotl(b, 30);
      b = a;
      a = temp;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
  }

  const out = new Uint8Array(20);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, h0, false);
  outView.setUint32(4, h1, false);
  outView.setUint32(8, h2, false);
  outView.setUint32(12, h3, false);
  outView.setUint32(16, h4, false);
  return out;
}

/**
 * Generates an RFC 4122 deterministic UUID v5 from a string name and namespace UUID.
 */
export function uuidv5(name: string, namespaceUuid: string = ODDS_SNAPSHOT_UUID_NAMESPACE): string {
  const nsBytes = parseUuidToBytes(namespaceUuid);
  const nameBytes = encodeUtf8(name);
  const combined = new Uint8Array(nsBytes.length + nameBytes.length);
  combined.set(nsBytes, 0);
  combined.set(nameBytes, nsBytes.length);

  const hash = sha1Bytes(combined);
  const uuidBytes = hash.slice(0, 16);
  uuidBytes[6] = (uuidBytes[6] & 0x0f) | 0x50; // Version 5
  uuidBytes[8] = (uuidBytes[8] & 0x3f) | 0x80; // Variant RFC 4122
  return formatBytesAsUuid(uuidBytes);
}

/**
 * Deterministic UUID v5 for `public.odds_snapshots(id)` from its composite business key.
 * Preserves readable text fields on the row's existing TEXT columns while satisfying PostgreSQL UUID PKs.
 */
export function buildOddsSnapshotUuid(parts: {
  match_id: string;
  market_code: string;
  selection: string;
  bookmaker: string;
  source: string;
}): string {
  const composite = [
    String(parts.match_id || '').trim(),
    String(parts.market_code || '').trim(),
    String(parts.selection || '').trim(),
    String(parts.bookmaker || '').trim(),
    String(parts.source || '').trim(),
  ].join('|');
  return uuidv5(`odds_snapshot:${composite}`, ODDS_SNAPSHOT_UUID_NAMESPACE);
}
