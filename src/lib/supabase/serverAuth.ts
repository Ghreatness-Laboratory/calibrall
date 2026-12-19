import { NextResponse } from 'next/server';
import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { getLocalDatabase, isProductionRuntime } from '@/lib/supabase/client';
import {
  LOCAL_SESSION_COOKIE_NAME,
  isLocalAuthAllowed,
  verifyLocalSessionToken,
} from '@/lib/auth/localSession';
import { getLocalProfileRow } from '@/lib/auth/localAuthDb';
import { MS_PER_DAY, TRIAL_TIER } from '@/lib/tiers';
import {
  AUTH_CALL_TIMEOUT_MS,
  countSupabaseAuthCookies,
  createFetchWithTimeout,
  withAuthTimeout,
} from '@/lib/supabase/authCore';

export type AccountRole = 'user' | 'admin';
export type AccountTier = 'free' | 'pro' | 'premium';
export type EntitlementStatus = 'admin' | 'paid' | 'trial' | 'expired' | 'unconfirmed';

export interface ServerProfileRecord {
  id: string;
  email: string;
  displayName: string | null;
  role: AccountRole;
  tier: AccountTier;
  storedTier?: AccountTier;
  tierExpiresAt: string | null;
  pendingTier?: 'pro' | 'premium' | null;
  pendingTierEffectiveAt?: string | null;
  cancelAtPeriodEnd?: boolean;
  renewalReminderSentAt?: string | null;
  trialStartedAt: string | null;
  trialEndsAt: string | null;
  trialReminder5dSentAt?: string | null;
  trialEndedEmailSentAt?: string | null;
  suspended: boolean;
  suspendedAt?: string | null;
  suspendedReason?: string | null;
  lastSignInAt?: string | null;
  emailConfirmed?: boolean;
  createdAt: string;
}

export interface EntitlementSummary {
  status: EntitlementStatus;
  hasModelAccess: boolean;
  effectiveTier: AccountTier;
  isExpired: boolean;
  trialStartedAt: string | null;
  trialEndsAt: string | null;
  trialDaysRemaining: number;
  emailConfirmed: boolean;
}

export interface ServerAuthSession {
  user: {
    id: string;
    email: string;
    email_confirmed_at?: string | null;
  };
  profile: ServerProfileRecord;
  effectiveTier: AccountTier;
  isExpired: boolean;
  isAdmin: boolean;
  entitlements: EntitlementSummary;
  source: 'supabase' | 'local';
}

export function getServerSupabaseConfig() {
  const url =
    process.env.SUPABASE_URL?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ||
    '';
  const anonKey =
    process.env.SUPABASE_ANON_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    '';
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';
  const hasUrl = Boolean(url && url.startsWith('https://') && !url.includes('your-project-id'));
  const isAuthConfigured = hasUrl && Boolean(anonKey);
  const isServiceConfigured = hasUrl && Boolean(serviceRoleKey);
  return {
    url,
    anonKey,
    serviceRoleKey,
    isAuthConfigured,
    isServiceConfigured,
    isConfigured: isAuthConfigured,
  };
}

let cachedServiceClient: SupabaseClient | null = null;
export function getSupabaseServiceClient(): SupabaseClient | null {
  const cfg = getServerSupabaseConfig();
  if (!cfg.isServiceConfigured) return null;
  if (!cachedServiceClient) {
    cachedServiceClient = createClient(cfg.url, cfg.serviceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
  }
  return cachedServiceClient;
}

export function normalizeRole(raw: unknown): AccountRole {
  return String(raw || '').trim().toLowerCase() === 'admin' ? 'admin' : 'user';
}

export function normalizeTier(raw: unknown): AccountTier {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'premium') return 'premium';
  if (s === 'pro') return 'pro';
  return 'free';
}

export function normalizePendingTier(raw: unknown): 'pro' | 'premium' | null {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'premium') return 'premium';
  if (s === 'pro') return 'pro';
  return null;
}

