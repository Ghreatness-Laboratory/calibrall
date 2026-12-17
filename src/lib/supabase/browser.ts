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
  const validUrl = Boolean(url && url.startsWith('https://') && !url.includes('your-project-id'));
  return {
    url,
    anonKey,
    configured: Boolean(validUrl && anonKey),
  };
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
  if (typeof window === 'undefined') return;
  try {
    const cookies = document.cookie ? document.cookie.split(';') : [];
    for (const raw of cookies) {
      const name = raw.split('=')[0]?.trim();
      if (!name) continue;
      if (name.startsWith('sb-') || name.includes('supabase') || name === 'calibrall_local_session') {
        document.cookie = `${name}=; Max-Age=0; path=/; SameSite=Lax`;
      }
    }
  } catch {
    // ignore
  }
  try {
    for (let i = window.localStorage.length - 1; i >= 0; i--) {
      const key = window.localStorage.key(i);
      if (key && (key.startsWith('sb-') || key.includes('supabase'))) {
        window.localStorage.removeItem(key);
      }
    }
  } catch {
    // ignore
  }
}
