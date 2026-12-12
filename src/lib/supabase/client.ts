// MATCHMIND: Supabase Client Integration & Local Development Adapter
import { createClient } from '@supabase/supabase-js';
import { CANONICAL_COMPETITIONS_CATALOG } from '@/lib/data/competitionSearch';

// Support both server-side runtime env vars and NEXT_PUBLIC client vars
const supabaseUrl = 
  process.env.SUPABASE_URL?.trim() || 
  process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || 
  '';

const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';
const supabaseAnonKey = 
  supabaseServiceKey || 
  process.env.SUPABASE_ANON_KEY?.trim() || 
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() || 
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() || 
  '';

export function isProductionRuntime(): boolean {
  if (!isRemoteSupabase && process.env.VERCEL !== '1' && process.env.VERCEL_ENV !== 'production') {
    return false;
  }
  return (
    process.env.NODE_ENV === 'production' ||
    process.env.ENVIRONMENT === 'production' ||
    process.env.VERCEL_ENV === 'production' ||
    process.env.VERCEL === '1'
  );
}

const hasValidSupabaseUrl = Boolean(
  supabaseUrl &&
  supabaseUrl.startsWith('https://') &&
  !supabaseUrl.includes('your-project-id')
);

const isRemoteSupabase = Boolean(
  hasValidSupabaseUrl &&
  supabaseAnonKey &&
  (typeof window !== 'undefined' || Boolean(supabaseServiceKey))
);

export interface PersistenceBackendInfo {
  backend: 'supabase_postgres' | 'local_sqlite' | 'misconfigured';
  isRemoteSupabase: boolean;
  isProduction: boolean;
  hasSupabaseUrl: boolean;
  hasAnonOrPublishableKey: boolean;
  hasServiceRoleKey: boolean;
  localSqliteAllowed: boolean;
  message: string;
}

export function persistenceBackendInfo(): PersistenceBackendInfo {
  const isProd = isProductionRuntime();
  const hasAnon = Boolean(
    process.env.SUPABASE_ANON_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim()
  );
  const hasService = Boolean(supabaseServiceKey);

  if (isRemoteSupabase) {
    return {
      backend: 'supabase_postgres',
      isRemoteSupabase: true,
      isProduction: isProd,
      hasSupabaseUrl: hasValidSupabaseUrl,
      hasAnonOrPublishableKey: hasAnon,
      hasServiceRoleKey: hasService,
      localSqliteAllowed: false,
      message: 'Remote Supabase Postgres active via service-role client.',
    };
  }

  if (isProd) {
    const missing: string[] = [];
    if (!hasValidSupabaseUrl) missing.push('NEXT_PUBLIC_SUPABASE_URL (or SUPABASE_URL)');
    if (!hasService) missing.push('SUPABASE_SERVICE_ROLE_KEY');
    return {
      backend: 'misconfigured',
      isRemoteSupabase: false,
      isProduction: true,
      hasSupabaseUrl: hasValidSupabaseUrl,
      hasAnonOrPublishableKey: hasAnon,
      hasServiceRoleKey: hasService,
      localSqliteAllowed: false,
      message: `Production persistence misconfigured: missing ${missing.join(' and ')}. Local SQLite fallback (data/supabase.db) is disabled in production.`,
    };
  }

  return {
    backend: 'local_sqlite',
    isRemoteSupabase: false,
    isProduction: false,
    hasSupabaseUrl: hasValidSupabaseUrl,
    hasAnonOrPublishableKey: hasAnon,
    hasServiceRoleKey: hasService,
    localSqliteAllowed: true,
    message: hasValidSupabaseUrl && !hasService
      ? 'Local SQLite fallback (data/supabase.db) active in non-production because SUPABASE_SERVICE_ROLE_KEY is unset.'
      : 'Local SQLite persistent store (data/supabase.db) active in development/test.',
  };
}

// Production strictly requires remote Supabase Postgres (never silent SQLite fallback)
export const isSupabaseConfigured = isProductionRuntime() ? isRemoteSupabase : true;

export function assertPersistenceConfigured(): void {
  if (isProductionRuntime() && !isRemoteSupabase) {
    throw new Error(persistenceBackendInfo().message);
  }
}

// ---------------------------------------------------------------------------
// LOCAL SQLITE PERSISTENT SUPABASE CLIENT (Server-Side)
// ---------------------------------------------------------------------------
class LocalSupabaseQueryBuilder {
  private table: string;
  private db: any;
  private selectedCols: string = '*';
  private countMode?: string;
  private isHead: boolean = false;
  private whereClauses: { sql: string; params: any[] }[] = [];
  private orderClauses: string[] = [];
  private limitCount?: number;
  private offsetCount?: number;
  private operation: 'select' | 'delete' | 'update' = 'select';
  private returningRequested: boolean = false;
  private updatePayload: Record<string, any> | null = null;

  constructor(db: any, table: string) {
    this.db = db;
    this.table = table;
  }

  select(columns: string = '*', options?: { count?: 'exact' | 'planned' | 'estimated'; head?: boolean }) {
    if (this.operation === 'delete' || this.operation === 'update') {
      this.returningRequested = true;
    } else {
      this.operation = 'select';
    }
    this.selectedCols = columns;
    if (options?.count) this.countMode = options.count;
    if (options?.head) this.isHead = true;
    return this;
  }

  delete() {
    this.operation = 'delete';
    return this;
  }

  update(patch: Record<string, any>) {
    this.operation = 'update';
    this.updatePayload = patch || {};
    return this;
  }

  eq(column: string, value: any) {
    if (value === null || value === undefined) {
      this.whereClauses.push({ sql: `"${column}" IS NULL`, params: [] });
    } else {
      this.whereClauses.push({ sql: `"${column}" = ?`, params: [value] });
    }
    return this;
  }

  neq(column: string, value: any) {
    if (value === null || value === undefined) {
      this.whereClauses.push({ sql: `"${column}" IS NOT NULL`, params: [] });
    } else {
      this.whereClauses.push({ sql: `"${column}" != ?`, params: [value] });
    }
    return this;
  }

  is(column: string, value: any) {
    if (value === null || value === undefined) {
      this.whereClauses.push({ sql: `"${column}" IS NULL`, params: [] });
    } else {
      this.whereClauses.push({ sql: `"${column}" = ?`, params: [value] });
    }
    return this;
  }

  not(column: string, operator: string, value: any) {
    const op = String(operator || '').toLowerCase();
    if (op === 'is' && (value === null || value === undefined)) {
      this.whereClauses.push({ sql: `"${column}" IS NOT NULL`, params: [] });
    } else if (op === 'eq') {
      this.whereClauses.push({ sql: `"${column}" != ?`, params: [value] });
    } else {
      this.whereClauses.push({ sql: `"${column}" IS NOT NULL`, params: [] });
    }
    return this;
  }

  in(column: string, values: any[]) {
    if (!values || values.length === 0) {
      this.whereClauses.push({ sql: '1 = 0', params: [] });
      return this;
    }
    const placeholders = values.map(() => '?').join(', ');
    this.whereClauses.push({ sql: `"${column}" IN (${placeholders})`, params: values });
    return this;
  }

  gte(column: string, value: any) {
    this.whereClauses.push({ sql: `"${column}" >= ?`, params: [value] });
    return this;
  }

  lte(column: string, value: any) {
    this.whereClauses.push({ sql: `"${column}" <= ?`, params: [value] });
    return this;
  }

  gt(column: string, value: any) {
    this.whereClauses.push({ sql: `"${column}" > ?`, params: [value] });
    return this;
  }

  lt(column: string, value: any) {
    this.whereClauses.push({ sql: `"${column}" < ?`, params: [value] });
    return this;
  }

  or(filterString: string) {
    // e.g. "home_team_id.eq.team_1,away_team_id.eq.team_1"
    // e.g. "provider_id.is.null,provider_id.eq.,is_demo.eq.true"
    const subParts = filterString.split(',');
    const orClauses: string[] = [];
    const params: any[] = [];

    for (const part of subParts) {
      const matchEq = part.match(/^([a-zA-Z0-9_]+)\.eq\.(.*)$/);
      if (matchEq) {
        const col = matchEq[1];
        const val = matchEq[2];
        orClauses.push(`"${col}" = ?`);
        params.push(val);
        continue;
      }
      const matchNull = part.match(/^([a-zA-Z0-9_]+)\.is\.null$/i);
      if (matchNull) {
        orClauses.push(`"${matchNull[1]}" IS NULL`);
        continue;
      }
    }

    if (orClauses.length > 0) {
      this.whereClauses.push({
        sql: `(${orClauses.join(' OR ')})`,
        params,
      });
    }
    return this;
  }

  order(column: string, options?: { ascending?: boolean }) {
    const asc = options?.ascending !== false;
    this.orderClauses.push(`"${column}" ${asc ? 'ASC' : 'DESC'}`);
    return this;
  }