export function isSafeRedirectPath(raw: string | null | undefined, fallback: string = '/dashboard'): string {
  if (!raw || typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) {
    return fallback;
  }
  return trimmed;
}

export function isSupabaseUserConfirmed(user: any): boolean {
  if (!user) return false;
  return Boolean(user.email_confirmed_at || user.confirmed_at);
}

export function evaluateDuePendingTierTransition(
  input: {
    role?: unknown;
    tier: unknown;
    tierExpiresAt?: string | null;
    pendingTier?: unknown;
    pendingTierEffectiveAt?: string | null;
    cancelAtPeriodEnd?: boolean | number | null;
  },
  nowMs: number = Date.now()
): {
  due: boolean;
  nextTier: AccountTier | null;
  changed: boolean;
  effectiveTier: AccountTier;
  tier: AccountTier;
  pendingTier: 'pro' | 'premium' | null;
  pendingTierEffectiveAt: string | null;
  tierExpiresAt: string | null;
  cancelAtPeriodEnd: boolean;
} {
  const currentTier = normalizeTier(input.tier);
  const pendingTier = normalizePendingTier(input.pendingTier);
  const pendingAt = input.pendingTierEffectiveAt || null;
  const expiresAt = input.tierExpiresAt || null;
  const cancelAtEnd = Boolean(input.cancelAtPeriodEnd);

  if (pendingTier && pendingAt) {
    const dueMs = Date.parse(pendingAt);
    if (Number.isFinite(dueMs) && dueMs <= nowMs) {
      return {
        due: true,
        nextTier: pendingTier,
        changed: true,
        effectiveTier: pendingTier,
        tier: pendingTier,
        pendingTier: null,
        pendingTierEffectiveAt: null,
        tierExpiresAt: expiresAt,
        cancelAtPeriodEnd: cancelAtEnd,
      };
    }
  }

  return {
    due: false,
    nextTier: null,
    changed: false,
    effectiveTier: currentTier,
    tier: currentTier,
    pendingTier,
    pendingTierEffectiveAt: pendingAt,
    tierExpiresAt: expiresAt,
    cancelAtPeriodEnd: cancelAtEnd,
  };
}

export function getEntitlements(
  profile: Partial<ServerProfileRecord>,
  options?: { emailConfirmed?: boolean; nowMs?: number }
): EntitlementSummary {
  const nowMs = options?.nowMs ?? Date.now();
  const role = normalizeRole(profile.role);
  const emailConfirmed = options?.emailConfirmed !== false;
  const trialStartedAt = profile.trialStartedAt ?? null;
  const trialEndsAt = profile.trialEndsAt ?? null;

  if (role === 'admin') {
    return {
      status: 'admin',
      hasModelAccess: true,
      effectiveTier: 'premium',
      isExpired: false,
      trialStartedAt,
      trialEndsAt,
      trialDaysRemaining: 0,
      emailConfirmed: true,
    };
  }

  if (!emailConfirmed) {
    return {
      status: 'unconfirmed',
      hasModelAccess: false,
      effectiveTier: 'free',
      isExpired: false,
      trialStartedAt,
      trialEndsAt,
      trialDaysRemaining: 0,
      emailConfirmed: false,
    };
  }

  const storedTier = normalizeTier(profile.storedTier ?? profile.tier);
  const tierExpiresMs = profile.tierExpiresAt ? Date.parse(profile.tierExpiresAt) : NaN;
  const trialEndsMs = trialEndsAt ? Date.parse(trialEndsAt) : NaN;

  if ((storedTier === 'pro' || storedTier === 'premium') && Number.isFinite(tierExpiresMs) && tierExpiresMs > nowMs) {
    return {
      status: 'paid',
      hasModelAccess: true,
      effectiveTier: storedTier,
      isExpired: false,
      trialStartedAt,
      trialEndsAt,
      trialDaysRemaining: 0,
      emailConfirmed: true,
    };
  }

  if (Number.isFinite(trialEndsMs) && trialEndsMs > nowMs) {
    const remainingDays = Math.max(1, Math.ceil((trialEndsMs - nowMs) / MS_PER_DAY));
    return {
      status: 'trial',
      hasModelAccess: true,
      effectiveTier: TRIAL_TIER,
      isExpired: false,
      trialStartedAt,
      trialEndsAt,
      trialDaysRemaining: remainingDays,
      emailConfirmed: true,
    };
  }

  return {
    status: 'expired',
    hasModelAccess: false,
    effectiveTier: 'free',
    isExpired: true,
    trialStartedAt,
    trialEndsAt,
    trialDaysRemaining: 0,
    emailConfirmed: true,
  };
}

