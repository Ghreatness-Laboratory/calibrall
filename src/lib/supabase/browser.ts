'use client';

import { createBrowserClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';

let cachedBrowserClient: SupabaseClient | null = null;

function getBrowserSupabaseConfig(): { url: string; anonKey: string; configured: boolean } {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
  const anonKey = (
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    ''
  ).trim();
  const configured = Boolean(
    url &&
      url.startsWith('https://') &&
      !url.includes('your-project-id') &&
      anonKey
  );
  return { url, anonKey, configured };
}

export function isBrowserSupabaseConfigured(): boolean {
  return getBrowserSupabaseConfig().configured;
}

export function getSupabaseBrowserClient(): SupabaseClient | null {
  if (typeof window === 'undefined') return null;
  const { url, anonKey, configured } = getBrowserSupabaseConfig();
  if (!configured) return null;
  if (!cachedBrowserClient) {
    cachedBrowserClient = createBrowserClient(url, anonKey);
  }
  return cachedBrowserClient;
}

export function clearClientAuthCookiesAndStorage(): void {
  if (typeof document !== 'undefined') {
    const cookies = document.cookie ? document.cookie.split(';') : [];
    for (const part of cookies) {
      const name = part.split('=')[0]?.trim();
      if (!name) continue;
      if (name.startsWith('sb-') || name.startsWith('calibrall_')) {
        document.cookie = `${name}=; Path=/; Max-Age=0; SameSite=Lax`;
      }
    }
  }
  if (typeof window !== 'undefined') {
    try {
      for (const k of Object.keys(window.localStorage)) {
        if (k.startsWith('sb-') || k.includes('supabase')) {
          window.localStorage.removeItem(k);
        }
      }
    } catch {}
  }
}
