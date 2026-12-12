import { NextRequest, NextResponse } from 'next/server';
import type { ServerAuthSession } from '@/lib/supabase/authCore';
import {
  isAdminPagePath,
  isAuthEntryPath,
  isExpiredAllowedPagePath,
  isPublicPagePath,
} from '@/lib/auth/routeAccess';
import { resolveCallbackOrigin, sanitizeNextRedirect } from '@/lib/auth/redirectUtils';
import { extractClientIp, shouldBlockApiCrawler } from '@/lib/auth/botProtection';
import { checkRateLimit } from '@/lib/auth/rateLimit';
import { LOCAL_SESSION_COOKIE_NAME } from '@/lib/auth/localSession';

export interface MiddlewareDependencies {
  getSession?: (
    request: NextRequest,
    response: NextResponse
  ) => Promise<ServerAuthSession | null>;
}

function hasPotentialAuthCookie(request: NextRequest): boolean {
  const cookies = request.cookies.getAll();
  for (const c of cookies) {
    if (c.name === LOCAL_SESSION_COOKIE_NAME || c.name.startsWith('sb-')) {
      return true;
    }
  }
  return Boolean(request.headers.get('authorization')?.startsWith('Bearer '));
}

function redirectWithRefreshedCookies(
  targetUrl: URL | string,
  sourceResponse: NextResponse
): NextResponse {
  const redirectRes = NextResponse.redirect(targetUrl);
  for (const c of sourceResponse.cookies.getAll()) {
    redirectRes.cookies.set(c);
  }
  redirectRes.headers.set('Cache-Control', 'private, no-cache, no-store, must-revalidate, max-age=0');
  redirectRes.headers.set('Pragma', 'no-cache');
  redirectRes.headers.set('Expires', '0');
  return redirectRes;
}

