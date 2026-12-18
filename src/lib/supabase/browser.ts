import { createBrowserClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';

let browserClient: SupabaseClient | null = null;

function readPublicSupabaseEnv(): { url: string; anonKey: string; configured: boolean } {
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
      anonKey &&
      !anonKey.includes('your-anon-key')
  );
  return { url, anonKey, configured };
}

export function isBrowserSupabaseConfigured(): boolean {
  return readPublicSupabaseEnv().configured;
}

export function getSupabaseBrowserClient(): SupabaseClient | null {
  if (typeof window === 'undefined') return null;
  const { url, anonKey, configured } = readPublicSupabaseEnv();
  if (!configured) return null;
  if (!browserClient) {
    browserClient = createBrowserClient(url, anonKey);
  }
  return browserClient;
}

export function clearClientAuthCookiesAndStorage(): void {
  if (typeof window === 'undefined') return;

  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (!k) continue;
      if (k.startsWith('sb-') || k.includes('supabase.auth')) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      window.localStorage.removeItem(k);
    }
  } catch {
    // ignore storage errors
  }

  try {
    const sessionKeys: string[] = [];
    for (let i = 0; i < window.sessionStorage.length; i++) {
      const k = window.sessionStorage.key(i);
      if (!k) continue;
      if (k.startsWith('sb-') || k.includes('supabase.auth')) {
        sessionKeys.push(k);
      }
    }
    for (const k of sessionKeys) {
      window.sessionStorage.removeItem(k);
    }
  } catch {
    // ignore storage errors
  }

  try {
    const cookies = document.cookie ? document.cookie.split(';') : [];
    for (const c of cookies) {
      const name = c.split('=')[0]?.trim();
      if (!name) continue;
      if (name.startsWith('sb-') || name === 'calibrall_local_session') {
        document.cookie = `${name}=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax`;
      }
    }
  } catch {
    // ignore cookie errors
  }
}
