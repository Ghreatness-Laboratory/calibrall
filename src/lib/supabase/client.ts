import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export type PersistenceBackendKind = 'supabase' | 'sqlite' | 'memory' | 'misconfigured';

export interface PersistenceBackendInfo {
  backend: PersistenceBackendKind;
  isRemoteSupabase: boolean;
  isLocalSqlite: boolean;
  isConfigured: boolean;
  message: string;
}

function getSupabaseEnv() {
  const url = (
    process.env.SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    ''
  ).trim();
  const anonKey = (
    process.env.SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    ''
  ).trim();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  return { url, anonKey, serviceKey };
}

export function isProductionRuntime(): boolean {
  const env = (process.env.ENVIRONMENT || process.env.NODE_ENV || '').toLowerCase();
  return env === 'production' || env === 'prod';
}

const { url: _supaUrl, anonKey: _supaAnon, serviceKey: _supaService } = getSupabaseEnv();
const _activeKey = _supaService || _supaAnon;

export const isSupabaseConfigured: boolean = Boolean(
  _supaUrl && _activeKey && /^https?:\/\//i.test(_supaUrl)
);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(_supaUrl, _activeKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    })
  : null;

const globalForSqlite = globalThis as unknown as {
  __calibrall_local_sqlite_db?: any;
  __calibrall_local_sqlite_tried?: boolean;
};

export function getLocalDatabase(): any | null {
  if (typeof window !== 'undefined') return null;
  if (globalForSqlite.__calibrall_local_sqlite_db) {
    return globalForSqlite.__calibrall_local_sqlite_db;
  }
  if (globalForSqlite.__calibrall_local_sqlite_tried) {
    return null;
  }
  globalForSqlite.__calibrall_local_sqlite_tried = true;

  try {
    // Load Node built-ins dynamically so client webpack bundles do not resolve node:fs/node:path/node:sqlite
    const req = eval('require') as NodeRequire;
    const fs = req('fs') as typeof import('fs');
    const path = req('path') as typeof import('path');
    const sqlite = req('node:sqlite') as { DatabaseSync: new (p: string) => any };
    const dbDir = path.resolve(process.cwd(), 'data');
    if (!fs.existsSync(dbDir)) {
      fs.mkdirSync(dbDir, { recursive: true });
    }
    const dbPath = path.join(dbDir, 'supabase.db');
    const db = new sqlite.DatabaseSync(dbPath);
    try {
      db.exec('PRAGMA journal_mode = WAL;');
      db.exec('PRAGMA busy_timeout = 5000;');
    } catch {
      // ignore pragma warnings on read-only fs
    }
    globalForSqlite.__calibrall_local_sqlite_db = db;
    return db;
  } catch {
    console.warn('[AI Studio] Local SQLite unavailable — falling back to in-memory mode');
    return null;
  }
}

export function persistenceBackendInfo(): PersistenceBackendInfo {
  if (isSupabaseConfigured && supabase) {
    return {
      backend: 'supabase',
      isRemoteSupabase: true,
      isLocalSqlite: false,
      isConfigured: true,
      message: 'Connected to Supabase PostgreSQL.',
    };
  }
  const db = getLocalDatabase();
  if (db) {
    return {
      backend: 'sqlite',
      isRemoteSupabase: false,
      isLocalSqlite: true,
      isConfigured: true,
      message: 'Using local SQLite database (data/supabase.db).',
    };
  }
  return {
    backend: 'memory',
    isRemoteSupabase: false,
    isLocalSqlite: false,
    isConfigured: true,
    message: 'Using in-memory fallback store (no external database configured).',
  };
}

export function assertPersistenceConfigured(): PersistenceBackendInfo {
  return persistenceBackendInfo();
}
