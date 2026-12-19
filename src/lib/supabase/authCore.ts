import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { NextResponse, type NextRequest } from 'next/server';
import { TRIAL_DAYS, TRIAL_TIER, TIER_RULES, type TierRuleConfig } from '@/lib/tiers';
import {
  LOCAL_SESSION_COOKIE_NAME,
  isLocalAuthAllowed,
  verifyLocalSessionToken,
  type LocalSessionTokenPayload,
} from '@/lib/auth/localSession';
import { resolveCallbackOrigin, sanitizeNextRedirect } from '@/lib/auth/redirectUtils';

export type AccountRole = 'user' | 'admin';
export type AccountTier = 'free' | 'pro' | 'premium';
export type EntitlementStatus = 'admin' | 'paid' | 'trial' | 'expired';

export interface EffectiveEntitlements {
  status: EntitlementStatus;
  effectiveTier: AccountTier;
  isExpired: boolean;
  isAdmin: boolean;
  isTrial: boolean;
  hasModelAccess: boolean;
  trialDaysRemaining: number;
  trialStartedAt: string | null;
  trialEndsAt: string | null;
  tierExpiresAt: string | null;
  emailConfirmed: boolean;
  tierRule: TierRuleConfig | null;
}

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
  trialStartedAt?: string | null;
  trialEndsAt?: string | null;
  trialReminder5dSentAt?: string | null;
  trialEndedEmailSentAt?: string | null;
  emailConfirmed?: boolean;
  suspended?: boolean;
  suspendedAt?: string | null;
  suspendedReason?: string | null;
  createdAt: string;
}

export interface ServerAuthSession {
  user: {
    id: string;
    email: string;
    emailConfirmedAt?: string | null;
  };
  profile: ServerProfileRecord;
  effectiveTier: AccountTier;
  isExpired: boolean;
  isAdmin: boolean;
  entitlements: EffectiveEntitlements;
}

export function getServerSupabaseConfig() {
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

  const hasUrl = Boolean(
    url && url.startsWith('https://') && !url.includes('your-project-id')
  );

  return {
    url,
    anonKey,
    serviceRoleKey,
    isAuthConfigured: Boolean(hasUrl && anonKey),
    isAdminConfigured: Boolean(hasUrl && serviceRoleKey),
  };
}

let cachedServiceClient: SupabaseClient | null = null;

