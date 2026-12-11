'use client';

import { createBrowserClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  clearClientAuthCookiesAndStorage,
  getPublicSupabaseConfig,
  isBrowserSupabaseConfigured,
} from './browserConfig';

export const BROWSER_AUTH_TIMEOUT_MS = 3000;

export {
  clearClientAuthCookiesAndStorage,
  getPublicSupabaseConfig,
  isBrowserSupabaseConfigured,
};

let cachedBrowserClient: SupabaseClient | null = null;

function browserFetchWithTimeout(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), BROWSER_AUTH_TIMEOUT_MS);

  if (init?.signal) {
    if (init.signal.aborted) {
      controller.abort();
    } else {
      init.signal.addEventListener('abort', () => controller.abort(), { once: true });
    }
  }

  return fetch(input, { ...init, signal: controller.signal }).finally(() => {
    clearTimeout(timeoutId);
  });
}

/**
 * Browser-side Supabase client used STRICTLY for Supabase Authentication flows
 * (sign up, sign in, Google OAuth, password reset, sign out).
 * All picks, fixtures, history, and model outputs are read exclusively via authenticated /api/* routes.
 */
export function getSupabaseBrowserClient(): SupabaseClient | null {
  const { url, anonKey, isConfigured } = getPublicSupabaseConfig();
  if (!isConfigured) return null;
  if (!cachedBrowserClient) {
    cachedBrowserClient = createBrowserClient(url, anonKey, {
      global: {
        fetch: browserFetchWithTimeout,
      },
    });
  }
  return cachedBrowserClient;
}
