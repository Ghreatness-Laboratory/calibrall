import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { createServerClient, type CookieOptions } from '@supabase/ssr';
import {
  LOCAL_SESSION_COOKIE_NAME,
  isLocalAuthAllowed,
  verifyLocalSessionToken,
} from '@/lib/auth/localSession';
import { getLocalProfileRow } from '@/lib/auth/localAuthDb';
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
  type EffectiveEntitlements,
  type EntitlementStatus,
  type ServerAuthSession,
  type ServerProfileRecord,
} from './authCore';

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
  type EffectiveEntitlements,
  type EntitlementStatus,
  type ServerAuthSession,
  type ServerProfileRecord,
};

function parseCookieHeader(header: string | null): Map<string, string> {
  const map = new Map<string, string>();
  if (!header) return map;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const name = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    try {
      map.set(name, decodeURIComponent(rawVal));
    } catch {
      map.set(name, rawVal);
    }
  }
  return map;
}

export async function getServerAuthSession(request?: Request): Promise<ServerAuthSession | null> {
  const { url, anonKey, isAuthConfigured } = getServerSupabaseConfig();

  if (!isAuthConfigured) {
    if (!isLocalAuthAllowed()) return null;
    try {
      let token: string | undefined;
      if (request) {
        token = parseCookieHeader(request.headers.get('cookie')).get(LOCAL_SESSION_COOKIE_NAME);
      } else {
        const cookieStore = cookies();
        token = cookieStore.get(LOCAL_SESSION_COOKIE_NAME)?.value;
      }
      const payload = await verifyLocalSessionToken(token);
      if (!payload) return null;
      const dbRow = getLocalProfileRow(payload.userId);
      return buildLocalFallbackSession(payload, dbRow);
    } catch {
      return null;
    }
  }

  try {
    const reqCookies = request ? parseCookieHeader(request.headers.get('cookie')) : null;
    const cookieStore = request ? null : cookies();

    const supabase = createServerClient(url, anonKey, {
      global: {
        fetch: createFetchWithTimeout(AUTH_CALL_TIMEOUT_MS),
      },
      cookies: {
        getAll() {
          if (reqCookies) {
            return Array.from(reqCookies.entries()).map(([name, value]) => ({ name, value }));
          }
          return cookieStore ? cookieStore.getAll() : [];
        },
        setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
          if (!cookieStore) return;
          for (const { name, value, options } of cookiesToSet) {
            try {
              cookieStore.set(name, value, options);
            } catch {
              // ignore cookie mutation in Server Component render context
            }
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
      fetchOrProvisionProfile(user.id, user.email || '', fallbackName, isSupabaseUserConfirmed(user)),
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
  errorResponse?: NextResponse;
}

export async function requireApiUser(request?: Request): Promise<ApiAuthResult> {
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
  return { authorized: true, session };
}

export async function requireAdminApiUser(request?: Request): Promise<ApiAuthResult> {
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
  if (!session.isAdmin || session.profile.role !== 'admin' || session.profile.suspended) {
    return {
      authorized: false,
      session,
      errorResponse: NextResponse.json(
        { error: 'Forbidden: Admin access required.', code: 'ADMIN_REQUIRED' },
        { status: 403, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      ),
    };
  }
  return { authorized: true, session };
}