export function getSupabaseServiceClient(): SupabaseClient | null {
  const { url, serviceRoleKey, isAdminConfigured } = getServerSupabaseConfig();
  if (!isAdminConfigured) return null;
  if (!cachedServiceClient) {
    cachedServiceClient = createClient(url, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
  }
  return cachedServiceClient;
}

export function normalizeRole(raw: unknown): AccountRole {
  return String(raw || '').toLowerCase() === 'admin' ? 'admin' : 'user';
}

export function normalizeTier(raw: unknown): AccountTier {
  const v = String(raw || '').toLowerCase();
  if (v === 'premium') return 'premium';
  if (v === 'pro') return 'pro';
  return 'free';
}

export function normalizePendingTier(raw: unknown): 'pro' | 'premium' | null {
  const v = String(raw || '').toLowerCase();
  if (v === 'pro') return 'pro';
  if (v === 'premium') return 'premium';
  return null;
}

export function evaluateDuePendingTierTransition(
  input: {
    role?: unknown;
    tier?: unknown;
    tierExpiresAt?: string | null;
    pendingTier?: unknown;
    pendingTierEffectiveAt?: string | null;
  },
  nowMs: number = Date.now()
): { due: boolean; nextTier: 'pro' | 'premium' | null } {
  if (normalizeRole(input.role) === 'admin') {
    return { due: false, nextTier: null };
  }
  const pending = normalizePendingTier(input.pendingTier);
  if (!pending) {
    return { due: false, nextTier: null };
  }
  const effectiveIso = input.pendingTierEffectiveAt || input.tierExpiresAt;
  if (!effectiveIso) {
    return { due: false, nextTier: null };
  }
  const effectiveMs = Date.parse(effectiveIso);
  if (Number.isFinite(effectiveMs) && effectiveMs <= nowMs) {
    return { due: true, nextTier: pending };
  }
  return { due: false, nextTier: null };
}

export function buildInitialTrialAssignment(nowMs: number = Date.now()): {
  tier: AccountTier;
  tierExpiresAt: null;
  trialStartedAt: string;
  trialEndsAt: string;
} {
  return {
    tier: TRIAL_TIER,
    tierExpiresAt: null,
    trialStartedAt: new Date(nowMs).toISOString(),
    trialEndsAt: new Date(nowMs + TRIAL_DAYS * 86_400_000).toISOString(),
  };
}

export function getEntitlements(
  profile: {
    role: AccountRole;
    tier: AccountTier;
    tierExpiresAt: string | null;
    trialStartedAt?: string | null;
    trialEndsAt?: string | null;
    emailConfirmed?: boolean;
  },
  nowMs: number = Date.now()
): EffectiveEntitlements {
  const emailConfirmed = profile.emailConfirmed !== false;
  const trialStartedAt = profile.trialStartedAt ?? null;
  const trialEndsAt = profile.trialEndsAt ?? null;
  const tierExpiresAt = profile.tierExpiresAt ?? null;

  if (profile.role === 'admin') {
    return {
      status: 'admin',
      effectiveTier: 'premium',
      isExpired: false,
      isAdmin: true,
      isTrial: false,
      hasModelAccess: true,
      trialDaysRemaining: 0,
      trialStartedAt,
      trialEndsAt,
      tierExpiresAt: null,
      emailConfirmed: true,
      tierRule: TIER_RULES.premium,
    };
  }

  // Explicit subscription expiry date takes precedence over trial window
  if (tierExpiresAt) {
    const expMs = Date.parse(tierExpiresAt);
    if ((profile.tier === 'pro' || profile.tier === 'premium') && Number.isFinite(expMs) && expMs > nowMs) {
      return {
        status: 'paid',
        effectiveTier: profile.tier,
        isExpired: false,
        isAdmin: false,
        isTrial: false,
        hasModelAccess: true,
        trialDaysRemaining: 0,
        trialStartedAt,
        trialEndsAt,
        tierExpiresAt,
        emailConfirmed,
        tierRule: TIER_RULES[profile.tier],
      };
    }
    return {
      status: 'expired',
      effectiveTier: 'free',
      isExpired: true,
      isAdmin: false,
      isTrial: false,
      hasModelAccess: false,
      trialDaysRemaining: 0,
      trialStartedAt,
      trialEndsAt,
      tierExpiresAt,
      emailConfirmed,
      tierRule: null,
    };
  }

  // Permanent paid tier grant (no expiry and not a trial row)
  if ((profile.tier === 'pro' || profile.tier === 'premium') && !trialEndsAt) {
    return {
      status: 'paid',
      effectiveTier: profile.tier,
      isExpired: false,
      isAdmin: false,
      isTrial: false,
      hasModelAccess: true,
      trialDaysRemaining: 0,
      trialStartedAt,
      trialEndsAt,
      tierExpiresAt: null,
      emailConfirmed,
      tierRule: TIER_RULES[profile.tier],
    };
  }

  // Trial window (supports canonical TRIAL_TIER = 'pro' and legacy 'free' trial profiles)
  if (trialEndsAt) {
    const endMs = Date.parse(trialEndsAt);
    if (Number.isFinite(endMs) && endMs > nowMs) {
      const daysRemaining = Math.max(1, Math.ceil((endMs - nowMs) / 86_400_000));
      return {
        status: 'trial',
        effectiveTier: profile.tier,
        isExpired: false,
        isAdmin: false,
        isTrial: true,
        hasModelAccess: true,
        trialDaysRemaining: daysRemaining,
        trialStartedAt,
        trialEndsAt,
        tierExpiresAt: null,
        emailConfirmed,
        tierRule: TIER_RULES[profile.tier],
      };
    }
  }

  return {
    status: 'expired',
    effectiveTier: 'free',
    isExpired: true,
    isAdmin: false,
    isTrial: false,
    hasModelAccess: false,
    trialDaysRemaining: 0,
    trialStartedAt,
    trialEndsAt,
    tierExpiresAt,
    emailConfirmed,
    tierRule: null,
  };
}

export function computeEffectiveEntitlements(profile: {
  role: AccountRole;
  tier: AccountTier;
  tierExpiresAt: string | null;
  trialStartedAt?: string | null;
  trialEndsAt?: string | null;
  emailConfirmed?: boolean;
}): {
  effectiveTier: AccountTier;
  isExpired: boolean;
  isAdmin: boolean;
} {
  const ent = getEntitlements(profile);
  return {
    effectiveTier: ent.effectiveTier,
    isExpired: ent.isExpired,
    isAdmin: ent.isAdmin,
  };
}

export function isSafeRedirectPath(raw: string | null | undefined): string {
  return sanitizeNextRedirect(raw, '/dashboard');
}

export function mapRowToProfile(
  data: Record<string, any>,
  fallbackEmail: string,
  fallbackDisplayName: string | null,
  fallbackCreatedAt: string,
  emailConfirmed: boolean
): ServerProfileRecord {
  const storedTier = normalizeTier(data.tier);
  return {
    id: String(data.id),
    email: String(data.email || fallbackEmail),
    displayName: data.display_name ? String(data.display_name) : fallbackDisplayName,
    role: normalizeRole(data.role),
    tier: storedTier,
    storedTier,
    tierExpiresAt: data.tier_expires_at ? String(data.tier_expires_at) : null,
    pendingTier: normalizePendingTier(data.pending_tier),
    pendingTierEffectiveAt: data.pending_tier_effective_at ? String(data.pending_tier_effective_at) : null,
    cancelAtPeriodEnd: Boolean(data.cancel_at_period_end === true || data.cancel_at_period_end === 1),
    renewalReminderSentAt: data.renewal_reminder_sent_at ? String(data.renewal_reminder_sent_at) : null,
    trialStartedAt: data.trial_started_at ? String(data.trial_started_at) : null,
    trialEndsAt: data.trial_ends_at ? String(data.trial_ends_at) : null,
    trialReminder5dSentAt: data.trial_reminder_5d_sent_at ? String(data.trial_reminder_5d_sent_at) : null,
    trialEndedEmailSentAt: data.trial_ended_email_sent_at ? String(data.trial_ended_email_sent_at) : null,
    emailConfirmed,
    suspended: Boolean(data.suspended === true || data.suspended === 1),
    suspendedAt: data.suspended_at ? String(data.suspended_at) : null,
    suspendedReason: data.suspended_reason ? String(data.suspended_reason) : null,
    createdAt: String(data.created_at || fallbackCreatedAt),
  };
}

export async function fetchOrProvisionProfile(
  userId: string,
  email: string,
  fallbackDisplayName?: string | null,
  emailConfirmed: boolean = true
): Promise<ServerProfileRecord> {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const initialTrial = buildInitialTrialAssignment(nowMs);

  const fallbackProfile: ServerProfileRecord = {
    id: userId,
    email,
    displayName: fallbackDisplayName || email.split('@')[0] || 'Member',
    role: 'user',
    tier: initialTrial.tier,
    storedTier: initialTrial.tier,
    tierExpiresAt: null,
    pendingTier: null,
    pendingTierEffectiveAt: null,
    cancelAtPeriodEnd: false,
    renewalReminderSentAt: null,
    trialStartedAt: initialTrial.trialStartedAt,
    trialEndsAt: initialTrial.trialEndsAt,
    trialReminder5dSentAt: null,
    trialEndedEmailSentAt: null,
    emailConfirmed,
    suspended: false,
    suspendedAt: null,
    suspendedReason: null,
    createdAt: nowIso,
  };

  const serviceClient = getSupabaseServiceClient();
  if (!serviceClient) {
    return fallbackProfile;
  }

  const profileCols =
    'id, email, display_name, role, tier, tier_expires_at, pending_tier, pending_tier_effective_at, cancel_at_period_end, renewal_reminder_sent_at, trial_started_at, trial_ends_at, trial_reminder_5d_sent_at, trial_ended_email_sent_at, suspended, suspended_at, suspended_reason, created_at';

  let { data, error } = await serviceClient
    .from('profiles')
    .select(profileCols)
    .eq('id', userId)
    .maybeSingle();

  if (
    error &&
    /(suspended|trial_started_at|trial_ends_at|pending_tier|cancel_at_period_end|renewal_reminder_sent_at)/i.test(
      error.message || ''
    )
  ) {
    const legacy = await serviceClient
      .from('profiles')
      .select('id, email, display_name, role, tier, tier_expires_at, created_at')
      .eq('id', userId)
      .maybeSingle();
    data = legacy.data
      ? {
          ...legacy.data,
          pending_tier: null,
          pending_tier_effective_at: null,
          cancel_at_period_end: false,
          renewal_reminder_sent_at: null,
          suspended: false,
          suspended_at: null,
          suspended_reason: null,
          trial_started_at: null,
          trial_ends_at: null,
          trial_reminder_5d_sent_at: null,
          trial_ended_email_sent_at: null,
        }
      : null;
    error = legacy.error;
  }

  // Idempotent existing profile path: never restarts or extends an existing trial
  if (!error && data) {
    // Safety net: if an earlier signup path left a non-admin profile with NULL trial_ends_at,
    // NULL tier_expires_at, tier='free', and NO trial_claims record yet, provision its initial trial once.
    const normExistingEmail = String(data.email || email || '').trim().toLowerCase();
    if (
      normalizeRole(data.role) !== 'admin' &&
      normalizeTier(data.tier) === 'free' &&
      !data.trial_ends_at &&
      !data.tier_expires_at &&
      normExistingEmail
    ) {
      const { data: priorClaim } = await serviceClient
        .from('trial_claims')
        .select('trial_started_at, trial_ends_at')
        .eq('email_normalized', normExistingEmail)
        .maybeSingle();

      if (!priorClaim) {
        await serviceClient
          .from('trial_claims')
          .upsert(
            {
              email_normalized: normExistingEmail,
              first_user_id: userId,
              trial_started_at: initialTrial.trialStartedAt,
              trial_ends_at: initialTrial.trialEndsAt,
              created_at: nowIso,
            },
            { onConflict: 'email_normalized', ignoreDuplicates: true }
          );

        const { data: confirmedClaim } = await serviceClient
          .from('trial_claims')
          .select('trial_started_at, trial_ends_at')
          .eq('email_normalized', normExistingEmail)
          .maybeSingle();

        const claimStart = String(confirmedClaim?.trial_started_at || initialTrial.trialStartedAt);
        const claimEnd = String(confirmedClaim?.trial_ends_at || initialTrial.trialEndsAt);
        const claimEndMs = Date.parse(claimEnd);
        const claimTier: AccountTier =
          Number.isFinite(claimEndMs) && claimEndMs > nowMs ? TRIAL_TIER : 'free';

        await serviceClient
          .from('profiles')
          .update({
            tier: claimTier,
            trial_started_at: claimStart,
            trial_ends_at: claimEnd,
          })
          .eq('id', userId);

        data.tier = claimTier;
        data.trial_started_at = claimStart;
        data.trial_ends_at = claimEnd;
      }
    }

    const transition = evaluateDuePendingTierTransition({
      role: data.role,
      tier: data.tier,
      tierExpiresAt: data.tier_expires_at,
      pendingTier: data.pending_tier,
      pendingTierEffectiveAt: data.pending_tier_effective_at,
    });
    if (transition.due && transition.nextTier) {
      await serviceClient
        .from('profiles')
        .update({
          tier: transition.nextTier,
          pending_tier: null,
          pending_tier_effective_at: null,
        })
        .eq('id', userId);
      data.tier = transition.nextTier;
      data.pending_tier = null;
      data.pending_tier_effective_at = null;
    }

    return mapRowToProfile(
      data,
      email,
      fallbackProfile.displayName,
      fallbackProfile.createdAt,
      emailConfirmed
    );
  }

  // First profile creation only: enforce one trial per normalized email via trial_claims
  const normalizedEmail = email.trim().toLowerCase();
  let assignedTier: AccountTier = initialTrial.tier;
  let assignedTrialStartedAt: string = initialTrial.trialStartedAt;
  let assignedTrialEndsAt: string = initialTrial.trialEndsAt;

  if (normalizedEmail) {
    const { data: existingClaim } = await serviceClient
      .from('trial_claims')
      .select('trial_started_at, trial_ends_at')
      .eq('email_normalized', normalizedEmail)
      .maybeSingle();

    if (existingClaim?.trial_ends_at) {
      assignedTrialStartedAt = String(existingClaim.trial_started_at || initialTrial.trialStartedAt);
      assignedTrialEndsAt = String(existingClaim.trial_ends_at);
      const claimEndMs = Date.parse(assignedTrialEndsAt);
      assignedTier = Number.isFinite(claimEndMs) && claimEndMs > nowMs ? TRIAL_TIER : 'free';
    } else {
      await serviceClient
        .from('trial_claims')
        .upsert(
          {
            email_normalized: normalizedEmail,
            first_user_id: userId,
            trial_started_at: assignedTrialStartedAt,
            trial_ends_at: assignedTrialEndsAt,
            created_at: nowIso,
          },
          { onConflict: 'email_normalized', ignoreDuplicates: true }
        );
      const { data: canonicalClaim } = await serviceClient
        .from('trial_claims')
        .select('trial_started_at, trial_ends_at')
        .eq('email_normalized', normalizedEmail)
        .maybeSingle();
      if (canonicalClaim?.trial_ends_at) {
        assignedTrialStartedAt = String(canonicalClaim.trial_started_at || assignedTrialStartedAt);
        assignedTrialEndsAt = String(canonicalClaim.trial_ends_at);
        const claimEndMs = Date.parse(assignedTrialEndsAt);
        assignedTier = Number.isFinite(claimEndMs) && claimEndMs > nowMs ? TRIAL_TIER : 'free';
      }
    }
  }

  await serviceClient
    .from('profiles')
    .upsert(
      {
        id: userId,
        email,
        display_name: fallbackProfile.displayName,
        role: 'user',
        tier: assignedTier,
        tier_expires_at: null,
        trial_started_at: assignedTrialStartedAt,
        trial_ends_at: assignedTrialEndsAt,
      },
      { onConflict: 'id', ignoreDuplicates: true }
    );

  const { data: inserted } = await serviceClient
    .from('profiles')
    .select(profileCols)
    .eq('id', userId)
    .maybeSingle();

  if (inserted) {
    return mapRowToProfile(
      inserted,
      email,
      fallbackProfile.displayName,
      fallbackProfile.createdAt,
      emailConfirmed
    );
  }

  return {
    ...fallbackProfile,
    tier: assignedTier,
    storedTier: assignedTier,
    trialStartedAt: assignedTrialStartedAt,
    trialEndsAt: assignedTrialEndsAt,
  };
}

export function buildServerAuthSessionFromUserAndProfile(
  user: {
    id: string;
    email?: string | null;
    email_confirmed_at?: string | null;
    confirmed_at?: string | null;
    user_metadata?: Record<string, any>;
  },
  profile: ServerProfileRecord
): ServerAuthSession {
  const hasConfirmFields = 'email_confirmed_at' in user || 'confirmed_at' in user;
  const emailConfirmed = hasConfirmFields
    ? Boolean(user.email_confirmed_at || user.confirmed_at)
    : profile.emailConfirmed !== false;

  const transition = evaluateDuePendingTierTransition({
    role: profile.role,
    tier: profile.tier,
    tierExpiresAt: profile.tierExpiresAt,
    pendingTier: profile.pendingTier,
    pendingTierEffectiveAt: profile.pendingTierEffectiveAt,
  });

  const effectiveStoredTier = transition.due && transition.nextTier ? transition.nextTier : profile.tier;
  const effectivePendingTier = transition.due ? null : profile.pendingTier ?? null;
  const effectivePendingAt = transition.due ? null : profile.pendingTierEffectiveAt ?? null;

  const entitlements = getEntitlements({
    role: profile.role,
    tier: effectiveStoredTier,
    tierExpiresAt: profile.tierExpiresAt,
    trialStartedAt: profile.trialStartedAt ?? null,
    trialEndsAt: profile.trialEndsAt ?? null,
    emailConfirmed,
  });

  return {
    user: {
      id: user.id,
      email: user.email || profile.email,
      emailConfirmedAt: user.email_confirmed_at || user.confirmed_at || null,
    },
    profile: {
      ...profile,
      storedTier: effectiveStoredTier,
      pendingTier: effectivePendingTier,
      pendingTierEffectiveAt: effectivePendingAt,
      cancelAtPeriodEnd: Boolean(profile.cancelAtPeriodEnd),
      tier: entitlements.effectiveTier,
      emailConfirmed,
    },
    effectiveTier: entitlements.effectiveTier,
    isExpired: entitlements.isExpired,
    isAdmin: entitlements.isAdmin,
    entitlements,
  };
}

export function isSupabaseUserConfirmed(user: {
  email_confirmed_at?: string | null;
  confirmed_at?: string | null;
}): boolean {
  return Boolean(user.email_confirmed_at || user.confirmed_at);
}

export function buildLocalFallbackSession(
  payload: LocalSessionTokenPayload,
  dbRow?: Record<string, any> | null
): ServerAuthSession | null {
  if (dbRow && (dbRow.suspended === true || dbRow.suspended === 1)) {
    return null;
  }
  const profile: ServerProfileRecord = dbRow
    ? mapRowToProfile(
        dbRow,
        payload.email,
        payload.displayName,
        payload.createdAt,
        true
      )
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
        renewalReminderSentAt: null,
        trialStartedAt: payload.trialStartedAt,
        trialEndsAt: payload.trialEndsAt,
        trialReminder5dSentAt: null,
        trialEndedEmailSentAt: null,
        emailConfirmed: true,
        suspended: false,
        suspendedAt: null,
        suspendedReason: null,
        createdAt: payload.createdAt,
      };

  return buildServerAuthSessionFromUserAndProfile(
    {
      id: profile.id,
      email: profile.email,
      email_confirmed_at: profile.createdAt,
    },
    profile
  );
}

