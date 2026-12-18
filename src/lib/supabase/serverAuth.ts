import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { MS_PER_DAY, TRIAL_DAYS, TRIAL_TIER } from '@/lib/tiers';
import {
  LOCAL_SESSION_COOKIE_NAME,
  isLocalAuthAllowed,
  verifyLocalSessionToken,
} from '@/lib/auth/localSession';
import {
  getLocalProfileRow,
  provisionInitialLocalProfile,
} from '@/lib/auth/localAuthDb';
import {
  getLocalDatabase,
  isProductionRuntime,
  supabase as sharedClient,
  type FlexibleSupabaseClient,
} from '@/lib/supabase/client';
import { buildInitialTrialAssignment } from '@/lib/supabase/authCore';

export type AccountRole = 'user' | 'admin';
export type AccountTier = 'free' | 'pro' | 'premium';
export type EntitlementStatus = 'admin' | 'paid' | 'trial' | 'expired';

export interface ServerProfileRecord {
  id: string;
  email: string;
  displayName: string | null;
  role: AccountRole;
  tier: AccountTier;
  storedTier: AccountTier;
  tierExpiresAt: string | null;
  pendingTier: 'pro' | 'premium' | null;
  pendingTierEffectiveAt: string | null;
  cancelAtPeriodEnd: boolean;
  renewalReminderSentAt?: string | null;
  trialStartedAt: string | null;
  trialEndsAt: string | null;
  trialReminder5dSentAt?: string | null;
  trialEndedEmailSentAt?: string | null;
  suspended: boolean;
  suspendedAt?: string | null;
  suspendedReason?: string | null;
  lastSignInAt?: string | null;
  createdAt: string;
}

export interface ServerEntitlements {
  status: EntitlementStatus;
  effectiveTier: AccountTier;
  hasModelAccess: boolean;
  isExpired: boolean;
  isAdmin: boolean;
  trialStartedAt: string | null;
  trialEndsAt: string | null;
  trialDaysRemaining: number;
  emailConfirmed: boolean;
}

export interface ServerAuthSession {
  user: {
    id: string;
    email: string;
  };
  profile: ServerProfileRecord;
  effectiveTier: AccountTier;
  isExpired: boolean;
  isAdmin: boolean;
  entitlements: ServerEntitlements;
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

export function isSafeRedirectPath(raw: unknown, fallback: string = '/fixtures'): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed || !trimmed.startsWith('/') || trimmed.startsWith('//')) return fallback;
  return trimmed;
}

export function isSupabaseUserConfirmed(
  user: {
    email_confirmed_at?: string | null;
    confirmed_at?: string | null;
  } | null | undefined
): boolean {
  if (!user) return false;
  return Boolean(user.email_confirmed_at || user.confirmed_at);
}

export function getServerSupabaseConfig(): {
  url: string;
  anonKey: string;
  serviceRoleKey: string;
  isAuthConfigured: boolean;
} {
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
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';
  const hasUrl = Boolean(url && url.startsWith('https://') && !url.includes('your-project-id'));
  const isAuthConfigured = Boolean(hasUrl && anonKey);
  return { url, anonKey, serviceRoleKey, isAuthConfigured };
}

let cachedServiceClient: FlexibleSupabaseClient | null = null;

export function getSupabaseServiceClient(): FlexibleSupabaseClient | null {
  const { url, serviceRoleKey } = getServerSupabaseConfig();
  if (url && url.startsWith('https://') && !url.includes('your-project-id') && serviceRoleKey) {
    if (!cachedServiceClient) {
      cachedServiceClient = createClient(url, serviceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      }) as unknown as FlexibleSupabaseClient;
    }
    return cachedServiceClient;
  }
  if (!isProductionRuntime() && typeof window === 'undefined') {
    return sharedClient;
  }
  return null;
}

