import { NextRequest, NextResponse } from 'next/server';
import {
  getMiddlewareAuthSession,
  isSafeRedirectPath,
  type ServerAuthSession,
} from '@/lib/supabase/authCore';
import {
  isAdminPagePath,
  isAuthEntryPath,
  isExpiredAllowedPagePath,
  isPublicPagePath,
} from '@/lib/auth/routeAccess';
import { resolveCallbackOrigin } from '@/lib/auth/redirectUtils';

export interface MiddlewareDependencies {
  getSession?: (
    request: NextRequest,
    response: NextResponse
  ) => Promise<ServerAuthSession | null>;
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

  // API routes handle their own JSON 401/402/403/404/503 responses (never HTML redirects)
  if (pathname.startsWith('/api/')) {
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

  const responseHolder = {
    response: NextResponse.next({
      request: {
        headers: request.headers,
      },
    }),
  };

  const session = deps?.getSession
    ? await deps.getSession(request, responseHolder.response)
    : await getMiddlewareAuthSession(request, responseHolder);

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
      const safeTarget = isSafeRedirectPath(requestedNext);
      const target = isExpiredAllowedPagePath(safeTarget.split('?')[0])
        ? safeTarget
        : '/pricing?reason=trial_ended';
      return redirectWithRefreshedCookies(new URL(target, origin), responseHolder.response);
    }
    const requestedNext = request.nextUrl.searchParams.get('next');
    const target = isSafeRedirectPath(requestedNext);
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
    '/((?!_next/static|_next/image|favicon.ico|favicon-32x32.png|apple-touch-icon.png|icons/|assets/|crests/|sw.js|manifest.webmanifest).*)',
  ],
};