export const AUTH_CALL_TIMEOUT_MS = 3000;

export async function withAuthTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number = AUTH_CALL_TIMEOUT_MS
): Promise<{ timedOut: true; value: null } | { timedOut: false; value: T }> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      promise.then((value) => ({ timedOut: false as const, value })),
      new Promise<{ timedOut: true; value: null }>((resolve) => {
        timer = setTimeout(() => resolve({ timedOut: true, value: null }), timeoutMs);
      }),
    ]);
    return result;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export function createFetchWithTimeout(timeoutMs: number = AUTH_CALL_TIMEOUT_MS) {
  return (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    if (init?.signal) {
      if (init.signal.aborted) {
        controller.abort();
      } else {
        init.signal.addEventListener('abort', () => controller.abort(), { once: true });
      }
    }
    return fetch(input, { ...init, signal: controller.signal }).finally(() => {
      clearTimeout(timer);
    });
  };
}

export function clearAuthCookiesOnResponse(
  request: NextRequest,
  response: NextResponse,
  isHttps: boolean
): void {
  const cookies = request.cookies.getAll();
  for (const c of cookies) {
    if (c.name.startsWith('sb-') || c.name === LOCAL_SESSION_COOKIE_NAME) {
      response.cookies.set(c.name, '', {
        path: '/',
        maxAge: 0,
        sameSite: 'lax',
        ...(isHttps ? { secure: true } : {}),
      });
    }
  }
}