export function evaluateDuePendingTierTransition(
  input: {
    role?: AccountRole | string | null;
    tier: AccountTier | string | null;
    tierExpiresAt: string | null;
    pendingTier: 'pro' | 'premium' | string | null;
    pendingTierEffectiveAt: string | null;
    nowMs?: number;
  },
  nowMsArg?: number
): {
  due: boolean;
  shouldApply: boolean;
  nextTier: AccountTier;
  nextPendingTier: 'pro' | 'premium' | null;
  nextPendingTierEffectiveAt: string | null;
} {
  const nowMs = nowMsArg ?? input.nowMs ?? Date.now();
  const baseTier = normalizeTier(input.tier);
  const normalizedPending = normalizePendingTier(input.pendingTier);
  if (!normalizedPending || !input.pendingTierEffectiveAt) {
    return {
      due: false,
      shouldApply: false,
      nextTier: baseTier,
      nextPendingTier: normalizedPending,
      nextPendingTierEffectiveAt: input.pendingTierEffectiveAt,
    };
  }
  const effMs = Date.parse(input.pendingTierEffectiveAt);
  if (Number.isFinite(effMs) && effMs <= nowMs) {
    return {
      due: true,
      shouldApply: true,
      nextTier: normalizedPending,
      nextPendingTier: null,
      nextPendingTierEffectiveAt: null,
    };
  }
  return {
    due: false,
    shouldApply: false,
    nextTier: baseTier,
    nextPendingTier: normalizedPending,
    nextPendingTierEffectiveAt: input.pendingTierEffectiveAt,
  };
}

export function getEntitlements(input: {
  role: AccountRole;
  tier: AccountTier;
  tierExpiresAt: string | null;
  trialStartedAt: string | null;
  trialEndsAt: string | null;
  emailConfirmed?: boolean;
  nowMs?: number;
}): ServerEntitlements {
  const nowMs = input.nowMs ?? Date.now();
  const role = normalizeRole(input.role);
  const storedTier = normalizeTier(input.tier);
  const emailConfirmed = input.emailConfirmed ?? true;

  if (role === 'admin') {
    return {
      status: 'admin',
      effectiveTier: 'premium',
      hasModelAccess: true,
      isExpired: false,
      isAdmin: true,
      trialStartedAt: input.trialStartedAt,
      trialEndsAt: input.trialEndsAt,
      trialDaysRemaining: 0,
      emailConfirmed: true,
    };
  }

  const paidExpMs = input.tierExpiresAt ? Date.parse(input.tierExpiresAt) : NaN;
  if (storedTier !== 'free' && Number.isFinite(paidExpMs) && paidExpMs > nowMs) {
    return {
      status: 'paid',
      effectiveTier: storedTier,
      hasModelAccess: true,
      isExpired: false,
      isAdmin: false,
      trialStartedAt: input.trialStartedAt,
      trialEndsAt: input.trialEndsAt,
      trialDaysRemaining: 0,
      emailConfirmed,
    };
  }

  const trialEndMs = input.trialEndsAt ? Date.parse(input.trialEndsAt) : NaN;
  if (Number.isFinite(trialEndMs) && trialEndMs > nowMs) {
    const daysRemaining = Math.max(1, Math.min(TRIAL_DAYS, Math.ceil((trialEndMs - nowMs) / MS_PER_DAY)));
    return {
      status: 'trial',
      effectiveTier: TRIAL_TIER,
      hasModelAccess: emailConfirmed,
      isExpired: false,
      isAdmin: false,
      trialStartedAt: input.trialStartedAt,
      trialEndsAt: input.trialEndsAt,
      trialDaysRemaining: daysRemaining,
      emailConfirmed,
    };
  }

  return {
    status: 'expired',
    effectiveTier: 'free',
    hasModelAccess: false,
    isExpired: true,
    isAdmin: false,
    trialStartedAt: input.trialStartedAt,
    trialEndsAt: input.trialEndsAt,
    trialDaysRemaining: 0,
    emailConfirmed,
  };
}

