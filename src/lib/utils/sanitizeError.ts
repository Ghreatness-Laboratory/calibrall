/**
 * Sanitizes server error messages before logging or displaying them in Admin.
 * Never allows secret values, JWTs, bearer tokens, or connection strings to leak.
 */
export function sanitizeServerErrorMessage(err: unknown, fallback = 'Unexpected server error'): string {
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
      ? err
      : err && typeof err === 'object' && 'message' in err
      ? String((err as any).message)
      : fallback;

  let cleaned = String(raw || fallback).trim();
  if (!cleaned) return fallback;

  cleaned = cleaned
    // Strip JWT tokens
    .replace(/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{6,}/g, '[redacted-token]')
    // Strip Bearer headers
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [redacted]')
    // Strip Postgres / URL credentials
    .replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, '[redacted-db-url]')
    // Strip common key prefixes
    .replace(/\b(?:sk|sb_secret|pk_live|sk_live|sbp|AIza)[A-Za-z0-9_-]{12,}\b/g, '[redacted-key]')
    // Collapse whitespace
    .replace(/\s+/g, ' ');

  if (cleaned.length > 400) {
    cleaned = cleaned.slice(0, 397) + '...';
  }
  return cleaned;
}
