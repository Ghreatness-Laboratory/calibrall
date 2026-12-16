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
  isSupabaseUserConfirmed,
  withAuthTimeout,
  type ServerAuthSession,
} from '@/lib/supabase/authCore';
import {
  LOCAL_SESSION_COOKIE_NAME,
  isLocalAuthAllowed,
  verifyLocalSessionToken,
} from '@/lib/auth/localSession';
import { getLocalProfileRow } from '@/lib/auth/localAuthDb';

export * from '@/lib/supabase/authCore';

function parseCookieHeaderValue(cookieHeader: string | null, targetName: string): string | undefined {
  if (!cookieHeader) return undefined;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const name = part.slice(0, eqIdx).trim();
    if (name === targetName) {
      const rawVal = part.slice(eqIdx + 1).trim();
      try {
        return decodeURIComponent(rawVal);
      } catch {
        return rawVal;
      }
    }
  }
  return undefined;
}

function parseAllCookieHeaderPairs(
  cookieHeader: string | null
): Array<{ name: string; value: string }> {
  if (!cookieHeader) return [];
  const pairs: Array<{ name: string; value: string }> = [];
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const name = part.slice(0, eqIdx).trim();
    const rawVal = part.slice(eqIdx + 1).trim();
    try {
      pairs.push({ name, value: decodeURIComponent(rawVal) });
    } catch {
      pairs.push({ name, value: rawVal });
    }
  }
  return pairs;
}

async function resolveCookieToken(
  request: Request | undefined,
  cookieName: string
): Promise<string | undefined> {
  const fromHeader = parseCookieHeaderValue(request?.headers?.get('cookie') ?? null, cookieName);
  if (fromHeader) return fromHeader;
  try {
    const store = await cookies();
    return store.get(cookieName)?.value;
  } catch {
    return undefined;
  }
}

async function resolveAllRequestCookies(
  request?: Request
): Promise<Array<{ name: string; value: string }>> {
  const fromHeader = parseAllCookieHeaderPairs(request?.headers?.get('cookie') ?? null);
  if (fromHeader.length > 0) return fromHeader;
  try {
    const store = await cookies();
    return store.getAll().map((c) => ({ name: c.name, value: c.value }));
  } catch {
    return [];
  }
}

export async function getServerAuthSession(
  request?: Request
): Promise<ServerAuthSession | null> {
  const { url, anonKey, isAuthConfigured } = getServerSupabaseConfig();

  if (!isAuthConfigured) {
    if (!isLocalAuthAllowed()) return null;
    try {
      const localToken = await resolveCookieToken(request, LOCAL_SESSION_COOKIE_NAME);
      if (!localToken) return null;
      const payload = await verifyLocalSessionToken(localToken);
      if (!payload) return null;

      let dbRow: Record<string, any> | null = null;
      try {
        dbRow = getLocalProfileRow(payload.userId);
      } catch {
        dbRow = null;
      }

      return buildLocalFallbackSession(payload, dbRow);
    } catch {
      return null;
    }
  }

  try {
    const authHeader = request?.headers?.get('authorization') || '';
    const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
    const allCookies = await resolveAllRequestCookies(request);

    const supabaseClient = createServerClient(url, anonKey, {
      global: {
        fetch: createFetchWithTimeout(AUTH_CALL_TIMEOUT_MS),
        ...(bearerMatch
          ? {
              headers: {
                Authorization: `Bearer ${bearerMatch[1].trim()}`,
              },
            }
          : {}),
      },
      cookies: {
        getAll() {
          return allCookies;
        },
        setAll(_cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
          // Server component / API read path: cookie refresh handled in middleware
        },
      },
    });

    const userRes = await withAuthTimeout(supabaseClient.auth.getUser(), AUTH_CALL_TIMEOUT_MS);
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

export interface AuthCheckResult {
  authorized: boolean;
  session?: ServerAuthSession;
  errorResponse?: NextResponse;
}

export async function requireApiUser(request: Request): Promise<AuthCheckResult> {
  const session = await getServerAuthSession(request);
  if (!session) {
    return {
      authorized: false,
      errorResponse: NextResponse.json(
        { error: 'Authentication required. Please log in.' },
        { status: 401, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      ),
    };
  }
  if (session.profile?.suspended) {
    return {
      authorized: false,
      errorResponse: NextResponse.json(
        { error: 'This account has been suspended.' },
        { status: 403, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      ),
    };
  }
  return { authorized: true, session };
}

export async function requireAdminApiUser(request: Request): Promise<AuthCheckResult> {
  const auth = await requireApiUser(request);
  if (!auth.authorized || !auth.session) {
    return auth;
  }
  if (!auth.session.isAdmin) {
    return {
      authorized: false,
      errorResponse: NextResponse.json(
        { error: 'Admin privileges required.' },
        { status: 403, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      ),
    };
  }
  return auth;
}