function mapRawProfileRow(row: Record<string, any>): ServerProfileRecord {
  const role = normalizeRole(row.role);
  const storedTier = normalizeTier(row.tier);
  return {
    id: String(row.id),
    email: String(row.email || ''),
    displayName: row.display_name ? String(row.display_name) : null,
    role,
    tier: storedTier,
    storedTier,
    tierExpiresAt: row.tier_expires_at ? String(row.tier_expires_at) : null,
    pendingTier: normalizePendingTier(row.pending_tier),
    pendingTierEffectiveAt: row.pending_tier_effective_at
      ? String(row.pending_tier_effective_at)
      : null,
    cancelAtPeriodEnd: Boolean(row.cancel_at_period_end === 1 || row.cancel_at_period_end === true),
    renewalReminderSentAt: row.renewal_reminder_sent_at ? String(row.renewal_reminder_sent_at) : null,
    trialStartedAt: row.trial_started_at ? String(row.trial_started_at) : null,
    trialEndsAt: row.trial_ends_at ? String(row.trial_ends_at) : null,
    trialReminder5dSentAt: row.trial_reminder_5d_sent_at ? String(row.trial_reminder_5d_sent_at) : null,
    trialEndedEmailSentAt: row.trial_ended_email_sent_at ? String(row.trial_ended_email_sent_at) : null,
    suspended: Boolean(row.suspended === 1 || row.suspended === true),
    suspendedAt: row.suspended_at ? String(row.suspended_at) : null,
    suspendedReason: row.suspended_reason ? String(row.suspended_reason) : null,
    lastSignInAt: row.last_sign_in_at ? String(row.last_sign_in_at) : null,
    createdAt: String(row.created_at || new Date().toISOString()),
  };
}

export async function fetchOrProvisionProfile(
  userId: string,
  email: string,
  fallbackDisplayName?: string | null,
  _emailConfirmed: boolean = true
): Promise<ServerProfileRecord> {
  const { isAuthConfigured } = getServerSupabaseConfig();
  if (!isAuthConfigured) {
    const db = getLocalDatabase();
    if (db) {
      const row = provisionInitialLocalProfile(db, {
        userId,
        email,
        displayName: fallbackDisplayName,
      });
      return mapRawProfileRow(row);
    }
  }

  const serviceClient = getSupabaseServiceClient();
  if (serviceClient) {
    const { data: existing } = await serviceClient
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle();

    if (existing) {
      return mapRawProfileRow(existing);
    }

    const trial = buildInitialTrialAssignment();
    const nowIso = new Date().toISOString();
    const insertRow = {
      id: userId,
      email: email.trim().toLowerCase(),
      display_name: fallbackDisplayName?.trim() || email.split('@')[0] || 'Member',
      role: 'user',
      tier: TRIAL_TIER,
      trial_started_at: trial.trialStartedAt,
      trial_ends_at: trial.trialEndsAt,
      last_sign_in_at: nowIso,
      created_at: nowIso,
    };

    const { data: created } = await serviceClient
      .from('profiles')
      .upsert(insertRow, { onConflict: 'id' })
      .select('*')
      .maybeSingle();

    if (created) {
      return mapRawProfileRow(created);
    }
  }

  const trial = buildInitialTrialAssignment();
  return {
    id: userId,
    email,
    displayName: fallbackDisplayName || null,
    role: 'user',
    tier: TRIAL_TIER,
    storedTier: TRIAL_TIER,
    tierExpiresAt: null,
    pendingTier: null,
    pendingTierEffectiveAt: null,
    cancelAtPeriodEnd: false,
    trialStartedAt: trial.trialStartedAt,
    trialEndsAt: trial.trialEndsAt,
    suspended: false,
    createdAt: new Date().toISOString(),
  };
}

function parseCookieHeader(header: string | null): Map<string, string> {
  const map = new Map<string, string>();
  if (!header) return map;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const name = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (name) {
      try {
        map.set(name, decodeURIComponent(val));
      } catch {
        map.set(name, val);
      }
    }
  }
  return map;
}

