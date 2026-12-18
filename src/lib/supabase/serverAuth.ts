import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createServerClient, type CookieOptions } from '@supabase/ssr';
import {
  MS_PER_DAY,
  TRIAL_TIER,
  type AccountTierId,
} from '@/lib/tiers';
import {
  LOCAL_SESSION_COOKIE_NAME,
  isLocalAuthAllowed,
  verifyLocalSessionToken,
} from '@/lib/auth/localSession';
import {
  getLocalProfileRow,
  provisionInitialLocalProfile,
} from '@/lib/auth/localAuthDb';
import { getLocalDatabase } from '@/lib/supabase/client';
import { buildInitialTrialAssignment } from '@/lib/supabase/authCore';

export type AccountRole = 'user' | 'admin';
export type AccountTier = AccountTierId;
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
  trialStartedAt: string | null;
  trialEndsAt: string | null;
  trialReminder5dSentAt?: string | null;
  trialEndedEmailSentAt?: string | null;
  renewalReminderSentAt?: string | null;
  suspended?: boolean;
  createdAt: string;
}

export interface ServerEntitlements {
  status: EntitlementStatus;
  effectiveTier: AccountTier;
  hasModelAccess: boolean;
  isAdmin: boolean;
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
    emailConfirmed: boolean;
  };
  profile: ServerProfileRecord;
  effectiveTier: AccountTier;
  isAdmin: boolean;
  isExpired: boolean;
  entitlements: ServerEntitlements;
}

export function normalizeRole(raw: unknown): AccountRole {
  return String(raw || '').trim().toLowerCase() === 'admin' ? 'admin' : 'user';
}

export function normalizeTier(raw: unknown): AccountTier {
  const t = String(raw || '').trim().toLowerCase();
  if (t === 'premium') return 'premium';
  if (t === 'pro') return 'pro';
  return 'free';
}

export function normalizePendingTier(raw: unknown): 'pro' | 'premium' | null {
  const t = String(raw || '').trim().toLowerCase();
  if (t === 'premium') return 'premium';
  if (t === 'pro') return 'pro';
  return null;
}

export function isSafeRedirectPath(rawPath: string | null | undefined, fallback: string = '/matches'): string {
  if (!rawPath || typeof rawPath !== 'string') return fallback;
  const trimmed = rawPath.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return fallback;
  }
  return trimmed;
}

export function isSupabaseUserConfirmed(user: {
  email_confirmed_at?: string | null;
  confirmed_at?: string | null;
  app_metadata?: Record<string, any>;
} | null | undefined): boolean {
  if (!user) return false;
  if (user.email_confirmed_at || user.confirmed_at) return true;
  const provider = String(user.app_metadata?.provider || '').toLowerCase();
  return provider === 'google';
}

export function getServerSupabaseConfig(): {
  url: string;
  anonKey: string;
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
  const isAuthConfigured = Boolean(
    url &&
      url.startsWith('https://') &&
      !url.includes('your-project-id') &&
      anonKey &&
      !anonKey.includes('your-anon-key')
  );
  return { url, anonKey, isAuthConfigured };
}

let cachedServiceClient: SupabaseClient<any> | null = null;

