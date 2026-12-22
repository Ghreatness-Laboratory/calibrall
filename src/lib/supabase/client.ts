import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export type PersistenceBackendKind = 'supabase' | 'sqlite' | 'memory' | 'misconfigured';

export interface PersistenceBackendInfo {
  backend: PersistenceBackendKind;
  isRemoteSupabase: boolean;
  isLocalSqlite: boolean;
  localSqliteAllowed?: boolean;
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

const hasRemoteSupabaseEnv = Boolean(
  _supaUrl && _activeKey && /^https?:\/\//i.test(_supaUrl)
);

const globalForSqlite = globalThis as unknown as {
  __calibrall_local_sqlite_db?: any;
  __calibrall_local_sqlite_tried?: boolean;
};

export function getLocalDatabase(): any | null {
  if (typeof window !== 'undefined' || isProductionRuntime() || hasRemoteSupabaseEnv) return null;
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

function safeIdent(name: string): string {
  const cleaned = String(name || '').trim();
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(cleaned)) {
    throw new Error(`Invalid SQL identifier: ${cleaned}`);
  }
  return `"${cleaned}"`;
}

function toSqliteValue(val: unknown): string | number | null {
  if (val === undefined || val === null) return null;
  if (typeof val === 'boolean') return val ? 1 : 0;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  if (typeof val === 'string') return val;
  if (val instanceof Date) return val.toISOString();
  try {
    return JSON.stringify(val);
  } catch {
    return String(val);
  }
}

type WhereClause =
  | { kind: 'op'; col: string; op: '=' | '!=' | '>' | '>=' | '<' | '<='; val: unknown }
  | { kind: 'in'; col: string; vals: unknown[] }
  | { kind: 'is'; col: string; val: null | boolean }
  | { kind: 'like'; col: string; val: string; nocase: boolean };

class LocalSqliteQueryBuilder {
  private db: any;
  private table: string;
  private mode: 'select' | 'insert' | 'upsert' | 'update' | 'delete' = 'select';
  private selectCols = '*';
  private wantCount = false;
  private headOnly = false;
  private payload: any = null;
  private onConflictCols: string[] = [];
  private wheres: WhereClause[] = [];
  private orders: Array<{ col: string; asc: boolean }> = [];
  private rangeBounds: [number, number] | null = null;
  private limitVal: number | null = null;
  private singleMode: 'none' | 'single' | 'maybe' = 'none';

  constructor(db: any, table: string) {
    this.db = db;
    this.table = table;
  }

  select(columns = '*', opts?: { count?: 'exact' | 'planned' | 'estimated'; head?: boolean }) {
    if (this.mode === 'select') {
      this.selectCols = columns;
    }
    if (opts?.count) this.wantCount = true;
    if (opts?.head) this.headOnly = true;
    return this;
  }

  insert(rows: any) {
    this.mode = 'insert';
    this.payload = rows;
    return this;
  }

  upsert(rows: any, opts?: { onConflict?: string }) {
    this.mode = 'upsert';
    this.payload = rows;
    this.onConflictCols = opts?.onConflict
      ? opts.onConflict.split(',').map((c) => c.trim()).filter(Boolean)
      : [];
    return this;
  }

  update(patch: any) {
    this.mode = 'update';
    this.payload = patch;
    return this;
  }

  delete() {
    this.mode = 'delete';
    return this;
  }

  eq(col: string, val: unknown) {
    this.wheres.push({ kind: 'op', col, op: '=', val });
    return this;
  }

  neq(col: string, val: unknown) {
    this.wheres.push({ kind: 'op', col, op: '!=', val });
    return this;
  }

  gt(col: string, val: unknown) {
    this.wheres.push({ kind: 'op', col, op: '>', val });
    return this;
  }

  gte(col: string, val: unknown) {
    this.wheres.push({ kind: 'op', col, op: '>=', val });
    return this;
  }

  lt(col: string, val: unknown) {
    this.wheres.push({ kind: 'op', col, op: '<', val });
    return this;
  }

  lte(col: string, val: unknown) {
    this.wheres.push({ kind: 'op', col, op: '<=', val });
    return this;
  }

  in(col: string, vals: unknown[]) {
    this.wheres.push({ kind: 'in', col, vals: Array.isArray(vals) ? vals : [] });
    return this;
  }

