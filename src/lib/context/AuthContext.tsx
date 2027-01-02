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
// The profile call can be slow when the host wakes up or the phone just came back online.
const AUTH_PROFILE_TIMEOUT_MS = 12000;
const AUTH_HARD_TIMEOUT_MS = 8000;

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
  pendingTier?: 'basic' | 'pro' | 'premium' | null;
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
      const timeoutId = setTimeout(() => controller.abort(), AUTH_PROFILE_TIMEOUT_MS);
      try {
        if (!userRef.current) {
          setIsLoading(true);
        }
        const res = await fetch('/api/account', {
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!res.ok) {
          // Only a real "not signed in" answer logs the user out. A slow or failing server
          // (timeout, 5xx, host waking up) must not make a signed-in user look signed out.
          if (res.status === 401 || res.status === 403) {
            userRef.current = null;
            setUser(null);
            return null;
          }
          return userRef.current;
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
              (json.profile.isAdmin ? 'admin' : json.profile.isExpired ? 'expired' : 'free'),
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
        // Network error or timeout: keep whoever is already signed in.
        return userRef.current;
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
      }, AUTH_HARD_TIMEOUT_MS);

      (async () => {
        try {
          if (supabase) {
            const sessionRes = await withClientTimeout(
              supabase.auth.getSession(),
              AUTH_SESSION_TIMEOUT_MS
            );
            if (!active) return;
            if (sessionRes.timedOut) {
              return;
            }
            if (sessionRes.value.error) {
              const sErr = sessionRes.value.error as any;
              if (sErr?.status === 401 || sErr?.status === 403 || /invalid|expired|jwt/i.test(String(sErr?.message || ''))) {
                await clearBrokenSessionOnce(supabase);
              }
              return;
            }
            if (sessionRes.value.data?.session) {
              const userRes = await withClientTimeout(
                supabase.auth.getUser(),
                AUTH_SESSION_TIMEOUT_MS
              );
              if (!active) return;
              if (userRes.timedOut) {
                return;
              }
              if (userRes.value.error || !userRes.value.data?.user) {
                const uErr = userRes.value.error as any;
                if (!uErr || uErr?.status === 401 || uErr?.status === 403 || /invalid|expired|jwt|session.*not found/i.test(String(uErr?.message || ''))) {
                  await clearBrokenSessionOnce(supabase);
                }
                return;
              }
              await refreshProfile();
              return;
            }
          } else {
            await refreshProfile();
            return;
          }
        } catch {
          if (supabase) {
            await clearBrokenSessionOnce(supabase);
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
          await clearBrokenSessionOnce(supabase);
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

  // Coming back to the tab (or the network returning) re-checks the session quietly.
  // If the earlier check was cut short, this restores the signed-in view without a manual refresh.
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const recheck = () => {
      if (document.visibilityState === 'hidden') return;
      const stale = Date.now() - lastRefreshedAtRef.current > 120_000;
      if (userRef.current) {
        if (stale) void refreshProfile();
        return;
      }
      // Not shown as signed in: only re-check when a stored session exists, so visitors who
      // are really signed out never see a loading flash.
      const client = isBrowserSupabaseConfigured() ? getSupabaseBrowserClient() : null;
      if (!client) return;
      void withClientTimeout(client.auth.getSession(), AUTH_SESSION_TIMEOUT_MS)
        .then((res) => {
          if (!res.timedOut && res.value.data?.session && !userRef.current) {
            void refreshProfile();
          }
        })
        .catch(() => {});
    };
    document.addEventListener('visibilitychange', recheck);
    window.addEventListener('online', recheck);
    window.addEventListener('pageshow', recheck);
    return () => {
      document.removeEventListener('visibilitychange', recheck);
      window.removeEventListener('online', recheck);
      window.removeEventListener('pageshow', recheck);
    };
  }, [refreshProfile]);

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
