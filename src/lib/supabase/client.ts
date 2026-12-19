import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export type PersistenceBackend = 'supabase' | 'supabase_postgres' | 'local_sqlite' | 'misconfigured';

export interface PersistenceBackendInfo {
  backend: PersistenceBackend;
  isRemoteSupabase: boolean;
  isLocalSqlite: boolean;
  localSqliteAllowed: boolean;
  configured: boolean;
  message: string;
}

function getSupabaseEnv() {
  const url = (
    process.env.SUPABASE_URL?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ||
    ''
  );
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const anonKey = (
    process.env.SUPABASE_ANON_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    ''
  );
  const key = serviceKey || anonKey;
  const hasValidUrl = Boolean(
    url &&
      (url.startsWith('https://') || url.startsWith('http://')) &&
      !url.includes('your-project-id')
  );
  return {
    url,
    key,
    hasValidUrl,
    isConfigured: hasValidUrl && Boolean(key),
  };
}

export function isProductionRuntime(): boolean {
  return process.env.VERCEL === '1' || process.env.VERCEL_ENV === 'production';
}

const supabaseEnv = getSupabaseEnv();

export const isSupabaseConfigured: boolean = supabaseEnv.isConfigured;

export const supabase: SupabaseClient | null = supabaseEnv.isConfigured
  ? createClient(supabaseEnv.url, supabaseEnv.key, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    })
  : null;

let cachedLocalDb: any = null;
let attemptedLocalDb = false;

export function getLocalDatabase(): any | null {
  if (typeof window !== 'undefined') return null;
  if (isProductionRuntime()) return null;
  if (attemptedLocalDb) return cachedLocalDb;
  attemptedLocalDb = true;

  try {
    // Use Node 22 built-in node:sqlite, fs, and path without bundling them on the client
    const req = eval('require') as NodeRequire;
    const fsMod = req('node:fs') as typeof import('node:fs');
    const pathMod = req('node:path') as typeof import('node:path');
    const sqlite = req('node:sqlite') as { DatabaseSync: new (p: string) => any };
    const dbDir = pathMod.join(process.cwd(), 'data');
    if (!fsMod.existsSync(dbDir)) {
      fsMod.mkdirSync(dbDir, { recursive: true });
    }
    const dbPath = pathMod.join(dbDir, 'supabase.db');
    const db = new sqlite.DatabaseSync(dbPath);
    try {
      db.exec('PRAGMA journal_mode = WAL;');
      db.exec('PRAGMA busy_timeout = 5000;');
    } catch {
      // ignore pragma warnings
    }
    cachedLocalDb = db;
    return cachedLocalDb;
  } catch (err: any) {
    console.warn('[supabase/client] Local SQLite unavailable:', err?.message || err);
    cachedLocalDb = null;
    return null;
  }
}

export function persistenceBackendInfo(): PersistenceBackendInfo {
  const localAllowed = !isProductionRuntime();
  if (isSupabaseConfigured && supabase) {
    return {
      backend: 'supabase_postgres',
      isRemoteSupabase: true,
      isLocalSqlite: false,
      localSqliteAllowed: localAllowed,
      configured: true,
      message: 'Connected to remote Supabase PostgreSQL backend.',
    };
  }
  if (localAllowed && getLocalDatabase()) {
    return {
      backend: 'local_sqlite',
      isRemoteSupabase: false,
      isLocalSqlite: true,
      localSqliteAllowed: true,
      configured: true,
      message: 'Using local SQLite database at data/supabase.db.',
    };
  }
  return {
    backend: 'misconfigured',
    isRemoteSupabase: false,
    isLocalSqlite: false,
    localSqliteAllowed: localAllowed,
    configured: false,
    message:
      'No persistence backend configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY or enable local SQLite.',
  };
}

export function assertPersistenceConfigured(): void {
  const info = persistenceBackendInfo();
  if (!info.configured) {
    throw new Error(info.message);
  }
}
