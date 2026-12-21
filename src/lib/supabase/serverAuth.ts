import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  getLocalDatabase,
  isSupabaseConfigured,
} from '@/lib/supabase/client';
import {
  verifyLocalSessionToken,
  LOCAL_SESSION_COOKIE_NAME,
} from '@/lib/auth/localSession';
import { getLocalProfileRow } from '@/lib/auth/localAuthDb';
import { isPaidPlanId, MS_PER_DAY, type AccountTierId, type PaidPlanId } from '@/lib/tiers';

export type AccountRole = 'user' | 'admin';
export type AccountTier = AccountTierId;
export type EntitlementStatus = 'active' | 'free' | 'expired' | 'suspended' | 'admin' | 'trial';

export interface ServerProfileRecord {
  id: string;
  email: string;
  displayName: string | null;
  role: AccountRole;
  tier: AccountTier;
  storedTier: AccountTier;
  tierExpiresAt: string | null;
  pendingTier: PaidPlanId | null;
  pendingTierEffectiveAt: string | null;
  cancelAtPeriodEnd: boolean;
  trialStartedAt: string | null;
  trialEndsAt: string | null;
  suspended: boolean;
  suspendedAt?: string | null;
  suspendedReason?: string | null;
  createdAt: string;
  lastSignInAt?: string | null;
}

export interface EntitlementSummary {
  status: EntitlementStatus;
  hasModelAccess: boolean;
  effectiveTier: AccountTier;
  isExpired: boolean;
  trialStartedAt: string | null;
  trialEndsAt: string | null;
  trialDaysRemaining: number | null;
  emailConfirmed: boolean;
}

export interface ServerAuthSession {
  user: {
    id: string;
    email: string;
  };
  profile: ServerProfileRecord;
  effectiveTier: AccountTier;
  isAdmin: boolean;
  isExpired: boolean;
  entitlements: EntitlementSummary;
  authMode: 'supabase' | 'local';
}

export function normalizeRole(raw: unknown): AccountRole {
  return String(raw || '').toLowerCase().trim() === 'admin' ? 'admin' : 'user';
}

export function normalizeTier(raw: unknown): AccountTier {
  const s = String(raw || '').toLowerCase().trim();
  if (s === 'premium') return 'premium';
  if (s === 'pro') return 'pro';
  if (s === 'basic') return 'basic';
  return 'free';
}

export function normalizePendingTier(raw: unknown): PaidPlanId | null {
  const s = String(raw || '').toLowerCase().trim();
  return isPaidPlanId(s) ? s : null;
}

export function isSafeRedirectPath(raw: string | null | undefined, fallback = '/fixtures'): string {
  if (!raw || typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return fallback;
  }
  return trimmed;
}

export function isSupabaseUserConfirmed(user: {
  email_confirmed_at?: string | null;
  confirmed_at?: string | null;
} | null | undefined): boolean {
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
    process.env.SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    ''
  ).trim();
  const anonKey = (
    process.env.SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    ''
  ).trim();
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const isAuthConfigured = Boolean(url && anonKey && /^https?:\/\//i.test(url));
  return { url, anonKey, serviceRoleKey, isAuthConfigured };
}

