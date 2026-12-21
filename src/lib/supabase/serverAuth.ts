import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  LOCAL_SESSION_COOKIE_NAME,
  isLocalAuthAllowed,
  verifyLocalSessionToken,
} from '@/lib/auth/localSession';
import { getLocalProfileRow } from '@/lib/auth/localAuthDb';
import { MS_PER_DAY } from '@/lib/tiers';
import { sanitizeNextRedirect } from '@/lib/auth/redirectUtils';

export type AccountRole = 'user' | 'admin';
export type AccountTier = 'free' | 'pro' | 'premium';
export type EntitlementStatus = 'free' | 'active' | 'expired' | 'trial' | 'admin' | 'suspended';

export interface ServerProfileRecord {
  id: string;
  email: string;
  displayName: string | null;
  role: AccountRole;
  tier: AccountTier;
  storedTier: AccountTier;
  tierExpiresAt: string | null;
  pendingTier: AccountTier | null;
  pendingTierEffectiveAt: string | null;
  cancelAtPeriodEnd: boolean;
  renewalReminderSentAt?: string | null;
  trialStartedAt: string | null;
  trialEndsAt: string | null;
  suspended: boolean;
  createdAt: string;
}

export interface ServerEntitlements {
  status: EntitlementStatus;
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
    emailConfirmed: boolean;
  };
  profile: ServerProfileRecord;
  effectiveTier: AccountTier;
  isExpired: boolean;
  isAdmin: boolean;
  entitlements: ServerEntitlements;
  source: 'supabase' | 'local';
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
  if (raw === null || raw === undefined || String(raw).trim() === '') return null;
  const s = String(raw).trim().toLowerCase();
  if (s === 'premium') return 'premium';
  if (s === 'pro') return 'pro';
  return null;
}

export function isSafeRedirectPath(
  target: string | null | undefined,
  defaultPath: string = '/dashboard'
): string {
  return sanitizeNextRedirect(target, defaultPath);
}

export function isSupabaseUserConfirmed(user: any): boolean {
  return Boolean(user?.email_confirmed_at || user?.confirmed_at);
}

export function getServerSupabaseConfig(): {
  url: string;
  anonKey: string;
  serviceRoleKey: string;
  isAuthConfigured: boolean;
  isServiceConfigured: boolean;
} {
  const url = (
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.SUPABASE_URL ||
    ''
  ).trim();
  const anonKey = (
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    ''
  ).trim();
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const validUrl = Boolean(url && url.startsWith('https://') && !url.includes('your-project-id'));
  return {
    url: validUrl ? url : '',
    anonKey: validUrl ? anonKey : '',
    serviceRoleKey: validUrl ? serviceRoleKey : '',
    isAuthConfigured: validUrl && Boolean(anonKey),
    isServiceConfigured: validUrl && Boolean(serviceRoleKey),
  };
}

let cachedServiceClient: SupabaseClient | null = null;

