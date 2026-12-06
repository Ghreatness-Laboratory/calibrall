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
import { getSupabaseBrowserClient, isBrowserSupabaseConfigured } from '@/lib/supabase/browser';
import { clearAllClientUserCaches } from '@/lib/storage/userStorage';
import type { AccountRole, AccountTier, EntitlementStatus } from '@/lib/supabase/serverAuth';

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

  const refreshProfile = useCallback(async (): Promise<AuthUserSummary | null> => {
    if (inFlightRefreshRef.current) {
      return inFlightRefreshRef.current;
    }

    const run = (async () => {
      try {
        if (!userRef.current) {
          setIsLoading(true);
        }
        const res = await fetch('/api/account', { cache: 'no-store' });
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
          setUser(nextUser);
          return nextUser;
        }
        userRef.current = null;
        setUser(null);
        return null;
      } catch {
        return null;
      } finally {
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

    if (!initialUser) {
      (async () => {
        try {
          if (supabase) {
            const { data } = await supabase.auth.getSession();
            if (!active) return;
            if (data?.session) {
              await refreshProfile();
              return;
            }
          } else {
            await refreshProfile();
            return;
          }
        } catch {
          // ignore
        } finally {
          if (active && !inFlightRefreshRef.current) {
            setIsLoading(false);
          }
        }
      })();
    }

    if (!supabase) {
      return () => {
        active = false;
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
        await refreshProfile();
      } else if (event === 'TOKEN_REFRESHED') {
        const sameUser = session?.user?.id && userRef.current?.id === session.user.id;
        const recentlyRefreshed = Date.now() - lastRefreshedAtRef.current < 300_000;
        if (!sameUser || !recentlyRefreshed) {
          await refreshProfile();
        }
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [initialUser, refreshProfile]);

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
