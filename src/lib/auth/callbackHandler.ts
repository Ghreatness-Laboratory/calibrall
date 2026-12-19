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
import { countSupabaseAuthCookies } from '@/lib/supabase/authCore';
import {
  AUTH_NEXT_COOKIE_NAME,
  resolveCallbackOrigin,
} from '@/lib/auth/redirectUtils';

export { resolveCallbackOrigin };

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

function extractDisplayName(user: { user_metadata?: Record<string, any> } | null | undefined): string | null {
  if (!user?.user_metadata) return null;
  return (
    (user.user_metadata.display_name as string | undefined) ||
    (user.user_metadata.full_name as string | undefined) ||
    (user.user_metadata.name as string | undefined) ||
    null
  );
}

function isOAuthOrConfirmedUser(user: {
  email_confirmed_at?: string | null;
  confirmed_at?: string | null;
  app_metadata?: Record<string, any>;
}): boolean {
  if (isSupabaseUserConfirmed(user)) return true;
  const provider = String(user?.app_metadata?.provider || '').toLowerCase();
  return provider === 'google';
}

export async function handleAuthCallback(
  request: NextRequest,
  deps?: AuthCallbackDependencies
): Promise<NextResponse> {
  const { searchParams } = request.nextUrl;
  const origin = resolveCallbackOrigin(request);
  const code = searchParams.get('code');
  const flowId = searchParams.get('sb_flow_id')?.trim() || null;
  const tokenHash = searchParams.get('token_hash');
  const type = searchParams.get('type') as EmailOtpType | null;
  const providerError = searchParams.get('error');
  const cookieNext = request.cookies.get(AUTH_NEXT_COOKIE_NAME)?.value;
  let decodedCookieNext: string | undefined = cookieNext;
  if (cookieNext) {
    try {
      decodedCookieNext = decodeURIComponent(cookieNext);
    } catch {
      decodedCookieNext = cookieNext;
    }
  }
  const nextPath = isSafeRedirectPath(searchParams.get('next') ?? decodedCookieNext);
  const isHttps = origin.startsWith('https://');

  const getConfig = deps?.getConfig ?? getServerSupabaseConfig;
  const { url, anonKey, isAuthConfigured } = getConfig();
  if (!isAuthConfigured) {
    const unconfRes = NextResponse.redirect(`${origin}/login?error=auth_unconfigured`);
    unconfRes.cookies.set(AUTH_NEXT_COOKIE_NAME, '', {
      path: '/',
      maxAge: 0,
      sameSite: 'lax',
      ...(isHttps ? { secure: true } : {}),
    });
    return applyNoStoreHeaders(unconfRes);
  }

  if (providerError && !code && !tokenHash) {
    const providerFailRes = NextResponse.redirect(`${origin}/login?error=auth_callback_failed`);
    providerFailRes.cookies.set(AUTH_NEXT_COOKIE_NAME, '', {
      path: '/',
      maxAge: 0,
      sameSite: 'lax',
      ...(isHttps ? { secure: true } : {}),
    });
    return applyNoStoreHeaders(providerFailRes);
  }

  const redirectResponse = NextResponse.redirect(`${origin}${nextPath}`);
  applyNoStoreHeaders(redirectResponse);
  redirectResponse.cookies.set(AUTH_NEXT_COOKIE_NAME, '', {
    path: '/',
    maxAge: 0,
    sameSite: 'lax',
    ...(isHttps ? { secure: true } : {}),
  });

  let setCookieCount = 0;
  const cookieAdapter = {
    getAll() {
      return request.cookies.getAll();
    },
    setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
      setCookieCount += cookiesToSet.length;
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
    const exchangeFn = supabase.auth.exchangeCodeForSession as (
      authCode: string,
      opts?: { flowId?: string }
    ) => Promise<{ data: any; error: any }>;
    const { data, error } = await (flowId
      ? exchangeFn.call(supabase.auth, code, { flowId })
      : exchangeFn.call(supabase.auth, code));

    if (!error) {
      const authUser = data?.user ?? data?.session?.user;
      if (authUser?.id) {
        try {
          await provisionProfile(
            authUser.id,
            authUser.email || '',
            extractDisplayName(authUser),
            isOAuthOrConfirmedUser(authUser)
          );
        } catch (provErr) {
          console.error('[auth/callback] profile provisioning notice:', provErr);
        }
      }
      console.info('[auth:callback]', {
        origin,
        isHttps,
        hasSbCookie: countSupabaseAuthCookies(request.cookies.getAll()) > 0,
        setCookieCount,
        flow: 'code',
        outcome: 'ok',
        redirect: nextPath,
      });
      return redirectResponse;
    }
    console.info('[auth:callback]', {
      origin,
      isHttps,
      hasSbCookie: countSupabaseAuthCookies(request.cookies.getAll()) > 0,
      setCookieCount,
      flow: 'code',
      outcome: 'error',
      errorStatus: (error as any)?.status ?? null,
      errorCode: (error as any)?.code ?? null,
      redirect: '/login?error=auth_callback_failed',
    });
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
            isOAuthOrConfirmedUser(authUser)
          );
        } catch (provErr) {
          console.error('[auth/callback] otp profile provisioning notice:', provErr);
        }
      }
      console.info('[auth:callback]', {
        origin,
        isHttps,
        hasSbCookie: countSupabaseAuthCookies(request.cookies.getAll()) > 0,
        setCookieCount,
        flow: 'otp',
        outcome: 'ok',
        redirect: nextPath,
      });
      return redirectResponse;
    }
    console.info('[auth:callback]', {
      origin,
      isHttps,
      hasSbCookie: countSupabaseAuthCookies(request.cookies.getAll()) > 0,
      setCookieCount,
      flow: 'otp',
      outcome: 'error',
      errorStatus: (error as any)?.status ?? null,
      errorCode: (error as any)?.code ?? null,
      redirect: '/login?error=auth_callback_failed',
    });
  }

  console.info('[auth:callback]', {
    origin,
    isHttps,
    hasSbCookie: countSupabaseAuthCookies(request.cookies.getAll()) > 0,
    setCookieCount,
    hasCode: Boolean(code),
    hasTokenHash: Boolean(tokenHash),
    outcome: 'failed',
    redirect: '/login?error=auth_callback_failed',
  });
  const failRes = NextResponse.redirect(`${origin}/login?error=auth_callback_failed`);
  for (const c of redirectResponse.cookies.getAll()) {
    failRes.cookies.set(c);
  }
  failRes.cookies.set(AUTH_NEXT_COOKIE_NAME, '', {
    path: '/',
    maxAge: 0,
    sameSite: 'lax',
    ...(isHttps ? { secure: true } : {}),
  });
  return applyNoStoreHeaders(failRes);
}
