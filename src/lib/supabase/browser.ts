'use client';

import { createBrowserClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';

let cachedBrowserClient: SupabaseClient | null = null;

function getBrowserSupabaseEnv() {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
  const anonKey = (
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    ''
  ).trim();
  return { url, anonKey };
}

export function isBrowserSupabaseConfigured(): boolean {
  const { url, anonKey } = getBrowserSupabaseEnv();
  return Boolean(url && anonKey && /^https?:\/\//i.test(url));
}

export function getSupabaseBrowserClient(): SupabaseClient | null {
  if (typeof window === 'undefined') return null;
  if (!isBrowserSupabaseConfigured()) return null;
  if (cachedBrowserClient) return cachedBrowserClient;
  const { url, anonKey } = getBrowserSupabaseEnv();
  cachedBrowserClient = createBrowserClient(url, anonKey);
  return cachedBrowserClient;
}

export function clearClientAuthCookiesAndStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    const keysToClear: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && (k.startsWith('sb-') || k.startsWith('calibrall_auth'))) {
        keysToClear.push(k);
      }
    }
    keysToClear.forEach((k) => window.localStorage.removeItem(k));
  } catch {
    // ignore storage failures
  }
  try {
    document.cookie.split(';').forEach((cookie) => {
      const eq = cookie.indexOf('=');
      const name = (eq > -1 ? cookie.slice(0, eq) : cookie).trim();
      if (name.startsWith('sb-') || name === 'calibrall_local_session') {
        document.cookie = `${name}=; Path=/; Max-Age=0; SameSite=Lax`;
      }
    });
  } catch {
    // ignore cookie failures
  }
}
