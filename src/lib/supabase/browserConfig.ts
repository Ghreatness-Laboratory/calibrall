'use client';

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

export function hasBrowserSupabaseSessionArtifact(): boolean {
  if (typeof document !== 'undefined') {
    const rawCookies = document.cookie ? document.cookie.split(';') : [];
    for (const part of rawCookies) {
      const eqIdx = part.indexOf('=');
      if (eqIdx === -1) continue;
      const name = part.slice(0, eqIdx).trim();
      if (name.startsWith('sb-')) return true;
    }
  }
  if (typeof window !== 'undefined') {
    try {
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (k && (k.startsWith('sb-') || k.includes('supabase.auth'))) {
          return true;
        }
      }
    } catch {
      // ignore storage errors
    }
  }
  return false;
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