function mapRowToProfile(row: Record<string, any>): ServerProfileRecord {
  const tier = normalizeTier(row.tier);
  return {
    id: String(row.id),
    email: String(row.email || ''),
    displayName: row.display_name ? String(row.display_name) : null,
    role: normalizeRole(row.role),
    tier,
    storedTier: tier,
    tierExpiresAt: row.tier_expires_at ? String(row.tier_expires_at) : null,
    pendingTier: normalizePendingTier(row.pending_tier),
    pendingTierEffectiveAt: row.pending_tier_effective_at
      ? String(row.pending_tier_effective_at)
      : null,
    cancelAtPeriodEnd: Boolean(row.cancel_at_period_end),
    renewalReminderSentAt: row.renewal_reminder_sent_at
      ? String(row.renewal_reminder_sent_at)
      : null,
    trialStartedAt: row.trial_started_at ? String(row.trial_started_at) : null,
    trialEndsAt: row.trial_ends_at ? String(row.trial_ends_at) : null,
    trialReminder5dSentAt: row.trial_reminder_5d_sent_at
      ? String(row.trial_reminder_5d_sent_at)
      : null,
    trialEndedEmailSentAt: row.trial_ended_email_sent_at
      ? String(row.trial_ended_email_sent_at)
      : null,
    suspended: row.suspended === true || row.suspended === 1,
    suspendedAt: row.suspended_at ? String(row.suspended_at) : null,
    suspendedReason: row.suspended_reason ? String(row.suspended_reason) : null,
    lastSignInAt: row.last_sign_in_at ? String(row.last_sign_in_at) : null,
    createdAt: String(row.created_at || new Date().toISOString()),
  };
}

export async function fetchOrProvisionProfile(
  inputOrUserId: { userId: string; email: string; displayName?: string | null } | string,
  maybeEmail?: string,
  maybeDisplayName?: string | null
): Promise<ServerProfileRecord | null> {
  const input =
    typeof inputOrUserId === 'string'
      ? { userId: inputOrUserId, email: maybeEmail || '', displayName: maybeDisplayName ?? null }
      : inputOrUserId;
  const service = getSupabaseServiceClient();
  if (service) {
    const { data: existing } = await service
      .from('profiles')
      .select('*')
      .eq('id', input.userId)
      .maybeSingle();
    if (existing) {
      return mapRowToProfile(existing);
    }
    const nowIso = new Date().toISOString();
    const trialEndIso = new Date(Date.now() + 7 * MS_PER_DAY).toISOString();
    const { data: inserted } = await service
      .from('profiles')
      .insert({
        id: input.userId,
        email: input.email.trim().toLowerCase(),
        display_name: input.displayName || input.email.split('@')[0] || 'Member',
        role: 'user',
        tier: TRIAL_TIER,
        trial_started_at: nowIso,
        trial_ends_at: trialEndIso,
        created_at: nowIso,
      })
      .select('*')
      .maybeSingle();
    return inserted ? mapRowToProfile(inserted) : null;
  }

  if (!isProductionRuntime()) {
    const db = getLocalDatabase();
    if (db) {
      const existing = getLocalProfileRow(input.userId);
      if (existing) return mapRowToProfile(existing);
    }
  }
  return null;
}

