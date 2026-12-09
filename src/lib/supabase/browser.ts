'use client';

import { createBrowserClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';

export const BROWSER_AUTH_TIMEOUT_MS = 3000;

let cachedBrowserClient: SupabaseClient | null = null;

export function getPublicSupabaseConfig(): {
  url: string;
  anonKey: string;
  isConfigured: boolean;
} {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
  const anonKey = (
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    ''
  ).trim();

  const isConfigured = Boolean(
    url &&
      url.startsWith('https://') &&
      !url.includes('your-project-id') &&
      anonKey
  );

  return { url, anonKey, isConfigured };
}

export function isBrowserSupabaseConfigured(): boolean {
  return getPublicSupabaseConfig().isConfigured;
}

function browserFetchWithTimeout(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), BROWSER_AUTH_TIMEOUT_MS);

  if (init?.signal) {
    if (init.signal.aborted) {
      controller.abort();
    } else {
      init.signal.addEventListener('abort', () => controller.abort(), { once: true });
    }
  }

  return fetch(input, { ...init, signal: controller.signal }).finally(() => {
    clearTimeout(timeoutId);
  });
}

export function clearClientAuthCookiesAndStorage(): void {
  if (typeof document !== 'undefined') {
    const rawCookies = document.cookie ? document.cookie.split(';') : [];
    const secureFlag =
      typeof window !== 'undefined' && window.location?.protocol === 'https:'
        ? '; Secure'
        : '';
    for (const part of rawCookies) {
      const eqIdx = part.indexOf('=');
      if (eqIdx === -1) continue;
      const name = part.slice(0, eqIdx).trim();
      if (
        name.startsWith('sb-') ||
        name === 'calibrall_local_session' ||
        name === 'calibrall_auth_next'
      ) {
        document.cookie = `${name}=; Path=/; Max-Age=0; SameSite=Lax${secureFlag}`;
      }
    }
  }
  if (typeof window !== 'undefined') {
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (k && (k.startsWith('sb-') || k.includes('supabase.auth'))) {
          keysToRemove.push(k);
        }
      }
      for (const k of keysToRemove) {
        window.localStorage.removeItem(k);
      }
    } catch {
      // ignore storage errors
    }
  }
}

/**
 * Browser-side Supabase client used STRICTLY for Supabase Authentication flows
 * (sign up, sign in, Google OAuth, password reset, sign out).
 * All picks, fixtures, history, and model outputs are read exclusively via authenticated /api/* routes.
 */
export function getSupabaseBrowserClient(): SupabaseClient | null {
  const { url, anonKey, isConfigured } = getPublicSupabaseConfig();
  if (!isConfigured) return null;
  if (!cachedBrowserClient) {
    const isHttps =
      typeof window !== 'undefined' && window.location?.protocol === 'https:';
    cachedBrowserClient = createBrowserClient(url, anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
      cookieOptions: {
        path: '/',
        sameSite: 'lax',
        maxAge: 400 * 24 * 60 * 60,
        ...(isHttps ? { secure: true } : {}),
      },
      global: {
        fetch: browserFetchWithTimeout,
      },
    });
  }
  return cachedBrowserClient;
}
