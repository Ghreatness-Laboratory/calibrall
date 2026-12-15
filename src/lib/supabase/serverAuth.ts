import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { createServerClient, type CookieOptions } from '@supabase/ssr';
import {
  LOCAL_SESSION_COOKIE_NAME,
  isLocalAuthAllowed,
  verifyLocalSessionToken,
} from '@/lib/auth/localSession';
import { getLocalProfileRow } from '@/lib/auth/localAuthDb';
import { getLocalDatabase } from '@/lib/supabase/client';
import {
  AUTH_CALL_TIMEOUT_MS,
  buildLocalFallbackSession,
  buildServerAuthSessionFromUserAndProfile,
  createFetchWithTimeout,
  evaluateDuePendingTierTransition,
  fetchOrProvisionProfile,
  getServerSupabaseConfig,
  isSupabaseUserConfirmed,
  withAuthTimeout,
  type ServerAuthSession,
} from './authCore';

export * from './authCore';

function parseCookieHeader(header: string | null): { name: string; value: string }[] {
  if (!header) return [];
  const out: { name: string; value: string }[] = [];
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const name = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    if (!name) continue;
    try {
      out.push({ name, value: decodeURIComponent(rawVal) });
    } catch {
      out.push({ name, value: rawVal });
    }
  }
  return out;
}

export async function getServerAuthSession(request?: Request): Promise<ServerAuthSession | null> {
  const cookieHeader = request?.headers.get('cookie') ?? null;
  const parsedRequestCookies = cookieHeader !== null ? parseCookieHeader(cookieHeader) : null;

  const getAllCookies = (): { name: string; value: string }[] => {
    if (parsedRequestCookies !== null) return parsedRequestCookies;
    try {
      const store = cookies();
      return store.getAll().map((c) => ({ name: c.name, value: c.value }));
    } catch {
      return [];
    }
  };

  const getCookieValue = (name: string): string | undefined => {
    const found = getAllCookies().find((c) => c.name === name);
    return found?.value;
  };

  const { url, anonKey, isAuthConfigured } = getServerSupabaseConfig();

  if (!isAuthConfigured) {
    if (!isLocalAuthAllowed()) return null;
    try {
      const localToken = getCookieValue(LOCAL_SESSION_COOKIE_NAME);
      const payload = await verifyLocalSessionToken(localToken);
      if (!payload) return null;

      let dbRow = getLocalProfileRow(payload.userId);
      if (dbRow) {
        const transition = evaluateDuePendingTierTransition({
          role: dbRow.role,
          tier: dbRow.tier,
          tierExpiresAt: dbRow.tier_expires_at,
          pendingTier: dbRow.pending_tier,
          pendingTierEffectiveAt: dbRow.pending_tier_effective_at,
        });
        if (transition.due && transition.nextTier) {
          const db = getLocalDatabase();
          if (db) {
            db.prepare(
              `UPDATE profiles
               SET tier = ?, pending_tier = NULL, pending_tier_effective_at = NULL
               WHERE id = ?`
            ).run(transition.nextTier, payload.userId);
            dbRow = getLocalProfileRow(payload.userId) || {
              ...dbRow,
              tier: transition.nextTier,
              pending_tier: null,
              pending_tier_effective_at: null,
            };
          }
        }
      }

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
          return getAllCookies();
        },
        setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
          if (parsedRequestCookies !== null) return;
          try {
            const store = cookies();
            cookiesToSet.forEach(({ name, value, options }) => {
              store.set(name, value, options);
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

export async function requireApiUser(
  request: Request
): Promise<
  | { authorized: true; session: ServerAuthSession }
  | { authorized: false; errorResponse: NextResponse }
> {
  const session = await getServerAuthSession(request);
  if (!session) {
    return {
      authorized: false,
      errorResponse: NextResponse.json(
        { error: 'Please sign in to continue.', code: 'AUTH_REQUIRED' },
        { status: 401, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      ),
    };
  }

  if (!session.entitlements.emailConfirmed) {
    return {
      authorized: false,
      errorResponse: NextResponse.json(
        { error: 'Please confirm your email address first.', code: 'EMAIL_UNCONFIRMED' },
        { status: 403, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      ),
    };
  }

  if (session.isExpired) {
    return {
      authorized: false,
      errorResponse: NextResponse.json(
        { error: 'Your trial or subscription has ended. Choose a plan to continue.', code: 'TRIAL_EXPIRED' },
        { status: 403, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      ),
    };
  }

  return { authorized: true, session };
}

export async function requireAdminApiUser(
  request: Request
): Promise<
  | { authorized: true; session: ServerAuthSession }
  | { authorized: false; errorResponse: NextResponse }
> {
  const auth = await requireApiUser(request);
  if (!auth.authorized) return auth;

  if (!auth.session.isAdmin) {
    return {
      authorized: false,
      errorResponse: NextResponse.json(
        { error: 'Administrator access required.', code: 'ADMIN_REQUIRED' },
        { status: 403, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      ),
    };
  }

  return auth;
}