export async function handleAuthMiddleware(
  request: NextRequest,
  deps?: MiddlewareDependencies
): Promise<NextResponse> {
  const { pathname, search } = request.nextUrl;

  // Never intercept Next internals or static assets
  if (
    pathname.startsWith('/_next/') ||
    pathname.startsWith('/icons/') ||
    pathname.startsWith('/assets/') ||
    pathname.startsWith('/crests/') ||
    pathname === '/sw.js' ||
    pathname === '/favicon.ico' ||
    pathname === '/favicon-32x32.png' ||
    pathname === '/apple-touch-icon.png' ||
    pathname === '/manifest.webmanifest'
  ) {
    return NextResponse.next();
  }

  // Block known automated crawlers on API endpoints before any route CPU executes
  if (pathname.startsWith('/api/')) {
    const botRes = shouldBlockApiCrawler(pathname, request);
    if (botRes) return botRes;

    // Rate limit API endpoints by IP before route auth/DB work runs
    const clientIp = extractClientIp(request);
    if (pathname.startsWith('/api/auth/') || pathname.startsWith('/api/health')) {
      const limit = pathname.startsWith('/api/auth/') ? 30 : 60;
      const rl = checkRateLimit({
        key: `mw_api:${pathname.startsWith('/api/auth/') ? 'auth' : 'health'}:${clientIp}`,
        limit,
        windowMs: 60_000,
      });
      if (!rl.allowed && rl.errorResponse) return rl.errorResponse;
    } else if (pathname.startsWith('/api/v1/') || pathname.startsWith('/api/slip-scan')) {
      const isSlipApi = pathname.startsWith('/api/slip-scan') || pathname.startsWith('/api/v1/slips/build');
      const rl = checkRateLimit({
        key: `mw_api:${isSlipApi ? 'slip' : 'v1'}:${clientIp}`,
        limit: isSlipApi ? 60 : 180,
        windowMs: 60_000,
      });
      if (!rl.allowed && rl.errorResponse) return rl.errorResponse;
    }

    return NextResponse.next();
  }

  // Never block or interfere with /auth/callback or /auth/* exchange routes
  if (pathname === '/auth/callback' || pathname.startsWith('/auth/')) {
    const authRes = NextResponse.next();
    authRes.headers.set('Cache-Control', 'private, no-cache, no-store, must-revalidate, max-age=0');
    authRes.headers.set('Pragma', 'no-cache');
    authRes.headers.set('Expires', '0');
    return authRes;
  }

  // Rate limit public marketing & auth entry pages by IP to curb scraper floods
  if (isPublicPagePath(pathname) || pathname === '/pricing') {
    if (!deps?.getSession) {
      const clientIp = extractClientIp(request);
      const isAuthEntry = isAuthEntryPath(pathname);
      const rl = checkRateLimit({
        key: `mw_page:${isAuthEntry ? 'auth' : 'public'}:${clientIp}`,
        limit: isAuthEntry ? 45 : 90,
        windowMs: 60_000,
      });
      if (!rl.allowed && rl.errorResponse) return rl.errorResponse;
    }
  }

  const origin = resolveCallbackOrigin(request);

  // If an OAuth provider or Site-URL fallback lands on /?code=... or /?token_hash=...&type=...,
  // immediately route to /auth/callback so the PKCE exchange happens server-side on the redirect response.
  if (
    pathname === '/' &&
    (request.nextUrl.searchParams.has('code') ||
      (request.nextUrl.searchParams.has('token_hash') && request.nextUrl.searchParams.has('type')))
  ) {
    const callbackUrl = new URL(`/auth/callback${search || ''}`, origin);
    const redirectRes = NextResponse.redirect(callbackUrl);
    redirectRes.headers.set('Cache-Control', 'private, no-cache, no-store, must-revalidate, max-age=0');
    redirectRes.headers.set('Pragma', 'no-cache');
    redirectRes.headers.set('Expires', '0');
    return redirectRes;
  }

  // If Supabase OAuth fell back to / with an error payload, send user cleanly to /login
  if (
    pathname === '/' &&
    request.nextUrl.searchParams.has('error') &&
    (request.nextUrl.searchParams.has('error_code') ||
      request.nextUrl.searchParams.has('error_description'))
  ) {
    const errLoginUrl = new URL('/login?error=auth_callback_failed', origin);
    const redirectRes = NextResponse.redirect(errLoginUrl);
    redirectRes.headers.set('Cache-Control', 'private, no-cache, no-store, must-revalidate, max-age=0');
    return redirectRes;
  }

  // Public routes (/, /login, /signup, /how-it-works, /auth/callback, etc.):
  // Never let an awaited network call block a public route in production requests.
  if (isPublicPagePath(pathname) && !deps?.getSession) {
    return NextResponse.next();
  }

  const responseHolder = {
    response: NextResponse.next({
      request: {
        headers: request.headers,
      },
    }),
  };

  // Skip remote Supabase Auth lookup entirely when request carries no auth cookie/token
  let session: ServerAuthSession | null = null;
  if (deps?.getSession) {
    session = await deps.getSession(request, responseHolder.response);
  } else if (hasPotentialAuthCookie(request)) {
    const {
      AUTH_CALL_TIMEOUT_MS,
      getMiddlewareAuthSession,
      withAuthTimeout,
    } = await import('@/lib/supabase/authCore');
    const sessionResult = await withAuthTimeout(
      getMiddlewareAuthSession(request, responseHolder),
      AUTH_CALL_TIMEOUT_MS
    );
    session = sessionResult.timedOut ? null : sessionResult.value;
  }

  // /admin and /admin/* routes strictly require role === 'admin'; non-admins and visitors get 404
  if (isAdminPagePath(pathname)) {
    if (!session || !session.isAdmin || session.profile.role !== 'admin' || session.profile.suspended) {
      const notFoundRes = NextResponse.rewrite(new URL('/not-found', request.url), { status: 404 });
      notFoundRes.headers.set('Cache-Control', 'no-store, max-age=0');
      return notFoundRes;
    }
    return responseHolder.response;
  }

  // Redirect already signed-in users away from /login and /signup
  if (session && isAuthEntryPath(pathname)) {
    if (!session.entitlements.hasModelAccess) {
      const requestedNext = request.nextUrl.searchParams.get('next');
      const safeTarget = sanitizeNextRedirect(requestedNext, '/fixtures');
      const target = isExpiredAllowedPagePath(safeTarget.split('?')[0])
        ? safeTarget
        : '/pricing?reason=trial_ended';
      return redirectWithRefreshedCookies(new URL(target, origin), responseHolder.response);
    }
    const requestedNext = request.nextUrl.searchParams.get('next');
    const target = sanitizeNextRedirect(requestedNext, '/fixtures');
    return redirectWithRefreshedCookies(new URL(target, origin), responseHolder.response);
  }

  // Expired authenticated accounts may only visit landing, /pricing, /account, /settings, /terms, /privacy
  if (session && !session.entitlements.hasModelAccess) {
    if (isExpiredAllowedPagePath(pathname)) {
      return responseHolder.response;
    }
    const pricingUrl = new URL('/pricing', origin);
    pricingUrl.searchParams.set('reason', 'trial_ended');
    return redirectWithRefreshedCookies(pricingUrl, responseHolder.response);
  }

  // Public pages allow visitors without login
  if (isPublicPagePath(pathname)) {
    return responseHolder.response;
  }

  // All other non-public routes require a valid signed-in session
  if (!session) {
    const loginUrl = new URL('/login', origin);
    const fullTarget = `${pathname}${search || ''}`;
    loginUrl.searchParams.set('next', fullTarget);
    return redirectWithRefreshedCookies(loginUrl, responseHolder.response);
  }

  return responseHolder.response;
}

export async function middleware(request: NextRequest) {
  return handleAuthMiddleware(request);
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon\\.ico|favicon-32x32\\.png|apple-touch-icon\\.png|icons/|assets/|crests/|sw\\.js|manifest\\.webmanifest|robots\\.txt|sitemap\\.xml|login$|login/|signup$|signup/|how-it-works$|how-it-works/|support$|support/|auth/callback$|auth/callback/|about$|about/|creators$|creators/|terms$|terms/|privacy$|privacy/|forgot-password$|forgot-password/|reset-password$|reset-password/|offline$|offline/|.*\\.(?:png|jpg|jpeg|gif|webp|svg|ico|woff2?|ttf|eot|css|js|map)$).+)',
  ],
};
