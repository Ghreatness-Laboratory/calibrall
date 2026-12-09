'use client';

import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
} from 'react';
import { useRouter } from 'next/navigation';
import {
  clearClientAuthCookiesAndStorage,
  getSupabaseBrowserClient,
  isBrowserSupabaseConfigured,
} from '@/lib/supabase/browser';
import { clearAllClientUserCaches } from '@/lib/storage/userStorage';
import type { AccountRole, AccountTier, EntitlementStatus } from '@/lib/supabase/serverAuth';

const AUTH_SESSION_TIMEOUT_MS = 3000;

function withClientTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number = AUTH_SESSION_TIMEOUT_MS
): Promise<{ timedOut: true; value: null } | { timedOut: false; value: T }> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise.then((value) => ({ timedOut: false as const, value })),
    new Promise<{ timedOut: true; value: null }>((resolve) => {
      timer = setTimeout(() => resolve({ timedOut: true, value: null }), timeoutMs);
    }),
  ]).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
}

export interface AuthUserSummary {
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
  isExpired: boolean;
  isAdmin: boolean;
  entitlementStatus: EntitlementStatus;
  hasModelAccess: boolean;
  trialStartedAt: string | null;
  trialEndsAt: string | null;
  trialDaysRemaining: number;
  emailConfirmed: boolean;
  createdAt: string;
}