function readCookieFromHeader(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() === name) {
      return decodeURIComponent(part.slice(eq + 1).trim());
    }
  }
  return null;
}

function parseAllCookiesFromHeader(
  header: string | null
): Array<{ name: string; value: string }> {
  if (!header) return [];
  const out: Array<{ name: string; value: string }> = [];
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    const name = part.slice(0, eq).trim();
    if (!name) continue;
    const rawVal = part.slice(eq + 1).trim();
    try {
      out.push({ name, value: decodeURIComponent(rawVal) });
    } catch {
      out.push({ name, value: rawVal });
    }
  }
  return out;
}

export async function getServerAuthSession(request?: Request): Promise<ServerAuthSession | null> {
  const allCookies = request
    ? parseAllCookiesFromHeader(request.headers.get('cookie'))
    : (() => {
        try {
          return cookies()
            .getAll()
            .map((c) => ({ name: c.name, value: c.value }));
        } catch {
          return [] as Array<{ name: string; value: string }>;
        }
      })();

  const sbChunkCount = countSupabaseAuthCookies(allCookies);
  const localCookie = allCookies.find((c) => c.name === LOCAL_SESSION_COOKIE_NAME)?.value ?? null;
  const { url, anonKey, isAuthConfigured } = getServerSupabaseConfig();

  if (isAuthConfigured && sbChunkCount > 0) {
    try {
      const supabase = createServerClient(url, anonKey, {
        global: {
          fetch: createFetchWithTimeout(AUTH_CALL_TIMEOUT_MS),
        },
        cookies: {
          getAll() {
            return allCookies;
          },
          setAll(_cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
            // Read-only inside Server Components / bare Request helpers; middleware handles refresh writes.
          },
        },
      });

      const userResult = await withAuthTimeout(supabase.auth.getUser(), AUTH_CALL_TIMEOUT_MS);
      if (userResult.timedOut) {
        console.info('[auth:server]', {
          hasSbCookie: true,
          sbChunkCount,
          hasLocalCookie: Boolean(localCookie),
          getUser: 'timeout',
        });
        return null;
      }

      const authErr = userResult.value.error;
      const authUser = userResult.value.data?.user;
      if (authErr || !authUser) {
        console.info('[auth:server]', {
          hasSbCookie: true,
          sbChunkCount,
          hasLocalCookie: Boolean(localCookie),
          getUser: 'error',
          errorStatus: (authErr as any)?.status ?? null,
          errorCode: (authErr as any)?.code ?? null,
        });
      } else {
        const displayName =
          (authUser.user_metadata?.display_name as string | undefined) ||
          (authUser.user_metadata?.full_name as string | undefined) ||
          (authUser.user_metadata?.name as string | undefined) ||
          null;
        const emailConfirmed = isSupabaseUserConfirmed(authUser);

        let profile: ServerProfileRecord | null = null;
        try {
          profile = await fetchOrProvisionProfile({
            userId: authUser.id,
            email: authUser.email || '',
            displayName,
          });
        } catch {
          profile = null;
        }

        if (!profile) {
          try {
            const { data: ownRow } = await supabase
              .from('profiles')
              .select('*')
              .eq('id', authUser.id)
              .maybeSingle();
            if (ownRow) {
              profile = mapRowToProfile(ownRow);
            }
          } catch {
            profile = null;
          }
        }

        if (!profile) {
          const createdAt = authUser.created_at || new Date().toISOString();
          const createdMs = Date.parse(createdAt);
          const safeBaseMs = Number.isFinite(createdMs) ? createdMs : Date.now();
          profile = {
            id: authUser.id,
            email: authUser.email || '',
            displayName: displayName || (authUser.email || '').split('@')[0] || 'Member',
            role: 'user',
            tier: TRIAL_TIER,
            storedTier: TRIAL_TIER,
            tierExpiresAt: null,
            trialStartedAt: new Date(safeBaseMs).toISOString(),
            trialEndsAt: new Date(safeBaseMs + 7 * MS_PER_DAY).toISOString(),
            suspended: false,
            emailConfirmed,
            createdAt,
          };
        }

        if (profile.suspended) {
          console.info('[auth:server]', {
            hasSbCookie: true,
            sbChunkCount,
            getUser: 'ok_suspended',
          });
          return null;
        }

        const entitlements = getEntitlements(profile, { emailConfirmed });
        console.info('[auth:server]', {
          hasSbCookie: true,
          sbChunkCount,
          source: 'supabase',
          getUser: 'ok',
        });
        return {
          user: {
            id: authUser.id,
            email: authUser.email || profile.email,
            email_confirmed_at: authUser.email_confirmed_at ?? null,
          },
          profile: {
            ...profile,
            tier: entitlements.effectiveTier,
            emailConfirmed,
          },
          effectiveTier: entitlements.effectiveTier,
          isExpired: entitlements.isExpired,
          isAdmin: profile.role === 'admin',
          entitlements,
          source: 'supabase',
        };
      }
    } catch (err: any) {
      console.info('[auth:server]', {
        hasSbCookie: true,
        sbChunkCount,
        getUser: 'exception',
        errorCode: err?.name || 'Error',
      });
    }
  }

  try {
    if (localCookie && isLocalAuthAllowed()) {
      const payload = await verifyLocalSessionToken(localCookie);
      if (payload) {
        const dbRow = getLocalProfileRow(payload.userId);
        const profile: ServerProfileRecord = dbRow
          ? mapRowToProfile(dbRow)
          : {
              id: payload.userId,
              email: payload.email,
              displayName: payload.displayName,
              role: normalizeRole(payload.role),
              tier: normalizeTier(payload.tier),
              storedTier: normalizeTier(payload.tier),
              tierExpiresAt: payload.tierExpiresAt,
              trialStartedAt: payload.trialStartedAt,
              trialEndsAt: payload.trialEndsAt,
              suspended: false,
              createdAt: payload.createdAt,
            };

        if (profile.suspended) return null;
        const entitlements = getEntitlements(profile, { emailConfirmed: true });
        return {
          user: { id: profile.id, email: profile.email, email_confirmed_at: profile.createdAt },
          profile,
          effectiveTier: entitlements.effectiveTier,
          isExpired: entitlements.isExpired,
          isAdmin: profile.role === 'admin',
          entitlements,
          source: 'local',
        };
      }
    }
  } catch {
    // ignore auth lookup errors
  }

  return null;
}

