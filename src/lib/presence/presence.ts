/** A visitor counts as "active now" if their last heartbeat is newer than this. */
export const PRESENCE_ACTIVE_WINDOW_MS = 2 * 60 * 1000;
/** How often an open tab sends a heartbeat. */
export const PRESENCE_HEARTBEAT_MS = 60 * 1000;
/** Rows older than this are removed. */
export const PRESENCE_RETENTION_MS = 24 * 60 * 60 * 1000;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidVisitorId(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}

export function presenceCutoffIso(nowMs: number, windowMs: number): string {
  return new Date(nowMs - windowMs).toISOString();
}
