'use client';

import { createBrowserClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';

let cachedBrowserClient: SupabaseClient | null = null;

function getBrowserSupabaseConfig(): { url: string; anonKey: string } | null {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
  const anonKey = (
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    ''
  ).trim();

  if (!url || !anonKey || !url.startsWith('https://') || url.includes('your-project-id')) {
    return null;
  }
  return { url, anonKey };
}

export function isBrowserSupabaseConfigured(): boolean {
  return getBrowserSupabaseConfig() !== null;
}

export function getSupabaseBrowserClient(): SupabaseClient | null {
  if (typeof window === 'undefined') return null;
  const cfg = getBrowserSupabaseConfig();
  if (!cfg) return null;

  if (!cachedBrowserClient) {
    cachedBrowserClient = createBrowserClient(cfg.url, cfg.anonKey);
  }
  return cachedBrowserClient;
}

export function clearClientAuthCookiesAndStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    const cookieStr = document.cookie || '';
    const cookies = cookieStr.split(';');
    for (const raw of cookies) {
      const name = raw.split('=')[0]?.trim();
      if (!name) continue;
      if (
        name.startsWith('sb-') ||
        name.includes('supabase') ||
        name === 'calibrall_local_session' ||
        name === 'calibrall_auth_next'
      ) {
        document.cookie = `${name}=; path=/; max-age=0; expires=Thu, 01 Jan 1970 00:00:00 GMT`;
      }
    }
  } catch {
    // ignore
  }
  try {
    for (let i = window.localStorage.length - 1; i >= 0; i--) {
      const key = window.localStorage.key(i);
      if (key && (key.startsWith('sb-') || key.includes('supabase.auth'))) {
        window.localStorage.removeItem(key);
      }
    }
  } catch {
    // ignore
  }
}