let cachedServiceClient: SupabaseClient | null = null;
export function getSupabaseServiceClient(): SupabaseClient | null {
  const { url, serviceRoleKey } = getServerSupabaseConfig();
  if (!url || !serviceRoleKey || !/^https?:\/\//i.test(url)) return null;
  if (cachedServiceClient) return cachedServiceClient;
  cachedServiceClient = createClient(url, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
  return cachedServiceClient;
}

export function evaluateDuePendingTierTransition(
  profile: {
    role?: string | null;
    tier?: string | null;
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
  const effRaw = profile.pendingTierEffectiveAt || profile.tierExpiresAt;
  if (!effRaw) return { due: false, nextTier: null };
  const effMs = Date.parse(String(effRaw));
  if (!Number.isFinite(effMs) || effMs > nowMs) {
    return { due: false, nextTier: null };
  }
  return { due: true, nextTier: pending };
}

export function getEntitlements(input: {
  role?: AccountRole | string | null;
  tier?: AccountTier | string | null;
  tierExpiresAt?: string | null;
  trialStartedAt?: string | null;
  trialEndsAt?: string | null;
  suspended?: boolean;
  emailConfirmed?: boolean;
  nowMs?: number;
}): EntitlementSummary {
  const nowMs = input.nowMs ?? Date.now();
  const role = normalizeRole(input.role);
  const storedTier = normalizeTier(input.tier);
  const emailConfirmed = input.emailConfirmed ?? true;

  if (input.suspended) {
    return {
      status: 'suspended',
      hasModelAccess: false,
      effectiveTier: 'free',
      isExpired: true,
      trialStartedAt: input.trialStartedAt ?? null,
      trialEndsAt: input.trialEndsAt ?? null,
      trialDaysRemaining: null,
      emailConfirmed,
    };
  }

  if (role === 'admin') {
    return {
      status: 'admin',
      hasModelAccess: true,
      effectiveTier: 'premium',
      isExpired: false,
      trialStartedAt: null,
      trialEndsAt: null,
      trialDaysRemaining: null,
      emailConfirmed: true,
    };
  }

  const expMs = input.tierExpiresAt ? Date.parse(String(input.tierExpiresAt)) : NaN;
  if (isPaidPlanId(storedTier)) {
    const active = Number.isFinite(expMs) && expMs > nowMs;
    if (active) {
      return {
        status: 'active',
        hasModelAccess: true,
        effectiveTier: storedTier,
        isExpired: false,
        trialStartedAt: input.trialStartedAt ?? null,
        trialEndsAt: input.tierExpiresAt ?? null,
        trialDaysRemaining: Math.ceil((expMs - nowMs) / MS_PER_DAY),
        emailConfirmed,
      };
    }
    return {
      status: 'free',
      hasModelAccess: true,
      effectiveTier: 'free',
      isExpired: true,
      trialStartedAt: input.trialStartedAt ?? null,
      trialEndsAt: input.trialEndsAt ?? null,
      trialDaysRemaining: null,
      emailConfirmed,
    };
  }

  return {
    status: 'free',
    hasModelAccess: true,
    effectiveTier: 'free',
    isExpired: false,
    trialStartedAt: input.trialStartedAt ?? null,
    trialEndsAt: input.trialEndsAt ?? null,
    trialDaysRemaining: null,
    emailConfirmed,
  };
}

function mapRowToProfile(row: Record<string, any>): ServerProfileRecord {
  const role = normalizeRole(row.role);
  const storedTier = normalizeTier(row.tier);
  const transition = evaluateDuePendingTierTransition({
    role,
    tier: storedTier,
    tierExpiresAt: row.tier_expires_at ?? null,
    pendingTier: row.pending_tier ?? null,
    pendingTierEffectiveAt: row.pending_tier_effective_at ?? null,
  });
  const effectiveStored = transition.due && transition.nextTier ? transition.nextTier : storedTier;
  return {
    id: String(row.id),
    email: String(row.email || ''),
    displayName: row.display_name ? String(row.display_name) : null,
    role,
    tier: effectiveStored,
    storedTier: effectiveStored,
    tierExpiresAt: row.tier_expires_at ? String(row.tier_expires_at) : null,
    pendingTier: transition.due ? null : normalizePendingTier(row.pending_tier),
    pendingTierEffectiveAt:
      transition.due || !row.pending_tier_effective_at
        ? null
        : String(row.pending_tier_effective_at),
    cancelAtPeriodEnd: Boolean(row.cancel_at_period_end === 1 || row.cancel_at_period_end === true),
    trialStartedAt: row.trial_started_at ? String(row.trial_started_at) : null,
    trialEndsAt: row.trial_ends_at ? String(row.trial_ends_at) : null,
    suspended: Boolean(row.suspended === 1 || row.suspended === true),
    suspendedAt: row.suspended_at ? String(row.suspended_at) : null,
    suspendedReason: row.suspended_reason ? String(row.suspended_reason) : null,
    createdAt: String(row.created_at || new Date().toISOString()),
    lastSignInAt: row.last_sign_in_at ? String(row.last_sign_in_at) : null,
  };
}

export async function fetchOrProvisionProfile(
  userId: string,
  email: string,
  fallbackDisplayName?: string | null,
  _emailConfirmed?: boolean
): Promise<ServerProfileRecord> {
  const sc = getSupabaseServiceClient();
  const nowIso = new Date().toISOString();
  const cleanEmail = (email || '').trim().toLowerCase();
  const cleanName = fallbackDisplayName?.trim() || cleanEmail.split('@')[0] || 'Member';

  if (sc && isSupabaseConfigured) {
    const { data: existing } = await sc
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle();
    if (existing) {
      return mapRowToProfile(existing);
    }
    const { data: inserted } = await sc
      .from('profiles')
      .insert({
        id: userId,
        email: cleanEmail,
        display_name: cleanName,
        role: 'user',
        tier: 'free',
        last_sign_in_at: nowIso,
        created_at: nowIso,
      })
      .select('*')
      .maybeSingle();
    if (inserted) return mapRowToProfile(inserted);
  }

  const db = getLocalDatabase();
  if (db) {
    const existing = getLocalProfileRow(userId);
    if (existing) return mapRowToProfile(existing);
    try {
      db.prepare(
        `INSERT OR IGNORE INTO profiles (id, email, display_name, role, tier, last_sign_in_at, created_at)
         VALUES (?, ?, ?, 'user', 'free', ?, ?)`
      ).run(userId, cleanEmail, cleanName, nowIso, nowIso);
      const created = getLocalProfileRow(userId);
      if (created) return mapRowToProfile(created);
    } catch {
      // fall through
    }
  }

  return {
    id: userId,
    email: cleanEmail,
    displayName: cleanName,
    role: 'user',
    tier: 'free',
    storedTier: 'free',
    tierExpiresAt: null,
    pendingTier: null,
    pendingTierEffectiveAt: null,
    cancelAtPeriodEnd: false,
    trialStartedAt: null,
    trialEndsAt: null,
    suspended: false,
    createdAt: nowIso,
  };
}

function parseCookieHeader(header: string | null): Array<{ name: string; value: string }> {
  if (!header) return [];
  return header
    .split(';')
    .map((part) => {
      const idx = part.indexOf('=');
      if (idx === -1) return null;
      return {
        name: part.slice(0, idx).trim(),
        value: decodeURIComponent(part.slice(idx + 1).trim()),
      };
    })
    .filter((c): c is { name: string; value: string } => Boolean(c && c.name));
}

export async function getServerAuthSession(
  request?: Request
): Promise<ServerAuthSession | null> {
  try {
    let cookieList: Array<{ name: string; value: string }> = [];
    if (request) {
      cookieList = parseCookieHeader(request.headers.get('cookie'));
    } else {
      try {
        const cookieStore = cookies();
        cookieList = cookieStore.getAll().map((c) => ({ name: c.name, value: c.value }));
      } catch {
        cookieList = [];
      }
    }

    const { url, anonKey, isAuthConfigured } = getServerSupabaseConfig();
    if (isAuthConfigured) {
      const client = createServerClient(url, anonKey, {
        cookies: {
          getAll: () => cookieList,
          setAll: (_toSet: Array<{ name: string; value: string; options: CookieOptions }>) => {
            // read-only context
          },
        },
      });
      const { data, error } = await client.auth.getUser();
      if (!error && data?.user?.id) {
        const profile = await fetchOrProvisionProfile(
          data.user.id,
          data.user.email || '',
          (data.user.user_metadata?.display_name as string | undefined) ||
            (data.user.user_metadata?.full_name as string | undefined) ||
            null,
          isSupabaseUserConfirmed(data.user)
        );
        const entitlements = getEntitlements({
          role: profile.role,
          tier: profile.storedTier,
          tierExpiresAt: profile.tierExpiresAt,
          trialStartedAt: profile.trialStartedAt,
          trialEndsAt: profile.trialEndsAt,
          suspended: profile.suspended,
          emailConfirmed: isSupabaseUserConfirmed(data.user),
        });
        return {
          user: { id: data.user.id, email: data.user.email || profile.email },
          profile,
          effectiveTier: entitlements.effectiveTier,
          isAdmin: profile.role === 'admin' && !profile.suspended,
          isExpired: entitlements.isExpired,
          entitlements,
          authMode: 'supabase',
        };
      }
    }

    // Fallback: verify local signed session cookie
    const localCookie = cookieList.find((c) => c.name === LOCAL_SESSION_COOKIE_NAME)?.value;
    if (!localCookie) return null;
    const payload = verifyLocalSessionToken(localCookie);
    if (!payload) return null;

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
          pendingTier: null,
          pendingTierEffectiveAt: null,
          cancelAtPeriodEnd: false,
          trialStartedAt: payload.trialStartedAt,
          trialEndsAt: payload.trialEndsAt,
          suspended: false,
          createdAt: payload.createdAt,
        };

    const entitlements = getEntitlements({
      role: profile.role,
      tier: profile.storedTier,
      tierExpiresAt: profile.tierExpiresAt,
      trialStartedAt: profile.trialStartedAt,
      trialEndsAt: profile.trialEndsAt,
      suspended: profile.suspended,
      emailConfirmed: true,
    });

    return {
      user: { id: profile.id, email: profile.email },
      profile,
      effectiveTier: entitlements.effectiveTier,
      isAdmin: profile.role === 'admin' && !profile.suspended,
      isExpired: entitlements.isExpired,
      entitlements,
      authMode: 'local',
    };
  } catch {
    return null;
  }
}

export async function requireApiUser(request: Request): Promise<
  | { authorized: true; session: ServerAuthSession }
  | { authorized: false; errorResponse: NextResponse }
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
  if (session.profile.suspended) {
    return {
      authorized: false,
      errorResponse: NextResponse.json(
        { error: 'Forbidden: Account suspended.', code: 'ACCOUNT_SUSPENDED' },
        { status: 403, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      ),
    };
  }
  return { authorized: true, session };
}

export async function requireAdminApiUser(request: Request): Promise<
  | { authorized: true; session: ServerAuthSession }
  | { authorized: false; errorResponse: NextResponse }
> {
  const auth = await requireApiUser(request);
  if (!auth.authorized) return auth;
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
