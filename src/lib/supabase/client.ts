import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export function isProductionRuntime(): boolean {
  return (
    process.env.NODE_ENV === 'production' ||
    process.env.VERCEL === '1' ||
    process.env.VERCEL_ENV === 'production' ||
    process.env.RENDER === 'true' ||
    process.env.GITHUB_ACTIONS === 'true'
  );
}

export type SupabaseKeySource =
  | 'SUPABASE_SERVICE_ROLE_KEY'
  | 'NEXT_PUBLIC_SUPABASE_ANON_KEY'
  | 'missing';

const isServerRuntime = typeof window === 'undefined';

function getSupabaseCredentials(): {
  url: string;
  key: string;
  keySource: SupabaseKeySource;
  hasUrl: boolean;
  hasServiceRoleKey: boolean;
  valid: boolean;
} {
  const url = (
    process.env.SUPABASE_URL?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ||
    ''
  );
  const hasUrl = Boolean(
    url && url.startsWith('https://') && !url.includes('your-project-id')
  );

  if (isServerRuntime) {
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';
    const hasServiceRoleKey = Boolean(serviceRoleKey);
    return {
      url,
      key: serviceRoleKey,
      keySource: hasServiceRoleKey ? 'SUPABASE_SERVICE_ROLE_KEY' : 'missing',
      hasUrl,
      hasServiceRoleKey,
      valid: hasUrl && hasServiceRoleKey,
    };
  }

  const anonKey = (
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    ''
  );
  const hasAnonKey = Boolean(anonKey);
  return {
    url,
    key: anonKey,
    keySource: hasAnonKey ? 'NEXT_PUBLIC_SUPABASE_ANON_KEY' : 'missing',
    hasUrl,
    hasServiceRoleKey: false,
    valid: hasUrl && hasAnonKey,
  };
}

const creds = getSupabaseCredentials();
export const isSupabaseConfigured: boolean = creds.valid;
export const isServiceRoleConfigured: boolean = creds.hasServiceRoleKey;
export const supabaseKeySource: SupabaseKeySource = creds.keySource;

export function assertServiceRoleConfigured(): void {
  const current = getSupabaseCredentials();
  if (!current.hasServiceRoleKey) {
    throw new Error('SUPABASE_SERVICE_ROLE_KEY not set');
  }
  if (!current.hasUrl) {
    throw new Error('SUPABASE_URL not set');
  }
}

