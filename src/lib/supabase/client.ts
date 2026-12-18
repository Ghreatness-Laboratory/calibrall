import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export interface PersistenceBackendInfo {
  backend: 'supabase_postgres' | 'local_sqlite' | 'misconfigured';
  isRemoteSupabase: boolean;
  localSqliteAllowed: boolean;
  message: string;
}

function resolveSupabaseCredentials(): { url: string; key: string } {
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
  return { url, key };
}

function hasRemoteSupabaseConfig(): boolean {
  const { url, key } = resolveSupabaseCredentials();
  return Boolean(url && url.startsWith('https://') && !url.includes('your-project-id') && key);
}

export function isProductionRuntime(): boolean {
  return (
    process.env.VERCEL === '1' ||
    process.env.VERCEL_ENV === 'production' ||
    process.env.ENVIRONMENT === 'production'
  );
}

export function persistenceBackendInfo(): PersistenceBackendInfo {
  if (hasRemoteSupabaseConfig()) {
    return {
      backend: 'supabase_postgres',
      isRemoteSupabase: true,
      localSqliteAllowed: false,
      message: 'Connected to Supabase PostgreSQL',
    };
  }
  if (!isProductionRuntime() && typeof window === 'undefined') {
    return {
      backend: 'local_sqlite',
      isRemoteSupabase: false,
      localSqliteAllowed: true,
      message: 'Using local SQLite dev store (data/supabase.db)',
    };
  }
  return {
    backend: 'misconfigured',
    isRemoteSupabase: false,
    localSqliteAllowed: false,
    message: 'Supabase PostgreSQL environment variables are not configured.',
  };
}

export function assertPersistenceConfigured(): void {
  const info = persistenceBackendInfo();
  if (info.backend === 'misconfigured') {
    throw new Error(info.message);
  }
}

let cachedLocalDb: any = null;

export function getLocalDatabase(): any {
  if (typeof window !== 'undefined') return null;
  if (cachedLocalDb) return cachedLocalDb;

  try {
    const req = eval('require') as NodeRequire;
    const fs = req('node:fs') as typeof import('node:fs');
    const path = req('node:path') as typeof import('node:path');
    const sqlite = req('node:sqlite') as { DatabaseSync: new (p: string) => any };
    const dbPath = path.resolve(process.cwd(), 'data', 'supabase.db');
    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const db = new sqlite.DatabaseSync(dbPath);
    try {
      db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = OFF;');
    } catch {}
    cachedLocalDb = db;
    return db;
  } catch (err) {
    console.warn('[LocalSQLite] Failed to initialize data/supabase.db:', err);
    return null;
  }
}

function sanitizeIdentifier(name: string): string {
  const clean = String(name || '').replace(/[^a-zA-Z0-9_]/g, '');
  if (!clean) throw new Error(`Invalid SQL identifier: ${name}`);
  return clean;
}

function serializeSqlValue(v: unknown): any {
  if (v === undefined) return null;
  if (v === null) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'object') return JSON.stringify(v);
  return v;
}

