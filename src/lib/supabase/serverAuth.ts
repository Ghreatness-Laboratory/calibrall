import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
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
  fetchOrProvisionProfile,
  getServerSupabaseConfig,
  isSupabaseUserConfirmed,
  withAuthTimeout,
  type ServerAuthSession,
} from './authCore';

export * from './authCore';

function parseCookieHeader(header: string | null): Array<{ name: string; value: string }> {
  if (!header) return [];
  return header
    .split(';')
    .map((part) => {
      const idx = part.indexOf('=');
      if (idx <= 0) return null;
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

export async function getServerAuthSession(request?: Request): Promise<ServerAuthSession | null> {
  const { url, anonKey, isAuthConfigured } = getServerSupabaseConfig();

  const readCookies = (): Array<{ name: string; value: string }> => {
    if (request) {
      return parseCookieHeader(request.headers.get('cookie'));
    }
    try {
      const store = cookies();
      return store.getAll().map((c) => ({ name: c.name, value: c.value }));
    } catch {
      return [];
    }
  };

  if (!isAuthConfigured) {
    if (!isLocalAuthAllowed()) {
      return null;
    }
    try {
      const allCookies = readCookies();
      const localToken = allCookies.find((c) => c.name === LOCAL_SESSION_COOKIE_NAME)?.value;
      const payload = await verifyLocalSessionToken(localToken);
      if (!payload) {
        return null;
      }
      const dbRow = getLocalProfileRow(payload.userId);
      return buildLocalFallbackSession(payload, dbRow);
    } catch {
      return null;
    }
  }

  try {
    const cookieStore = !request ? cookies() : null;
    const reqCookies = request ? parseCookieHeader(request.headers.get('cookie')) : null;

    const supabase = createServerClient(url, anonKey, {
      global: {
        fetch: createFetchWithTimeout(AUTH_CALL_TIMEOUT_MS),
      },
      cookies: {
        getAll() {
          if (reqCookies) return reqCookies;
          try {
            return cookieStore?.getAll() || [];
          } catch {
            return [];
          }
        },
        setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
          if (!cookieStore) return;
          try {
            cookiesToSet.forEach(({ name, value, options }) => {
              cookieStore.set(name, value, options);
            });
          } catch {
            // Read-only inside Server Component render; middleware handles refresh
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
        {
          error: 'Unauthorized: Authentication required.',
          code: 'AUTH_REQUIRED',
        },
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
        {
          error: 'Unauthorized: Authentication required.',
          code: 'AUTH_REQUIRED',
        },
        { status: 401, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      ),
    };
  }
  if (!session.isAdmin) {
    return {
      authorized: false,
      errorResponse: NextResponse.json(
        {
          error: 'Forbidden: Admin access required.',
          code: 'ADMIN_REQUIRED',
        },
        { status: 403, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      ),
    };
  }
  return { authorized: true, session };
}