export async function getServerAuthSession(request?: Request): Promise<ServerAuthSession | null> {
  const { url, anonKey, isAuthConfigured } = getServerSupabaseConfig();

  if (isAuthConfigured) {
    try {
      const reqCookies = request ? parseCookieHeader(request.headers.get('cookie')) : null;
      const cookieStore = request ? null : cookies();
      const supabase = createServerClient(url, anonKey, {
        cookies: {
          getAll() {
            if (reqCookies) {
              return Array.from(reqCookies.entries()).map(([name, value]) => ({ name, value }));
            }
            return cookieStore ? cookieStore.getAll() : [];
          },
          setAll(_cookiesToSet: Array<{ name: string; value: string; options: CookieOptions }>) {
            // read-only inside server components / request checks
          },
        },
      });
      const { data } = await supabase.auth.getUser();
      const authUser = data?.user;
      if (!authUser?.id) return null;

      const emailConfirmed =
        isSupabaseUserConfirmed(authUser) ||
        String(authUser.app_metadata?.provider || '').toLowerCase() === 'google';

      const profile = await fetchOrProvisionProfile(
        authUser.id,
        authUser.email || '',
        (authUser.user_metadata?.display_name as string | undefined) ||
          (authUser.user_metadata?.full_name as string | undefined) ||
          null,
        emailConfirmed
      );
      if (profile.suspended) return null;

      const entitlements = getEntitlements({
        role: profile.role,
        tier: profile.tier,
        tierExpiresAt: profile.tierExpiresAt,
        trialStartedAt: profile.trialStartedAt,
        trialEndsAt: profile.trialEndsAt,
        emailConfirmed,
      });

      return {
        user: { id: profile.id, email: profile.email },
        profile,
        effectiveTier: entitlements.effectiveTier,
        isExpired: entitlements.isExpired,
        isAdmin: entitlements.isAdmin,
        entitlements,
      };
    } catch {
      return null;
    }
  }

  // Local SQLite session fallback when Supabase Auth is not configured
  if (!isLocalAuthAllowed()) return null;

  let localCookieValue: string | undefined;
  if (request) {
    localCookieValue = parseCookieHeader(request.headers.get('cookie')).get(LOCAL_SESSION_COOKIE_NAME);
  } else {
    try {
      localCookieValue = cookies().get(LOCAL_SESSION_COOKIE_NAME)?.value;
    } catch {
      localCookieValue = undefined;
    }
  }

  if (!localCookieValue) return null;
  const payload = await verifyLocalSessionToken(localCookieValue);
  if (!payload) return null;

  const row = getLocalProfileRow(payload.userId);
  const profile: ServerProfileRecord = row
    ? mapRawProfileRow(row)
    : {
        id: payload.userId,
        email: payload.email,
        displayName: payload.displayName,
        role: payload.role,
        tier: payload.tier,
        storedTier: payload.tier,
        tierExpiresAt: payload.tierExpiresAt,
        pendingTier: null,
        pendingTierEffectiveAt: null,
        cancelAtPeriodEnd: false,
        trialStartedAt: payload.trialStartedAt,
        trialEndsAt: payload.trialEndsAt,
        suspended: false,
        createdAt: payload.createdAt,
      };

  if (profile.suspended) return null;

  const entitlements = getEntitlements({
    role: profile.role,
    tier: profile.tier,
    tierExpiresAt: profile.tierExpiresAt,
    trialStartedAt: profile.trialStartedAt,
    trialEndsAt: profile.trialEndsAt,
    emailConfirmed: true,
  });

  return {
    user: { id: profile.id, email: profile.email },
    profile,
    effectiveTier: entitlements.effectiveTier,
    isExpired: entitlements.isExpired,
    isAdmin: entitlements.isAdmin,
    entitlements,
  };
}

export interface ApiAuthCheckResult {
  authorized: boolean;
  session: ServerAuthSession;
  errorResponse: NextResponse;
}

export async function requireApiUser(request: Request): Promise<ApiAuthCheckResult> {
  const session = await getServerAuthSession(request);
  if (!session) {
    return {
      authorized: false,
      errorResponse: NextResponse.json(
        { error: 'Unauthorized: Authentication required.', code: 'AUTH_REQUIRED' },
        { status: 401, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      ),
    } as ApiAuthCheckResult;
  }
  return { authorized: true, session } as ApiAuthCheckResult;
}

export async function requireAdminApiUser(request: Request): Promise<ApiAuthCheckResult> {
  const session = await getServerAuthSession(request);
  if (!session) {
    return {
      authorized: false,
      errorResponse: NextResponse.json(
        { error: 'Unauthorized: Authentication required.', code: 'AUTH_REQUIRED' },
        { status: 401, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      ),
    } as ApiAuthCheckResult;
  }
  if (!session.isAdmin || session.profile.role !== 'admin') {
    return {
      authorized: false,
      errorResponse: NextResponse.json(
        { error: 'Forbidden: Administrator access required.', code: 'FORBIDDEN' },
        { status: 403, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      ),
    } as ApiAuthCheckResult;
  }
  return { authorized: true, session } as ApiAuthCheckResult;
}