function parseRowJsonFields(table: string, row: Record<string, any>): Record<string, any> {
  if (!row || typeof row !== 'object') return row;
  const out: Record<string, any> = { ...row };
  const jsonCols = [
    'aliases',
    'provider_ids',
    'payload_json',
    'reasoning',
    'alternates',
    'raw_webhook',
    'before_state',
    'after_state',
    'legs_json',
    'extracted_legs_json',
    'matched_legs_json',
    'analysis_json',
    'metadata',
    'details',
    'stats',
    'home_lineup',
    'away_lineup',
  ];
  for (const col of jsonCols) {
    if (typeof out[col] === 'string') {
      const trimmed = out[col].trim();
      if (
        (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
        (trimmed.startsWith('[') && trimmed.endsWith(']'))
      ) {
        if (col === 'payload_json' && table === 'fixtures') {
          // fixturesDatabase.ts expects payload_json as string or object; keep string if fixtures
          continue;
        }
        try {
          out[col] = JSON.parse(trimmed);
        } catch {}
      }
    }
  }
  return out;
}

function getTableColumns(db: any, table: string): Set<string> {
  try {
    const rows = db.prepare(`PRAGMA table_info(${sanitizeIdentifier(table)})`).all() as Array<{ name: string }>;
    return new Set(rows.map((r) => r.name));
  } catch {
    return new Set();
  }
}

class SqliteQueryBuilder implements PromiseLike<{ data: any; error: any; count?: number | null }> {
  private db: any;
  private table: string;
  private mode: 'select' | 'insert' | 'upsert' | 'update' | 'delete' = 'select';
  private selectCols: string = '*';
  private wantCount: boolean = false;
  private headOnly: boolean = false;
  private returnSelected: boolean = false;
  private payload: any = null;
  private onConflictCol: string | null = null;
  private whereClauses: Array<{ sql: string; params: any[] }> = [];
  private orderClauses: string[] = [];
  private limitVal: number | null = null;
  private offsetVal: number | null = null;
  private singleMode: 'none' | 'single' | 'maybeSingle' = 'none';

  constructor(db: any, table: string) {
    this.db = db;
    this.table = sanitizeIdentifier(table);
  }

  select(columns: string = '*', options?: { count?: 'exact' | 'planned' | 'estimated'; head?: boolean }) {
    if (this.mode === 'select') {
      this.selectCols = columns || '*';
    } else {
      this.returnSelected = true;
      if (columns) this.selectCols = columns;
    }
    if (options?.count) this.wantCount = true;
    if (options?.head) this.headOnly = true;
    return this;
  }

  insert(values: Record<string, any> | Array<Record<string, any>>) {
    this.mode = 'insert';
    this.payload = values;
    return this;
  }

  upsert(
    values: Record<string, any> | Array<Record<string, any>>,
    options?: { onConflict?: string; ignoreDuplicates?: boolean }
  ) {
    this.mode = 'upsert';
    this.payload = values;
    this.onConflictCol = options?.onConflict || null;
    return this;
  }

  update(values: Record<string, any>) {
    this.mode = 'update';
    this.payload = values;
    return this;
  }

  delete() {
    this.mode = 'delete';
    return this;
  }

  eq(col: string, val: any) {
    const c = sanitizeIdentifier(col);
    if (val === null) {
      this.whereClauses.push({ sql: `${c} IS NULL`, params: [] });
    } else {
      this.whereClauses.push({ sql: `${c} = ?`, params: [serializeSqlValue(val)] });
    }
    return this;
  }

  neq(col: string, val: any) {
    const c = sanitizeIdentifier(col);
    if (val === null) {
      this.whereClauses.push({ sql: `${c} IS NOT NULL`, params: [] });
    } else {
      this.whereClauses.push({ sql: `(${c} IS NULL OR ${c} != ?)`, params: [serializeSqlValue(val)] });
    }
    return this;
  }

  gt(col: string, val: any) {
    const c = sanitizeIdentifier(col);
    this.whereClauses.push({ sql: `${c} > ?`, params: [serializeSqlValue(val)] });
    return this;
  }

  gte(col: string, val: any) {
    const c = sanitizeIdentifier(col);
    this.whereClauses.push({ sql: `${c} >= ?`, params: [serializeSqlValue(val)] });
    return this;
  }

  lt(col: string, val: any) {
    const c = sanitizeIdentifier(col);
    this.whereClauses.push({ sql: `${c} < ?`, params: [serializeSqlValue(val)] });
    return this;
  }

  lte(col: string, val: any) {
    const c = sanitizeIdentifier(col);
    this.whereClauses.push({ sql: `${c} <= ?`, params: [serializeSqlValue(val)] });
    return this;
  }

  in(col: string, vals: any[]) {
    const c = sanitizeIdentifier(col);
    if (!Array.isArray(vals) || vals.length === 0) {
      this.whereClauses.push({ sql: '1 = 0', params: [] });
      return this;
    }
    const placeholders = vals.map(() => '?').join(', ');
    this.whereClauses.push({
      sql: `${c} IN (${placeholders})`,
      params: vals.map(serializeSqlValue),
    });
    return this;
  }

  is(col: string, val: null | boolean) {
    const c = sanitizeIdentifier(col);
    if (val === null) {
      this.whereClauses.push({ sql: `${c} IS NULL`, params: [] });
    } else {
      this.whereClauses.push({ sql: `${c} = ?`, params: [val ? 1 : 0] });
    }
    return this;
  }

  not(col: string, op: string, val: any) {
    const c = sanitizeIdentifier(col);
    const lowerOp = String(op || '').toLowerCase();
    if (lowerOp === 'is' && val === null) {
      this.whereClauses.push({ sql: `${c} IS NOT NULL`, params: [] });
    } else if (lowerOp === 'eq') {
      this.whereClauses.push({ sql: `${c} != ?`, params: [serializeSqlValue(val)] });
    } else if (lowerOp === 'in' && Array.isArray(val)) {
      if (val.length > 0) {
        const placeholders = val.map(() => '?').join(', ');
        this.whereClauses.push({ sql: `${c} NOT IN (${placeholders})`, params: val.map(serializeSqlValue) });
      }
    }
    return this;
  }

  like(col: string, pattern: string) {
    const c = sanitizeIdentifier(col);
    this.whereClauses.push({ sql: `${c} LIKE ?`, params: [pattern] });
    return this;
  }

  ilike(col: string, pattern: string) {
    const c = sanitizeIdentifier(col);
    this.whereClauses.push({ sql: `LOWER(${c}) LIKE LOWER(?)`, params: [pattern] });
    return this;
  }

  or(expr: string) {
    // Parse simple PostgREST OR expressions like "col1.eq.val1,col2.ilike.%val2%"
    const parts = String(expr || '')
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean);
    const subSql: string[] = [];
    const subParams: any[] = [];
    for (const part of parts) {
      const segs = part.split('.');
      if (segs.length < 3) continue;
      const col = sanitizeIdentifier(segs[0]);
      const op = segs[1].toLowerCase();
      const rawVal = segs.slice(2).join('.');
      if (op === 'eq') {
        subSql.push(`${col} = ?`);
        subParams.push(rawVal);
      } else if (op === 'neq') {
        subSql.push(`${col} != ?`);
        subParams.push(rawVal);
      } else if (op === 'ilike') {
        subSql.push(`LOWER(${col}) LIKE LOWER(?)`);
        subParams.push(rawVal);
      } else if (op === 'like') {
        subSql.push(`${col} LIKE ?`);
        subParams.push(rawVal);
      } else if (op === 'is' && rawVal === 'null') {
        subSql.push(`${col} IS NULL`);
      } else if (op === 'gte') {
        subSql.push(`${col} >= ?`);
        subParams.push(rawVal);
      } else if (op === 'lte') {
        subSql.push(`${col} <= ?`);
        subParams.push(rawVal);
      }
    }
    if (subSql.length > 0) {
      this.whereClauses.push({ sql: `(${subSql.join(' OR ')})`, params: subParams });
    }
    return this;
  }

  order(col: string, opts?: { ascending?: boolean; nullsFirst?: boolean }) {
    const c = sanitizeIdentifier(col);
    const dir = opts?.ascending === false ? 'DESC' : 'ASC';
    this.orderClauses.push(`${c} ${dir}`);
    return this;
  }

  limit(n: number) {
    this.limitVal = Math.max(0, Math.floor(n));
    return this;
  }

  range(from: number, to: number) {
    const f = Math.max(0, Math.floor(from));
    const t = Math.max(f, Math.floor(to));
    this.offsetVal = f;
    this.limitVal = t - f + 1;
    return this;
  }

  single() {
    this.singleMode = 'single';
    if (this.limitVal === null) this.limitVal = 1;
    return this;
  }

  maybeSingle() {
    this.singleMode = 'maybeSingle';
    if (this.limitVal === null) this.limitVal = 1;
    return this;
  }

  private buildWhere(): { sql: string; params: any[] } {
    if (this.whereClauses.length === 0) return { sql: '', params: [] };
    const sql = ' WHERE ' + this.whereClauses.map((w) => w.sql).join(' AND ');
    const params = this.whereClauses.flatMap((w) => w.params);
    return { sql, params };
  }

  private execute(): { data: any; error: any; count?: number | null } {
    if (!this.db) {
      return { data: null, error: { message: 'Local SQLite database unavailable.' }, count: null };
    }

    try {
      const tableCols = getTableColumns(this.db, this.table);

      if (this.mode === 'select') {
        const where = this.buildWhere();
        let countVal: number | null = null;
        if (this.wantCount) {
          const countRow = this.db
            .prepare(`SELECT COUNT(*) AS cnt FROM ${this.table}${where.sql}`)
            .get(...where.params) as { cnt: number };
          countVal = Number(countRow?.cnt || 0);
        }
        if (this.headOnly) {
          return { data: null, error: null, count: countVal };
        }

        const requestedCols =
          !this.selectCols || this.selectCols.trim() === '*' || this.selectCols.trim() === 'count'
            ? '*'
            : this.selectCols
                .split(',')
                .map((s) => s.trim())
                .filter((s) => s && !s.includes('(') && !s.includes(':'))
                .map((s) => (tableCols.size === 0 || tableCols.has(s) ? sanitizeIdentifier(s) : null))
                .filter(Boolean)
                .join(', ') || '*';

        let sql = `SELECT ${requestedCols} FROM ${this.table}${where.sql}`;
        if (this.orderClauses.length > 0) {
          sql += ` ORDER BY ${this.orderClauses.join(', ')}`;
        }
        if (this.limitVal !== null) {
          sql += ` LIMIT ${this.limitVal}`;
        }
        if (this.offsetVal !== null) {
          sql += ` OFFSET ${this.offsetVal}`;
        }
        const rows = (this.db.prepare(sql).all(...where.params) as Record<string, any>[]).map((r) =>
          parseRowJsonFields(this.table, r)
        );
        if (this.singleMode === 'single') {
          if (rows.length === 0) {
            return { data: null, error: { message: 'Row not found', code: 'PGRST116' }, count: countVal };
          }
          return { data: rows[0], error: null, count: countVal };
        }
        if (this.singleMode === 'maybeSingle') {
          return { data: rows[0] ?? null, error: null, count: countVal };
        }
        return { data: rows, error: null, count: countVal };
      }

      if (this.mode === 'insert' || this.mode === 'upsert') {
        const items = Array.isArray(this.payload) ? this.payload : [this.payload];
        if (items.length === 0) {
          return { data: [], error: null };
        }
        const inserted: any[] = [];
        for (const item of items) {
          if (!item || typeof item !== 'object') continue;
          const entries = Object.entries(item).filter(([k]) =>
            tableCols.size === 0 ? true : tableCols.has(k)
          );
          if (entries.length === 0) continue;
          const cols = entries.map(([k]) => sanitizeIdentifier(k));
          const vals = entries.map(([, v]) => serializeSqlValue(v));
          const placeholders = cols.map(() => '?').join(', ');

          let sql: string;
          if (this.mode === 'upsert') {
            if (this.onConflictCol) {
              const conflictCols = this.onConflictCol
                .split(',')
                .map((c) => sanitizeIdentifier(c.trim()))
                .filter(Boolean);
              const updateCols = cols.filter((c) => !conflictCols.includes(c));
              if (conflictCols.length > 0 && updateCols.length > 0) {
                const updates = updateCols.map((c) => `${c} = excluded.${c}`).join(', ');
                sql = `INSERT INTO ${this.table} (${cols.join(', ')}) VALUES (${placeholders}) ON CONFLICT(${conflictCols.join(', ')}) DO UPDATE SET ${updates}`;
              } else {
                sql = `INSERT OR REPLACE INTO ${this.table} (${cols.join(', ')}) VALUES (${placeholders})`;
              }
            } else {
              sql = `INSERT OR REPLACE INTO ${this.table} (${cols.join(', ')}) VALUES (${placeholders})`;
            }
          } else {
            sql = `INSERT INTO ${this.table} (${cols.join(', ')}) VALUES (${placeholders})`;
          }

          this.db.prepare(sql).run(...vals);
          inserted.push(item);
        }

        if (this.returnSelected) {
          if (this.singleMode === 'single' || this.singleMode === 'maybeSingle') {
            return { data: inserted[0] ?? null, error: null };
          }
          return { data: inserted, error: null };
        }
        return { data: inserted, error: null };
      }

      if (this.mode === 'update') {
        const where = this.buildWhere();
        const entries = Object.entries(this.payload || {}).filter(([k]) =>
          tableCols.size === 0 ? true : tableCols.has(k)
        );
        if (entries.length === 0) {
          return { data: this.singleMode === 'none' ? [] : null, error: null };
        }
        const setSql = entries.map(([k]) => `${sanitizeIdentifier(k)} = ?`).join(', ');
        const setParams = entries.map(([, v]) => serializeSqlValue(v));
        const sql = `UPDATE ${this.table} SET ${setSql}${where.sql}`;
        this.db.prepare(sql).run(...setParams, ...where.params);

        if (this.returnSelected) {
          const rows = (
            this.db.prepare(`SELECT * FROM ${this.table}${where.sql}`).all(...where.params) as Record<string, any>[]
          ).map((r) => parseRowJsonFields(this.table, r));
          if (this.singleMode === 'single') {
            return rows[0]
              ? { data: rows[0], error: null }
              : { data: null, error: { message: 'Row not found' } };
          }
          if (this.singleMode === 'maybeSingle') {
            return { data: rows[0] ?? null, error: null };
          }
          return { data: rows, error: null };
        }
        return { data: null, error: null };
      }

      if (this.mode === 'delete') {
        const where = this.buildWhere();
        let existing: any[] = [];
        if (this.returnSelected) {
          existing = this.db.prepare(`SELECT * FROM ${this.table}${where.sql}`).all(...where.params);
        }
        this.db.prepare(`DELETE FROM ${this.table}${where.sql}`).run(...where.params);
        if (this.returnSelected) {
          return {
            data: this.singleMode === 'none' ? existing : existing[0] ?? null,
            error: null,
          };
        }
        return { data: null, error: null };
      }

      return { data: null, error: null };
    } catch (err: any) {
      return { data: null, error: { message: err?.message || 'SQLite query error' }, count: null };
    }
  }

  then<TResult1 = { data: any; error: any; count?: number | null }, TResult2 = never>(
    onfulfilled?:
      | ((value: { data: any; error: any; count?: number | null }) => TResult1 | PromiseLike<TResult1>)
      | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return Promise.resolve(this.execute()).then(onfulfilled, onrejected);
  }
}