export function getSupabaseServiceClient(): SupabaseClient | null {
  const cfg = getServerSupabaseConfig();
  if (!cfg.isServiceConfigured) return null;
  if (!cachedServiceClient) {
    cachedServiceClient = createClient(cfg.url, cfg.serviceRoleKey, {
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
    pendingTier?: AccountTier | string | null;
    pendingTierEffectiveAt?: string | null;
  },
  nowMs: number = Date.now()
): { due: boolean; nextTier: AccountTier | null } {
  const role = normalizeRole(profile.role);
  if (role === 'admin') return { due: false, nextTier: null };
  const pending = normalizePendingTier(profile.pendingTier);
  if (!pending) return { due: false, nextTier: null };
  const effIso = profile.pendingTierEffectiveAt || profile.tierExpiresAt;
  const effMs = effIso ? Date.parse(effIso) : NaN;
  if (Number.isFinite(effMs) && nowMs >= effMs) {
    return { due: true, nextTier: pending };
  }
  return { due: false, nextTier: null };
}

export function getEntitlements(
  profile: ServerProfileRecord,
  emailConfirmed: boolean = true,
  nowMs: number = Date.now()
): {
  effectiveTier: AccountTier;
  isExpired: boolean;
  isAdmin: boolean;
  entitlements: ServerEntitlements;
} {
  const isAdmin = profile.role === 'admin';
  if (profile.suspended) {
    return {
      effectiveTier: 'free',
      isExpired: true,
      isAdmin: false,
      entitlements: {
        status: 'suspended',
        hasModelAccess: false,
        trialStartedAt: profile.trialStartedAt,
        trialEndsAt: profile.trialEndsAt,
        trialDaysRemaining: 0,
        emailConfirmed,
      },
    };
  }
  if (isAdmin) {
    return {
      effectiveTier: 'premium',
      isExpired: false,
      isAdmin: true,
      entitlements: {
        status: 'admin',
        hasModelAccess: true,
        trialStartedAt: profile.trialStartedAt,
        trialEndsAt: profile.trialEndsAt,
        trialDaysRemaining: 0,
        emailConfirmed: true,
      },
    };
  }

  const transition = evaluateDuePendingTierTransition(profile, nowMs);
  const currentTier = transition.due && transition.nextTier ? transition.nextTier : profile.tier;
  const expMs = profile.tierExpiresAt ? Date.parse(profile.tierExpiresAt) : NaN;
  const isPaidTier = currentTier === 'pro' || currentTier === 'premium';
  const isExpired = isPaidTier && Number.isFinite(expMs) && expMs <= nowMs;
  const effectiveTier: AccountTier = isExpired ? 'free' : currentTier;

  const trialEndMs = profile.trialEndsAt ? Date.parse(profile.trialEndsAt) : NaN;
  const trialActive = Number.isFinite(trialEndMs) && trialEndMs > nowMs;
  const trialDaysRemaining = trialActive ? Math.ceil((trialEndMs - nowMs) / MS_PER_DAY) : 0;

  return {
    effectiveTier,
    isExpired,
    isAdmin: false,
    entitlements: {
      status: isExpired ? 'expired' : effectiveTier !== 'free' ? 'active' : 'free',
      hasModelAccess: true,
      trialStartedAt: profile.trialStartedAt,
      trialEndsAt: profile.trialEndsAt,
      trialDaysRemaining,
      emailConfirmed,
    },
  };
}

function mapRowToProfile(row: Record<string, any>): ServerProfileRecord {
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
    pendingTierEffectiveAt: row.pending_tier_effective_at ? String(row.pending_tier_effective_at) : null,
    cancelAtPeriodEnd: Boolean(row.cancel_at_period_end),
    renewalReminderSentAt: row.renewal_reminder_sent_at ? String(row.renewal_reminder_sent_at) : null,
    trialStartedAt: row.trial_started_at ? String(row.trial_started_at) : null,
    trialEndsAt: row.trial_ends_at ? String(row.trial_ends_at) : null,
    suspended: Boolean(row.suspended === true || row.suspended === 1),
    createdAt: String(row.created_at || new Date().toISOString()),
  };
}

export async function fetchOrProvisionProfile(
  userOrId:
    | {
        id: string;
        email?: string | null;
        user_metadata?: Record<string, any>;
      }
    | string,
  emailArg?: string,
  fallbackDisplayName?: string | null,
  _emailConfirmed?: boolean
): Promise<ServerProfileRecord> {
  const user =
    typeof userOrId === 'string'
      ? {
          id: userOrId,
          email: emailArg || '',
          user_metadata: fallbackDisplayName ? { display_name: fallbackDisplayName } : undefined,
        }
      : userOrId;
  const service = getSupabaseServiceClient();
  const fallbackProfile: ServerProfileRecord = {
    id: user.id,
    email: String(user.email || ''),
    displayName:
      fallbackDisplayName ||
      user.user_metadata?.display_name ||
      user.user_metadata?.full_name ||
      String(user.email || '').split('@')[0] ||
      'Member',
    role: 'user',
    tier: 'free',
    storedTier: 'free',
    tierExpiresAt: null,
    pendingTier: null,
    pendingTierEffectiveAt: null,
    cancelAtPeriodEnd: false,
    renewalReminderSentAt: null,
    trialStartedAt: null,
    trialEndsAt: null,
    suspended: false,
    createdAt: new Date().toISOString(),
  };

  if (!service) return fallbackProfile;

  try {
    const { data: existing } = await service
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .maybeSingle();

    if (existing) {
      const mapped = mapRowToProfile(existing);
      if (
        mapped.role !== 'admin' &&
        (mapped.tier === 'pro' || mapped.tier === 'premium') &&
        mapped.tierExpiresAt
      ) {
        const expMs = Date.parse(mapped.tierExpiresAt);
        if (Number.isFinite(expMs) && expMs <= Date.now()) {
          const transition = evaluateDuePendingTierTransition(mapped);
          const nextTier = transition.due && transition.nextTier ? transition.nextTier : 'free';
          const { error: downErr } = await service
            .from('profiles')
            .update({
              tier: nextTier === 'free' ? 'free' : 'free',
              tier_expires_at: null,
              pending_tier: null,
              pending_tier_effective_at: null,
              cancel_at_period_end: false,
            })
            .eq('id', user.id);
          if (!downErr) {
            mapped.tier = 'free';
            mapped.storedTier = 'free';
            mapped.tierExpiresAt = null;
            mapped.pendingTier = null;
            mapped.pendingTierEffectiveAt = null;
            mapped.cancelAtPeriodEnd = false;
          }
        }
      }
      return mapped;
    }

    const nowIso = new Date().toISOString();
    const { data: inserted } = await service
      .from('profiles')
      .insert({
        id: user.id,
        email: fallbackProfile.email,
        display_name: fallbackProfile.displayName,
        role: 'user',
        tier: 'free',
        last_sign_in_at: nowIso,
      })
      .select('*')
      .maybeSingle();

    return inserted ? mapRowToProfile(inserted) : fallbackProfile;
  } catch {
    return fallbackProfile;
  }
}

function parseCookieHeader(header: string | null, name: string): string | null {
  if (!header) return null;
  const parts = header.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

export async function getServerAuthSession(request?: Request): Promise<ServerAuthSession | null> {
  const cfg = getServerSupabaseConfig();

  // 1. Try Supabase Auth when configured
  if (cfg.isAuthConfigured) {
    try {
      const cookieStore = cookies();
      const client = createServerClient(cfg.url, cfg.anonKey, {
        cookies: {
          getAll() {
            return cookieStore.getAll();
          },
          setAll() {
            // Read-only in Server Components
          },
        },
      });
      const {
        data: { user },
      } = await client.auth.getUser();
      if (user) {
        const profile = await fetchOrProvisionProfile(user);
        const emailConfirmed = isSupabaseUserConfirmed(user);
        const ent = getEntitlements(profile, emailConfirmed);
        return {
          user: {
            id: user.id,
            email: String(user.email || profile.email),
            emailConfirmed,
          },
          profile,
          effectiveTier: ent.effectiveTier,
          isExpired: ent.isExpired,
          isAdmin: ent.isAdmin,
          entitlements: ent.entitlements,
          source: 'supabase',
        };
      }
    } catch {
      // Fall through to local auth check if permitted
    }
  }

  // 2. Local SQLite session cookie fallback when Supabase Auth is not configured
  if (!cfg.isAuthConfigured && isLocalAuthAllowed()) {
    let rawToken: string | null = null;
    if (request) {
      rawToken = parseCookieHeader(request.headers.get('cookie'), LOCAL_SESSION_COOKIE_NAME);
    } else {
      try {
        rawToken = cookies().get(LOCAL_SESSION_COOKIE_NAME)?.value || null;
      } catch {
        rawToken = null;
      }
    }
    if (rawToken) {
      const payload = await verifyLocalSessionToken(rawToken);
      if (payload) {
        const row = getLocalProfileRow(payload.userId);
        const profile: ServerProfileRecord = row
          ? mapRowToProfile(row)
          : {
              id: payload.userId,
              email: payload.email,
              displayName: payload.displayName,
              role: normalizeRole(payload.role),
              tier: normalizeTier(payload.tier),
              storedTier: normalizeTier(payload.tier),
              tierExpiresAt: payload.tierExpiresAt || null,
              pendingTier: null,
              pendingTierEffectiveAt: null,
              cancelAtPeriodEnd: false,
              trialStartedAt: payload.trialStartedAt || null,
              trialEndsAt: payload.trialEndsAt || null,
              suspended: false,
              createdAt: payload.createdAt || new Date().toISOString(),
            };
        const ent = getEntitlements(profile, true);
        return {
          user: {
            id: profile.id,
            email: profile.email,
            emailConfirmed: true,
          },
          profile,
          effectiveTier: ent.effectiveTier,
          isExpired: ent.isExpired,
          isAdmin: ent.isAdmin,
          entitlements: ent.entitlements,
          source: 'local',
        };
      }
    }
  }

  return null;
}

export async function requireApiUser(
  request: Request
): Promise<
  | { authorized: true; session: ServerAuthSession; errorResponse: null }
  | { authorized: false; session: null; errorResponse: NextResponse }
> {
  const session = await getServerAuthSession(request);
  if (!session) {
    return {
      authorized: false,
      session: null,
      errorResponse: NextResponse.json(
        { error: 'Authentication required. Please sign in.' },
        { status: 401 }
      ),
    };
  }
  if (session.profile.suspended) {
    return {
      authorized: false,
      session: null,
      errorResponse: NextResponse.json(
        { error: 'Your account has been suspended.' },
        { status: 403 }
      ),
    };
  }
  return { authorized: true, session, errorResponse: null };
}

export async function requireAdminApiUser(
  request: Request
): Promise<
  | { authorized: true; session: ServerAuthSession; errorResponse: null }
  | { authorized: false; session: null; errorResponse: NextResponse }
> {
  const auth = await requireApiUser(request);
  if (!auth.authorized || auth.errorResponse || !auth.session) return auth;
  if (!auth.session.isAdmin || auth.session.profile.role !== 'admin') {
    return {
      authorized: false,
      session: null,
      errorResponse: NextResponse.json(
        { error: 'Administrator access required.' },
        { status: 403 }
      ),
    };
  }
  return auth;
}