  is(col: string, val: null | boolean) {
    this.wheres.push({ kind: 'is', col, val });
    return this;
  }

  like(col: string, val: string) {
    this.wheres.push({ kind: 'like', col, val, nocase: false });
    return this;
  }

  ilike(col: string, val: string) {
    this.wheres.push({ kind: 'like', col, val, nocase: true });
    return this;
  }

  order(col: string, opts?: { ascending?: boolean }) {
    this.orders.push({ col, asc: opts?.ascending !== false });
    return this;
  }

  range(from: number, to: number) {
    this.rangeBounds = [from, to];
    return this;
  }

  limit(n: number) {
    this.limitVal = n;
    return this;
  }

  single() {
    this.singleMode = 'single';
    return this;
  }

  maybeSingle() {
    this.singleMode = 'maybe';
    return this;
  }

  private buildWhere(): { sql: string; params: Array<string | number | null> } {
    if (this.wheres.length === 0) return { sql: '', params: [] };
    const parts: string[] = [];
    const params: Array<string | number | null> = [];
    for (const w of this.wheres) {
      const colSql = safeIdent(w.col);
      if (w.kind === 'op') {
        if (w.val === null) {
          parts.push(w.op === '=' ? `${colSql} IS NULL` : `${colSql} IS NOT NULL`);
        } else {
          parts.push(`${colSql} ${w.op} ?`);
          params.push(toSqliteValue(w.val));
        }
      } else if (w.kind === 'is') {
        if (w.val === null) parts.push(`${colSql} IS NULL`);
        else {
          parts.push(`${colSql} = ?`);
          params.push(w.val ? 1 : 0);
        }
      } else if (w.kind === 'in') {
        if (w.vals.length === 0) {
          parts.push('1 = 0');
        } else {
          const placeholders = w.vals.map(() => '?').join(', ');
          parts.push(`${colSql} IN (${placeholders})`);
          for (const v of w.vals) params.push(toSqliteValue(v));
        }
      } else if (w.kind === 'like') {
        parts.push(w.nocase ? `LOWER(${colSql}) LIKE LOWER(?)` : `${colSql} LIKE ?`);
        params.push(String(w.val));
      }
    }
    return { sql: ` WHERE ${parts.join(' AND ')}`, params };
  }

  private formatResult(rows: any[] | null, count: number | null, error: any) {
    if (error) {
      return { data: null, count: null, error: { message: String(error?.message || error) } };
    }
    if (this.headOnly) {
      return { data: null, count: count ?? 0, error: null };
    }
    if (this.singleMode === 'single') {
      const row = rows && rows.length > 0 ? rows[0] : null;
      if (!row) return { data: null, count, error: { message: 'Row not found' } };
      return { data: row, count, error: null };
    }
    if (this.singleMode === 'maybe') {
      return { data: rows && rows.length > 0 ? rows[0] : null, count, error: null };
    }
    return { data: rows ?? [], count, error: null };
  }

