import { cookies } from 'next/headers';
import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { NextResponse } from 'next/server';
import {
  AUTH_CALL_TIMEOUT_MS,
  buildLocalFallbackSession,
  buildServerAuthSessionFromUserAndProfile,
  createFetchWithTimeout,
  evaluateDuePendingTierTransition,
  fetchOrProvisionProfile,
  getEntitlements,
  getServerSupabaseConfig,
  getSupabaseServiceClient,
  isSafeRedirectPath,
  isSupabaseUserConfirmed,
  normalizePendingTier,
  normalizeRole,
  normalizeTier,
  withAuthTimeout,
  type AccountRole,
  type AccountTier,
  type EntitlementStatus,
  type ServerAuthSession,
  type ServerProfileRecord,
} from '@/lib/supabase/authCore';
import {
  LOCAL_SESSION_COOKIE_NAME,
  isLocalAuthAllowed,
  verifyLocalSessionToken,
} from '@/lib/auth/localSession';
import { getLocalProfileRow } from '@/lib/auth/localAuthDb';

export {
  evaluateDuePendingTierTransition,
  fetchOrProvisionProfile,
  getEntitlements,
  getServerSupabaseConfig,
  getSupabaseServiceClient,
  isSafeRedirectPath,
  isSupabaseUserConfirmed,
  normalizePendingTier,
  normalizeRole,
  normalizeTier,
  type AccountRole,
  type AccountTier,
  type EntitlementStatus,
  type ServerAuthSession,
  type ServerProfileRecord,
};

function parseCookieHeader(cookieHeader: string | null): Array<{ name: string; value: string }> {
  if (!cookieHeader) return [];
  return cookieHeader
    .split(';')
    .map((part) => {
      const idx = part.indexOf('=');
      if (idx === -1) return null;
      const name = part.slice(0, idx).trim();
      const rawVal = part.slice(idx + 1).trim();
      try {
        return { name, value: decodeURIComponent(rawVal) };
      } catch {
        return { name, value: rawVal };
      }
    })
    .filter((item): item is { name: string; value: string } => Boolean(item && item.name));
}

function readCookieValue(
  requestCookies: Array<{ name: string; value: string }>,
  name: string
): string | undefined {
  return requestCookies.find((c) => c.name === name)?.value;
}

export async function getServerAuthSession(
  request?: Request
): Promise<ServerAuthSession | null> {
  let requestCookies: Array<{ name: string; value: string }> = [];
  if (request) {
    requestCookies = parseCookieHeader(request.headers.get('cookie'));
  } else {
    try {
      const store = cookies();
      requestCookies = store.getAll().map((c) => ({ name: c.name, value: c.value }));
    } catch {
      requestCookies = [];
    }
  }

  const { url, anonKey, isAuthConfigured } = getServerSupabaseConfig();

  if (!isAuthConfigured) {
    if (!isLocalAuthAllowed()) return null;
    try {
      const localToken = readCookieValue(requestCookies, LOCAL_SESSION_COOKIE_NAME);
      const payload = await verifyLocalSessionToken(localToken);
      if (!payload) return null;
      const dbRow = getLocalProfileRow(payload.userId);
      return buildLocalFallbackSession(payload, dbRow);
    } catch {
      return null;
    }
  }

  try {
    const supabase = createServerClient(url, anonKey, {
      global: {
        fetch: createFetchWithTimeout(AUTH_CALL_TIMEOUT_MS),
      },
      cookies: {
        getAll() {
          return requestCookies;
        },
        setAll(_cookiesToSet: Array<{ name: string; value: string; options: CookieOptions }>) {
          // Server Components and GET handlers may not allow mutating response cookies directly
        },
      },
    });

    const userRes = await withAuthTimeout(supabase.auth.getUser(), AUTH_CALL_TIMEOUT_MS);
    if (userRes.timedOut || userRes.value.error || !userRes.value.data?.user) {
      return null;
    }

    const user = userRes.value.data.user;
    const fallbackName =
      (user.user_metadata?.display_name as string | undefined) ||
      (user.user_metadata?.full_name as string | undefined) ||
      (user.user_metadata?.name as string | undefined) ||
      null;

    const profileRes = await withAuthTimeout(
      fetchOrProvisionProfile(
        user.id,
        user.email || '',
        fallbackName,
        isSupabaseUserConfirmed(user)
      ),
      AUTH_CALL_TIMEOUT_MS
    );
    if (profileRes.timedOut || !profileRes.value || profileRes.value.suspended) {
      return null;
    }

    return buildServerAuthSessionFromUserAndProfile(user, profileRes.value);
  } catch {
    return null;
  }
}

export type ApiAuthCheckResult =
  | { authorized: true; session: ServerAuthSession; errorResponse?: NextResponse }
  | { authorized: false; session?: ServerAuthSession; errorResponse: NextResponse };

export async function requireApiUser(
  request: Request
): Promise<ApiAuthCheckResult> {
  const session = await getServerAuthSession(request);
  if (!session) {
    return {
      authorized: false,
      errorResponse: NextResponse.json(
        { error: 'Unauthorized: Authentication required.', code: 'AUTH_REQUIRED' },
        { status: 401, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      ),
    };
  }
  if (session.profile?.suspended) {
    return {
      authorized: false,
      errorResponse: NextResponse.json(
        { error: 'Account suspended.', code: 'ACCOUNT_SUSPENDED' },
        { status: 403, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      ),
    };
  }
  if (!session.entitlements.hasModelAccess) {
    return {
      authorized: false,
      errorResponse: NextResponse.json(
        {
          error: 'Your trial or subscription has ended. Choose Pro or Premium to continue.',
          code: 'TRIAL_EXPIRED',
        },
        { status: 403, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      ),
    };
  }
  return { authorized: true, session };
}

export async function requireAdminApiUser(
  request: Request
): Promise<ApiAuthCheckResult> {
  const session = await getServerAuthSession(request);
  if (!session) {
    return {
      authorized: false,
      errorResponse: NextResponse.json(
        { error: 'Unauthorized: Admin authentication required.', code: 'AUTH_REQUIRED' },
        { status: 401, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      ),
    };
  }
  if (!session.isAdmin || session.profile.role !== 'admin' || session.profile.suspended) {
    return {
      authorized: false,
      errorResponse: NextResponse.json(
        { error: 'Forbidden: Admin access required.', code: 'ADMIN_REQUIRED' },
        { status: 403, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      ),
    };
  }
  return { authorized: true, session };
}