export type FlexibleSupabaseClient = Omit<SupabaseClient<any, any, any>, 'from'> & {
  from: (relation: string) => any;
};

function createSqliteSupabaseAdapter(): FlexibleSupabaseClient {
  const adapter = {
    from(table: string) {
      return new SqliteQueryBuilder(getLocalDatabase(), table);
    },
    async rpc(_fn: string, _params?: Record<string, any>) {
      return {
        data: null,
        error: { message: 'RPC not available in local SQLite mode' },
      };
    },
  };
  return adapter as unknown as FlexibleSupabaseClient;
}

let cachedSupabaseClient: FlexibleSupabaseClient | null = null;

function resolveClient(): FlexibleSupabaseClient | null {
  if (hasRemoteSupabaseConfig()) {
    if (!cachedSupabaseClient) {
      const { url, key } = resolveSupabaseCredentials();
      cachedSupabaseClient = createClient(url, key, {
        auth: { persistSession: false, autoRefreshToken: false },
      }) as unknown as FlexibleSupabaseClient;
    }
    return cachedSupabaseClient;
  }
  if (!isProductionRuntime() && typeof window === 'undefined') {
    if (!cachedSupabaseClient) {
      cachedSupabaseClient = createSqliteSupabaseAdapter();
    }
    return cachedSupabaseClient;
  }
  return null;
}

export const isSupabaseConfigured: boolean =
  hasRemoteSupabaseConfig() || (!isProductionRuntime() && typeof window === 'undefined');

export const supabase: FlexibleSupabaseClient = resolveClient() as FlexibleSupabaseClient;
