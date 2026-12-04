export const AUTH_NEXT_COOKIE_NAME = 'calibrall_auth_next';
export const DEFAULT_AUTH_REDIRECT_PATH = '/fixtures';

const DISALLOWED_AUTH_LOOP_PREFIXES = [
  '/login',
  '/signup',
  '/forgot-password',
  '/auth/',
];

/**
 * Validates that a redirect target is strictly same-origin relative (no open redirects,
 * no protocol-relative //, no backslashes, no auth loops) and defaults to /fixtures.
 */
export function sanitizeNextRedirect(
  raw: string | null | undefined,
  defaultPath: string = DEFAULT_AUTH_REDIRECT_PATH
): string {
  if (!raw || typeof raw !== 'string') return defaultPath;
  const trimmed = raw.trim();
  if (!trimmed || !trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return defaultPath;
  }
  if (trimmed.includes('\\') || /[\r\n\0]/.test(trimmed)) {
    return defaultPath;
  }

  try {
    const parsed = new URL(trimmed, 'https://calibrall.local');
    if (parsed.origin !== 'https://calibrall.local') {
      return defaultPath;
    }
    const normalizedPath = `${parsed.pathname}${parsed.search}${parsed.hash}`;
    if (
      parsed.pathname === '/auth' ||
      DISALLOWED_AUTH_LOOP_PREFIXES.some((prefix) => parsed.pathname.startsWith(prefix))
    ) {
      return defaultPath;
    }
    return normalizedPath;
  } catch {
    return defaultPath;
  }
}

/**
 * Resolves the canonical origin for OAuth/email callback URLs on the client:
 * prefers window.location.origin, falling back to SITE_URL / NEXT_PUBLIC_APP_URL env vars.
 */
export function getClientAuthOrigin(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin.replace(/\/+$/, '');
  }
  const envOrigin =
    process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    '';
  return envOrigin.replace(/\/+$/, '');
}

/**
 * Stores a short-lived same-origin cookie fallback for the post-OAuth destination
 * so the callback can recover it even if a provider strips query parameters.
 */
export function saveNextRedirectCookie(nextPath: string): void {
  if (typeof document === 'undefined') return;
  const safeNext = sanitizeNextRedirect(nextPath);
  const secureFlag =
    typeof window !== 'undefined' && window.location?.protocol === 'https:'
      ? '; Secure'
      : '';
  document.cookie = `${AUTH_NEXT_COOKIE_NAME}=${encodeURIComponent(
    safeNext
  )}; Path=/; Max-Age=600; SameSite=Lax${secureFlag}`;
}