export const supabase: SupabaseClient = isSupabaseConfigured
  ? createClient(creds.url, creds.key, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
  : (createNoOpSupabaseClient() as unknown as SupabaseClient);

function createNoOpSupabaseClient() {
  const emptyResult = { data: [], error: null, count: 0 };
  const singleResult = { data: null, error: null, count: 0 };
  const builder: any = new Proxy(
    {},
    {
      get(_target, prop) {
        if (prop === 'then') {
          return (resolve: any) => resolve(emptyResult);
        }
        if (prop === 'single' || prop === 'maybeSingle') {
          return () => Promise.resolve(singleResult);
        }
        return () => builder;
      },
    }
  );
  return {
    from: () => builder,
    rpc: async () => emptyResult,
    auth: {
      getUser: async () => ({ data: { user: null }, error: null }),
      getSession: async () => ({ data: { session: null }, error: null }),
    },
  };
}

let cachedSqliteDb: any = null;
let sqliteInitAttempted = false;

function initLocalSchema(db: any) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS profiles (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      display_name TEXT,
      role TEXT NOT NULL DEFAULT 'user',
      tier TEXT NOT NULL DEFAULT 'free',
      tier_expires_at TEXT,
      pending_tier TEXT,
      pending_tier_effective_at TEXT,
      cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
      renewal_reminder_sent_at TEXT,
      trial_started_at TEXT,
      trial_ends_at TEXT,
      trial_reminder_5d_sent_at TEXT,
      trial_ended_email_sent_at TEXT,
      suspended INTEGER NOT NULL DEFAULT 0,
      suspended_at TEXT,
      suspended_reason TEXT,
      last_sign_in_at TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS local_auth_users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      display_name TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS trial_claims (
      email_normalized TEXT PRIMARY KEY,
      first_user_id TEXT NULL,
      trial_started_at TEXT NOT NULL,
      trial_ends_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS fixtures (
      id TEXT PRIMARY KEY,
      payload TEXT,
      updated_at TEXT
    );
    CREATE TABLE IF NOT EXISTS shadow_picks (
      id TEXT PRIMARY KEY,
      family TEXT,
      created_at TEXT,
      settled_at TEXT,
      payload TEXT
    );
    CREATE TABLE IF NOT EXISTS h2h_runtime_config (
      id TEXT PRIMARY KEY,
      config_json TEXT,
      updated_at TEXT
    );
    CREATE TABLE IF NOT EXISTS paystack_payments (
      id TEXT PRIMARY KEY,
      reference TEXT UNIQUE,
      user_id TEXT,
      email TEXT,
      plan TEXT,
      amount_kobo INTEGER,
      currency TEXT,
      status TEXT,
      channel TEXT,
      is_manual_grant INTEGER DEFAULT 0,
      paid_at TEXT,
      payload TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS support_payments (
      id TEXT PRIMARY KEY,
      reference TEXT UNIQUE,
      user_id TEXT,
      email TEXT,
      name TEXT,
      message TEXT,
      anonymous INTEGER DEFAULT 0,
      amount_kobo INTEGER,
      currency TEXT,
      status TEXT,
      paid_at TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS admin_audit_log (
      id TEXT PRIMARY KEY,
      actor_id TEXT,
      action TEXT,
      target_id TEXT,
      metadata TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS provider_call_logs (
      id TEXT PRIMARY KEY,
      provider TEXT,
      endpoint TEXT,
      date_iso TEXT,
      status INTEGER,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS slip_build_usage (
      user_id TEXT,
      date_iso TEXT,
      count INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, date_iso)
    );
    CREATE TABLE IF NOT EXISTS slip_scan_usage (
      user_id TEXT,
      date_iso TEXT,
      count INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, date_iso)
    );
  `);
}

export function getLocalDatabase(): any | null {
  if (typeof window !== 'undefined') return null;
  if (isProductionRuntime()) return null;
  if (sqliteInitAttempted) return cachedSqliteDb;
  sqliteInitAttempted = true;
  try {
    // Dynamic require so client/webpack builds never fail on node:sqlite
    // eslint-disable-next-line no-eval
    const req = eval('require');
    const path = req('node:path');
    const fs = req('node:fs');
    const { DatabaseSync } = req('node:sqlite');
    const dataDir = path.join(process.cwd(), 'data');
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    const dbPath = path.join(dataDir, 'calibrall.db');
    const db = new DatabaseSync(dbPath);
    initLocalSchema(db);
    cachedSqliteDb = db;
    return db;
  } catch (err) {
    console.warn('[AI Studio] Local SQLite unavailable — using null stub:', (err as Error)?.message);
    cachedSqliteDb = null;
    return null;
  }
}

export function persistenceBackendInfo() {
  const isProd = isProductionRuntime();
  const current = getSupabaseCredentials();
  const isRemote = current.valid;
  const sqliteAllowed = !isProd;
  const backend = isRemote ? 'supabase' : isProd ? 'misconfigured' : 'sqlite';
  const message = isRemote
    ? `Remote Supabase backend configured (${current.keySource}).`
    : isProd
    ? !current.hasServiceRoleKey
      ? 'SUPABASE_SERVICE_ROLE_KEY not set'
      : 'SUPABASE_URL not set'
    : 'Local SQLite development backend active.';
  return {
    backend,
    isConfigured: isRemote || sqliteAllowed,
    isSupabaseConfigured: isRemote,
    isRemoteSupabase: isRemote,
    isLocalSqlite: !isRemote && sqliteAllowed,
    sqliteAllowed,
    localSqliteAllowed: sqliteAllowed,
    isProduction: isProd,
    keySource: current.keySource,
    message,
  };
}

export function assertPersistenceConfigured(): void {
  const current = getSupabaseCredentials();
  if (isProductionRuntime()) {
    if (!current.hasServiceRoleKey) {
      throw new Error('SUPABASE_SERVICE_ROLE_KEY not set');
    }
    if (!current.hasUrl) {
      throw new Error('SUPABASE_URL not set');
    }
    return;
  }
  if (!current.valid && !getLocalDatabase()) {
    throw new Error('Persistence backend is not configured.');
  }
}