export type ApiAuthResult =
  | {
      authorized: true;
      ok: true;
      session: ServerAuthSession;
      errorResponse?: undefined;
      response?: undefined;
    }
  | {
      authorized: false;
      ok: false;
      session: null;
      errorResponse: NextResponse;
      response: NextResponse;
    };

export async function requireApiUser(request: Request): Promise<ApiAuthResult> {
  const session = await getServerAuthSession(request);
  if (!session) {
    const res = NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    return {
      authorized: false,
      ok: false,
      session: null,
      errorResponse: res,
      response: res,
    };
  }
  if (session.profile.suspended) {
    const res = NextResponse.json({ error: 'Account suspended.' }, { status: 403 });
    return {
      authorized: false,
      ok: false,
      session: null,
      errorResponse: res,
      response: res,
    };
  }
  return { authorized: true, ok: true, session };
}

export async function requireAdminApiUser(request: Request): Promise<ApiAuthResult> {
  const userCheck = await requireApiUser(request);
  if (!userCheck.authorized) return userCheck;
  if (!userCheck.session.isAdmin || userCheck.session.profile.role !== 'admin') {
    const res = NextResponse.json({ error: 'Admin access required.' }, { status: 403 });
    return {
      authorized: false,
      ok: false,
      session: null,
      errorResponse: res,
      response: res,
    };
  }
  return userCheck;
}
