import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export function isProductionRuntime(): boolean {
  return process.env.VERCEL === '1' || process.env.VERCEL_ENV === 'production';
}

function resolveRemoteSupabaseCreds() {
  const url = (
    process.env.SUPABASE_URL?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ||
    ''
  );
  const key = (
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    process.env.SUPABASE_ANON_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    ''
  );
  const hasUrl = Boolean(url && url.startsWith('https://') && !url.includes('your-project-id'));
  return { url, key, isRemote: Boolean(hasUrl && key) };
}

declare global {
  var __calibrallLocalSqliteDb: any | undefined;
  var __calibrallSupabaseShim: any | undefined;
  var __calibrallRemoteSupabaseClient: SupabaseClient | undefined;
}

export function getLocalDatabase(): any | null {
  if (typeof window !== 'undefined') return null;
  if (isProductionRuntime()) return null;
  if (globalThis.__calibrallLocalSqliteDb) {
    return globalThis.__calibrallLocalSqliteDb;
  }
  try {
    const req = eval('require') as NodeRequire;
    const path = req('node:path') as typeof import('node:path');
    const fs = req('node:fs') as typeof import('node:fs');
    const { DatabaseSync } = req('node:sqlite');
    const dataDir = path.join(process.cwd(), 'data');
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    const dbPath = path.join(dataDir, 'supabase.db');
    const db = new DatabaseSync(dbPath);
    try {
      db.exec('PRAGMA journal_mode = WAL;');
      db.exec('PRAGMA busy_timeout = 5000;');
      db.exec(`
        CREATE INDEX IF NOT EXISTS idx_fixtures_kickoff_status_comp ON fixtures(kickoff_time ASC, status, competition_id);
        CREATE INDEX IF NOT EXISTS idx_football_picks_fixture ON football_picks(fixture_id);
        CREATE INDEX IF NOT EXISTS idx_football_picks_kickoff_recorded ON football_picks(kickoff_time DESC, recorded_at DESC);
        CREATE INDEX IF NOT EXISTS idx_football_picks_market ON football_picks(market_code);
      `);
    } catch {
      // ignore pragma or pre-migration warnings
    }
    globalThis.__calibrallLocalSqliteDb = db;
    return db;
  } catch (err) {
    console.warn('[Calibrall] Unable to open local SQLite database:', err);
    return null;
  }
}

export function persistenceBackendInfo(): {
  backend: 'supabase_postgres' | 'local_sqlite' | 'misconfigured';
  isRemoteSupabase: boolean;
  localSqliteAllowed: boolean;
  message: string;
} {
  const { isRemote } = resolveRemoteSupabaseCreds();
  if (isRemote) {
    return {
      backend: 'supabase_postgres',
      isRemoteSupabase: true,
      localSqliteAllowed: false,
      message: 'Connected to remote Supabase PostgreSQL.',
    };
  }
  if (!isProductionRuntime()) {
    const db = getLocalDatabase();
    if (db) {
      return {
        backend: 'local_sqlite',
        isRemoteSupabase: false,
        localSqliteAllowed: true,
        message: 'Using local SQLite development database (data/supabase.db).',
      };
    }
  }
  return {
    backend: 'misconfigured',
    isRemoteSupabase: false,
    localSqliteAllowed: false,
    message: 'Database persistence is not configured.',
  };
}

export function assertPersistenceConfigured(): void {
  const info = persistenceBackendInfo();
  if (info.backend === 'misconfigured') {
    throw new Error(info.message);
  }
}

function sanitizeIdent(ident: string): string {
  return ident.replace(/[^a-zA-Z0-9_]/g, '');
}

function serializeSqlValue(val: unknown): string | number | null {
  if (val === null || val === undefined) return null;
  if (typeof val === 'boolean') return val ? 1 : 0;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  if (typeof val === 'string') return val;
  return JSON.stringify(val);
}

function normalizeJsonColumns(table: string, row: Record<string, any>): Record<string, any> {
  if (!row || typeof row !== 'object') return row;
  const jsonCols = new Set([
    'aliases',
    'provider_ids',
    'quota_headers',
    'skipped_leagues',
    'payload_json',
    'legs_json',
    'summary_json',
    'checks_json',
    'meta_json',
    'analysis_json',
    'raw_payload',
    'metadata',
  ]);
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(row)) {
    if (typeof v === 'string' && jsonCols.has(k) && k !== 'payload_json') {
      try {
        out[k] = JSON.parse(v);
        continue;
      } catch {
        // keep string
      }
    }
    out[k] = v;
  }
  return out;
}

