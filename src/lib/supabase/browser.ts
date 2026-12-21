import { createBrowserClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';

const BROWSER_CLIENT_GLOBAL_KEY = '__calibrallSupabaseBrowserClient';

function readBrowserSupabaseConfig(): { url: string; anonKey: string; isConfigured: boolean } {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
  const anonKey = (
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    ''
  ).trim();
  const validUrl = Boolean(url && url.startsWith('https://') && !url.includes('your-project-id'));
  return { url, anonKey, isConfigured: validUrl && Boolean(anonKey) };
}

export function isBrowserSupabaseConfigured(): boolean {
  return readBrowserSupabaseConfig().isConfigured;
}

export function getSupabaseBrowserClient(): SupabaseClient | null {
  if (typeof window === 'undefined') return null;
  const { url, anonKey, isConfigured } = readBrowserSupabaseConfig();
  if (!isConfigured) return null;
  const g = globalThis as unknown as Record<string, SupabaseClient | undefined>;
  if (!g[BROWSER_CLIENT_GLOBAL_KEY]) {
    g[BROWSER_CLIENT_GLOBAL_KEY] = createBrowserClient(url, anonKey);
  }
  return g[BROWSER_CLIENT_GLOBAL_KEY]!;
}

export function clearClientAuthCookiesAndStorage(): void {
  if (typeof document !== 'undefined') {
    const cookies = document.cookie ? document.cookie.split(';') : [];
    for (const raw of cookies) {
      const name = raw.split('=')[0]?.trim();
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
        if (k && (k.startsWith('sb-') || k.includes('supabase.auth'))) {
          keysToRemove.push(k);
        }
      }
      keysToRemove.forEach((k) => window.localStorage.removeItem(k));
    } catch {
      // ignore storage errors
    }
  }
}
