import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import {
  buildLocalFallbackSession,
  buildServerAuthSessionFromUserAndProfile,
  createFetchWithTimeout,
  fetchOrProvisionProfile,
  getServerSupabaseConfig,
  isSupabaseUserConfirmed,
  withAuthTimeout,
  AUTH_CALL_TIMEOUT_MS,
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
} from '@/lib/supabase/authCore';

function parseCookieHeader(cookieHeader: string | null): Map<string, string> {
  const map = new Map<string, string>();
  if (!cookieHeader) return map;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const name = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!name) continue;
    try {
      map.set(name, decodeURIComponent(val));
    } catch {
      map.set(name, val);
    }
  }
  return map;
}

export async function getServerAuthSession(
  request?: Request
): Promise<ServerAuthSession | null> {
  const { url, anonKey, isAuthConfigured } = getServerSupabaseConfig();

  if (!isAuthConfigured) {
    if (!isLocalAuthAllowed()) {
      return null;
    }
    try {
      let localToken: string | undefined;
      if (request) {
        localToken = parseCookieHeader(request.headers.get('cookie')).get(
          LOCAL_SESSION_COOKIE_NAME
        );
      } else {
        const cookieStore = cookies();
        localToken = cookieStore.get(LOCAL_SESSION_COOKIE_NAME)?.value;
      }
      const payload = await verifyLocalSessionToken(localToken);
      if (!payload) return null;
      const dbRow = getLocalProfileRow(payload.userId);
      return buildLocalFallbackSession(payload, dbRow);
    } catch {
      return null;
    }
  }

  try {
    let requestCookies: { name: string; value: string }[] = [];
    if (request) {
      const parsed = parseCookieHeader(request.headers.get('cookie'));
      requestCookies = Array.from(parsed.entries()).map(([name, value]) => ({
        name,
        value,
      }));
    } else {
      const cookieStore = cookies();
      requestCookies = cookieStore.getAll().map((c) => ({
        name: c.name,
        value: c.value,
      }));
    }

    const supabase = createServerClient(url, anonKey, {
      global: {
        fetch: createFetchWithTimeout(AUTH_CALL_TIMEOUT_MS),
      },
      cookies: {
        getAll() {
          return requestCookies;
        },
        setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
          if (request) return;
          try {
            const cookieStore = cookies();
            for (const { name, value, options } of cookiesToSet) {
              cookieStore.set(name, value, options);
            }
          } catch {
            // Read-only in Server Components; middleware handles cookie refresh.
          }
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

export interface ApiAuthResult {
  authorized: boolean;
  session: ServerAuthSession;
  errorResponse: NextResponse;
}

export async function requireApiUser(request: Request): Promise<ApiAuthResult> {
  const session = await getServerAuthSession(request);
  if (!session) {
    return {
      authorized: false,
      session: undefined as unknown as ServerAuthSession,
      errorResponse: NextResponse.json(
        { error: 'Unauthorized: Authentication required.', code: 'AUTH_REQUIRED' },
        { status: 401, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      ),
    };
  }
  if (!session.entitlements.hasModelAccess && !session.isAdmin) {
    return {
      authorized: false,
      session: undefined as unknown as ServerAuthSession,
      errorResponse: NextResponse.json(
        {
          error: 'Trial ended. Choose a Pro or Premium plan to restore model access.',
          code: 'TRIAL_EXPIRED',
        },
        { status: 403, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      ),
    };
  }
  return {
    authorized: true,
    session,
    errorResponse: undefined as unknown as NextResponse,
  };
}

export async function requireAdminApiUser(request: Request): Promise<ApiAuthResult> {
  const session = await getServerAuthSession(request);
  if (!session) {
    return {
      authorized: false,
      session: undefined as unknown as ServerAuthSession,
      errorResponse: NextResponse.json(
        { error: 'Unauthorized: Authentication required.', code: 'AUTH_REQUIRED' },
        { status: 401, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      ),
    };
  }
  if (!session.isAdmin || session.profile.role !== 'admin') {
    return {
      authorized: false,
      session: undefined as unknown as ServerAuthSession,
      errorResponse: NextResponse.json(
        { error: 'Forbidden: Admin access required.', code: 'ADMIN_REQUIRED' },
        { status: 403, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      ),
    };
  }
  return {
    authorized: true,
    session,
    errorResponse: undefined as unknown as NextResponse,
  };
}
