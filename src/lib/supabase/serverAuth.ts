import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  LOCAL_SESSION_COOKIE_NAME,
  isLocalAuthAllowed,
  verifyLocalSessionToken,
} from '@/lib/auth/localSession';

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
  pendingTier?: AccountTier | null;
  pendingTierEffectiveAt?: string | null;
  cancelAtPeriodEnd?: boolean;
  trialStartedAt?: string | null;
  trialEndsAt?: string | null;
  suspended?: boolean;
  createdAt: string;
  updatedAt?: string;
}

export type EntitlementSummary = ServerEntitlements;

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
    emailConfirmed?: boolean;
  };
  profile: ServerProfileRecord;
  effectiveTier: AccountTier;
  isExpired: boolean;
  isAdmin: boolean;
  entitlements: ServerEntitlements;
}

export function getServerSupabaseConfig() {
  const url =
    process.env.SUPABASE_URL?.trim() || process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || '';
  const anonKey =
    process.env.SUPABASE_ANON_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    '';
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';
  const hasRealUrl = Boolean(url && url.startsWith('https://') && !url.includes('your-project-id'));
  return {
    url,
    anonKey,
    serviceRoleKey,
    isAuthConfigured: Boolean(hasRealUrl && anonKey),
    isServiceConfigured: Boolean(hasRealUrl && serviceRoleKey),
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

export function normalizeRole(raw: unknown): AccountRole {
  return String(raw || '').toLowerCase() === 'admin' ? 'admin' : 'user';
}

export function normalizeTier(raw: unknown): AccountTier {
  const val = String(raw || '').toLowerCase();
  if (val === 'premium') return 'premium';
  if (val === 'pro') return 'pro';
  if (val === 'basic') return 'basic';
  return 'free';
}

export function normalizePendingTier(raw: unknown): AccountTier | null {
  if (!raw) return null;
  const val = String(raw).toLowerCase();
  if (val === 'basic' || val === 'pro' || val === 'premium' || val === 'free') {
    return val;
  }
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
} | null | undefined): boolean {
  return Boolean(user?.email_confirmed_at || user?.confirmed_at);
}

export function evaluateDuePendingTierTransition(
  profile: {
    role?: AccountRole | string | null;
    tier?: AccountTier | string | null;
    tierExpiresAt?: string | null;
    pendingTier?: AccountTier | string | null;
    pendingTierEffectiveAt?: string | null;
  },
  now: Date | number = Date.now()
): { due: boolean; nextTier: AccountTier; nextEffectiveAt: string | null } {
  // Callers pass either a Date or a millisecond timestamp.
  const nowMs = now instanceof Date ? now.getTime() : Number(now);
  const current = normalizeTier(profile.tier);
  if (normalizeRole(profile.role) === 'admin') {
    return { due: false, nextTier: current, nextEffectiveAt: null };
  }
  const pending = normalizePendingTier(profile.pendingTier);
  // A scheduled downgrade takes effect on its own date, or when the paid period ends.
  const effIso = profile.pendingTierEffectiveAt || profile.tierExpiresAt || null;
  if (!pending || !effIso) {
    return { due: false, nextTier: current, nextEffectiveAt: null };
  }
  const effMs = Date.parse(effIso);
  if (Number.isFinite(effMs) && effMs <= nowMs) {
    return { due: true, nextTier: pending, nextEffectiveAt: null };
  }
  return { due: false, nextTier: current, nextEffectiveAt: effIso };
}

export function getEntitlements(
  profile: ServerProfileRecord,
  options?: { emailConfirmed?: boolean; now?: Date }
): { effectiveTier: AccountTier; isExpired: boolean; isAdmin: boolean; entitlements: ServerEntitlements } {
  const nowMs = (options?.now ?? new Date()).getTime();
  const emailConfirmed = options?.emailConfirmed ?? true;
  if (profile.suspended) {
    return {
      effectiveTier: 'free',
      isExpired: true,
      isAdmin: false,
      entitlements: {
        status: 'suspended',
        hasModelAccess: false,
        trialStartedAt: profile.trialStartedAt ?? null,
        trialEndsAt: profile.trialEndsAt ?? null,
        trialDaysRemaining: null,
        emailConfirmed,
      },
    };
  }
  if (profile.role === 'admin') {
    return {
      effectiveTier: 'premium',
      isExpired: false,
      isAdmin: true,
      entitlements: {
        status: 'admin',
        hasModelAccess: true,
        trialStartedAt: profile.trialStartedAt ?? null,
        trialEndsAt: profile.trialEndsAt ?? null,
        trialDaysRemaining: null,
        emailConfirmed: true,
      },
    };
  }

  const due = evaluateDuePendingTierTransition(profile, options?.now);
  const baseTier = due.due ? due.nextTier : normalizeTier(profile.tier);
  const expMs = profile.tierExpiresAt ? new Date(profile.tierExpiresAt).getTime() : 0;
  const hasFuturePaidExpiry = expMs > nowMs;

  if (baseTier !== 'free' && expMs > 0 && !hasFuturePaidExpiry) {
    return {
      effectiveTier: 'free',
      isExpired: true,
      isAdmin: false,
      entitlements: {
        status: 'expired',
        // Expired paid users fall back to the Free plan; they are not locked out.
        hasModelAccess: true,
        trialStartedAt: profile.trialStartedAt ?? null,
        trialEndsAt: profile.trialEndsAt ?? null,
        trialDaysRemaining: 0,
        emailConfirmed,
      },
    };
  }

  if (baseTier !== 'free') {
    return {
      effectiveTier: baseTier,
      isExpired: false,
      isAdmin: false,
      entitlements: {
        status: 'paid',
        hasModelAccess: true,
        trialStartedAt: profile.trialStartedAt ?? null,
        trialEndsAt: profile.trialEndsAt ?? null,
        trialDaysRemaining: null,
        emailConfirmed,
      },
    };
  }

  return {
    effectiveTier: 'free',
    isExpired: false,
    isAdmin: false,
    entitlements: {
      status: 'free',
      hasModelAccess: true,
      trialStartedAt: profile.trialStartedAt ?? null,
      trialEndsAt: profile.trialEndsAt ?? null,
      trialDaysRemaining: null,
      emailConfirmed,
    },
  };
}

export async function fetchOrProvisionProfile(
  userId: string,
  email: string,
  fallbackDisplayName?: string | null,
  _emailConfirmed?: boolean
): Promise<ServerProfileRecord> {
  const nowIso = new Date().toISOString();
  const fallback: ServerProfileRecord = {
    id: userId,
    email,
    displayName: fallbackDisplayName ?? null,
    role: 'user',
    tier: 'free',
    storedTier: 'free',
    tierExpiresAt: null,
    pendingTier: null,
    pendingTierEffectiveAt: null,
    cancelAtPeriodEnd: false,
    suspended: false,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const client = getSupabaseServiceClient();
  if (!client) return fallback;

  try {
    const { data: existing } = await client
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle();

    if (existing) {
      return {
        id: existing.id,
        email: existing.email || email,
        displayName: existing.display_name ?? fallbackDisplayName ?? null,
        role: normalizeRole(existing.role),
        tier: normalizeTier(existing.tier),
        storedTier: normalizeTier(existing.tier),
        tierExpiresAt: existing.tier_expires_at ?? null,
        pendingTier: normalizePendingTier(existing.pending_tier),
        pendingTierEffectiveAt: existing.pending_tier_effective_at ?? null,
        cancelAtPeriodEnd: Boolean(existing.cancel_at_period_end),
        trialStartedAt: existing.trial_started_at ?? null,
        trialEndsAt: existing.trial_ends_at ?? null,
        suspended: Boolean(existing.suspended),
        createdAt: existing.created_at || nowIso,
        updatedAt: existing.updated_at || nowIso,
      };
    }

    const { data: inserted } = await client
      .from('profiles')
      .upsert({
        id: userId,
        email,
        display_name: fallbackDisplayName ?? null,
        role: 'user',
        tier: 'free',
      })
      .select('*')
      .maybeSingle();

    if (inserted) {
      return {
        ...fallback,
        id: inserted.id,
        email: inserted.email || email,
        displayName: inserted.display_name ?? fallbackDisplayName ?? null,
        role: normalizeRole(inserted.role),
        tier: normalizeTier(inserted.tier),
        storedTier: normalizeTier(inserted.tier),
        createdAt: inserted.created_at || nowIso,
      };
    }
  } catch {
    // Graceful fallback when database table is unavailable
  }

  return fallback;
}

function readCookieFromRequest(request: Request | undefined, name: string): string | undefined {
  if (request) {
    const raw = request.headers.get('cookie') || '';
    for (const part of raw.split(';')) {
      const idx = part.indexOf('=');
      if (idx === -1) continue;
      if (part.slice(0, idx).trim() === name) {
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
      const supabase = createServerClient(url, anonKey, {
        cookies: {
          getAll() {
            if (request) {
              const raw = request.headers.get('cookie') || '';
              return raw
                .split(';')
                .map((p) => {
                  const idx = p.indexOf('=');
                  if (idx === -1) return null;
                  return { name: p.slice(0, idx).trim(), value: p.slice(idx + 1).trim() };
                })
                .filter(Boolean) as Array<{ name: string; value: string }>;
            }
            try {
              return cookies().getAll();
            } catch {
              return [];
            }
          },
          setAll() {
            // read-only in Server Components
          },
        },
      });
      const { data: { user } } = await supabase.auth.getUser();
      if (user?.id && user?.email) {
        const displayName =
          (user.user_metadata?.display_name as string | undefined) ||
          (user.user_metadata?.full_name as string | undefined) ||
          null;
        const confirmed = isSupabaseUserConfirmed(user);
        const profile = await fetchOrProvisionProfile(user.id, user.email, displayName, confirmed);
        const ent = getEntitlements(profile, { emailConfirmed: confirmed });
        return {
          user: { id: user.id, email: user.email, emailConfirmed: confirmed },
          profile,
          ...ent,
        };
      }
    } catch {
      return null;
    }
  }

  if (isLocalAuthAllowed()) {
    const token = readCookieFromRequest(request, LOCAL_SESSION_COOKIE_NAME);
    const payload = await verifyLocalSessionToken(token);
    if (payload) {
      const profile: ServerProfileRecord = {
        id: payload.userId,
        email: payload.email,
        displayName: payload.displayName,
        role: normalizeRole(payload.role),
        tier: normalizeTier(payload.tier),
        storedTier: normalizeTier(payload.tier),
        tierExpiresAt: payload.tierExpiresAt,
        trialStartedAt: payload.trialStartedAt,
        trialEndsAt: payload.trialEndsAt,
        createdAt: payload.createdAt,
        suspended: false,
      };
      const ent = getEntitlements(profile, { emailConfirmed: true });
      return {
        user: { id: payload.userId, email: payload.email, emailConfirmed: true },
        profile,
        ...ent,
      };
    }
  }

  return null;
}

export async function requireApiUser(request: Request): Promise<
  | { authorized: true; session: ServerAuthSession; errorResponse?: undefined }
  | { authorized: false; session?: undefined; errorResponse: NextResponse }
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
        { error: 'Account suspended.', code: 'ACCOUNT_SUSPENDED' },
        { status: 403, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      ),
    };
  }
  return { authorized: true, session };
}

export async function requireAdminApiUser(request: Request): Promise<
  | { authorized: true; session: ServerAuthSession; errorResponse?: undefined }
  | { authorized: false; session?: undefined; errorResponse: NextResponse }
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
  if (!session.isAdmin || session.profile.role !== 'admin' || session.profile.suspended) {
    return {
      authorized: false,
      errorResponse: NextResponse.json(
        { error: 'Forbidden: Admin access required.', code: 'ADMIN_REQUIRED' },
        { status: 403, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      ),
    };
  }
  return { authorized: true, session };
}
