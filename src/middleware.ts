import { NextRequest, NextResponse } from 'next/server';
import { createServerClient, type CookieOptions } from '@supabase/ssr';
import {
  isAuthEntryPath,
  isPublicPagePath,
} from '@/lib/auth/routeAccess';
import {
  LOCAL_SESSION_COOKIE_NAME,
  isLocalAuthAllowed,
  verifyLocalSessionToken,
} from '@/lib/auth/localSession';
import {
  DEFAULT_AUTH_REDIRECT_PATH,
  resolveCallbackOrigin,
  sanitizeNextRedirect,
} from '@/lib/auth/redirectUtils';

function getEdgeSupabaseConfig(): {
  url: string;
  anonKey: string;
  isConfigured: boolean;
} {
  const url = (
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.SUPABASE_URL ||
    ''
  ).trim();
  const anonKey = (
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    ''
  ).trim();
  const validUrl = Boolean(url && url.startsWith('https://') && !url.includes('your-project-id'));
  return {
    url: validUrl ? url : '',
    anonKey: validUrl ? anonKey : '',
    isConfigured: validUrl && Boolean(anonKey),
  };
}

function buildLoginRedirect(request: NextRequest, nextPath: string): NextResponse {
  const origin = resolveCallbackOrigin(request);
  const safeNext = sanitizeNextRedirect(nextPath, DEFAULT_AUTH_REDIRECT_PATH);
  const target = new URL('/login', origin);
  target.searchParams.set('next', safeNext);
  const res = NextResponse.redirect(target);
  res.headers.set('Cache-Control', 'private, no-cache, no-store, must-revalidate, max-age=0');
  return res;
}

export async function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  // Always let API routes, Next internals, and static assets pass through untouched.
  if (
    pathname.startsWith('/api/') ||
    pathname.startsWith('/_next/') ||
    pathname.includes('.') && !pathname.endsWith('.html')
  ) {
    return NextResponse.next();
  }

  // Public routes skip mandatory authentication checks.
  if (isPublicPagePath(pathname) && !isAuthEntryPath(pathname)) {
    return NextResponse.next();
  }

  let response = NextResponse.next({
    request: { headers: request.headers },
  });

  let isAuthenticated = false;

  try {
    const cfg = getEdgeSupabaseConfig();
    if (cfg.isConfigured) {
      const supabase = createServerClient(cfg.url, cfg.anonKey, {
        cookies: {
          getAll() {
            return request.cookies.getAll();
          },
          setAll(cookiesToSet: Array<{ name: string; value: string; options: CookieOptions }>) {
            cookiesToSet.forEach(({ name, value }) => {
              request.cookies.set(name, value);
            });
            response = NextResponse.next({
              request: { headers: request.headers },
            });
            cookiesToSet.forEach(({ name, value, options }) => {
              response.cookies.set(name, value, options);
            });
          },
        },
      });

      const {
        data: { user },
      } = await supabase.auth.getUser();
      isAuthenticated = Boolean(user);
    } else if (isLocalAuthAllowed()) {
      const rawToken = request.cookies.get(LOCAL_SESSION_COOKIE_NAME)?.value;
      if (rawToken) {
        const payload = await verifyLocalSessionToken(rawToken);
        isAuthenticated = Boolean(payload);
      }
    }
  } catch (err) {
    console.error('[middleware] auth check failed for', pathname, err);
    if (isPublicPagePath(pathname)) {
      return NextResponse.next();
    }
    return buildLoginRedirect(request, `${pathname}${search}`);
  }

  if (isAuthEntryPath(pathname)) {
    if (isAuthenticated) {
      try {
        const origin = resolveCallbackOrigin(request);
        const requestedNext = request.nextUrl.searchParams.get('next');
        const safeNext = sanitizeNextRedirect(requestedNext, DEFAULT_AUTH_REDIRECT_PATH);
        return NextResponse.redirect(new URL(safeNext, origin));
      } catch {
        return response;
      }
    }
    return response;
  }

  if (!isAuthenticated) {
    return buildLoginRedirect(request, `${pathname}${search}`);
  }

  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|map|json|webmanifest|txt|xml)$).*)'],
};