interface AuthContextValue {
  user: AuthUserSummary | null;
  isAuthenticated: boolean;
  isAdmin: boolean;
  isLoading: boolean;
  isSupabaseAuthConfigured: boolean;
  refreshProfile: () => Promise<AuthUserSummary | null>;
  signOutAndClearCaches: (redirectTo?: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({
  initialUser,
  isSupabaseAuthConfigured,
  children,
}: {
  initialUser: AuthUserSummary | null;
  isSupabaseAuthConfigured: boolean;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [user, setUser] = useState<AuthUserSummary | null>(initialUser);
  const [isLoading, setIsLoading] = useState<boolean>(() => !initialUser);
  const userRef = useRef<AuthUserSummary | null>(initialUser);
  const lastRefreshedAtRef = useRef<number>(initialUser ? Date.now() : 0);
  const prevInitialUserIdRef = useRef<string | null>(initialUser?.id ?? null);
  const inFlightRefreshRef = useRef<Promise<AuthUserSummary | null> | null>(null);
  const refreshFailureHandledRef = useRef<boolean>(false);

  const clearBrokenSessionOnce = useCallback(async (supabaseClient: ReturnType<typeof getSupabaseBrowserClient>) => {
    if (refreshFailureHandledRef.current) return;
    refreshFailureHandledRef.current = true;
    clearClientAuthCookiesAndStorage();
    if (supabaseClient) {
      await withClientTimeout(
        supabaseClient.auth.signOut({ scope: 'local' }).catch(() => {}),
        1000
      ).catch(() => {});
    }
    userRef.current = null;
    lastRefreshedAtRef.current = 0;
    setUser(null);
    setIsLoading(false);
  }, []);

  const refreshProfile = useCallback(async (): Promise<AuthUserSummary | null> => {
    if (inFlightRefreshRef.current) {
      return inFlightRefreshRef.current;
    }

    const run = (async () => {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), AUTH_SESSION_TIMEOUT_MS);
      try {
        if (!userRef.current) {
          setIsLoading(true);
        }
        const res = await fetch('/api/account', {
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!res.ok) {
          userRef.current = null;
          setUser(null);
          return null;
        }
        const json = await res.json();
        if (json?.profile) {
          const nextUser: AuthUserSummary = {
            id: String(json.profile.id),
            email: String(json.profile.email || json.user?.email || ''),
            displayName: json.profile.displayName || null,
            role: json.profile.role === 'admin' ? 'admin' : 'user',
            tier: json.profile.tier || 'free',
            storedTier: json.profile.storedTier || json.profile.tier || 'free',
            tierExpiresAt: json.profile.tierExpiresAt || null,
            pendingTier: json.profile.pendingTier || null,
            pendingTierEffectiveAt: json.profile.pendingTierEffectiveAt || null,
            cancelAtPeriodEnd: Boolean(json.profile.cancelAtPeriodEnd),
            isExpired: Boolean(json.profile.isExpired),
            isAdmin: Boolean(json.profile.isAdmin),
            entitlementStatus:
              json.profile.entitlementStatus ||
              (json.profile.isAdmin ? 'admin' : json.profile.isExpired ? 'expired' : 'trial'),
            hasModelAccess:
              json.profile.hasModelAccess !== undefined
                ? Boolean(json.profile.hasModelAccess)
                : !json.profile.isExpired,
            trialStartedAt: json.profile.trialStartedAt || null,
            trialEndsAt: json.profile.trialEndsAt || null,
            trialDaysRemaining: Number(json.profile.trialDaysRemaining) || 0,
            emailConfirmed: json.profile.emailConfirmed !== false,
            createdAt: String(json.profile.createdAt || ''),
          };
          userRef.current = nextUser;
          lastRefreshedAtRef.current = Date.now();
          refreshFailureHandledRef.current = false;
          setUser(nextUser);
          return nextUser;
        }
        userRef.current = null;
        setUser(null);
        return null;
      } catch {
        userRef.current = null;
        setUser(null);
        return null;
      } finally {
        clearTimeout(timeoutId);
        inFlightRefreshRef.current = null;
        setIsLoading(false);
      }
    })();

    inFlightRefreshRef.current = run;
    return run;
  }, []);

  useEffect(() => {
    const prevId = prevInitialUserIdRef.current;
    const nextId = initialUser?.id ?? null;
    prevInitialUserIdRef.current = nextId;

    if (initialUser) {
      userRef.current = initialUser;
      lastRefreshedAtRef.current = Date.now();
      setUser(initialUser);
      setIsLoading(false);
    } else if (prevId !== null && nextId === null) {
      userRef.current = null;
      lastRefreshedAtRef.current = 0;
      setUser(null);
    }
  }, [initialUser]);

  const isDefinitiveInvalidRefreshError = useCallback((err: unknown): boolean => {
    const msg = String((err as any)?.message || err || '').toLowerCase();
    const code = String((err as any)?.code || '').toLowerCase();
    const status = Number((err as any)?.status || 0);
    if (
      code === 'refresh_token_not_found' ||
      code === 'invalid_grant' ||
      code === 'session_not_found' ||
      msg.includes('invalid refresh token') ||
      msg.includes('refresh token not found') ||
      msg.includes('already used') ||
      msg.includes('session_not_found')
    ) {
      return true;
    }
    return status === 400 || status === 401 || status === 403;
  }, []);

  useEffect(() => {
    let active = true;
    const browserConfigured = isBrowserSupabaseConfigured();
    const supabase = browserConfigured ? getSupabaseBrowserClient() : null;

    let hardTimeoutId: ReturnType<typeof setTimeout> | undefined;
    if (!initialUser) {
      // Hard 3s ceiling: never stay stuck in "Checking your session..."
      hardTimeoutId = setTimeout(() => {
        if (!active) return;
        userRef.current = null;
        setUser(null);
        setIsLoading(false);
      }, AUTH_SESSION_TIMEOUT_MS);

      (async () => {
        try {
          if (supabase) {
            const sessionRes = await withClientTimeout(
              supabase.auth.getSession(),
              AUTH_SESSION_TIMEOUT_MS
            );
            if (!active) return;
            if (sessionRes.timedOut || sessionRes.value.error) {
              await refreshProfile();
              return;
            }
            if (sessionRes.value.data?.session) {
              const userRes = await withClientTimeout(
                supabase.auth.getUser(),
                AUTH_SESSION_TIMEOUT_MS
              );
              if (!active) return;
              if (userRes.timedOut) {
                await refreshProfile();
                return;
              }
              if (userRes.value.error || !userRes.value.data?.user) {
                const refreshRes = await withClientTimeout(
                  supabase.auth.refreshSession(),
                  AUTH_SESSION_TIMEOUT_MS
                );
                if (!active) return;
                if (refreshRes.timedOut) {
                  await refreshProfile();
                  return;
                }
                const refreshedUser =
                  !refreshRes.value.error
                    ? refreshRes.value.data?.user ?? refreshRes.value.data?.session?.user ?? null
                    : null;
                if (!refreshedUser) {
                  if (isDefinitiveInvalidRefreshError(refreshRes.value.error)) {
                    await clearBrokenSessionOnce(supabase);
                  } else {
                    await refreshProfile();
                  }
                  return;
                }
              }
              await refreshProfile();
              return;
            }
            await refreshProfile();
            return;
          } else {
            await refreshProfile();
            return;
          }
        } catch {
          if (active) {
            await refreshProfile();
          }
        } finally {
          if (hardTimeoutId !== undefined) clearTimeout(hardTimeoutId);
          if (active && !inFlightRefreshRef.current) {
            setIsLoading(false);
          }
        }
      })();
    }

    if (!supabase) {
      return () => {
        active = false;
        if (hardTimeoutId !== undefined) clearTimeout(hardTimeoutId);
      };
    }

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (!active) return;
      if (event === 'SIGNED_OUT') {
        userRef.current = null;
        lastRefreshedAtRef.current = 0;
        setUser(null);
        setIsLoading(false);
        clearClientAuthCookiesAndStorage();
        await clearAllClientUserCaches();
      } else if (event === 'INITIAL_SESSION') {
        if (session) {
          if (userRef.current?.id === session.user.id) {
            setIsLoading(false);
          } else {
            await refreshProfile();
          }
        } else if (!inFlightRefreshRef.current) {
          setIsLoading(false);
        }
      } else if (event === 'SIGNED_IN' || event === 'USER_UPDATED') {
        refreshFailureHandledRef.current = false;
        await refreshProfile();
      } else if (event === 'TOKEN_REFRESHED') {
        if (!session) {
          await refreshProfile();
          return;
        }
        const sameUser = session?.user?.id && userRef.current?.id === session.user.id;
        const recentlyRefreshed = Date.now() - lastRefreshedAtRef.current < 300_000;
        if (!sameUser || !recentlyRefreshed) {
          await refreshProfile();
        }
      }
    });

    return () => {
      active = false;
      if (hardTimeoutId !== undefined) clearTimeout(hardTimeoutId);
      subscription.unsubscribe();
    };
  }, [initialUser, refreshProfile, clearBrokenSessionOnce]);

  const signOutAndClearCaches = useCallback(
    async (redirectTo: string = '/login') => {
      try {
        const supabase = getSupabaseBrowserClient();
        if (supabase) {
          await supabase.auth.signOut().catch(() => {});
        }
        await fetch('/api/auth/logout', { method: 'POST', cache: 'no-store' }).catch(() => {});
      } finally {
        await clearAllClientUserCaches();
        setUser(null);
        router.push(redirectTo);
        router.refresh();
      }
    },
    [router]
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: Boolean(user),
        isAdmin: Boolean(user?.isAdmin),
        isLoading,
        isSupabaseAuthConfigured,
        refreshProfile,
        signOutAndClearCaches,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
