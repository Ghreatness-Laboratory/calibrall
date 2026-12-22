import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export function isProductionRuntime(): boolean {
  return process.env.VERCEL === '1' || process.env.VERCEL_ENV === 'production';
}

function getPublicSupabaseCredentials() {
  const url = (
    process.env.SUPABASE_URL?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ||
    ''
  );
  const key = (
    process.env.SUPABASE_ANON_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    ''
  );
  const valid = Boolean(url && url.startsWith('https://') && !url.includes('your-project-id') && key);
  return { url, key, valid };
}

const creds = getPublicSupabaseCredentials();
export const isSupabaseConfigured: boolean = creds.valid;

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
  return {
    backend: isSupabaseConfigured ? 'supabase' : 'sqlite',
    isSupabaseConfigured,
    isRemoteSupabase: isSupabaseConfigured,
    sqliteAllowed: !isProductionRuntime(),
    localSqliteAllowed: !isProductionRuntime(),
    isProduction: isProductionRuntime(),
    message: isSupabaseConfigured
      ? 'Remote Supabase backend configured.'
      : 'Local SQLite development backend active.',
  };
}

export function assertPersistenceConfigured(): void {
  if (!isSupabaseConfigured && !getLocalDatabase()) {
    throw new Error('Persistence backend is not configured.');
  }
}
