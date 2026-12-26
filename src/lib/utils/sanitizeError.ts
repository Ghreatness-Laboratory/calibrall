export function sanitizeServerErrorMessage(
  err: unknown,
  fallback = 'An unexpected server error occurred.'
): string {
  if (!err) return fallback;
  const raw =
    typeof err === 'string'
      ? err
      : typeof (err as any)?.message === 'string'
      ? (err as any).message
      : '';
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  if (!cleaned) return fallback;
  if (/secret|password|service_role|api[_-]?key|token|postgres:\/\//i.test(cleaned)) {
    return fallback;
  }
  return cleaned.length > 240 ? `${cleaned.slice(0, 237)}...` : cleaned;
}