  limit(count: number) {
    this.limitCount = count;
    return this;
  }

  range(from: number, to: number) {
    const safeFrom = Math.max(0, Math.floor(from));
    const safeTo = Math.max(safeFrom - 1, Math.floor(to));
    this.offsetCount = safeFrom;
    this.limitCount = Math.max(0, safeTo - safeFrom + 1);
    return this;
  }

  async upsert(data: any | any[], options?: { onConflict?: string }) {
    try {
      const rows = Array.isArray(data) ? data : [data];
      if (rows.length === 0) {
        return { data: [], error: null };
      }

      const onConflictCols = options?.onConflict ? options.onConflict.split(',').map(c => c.trim()) : ['id'];

      const useTx = rows.length > 1;
      const stmtCache = new Map<string, any>();
      if (useTx) this.db.exec('BEGIN');
      try {
        for (const rawRow of rows) {
          const autoGeneratedId =
            this.table === 'shadow_picks' && (rawRow?.id === undefined || rawRow?.id === null);
          const row = autoGeneratedId
            ? { id: crypto.randomUUID(), ...rawRow }
            : rawRow;
          const keys = Object.keys(row);
          if (keys.length === 0) continue;

          const quotedKeys = keys.map(k => `"${k}"`).join(', ');
          const placeholders = keys.map(() => '?').join(', ');
          const updateClauses = keys
            .filter(k => !onConflictCols.includes(k) && !(autoGeneratedId && k === 'id'))
            .map(k => `"${k}" = excluded."${k}"`)
            .join(', ');

          const conflictClause = onConflictCols.map(c => `"${c}"`).join(', ');
          const doUpdate = updateClauses.length > 0 ? `DO UPDATE SET ${updateClauses}` : 'DO NOTHING';

          const sql = `INSERT INTO "${this.table}" (${quotedKeys}) VALUES (${placeholders}) ON CONFLICT (${conflictClause}) ${doUpdate}`;
          const values = keys.map(k => {
            const val = row[k];
            if (val === undefined || val === null) return null;
            if (typeof val === 'boolean') return val ? 1 : 0;
            if (Array.isArray(val) || typeof val === 'object') return JSON.stringify(val);
            return val;
          });

          let stmt = stmtCache.get(sql);
          if (!stmt) {
            stmt = this.db.prepare(sql);
            stmtCache.set(sql, stmt);
          }
          stmt.run(...values);
        }
        if (useTx) this.db.exec('COMMIT');
      } catch (txErr) {
        if (useTx) {
          try { this.db.exec('ROLLBACK'); } catch (_) {}
        }
        throw txErr;
      }

      return { data: rows, error: null };
    } catch (err: any) {
      console.error(`[LocalSupabase upsert error on ${this.table}]:`, err.message);
      return { data: null, error: err };
    }
  }

  private formatColsSql(): string {
    if (this.selectedCols && this.selectedCols.trim() !== '*') {
      return this.selectedCols.split(',').map(c => `"${c.trim()}"`).join(', ');
    }
    return '*';
  }

  then(resolve: (res: any) => void, reject?: (err: any) => void) {
    try {
      const whereSql = this.whereClauses.length > 0
        ? `WHERE ${this.whereClauses.map(w => w.sql).join(' AND ')}`
        : '';
      const params = this.whereClauses.flatMap(w => w.params);

      if (this.operation === 'delete') {
        if (this.returningRequested) {
          const colsSql = this.formatColsSql();
          const sql = `DELETE FROM "${this.table}" ${whereSql} RETURNING ${colsSql}`;
          const rows = this.db.prepare(sql).all(...params) as any[];
          return Promise.resolve({ data: rows, count: rows.length, error: null }).then(resolve, reject);
        }
        const sql = `DELETE FROM "${this.table}" ${whereSql}`;
        const stmt = this.db.prepare(sql);
        const result = stmt.run(...params);
        return Promise.resolve({ data: result, error: null }).then(resolve, reject);
      }

      if (this.operation === 'update') {
        const patch = this.updatePayload || {};
        const keys = Object.keys(patch);
        if (keys.length === 0) {
          return Promise.resolve({ data: [], error: null }).then(resolve, reject);
        }
        const setSql = keys.map(k => `"${k}" = ?`).join(', ');
        const setVals = keys.map(k => {
          const val = patch[k];
          if (val === undefined || val === null) return null;
          if (typeof val === 'boolean') return val ? 1 : 0;
          if (Array.isArray(val) || typeof val === 'object') return JSON.stringify(val);
          return val;
        });
        if (this.returningRequested) {
          const colsSql = this.formatColsSql();
          const sql = `UPDATE "${this.table}" SET ${setSql} ${whereSql} RETURNING ${colsSql}`;
          const rows = this.db.prepare(sql).all(...setVals, ...params) as any[];
          return Promise.resolve({ data: rows, count: rows.length, error: null }).then(resolve, reject);
        }
        const sql = `UPDATE "${this.table}" SET ${setSql} ${whereSql}`;
        const stmt = this.db.prepare(sql);
        const result = stmt.run(...setVals, ...params);
        return Promise.resolve({ data: result, error: null }).then(resolve, reject);
      }

      // SELECT
      let exactCount: number | null = null;
      if (this.countMode === 'exact') {
        const countSql = `SELECT COUNT(*) as c FROM "${this.table}" ${whereSql}`;
        const countStmt = this.db.prepare(countSql);
        const countRes = countStmt.get(...params) as { c: number } | undefined;
        exactCount = countRes?.c ?? 0;
      }

      if (this.isHead) {
        return Promise.resolve({ data: null, count: exactCount ?? 0, error: null }).then(resolve, reject);
      }

      const colsSql = this.formatColsSql();

      let sql = `SELECT ${colsSql} FROM "${this.table}" ${whereSql}`;
      if (this.orderClauses.length > 0) sql += ` ORDER BY ${this.orderClauses.join(', ')}`;
      if (this.limitCount !== undefined) {
        sql += ` LIMIT ${this.limitCount}`;
        if (this.offsetCount !== undefined) {
          sql += ` OFFSET ${this.offsetCount}`;
        }
      } else if (this.offsetCount !== undefined) {
        sql += ` LIMIT -1 OFFSET ${this.offsetCount}`;
      }

      const stmt = this.db.prepare(sql);
      const rawRows = stmt.all(...params) as any[];
      const rows = this.table === 'competitions'
        ? rawRows.map((r) => {
            if (!r || typeof r.aliases !== 'string') return r;
            try {
              const parsed = JSON.parse(r.aliases);
              return { ...r, aliases: Array.isArray(parsed) ? parsed : [] };
            } catch {
              return { ...r, aliases: [] };
            }
          })
        : rawRows;

      const finalCount = exactCount !== null ? exactCount : rows.length;
      return Promise.resolve({ data: rows, count: finalCount, error: null }).then(resolve, reject);
    } catch (err: any) {
      console.error(`[LocalSupabase query error on ${this.table}]:`, err.message);
      return Promise.resolve({ data: null, count: 0, error: err }).then(resolve, reject);
    }
  }
}

const getGlobalDbState = (): { db: any; schemaInitialized: boolean } => {
  const g = globalThis as any;
  if (!g.__calibrall_sqlite_state) {
    g.__calibrall_sqlite_state = { db: null, schemaInitialized: false };
  }
  return g.__calibrall_sqlite_state;
};

declare const __non_webpack_require__: any;

