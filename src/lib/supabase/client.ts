import { createClient, type SupabaseClient } from '@supabase/supabase-js';

function getEnvSupabaseConfig() {
  const url =
    process.env.SUPABASE_URL?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ||
    '';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';
  const anonKey =
    process.env.SUPABASE_ANON_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    '';
  const key = serviceKey || anonKey;
  const configured = Boolean(
    url &&
      key &&
      url.startsWith('https://') &&
      !url.includes('your-project-id')
  );
  return { url, key, serviceKey, anonKey, configured };
}

export const isSupabaseConfigured: boolean = getEnvSupabaseConfig().configured;

export function isProductionRuntime(): boolean {
  return process.env.VERCEL === '1' || process.env.VERCEL_ENV === 'production';
}

export type PersistenceBackendKind = 'supabase_postgres' | 'local_sqlite' | 'memory' | 'misconfigured';

export interface PersistenceBackendInfo {
  backend: PersistenceBackendKind;
  isRemoteSupabase: boolean;
  localSqliteAllowed: boolean;
  label: string;
  message: string;
  reason?: string;
}

const globalForDb = globalThis as unknown as {
  __calibrall_sqlite_db?: any;
  __calibrall_sqlite_init_attempted?: boolean;
};

export function getLocalDatabase(): any | null {
  if (typeof window !== 'undefined') return null;
  if (globalForDb.__calibrall_sqlite_db) return globalForDb.__calibrall_sqlite_db;
  if (globalForDb.__calibrall_sqlite_init_attempted) return null;
  globalForDb.__calibrall_sqlite_init_attempted = true;

  try {
    // Load Node built-ins dynamically so client bundles never choke on node: URIs
    const req = eval('require') as NodeRequire;
    const path = req('node:path') as typeof import('node:path');
    const fs = req('node:fs') as typeof import('node:fs');
    const sqliteMod = req('node:sqlite');
    const dbDir = path.join(process.cwd(), 'data');
    if (!fs.existsSync(dbDir)) {
      fs.mkdirSync(dbDir, { recursive: true });
    }
    const dbPath = path.join(dbDir, 'supabase.db');
    const db = new sqliteMod.DatabaseSync(dbPath);
    try {
      db.exec('PRAGMA journal_mode = WAL;');
      db.exec('PRAGMA busy_timeout = 5000;');
    } catch {
      // ignore pragma errors on read-only fs
    }
    globalForDb.__calibrall_sqlite_db = db;
    return db;
  } catch (err) {
    console.warn('[Calibrall] Local SQLite unavailable, using in-memory fallback:', (err as Error)?.message);
    return null;
  }
}

export function persistenceBackendInfo(): PersistenceBackendInfo {
  if (getEnvSupabaseConfig().configured) {
    return {
      backend: 'supabase_postgres',
      isRemoteSupabase: true,
      localSqliteAllowed: false,
      label: 'Supabase PostgreSQL',
      message: 'Connected to remote Supabase PostgreSQL.',
    };
  }
  const allowLocal = !isProductionRuntime();
  if (typeof window === 'undefined' && allowLocal && getLocalDatabase()) {
    return {
      backend: 'local_sqlite',
      isRemoteSupabase: false,
      localSqliteAllowed: true,
      label: 'Local SQLite (data/supabase.db)',
      message: 'Using local SQLite database at data/supabase.db.',
    };
  }
  return {
    backend: 'local_sqlite',
    isRemoteSupabase: false,
    localSqliteAllowed: allowLocal,
    label: 'In-memory fallback',
    message: 'Supabase credentials are not configured in this environment.',
    reason: 'Supabase credentials are not configured in this environment.',
  };
}

export function assertPersistenceConfigured(context?: string): void {
  const info = persistenceBackendInfo();
  if (info.backend === 'misconfigured') {
    throw new Error(
      `Persistence backend misconfigured${context ? ` (${context})` : ''}: ${info.reason || 'Configure Supabase credentials.'}`
    );
  }
}

function createNoOpQueryBuilder() {
  const emptyResult = { data: [] as any[], error: null as any, count: 0 };
  const builder: any = new Proxy(
    {},
    {
      get(_target, prop) {
        if (prop === 'then') {
          return (resolve: any, reject?: any) => Promise.resolve(emptyResult).then(resolve, reject);
        }
        if (prop === 'catch') {
          return (reject: any) => Promise.resolve(emptyResult).catch(reject);
        }
        if (prop === 'finally') {
          return (cb: any) => Promise.resolve(emptyResult).finally(cb);
        }
        if (prop === 'single' || prop === 'maybeSingle') {
          return async () => ({ data: null, error: null });
        }
        return () => builder;
      },
    }
  );
  return builder;
}

function createFallbackSupabaseClient(): SupabaseClient {
  return {
    from: () => createNoOpQueryBuilder(),
    rpc: async () => ({ data: null, error: null }),
    auth: {
      getSession: async () => ({ data: { session: null }, error: null }),
      getUser: async () => ({ data: { user: null }, error: null }),
      signOut: async () => ({ error: null }),
      admin: {
        listUsers: async () => ({ data: { users: [] }, error: null }),
        getUserById: async () => ({ data: { user: null }, error: null }),
        deleteUser: async () => ({ data: null, error: null }),
      },
    },
  } as unknown as SupabaseClient;
}

const cfg = getEnvSupabaseConfig();
export const supabase: SupabaseClient = cfg.configured
  ? createClient(cfg.url, cfg.key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    })
  : createFallbackSupabaseClient();