export function hasAuthCookieInList(
  cookieList: ReadonlyArray<{ name: string; value?: string }>
): boolean {
  return cookieList.some(
    (c) => Boolean(c.value) && (c.name.startsWith('sb-') || c.name === LOCAL_SESSION_COOKIE_NAME)
  );
}

export function isDefinitiveAuthError(error: any): boolean {
  if (!error) return false;
  const status = typeof error.status === 'number' ? error.status : 0;
  if (status === 401 || status === 403) return true;
  if (status === 0 || status >= 500 || status === 429) return false;
  const code = String(error.code || '').toLowerCase();
  const msg = String(error.message || '').toLowerCase();
  if (
    code.includes('session_not_found') ||
    code.includes('refresh_token') ||
    code.includes('invalid_jwt') ||
    code.includes('bad_jwt') ||
    code.includes('user_not_found')
  ) {
    return true;
  }
  return /invalid|expired|jwt|session.*not found|refresh token|auth session missing/i.test(msg);
}

export function countSupabaseAuthCookies(
  cookieList: ReadonlyArray<{ name: string; value?: string }>
): number {
  return cookieList.filter((c) => Boolean(c.value) && c.name.startsWith('sb-')).length;
}

/**
 * Middleware-specific auth resolver supporting NextRequest + NextResponse cookie refresh
 * (recreating NextResponse.next({ request }) so Server Components see refreshed cookies too)
 * and local signed session cookie fallback when remote Supabase Auth is unset.
 */
