'use client';

import { createBrowserClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';

let cachedBrowserClient: SupabaseClient | null = null;

function readBrowserSupabaseEnv() {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
  const anonKey = (
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    ''
  ).trim();

  const hasValidUrl = Boolean(
    url && url.startsWith('https://') && !url.includes('your-project-id')
  );
  return {
    url,
    anonKey,
    configured: Boolean(hasValidUrl && anonKey),
  };
}

export function isBrowserSupabaseConfigured(): boolean {
  return readBrowserSupabaseEnv().configured;
}

export function getSupabaseBrowserClient(): SupabaseClient | null {
  const { url, anonKey, configured } = readBrowserSupabaseEnv();
  if (!configured) return null;
  if (!cachedBrowserClient) {
    cachedBrowserClient = createBrowserClient(url, anonKey);
  }
  return cachedBrowserClient;
}

export function clearClientAuthCookiesAndStorage(): void {
  if (typeof document !== 'undefined') {
    const rawCookies = document.cookie ? document.cookie.split(';') : [];
    for (const pair of rawCookies) {
      const name = pair.split('=')[0]?.trim();
      if (!name) continue;
      if (name.startsWith('sb-') || name === 'calibrall_tier' || name === 'calibrall_local_session') {
        document.cookie = `${name}=; Path=/; Max-Age=0; SameSite=Lax`;
      }
    }
  }

  if (typeof window !== 'undefined') {
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (k && (k.startsWith('sb-') || k.includes('supabase'))) {
          keysToRemove.push(k);
        }
      }
      for (const k of keysToRemove) {
        window.localStorage.removeItem(k);
      }
    } catch {
      // ignore storage failures
    }
  }
}
