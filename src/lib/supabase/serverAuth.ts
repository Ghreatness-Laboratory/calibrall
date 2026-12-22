import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import {
  LOCAL_SESSION_COOKIE_NAME,
  isLocalAuthAllowed,
  verifyLocalSessionToken,
} from '@/lib/auth/localSession';
import { getLocalProfileRow, provisionInitialLocalProfile } from '@/lib/auth/localAuthDb';
import { getLocalDatabase } from '@/lib/supabase/client';
import { isPaidPlanId } from '@/lib/tiers';

export type AccountRole = 'user' | 'admin';
export type AccountTier = 'free' | 'basic' | 'pro' | 'premium';
export type EntitlementStatus = 'admin' | 'paid' | 'trial' | 'free' | 'expired' | 'suspended';

export interface ServerProfileRecord {
  id: string;
  email: string;
  displayName: string | null;
  role: AccountRole;
  tier: AccountTier;
  storedTier?: AccountTier;
  tierExpiresAt: string | null;
  pendingTier: 'basic' | 'pro' | 'premium' | null;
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

export interface EntitlementSummary {
  status: EntitlementStatus;
  effectiveTier: AccountTier;
  isExpired: boolean;
  hasModelAccess: boolean;
  trialStartedAt: string | null;
  trialEndsAt: string | null;
  trialDaysRemaining: number;
  emailConfirmed: boolean;
}

export interface ServerAuthSession {
  user: {
    id: string;
    email: string;
    emailConfirmed?: boolean;
  };
  profile: ServerProfileRecord;
  effectiveTier: AccountTier;
  isAdmin: boolean;
  isExpired: boolean;
  entitlements: EntitlementSummary;
  authMode: 'supabase' | 'local';
}

export function normalizeRole(input: unknown): AccountRole {
  return String(input || '').toLowerCase() === 'admin' ? 'admin' : 'user';
}

export function normalizeTier(input: unknown): AccountTier {
  const raw = String(input || '').toLowerCase();
  if (raw === 'premium') return 'premium';
  if (raw === 'pro') return 'pro';
  if (raw === 'basic') return 'basic';
  return 'free';
}

export function normalizePendingTier(input: unknown): 'basic' | 'pro' | 'premium' | null {
  const raw = String(input || '').toLowerCase();
  if (raw === 'premium' || raw === 'pro' || raw === 'basic') return raw;
  return null;
}

export function isSafeRedirectPath(input?: string | null): string {
  const raw = String(input || '').trim();
  if (!raw || !raw.startsWith('/') || raw.startsWith('//')) return '/dashboard';
  if (/^\/[a-z]+:/i.test(raw)) return '/dashboard';
  return raw;
}

export function isSupabaseUserConfirmed(user: {
  email_confirmed_at?: string | null;
  confirmed_at?: string | null;
} | null | undefined): boolean {
  if (!user) return false;
  return Boolean(user.email_confirmed_at || user.confirmed_at);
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
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const hasValidUrl = Boolean(url && url.startsWith('https://') && !url.includes('your-project-id'));
  const isAuthConfigured = hasValidUrl && Boolean(anonKey);
  const isServiceConfigured = hasValidUrl && Boolean(serviceRoleKey);
  return { url, anonKey, serviceRoleKey, isAuthConfigured, isServiceConfigured };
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
  input: {
    role?: AccountRole | string | null;
    tier?: AccountTier | string | null;
    tierExpiresAt?: string | null;
    pendingTier?: string | null;
    pendingTierEffectiveAt?: string | null;
  },
  nowMs: number = Date.now()
): { due: boolean; nextTier: AccountTier | null; nextEffectiveAt: string | null } {
  const role = normalizeRole(input.role);
  if (role === 'admin') {
    return { due: false, nextTier: null, nextEffectiveAt: null };
  }
  const pending = normalizePendingTier(input.pendingTier);
  const effIso = input.pendingTierEffectiveAt || input.tierExpiresAt || null;
  if (!pending || !effIso) {
    return { due: false, nextTier: null, nextEffectiveAt: null };
  }
  const effMs = Date.parse(effIso);
  if (Number.isFinite(effMs) && effMs <= nowMs) {
    return { due: true, nextTier: pending, nextEffectiveAt: null };
  }
  return { due: false, nextTier: null, nextEffectiveAt: effIso };
}

export function getEntitlements(
  input: {
    role?: AccountRole | string | null;
    tier?: AccountTier | string | null;
    tierExpiresAt?: string | null;
    trialStartedAt?: string | null;
    trialEndsAt?: string | null;
    suspended?: boolean;
    emailConfirmed?: boolean;
  },
  nowMs: number = Date.now()
): EntitlementSummary {
  const role = normalizeRole(input.role);
  const tier = normalizeTier(input.tier);
  const emailConfirmed = input.emailConfirmed !== false;
  const trialStartedAt = input.trialStartedAt ?? null;
  const trialEndsAt = input.trialEndsAt ?? null;

  if (input.suspended) {
    return {
      status: 'suspended',
      effectiveTier: 'free',
      isExpired: true,
      hasModelAccess: false,
      trialStartedAt,
      trialEndsAt,
      trialDaysRemaining: 0,
      emailConfirmed,
    };
  }

  if (role === 'admin') {
    return {
      status: 'admin',
      effectiveTier: 'premium',
      isExpired: false,
      hasModelAccess: true,
      trialStartedAt,
      trialEndsAt,
      trialDaysRemaining: 0,
      emailConfirmed,
    };
  }

  const tierExpMs = input.tierExpiresAt ? Date.parse(input.tierExpiresAt) : NaN;
  if (isPaidPlanId(tier)) {
    if (!input.tierExpiresAt || (Number.isFinite(tierExpMs) && tierExpMs > nowMs)) {
      return {
        status: 'paid',
        effectiveTier: tier,
        isExpired: false,
        hasModelAccess: true,
        trialStartedAt,
        trialEndsAt,
        trialDaysRemaining: 0,
        emailConfirmed,
      };
    }
    return {
      status: 'expired',
      effectiveTier: 'free',
      isExpired: true,
      hasModelAccess: true,
      trialStartedAt,
      trialEndsAt,
      trialDaysRemaining: 0,
      emailConfirmed,
    };
  }

  const trialExpMs = trialEndsAt ? Date.parse(trialEndsAt) : NaN;
  if (Number.isFinite(trialExpMs) && trialExpMs > nowMs) {
    const days = Math.max(1, Math.ceil((trialExpMs - nowMs) / 86_400_000));
    return {
      status: 'trial',
      effectiveTier: 'pro',
      isExpired: false,
      hasModelAccess: true,
      trialStartedAt,
      trialEndsAt,
      trialDaysRemaining: days,
      emailConfirmed,
    };
  }

  return {
    status: 'free',
    effectiveTier: 'free',
    isExpired: false,
    hasModelAccess: true,
    trialStartedAt,
    trialEndsAt,
    trialDaysRemaining: 0,
    emailConfirmed,
  };
}

function mapProfileRow(row: Record<string, any>): ServerProfileRecord {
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
    pendingTierEffectiveAt: row.pending_tier_effective_at ? String(row.pending_tier_effective_at) : null,
    cancelAtPeriodEnd: Boolean(row.cancel_at_period_end),
    renewalReminderSentAt: row.renewal_reminder_sent_at ? String(row.renewal_reminder_sent_at) : null,
    trialStartedAt: row.trial_started_at ? String(row.trial_started_at) : null,
    trialEndsAt: row.trial_ends_at ? String(row.trial_ends_at) : null,
    trialReminder5dSentAt: row.trial_reminder_5d_sent_at ? String(row.trial_reminder_5d_sent_at) : null,
    trialEndedEmailSentAt: row.trial_ended_email_sent_at ? String(row.trial_ended_email_sent_at) : null,
    suspended: Boolean(row.suspended),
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
  _emailConfirmed?: boolean
): Promise<ServerProfileRecord> {
  const serviceClient = getSupabaseServiceClient();
  if (serviceClient) {
    const { data: existing } = await serviceClient
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle();
    if (existing) {
      return mapProfileRow(existing);
    }
    const cleanName = fallbackDisplayName?.trim() || email.split('@')[0] || 'Member';
    const { data: inserted } = await serviceClient
      .from('profiles')
      .upsert(
        {
          id: userId,
          email: email.trim().toLowerCase(),
          display_name: cleanName,
          role: 'user',
          tier: 'free',
          last_sign_in_at: new Date().toISOString(),
        },
        { onConflict: 'id' }
      )
      .select('*')
      .single();
    if (inserted) return mapProfileRow(inserted);
  }

  const db = getLocalDatabase();
  if (db) {
    const row = provisionInitialLocalProfile(db, {
      userId,
      email,
      displayName: fallbackDisplayName,
    });
    return mapProfileRow(row);
  }

  return mapProfileRow({
    id: userId,
    email,
    display_name: fallbackDisplayName || email.split('@')[0] || 'Member',
    role: 'user',
    tier: 'free',
    created_at: new Date().toISOString(),
  });
}

function readCookieFromRequest(request: Request | undefined, name: string): string | undefined {
  if (request) {
    const header = request.headers.get('cookie') || '';
    for (const part of header.split(';')) {
      const idx = part.indexOf('=');
      if (idx === -1) continue;
      const k = part.slice(0, idx).trim();
      if (k === name) {
        return decodeURIComponent(part.slice(idx + 1).trim());
      }
    }
    return undefined;
  }
  try {
    return cookies().get(name)?.value;
  } catch {
    return undefined;
  }
}

export async function getServerAuthSession(request?: Request): Promise<ServerAuthSession | null> {
  const { url, anonKey, isAuthConfigured } = getServerSupabaseConfig();

  if (isAuthConfigured) {
    try {
      const cookieStore = request ? null : cookies();
      const supabase = createServerClient(url, anonKey, {
        cookies: {
          getAll() {
            if (request) {
              const raw = request.headers.get('cookie') || '';
              return raw
                .split(';')
                .map((p) => p.trim())
                .filter(Boolean)
                .map((p) => {
                  const idx = p.indexOf('=');
                  return {
                    name: idx === -1 ? p : p.slice(0, idx).trim(),
                    value: idx === -1 ? '' : p.slice(idx + 1).trim(),
                  };
                });
            }
            return cookieStore?.getAll() || [];
          },
          setAll(_cookiesToSet: Array<{ name: string; value: string; options: CookieOptions }>) {
            // Read-only context safe no-op
          },
        },
      });
      const { data, error } = await supabase.auth.getUser();
      if (!error && data?.user?.id) {
        const authUser = data.user;
        const confirmed = isSupabaseUserConfirmed(authUser);
        const profile = await fetchOrProvisionProfile(
          authUser.id,
          authUser.email || '',
          authUser.user_metadata?.display_name || authUser.user_metadata?.full_name || null,
          confirmed
        );
        const entitlements = getEntitlements({
          ...profile,
          emailConfirmed: confirmed,
        });
        return {
          user: { id: authUser.id, email: authUser.email || profile.email, emailConfirmed: confirmed },
          profile,
          effectiveTier: entitlements.effectiveTier,
          isAdmin: profile.role === 'admin' && !profile.suspended,
          isExpired: entitlements.isExpired,
          entitlements,
          authMode: 'supabase',
        };
      }
    } catch {
      // fall through to local session check if allowed
    }
  }

  if (isLocalAuthAllowed()) {
    const token = readCookieFromRequest(request, LOCAL_SESSION_COOKIE_NAME);
    const payload = await verifyLocalSessionToken(token);
    if (payload) {
      const row = getLocalProfileRow(payload.userId);
      const profile = row
        ? mapProfileRow(row)
        : mapProfileRow({
            id: payload.userId,
            email: payload.email,
            display_name: payload.displayName,
            role: payload.role,
            tier: payload.tier,
            tier_expires_at: payload.tierExpiresAt,
            trial_started_at: payload.trialStartedAt,
            trial_ends_at: payload.trialEndsAt,
            created_at: payload.createdAt,
          });
      const entitlements = getEntitlements({ ...profile, emailConfirmed: true });
      return {
        user: { id: profile.id, email: profile.email, emailConfirmed: true },
        profile,
        effectiveTier: entitlements.effectiveTier,
        isAdmin: profile.role === 'admin' && !profile.suspended,
        isExpired: entitlements.isExpired,
        entitlements,
        authMode: 'local',
      };
    }
  }

  return null;
}

export async function requireApiUser(request: Request): Promise<
  | { authorized: true; session: ServerAuthSession; errorResponse?: undefined; response?: undefined }
  | { authorized: false; session?: undefined; errorResponse: NextResponse; response: NextResponse }
> {
  const session = await getServerAuthSession(request);
  if (!session) {
    const res = NextResponse.json(
      { error: 'Unauthorized: Authentication required.', code: 'AUTH_REQUIRED' },
      { status: 401, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
    return { authorized: false, errorResponse: res, response: res };
  }
  if (session.profile.suspended) {
    const res = NextResponse.json(
      { error: 'Account suspended.', code: 'ACCOUNT_SUSPENDED' },
      { status: 403, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
    return { authorized: false, errorResponse: res, response: res };
  }
  return { authorized: true, session };
}

export async function requireAdminApiUser(request: Request): Promise<
  | { authorized: true; session: ServerAuthSession; errorResponse?: undefined; response?: undefined }
  | { authorized: false; session?: undefined; errorResponse: NextResponse; response: NextResponse }
> {
  const auth = await requireApiUser(request);
  if (!auth.authorized) return auth;
  if (!auth.session.isAdmin || auth.session.profile.role !== 'admin') {
    const res = NextResponse.json(
      { error: 'Forbidden: Admin access required.', code: 'ADMIN_REQUIRED' },
      { status: 403, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
    return { authorized: false, errorResponse: res, response: res };
  }
  return auth;
}
