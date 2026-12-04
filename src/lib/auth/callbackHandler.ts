import { NextRequest, NextResponse } from 'next/server';
import { createServerClient, type CookieOptions } from '@supabase/ssr';
import type { EmailOtpType, SupabaseClient } from '@supabase/supabase-js';
import {
  fetchOrProvisionProfile,
  getServerSupabaseConfig,
  isSafeRedirectPath,
  isSupabaseUserConfirmed,
  type ServerProfileRecord,
} from '@/lib/supabase/serverAuth';
import { AUTH_NEXT_COOKIE_NAME } from '@/lib/auth/redirectUtils';

export interface AuthCallbackDependencies {
  getConfig?: typeof getServerSupabaseConfig;
  createClient?: (
    url: string,
    anonKey: string,
    cookieAdapter: {
      getAll: () => Array<{ name: string; value: string }>;
      setAll: (cookiesToSet: Array<{ name: string; value: string; options: CookieOptions }>) => void;
    }
  ) => Pick<SupabaseClient, 'auth'>;
  provisionProfile?: (
    userId: string,
    email: string,
    fallbackDisplayName?: string | null,
    emailConfirmed?: boolean
  ) => Promise<ServerProfileRecord>;
}

function applyNoStoreHeaders(res: NextResponse): NextResponse {
  res.headers.set('Cache-Control', 'private, no-cache, no-store, must-revalidate, max-age=0');
  res.headers.set('Pragma', 'no-cache');
  res.headers.set('Expires', '0');
  res.headers.set('Vary', 'Cookie');
  return res;
}

export function resolveCallbackOrigin(request: NextRequest): string {
  const forwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  const forwardedProtoRaw = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
  const forwardedProto =
    forwardedProtoRaw === 'http' || forwardedProtoRaw === 'https'
      ? forwardedProtoRaw
      : 'https';

  if (forwardedHost && /^[a-z0-9.-]+(:\d+)?$/i.test(forwardedHost)) {
    return `${forwardedProto}://${forwardedHost}`;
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

function extractDisplayName(user: { user_metadata?: Record<string, any> } | null | undefined): string | null {
  if (!user?.user_metadata) return null;
  return (
    (user.user_metadata.display_name as string | undefined) ||
    (user.user_metadata.full_name as string | undefined) ||
    (user.user_metadata.name as string | undefined) ||
    null
  );
}

export async function handleAuthCallback(
  request: NextRequest,
  deps?: AuthCallbackDependencies
): Promise<NextResponse> {
  const { searchParams } = request.nextUrl;
  const origin = resolveCallbackOrigin(request);
  const code = searchParams.get('code');
  const tokenHash = searchParams.get('token_hash');
  const type = searchParams.get('type') as EmailOtpType | null;
  const cookieNext = request.cookies.get(AUTH_NEXT_COOKIE_NAME)?.value;
  const nextPath = isSafeRedirectPath(searchParams.get('next') ?? cookieNext);
  const isHttps = origin.startsWith('https://');

  const getConfig = deps?.getConfig ?? getServerSupabaseConfig;
  const { url, anonKey, isAuthConfigured } = getConfig();
  if (!isAuthConfigured) {
    const unconfRes = NextResponse.redirect(`${origin}/login?error=auth_unconfigured`);
    unconfRes.cookies.set(AUTH_NEXT_COOKIE_NAME, '', { path: '/', maxAge: 0 });
    return applyNoStoreHeaders(unconfRes);
  }

  const redirectResponse = NextResponse.redirect(`${origin}${nextPath}`);
  applyNoStoreHeaders(redirectResponse);
  redirectResponse.cookies.set(AUTH_NEXT_COOKIE_NAME, '', {
    path: '/',
    maxAge: 0,
    sameSite: 'lax',
    ...(isHttps ? { secure: true } : {}),
  });

  const cookieAdapter = {
    getAll() {
      return request.cookies.getAll();
    },
    setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
      cookiesToSet.forEach(({ name, value, options }) => {
        redirectResponse.cookies.set(name, value, {
          path: '/',
          sameSite: 'lax',
          ...options,
          ...(isHttps ? { secure: true } : {}),
        });
      });
    },
  };

  const supabase = deps?.createClient
    ? deps.createClient(url, anonKey, cookieAdapter)
    : createServerClient(url, anonKey, { cookies: cookieAdapter });

  const provisionProfile = deps?.provisionProfile ?? fetchOrProvisionProfile;

  if (code) {
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      const authUser = data?.user ?? data?.session?.user;
      if (authUser?.id) {
        try {
          await provisionProfile(
            authUser.id,
            authUser.email || '',
            extractDisplayName(authUser),
            isSupabaseUserConfirmed(authUser)
          );
        } catch (provErr) {
          console.error('[auth/callback] profile provisioning notice:', provErr);
        }
      }
      return redirectResponse;
    }
  }

  if (tokenHash && type) {
    const { data, error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type,
    });
    if (!error) {
      const authUser = data?.user ?? data?.session?.user;
      if (authUser?.id) {
        try {
          await provisionProfile(
            authUser.id,
            authUser.email || '',
            extractDisplayName(authUser),
            isSupabaseUserConfirmed(authUser)
          );
        } catch (provErr) {
          console.error('[auth/callback] otp profile provisioning notice:', provErr);
        }
      }
      return redirectResponse;
    }
  }

  const failRes = NextResponse.redirect(`${origin}/login?error=auth_callback_failed`);
  failRes.cookies.set(AUTH_NEXT_COOKIE_NAME, '', { path: '/', maxAge: 0 });
  return applyNoStoreHeaders(failRes);
}
