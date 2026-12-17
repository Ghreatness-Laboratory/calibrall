import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import {
  AUTH_CALL_TIMEOUT_MS,
  buildLocalFallbackSession,
  buildServerAuthSessionFromUserAndProfile,
  createFetchWithTimeout,
  fetchOrProvisionProfile,
  getServerSupabaseConfig,
  isSupabaseUserConfirmed,
  withAuthTimeout,
  type ServerAuthSession,
} from './authCore';
import {
  LOCAL_SESSION_COOKIE_NAME,
  isLocalAuthAllowed,
  verifyLocalSessionToken,
} from '@/lib/auth/localSession';
import { getLocalProfileRow } from '@/lib/auth/localAuthDb';

export * from './authCore';

function parseCookieHeader(cookieHeader: string | null): Map<string, string> {
  const map = new Map<string, string>();
  if (!cookieHeader) return map;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const name = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    if (!name) continue;
    try {
      map.set(name, decodeURIComponent(rawVal));
    } catch {
      map.set(name, rawVal);
    }
  }
  return map;
}

export async function getServerAuthSession(
  request?: Request
): Promise<ServerAuthSession | null> {
  const { url, anonKey, isAuthConfigured } = getServerSupabaseConfig();

  let cookieMap: Map<string, string> | null = null;
  let cookieStore: ReturnType<typeof cookies> | null = null;

  if (request) {
    cookieMap = parseCookieHeader(request.headers.get('cookie'));
  } else {
    try {
      cookieStore = cookies();
    } catch {
      cookieStore = null;
    }
  }

  const readCookie = (name: string): string | undefined => {
    if (cookieMap) return cookieMap.get(name);
    if (cookieStore) return cookieStore.get(name)?.value;
    return undefined;
  };

  if (!isAuthConfigured) {
    if (!isLocalAuthAllowed()) {
      return null;
    }
    try {
      const token = readCookie(LOCAL_SESSION_COOKIE_NAME);
      const payload = await verifyLocalSessionToken(token);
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
          if (cookieMap) {
            return Array.from(cookieMap.entries()).map(([name, value]) => ({ name, value }));
          }
          if (cookieStore) {
            return cookieStore.getAll();
          }
          return [];
        },
        setAll() {
          // Server Components & read-only API checks do not mutate response cookies here;
          // middleware handles cookie refresh.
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
  session?: ServerAuthSession;
  errorResponse?: NextResponse;
}

export async function requireApiUser(request?: Request): Promise<ApiAuthResult> {
  const session = await getServerAuthSession(request);
  if (!session) {
    return {
      authorized: false,
      errorResponse: NextResponse.json(
        { error: 'Unauthorized: Sign in required.', code: 'AUTH_REQUIRED' },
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
      errorResponse: NextResponse.json(
        { error: 'Unauthorized: Sign in required.', code: 'AUTH_REQUIRED' },
        { status: 401, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      ),
    };
  }
  if (!session.isAdmin && session.profile.role !== 'admin') {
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
