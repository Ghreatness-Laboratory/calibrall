import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { createServerClient, type CookieOptions } from '@supabase/ssr';
import {
  AUTH_CALL_TIMEOUT_MS,
  buildLocalFallbackSession,
  buildServerAuthSessionFromUserAndProfile,
  createFetchWithTimeout,
  fetchOrProvisionProfile,
  getServerSupabaseConfig,
  hasAuthCookieInList,
  isSupabaseUserConfirmed,
  withAuthTimeout,
  type ServerAuthSession,
} from './authCore';
import { LOCAL_SESSION_COOKIE_NAME, isLocalAuthAllowed, verifyLocalSessionToken } from '@/lib/auth/localSession';
import { getLocalProfileRow } from '@/lib/auth/localAuthDb';

export * from './authCore';

export async function getServerAuthSession(_request?: Request): Promise<ServerAuthSession | null> {
  const { url, anonKey, isAuthConfigured } = getServerSupabaseConfig();

  let cookieStore: ReturnType<typeof cookies>;
  try {
    cookieStore = cookies();
  } catch {
    return null;
  }
  const allCookies = cookieStore.getAll();
  if (!hasAuthCookieInList(allCookies)) {
    return null;
  }

  if (!isAuthConfigured) {
    if (!isLocalAuthAllowed()) {
      return null;
    }
    try {
      const localToken = cookieStore.get(LOCAL_SESSION_COOKIE_NAME)?.value;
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
          return cookieStore.getAll();
        },
        setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
          try {
            cookiesToSet.forEach(({ name, value, options }) => {
              cookieStore.set(name, value, options);
            });
          } catch {
            // Ignored inside Server Components where cookies are read-only
          }
        },
      },
    });

    const userResult = await withAuthTimeout(supabase.auth.getUser(), AUTH_CALL_TIMEOUT_MS);
    if (userResult.timedOut || userResult.value.error || !userResult.value.data?.user) {
      return null;
    }

    const user = userResult.value.data.user;
    const fallbackName =
      (user.user_metadata?.display_name as string | undefined) ||
      (user.user_metadata?.full_name as string | undefined) ||
      (user.user_metadata?.name as string | undefined) ||
      null;

    const profileResult = await withAuthTimeout(
      fetchOrProvisionProfile(
        user.id,
        user.email || '',
        fallbackName,
        isSupabaseUserConfirmed(user)
      ),
      AUTH_CALL_TIMEOUT_MS
    );

    if (profileResult.timedOut || !profileResult.value || profileResult.value.suspended) {
      return null;
    }

    return buildServerAuthSessionFromUserAndProfile(user, profileResult.value);
  } catch {
    return null;
  }
}

export interface ApiAuthResult {
  authorized: boolean;
  session?: ServerAuthSession;
  errorResponse?: NextResponse;
}

export async function requireApiUser(request?: Request): Promise<ApiAuthResult> {
  const session = await getServerAuthSession(request);
  if (!session) {
    return {
      authorized: false,
      errorResponse: NextResponse.json(
        { error: 'Unauthorized: Authentication required.', code: 'AUTH_REQUIRED' },
        { status: 401, headers: { 'Cache-Control': 'private, no-store, max-age=0' } }
      ),
    };
  }
  return { authorized: true, session };
}

export async function requireAdminApiUser(request?: Request): Promise<ApiAuthResult> {
  const auth = await requireApiUser(request);
  if (!auth.authorized || !auth.session) return auth;

  if (!auth.session.isAdmin || auth.session.profile.role !== 'admin' || auth.session.profile.suspended) {
    return {
      authorized: false,
      errorResponse: NextResponse.json(
        { error: 'Forbidden: Admin access required.', code: 'ADMIN_REQUIRED' },
        { status: 403, headers: { 'Cache-Control': 'private, no-store, max-age=0' } }
      ),
    };
  }
  return auth;
}
