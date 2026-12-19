import { createBrowserClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';

let browserClient: SupabaseClient | null = null;

function readBrowserSupabaseConfig(): { url: string; anonKey: string; configured: boolean } {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || '';
  const anonKey =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    '';
  const configured = Boolean(
    url &&
      anonKey &&
      url.startsWith('https://') &&
      !url.includes('your-project-id')
  );
  return { url, anonKey, configured };
}

export function isBrowserSupabaseConfigured(): boolean {
  return readBrowserSupabaseConfig().configured;
}

export function getSupabaseBrowserClient(): SupabaseClient | null {
  const cfg = readBrowserSupabaseConfig();
  if (!cfg.configured) return null;
  if (!browserClient) {
    browserClient = createBrowserClient(cfg.url, cfg.anonKey);
  }
  return browserClient;
}

export function clearClientAuthCookiesAndStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    const cookies = document.cookie.split(';');
    for (const c of cookies) {
      const eq = c.indexOf('=');
      const name = (eq > -1 ? c.slice(0, eq) : c).trim();
      if (
        name.startsWith('sb-') ||
        name.includes('supabase') ||
        name === 'calibrall_local_session'
      ) {
        document.cookie = `${name}=; Max-Age=0; path=/`;
      }
    }
  } catch {
    // ignore cookie failures
  }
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
