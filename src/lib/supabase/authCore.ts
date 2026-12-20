import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient, type CookieOptions } from '@supabase/ssr';
import {
  LOCAL_SESSION_COOKIE_NAME,
  isLocalAuthAllowed,
  verifyLocalSessionToken,
} from '@/lib/auth/localSession';

export const DEFAULT_TRIAL_DAYS = 7;

export type AuthCookieLike = { name: string; value?: string };

export function countSupabaseAuthCookies(cookies: AuthCookieLike[]): number {
  if (!Array.isArray(cookies)) return 0;
  let count = 0;
  for (const c of cookies) {
    const name = String(c?.name || '');
    if (name.startsWith('sb-') && name.includes('-auth-token')) {
      count += 1;
    }
  }
  return count;
}

export function hasAuthCookieInList(cookies: AuthCookieLike[]): boolean {
  if (!Array.isArray(cookies)) return false;
  const allowLocal = isLocalAuthAllowed();
  for (const c of cookies) {
    const name = String(c?.name || '');
    const hasValue = c?.value === undefined ? true : c.value.length > 0;
    if (!hasValue) continue;
    if (name.startsWith('sb-') && name.includes('-auth-token')) {
      return true;
    }
    if (allowLocal && name === LOCAL_SESSION_COOKIE_NAME) {
      return true;
    }
  }
  return false;
}

export function buildInitialTrialAssignment(
  nowMs: number = Date.now(),
  trialDays: number = DEFAULT_TRIAL_DAYS
): {
  trialStartedAt: string;
  trialEndsAt: string;
} {
  const started = new Date(nowMs);
  const ends = new Date(nowMs + trialDays * 24 * 60 * 60 * 1000);
  return {
    trialStartedAt: started.toISOString(),
    trialEndsAt: ends.toISOString(),
  };
}

export interface MiddlewareAuthUser {
  id: string;
  email: string;
  emailConfirmed: boolean;
  role: 'user' | 'admin';
  tier: 'free' | 'pro' | 'premium';
  trialStartedAt: string | null;
  trialEndsAt: string | null;
  tierExpiresAt: string | null;
}

export interface MiddlewareAuthSessionResult {
  user: MiddlewareAuthUser | null;
  authSource: 'supabase' | 'local' | null;
  isConfigured: boolean;
  response: NextResponse;
}

function getEdgeSupabaseConfig(): { url: string; anonKey: string; isConfigured: boolean } {
  const url = (
    process.env.SUPABASE_URL?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ||
    ''
  );
  const anonKey = (
    process.env.SUPABASE_ANON_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    ''
  );
  const hasUrl = Boolean(url && url.startsWith('https://') && !url.includes('your-project-id'));
  return {
    url,
    anonKey,
    isConfigured: hasUrl && Boolean(anonKey),
  };
}

function isEdgeSupabaseUserConfirmed(user: {
  email_confirmed_at?: string | null;
  confirmed_at?: string | null;
  app_metadata?: Record<string, any>;
}): boolean {
  if (user.email_confirmed_at || user.confirmed_at) return true;
  return String(user.app_metadata?.provider || '').toLowerCase() === 'google';
}

export interface MiddlewareResponseHolder {
  response: NextResponse;
}

function isMiddlewareResponseHolder(
  target: NextResponse | MiddlewareResponseHolder | undefined
): target is MiddlewareResponseHolder {
  return (
    target != null &&
    typeof target === 'object' &&
    'response' in target &&
    !(target instanceof NextResponse)
  );
}

export async function getMiddlewareAuthSession(
  request: NextRequest,
  responseTarget?: NextResponse | MiddlewareResponseHolder
): Promise<MiddlewareAuthSessionResult> {
  let holder: MiddlewareResponseHolder | null = null;
  let response: NextResponse;
  if (isMiddlewareResponseHolder(responseTarget)) {
    holder = responseTarget;
    response = responseTarget.response;
  } else {
    response =
      responseTarget ??
      NextResponse.next({
        request,
      });
  }

  const cfg = getEdgeSupabaseConfig();
  if (cfg.isConfigured) {
    try {
      const sb = createServerClient(cfg.url, cfg.anonKey, {
        cookies: {
          getAll() {
            return request.cookies.getAll();
          },
          setAll(
            cookiesToSet: Array<{ name: string; value: string; options: CookieOptions }>
          ) {
            for (const { name, value } of cookiesToSet) {
              try {
                request.cookies.set(name, value);
              } catch {
                // ignore read-only request cookie mutations
              }
            }
            if (holder || !responseTarget) {
              response = NextResponse.next({
                request,
              });
              if (holder) {
                holder.response = response;
              }
            }
            for (const { name, value, options } of cookiesToSet) {
              response.cookies.set(name, value, options);
            }
          },
        },
      });

      const { data, error } = await sb.auth.getUser();
      if (!error && data?.user) {
        const metaRole = String(data.user.app_metadata?.role || '')
          .trim()
          .toLowerCase();
        const metaTier = String(data.user.app_metadata?.tier || '')
          .trim()
          .toLowerCase();
        const tier: 'free' | 'pro' | 'premium' =
          metaTier === 'premium' ? 'premium' : metaTier === 'pro' ? 'pro' : 'free';

        return {
          user: {
            id: data.user.id,
            email: data.user.email || '',
            emailConfirmed: isEdgeSupabaseUserConfirmed(data.user),
            role: metaRole === 'admin' ? 'admin' : 'user',
            tier,
            trialStartedAt: null,
            trialEndsAt: null,
            tierExpiresAt: null,
          },
          authSource: 'supabase',
          isConfigured: true,
          response,
        };
      }
    } catch {
      // fall through to local session check when allowed
    }
  }

  if (isLocalAuthAllowed() && process.env.VERCEL !== '1' && process.env.VERCEL_ENV !== 'production') {
    const token = request.cookies.get(LOCAL_SESSION_COOKIE_NAME)?.value;
    if (token) {
      const payload = await verifyLocalSessionToken(token);
      if (payload) {
        return {
          user: {
            id: payload.userId,
            email: payload.email,
            emailConfirmed: true,
            role: payload.role,
            tier: payload.tier,
            trialStartedAt: payload.trialStartedAt,
            trialEndsAt: payload.trialEndsAt,
            tierExpiresAt: payload.tierExpiresAt,
          },
          authSource: 'local',
          isConfigured: cfg.isConfigured,
          response,
        };
      }
    }
  }

  return {
    user: null,
    authSource: null,
    isConfigured: cfg.isConfigured,
    response,
  };
}