export function getSupabaseServiceClient(): any {
  const { url, isAuthConfigured } = getServerSupabaseConfig();
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (
    !isAuthConfigured ||
    !serviceRoleKey ||
    serviceRoleKey.includes('your-service-role-key')
  ) {
    return null;
  }
  if (!cachedServiceClient) {
    cachedServiceClient = createClient<any>(url, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return cachedServiceClient;
}

export function evaluateDuePendingTierTransition(
  profile: {
    role?: AccountRole | string | null;
    tier?: AccountTier | string | null;
    tierExpiresAt?: string | null;
    pendingTier?: string | null;
    pendingTierEffectiveAt?: string | null;
  },
  nowMs: number = Date.now()
): { due: boolean; nextTier: AccountTier | null } {
  if (normalizeRole(profile.role) === 'admin') {
    return { due: false, nextTier: null };
  }
  const pending = normalizePendingTier(profile.pendingTier);
  if (!pending) return { due: false, nextTier: null };
  const effIso = profile.pendingTierEffectiveAt || profile.tierExpiresAt;
  if (!effIso) return { due: false, nextTier: null };
  const effMs = Date.parse(effIso);
  if (Number.isFinite(effMs) && effMs <= nowMs) {
    return { due: true, nextTier: pending };
  }
  return { due: false, nextTier: null };
}

export function getEntitlements(
  input: {
    role?: AccountRole | string | null;
    tier?: AccountTier | string | null;
    tierExpiresAt?: string | null;
    trialStartedAt?: string | null;
    trialEndsAt?: string | null;
    emailConfirmed?: boolean;
  },
  nowMs: number = Date.now()
): ServerEntitlements {
  const role = normalizeRole(input.role);
  const storedTier = normalizeTier(input.tier);
  const trialStartedAt = input.trialStartedAt ?? null;
  const trialEndsAt = input.trialEndsAt ?? null;
  const emailConfirmed = input.emailConfirmed !== false;

  if (role === 'admin') {
    return {
      status: 'admin',
      effectiveTier: 'premium',
      hasModelAccess: true,
      isAdmin: true,
      isExpired: false,
      trialStartedAt,
      trialEndsAt,
      trialDaysRemaining: 0,
      emailConfirmed,
    };
  }

  const paidExpMs = input.tierExpiresAt ? Date.parse(input.tierExpiresAt) : NaN;
  const hasPaidTier =
    (storedTier === 'pro' || storedTier === 'premium') &&
    Boolean(input.tierExpiresAt) &&
    Number.isFinite(paidExpMs) &&
    paidExpMs > nowMs;

  if (hasPaidTier) {
    return {
      status: 'paid',
      effectiveTier: storedTier,
      hasModelAccess: true,
      isAdmin: false,
      isExpired: false,
      trialStartedAt,
      trialEndsAt,
      trialDaysRemaining: 0,
      emailConfirmed,
    };
  }

  const trialEndMs = trialEndsAt ? Date.parse(trialEndsAt) : NaN;
  if (Number.isFinite(trialEndMs) && trialEndMs > nowMs) {
    const trialDaysRemaining = Math.max(0, Math.ceil((trialEndMs - nowMs) / MS_PER_DAY));
    return {
      status: 'trial',
      effectiveTier: TRIAL_TIER,
      hasModelAccess: true,
      isAdmin: false,
      isExpired: false,
      trialStartedAt,
      trialEndsAt,
      trialDaysRemaining,
      emailConfirmed,
    };
  }

  // If paid plan expired or trial ended
  const hadTrial = Boolean(trialEndsAt);
  const hadPaidExpiry = Boolean(input.tierExpiresAt && Number.isFinite(paidExpMs) && paidExpMs <= nowMs);
  if (hadTrial || hadPaidExpiry) {
    return {
      status: 'expired',
      effectiveTier: 'free',
      hasModelAccess: false,
      isAdmin: false,
      isExpired: true,
      trialStartedAt,
      trialEndsAt,
      trialDaysRemaining: 0,
      emailConfirmed,
    };
  }

  return {
    status: 'expired',
    effectiveTier: storedTier === 'free' ? 'free' : 'free',
    hasModelAccess: false,
    isAdmin: false,
    isExpired: true,
    trialStartedAt,
    trialEndsAt,
    trialDaysRemaining: 0,
    emailConfirmed,
  };
}

function mapRawProfileRecord(row: Record<string, any>, fallbackEmail: string = ''): ServerProfileRecord {
  const role = normalizeRole(row.role);
  const storedTier = normalizeTier(row.tier);
  const pendingTier = normalizePendingTier(row.pending_tier ?? row.pendingTier);
  return {
    id: String(row.id),
    email: String(row.email || fallbackEmail || ''),
    displayName: row.display_name ? String(row.display_name) : row.displayName ? String(row.displayName) : null,
    role,
    tier: storedTier,
    storedTier,
    tierExpiresAt: row.tier_expires_at ? String(row.tier_expires_at) : row.tierExpiresAt ? String(row.tierExpiresAt) : null,
    pendingTier,
    pendingTierEffectiveAt: row.pending_tier_effective_at
      ? String(row.pending_tier_effective_at)
      : row.pendingTierEffectiveAt
      ? String(row.pendingTierEffectiveAt)
      : null,
    cancelAtPeriodEnd: Boolean(
      row.cancel_at_period_end === 1 ||
        row.cancel_at_period_end === true ||
        row.cancelAtPeriodEnd === true
    ),
    trialStartedAt: row.trial_started_at ? String(row.trial_started_at) : row.trialStartedAt ? String(row.trialStartedAt) : null,
    trialEndsAt: row.trial_ends_at ? String(row.trial_ends_at) : row.trialEndsAt ? String(row.trialEndsAt) : null,
    trialReminder5dSentAt: row.trial_reminder_5d_sent_at ? String(row.trial_reminder_5d_sent_at) : null,
    trialEndedEmailSentAt: row.trial_ended_email_sent_at ? String(row.trial_ended_email_sent_at) : null,
    renewalReminderSentAt: row.renewal_reminder_sent_at ? String(row.renewal_reminder_sent_at) : null,
    suspended: Boolean(row.suspended === 1 || row.suspended === true),
    createdAt: String(row.created_at || row.createdAt || new Date().toISOString()),
  };
}

export async function fetchOrProvisionProfile(
  userId: string,
  email: string,
  fallbackDisplayName?: string | null,
  _emailConfirmed: boolean = true
): Promise<ServerProfileRecord> {
  const serviceClient = getSupabaseServiceClient();
  const nowIso = new Date().toISOString();
  const cleanEmail = email.trim().toLowerCase();

  if (serviceClient) {
    const { data: existing } = await serviceClient
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle();

    if (existing) {
      await serviceClient
        .from('profiles')
        .update({ last_sign_in_at: nowIso })
        .eq('id', userId);
      return mapRawProfileRecord(existing, cleanEmail);
    }

    const trial = buildInitialTrialAssignment();
    const displayName = fallbackDisplayName?.trim() || cleanEmail.split('@')[0] || 'Member';
    const { data: inserted, error: insErr } = await serviceClient
      .from('profiles')
      .upsert(
        {
          id: userId,
          email: cleanEmail,
          display_name: displayName,
          role: 'user',
          tier: TRIAL_TIER,
          tier_expires_at: null,
          trial_started_at: trial.trialStartedAt,
          trial_ends_at: trial.trialEndsAt,
          last_sign_in_at: nowIso,
          created_at: nowIso,
        },
        { onConflict: 'id' }
      )
      .select('*')
      .single();

    if (insErr || !inserted) {
      return {
        id: userId,
        email: cleanEmail,
        displayName,
        role: 'user',
        tier: TRIAL_TIER,
        storedTier: TRIAL_TIER,
        tierExpiresAt: null,
        pendingTier: null,
        pendingTierEffectiveAt: null,
        cancelAtPeriodEnd: false,
        trialStartedAt: trial.trialStartedAt,
        trialEndsAt: trial.trialEndsAt,
        createdAt: nowIso,
      };
    }
    return mapRawProfileRecord(inserted, cleanEmail);
  }

  const db = getLocalDatabase();
  if (db) {
    const row = provisionInitialLocalProfile(db, {
      userId,
      email: cleanEmail,
      displayName: fallbackDisplayName,
    });
    return mapRawProfileRecord(row, cleanEmail);
  }

  const trial = buildInitialTrialAssignment();
  return {
    id: userId,
    email: cleanEmail,
    displayName: fallbackDisplayName || cleanEmail.split('@')[0] || 'Member',
    role: 'user',
    tier: TRIAL_TIER,
    storedTier: TRIAL_TIER,
    tierExpiresAt: null,
    pendingTier: null,
    pendingTierEffectiveAt: null,
    cancelAtPeriodEnd: false,
    trialStartedAt: trial.trialStartedAt,
    trialEndsAt: trial.trialEndsAt,
    createdAt: nowIso,
  };
}

function readCookieFromRequest(request: Request | undefined, name: string): string | undefined {
  if (!request) return undefined;
  const header = request.headers.get('cookie');
  if (!header) return undefined;
  const parts = header.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      const raw = part.slice(idx + 1).trim();
      try {
        return decodeURIComponent(raw);
      } catch {
        return raw;
      }
    }
  }
  return undefined;
}

