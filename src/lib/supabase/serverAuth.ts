import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  getLocalDatabase,
  isProductionRuntime,
} from '@/lib/supabase/client';
import { buildInitialTrialAssignment } from '@/lib/supabase/authCore';
import {
  LOCAL_SESSION_COOKIE_NAME,
  isLocalAuthAllowed,
  verifyLocalSessionToken,
} from '@/lib/auth/localSession';
import { getLocalProfileRow } from '@/lib/auth/localAuthDb';

export type AccountRole = 'user' | 'admin';
export type AccountTier = 'free' | 'pro' | 'premium';
export type EntitlementStatus = 'admin' | 'active_paid' | 'paid' | 'trial' | 'expired' | 'unconfirmed';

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
  renewalReminderSentAt: string | null;
  trialStartedAt: string | null;
  trialEndsAt: string | null;
  trialReminder5dSentAt: string | null;
  trialEndedEmailSentAt: string | null;
  suspended: boolean;
  suspendedAt: string | null;
  suspendedReason: string | null;
  lastSignInAt: string | null;
  createdAt: string;
}

export interface EntitlementSummary {
  status: EntitlementStatus;
  hasModelAccess: boolean;
  isExpired: boolean;
  emailConfirmed: boolean;
  trialStartedAt: string | null;
  trialEndsAt: string | null;
  trialDaysRemaining: number;
}

export interface ServerAuthSession {
  user: {
    id: string;
    email: string;
    emailConfirmed: boolean;
  };
  profile: ServerProfileRecord;
  effectiveTier: AccountTier;
  isExpired: boolean;
  isAdmin: boolean;
  entitlements: EntitlementSummary;
  authSource: 'supabase' | 'local';
}

export function normalizeRole(raw: unknown): AccountRole {
  return String(raw || '').trim().toLowerCase() === 'admin' ? 'admin' : 'user';
}

export function normalizeTier(raw: unknown): AccountTier {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'premium') return 'premium';
  if (val === 'pro') return 'pro';
  return 'free';
}

export function normalizePendingTier(raw: unknown): 'pro' | 'premium' | null {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'premium') return 'premium';
  if (val === 'pro') return 'pro';
  return null;
}