  private execute() {
    try {
      const tbl = safeIdent(this.table);
      if (this.mode === 'select') {
        const colsRaw = this.selectCols.trim();
        const colsSql =
          !colsRaw || colsRaw === '*'
            ? '*'
            : colsRaw
                .split(',')
                .map((c) => c.trim())
                .filter(Boolean)
                .map((c) => (c === '*' ? '*' : safeIdent(c)))
                .join(', ');
        const where = this.buildWhere();
        let count: number | null = null;
        if (this.wantCount) {
          const cRow = this.db.prepare(`SELECT COUNT(*) AS cnt FROM ${tbl}${where.sql}`).get(...where.params);
          count = Number(cRow?.cnt ?? 0);
        }
        if (this.headOnly) {
          return this.formatResult(null, count, null);
        }
        let sql = `SELECT ${colsSql} FROM ${tbl}${where.sql}`;
        if (this.orders.length > 0) {
          sql += ` ORDER BY ${this.orders.map((o) => `${safeIdent(o.col)} ${o.asc ? 'ASC' : 'DESC'}`).join(', ')}`;
        }
        const params = [...where.params];
        if (this.rangeBounds) {
          const [from, to] = this.rangeBounds;
          const lim = Math.max(0, to - from + 1);
          sql += ` LIMIT ? OFFSET ?`;
          params.push(lim, Math.max(0, from));
        } else if (this.limitVal !== null) {
          sql += ` LIMIT ?`;
          params.push(Math.max(0, this.limitVal));
        }
        const rows = this.db.prepare(sql).all(...params);
        return this.formatResult(rows, count, null);
      }

      if (this.mode === 'insert' || this.mode === 'upsert') {
        const rowsArr = Array.isArray(this.payload) ? this.payload : this.payload ? [this.payload] : [];
        if (rowsArr.length === 0) return this.formatResult([], 0, null);
        const colList = Object.keys(rowsArr[0]);
        const colsSql = colList.map(safeIdent).join(', ');
        const placeholders = colList.map(() => '?').join(', ');

        let sql = `INSERT INTO ${tbl} (${colsSql}) VALUES (${placeholders})`;
        if (this.mode === 'upsert' && this.onConflictCols.length > 0) {
          const conflictSql = this.onConflictCols.map(safeIdent).join(', ');
          const updateCols = colList.filter((c) => !this.onConflictCols.includes(c));
          if (updateCols.length > 0) {
            const setSql = updateCols.map((c) => `${safeIdent(c)} = excluded.${safeIdent(c)}`).join(', ');
            sql += ` ON CONFLICT(${conflictSql}) DO UPDATE SET ${setSql}`;
          } else {
            sql += ` ON CONFLICT(${conflictSql}) DO NOTHING`;
          }
        } else if (this.mode === 'upsert') {
          sql = `INSERT OR REPLACE INTO ${tbl} (${colsSql}) VALUES (${placeholders})`;
        }

        const stmt = this.db.prepare(sql);
        this.db.exec('BEGIN');
        try {
          for (const row of rowsArr) {
            stmt.run(...colList.map((c) => toSqliteValue(row[c])));
          }
          this.db.exec('COMMIT');
        } catch (err) {
          this.db.exec('ROLLBACK');
          throw err;
        }
        return this.formatResult(rowsArr, rowsArr.length, null);
      }

      if (this.mode === 'update') {
        const patch = this.payload || {};
        const keys = Object.keys(patch);
        if (keys.length === 0) return this.formatResult([], 0, null);
        const setSql = keys.map((k) => `${safeIdent(k)} = ?`).join(', ');
        const where = this.buildWhere();
        const sql = `UPDATE ${tbl} SET ${setSql}${where.sql}`;
        this.db.prepare(sql).run(...keys.map((k) => toSqliteValue(patch[k])), ...where.params);
        return this.formatResult([], null, null);
      }

      if (this.mode === 'delete') {
        const where = this.buildWhere();
        this.db.prepare(`DELETE FROM ${tbl}${where.sql}`).run(...where.params);
        return this.formatResult([], null, null);
      }

      return this.formatResult([], null, null);
    } catch (err: any) {
      return this.formatResult(null, null, err);
    }
  }