export async function getMiddlewareAuthSession(
  request: NextRequest,
  responseOrHolder: NextResponse | { response: NextResponse }
): Promise<ServerAuthSession | null> {
  const allCookies = request.cookies.getAll();
  const sbChunkCount = countSupabaseAuthCookies(allCookies);
  const hasAuthCookie = hasAuthCookieInList(allCookies);
  const pathname = request.nextUrl.pathname;
  if (!hasAuthCookie) {
    return null;
  }

  const getRes = () =>
    responseOrHolder instanceof NextResponse ? responseOrHolder : responseOrHolder.response;
  const setRes = (nextRes: NextResponse) => {
    if (!(responseOrHolder instanceof NextResponse)) {
      responseOrHolder.response = nextRes;
    }
  };

  const isHttps = resolveCallbackOrigin(request).startsWith('https://');
  const { url, anonKey, isAuthConfigured } = getServerSupabaseConfig();
  if (!isAuthConfigured) {
    if (!isLocalAuthAllowed()) {
      console.info('[auth:middleware]', {
        path: pathname,
        hasAuthCookie,
        sbChunkCount,
        isHttps,
        authConfigured: false,
        getUser: 'skipped_unconfigured',
        redirect: null,
      });
      return null;
    }
    try {
      const localToken = request.cookies.get(LOCAL_SESSION_COOKIE_NAME)?.value;
      const payload = await verifyLocalSessionToken(localToken);
      if (!payload) {
        if (localToken) {
          clearAuthCookiesOnResponse(request, getRes(), isHttps);
        }
        console.info('[auth:middleware]', {
          path: pathname,
          hasAuthCookie,
          sbChunkCount,
          isHttps,
          source: 'local',
          getUser: 'invalid_local',
          clearedCookies: Boolean(localToken),
          redirect: null,
        });
        return null;
      }
      return buildLocalFallbackSession(payload);
    } catch {
      return null;
    }
  }

  try {
    let refreshedCount = 0;
    const supabase = createServerClient(url, anonKey, {
      global: {
        fetch: createFetchWithTimeout(AUTH_CALL_TIMEOUT_MS),
      },
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
          refreshedCount += cookiesToSet.length;
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          if (!(responseOrHolder instanceof NextResponse)) {
            const refreshedRes = NextResponse.next({ request });
            setRes(refreshedRes);
          }
          const targetRes = getRes();
          cookiesToSet.forEach(({ name, value, options }) =>
            targetRes.cookies.set(name, value, {
              path: '/',
              sameSite: 'lax',
              ...options,
              ...(isHttps ? { secure: true } : {}),
            })
          );
        },
      },
    });

    const userResult = await withAuthTimeout(supabase.auth.getUser(), AUTH_CALL_TIMEOUT_MS);
    if (userResult.timedOut) {
      console.info('[auth:middleware]', {
        path: pathname,
        hasAuthCookie,
        sbChunkCount,
        isHttps,
        getUser: 'timeout',
        refreshedCount,
        clearedCookies: false,
        redirect: null,
      });
      return null;
    }
    const authErr = userResult.value.error;
    const user = userResult.value.data?.user;
    if (authErr || !user) {
      const definitive = !authErr || isDefinitiveAuthError(authErr);
      if (definitive) {
        clearAuthCookiesOnResponse(request, getRes(), isHttps);
      }
      console.info('[auth:middleware]', {
        path: pathname,
        hasAuthCookie,
        sbChunkCount,
        isHttps,
        getUser: 'error',
        errorStatus: (authErr as any)?.status ?? null,
        errorCode: (authErr as any)?.code ?? null,
        refreshedCount,
        clearedCookies: definitive,
        redirect: null,
      });
      return null;
    }

    console.info('[auth:middleware]', {
      path: pathname,
      hasAuthCookie,
      sbChunkCount,
      isHttps,
      getUser: 'ok',
      refreshedCount,
      clearedCookies: false,
      redirect: null,
    });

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
  } catch (err: any) {
    console.info('[auth:middleware]', {
      path: pathname,
      hasAuthCookie,
      sbChunkCount,
      isHttps,
      getUser: 'exception',
      errorCode: err?.name || 'Error',
      clearedCookies: false,
      redirect: null,
    });
    return null;
  }
}