export function isSafeRedirectPath(raw: string | null | undefined, fallback = '/fixtures'): string {
  if (!raw || typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) {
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
  return String(user.app_metadata?.provider || '').toLowerCase() === 'google';
}

export function getServerSupabaseConfig(): {
  url: string;
  anonKey: string;
  serviceRoleKey: string;
  isAuthConfigured: boolean;
  isServiceConfigured: boolean;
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
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const hasUrl = Boolean(url && url.startsWith('https://') && !url.includes('your-project-id'));
  return {
    url,
    anonKey,
    serviceRoleKey,
    isAuthConfigured: hasUrl && Boolean(anonKey),
    isServiceConfigured: hasUrl && Boolean(serviceRoleKey),
  };
}

let cachedServiceClient: SupabaseClient | null = null;

export function getSupabaseServiceClient(): SupabaseClient | null {
  const cfg = getServerSupabaseConfig();
  if (!cfg.isServiceConfigured) return null;
  if (!cachedServiceClient) {
    cachedServiceClient = createClient(cfg.url, cfg.serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
  }
  return cachedServiceClient;
}

export function evaluateDuePendingTierTransition(
  input: {
    role?: AccountRole | string;
    tier: AccountTier;
    tierExpiresAt: string | null;
    pendingTier: 'pro' | 'premium' | string | null;
    pendingTierEffectiveAt: string | null;
    nowMs?: number;
  },
  optionalNowMs?: number
): {
  due: boolean;
  shouldApply: boolean;
  nextTier: AccountTier;
  nextPendingTier: 'pro' | 'premium' | null;
  nextPendingTierEffectiveAt: string | null;
} {
  const nowMs = optionalNowMs ?? input.nowMs ?? Date.now();
  const normalizedPending = normalizePendingTier(input.pendingTier);
  if (!normalizedPending || !input.pendingTierEffectiveAt) {
    return {
      due: false,
      shouldApply: false,
      nextTier: input.tier,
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
    nextTier: input.tier,
    nextPendingTier: normalizedPending,
    nextPendingTierEffectiveAt: input.pendingTierEffectiveAt,
  };
}

export function getEntitlements(
  profile: {
    role: AccountRole;
    tier: AccountTier;
    tierExpiresAt: string | null;
    trialStartedAt: string | null;
    trialEndsAt: string | null;
    suspended?: boolean;
    emailConfirmed?: boolean;
  },
  emailConfirmedParam?: boolean,
  nowMs: number = Date.now()
): EntitlementSummary {
  const emailConfirmed = emailConfirmedParam ?? profile.emailConfirmed ?? true;
  if (profile.role === 'admin' && !profile.suspended) {
    return {
      status: 'admin',
      hasModelAccess: true,
      isExpired: false,
      emailConfirmed,
      trialStartedAt: profile.trialStartedAt,
      trialEndsAt: profile.trialEndsAt,
      trialDaysRemaining: 999,
    };
  }

  if (!emailConfirmed) {
    return {
      status: 'unconfirmed',
      hasModelAccess: false,
      isExpired: false,
      emailConfirmed: false,
      trialStartedAt: profile.trialStartedAt,
      trialEndsAt: profile.trialEndsAt,
      trialDaysRemaining: 0,
    };
  }

  const tierExpMs = profile.tierExpiresAt ? Date.parse(profile.tierExpiresAt) : NaN;
  const isPaidTier = profile.tier === 'pro' || profile.tier === 'premium';
  const hasActivePaid =
    isPaidTier && (!Number.isFinite(tierExpMs) || tierExpMs > nowMs);

  const trialEndMs = profile.trialEndsAt ? Date.parse(profile.trialEndsAt) : NaN;
  const trialMsRemaining = Number.isFinite(trialEndMs) ? trialEndMs - nowMs : 0;
  const trialDaysRemaining =
    trialMsRemaining > 0 ? Math.max(1, Math.ceil(trialMsRemaining / 86_400_000)) : 0;

  if (hasActivePaid && (!Number.isFinite(tierExpMs) || !Number.isFinite(trialEndMs) || tierExpMs >= trialEndMs)) {
    return {
      status: 'active_paid',
      hasModelAccess: !profile.suspended,
      isExpired: false,
      emailConfirmed: true,
      trialStartedAt: profile.trialStartedAt,
      trialEndsAt: profile.trialEndsAt,
      trialDaysRemaining,
    };
  }

  if (trialMsRemaining > 0) {
    return {
      status: 'trial',
      hasModelAccess: !profile.suspended,
      isExpired: false,
      emailConfirmed: true,
      trialStartedAt: profile.trialStartedAt,
      trialEndsAt: profile.trialEndsAt,
      trialDaysRemaining,
    };
  }

  return {
    status: 'expired',
    hasModelAccess: false,
    isExpired: true,
    emailConfirmed: true,
    trialStartedAt: profile.trialStartedAt,
    trialEndsAt: profile.trialEndsAt,
    trialDaysRemaining: 0,
  };
}

function mapRowToServerProfile(row: Record<string, any>): ServerProfileRecord {
  const storedTier = normalizeTier(row.tier);
  return {
    id: String(row.id),
    email: String(row.email || ''),
    displayName: row.display_name ? String(row.display_name) : null,
    role: normalizeRole(row.role),
    tier: storedTier,
    storedTier,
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
  userId: string,
  email: string,
  fallbackDisplayName?: string | null,
  emailConfirmed: boolean = true
): Promise<ServerProfileRecord> {
  const service = getSupabaseServiceClient();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const cleanEmail = email.trim().toLowerCase();
  const cleanName = fallbackDisplayName?.trim() || cleanEmail.split('@')[0] || 'Member';

  if (service) {
    const { data: existing } = await service
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle();

    if (existing) {
      return mapRowToServerProfile(existing);
    }

    const trial = buildInitialTrialAssignment(nowMs);
    const { data: inserted } = await service
      .from('profiles')
      .insert({
        id: userId,
        email: cleanEmail,
        display_name: cleanName,
        role: 'user',
        tier: emailConfirmed ? 'pro' : 'free',
        trial_started_at: trial.trialStartedAt,
        trial_ends_at: trial.trialEndsAt,
        last_sign_in_at: nowIso,
        created_at: nowIso,
      })
      .select('*')
      .single();

    if (inserted) return mapRowToServerProfile(inserted);
  }

  const localRow = getLocalProfileRow(userId);
  if (localRow) return mapRowToServerProfile(localRow);

  const trial = buildInitialTrialAssignment(nowMs);
  return {
    id: userId,
    email: cleanEmail,
    displayName: cleanName,
    role: 'user',
    tier: emailConfirmed ? 'pro' : 'free',
    storedTier: emailConfirmed ? 'pro' : 'free',
    tierExpiresAt: null,
    pendingTier: null,
    pendingTierEffectiveAt: null,
    cancelAtPeriodEnd: false,
    renewalReminderSentAt: null,
    trialStartedAt: trial.trialStartedAt,
    trialEndsAt: trial.trialEndsAt,
    trialReminder5dSentAt: null,
    trialEndedEmailSentAt: null,
    suspended: false,
    suspendedAt: null,
    suspendedReason: null,
    lastSignInAt: nowIso,
    createdAt: nowIso,
  };
}

function buildSessionFromProfile(
  profile: ServerProfileRecord,
  emailConfirmed: boolean,
  authSource: 'supabase' | 'local'
): ServerAuthSession {
  const isAdmin = profile.role === 'admin' && !profile.suspended;
  const entitlements = getEntitlements(profile, emailConfirmed);
  const effectiveTier: AccountTier = isAdmin
    ? 'premium'
    : entitlements.hasModelAccess
    ? profile.tier
    : 'free';

  return {
    user: {
      id: profile.id,
      email: profile.email,
      emailConfirmed,
    },
    profile,
    effectiveTier,
    isExpired: entitlements.isExpired,
    isAdmin,
    entitlements,
    authSource,
  };
}

function extractCookieValueFromHeader(header: string | null, name: string): string | null {
  if (!header) return null;
  const parts = header.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

export async function getServerAuthSession(request?: Request): Promise<ServerAuthSession | null> {
  const cfg = getServerSupabaseConfig();

  if (cfg.isAuthConfigured) {
    try {
      const cookieAdapter = {
        getAll() {
          if (request) {
            const raw = request.headers.get('cookie') || '';
            return raw
              .split(';')
              .map((p) => {
                const idx = p.indexOf('=');
                if (idx === -1) return null;
                return {
                  name: p.slice(0, idx).trim(),
                  value: decodeURIComponent(p.slice(idx + 1).trim()),
                };
              })
              .filter(Boolean) as Array<{ name: string; value: string }>;
          }
          try {
            return cookies().getAll();
          } catch {
            return [];
          }
        },
        setAll(_cookiesToSet: Array<{ name: string; value: string; options: CookieOptions }>) {
          // read-only in RSC / route helper
        },
      };

      const sb = createServerClient(cfg.url, cfg.anonKey, { cookies: cookieAdapter });
      const { data, error } = await sb.auth.getUser();
      if (!error && data?.user) {
        const confirmed = isSupabaseUserConfirmed(data.user);
        const profile = await fetchOrProvisionProfile(
          data.user.id,
          data.user.email || '',
          (data.user.user_metadata?.display_name as string | undefined) || null,
          confirmed
        );
        return buildSessionFromProfile(profile, confirmed, 'supabase');
      }
    } catch {
      // fall through to local session check if allowed
    }
  }

  if (isLocalAuthAllowed() && !isProductionRuntime()) {
    let token: string | null = null;
    if (request) {
      token = extractCookieValueFromHeader(
        request.headers.get('cookie'),
        LOCAL_SESSION_COOKIE_NAME
      );
    } else {
      try {
        token = cookies().get(LOCAL_SESSION_COOKIE_NAME)?.value || null;
      } catch {
        token = null;
      }
    }

    if (token) {
      const payload = await verifyLocalSessionToken(token);
      if (payload) {
        const row = getLocalProfileRow(payload.userId);
        const profile = row
          ? mapRowToServerProfile(row)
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
              renewalReminderSentAt: null,
              trialStartedAt: payload.trialStartedAt,
              trialEndsAt: payload.trialEndsAt,
              trialReminder5dSentAt: null,
              trialEndedEmailSentAt: null,
              suspended: false,
              suspendedAt: null,
              suspendedReason: null,
              lastSignInAt: null,
              createdAt: payload.createdAt,
            };
        return buildSessionFromProfile(profile, true, 'local');
      }
    }

    // Ensure local SQLite is reachable
    void getLocalDatabase();
  }

  return null;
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
        { status: 401, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      ),
    };
  }
  if (session.profile.suspended) {
    return {
      authorized: false,
      errorResponse: NextResponse.json(
        { error: 'Account suspended.', code: 'ACCOUNT_SUSPENDED' },
        { status: 403, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      ),
    };
  }
  return { authorized: true, session };
}

export async function requireAdminApiUser(request?: Request): Promise<ApiAuthResult> {
  const auth = await requireApiUser(request);
  if (!auth.authorized || !auth.session) return auth;
  if (!auth.session.isAdmin || auth.session.profile.role !== 'admin') {
    return {
      authorized: false,
      errorResponse: NextResponse.json(
        { error: 'Forbidden: Admin access required.', code: 'ADMIN_REQUIRED' },
        { status: 403, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      ),
    };
  }
  return auth;
}
