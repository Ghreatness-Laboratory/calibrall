const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value.trim());
}

function hash32(input: string, seed: number): string {
  let h = seed >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function buildOddsSnapshotUuid(
  ...parts: Array<string | number | null | undefined | Record<string, any>>
): string {
  const key = parts
    .map((p) => (p && typeof p === 'object' ? JSON.stringify(p) : String(p ?? '')))
    .join('|');
  const hash =
    hash32(key, 0x811c9dc5) +
    hash32(`1:${key}`, 0x9e3779b1) +
    hash32(`2:${key}`, 0x85ebca6b) +
    hash32(`3:${key}`, 0xc2b2ae35);
  return [
    hash.slice(0, 8),
    hash.slice(8, 12),
    `5${hash.slice(13, 16)}`,
    `${((parseInt(hash.slice(16, 18), 16) & 0x3f) | 0x80).toString(16).padStart(2, '0')}${hash.slice(18, 20)}`,
    hash.slice(20, 32),
  ].join('-');
}