export function getLocalDatabase(): any {
  if (typeof window !== 'undefined') return null;
  if (isProductionRuntime()) {
    if (!isRemoteSupabase) {
      throw new Error(persistenceBackendInfo().message);
    }
    return null;
  }
  const state = getGlobalDbState();
  if (state.db) return state.db;

  try {
    const nodeReq = typeof __non_webpack_require__ !== 'undefined' ? __non_webpack_require__ : eval('require');
    const fs = nodeReq('fs');
    const path = nodeReq('path');
    const { DatabaseSync } = nodeReq('node:sqlite');
    const dataDir = path.join(process.cwd(), 'data');
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    const dbPath = path.join(dataDir, 'supabase.db');
    const db = new DatabaseSync(dbPath);
    try {
      db.exec('PRAGMA journal_mode = WAL;');
    } catch (_) {}
    try {
      db.exec('PRAGMA busy_timeout = 5000;');
    } catch (_) {}

    if (!state.schemaInitialized) {
      // Initialize Schema
      db.exec(`
        CREATE TABLE IF NOT EXISTS competitions (
          id TEXT PRIMARY KEY,
          code TEXT UNIQUE NOT NULL,
          name TEXT NOT NULL,
          country TEXT NOT NULL,
          sport TEXT NOT NULL DEFAULT 'football',
          aliases TEXT NOT NULL DEFAULT '[]',
          sort_order INTEGER NOT NULL DEFAULT 100,
          emblem_url TEXT,
          tier INTEGER NOT NULL DEFAULT 1,
          avg_goals_per_game REAL DEFAULT 2.75,
          avg_corners_per_game REAL DEFAULT 10.20,
          avg_cards_per_game REAL DEFAULT 4.10,
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP,
          updated_at TEXT DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS teams (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          short_name TEXT,
          competition_code TEXT,
          crest_url TEXT,
          logo_url TEXT,
          logo_source TEXT,
          tla TEXT,
          attack_rating REAL,
          defense_rating REAL,
          corner_attack_rating REAL,
          discipline_rating REAL,
          sample_matches INTEGER,
          is_promoted INTEGER DEFAULT 0,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP,
          updated_at TEXT DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS matches (
          id TEXT PRIMARY KEY,
          provider_id TEXT UNIQUE NOT NULL,
          competition_code TEXT NOT NULL,
          season TEXT NOT NULL,
          matchday INTEGER,
          home_team_id TEXT NOT NULL,
          away_team_id TEXT NOT NULL,
          home_team_name TEXT NOT NULL,
          away_team_name TEXT NOT NULL,
          kickoff_time TEXT,
          kickoff_date TEXT,
          status TEXT NOT NULL DEFAULT 'FINISHED',
          home_score INTEGER,
          away_score INTEGER,
          home_half_time_score INTEGER,
          away_half_time_score INTEGER,
          home_corners INTEGER,
          away_corners INTEGER,
          home_first_half_corners INTEGER,
          away_first_half_corners INTEGER,
          home_yellow_cards INTEGER,
          away_yellow_cards INTEGER,
          home_red_cards INTEGER,
          away_red_cards INTEGER,
          home_shots INTEGER,
          away_shots INTEGER,
          home_shots_on_target INTEGER,
          away_shots_on_target INTEGER,
          home_fouls INTEGER,
          away_fouls INTEGER,
          referee TEXT,
          result TEXT,
          tournament TEXT,
          is_playoff INTEGER DEFAULT 0,
          source TEXT NOT NULL,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP,
          updated_at TEXT DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS odds_snapshots (
          id TEXT PRIMARY KEY,
          match_id TEXT NOT NULL,
          bookmaker TEXT NOT NULL,
          market_code TEXT NOT NULL,
          selection TEXT NOT NULL,
          decimal_odds REAL NOT NULL,
          observed_at TEXT,
          snapshot_type TEXT NOT NULL,
          source TEXT NOT NULL,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(match_id, bookmaker, market_code, source)
        );
        CREATE TABLE IF NOT EXISTS fixtures (
          id TEXT PRIMARY KEY,
          provider_id TEXT,
          home_team_id TEXT,
          away_team_id TEXT,
          home_team_name TEXT,
          away_team_name TEXT,
          kickoff_time TEXT,
          status TEXT,
          competition_code TEXT,
          competition_id TEXT,
          home_score INTEGER,
          away_score INTEGER,
          venue TEXT,
          referee TEXT,
          source TEXT,
          is_demo BOOLEAN,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP,
          updated_at TEXT DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS lineups (
          id TEXT PRIMARY KEY,
          fixture_id TEXT,
          home_formation TEXT,
          away_formation TEXT,
          home_lineup TEXT,
          away_lineup TEXT,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP,
          updated_at TEXT DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS unresolved_teams (
          id TEXT PRIMARY KEY,
          source_name TEXT NOT NULL,
          source_provider TEXT NOT NULL,
          count INTEGER NOT NULL DEFAULT 1,
          first_seen TEXT NOT NULL,
          last_seen TEXT NOT NULL,
          resolved INTEGER DEFAULT 0,
          UNIQUE(source_name, source_provider)
        );
        CREATE TABLE IF NOT EXISTS rivalries (
          id TEXT PRIMARY KEY,
          team_a_id TEXT NOT NULL,
          team_b_id TEXT NOT NULL,
          competition_code TEXT,
          rivalry_name TEXT NOT NULL,
          intensity REAL NOT NULL DEFAULT 1.0,
          source TEXT NOT NULL,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(team_a_id, team_b_id)
        );
        CREATE TABLE IF NOT EXISTS provider_call_logs (
          id TEXT PRIMARY KEY,
          timestamp TEXT NOT NULL,
          provider TEXT NOT NULL,
          endpoint TEXT NOT NULL,
          method TEXT NOT NULL DEFAULT 'GET',
          status_code INTEGER,
          ok INTEGER NOT NULL DEFAULT 0,
          latency_ms INTEGER,
          league_code TEXT,
          sync_mode TEXT,
          quota_headers_json TEXT,
          quota_remaining TEXT,
          response_body TEXT,
          error TEXT
        );
        CREATE TABLE IF NOT EXISTS provider_sync_state (
          id TEXT PRIMARY KEY,
          sport TEXT,
          provider_name TEXT,
          status TEXT,
          last_attempt_at TEXT,
          last_success_at TEXT,
          last_error TEXT,
          last_http_status INTEGER,
          last_response_body TEXT,
          quota_remaining TEXT,
          quota_headers_json TEXT,
          skipped_leagues_json TEXT,
          calls_used_last_run INTEGER DEFAULT 0,
          calls_today INTEGER DEFAULT 0,
          budget_date TEXT,
          updated_at TEXT DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS bb_teams (
          id TEXT PRIMARY KEY,
          league TEXT NOT NULL,
          name TEXT NOT NULL,
          aliases TEXT NOT NULL DEFAULT '[]',
          provider_ids TEXT NOT NULL DEFAULT '{}',
          logo_url TEXT,
          logo_source TEXT,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP,
          updated_at TEXT DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS bb_games (
          id TEXT PRIMARY KEY,
          league TEXT NOT NULL,
          season TEXT NOT NULL,
          game_date TEXT NOT NULL,
          kickoff_utc TEXT,
          home_id TEXT NOT NULL,
          away_id TEXT NOT NULL,
          neutral INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'SCHEDULED',
          home_pts INTEGER,
          away_pts INTEGER,
          h1_home INTEGER,
          h1_away INTEGER,
          ot_periods INTEGER NOT NULL DEFAULT 0,
          q_scores TEXT,
          source TEXT NOT NULL,
          updated_at TEXT DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS bb_picks (
          id TEXT PRIMARY KEY,
          game_id TEXT NOT NULL,
          sport TEXT NOT NULL DEFAULT 'basketball',
          league TEXT NOT NULL,
          season TEXT NOT NULL,
          market_code TEXT NOT NULL,
          market_category TEXT NOT NULL,
          selection TEXT NOT NULL,
          line REAL NOT NULL,
          projected_mean REAL,
          model_probability REAL NOT NULL,
          market_odds REAL,
          bookmaker_name TEXT,
          odds_recorded_at TEXT,
          implied_probability REAL,
          expected_value REAL,
          model_version TEXT NOT NULL,
          model_confidence TEXT NOT NULL,
          qualification_status TEXT NOT NULL,
          is_top_pick INTEGER NOT NULL DEFAULT 0,
          record_hash TEXT,
          recorded_at TEXT DEFAULT CURRENT_TIMESTAMP,
          kickoff_utc TEXT,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS bb_settlements (
          id TEXT PRIMARY KEY,
          pick_id TEXT UNIQUE NOT NULL,
          game_id TEXT NOT NULL,
          sport TEXT NOT NULL DEFAULT 'basketball',
          settlement_status TEXT NOT NULL DEFAULT 'PENDING',
          actual_value REAL,
          actual_score TEXT,
          brier_error REAL,
          log_loss REAL,
          settled_at TEXT,
          updated_at TEXT DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS bb_odds_snapshots (
          id TEXT PRIMARY KEY,
          game_id TEXT NOT NULL,
          league TEXT NOT NULL,
          market_category TEXT NOT NULL,
          side TEXT NOT NULL DEFAULT 'game',
          line REAL NOT NULL,
          over_odds REAL,
          under_odds REAL,
          bookmaker TEXT NOT NULL,
          observed_at TEXT NOT NULL,
          updated_at TEXT DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS football_picks (
          fixture_id TEXT PRIMARY KEY,
          competition_code TEXT,
          kickoff_time TEXT,
          market_code TEXT,
          market_name TEXT,
          selection TEXT,
          line REAL,
          calibrated_probability REAL,
          confidence_tier TEXT,
          price_source TEXT,
          bookmaker_odds REAL,
          bookmaker_name TEXT,
          odds_recorded_at TEXT,
          record_hash TEXT,
          summary TEXT NOT NULL,
          reasoning_json TEXT NOT NULL,
          alternates_json TEXT NOT NULL,
          model_version TEXT NOT NULL,
          recorded_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS profiles (
          id TEXT PRIMARY KEY,
          email TEXT UNIQUE,
          display_name TEXT,
          role TEXT NOT NULL DEFAULT 'user',
          tier TEXT NOT NULL DEFAULT 'free',
          tier_expires_at TEXT NULL,
          pending_tier TEXT NULL,
          pending_tier_effective_at TEXT NULL,
          cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
          renewal_reminder_sent_at TEXT NULL,
          trial_started_at TEXT NULL,
          trial_ends_at TEXT NULL,
          trial_reminder_5d_sent_at TEXT NULL,
          trial_ended_email_sent_at TEXT NULL,
          suspended INTEGER NOT NULL DEFAULT 0,
          suspended_at TEXT NULL,
          suspended_reason TEXT NULL,
          last_sign_in_at TEXT NULL,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS admin_audit_log (
          id TEXT PRIMARY KEY,
          admin_id TEXT,
          admin_email TEXT,
          target_user_id TEXT,
          action TEXT NOT NULL,
          entity_type TEXT NOT NULL DEFAULT 'user',
          entity_id TEXT,
          before_state TEXT,
          after_state TEXT,
          note TEXT,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS paystack_payments (
          id TEXT PRIMARY KEY,
          user_id TEXT,
          email TEXT,
          reference TEXT UNIQUE NOT NULL,
          plan TEXT NOT NULL,
          amount_kobo INTEGER NOT NULL DEFAULT 0,
          currency TEXT NOT NULL DEFAULT 'NGN',
          status TEXT NOT NULL DEFAULT 'success',
          channel TEXT,
          is_manual_grant INTEGER NOT NULL DEFAULT 0,
          granted_by TEXT,
          grant_note TEXT,
          paid_at TEXT,
          metadata TEXT DEFAULT '{}',
          raw_webhook TEXT NULL,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS provider_sync_jobs (
          id TEXT PRIMARY KEY,
          provider TEXT NOT NULL,
          job_type TEXT NOT NULL,
          status TEXT NOT NULL,
          records_processed INTEGER DEFAULT 0,
          error_message TEXT,
          started_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          completed_at TEXT
        );
        CREATE TABLE IF NOT EXISTS explanation_issues (
          id TEXT PRIMARY KEY,
          sport TEXT NOT NULL DEFAULT 'football',
          fixture_id TEXT NOT NULL,
          match_title TEXT NOT NULL,
          market_code TEXT,
          selection TEXT,
          issue_code TEXT NOT NULL,
          issue_detail TEXT NOT NULL,
          severity TEXT NOT NULL DEFAULT 'error',
          fallback_applied INTEGER NOT NULL DEFAULT 0,
          detected_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS daily_slip_sets (
          id TEXT PRIMARY KEY,
          slip_date TEXT NOT NULL,
          sport_scope TEXT NOT NULL DEFAULT 'all',
          target_odds REAL NOT NULL,
          rank_index INTEGER NOT NULL DEFAULT 1,
          style TEXT NOT NULL DEFAULT 'safest',
          status TEXT NOT NULL DEFAULT 'PENDING',
          combined_odds REAL NOT NULL,
          settled_odds REAL,
          combined_probability REAL NOT NULL,
          legs_count INTEGER NOT NULL,
          includes_model_fair INTEGER NOT NULL DEFAULT 0,
          first_kickoff_utc TEXT,
          legs_json TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          settled_at TEXT,
          UNIQUE(slip_date, target_odds, rank_index)
        );
        CREATE TABLE IF NOT EXISTS built_slip_records (
          id TEXT PRIMARY KEY,
          record_date TEXT NOT NULL,
          target_odds REAL NOT NULL,
          style TEXT NOT NULL,
          odds_basis TEXT NOT NULL DEFAULT 'real',
          combined_odds REAL NOT NULL,
          combined_probability REAL NOT NULL,
          raw_joint_probability REAL,
          total_margin_cost_pct REAL,
          settled_odds REAL,
          status TEXT NOT NULL DEFAULT 'PENDING',
          legs_count INTEGER NOT NULL,
          active_legs_count INTEGER NOT NULL DEFAULT 0,
          voided_legs_count INTEGER NOT NULL DEFAULT 0,
          legs_json TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          first_kickoff_utc TEXT,
          settled_at TEXT
        );
        CREATE TABLE IF NOT EXISTS daily_slip_candidates (
          id TEXT PRIMARY KEY,
          candidate_date TEXT NOT NULL,
          sport TEXT NOT NULL,
          fixture_id TEXT NOT NULL,
          competition_id TEXT NOT NULL,
          market_code TEXT NOT NULL,
          market_group TEXT NOT NULL,
          kickoff_time TEXT NOT NULL,
          odds_basis TEXT NOT NULL,
          best_price_comparison INTEGER NOT NULL DEFAULT 0,
          leg_json TEXT NOT NULL,
          computed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_daily_slip_candidates_lookup
          ON daily_slip_candidates (candidate_date, odds_basis, best_price_comparison, kickoff_time);
        CREATE TABLE IF NOT EXISTS market_finder_pool (
          id TEXT PRIMARY KEY,
          pool_date TEXT NOT NULL,
          day_window TEXT NOT NULL,
          fixture_id TEXT NOT NULL,
          competition_id TEXT NOT NULL,
          market_code TEXT NOT NULL,
          kickoff_time TEXT NOT NULL,
          is_fixture_top_pick INTEGER NOT NULL DEFAULT 0,
          lift_over_base REAL NOT NULL DEFAULT 0,
          row_json TEXT NOT NULL,
          computed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_market_finder_pool_lookup
          ON market_finder_pool (pool_date, day_window, lift_over_base DESC, kickoff_time ASC);
        CREATE TABLE IF NOT EXISTS slip_ab_records (
          id TEXT PRIMARY KEY,
          parent_source TEXT NOT NULL DEFAULT 'built_slip',
          record_date TEXT NOT NULL,
          odds_band TEXT NOT NULL,
          target_odds REAL NOT NULL,
          risk_level TEXT NOT NULL DEFAULT 'safe',
          odds_basis TEXT NOT NULL DEFAULT 'real',
          served_variant TEXT NOT NULL DEFAULT 'control',
          builder_combined_odds REAL NOT NULL,
          builder_combined_probability REAL NOT NULL,
          builder_legs_json TEXT NOT NULL,
          builder_status TEXT NOT NULL DEFAULT 'PENDING',
          builder_settled_odds REAL,
          control_combined_odds REAL NOT NULL,
          control_combined_probability REAL NOT NULL,
          control_legs_json TEXT NOT NULL,
          control_status TEXT NOT NULL DEFAULT 'PENDING',
          control_settled_odds REAL,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          settled_at TEXT
        );
        CREATE TABLE IF NOT EXISTS slip_build_usage (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          usage_date TEXT NOT NULL,
          build_count INTEGER NOT NULL DEFAULT 0,
          last_build_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(user_id, usage_date)
        );
        CREATE TABLE IF NOT EXISTS slip_scan_usage (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          usage_date TEXT NOT NULL,
          scan_count INTEGER NOT NULL DEFAULT 0,
          last_scan_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(user_id, usage_date)
        );
        CREATE TABLE IF NOT EXISTS scanned_slips (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          bookmaker_name TEXT,
          total_odds_read REAL,
          total_odds_recomputed REAL,
          stake REAL,
          legs_json TEXT NOT NULL,
          confirmed_for_stage2 INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS scanned_slip_analyses (
          id TEXT PRIMARY KEY,
          analyzed_date TEXT NOT NULL,
          total_legs INTEGER NOT NULL DEFAULT 0,
          analysed_legs INTEGER NOT NULL DEFAULT 0,
          keep_count INTEGER NOT NULL DEFAULT 0,
          remove_count INTEGER NOT NULL DEFAULT 0,
          change_count INTEGER NOT NULL DEFAULT 0,
          cant_analyse_count INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS local_auth_users (
          id TEXT PRIMARY KEY,
          email TEXT UNIQUE NOT NULL,
          password_hash TEXT NOT NULL,
          display_name TEXT,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS h2h_league_settings (
          competition_code TEXT PRIMARY KEY,
          mode TEXT NOT NULL DEFAULT 'baseline',
          updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_by TEXT
        );
        CREATE TABLE IF NOT EXISTS trial_claims (
          email_normalized TEXT PRIMARY KEY,
          first_user_id TEXT NULL,
          trial_started_at TEXT NOT NULL,
          trial_ends_at TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS support_payments (
          id TEXT PRIMARY KEY,
          user_id TEXT NULL,
          email TEXT NULL,
          amount_kobo INTEGER NOT NULL DEFAULT 0,
          currency TEXT NOT NULL DEFAULT 'NGN',
          reference TEXT UNIQUE NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending',
          supporter_name TEXT NULL,
          message TEXT NULL,
          anonymous INTEGER NOT NULL DEFAULT 0,
          paystack_id TEXT NULL,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          paid_at TEXT NULL
        );
      `);
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_support_payments_user_id ON support_payments(user_id);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_support_payments_created_at ON support_payments(created_at DESC);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_slip_ab_records_date_band ON slip_ab_records(record_date DESC, odds_band);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_slip_ab_records_status ON slip_ab_records(builder_status, control_status);'); } catch (_) {}
      try {
        db.exec(`
          INSERT OR IGNORE INTO trial_claims (email_normalized, first_user_id, trial_started_at, trial_ends_at, created_at)
          SELECT LOWER(TRIM(email)), id, COALESCE(trial_started_at, created_at, CURRENT_TIMESTAMP), trial_ends_at, COALESCE(created_at, CURRENT_TIMESTAMP)
          FROM profiles
          WHERE email IS NOT NULL AND TRIM(email) <> '' AND trial_ends_at IS NOT NULL;
        `);
      } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_explanation_issues_detected ON explanation_issues(detected_at DESC);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_explanation_issues_fixture ON explanation_issues(fixture_id);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_daily_slip_sets_date ON daily_slip_sets(slip_date DESC, target_odds ASC);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_daily_slip_sets_status ON daily_slip_sets(status);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_built_slip_records_date ON built_slip_records(record_date DESC, created_at DESC);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_built_slip_records_status ON built_slip_records(status);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_slip_build_usage_user_date ON slip_build_usage(user_id, usage_date);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_slip_scan_usage_user_date ON slip_scan_usage(user_id, usage_date);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_scanned_slips_user_created ON scanned_slips(user_id, created_at DESC);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_scanned_slip_analyses_date ON scanned_slip_analyses(analyzed_date DESC, created_at DESC);'); } catch (_) {}
      try { db.exec('ALTER TABLE scanned_slips ADD COLUMN total_odds REAL;'); } catch (_) {}
      try { db.exec('ALTER TABLE scanned_slips ADD COLUMN legs TEXT;'); } catch (_) {}
      try { db.exec('ALTER TABLE scanned_slips ADD COLUMN source TEXT;'); } catch (_) {}
      try { db.exec('ALTER TABLE scanned_slips ADD COLUMN status TEXT;'); } catch (_) {}
      try { db.exec('ALTER TABLE daily_slip_sets ADD COLUMN record_date TEXT;'); } catch (_) {}
      try { db.exec("ALTER TABLE daily_slip_sets ADD COLUMN odds_basis TEXT NOT NULL DEFAULT 'real';"); } catch (_) {}
      try { db.exec('ALTER TABLE daily_slip_sets ADD COLUMN active_legs_count INTEGER NOT NULL DEFAULT 0;'); } catch (_) {}
      try { db.exec('ALTER TABLE daily_slip_sets ADD COLUMN voided_legs_count INTEGER NOT NULL DEFAULT 0;'); } catch (_) {}
      try { db.exec('ALTER TABLE daily_slip_sets ADD COLUMN raw_joint_probability REAL;'); } catch (_) {}
      try { db.exec('ALTER TABLE daily_slip_sets ADD COLUMN total_margin_cost_pct REAL;'); } catch (_) {}

      // Ensure columns exist on older tables
      try { db.exec('ALTER TABLE profiles ADD COLUMN pending_tier TEXT;'); } catch (_) {}
      try { db.exec('ALTER TABLE profiles ADD COLUMN pending_tier_effective_at TEXT;'); } catch (_) {}
      try { db.exec('ALTER TABLE profiles ADD COLUMN cancel_at_period_end INTEGER NOT NULL DEFAULT 0;'); } catch (_) {}
      try { db.exec('ALTER TABLE profiles ADD COLUMN renewal_reminder_sent_at TEXT;'); } catch (_) {}
      try { db.exec('ALTER TABLE profiles ADD COLUMN trial_started_at TEXT;'); } catch (_) {}
      try { db.exec('ALTER TABLE profiles ADD COLUMN trial_ends_at TEXT;'); } catch (_) {}
      try { db.exec('ALTER TABLE profiles ADD COLUMN trial_reminder_5d_sent_at TEXT;'); } catch (_) {}
      try { db.exec('ALTER TABLE profiles ADD COLUMN trial_ended_email_sent_at TEXT;'); } catch (_) {}
      try { db.exec('ALTER TABLE profiles ADD COLUMN suspended INTEGER NOT NULL DEFAULT 0;'); } catch (_) {}
      try { db.exec('ALTER TABLE profiles ADD COLUMN suspended_at TEXT;'); } catch (_) {}
      try { db.exec('ALTER TABLE profiles ADD COLUMN suspended_reason TEXT;'); } catch (_) {}
      try { db.exec('ALTER TABLE profiles ADD COLUMN last_sign_in_at TEXT;'); } catch (_) {}
      try { db.exec('ALTER TABLE paystack_payments ADD COLUMN raw_webhook TEXT;'); } catch (_) {}
      try { db.exec('ALTER TABLE football_picks ADD COLUMN is_hidden INTEGER NOT NULL DEFAULT 0;'); } catch (_) {}
      try { db.exec('ALTER TABLE football_picks ADD COLUMN voided_reason TEXT;'); } catch (_) {}
      try { db.exec('ALTER TABLE football_picks ADD COLUMN moderated_by TEXT;'); } catch (_) {}
      try { db.exec('ALTER TABLE football_picks ADD COLUMN moderated_at TEXT;'); } catch (_) {}
      try { db.exec('ALTER TABLE football_picks ADD COLUMN line REAL;'); } catch (_) {}
      try { db.exec('ALTER TABLE football_picks ADD COLUMN bookmaker_odds REAL;'); } catch (_) {}
      try { db.exec('ALTER TABLE football_picks ADD COLUMN bookmaker_name TEXT;'); } catch (_) {}
      try { db.exec('ALTER TABLE football_picks ADD COLUMN odds_recorded_at TEXT;'); } catch (_) {}
      try { db.exec('ALTER TABLE football_picks ADD COLUMN record_hash TEXT;'); } catch (_) {}
      try { db.exec('ALTER TABLE bb_picks ADD COLUMN is_hidden INTEGER NOT NULL DEFAULT 0;'); } catch (_) {}
      try { db.exec('ALTER TABLE bb_picks ADD COLUMN voided_reason TEXT;'); } catch (_) {}
      try { db.exec('ALTER TABLE bb_picks ADD COLUMN moderated_by TEXT;'); } catch (_) {}
      try { db.exec('ALTER TABLE bb_picks ADD COLUMN moderated_at TEXT;'); } catch (_) {}
      try { db.exec('ALTER TABLE bb_picks ADD COLUMN bookmaker_name TEXT;'); } catch (_) {}
      try { db.exec('ALTER TABLE bb_picks ADD COLUMN odds_recorded_at TEXT;'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_admin_audit_log_created_at ON admin_audit_log(created_at DESC);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_paystack_payments_created_at ON paystack_payments(created_at DESC);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_football_picks_recorded_at ON football_picks(recorded_at DESC);'); } catch (_) {}
      try { db.exec('ALTER TABLE bb_picks ADD COLUMN raw_probability REAL;'); } catch (_) {}
      try { db.exec('ALTER TABLE bb_picks ADD COLUMN projected_std REAL;'); } catch (_) {}
      try { db.exec('ALTER TABLE bb_picks ADD COLUMN confidence_tier TEXT;'); } catch (_) {}
      try { db.exec('ALTER TABLE bb_picks ADD COLUMN is_model_line INTEGER NOT NULL DEFAULT 1;'); } catch (_) {}
      try { db.exec('ALTER TABLE bb_picks ADD COLUMN price_source TEXT;'); } catch (_) {}
      try { db.exec("ALTER TABLE bb_picks ADD COLUMN evidence_json TEXT DEFAULT '{}';"); } catch (_) {}
      try { db.exec('ALTER TABLE bb_picks ADD COLUMN summary TEXT;'); } catch (_) {}
      try { db.exec('ALTER TABLE bb_picks ADD COLUMN reasoning_json TEXT;'); } catch (_) {}
      try { db.exec('ALTER TABLE bb_picks ADD COLUMN alternates_json TEXT;'); } catch (_) {}
      try { db.exec('ALTER TABLE teams ADD COLUMN is_promoted INTEGER DEFAULT 0;'); } catch (_) {}
      try { db.exec('ALTER TABLE teams ADD COLUMN logo_url TEXT;'); } catch (_) {}
      try { db.exec('ALTER TABLE teams ADD COLUMN logo_source TEXT;'); } catch (_) {}
      try { db.exec('ALTER TABLE bb_teams ADD COLUMN logo_url TEXT;'); } catch (_) {}
      try { db.exec('ALTER TABLE bb_teams ADD COLUMN logo_source TEXT;'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_teams_competition_logo ON teams(competition_code, logo_url);'); } catch (_) {}
      try { db.exec('ALTER TABLE fixtures ADD COLUMN payload_json TEXT;'); } catch (_) {}

      db.exec(`
        CREATE TABLE IF NOT EXISTS api_response_logs (
          id TEXT PRIMARY KEY,
          route TEXT NOT NULL,
          method TEXT NOT NULL DEFAULT 'GET',
          status_code INTEGER NOT NULL,
          duration_ms INTEGER NOT NULL,
          row_count INTEGER NOT NULL DEFAULT 0,
          sport TEXT,
          meta_json TEXT NOT NULL DEFAULT '{}',
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS sync_step_state (
          step_name TEXT PRIMARY KEY,
          status TEXT NOT NULL DEFAULT 'IDLE',
          sport TEXT NOT NULL DEFAULT 'all',
          cursor TEXT,
          total_items INTEGER NOT NULL DEFAULT 0,
          processed_items INTEGER NOT NULL DEFAULT 0,
          last_started_at TEXT,
          last_finished_at TEXT,
          duration_ms INTEGER,
          last_error TEXT,
          details_json TEXT NOT NULL DEFAULT '{}',
          updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS shadow_picks (
          id TEXT PRIMARY KEY,
          fixture_id TEXT NOT NULL,
          league TEXT NOT NULL DEFAULT '',
          market TEXT NOT NULL,
          family TEXT NOT NULL,
          engine_version TEXT NOT NULL,
          probability REAL NOT NULL,
          is_pick INTEGER NOT NULL DEFAULT 1,
          tier TEXT NOT NULL DEFAULT 'LOW',
          checks_passed INTEGER,
          market_probability REAL,
          price REAL,
          outcome REAL,
          settled_at TEXT,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(fixture_id, market, engine_version)
        );
      `);
      try { db.exec(`INSERT OR IGNORE INTO sync_step_state (step_name, status) VALUES ('fixtures', 'IDLE'), ('results', 'IDLE'), ('recompute', 'IDLE'), ('settlement', 'IDLE');`); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_shadow_picks_created_at ON shadow_picks(created_at DESC);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_shadow_picks_family ON shadow_picks(family);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_shadow_picks_settled_at ON shadow_picks(settled_at);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_api_response_logs_created_at ON api_response_logs(created_at DESC);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_api_response_logs_route_created ON api_response_logs(route, created_at DESC);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_fixtures_comp_kickoff ON fixtures(competition_id, kickoff_time ASC);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_fixtures_comp_code_kickoff ON fixtures(competition_code, kickoff_time ASC);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_fixtures_status_kickoff ON fixtures(status, kickoff_time ASC);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_fixtures_comp_status_kickoff ON fixtures(competition_id, status, kickoff_time ASC);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_fixtures_kickoff_id ON fixtures(kickoff_time ASC, id ASC);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_fixtures_updated_at ON fixtures(updated_at DESC);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_football_picks_kickoff ON football_picks(kickoff_time);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_football_picks_comp_kickoff ON football_picks(competition_code, kickoff_time DESC);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_football_picks_tier ON football_picks(confidence_tier);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_football_picks_market_kickoff ON football_picks(market_code, kickoff_time DESC);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_football_picks_hidden_kickoff ON football_picks(is_hidden, kickoff_time DESC);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_matches_comp_kickoff ON matches(competition_code, kickoff_time DESC);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_odds_snapshots_match_obs ON odds_snapshots(match_id, snapshot_type, observed_at DESC);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_odds_snapshots_obs ON odds_snapshots(observed_at DESC);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_lineups_fixture ON lineups(fixture_id);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_bb_games_date_status ON bb_games(game_date, status);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_bb_games_league_date ON bb_games(league, game_date DESC);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_bb_games_kickoff ON bb_games(kickoff_utc);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_bb_picks_game_top ON bb_picks(game_id, is_top_pick);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_bb_picks_top_kickoff ON bb_picks(is_top_pick, kickoff_utc DESC);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_bb_picks_kickoff ON bb_picks(kickoff_utc);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_bb_picks_league_kickoff ON bb_picks(league, kickoff_utc DESC);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_bb_picks_market ON bb_picks(market_category, kickoff_utc DESC);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_bb_settlements_status ON bb_settlements(settlement_status);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_bb_settlements_game ON bb_settlements(game_id);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_bb_odds_game ON bb_odds_snapshots(game_id, observed_at DESC);'); } catch (_) {}
      try { db.exec('ALTER TABLE matches ADD COLUMN referee TEXT;'); } catch (_) {}
      try { db.exec('ALTER TABLE matches ADD COLUMN result TEXT;'); } catch (_) {}
      try { db.exec('ALTER TABLE matches ADD COLUMN home_fouls INTEGER;'); } catch (_) {}
      try { db.exec('ALTER TABLE matches ADD COLUMN away_fouls INTEGER;'); } catch (_) {}
      try { db.exec('ALTER TABLE matches ADD COLUMN tournament TEXT;'); } catch (_) {}
      try { db.exec('ALTER TABLE matches ADD COLUMN is_playoff INTEGER DEFAULT 0;'); } catch (_) {}
      try { db.exec('ALTER TABLE fixtures ADD COLUMN competition_id TEXT;'); } catch (_) {}
      try { db.exec('ALTER TABLE fixtures ADD COLUMN home_score INTEGER;'); } catch (_) {}
      try { db.exec('ALTER TABLE fixtures ADD COLUMN away_score INTEGER;'); } catch (_) {}
      try { db.exec('ALTER TABLE fixtures ADD COLUMN venue TEXT;'); } catch (_) {}
      try { db.exec('ALTER TABLE fixtures ADD COLUMN referee TEXT;'); } catch (_) {}
      try { db.exec('ALTER TABLE fixtures ADD COLUMN payload_json TEXT;'); } catch (_) {}
      try { db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_fixtures_provider_id ON fixtures(provider_id);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_rivalries_pair ON rivalries(team_a_id, team_b_id);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_provider_call_logs_ts ON provider_call_logs(timestamp DESC);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_matches_home_kickoff ON matches(home_team_id, kickoff_time DESC);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_matches_away_kickoff ON matches(away_team_id, kickoff_time DESC);'); } catch (_) {}
      try { db.exec("ALTER TABLE competitions ADD COLUMN sport TEXT NOT NULL DEFAULT 'football';"); } catch (_) {}
      try { db.exec("ALTER TABLE competitions ADD COLUMN aliases TEXT NOT NULL DEFAULT '[]';"); } catch (_) {}
      try { db.exec('ALTER TABLE competitions ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 100;'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_competitions_sport_sort ON competitions(sport, sort_order, name);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_football_picks_recorded_fix ON football_picks(recorded_at DESC, fixture_id ASC);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_bb_picks_recorded_id ON bb_picks(recorded_at DESC, id ASC);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_bb_picks_qual_kickoff ON bb_picks(qualification_status, kickoff_utc DESC);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_bb_picks_hidden_rec ON bb_picks(is_hidden, recorded_at DESC);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_bb_games_status_kickoff ON bb_games(status, kickoff_utc DESC);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_bb_games_updated_at ON bb_games(updated_at DESC);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_matches_kickoff_id ON matches(kickoff_time DESC, id ASC);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_profiles_created_id ON profiles(created_at DESC, id ASC);'); } catch (_) {}
      try { db.exec('CREATE INDEX IF NOT EXISTS idx_provider_call_logs_prov_ts ON provider_call_logs(provider, timestamp DESC);'); } catch (_) {}
      try {
        const upsertComp = db.prepare(`
          INSERT INTO competitions (
            id, code, name, country, sport, aliases, sort_order, emblem_url, tier,
            avg_goals_per_game, avg_corners_per_game, avg_cards_per_game, is_active, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            code = excluded.code,
            name = excluded.name,
            country = excluded.country,
            sport = excluded.sport,
            aliases = excluded.aliases,
            sort_order = excluded.sort_order,
            emblem_url = excluded.emblem_url,
            tier = excluded.tier,
            avg_goals_per_game = excluded.avg_goals_per_game,
            avg_corners_per_game = excluded.avg_corners_per_game,
            avg_cards_per_game = excluded.avg_cards_per_game,
            is_active = excluded.is_active,
            updated_at = excluded.updated_at
        `);
        const nowIso = new Date().toISOString();
        db.exec('BEGIN');
        try {
          for (const c of Object.values(CANONICAL_COMPETITIONS_CATALOG)) {
            upsertComp.run(
              c.id,
              c.code,
              c.name,
              c.country,
              c.sport || 'football',
              JSON.stringify(c.aliases || []),
              c.sortOrder ?? 100,
              c.emblemUrl || '',
              c.tier ?? 1,
              c.avgGoalsPerGame ?? 0,
              c.avgCornersPerGame ?? 0,
              c.avgCardsPerGame ?? 0,
              c.isActive ? 1 : 0,
              nowIso
            );
          }
          db.exec('COMMIT');
        } catch (seedTxErr) {
          try { db.exec('ROLLBACK'); } catch (_) {}
          throw seedTxErr;
        }
      } catch (compSeedErr: any) {
        console.warn('[LocalSupabase] Competition seed warning:', compSeedErr?.message || compSeedErr);
      }
      state.schemaInitialized = true;
    }

    state.db = db;
    return state.db;
  } catch (err: any) {
    console.warn('[LocalSupabase] Failed to initialize local SQLite database:', err?.message || err);
    return null;
  }
}

function createNoopQueryBuilder() {
  const builder: any = {
    select: () => builder,
    delete: () => builder,
    update: () => builder,
    upsert: () => Promise.resolve({ data: [], error: null }),
    eq: () => builder,
    neq: () => builder,
    is: () => builder,
    not: () => builder,
    in: () => builder,
    gte: () => builder,
    lte: () => builder,
    gt: () => builder,
    lt: () => builder,
    or: () => builder,
    order: () => builder,
    limit: () => builder,
    range: () => builder,
    then: (resolve: (res: any) => void, reject?: (err: any) => void) =>
      Promise.resolve({ data: [], count: 0, error: null }).then(resolve, reject),
  };
  return builder;
}

function createMisconfiguredProdQueryBuilder(errMessage: string) {
  const errObj = { message: errMessage, code: 'PERSISTENCE_MISCONFIGURED' };
  const builder: any = {
    select: () => builder,
    delete: () => builder,
    update: () => builder,
    upsert: () => Promise.resolve({ data: null, error: errObj }),
    eq: () => builder,
    neq: () => builder,
    is: () => builder,
    not: () => builder,
    in: () => builder,
    gte: () => builder,
    lte: () => builder,
    gt: () => builder,
    lt: () => builder,
    or: () => builder,
    order: () => builder,
    limit: () => builder,
    range: () => builder,
    then: (resolve: (res: any) => void, reject?: (err: any) => void) =>
      Promise.resolve({ data: null, count: 0, error: errObj }).then(resolve, reject),
  };
  return builder;
}

function createMisconfiguredProdClient(errMessage: string): any {
  const errObj = { message: errMessage, code: 'PERSISTENCE_MISCONFIGURED' };
  return {
    from: () => createMisconfiguredProdQueryBuilder(errMessage),
    rpc: () => Promise.resolve({ data: null, error: errObj }),
    auth: {
      persistSession: false,
    },
  };
}

function createLocalSupabaseClient(): any {
  return {
    from: (table: string) => {
      const db = getLocalDatabase();
      if (!db) {
        return createNoopQueryBuilder();
      }
      return new LocalSupabaseQueryBuilder(db, table);
    },
    rpc: async (fnName: string, params?: Record<string, any>) => {
      if (fnName === 'get_fixture_teams_recent_matches') {
        try {
          const db = getLocalDatabase();
          if (!db) {
            return { data: { matches: [], odds: [], promoted_team_ids: [] }, error: null };
          }
          const teamIds: string[] = Array.isArray(params?.team_ids)
            ? Array.from(new Set(params.team_ids.filter((x: any) => typeof x === 'string' && x.trim() !== '')))
            : [];
          const perTeamLimit = Math.max(1, Math.min(500, Number(params?.per_team_limit) || 200));
          const fixtureIds: string[] = Array.isArray(params?.fixture_ids)
            ? Array.from(new Set(params.fixture_ids.filter((x: any) => typeof x === 'string' && x.trim() !== '')))
            : [];
          const refereeNames: string[] = Array.isArray(params?.referee_names)
            ? Array.from(new Set(params.referee_names.filter((x: any) => typeof x === 'string' && x.trim() !== '').map((x: string) => x.trim().toLowerCase())))
            : [];

          let matches: any[] = [];
          if (teamIds.length > 0 || refereeNames.length > 0) {
            const teamPlaceholders = teamIds.map(() => '?').join(', ');
            const refPlaceholders = refereeNames.map(() => '?').join(', ');
            const ctes: string[] = [];
            const unionSelects: string[] = [];
            const sqlParams: any[] = [];

            if (teamIds.length > 0) {
              ctes.push(`
                team_matches AS (
                  SELECT m.*, m.home_team_id AS _tid
                  FROM matches m
                  WHERE m.home_team_id IN (${teamPlaceholders})
                    AND m.home_score IS NOT NULL
                    AND m.away_score IS NOT NULL
                    AND (m.is_playoff IS NULL OR m.is_playoff = 0)
                  UNION ALL
                  SELECT m.*, m.away_team_id AS _tid
                  FROM matches m
                  WHERE m.away_team_id IN (${teamPlaceholders})
                    AND m.home_score IS NOT NULL
                    AND m.away_score IS NOT NULL
                    AND (m.is_playoff IS NULL OR m.is_playoff = 0)
                ),
                ranked_team AS (
                  SELECT *, ROW_NUMBER() OVER (PARTITION BY _tid ORDER BY kickoff_time DESC, id ASC) AS rn
                  FROM team_matches
                )
              `);
              sqlParams.push(...teamIds, ...teamIds);
              unionSelects.push(`SELECT id FROM ranked_team WHERE rn <= ${perTeamLimit}`);
            }

            if (refereeNames.length > 0) {
              ctes.push(`
                ranked_ref AS (
                  SELECT id, ROW_NUMBER() OVER (PARTITION BY LOWER(TRIM(referee)) ORDER BY kickoff_time DESC, id ASC) AS rn
                  FROM matches
                  WHERE referee IS NOT NULL
                    AND LOWER(TRIM(referee)) IN (${refPlaceholders})
                    AND home_score IS NOT NULL
                    AND away_score IS NOT NULL
                    AND (is_playoff IS NULL OR is_playoff = 0)
                )
              `);
              sqlParams.push(...refereeNames);
              unionSelects.push(`SELECT id FROM ranked_ref WHERE rn <= ${perTeamLimit}`);
            }

            const sql = `
              WITH ${ctes.join(', ')}
              SELECT
                id, provider_id, competition_code, season, matchday,
                home_team_id, away_team_id, home_team_name, away_team_name,
                kickoff_time, kickoff_date, status, home_score, away_score,
                home_half_time_score, away_half_time_score,
                home_corners, away_corners, home_first_half_corners, away_first_half_corners,
                home_yellow_cards, away_yellow_cards, home_red_cards, away_red_cards,
                home_shots, away_shots, home_shots_on_target, away_shots_on_target,
                home_fouls, away_fouls, referee, result, tournament, is_playoff, source
              FROM matches
              WHERE id IN (${unionSelects.join(' UNION ')})
              ORDER BY kickoff_time DESC, id ASC
            `;
            matches = db.prepare(sql).all(...sqlParams) as any[];
          }

          let odds: any[] = [];
          if (fixtureIds.length > 0) {
            const oddsPlaceholders = fixtureIds.map(() => '?').join(', ');
            odds = db
              .prepare(
                `SELECT id, match_id, bookmaker, market_code, selection, decimal_odds, observed_at, snapshot_type, source
                 FROM odds_snapshots
                 WHERE match_id IN (${oddsPlaceholders})
                 ORDER BY id ASC`
              )
              .all(...fixtureIds) as any[];
          }

          const promotedRows = db.prepare('SELECT id FROM teams WHERE is_promoted = 1').all() as Array<{ id: string }>;
          const promotedTeamIds = promotedRows.map(r => r.id).filter(Boolean);

          return {
            data: {
              matches,
              odds,
              promoted_team_ids: promotedTeamIds,
            },
            error: null,
          };
        } catch (err: any) {
          return { data: null, error: { message: err?.message || 'Local RPC error', code: 'LOCAL_RPC_ERROR' } };
        }
      }
      if (fnName === 'get_bb_data_status_aggregates') {
        try {
          const db = getLocalDatabase();
          if (!db) {
            return {
              data: {
                totalGames: 0,
                totalTeams: 0,
                earliestDate: null,
                latestDate: null,
                gamesPerLeagueAndSeason: [],
                leagueSummary: [],
              },
              error: null,
            };
          }

          const totals = db.prepare(`
            SELECT
              COUNT(*) AS totalGames,
              MIN(game_date) AS earliestDate,
              COALESCE(MAX(CASE WHEN status = 'FINISHED' THEN game_date END), MAX(game_date)) AS latestDate
            FROM bb_games
          `).get() as { totalGames: number; earliestDate: string | null; latestDate: string | null } | undefined;

          const teamRow = db.prepare('SELECT COUNT(*) AS c FROM bb_teams').get() as { c: number } | undefined;

          const byLeagueSeason = db.prepare(`
            SELECT
              league,
              season,
              COUNT(*) AS count,
              SUM(CASE WHEN status = 'FINISHED' THEN 1 ELSE 0 END) AS finishedCount,
              SUM(CASE WHEN h1_home IS NOT NULL AND h1_away IS NOT NULL THEN 1 ELSE 0 END) AS withHalfScoresCount,
              MIN(game_date) AS earliestDate,
              COALESCE(MAX(CASE WHEN status = 'FINISHED' THEN game_date END), MAX(game_date)) AS latestDate
            FROM bb_games
            GROUP BY league, season
            ORDER BY league ASC, season DESC
          `).all() as Array<any>;

          const byLeague = db.prepare(`
            SELECT
              league,
              COUNT(*) AS count,
              SUM(CASE WHEN status = 'FINISHED' THEN 1 ELSE 0 END) AS finishedCount,
              SUM(CASE WHEN h1_home IS NOT NULL AND h1_away IS NOT NULL THEN 1 ELSE 0 END) AS withHalfScoresCount,
              MIN(game_date) AS earliestDate,
              COALESCE(MAX(CASE WHEN status = 'FINISHED' THEN game_date END), MAX(game_date)) AS latestDate
            FROM bb_games
            GROUP BY league
            ORDER BY league ASC
          `).all() as Array<any>;

          return {
            data: {
              totalGames: Number(totals?.totalGames) || 0,
              totalTeams: Number(teamRow?.c) || 0,
              earliestDate: totals?.earliestDate || null,
              latestDate: totals?.latestDate || null,
              gamesPerLeagueAndSeason: byLeagueSeason.map((r) => {
                const count = Number(r.count) || 0;
                const withHalf = Number(r.withHalfScoresCount) || 0;
                return {
                  league: r.league,
                  season: r.season,
                  count,
                  finishedCount: Number(r.finishedCount) || 0,
                  withHalfScoresCount: withHalf,
                  halfScoresPct: count > 0 ? Math.round((withHalf * 1000) / count) / 10 : 0,
                  earliestDate: r.earliestDate || null,
                  latestDate: r.latestDate || null,
                };
              }),
              leagueSummary: byLeague.map((r) => {
                const count = Number(r.count) || 0;
                const withHalf = Number(r.withHalfScoresCount) || 0;
                return {
                  league: r.league,
                  count,
                  finishedCount: Number(r.finishedCount) || 0,
                  withHalfScoresCount: withHalf,
                  halfScoresPct: count > 0 ? Math.round((withHalf * 1000) / count) / 10 : 0,
                  earliestDate: r.earliestDate || null,
                  latestDate: r.latestDate || null,
                };
              }),
            },
            error: null,
          };
        } catch (err: any) {
          return { data: null, error: { message: err?.message || 'Local BB RPC error', code: 'LOCAL_RPC_ERROR' } };
        }
      }
      if (fnName === 'get_bb_forward_summary') {
        try {
          const db = getLocalDatabase();
          if (!db) {
            return {
              data: {
                sport: 'basketball',
                totalPicks: 0,
                settledCount: 0,
                pendingCount: 0,
                wonCount: 0,
                lostCount: 0,
                pushCount: 0,
                voidCount: 0,
                brierScore: null,
                logLoss: null,
                pricedSettledCount: 0,
                yieldRoi: null,
                byLeague: [],
                byMarketCategory: [],
              },
              error: null,
            };
          }

          const totals = db.prepare(`
            SELECT
              COUNT(*) AS totalPicks,
              SUM(CASE WHEN s.settlement_status IN ('WON', 'LOST', 'PUSH') THEN 1 ELSE 0 END) AS settledCount,
              SUM(CASE WHEN COALESCE(s.settlement_status, 'PENDING') = 'PENDING' THEN 1 ELSE 0 END) AS pendingCount,
              SUM(CASE WHEN s.settlement_status = 'WON' THEN 1 ELSE 0 END) AS wonCount,
              SUM(CASE WHEN s.settlement_status = 'LOST' THEN 1 ELSE 0 END) AS lostCount,
              SUM(CASE WHEN s.settlement_status = 'PUSH' THEN 1 ELSE 0 END) AS pushCount,
              SUM(CASE WHEN s.settlement_status = 'VOID' THEN 1 ELSE 0 END) AS voidCount,
              AVG(CASE WHEN s.settlement_status IN ('WON', 'LOST') AND s.brier_error IS NOT NULL THEN s.brier_error END) AS brierScore,
              AVG(CASE WHEN s.settlement_status IN ('WON', 'LOST') AND s.log_loss IS NOT NULL THEN s.log_loss END) AS logLoss,
              SUM(CASE WHEN s.settlement_status IN ('WON', 'LOST', 'PUSH') AND p.market_odds IS NOT NULL THEN 1 ELSE 0 END) AS pricedSettledCount,
              SUM(CASE
                WHEN p.market_odds IS NOT NULL AND s.settlement_status = 'WON' THEN (p.market_odds - 1.0)
                WHEN p.market_odds IS NOT NULL AND s.settlement_status = 'LOST' THEN -1.0
                ELSE 0.0
              END) AS pricedProfitUnits
            FROM bb_picks p
            LEFT JOIN bb_settlements s ON s.pick_id = p.id
          `).get() as any;

          const pricedCount = Number(totals?.pricedSettledCount) || 0;
          const pricedRoi =
            pricedCount > 0 && totals?.pricedProfitUnits !== null && totals?.pricedProfitUnits !== undefined
              ? Math.round(((Number(totals.pricedProfitUnits) * 100) / pricedCount) * 100) / 100
              : null;

          const byLeague = db.prepare(`
            SELECT
              p.league AS league,
              COUNT(*) AS totalPicks,
              SUM(CASE WHEN s.settlement_status IN ('WON', 'LOST') THEN 1 ELSE 0 END) AS gradedCount,
              SUM(CASE WHEN s.settlement_status = 'WON' THEN 1 ELSE 0 END) AS won,
              SUM(CASE WHEN s.settlement_status = 'LOST' THEN 1 ELSE 0 END) AS lost,
              SUM(CASE WHEN s.settlement_status = 'PUSH' THEN 1 ELSE 0 END) AS pushed,
              AVG(CASE WHEN s.settlement_status IN ('WON', 'LOST') THEN s.brier_error END) AS brierScore,
              AVG(CASE WHEN s.settlement_status IN ('WON', 'LOST') THEN s.log_loss END) AS logLoss
            FROM bb_picks p
            LEFT JOIN bb_settlements s ON s.pick_id = p.id
            GROUP BY p.league
            ORDER BY p.league ASC
          `).all() as Array<any>;

          const byMarketCategory = db.prepare(`
            SELECT
              p.market_category AS marketCategory,
              COUNT(*) AS totalPicks,
              SUM(CASE WHEN s.settlement_status IN ('WON', 'LOST') THEN 1 ELSE 0 END) AS gradedCount,
              SUM(CASE WHEN s.settlement_status = 'WON' THEN 1 ELSE 0 END) AS won,
              SUM(CASE WHEN s.settlement_status = 'LOST' THEN 1 ELSE 0 END) AS lost,
              SUM(CASE WHEN s.settlement_status = 'PUSH' THEN 1 ELSE 0 END) AS pushed,
              AVG(CASE WHEN s.settlement_status IN ('WON', 'LOST') THEN s.brier_error END) AS brierScore,
              AVG(CASE WHEN s.settlement_status IN ('WON', 'LOST') THEN s.log_loss END) AS logLoss
            FROM bb_picks p
            LEFT JOIN bb_settlements s ON s.pick_id = p.id
            GROUP BY p.market_category
            ORDER BY p.market_category ASC
          `).all() as Array<any>;

          return {
            data: {
              sport: 'basketball',
              totalPicks: Number(totals?.totalPicks) || 0,
              settledCount: Number(totals?.settledCount) || 0,
              pendingCount: Number(totals?.pendingCount) || 0,
              wonCount: Number(totals?.wonCount) || 0,
              lostCount: Number(totals?.lostCount) || 0,
              pushCount: Number(totals?.pushCount) || 0,
              voidCount: Number(totals?.voidCount) || 0,
              brierScore: totals?.brierScore !== null && totals?.brierScore !== undefined ? Number(totals.brierScore) : null,
              logLoss: totals?.logLoss !== null && totals?.logLoss !== undefined ? Number(totals.logLoss) : null,
              pricedSettledCount: pricedCount,
              yieldRoi: pricedRoi,
              byLeague,
              byMarketCategory,
            },
            error: null,
          };
        } catch (err: any) {
          return { data: null, error: { message: err?.message || 'Local BB forward RPC error', code: 'LOCAL_RPC_ERROR' } };
        }
      }
      return {
        data: null,
        error: { message: `RPC function ${fnName} is not registered on local SQLite adapter`, code: 'LOCAL_RPC_UNSUPPORTED' },
      };
    },
    auth: {
      persistSession: false,
    },
  };
}

// Real Supabase Postgres client when credentials exist.
// Production refuses local SQLite fallback so fixtures/sync_state are never written to ephemeral files.
export const supabase = isRemoteSupabase
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: typeof window !== 'undefined',
      },
    })
  : isProductionRuntime()
  ? createMisconfiguredProdClient(persistenceBackendInfo().message)
  : createLocalSupabaseClient();

export {
  DEFAULT_USER_PREFERENCES as DEFAULT_DEMO_PREFERENCES,
  getStoredPreferences,
  setStoredPreferences,
  getStoredSavedFixtures,
  toggleStoredSavedFixture,
  clearStoredSavedFixtures,
  clearAllClientUserCaches,
} from '@/lib/storage/userStorage';
