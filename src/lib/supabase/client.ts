import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const supabaseUrl =
  process.env.SUPABASE_URL?.trim() || process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || '';
const supabaseAnonKey =
  process.env.SUPABASE_ANON_KEY?.trim() ||
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
  '';
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';

export const isSupabaseConfigured = Boolean(supabaseUrl && (supabaseServiceKey || supabaseAnonKey));

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseServiceKey || supabaseAnonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
        storageKey: 'calibrall-stateless-client',
      },
    })
  : null;

export function isProductionRuntime(): boolean {
  return process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
}

export function persistenceBackendInfo() {
  const isRemoteSupabase = isSupabaseConfigured;
  return {
    mode: isRemoteSupabase ? 'supabase' : 'memory',
    isRemoteSupabase,
    hasServiceRole: Boolean(supabaseUrl && supabaseServiceKey),
    isConfigured: isRemoteSupabase,
    label: isRemoteSupabase ? 'Supabase' : 'In-memory fallback',
  };
}

export function assertPersistenceConfigured(): void {
  if (!isSupabaseConfigured && isProductionRuntime()) {
    console.warn('[Calibrall] Supabase persistence is not configured — running in degraded mode.');
  }
}

export function assertServiceRoleConfigured(): void {
  if ((!supabaseUrl || !supabaseServiceKey) && isProductionRuntime()) {
    console.warn('[Calibrall] SUPABASE_SERVICE_ROLE_KEY is not configured — admin writes disabled.');
  }
}

/**
 * In-memory stub for local SQLite access (AI Studio runtime has ephemeral filesystem
 * and does not rely on native SQLite binaries).
 */
export function getLocalDatabase(): any | null {
  return null;
}