class SqliteQueryBuilder {
  private table: string;
  private db: any;
  private op: 'select' | 'insert' | 'upsert' | 'update' | 'delete' = 'select';
  private selectCols: string = '*';
  private isHead = false;
  private wantCount: string | null = null;
  private payload: any = null;
  private upsertOptions: { onConflict?: string; ignoreDuplicates?: boolean } = {};
  private wheres: Array<{ sql: string; params: any[] }> = [];
  private orders: Array<{ col: string; asc: boolean }> = [];
  private limitCount: number | null = null;
  private offsetCount: number | null = null;
  private singleMode: 'none' | 'single' | 'maybeSingle' = 'none';

  constructor(db: any, table: string) {
    this.db = db;
    this.table = sanitizeIdent(table);
  }

  select(columns: string = '*', options?: { count?: string; head?: boolean }) {
    if (this.op === 'select') {
      this.selectCols = columns || '*';
    }
    if (options?.count) this.wantCount = options.count;
    if (options?.head) this.isHead = true;
    return this;
  }

  insert(rows: Record<string, any> | Record<string, any>[]) {
    this.op = 'insert';
    this.payload = rows;
    return this;
  }

  upsert(
    rows: Record<string, any> | Record<string, any>[],
    options?: { onConflict?: string; ignoreDuplicates?: boolean }
  ) {
    this.op = 'upsert';
    this.payload = rows;
    this.upsertOptions = options || {};
    return this;
  }

  update(values: Record<string, any>) {
    this.op = 'update';
    this.payload = values;
    return this;
  }

  delete() {
    this.op = 'delete';
    return this;
  }

  eq(col: string, val: any) {
    const c = sanitizeIdent(col);
    if (val === null || val === undefined) {
      this.wheres.push({ sql: `${c} IS NULL`, params: [] });
    } else {
      this.wheres.push({ sql: `${c} = ?`, params: [serializeSqlValue(val)] });
    }
    return this;
  }

  neq(col: string, val: any) {
    const c = sanitizeIdent(col);
    if (val === null || val === undefined) {
      this.wheres.push({ sql: `${c} IS NOT NULL`, params: [] });
    } else {
      this.wheres.push({ sql: `(${c} IS NULL OR ${c} != ?)`, params: [serializeSqlValue(val)] });
    }
    return this;
  }

  gt(col: string, val: any) {
    this.wheres.push({ sql: `${sanitizeIdent(col)} > ?`, params: [serializeSqlValue(val)] });
    return this;
  }

  gte(col: string, val: any) {
    this.wheres.push({ sql: `${sanitizeIdent(col)} >= ?`, params: [serializeSqlValue(val)] });
    return this;
  }

  lt(col: string, val: any) {
    this.wheres.push({ sql: `${sanitizeIdent(col)} < ?`, params: [serializeSqlValue(val)] });
    return this;
  }

  lte(col: string, val: any) {
    this.wheres.push({ sql: `${sanitizeIdent(col)} <= ?`, params: [serializeSqlValue(val)] });
    return this;
  }

  in(col: string, vals: any[]) {
    const c = sanitizeIdent(col);
    if (!Array.isArray(vals) || vals.length === 0) {
      this.wheres.push({ sql: '1 = 0', params: [] });
      return this;
    }
    const placeholders = vals.map(() => '?').join(', ');
    this.wheres.push({
      sql: `${c} IN (${placeholders})`,
      params: vals.map((v) => serializeSqlValue(v)),
    });
    return this;
  }

  is(col: string, val: any) {
    const c = sanitizeIdent(col);
    if (val === null) {
      this.wheres.push({ sql: `${c} IS NULL`, params: [] });
    } else if (val === true || val === false) {
      this.wheres.push({ sql: `${c} = ?`, params: [val ? 1 : 0] });
    } else {
      this.wheres.push({ sql: `${c} IS ?`, params: [serializeSqlValue(val)] });
    }
    return this;
  }

  not(col: string, op: string, val: any) {
    const c = sanitizeIdent(col);
    const normOp = String(op || '').toLowerCase();
    if (normOp === 'is' && val === null) {
      this.wheres.push({ sql: `${c} IS NOT NULL`, params: [] });
    } else if (normOp === 'eq') {
      this.wheres.push({ sql: `(${c} IS NULL OR ${c} != ?)`, params: [serializeSqlValue(val)] });
    } else if (normOp === 'in' && Array.isArray(val) && val.length > 0) {
      const placeholders = val.map(() => '?').join(', ');
      this.wheres.push({
        sql: `(${c} IS NULL OR ${c} NOT IN (${placeholders}))`,
        params: val.map((v) => serializeSqlValue(v)),
      });
    }
    return this;
  }

