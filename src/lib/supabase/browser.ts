'use client';

import { createBrowserClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';

let browserClient: SupabaseClient | null = null;

function resolvePublicSupabaseConfig(): { url: string; anonKey: string } {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
  const anonKey = (
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    ''
  ).trim();
  return { url, anonKey };
}

export function isBrowserSupabaseConfigured(): boolean {
  const { url, anonKey } = resolvePublicSupabaseConfig();
  return Boolean(
    url &&
      url.startsWith('https://') &&
      !url.includes('your-project-id') &&
      anonKey
  );
}

export function getSupabaseBrowserClient(): SupabaseClient | null {
  if (typeof window === 'undefined') return null;
  if (!isBrowserSupabaseConfigured()) return null;
  if (!browserClient) {
    const { url, anonKey } = resolvePublicSupabaseConfig();
    browserClient = createBrowserClient(url, anonKey);
  }
  return browserClient;
}

export function clearClientAuthCookiesAndStorage(): void {
  if (typeof document !== 'undefined') {
    const cookies = document.cookie ? document.cookie.split(';') : [];
    for (const c of cookies) {
      const name = c.split('=')[0]?.trim();
      if (!name) continue;
      if (name.startsWith('sb-') || name.includes('supabase') || name.includes('calibrall')) {
        document.cookie = `${name}=; Max-Age=0; path=/`;
      }
    }
  }
  if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
    try {
      const toDelete: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const key = window.localStorage.key(i);
        if (key && (key.startsWith('sb-') || key.includes('supabase.auth'))) {
          toDelete.push(key);
        }
      }
      for (const key of toDelete) {
        window.localStorage.removeItem(key);
      }
    } catch {}
  }
}