export async function getServerAuthSession(request?: Request): Promise<ServerAuthSession | null> {
  const { url, anonKey, isAuthConfigured } = getServerSupabaseConfig();

  if (isAuthConfigured) {
    try {
      const cookieStore = await cookies();
      const supabaseServer = createServerClient(url, anonKey, {
        cookies: {
          getAll() {
            return cookieStore.getAll();
          },
          setAll(_cookiesToSet: Array<{ name: string; value: string; options: CookieOptions }>) {
            // Read-only in Server Components / GET routes unless response-bound
          },
        },
      });
      const { data: userData } = await supabaseServer.auth.getUser();
      const authUser = userData?.user;
      if (!authUser?.id) return null;

      const emailConfirmed = isSupabaseUserConfirmed(authUser);
      const displayName =
        (authUser.user_metadata?.display_name as string | undefined) ||
        (authUser.user_metadata?.full_name as string | undefined) ||
        (authUser.user_metadata?.name as string | undefined) ||
        null;

      let profile = await fetchOrProvisionProfile(
        authUser.id,
        authUser.email || '',
        displayName,
        emailConfirmed
      );

      if (profile.suspended) return null;

      const transition = evaluateDuePendingTierTransition(profile);
      if (transition.due && transition.nextTier) {
        const serviceClient = getSupabaseServiceClient();
        if (serviceClient) {
          await serviceClient
            .from('profiles')
            .update({
              tier: transition.nextTier,
              pending_tier: null,
              pending_tier_effective_at: null,
            })
            .eq('id', profile.id);
        }
        profile = {
          ...profile,
          tier: transition.nextTier,
          storedTier: transition.nextTier,
          pendingTier: null,
          pendingTierEffectiveAt: null,
        };
      }

      const entitlements = getEntitlements({
        role: profile.role,
        tier: profile.storedTier,
        tierExpiresAt: profile.tierExpiresAt,
        trialStartedAt: profile.trialStartedAt,
        trialEndsAt: profile.trialEndsAt,
        emailConfirmed,
      });

      return {
        user: {
          id: authUser.id,
          email: profile.email || authUser.email || '',
          emailConfirmed,
        },
        profile: {
          ...profile,
          tier: entitlements.effectiveTier,
        },
        effectiveTier: entitlements.effectiveTier,
        isAdmin: entitlements.isAdmin,
        isExpired: entitlements.isExpired,
        entitlements,
      };
    } catch {
      return null;
    }
  }

  if (!isLocalAuthAllowed()) {
    return null;
  }

  let token = readCookieFromRequest(request, LOCAL_SESSION_COOKIE_NAME);
  if (!token) {
    try {
      const cookieStore = await cookies();
      token = cookieStore.get(LOCAL_SESSION_COOKIE_NAME)?.value;
    } catch {
      token = undefined;
    }
  }

  const payload = await verifyLocalSessionToken(token);
  if (!payload) return null;

  const db = getLocalDatabase();
  let row = getLocalProfileRow(payload.userId);
  if (!row && db) {
    row = provisionInitialLocalProfile(db, {
      userId: payload.userId,
      email: payload.email,
      displayName: payload.displayName,
    });
  }

  let profile: ServerProfileRecord = row
    ? mapRawProfileRecord(row, payload.email)
    : {
        id: payload.userId,
        email: payload.email,
        displayName: payload.displayName,
        role: normalizeRole(payload.role),
        tier: normalizeTier(payload.tier),
        storedTier: normalizeTier(payload.tier),
        tierExpiresAt: payload.tierExpiresAt,
        pendingTier: null,
        pendingTierEffectiveAt: null,
        cancelAtPeriodEnd: false,
        trialStartedAt: payload.trialStartedAt,
        trialEndsAt: payload.trialEndsAt,
        createdAt: payload.createdAt,
      };

  if (profile.suspended) return null;

  const transition = evaluateDuePendingTierTransition(profile);
  if (transition.due && transition.nextTier && db) {
    db.prepare(
      `UPDATE profiles SET tier = ?, pending_tier = NULL, pending_tier_effective_at = NULL WHERE id = ?`
    ).run(transition.nextTier, profile.id);
    profile = {
      ...profile,
      tier: transition.nextTier,
      storedTier: transition.nextTier,
      pendingTier: null,
      pendingTierEffectiveAt: null,
    };
  }

  const entitlements = getEntitlements({
    role: profile.role,
    tier: profile.storedTier,
    tierExpiresAt: profile.tierExpiresAt,
    trialStartedAt: profile.trialStartedAt,
    trialEndsAt: profile.trialEndsAt,
    emailConfirmed: true,
  });

  return {
    user: {
      id: profile.id,
      email: profile.email,
      emailConfirmed: true,
    },
    profile: {
      ...profile,
      tier: entitlements.effectiveTier,
    },
    effectiveTier: entitlements.effectiveTier,
    isAdmin: entitlements.isAdmin,
    isExpired: entitlements.isExpired,
    entitlements,
  };
}

export interface ServerApiAuthResult {
  authorized: boolean;
  session?: ServerAuthSession;
  errorResponse?: NextResponse;
}

export async function requireApiUser(request?: Request): Promise<ServerApiAuthResult> {
  const session = await getServerAuthSession(request);
  if (!session) {
    return {
      authorized: false,
      errorResponse: NextResponse.json(
        { error: 'Unauthorized: Authentication required.', code: 'AUTH_REQUIRED' },
        { status: 401, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      ),
    };
  }
  return { authorized: true, session };
}

export async function requireAdminApiUser(request?: Request): Promise<ServerApiAuthResult> {
  const auth = await requireApiUser(request);
  if (!auth.authorized || !auth.session) {
    return auth;
  }
  if (!auth.session.isAdmin) {
    return {
      authorized: false,
      errorResponse: NextResponse.json(
        { error: 'Forbidden: Admin privileges required.', code: 'FORBIDDEN' },
        { status: 403, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      ),
    };
  }
  return auth;
}