  then(resolve: (value: any) => any, reject?: (reason: any) => any) {
    return Promise.resolve(this.execute()).then(resolve, reject);
  }
}

function runLocalRpc(db: any, fnName: string): { data: any; error: any } {
  try {
    if (fnName === 'get_bb_data_status_aggregates') {
      const lsRows = db
        .prepare(
          `SELECT league, season,
                  COUNT(*) AS count,
                  SUM(CASE WHEN status = 'FINISHED' THEN 1 ELSE 0 END) AS finishedCount,
                  SUM(CASE WHEN h1_home IS NOT NULL AND h1_away IS NOT NULL THEN 1 ELSE 0 END) AS withHalfScoresCount,
                  MIN(game_date) AS earliestDate,
                  MAX(CASE WHEN status = 'FINISHED' THEN game_date ELSE NULL END) AS latestDate
           FROM bb_games
           GROUP BY league, season
           ORDER BY league ASC, season DESC`
        )
        .all();
      const lRows = db
        .prepare(
          `SELECT league,
                  COUNT(*) AS count,
                  SUM(CASE WHEN status = 'FINISHED' THEN 1 ELSE 0 END) AS finishedCount,
                  SUM(CASE WHEN h1_home IS NOT NULL AND h1_away IS NOT NULL THEN 1 ELSE 0 END) AS withHalfScoresCount,
                  MIN(game_date) AS earliestDate,
                  MAX(CASE WHEN status = 'FINISHED' THEN game_date ELSE NULL END) AS latestDate
           FROM bb_games
           GROUP BY league`
        )
        .all();
      const tot = db
        .prepare(
          `SELECT COUNT(*) AS totalGames, MIN(game_date) AS earliestDate, MAX(game_date) AS latestDate FROM bb_games`
        )
        .get();
      const teamTot = db.prepare(`SELECT COUNT(*) AS totalTeams FROM bb_teams`).get();
      return {
        data: {
          totalGames: Number(tot?.totalGames ?? 0),
          totalTeams: Number(teamTot?.totalTeams ?? 0),
          earliestDate: tot?.earliestDate || null,
          latestDate: tot?.latestDate || null,
          gamesPerLeagueAndSeason: lsRows.map((r: any) => ({
            league: r.league,
            season: r.season,
            count: Number(r.count) || 0,
            finishedCount: Number(r.finishedCount) || 0,
            withHalfScoresCount: Number(r.withHalfScoresCount) || 0,
            halfScoresPct:
              Number(r.count) > 0
                ? Math.round((Number(r.withHalfScoresCount) * 1000) / Number(r.count)) / 10
                : 0,
            earliestDate: r.earliestDate || null,
            latestDate: r.latestDate || null,
          })),
          leagueSummary: lRows.map((r: any) => ({
            league: r.league,
            count: Number(r.count) || 0,
            finishedCount: Number(r.finishedCount) || 0,
            withHalfScoresCount: Number(r.withHalfScoresCount) || 0,
            halfScoresPct:
              Number(r.count) > 0
                ? Math.round((Number(r.withHalfScoresCount) * 1000) / Number(r.count)) / 10
                : 0,
            earliestDate: r.earliestDate || null,
            latestDate: r.latestDate || null,
          })),
        },
        error: null,
      };
    }
    return { data: null, error: { message: `RPC ${fnName} not implemented on local SQLite` } };
  } catch (err: any) {
    return { data: null, error: { message: String(err?.message || err) } };
  }
}

function createLocalSqliteClient(db: any): SupabaseClient {
  return {
    from(table: string) {
      return new LocalSqliteQueryBuilder(db, table);
    },
    rpc(fnName: string) {
      return Promise.resolve(runLocalRpc(db, fnName));
    },
  } as unknown as SupabaseClient;
}

const _localDb =
  !hasRemoteSupabaseEnv && !isProductionRuntime() && typeof window === 'undefined'
    ? getLocalDatabase()
    : null;

export const isSupabaseConfigured: boolean = hasRemoteSupabaseEnv || Boolean(_localDb);

export const supabase: SupabaseClient | null = hasRemoteSupabaseEnv
  ? createClient(_supaUrl, _activeKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    })
  : _localDb
  ? createLocalSqliteClient(_localDb)
  : null;

export function persistenceBackendInfo(): PersistenceBackendInfo {
  if (hasRemoteSupabaseEnv && supabase) {
    return {
      backend: 'supabase',
      isRemoteSupabase: true,
      isLocalSqlite: false,
      localSqliteAllowed: false,
      isConfigured: true,
      message: 'Connected to Supabase PostgreSQL.',
    };
  }
  if (isProductionRuntime()) {
    return {
      backend: 'misconfigured',
      isRemoteSupabase: false,
      isLocalSqlite: false,
      localSqliteAllowed: false,
      isConfigured: false,
      message: 'Supabase environment variables are required in production (SQLite is dev-only).',
    };
  }
  const db = getLocalDatabase();
  if (db) {
    return {
      backend: 'sqlite',
      isRemoteSupabase: false,
      isLocalSqlite: true,
      localSqliteAllowed: true,
      isConfigured: true,
      message: 'Using local SQLite database (data/supabase.db).',
    };
  }
  return {
    backend: 'memory',
    isRemoteSupabase: false,
    isLocalSqlite: false,
    localSqliteAllowed: true,
    isConfigured: true,
    message: 'Using in-memory fallback store (no external database configured).',
  };
}

export function assertPersistenceConfigured(): PersistenceBackendInfo {
  return persistenceBackendInfo();
}
