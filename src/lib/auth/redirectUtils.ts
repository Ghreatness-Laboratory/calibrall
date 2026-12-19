export const AUTH_NEXT_COOKIE_NAME = 'calibrall_auth_next';
export const DEFAULT_AUTH_REDIRECT_PATH = '/dashboard';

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

export interface OriginLikeRequest {
  headers: { get(name: string): string | null };
  nextUrl: { origin: string };
}

/**
 * Resolves the canonical public origin for server-side redirects (callback + middleware),
 * honoring x-forwarded-host / x-forwarded-proto behind reverse proxies and never
 * redirecting users to an internal loopback address in production.
 */
export function resolveCallbackOrigin(request: OriginLikeRequest): string {
  const forwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  const hostHeader = request.headers.get('host')?.split(',')[0]?.trim();
  const forwardedProtoRaw = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
  const isLoopbackHost = (h?: string) =>
    Boolean(h && /^(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?$/i.test(h));
  const forwardedProto =
    forwardedProtoRaw === 'http' || forwardedProtoRaw === 'https'
      ? forwardedProtoRaw
      : process.env.NODE_ENV === 'production' || (forwardedHost && !isLoopbackHost(forwardedHost)) || (hostHeader && !isLoopbackHost(hostHeader))
      ? 'https'
      : 'http';

  if (forwardedHost && /^[a-z0-9.-]+(:\d+)?$/i.test(forwardedHost)) {
    return `${forwardedProto}://${forwardedHost}`;
  }

  if (hostHeader && /^[a-z0-9.-]+(:\d+)?$/i.test(hostHeader) && !isLoopbackHost(hostHeader)) {
    return `${forwardedProto}://${hostHeader}`;
  }

  const nextOrigin = request.nextUrl.origin;
  const isLoopback = /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?$/i.test(nextOrigin);
  if (!isLoopback) {
    return nextOrigin;
  }

  const envOrigin = (
    process.env.SITE_URL?.trim() ||
    process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    ''
  ).replace(/\/+$/, '');

  if (process.env.NODE_ENV === 'production' && envOrigin) {
    return envOrigin;
  }

  return nextOrigin;
}