  or(expr: string) {
    const parts = String(expr || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const subSql: string[] = [];
    const subParams: any[] = [];
    for (const part of parts) {
      const segs = part.split('.');
      if (segs.length < 3) continue;
      const col = sanitizeIdent(segs[0]);
      const op = segs[1].toLowerCase();
      const rawVal = segs.slice(2).join('.');
      if (op === 'eq') {
        subSql.push(`${col} = ?`);
        subParams.push(rawVal);
      } else if (op === 'neq') {
        subSql.push(`${col} != ?`);
        subParams.push(rawVal);
      } else if (op === 'gt') {
        subSql.push(`${col} > ?`);
        subParams.push(rawVal);
      } else if (op === 'gte') {
        subSql.push(`${col} >= ?`);
        subParams.push(rawVal);
      } else if (op === 'lt') {
        subSql.push(`${col} < ?`);
        subParams.push(rawVal);
      } else if (op === 'lte') {
        subSql.push(`${col} <= ?`);
        subParams.push(rawVal);
      } else if (op === 'is' && rawVal === 'null') {
        subSql.push(`${col} IS NULL`);
      } else if (op === 'ilike' || op === 'like') {
        subSql.push(`LOWER(${col}) LIKE LOWER(?)`);
        subParams.push(rawVal.replace(/\*/g, '%'));
      }
    }
    if (subSql.length > 0) {
      this.wheres.push({ sql: `(${subSql.join(' OR ')})`, params: subParams });
    }
    return this;
  }

  order(col: string, opts?: { ascending?: boolean }) {
    this.orders.push({
      col: sanitizeIdent(col),
      asc: opts?.ascending !== false,
    });
    return this;
  }

  limit(n: number) {
    this.limitCount = Math.max(0, Math.floor(n));
    return this;
  }

  range(from: number, to: number) {
    const start = Math.max(0, Math.floor(from));
    const end = Math.max(start, Math.floor(to));
    this.offsetCount = start;
    this.limitCount = end - start + 1;
    return this;
  }

  single() {
    this.singleMode = 'single';
    return this;
  }

  maybeSingle() {
    this.singleMode = 'maybeSingle';
    return this;
  }

  private buildWhereClause(): { sql: string; params: any[] } {
    if (this.wheres.length === 0) return { sql: '', params: [] };
    return {
      sql: ' WHERE ' + this.wheres.map((w) => w.sql).join(' AND '),
      params: this.wheres.flatMap((w) => w.params),
    };
  }

  private execute(): { data: any; error: any; count?: number | null } {
    try {
      if (!this.db) {
        return { data: null, error: { message: 'Local SQLite database unavailable' } };
      }

      if (this.op === 'select') {
        const where = this.buildWhereClause();
        let totalCount: number | null = null;
        if (this.wantCount) {
          const cntRow = this.db
            .prepare(`SELECT COUNT(*) AS cnt FROM ${this.table}${where.sql}`)
            .get(...where.params) as { cnt: number } | undefined;
          totalCount = Number(cntRow?.cnt ?? 0);
        }
        if (this.isHead) {
          return { data: null, error: null, count: totalCount };
        }

        const colsList =
          this.selectCols.trim() === '*' || this.selectCols.trim() === 'count'
            ? '*'
            : this.selectCols
                .split(',')
                .map((c) => sanitizeIdent(c.trim()))
                .filter(Boolean)
                .join(', ') || '*';

        const orderSql =
          this.orders.length > 0
            ? ' ORDER BY ' + this.orders.map((o) => `${o.col} ${o.asc ? 'ASC' : 'DESC'}`).join(', ')
            : '';
        const limitSql = this.limitCount !== null ? ` LIMIT ${this.limitCount}` : '';
        const offsetSql = this.offsetCount !== null ? ` OFFSET ${this.offsetCount}` : '';

        const sql = `SELECT ${colsList} FROM ${this.table}${where.sql}${orderSql}${limitSql}${offsetSql}`;
        const rawRows = this.db.prepare(sql).all(...where.params) as Record<string, any>[];
        const rows = rawRows.map((r) => normalizeJsonColumns(this.table, r));

        if (this.singleMode === 'single') {
          if (rows.length === 0) {
            return { data: null, error: { message: 'Row not found', code: 'PGRST116' }, count: totalCount };
          }
          return { data: rows[0], error: null, count: totalCount };
        }
        if (this.singleMode === 'maybeSingle') {
          return { data: rows[0] ?? null, error: null, count: totalCount };
        }
        return { data: rows, error: null, count: totalCount };
      }

      if (this.op === 'insert' || this.op === 'upsert') {
        const rows = Array.isArray(this.payload) ? this.payload : [this.payload];
        if (rows.length === 0) return { data: [], error: null };

        const cols = Object.keys(rows[0]).map(sanitizeIdent).filter(Boolean);
        const placeholders = cols.map(() => '?').join(', ');

        let sql = '';
        if (this.op === 'insert') {
          sql = `INSERT INTO ${this.table} (${cols.join(', ')}) VALUES (${placeholders})`;
        } else if (this.upsertOptions.ignoreDuplicates) {
          sql = `INSERT OR IGNORE INTO ${this.table} (${cols.join(', ')}) VALUES (${placeholders})`;
        } else {
          const conflictCols = (this.upsertOptions.onConflict || 'id')
            .split(',')
            .map((c) => sanitizeIdent(c.trim()))
            .filter(Boolean);
          const updateCols = cols.filter((c) => !conflictCols.includes(c));
          if (updateCols.length > 0 && conflictCols.length > 0) {
            const setClause = updateCols.map((c) => `${c} = excluded.${c}`).join(', ');
            sql = `INSERT INTO ${this.table} (${cols.join(', ')}) VALUES (${placeholders}) ON CONFLICT(${conflictCols.join(', ')}) DO UPDATE SET ${setClause}`;
          } else {
            sql = `INSERT OR REPLACE INTO ${this.table} (${cols.join(', ')}) VALUES (${placeholders})`;
          }
        }

        const stmt = this.db.prepare(sql);
        for (const r of rows) {
          const vals = cols.map((c) => serializeSqlValue(r[c]));
          stmt.run(...vals);
        }
        return { data: rows, error: null };
      }

      if (this.op === 'update') {
        const values = this.payload || {};
        const cols = Object.keys(values).map(sanitizeIdent).filter(Boolean);
        if (cols.length === 0) return { data: [], error: null };
        const setSql = cols.map((c) => `${c} = ?`).join(', ');
        const setParams = cols.map((c) => serializeSqlValue(values[c]));
        const where = this.buildWhereClause();
        const sql = `UPDATE ${this.table} SET ${setSql}${where.sql}`;
        this.db.prepare(sql).run(...setParams, ...where.params);
        return { data: [values], error: null };
      }

      if (this.op === 'delete') {
        const where = this.buildWhereClause();
        const sql = `DELETE FROM ${this.table}${where.sql}`;
        this.db.prepare(sql).run(...where.params);
        return { data: [], error: null };
      }

      return { data: null, error: null };
    } catch (err: any) {
      return {
        data: null,
        error: { message: err?.message || 'SQLite query error' },
      };
    }
  }

  then<TResult1 = any, TResult2 = never>(
    onfulfilled?: ((value: { data: any; error: any; count?: number | null }) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return Promise.resolve(this.execute()).then(onfulfilled, onrejected);
  }
}

function getSupabaseAdapter(): any {
  const { url, key, isRemote } = resolveRemoteSupabaseCreds();
  if (isRemote) {
    if (!globalThis.__calibrallRemoteSupabaseClient) {
      globalThis.__calibrallRemoteSupabaseClient = createClient(url, key, {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      });
    }
    return globalThis.__calibrallRemoteSupabaseClient;
  }

  if (typeof window === 'undefined' && !isProductionRuntime()) {
    const db = getLocalDatabase();
    if (db) {
      if (!globalThis.__calibrallSupabaseShim) {
        globalThis.__calibrallSupabaseShim = {
          from(table: string) {
            return new SqliteQueryBuilder(getLocalDatabase(), table);
          },
          async rpc(_fnName: string, _args?: Record<string, any>) {
            return {
              data: null,
              error: { message: 'RPC unavailable in local SQLite mode; use SQL fallback.' },
            };
          },
        };
      }
      return globalThis.__calibrallSupabaseShim;
    }
  }

  return null;
}

export const supabase: any = getSupabaseAdapter();
export const isSupabaseConfigured: boolean = Boolean(supabase);
