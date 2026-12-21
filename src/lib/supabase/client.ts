import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export interface PersistenceBackendInfo {
  backend: 'supabase_postgres' | 'local_sqlite' | 'misconfigured';
  isRemoteSupabase: boolean;
  localSqliteAllowed: boolean;
  message: string;
}

function resolveSupabaseEnv(): { url: string; key: string } {
  const url = (
    process.env.SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    ''
  ).trim();
  const key = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    ''
  ).trim();
  const validUrl = Boolean(url && url.startsWith('https://') && !url.includes('your-project-id'));
  return { url: validUrl ? url : '', key: validUrl ? key : '' };
}

export function isProductionRuntime(): boolean {
  return process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production';
}

const resolvedEnv = resolveSupabaseEnv();

export const isSupabaseConfigured: boolean = Boolean(resolvedEnv.url && resolvedEnv.key);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(resolvedEnv.url, resolvedEnv.key, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
  : null;

let cachedLocalDb: any = null;
let localDbTried = false;

export function getLocalDatabase(): any {
  if (localDbTried) return cachedLocalDb;
  if (typeof window !== 'undefined') return null;
  localDbTried = true;

  try {
    // Load Node built-ins lazily on server only so client webpack bundles never include node:* modules.
    const nodeRequire = eval('require');
    const sqlite = nodeRequire('node:sqlite');
    const path = nodeRequire('node:path');
    const fs = nodeRequire('node:fs');
    if (!sqlite?.DatabaseSync) return null;

    const dbPath = path.join(process.cwd(), 'data', 'supabase.db');
    if (!fs.existsSync(dbPath)) {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    cachedLocalDb = new sqlite.DatabaseSync(dbPath);
    try {
      cachedLocalDb.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 3000;');
    } catch {
      // ignore pragma warnings on read-only FS
    }
    return cachedLocalDb;
  } catch (err) {
    console.warn('[Calibrall] Local SQLite unavailable, using in-memory fallback:', (err as any)?.message);
    cachedLocalDb = null;
    return null;
  }
}

export function persistenceBackendInfo(): PersistenceBackendInfo {
  if (isSupabaseConfigured) {
    return {
      backend: 'supabase_postgres',
      isRemoteSupabase: true,
      localSqliteAllowed: false,
      message: 'Connected to Supabase PostgreSQL.',
    };
  }

  const db = getLocalDatabase();
  if (db) {
    return {
      backend: 'local_sqlite',
      isRemoteSupabase: false,
      localSqliteAllowed: true,
      message: 'Using local SQLite database (data/supabase.db).',
    };
  }

  return {
    backend: 'misconfigured',
    isRemoteSupabase: false,
    localSqliteAllowed: false,
    message: 'Neither Supabase nor local SQLite persistence is available.',
  };
}

export function assertPersistenceConfigured(): PersistenceBackendInfo {
  return persistenceBackendInfo();
}
