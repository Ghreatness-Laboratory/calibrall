import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  LOCAL_SESSION_COOKIE_NAME,
  isLocalAuthAllowed,
  verifyLocalSessionToken,
} from '@/lib/auth/localSession';
import { getLocalProfileRow, provisionInitialLocalProfile } from '@/lib/auth/localAuthDb';
import { getLocalDatabase } from '@/lib/supabase/client';
import { buildInitialTrialAssignment, MS_PER_DAY } from '@/lib/supabase/authCore';

export type AccountRole = 'user' | 'admin';
export type AccountTier = 'free' | 'pro' | 'premium';
export type EntitlementStatus = 'free' | 'trial' | 'active' | 'paid' | 'expired' | 'admin' | 'unconfirmed';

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

export interface ServerEntitlements {
  status: EntitlementStatus;
  hasModelAccess: boolean;
  trialStartedAt: string | null;
  trialEndsAt: string | null;
  trialDaysRemaining: number | null;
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

export function normalizeRole(input: unknown): AccountRole {
  return String(input || '').trim().toLowerCase() === 'admin' ? 'admin' : 'user';
}

export function normalizeTier(input: unknown): AccountTier {
  const raw = String(input || '').trim().toLowerCase();
  if (raw === 'premium') return 'premium';
  if (raw === 'pro') return 'pro';
  return 'free';
}

export function normalizePendingTier(input: unknown): 'pro' | 'premium' | null {
  const raw = String(input || '').trim().toLowerCase();
  if (raw === 'premium') return 'premium';
  if (raw === 'pro') return 'pro';
  return null;
}

export function isSafeRedirectPath(raw: unknown): string {
  if (typeof raw !== 'string') return '/fixtures';
  const trimmed = raw.trim();
  if (!trimmed || !trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) {
    return '/fixtures';
  }
  return trimmed;
}

export function isSupabaseUserConfirmed(
  user: { email_confirmed_at?: string | null; confirmed_at?: string | null } | null | undefined
): boolean {
  if (!user) return false;
  return Boolean(user.email_confirmed_at || user.confirmed_at);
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
  const validUrl = Boolean(url && url.startsWith('https://') && !url.includes('your-project-id'));
  return {
    url,
    anonKey,
    serviceRoleKey,
    isAuthConfigured: validUrl && Boolean(anonKey),
    isServiceConfigured: validUrl && Boolean(serviceRoleKey),
  };
}

let cachedServiceClient: SupabaseClient | null = null;

export function getSupabaseServiceClient(): SupabaseClient | null {
  const { url, serviceRoleKey, isServiceConfigured } = getServerSupabaseConfig();
  if (!isServiceConfigured) return null;
  if (!cachedServiceClient) {
    cachedServiceClient = createClient(url, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return cachedServiceClient;
}

export function evaluateDuePendingTierTransition(
  profile: {
    role?: AccountRole | string;
    tier: AccountTier | string;
    tierExpiresAt?: string | null;
    pendingTier?: 'pro' | 'premium' | string | null;
    pendingTierEffectiveAt?: string | null;
    cancelAtPeriodEnd?: boolean;
    [key: string]: any;
  },
  nowMs: number = Date.now()
): {
  due: boolean;
  changed: boolean;
  nextTier: AccountTier;
  nextPendingTier: 'pro' | 'premium' | null;
  nextPendingTierEffectiveAt: string | null;
} {
  const currentTier = normalizeTier(profile.tier);
  const pending = profile.pendingTier ? normalizePendingTier(profile.pendingTier) : null;
  const effIso = profile.pendingTierEffectiveAt || null;
  if (!pending || !effIso || normalizeRole(profile.role) === 'admin') {
    return {
      due: false,
      changed: false,
      nextTier: currentTier,
      nextPendingTier: pending,
      nextPendingTierEffectiveAt: effIso,
    };
  }
  const effMs = Date.parse(effIso);
  if (Number.isFinite(effMs) && effMs <= nowMs) {
    return {
      due: true,
      changed: true,
      nextTier: pending,
      nextPendingTier: null,
      nextPendingTierEffectiveAt: null,
    };
  }
  return {
    due: false,
    changed: false,
    nextTier: currentTier,
    nextPendingTier: pending,
    nextPendingTierEffectiveAt: effIso,
  };
}

export function getEntitlements(
  profile: Partial<ServerProfileRecord> & { emailConfirmed?: boolean },
  emailConfirmedArg?: boolean,
  nowMs: number = Date.now()
): {
  effectiveTier: AccountTier;
  isExpired: boolean;
  isAdmin: boolean;
  status: EntitlementStatus;
  hasModelAccess: boolean;
  trialStartedAt: string | null;
  trialEndsAt: string | null;
  trialDaysRemaining: number | null;
  emailConfirmed: boolean;
  entitlements: ServerEntitlements;
} {
  const emailConfirmed = emailConfirmedArg ?? profile.emailConfirmed ?? true;
  const isAdmin = profile.role === 'admin' && !profile.suspended;
  if (isAdmin) {
    const entitlements: ServerEntitlements = {
      status: 'admin',
      hasModelAccess: true,
      trialStartedAt: profile.trialStartedAt,
      trialEndsAt: profile.trialEndsAt,
      trialDaysRemaining: null,
      emailConfirmed,
    };
    return { effectiveTier: 'premium', isExpired: false, isAdmin: true, ...entitlements, entitlements };
  }

  if (profile.suspended) {
    const entitlements: ServerEntitlements = {
      status: 'expired',
      hasModelAccess: false,
      trialStartedAt: profile.trialStartedAt,
      trialEndsAt: profile.trialEndsAt,
      trialDaysRemaining: 0,
      emailConfirmed,
    };
    return { effectiveTier: 'free', isExpired: true, isAdmin: false, ...entitlements, entitlements };
  }

  const paidExpMs = profile.tierExpiresAt ? Date.parse(profile.tierExpiresAt) : NaN;
  const hasActivePaid =
    (profile.tier === 'pro' || profile.tier === 'premium') &&
    (profile.tierExpiresAt
      ? Number.isFinite(paidExpMs) && paidExpMs > nowMs
      : !profile.trialEndsAt);

  if (hasActivePaid) {
    const entitlements: ServerEntitlements = {
      status: 'paid',
      hasModelAccess: true,
      trialStartedAt: null,
      trialEndsAt: null,
      trialDaysRemaining: null,
      emailConfirmed,
    };
    return { effectiveTier: profile.tier, isExpired: false, isAdmin: false, ...entitlements, entitlements };
  }

  if (!emailConfirmed) {
    const entitlements: ServerEntitlements = {
      status: 'unconfirmed',
      hasModelAccess: false,
      trialStartedAt: null,
      trialEndsAt: null,
      trialDaysRemaining: null,
      emailConfirmed: false,
    };
    return { effectiveTier: 'free', isExpired: false, isAdmin: false, ...entitlements, entitlements };
  }

  // Legacy existing users still inside an unexpired trial keep access only until trialEndsAt;
  // never extend or upgrade them. Once ended, they drop straight to the Free plan.
  const trialEndMs = profile.trialEndsAt ? Date.parse(profile.trialEndsAt) : NaN;
  if (!profile.tierExpiresAt && Number.isFinite(trialEndMs) && trialEndMs > nowMs) {
    const daysRemaining = Math.max(1, Math.ceil((trialEndMs - nowMs) / MS_PER_DAY));
    const entitlements: ServerEntitlements = {
      status: 'trial',
      hasModelAccess: true,
      trialStartedAt: profile.trialStartedAt ?? null,
      trialEndsAt: profile.trialEndsAt ?? null,
      trialDaysRemaining: daysRemaining,
      emailConfirmed: true,
    };
    return { effectiveTier: 'pro', isExpired: false, isAdmin: false, ...entitlements, entitlements };
  }

  const entitlements: ServerEntitlements = {
    status: 'free',
    hasModelAccess: true,
    trialStartedAt: null,
    trialEndsAt: null,
    trialDaysRemaining: 0,
    emailConfirmed: true,
  };
  return { effectiveTier: 'free', isExpired: false, isAdmin: false, ...entitlements, entitlements };
}

function mapRowToProfile(row: Record<string, any>, fallbackEmail: string): ServerProfileRecord {
  const tier = normalizeTier(row.tier);
  return {
    id: String(row.id),
    email: String(row.email || fallbackEmail || ''),
    displayName: row.display_name ? String(row.display_name) : null,
    role: normalizeRole(row.role),
    tier,
    storedTier: tier,
    tierExpiresAt: row.tier_expires_at ? String(row.tier_expires_at) : null,
    pendingTier: normalizePendingTier(row.pending_tier),
    pendingTierEffectiveAt: row.pending_tier_effective_at ? String(row.pending_tier_effective_at) : null,
    cancelAtPeriodEnd: Boolean(row.cancel_at_period_end),
    renewalReminderSentAt: row.renewal_reminder_sent_at ? String(row.renewal_reminder_sent_at) : null,
    trialStartedAt: row.trial_started_at ? String(row.trial_started_at) : null,
    trialEndsAt: row.trial_ends_at ? String(row.trial_ends_at) : null,
    trialReminder5dSentAt: row.trial_reminder_5d_sent_at ? String(row.trial_reminder_5d_sent_at) : null,
    trialEndedEmailSentAt: row.trial_ended_email_sent_at ? String(row.trial_ended_email_sent_at) : null,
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
  _emailConfirmed: boolean = true
): Promise<ServerProfileRecord> {
  const serviceClient = getSupabaseServiceClient();
  const normalizedEmail = (email || '').trim().toLowerCase();
  const displayName = fallbackDisplayName?.trim() || normalizedEmail.split('@')[0] || 'Member';
  const nowIso = new Date().toISOString();

  if (serviceClient) {
    const { data: existing } = await serviceClient
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle();

    if (existing) {
      return mapRowToProfile(existing, normalizedEmail);
    }

    const { data: created } = await serviceClient
      .from('profiles')
      .upsert({
        id: userId,
        email: normalizedEmail,
        display_name: displayName,
        role: 'user',
        tier: 'free',
        trial_started_at: null,
        trial_ends_at: null,
        last_sign_in_at: nowIso,
        created_at: nowIso,
      })
      .select('*')
      .single();

    if (created) return mapRowToProfile(created, normalizedEmail);
  }

  const db = getLocalDatabase();
  if (db) {
    const row = provisionInitialLocalProfile(db, {
      userId,
      email: normalizedEmail,
      displayName,
    });
    return mapRowToProfile(row, normalizedEmail);
  }

  const _trial = buildInitialTrialAssignment();
  return {
    id: userId,
    email: normalizedEmail,
    displayName,
    role: 'user',
    tier: 'free',
    storedTier: 'free',
    tierExpiresAt: null,
    pendingTier: null,
    pendingTierEffectiveAt: null,
    cancelAtPeriodEnd: false,
    renewalReminderSentAt: null,
    trialStartedAt: _trial.trialStartedAt,
    trialEndsAt: _trial.trialEndsAt,
    trialReminder5dSentAt: null,
    trialEndedEmailSentAt: null,
    suspended: false,
    suspendedAt: null,
    suspendedReason: null,
    lastSignInAt: nowIso,
    createdAt: nowIso,
  };
}

function readCookieFromRequest(request: Request | undefined, name: string): string | null {
  if (request) {
    const cookieHeader = request.headers.get('cookie') || '';
    for (const part of cookieHeader.split(';')) {
      const idx = part.indexOf('=');
      if (idx === -1) continue;
      const k = part.slice(0, idx).trim();
      if (k === name) {
        return decodeURIComponent(part.slice(idx + 1).trim());
      }
    }
  }
  try {
    return cookies().get(name)?.value ?? null;
  } catch {
    return null;
  }
}

export async function getServerAuthSession(request?: Request): Promise<ServerAuthSession | null> {
  const { url, anonKey, isAuthConfigured } = getServerSupabaseConfig();

  if (isAuthConfigured) {
    try {
      const cookieStore = cookies();
      const supabase = createServerClient(url, anonKey, {
        cookies: {
          getAll() {
            return cookieStore.getAll();
          },
          setAll(_cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
            // Read-only in Server Components
          },
        },
      });
      const { data } = await supabase.auth.getUser();
      if (data?.user?.id) {
        const emailConfirmed = isSupabaseUserConfirmed(data.user);
        const profile = await fetchOrProvisionProfile(
          data.user.id,
          data.user.email || '',
          (data.user.user_metadata?.display_name as string | undefined) || null,
          emailConfirmed
        );
        const ent = getEntitlements(profile, emailConfirmed);
        return {
          user: {
            id: data.user.id,
            email: data.user.email || profile.email,
            emailConfirmed,
          },
          profile,
          effectiveTier: ent.effectiveTier,
          isAdmin: ent.isAdmin,
          isExpired: ent.isExpired,
          entitlements: ent.entitlements,
        };
      }
    } catch {
      // fall through to local session check
    }
  }

  if (isLocalAuthAllowed()) {
    const rawToken = readCookieFromRequest(request, LOCAL_SESSION_COOKIE_NAME);
    const payload = await verifyLocalSessionToken(rawToken);
    if (payload) {
      const row = getLocalProfileRow(payload.userId);
      const profile = row
        ? mapRowToProfile(row, payload.email)
        : mapRowToProfile(
            {
              id: payload.userId,
              email: payload.email,
              display_name: payload.displayName,
              role: payload.role,
              tier: payload.tier,
              tier_expires_at: payload.tierExpiresAt,
              trial_started_at: payload.trialStartedAt,
              trial_ends_at: payload.trialEndsAt,
              created_at: payload.createdAt,
            },
            payload.email
          );
      const ent = getEntitlements(profile, true);
      return {
        user: {
          id: profile.id,
          email: profile.email,
          emailConfirmed: true,
        },
        profile,
        effectiveTier: ent.effectiveTier,
        isAdmin: ent.isAdmin,
        isExpired: ent.isExpired,
        entitlements: ent.entitlements,
      };
    }
  }

  return null;
}

export async function requireApiUser(request?: Request): Promise<
  | { authorized: true; session: ServerAuthSession; errorResponse?: NextResponse }
  | { authorized: false; session?: ServerAuthSession; errorResponse: NextResponse }
> {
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

export async function requireAdminApiUser(request?: Request): Promise<
  | { authorized: true; session: ServerAuthSession; errorResponse?: NextResponse }
  | { authorized: false; session?: ServerAuthSession; errorResponse: NextResponse }
> {
  const session = await getServerAuthSession(request);
  if (!session) {
    return {
      authorized: false,
      errorResponse: NextResponse.json(
        { error: 'Unauthorized: Admin authentication required.', code: 'AUTH_REQUIRED' },
        { status: 401, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      ),
    };
  }
  if (!session.isAdmin || session.profile.role !== 'admin' || session.profile.suspended) {
    return {
      authorized: false,
      errorResponse: NextResponse.json(
        { error: 'Forbidden: Admin privileges required.', code: 'ADMIN_REQUIRED' },
        { status: 403, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      ),
    };
  }
  return { authorized: true, session };
}
