import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export type PersistenceBackend = 'supabase_postgres' | 'local_sqlite' | 'misconfigured';

export interface PersistenceBackendInfo {
  backend: PersistenceBackend;
  isRemoteSupabase: boolean;
  localSqliteAllowed: boolean;
  message: string;
}

function getClientSupabaseEnv() {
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
  return {
    url,
    key,
    isRemoteConfigured: Boolean(hasUrl && key),
  };
}

export function isProductionRuntime(): boolean {
  if (typeof window !== 'undefined') return false;
  return process.env.VERCEL === '1' || process.env.VERCEL_ENV === 'production';
}

export function persistenceBackendInfo(): PersistenceBackendInfo {
  const { isRemoteConfigured } = getClientSupabaseEnv();
  if (isRemoteConfigured) {
    return {
      backend: 'supabase_postgres',
      isRemoteSupabase: true,
      localSqliteAllowed: false,
      message: 'Connected to Supabase PostgreSQL.',
    };
  }
  if (isProductionRuntime()) {
    return {
      backend: 'misconfigured',
      isRemoteSupabase: false,
      localSqliteAllowed: false,
      message: 'Supabase environment variables are required in production runtime.',
    };
  }
  return {
    backend: 'local_sqlite',
    isRemoteSupabase: false,
    localSqliteAllowed: true,
    message: 'Using local SQLite database (data/supabase.db).',
  };
}

export function assertPersistenceConfigured(): void {
  const info = persistenceBackendInfo();
  if (info.backend === 'misconfigured') {
    throw new Error(info.message);
  }
}

let cachedLocalDb: any = null;
let localDbAttempted = false;

export function getLocalDatabase(): any {
  if (typeof window !== 'undefined') return null;
  if (cachedLocalDb) return cachedLocalDb;
  if (localDbAttempted) return null;
  localDbAttempted = true;

  try {
    // Load built-in Node modules dynamically so client bundlers do not statically analyze node:* schemes
    const dynamicRequire = eval('require') as NodeRequire;
    const fs = dynamicRequire('node:fs') as typeof import('node:fs');
    const path = dynamicRequire('node:path') as typeof import('node:path');
    const sqliteMod = dynamicRequire('node:sqlite');
    const dbDir = path.join(process.cwd(), 'data');
    if (!fs.existsSync(dbDir)) {
      fs.mkdirSync(dbDir, { recursive: true });
    }
    const dbPath = path.join(dbDir, 'supabase.db');
    const DatabaseSync = sqliteMod.DatabaseSync;
    const db = new DatabaseSync(dbPath);
    try {
      db.exec('PRAGMA busy_timeout = 5000;');
    } catch {
      // ignore pragma error on read-only FS
    }
    cachedLocalDb = db;
    return db;
  } catch (err) {
    console.warn('[Persistence] Could not open local SQLite database:', (err as Error)?.message || err);
    return null;
  }
}

function quoteIdent(ident: string): string {
  const clean = String(ident || '').replace(/[^a-zA-Z0-9_]/g, '');
  if (!clean) throw new Error(`Invalid SQL identifier: ${ident}`);
  return `"${clean}"`;
}

function serializeSqliteParam(val: unknown): string | number | null | Uint8Array {
  if (val === undefined || val === null) return null;
  if (typeof val === 'boolean') return val ? 1 : 0;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  if (typeof val === 'string') return val;
  if (val instanceof Uint8Array) return val;
  try {
    return JSON.stringify(val);
  } catch {
    return String(val);
  }
}

function parseOrExpression(expr: string): Array<{ col: string; op: string; val: string }> {
  const parts: Array<{ col: string; op: string; val: string }> = [];
  for (const raw of expr.split(',')) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const firstDot = trimmed.indexOf('.');
    if (firstDot <= 0) continue;
    const col = trimmed.slice(0, firstDot);
    const rest = trimmed.slice(firstDot + 1);
    const secondDot = rest.indexOf('.');
    if (secondDot <= 0) continue;
    const op = rest.slice(0, secondDot);
    const val = rest.slice(secondDot + 1);
    parts.push({ col, op, val });
  }
  return parts;
}

class SqliteQueryBuilder {
  private table: string;
  private db: any;
  private op: 'select' | 'insert' | 'update' | 'upsert' | 'delete' = 'select';
  private selectCols: string = '*';
  private countExact: boolean = false;
  private headOnly: boolean = false;
  private payload: any = null;
  private conflictCols: string[] = [];
  private ignoreDuplicates: boolean = false;
  private filters: Array<{ sql: string; params: any[] }> = [];
  private orders: Array<{ col: string; ascending: boolean }> = [];
  private limitVal: number | null = null;
  private offsetVal: number | null = null;
  private singleMode: 'none' | 'single' | 'maybeSingle' = 'none';

  constructor(db: any, table: string) {
    this.db = db;
    this.table = table;
  }

  select(columns: string = '*', options?: { count?: 'exact' | 'planned' | 'estimated'; head?: boolean }) {
    if (this.op === 'select') {
      this.selectCols = columns || '*';
    }
    if (options?.count) this.countExact = options.count === 'exact';
    if (options?.head) this.headOnly = true;
    return this;
  }

  insert(values: Record<string, any> | Array<Record<string, any>>) {
    this.op = 'insert';
    this.payload = values;
    return this;
  }

  update(values: Record<string, any>) {
    this.op = 'update';
    this.payload = values;
    return this;
  }

  upsert(
    values: Record<string, any> | Array<Record<string, any>>,
    options?: { onConflict?: string; ignoreDuplicates?: boolean }
  ) {
    this.op = 'upsert';
    this.payload = values;
    this.conflictCols = options?.onConflict
      ? options.onConflict.split(',').map((s) => s.trim()).filter(Boolean)
      : [];
    this.ignoreDuplicates = Boolean(options?.ignoreDuplicates);
    return this;
  }

  delete() {
    this.op = 'delete';
    return this;
  }

  eq(col: string, val: any) {
    if (val === null) return this.is(col, null);
    this.filters.push({ sql: `${quoteIdent(col)} = ?`, params: [serializeSqliteParam(val)] });
    return this;
  }

  neq(col: string, val: any) {
    if (val === null) {
      this.filters.push({ sql: `${quoteIdent(col)} IS NOT NULL`, params: [] });
    } else {
      this.filters.push({ sql: `(${quoteIdent(col)} IS NULL OR ${quoteIdent(col)} != ?)`, params: [serializeSqliteParam(val)] });
    }
    return this;
  }

  gt(col: string, val: any) {
    this.filters.push({ sql: `${quoteIdent(col)} > ?`, params: [serializeSqliteParam(val)] });
    return this;
  }

  gte(col: string, val: any) {
    this.filters.push({ sql: `${quoteIdent(col)} >= ?`, params: [serializeSqliteParam(val)] });
    return this;
  }

  lt(col: string, val: any) {
    this.filters.push({ sql: `${quoteIdent(col)} < ?`, params: [serializeSqliteParam(val)] });
    return this;
  }

  lte(col: string, val: any) {
    this.filters.push({ sql: `${quoteIdent(col)} <= ?`, params: [serializeSqliteParam(val)] });
    return this;
  }

  in(col: string, values: any[]) {
    if (!Array.isArray(values) || values.length === 0) {
      this.filters.push({ sql: '1 = 0', params: [] });
      return this;
    }
    const placeholders = values.map(() => '?').join(', ');
    this.filters.push({
      sql: `${quoteIdent(col)} IN (${placeholders})`,
      params: values.map(serializeSqliteParam),
    });
    return this;
  }

  is(col: string, val: any) {
    if (val === null) {
      this.filters.push({ sql: `${quoteIdent(col)} IS NULL`, params: [] });
    } else if (val === true) {
      this.filters.push({ sql: `${quoteIdent(col)} = 1`, params: [] });
    } else if (val === false) {
      this.filters.push({ sql: `${quoteIdent(col)} = 0`, params: [] });
    } else {
      this.filters.push({ sql: `${quoteIdent(col)} IS ?`, params: [serializeSqliteParam(val)] });
    }
    return this;
  }

  not(col: string, op: string, val: any) {
    const cleanOp = String(op || '').toLowerCase();
    if (cleanOp === 'is' && val === null) {
      this.filters.push({ sql: `${quoteIdent(col)} IS NOT NULL`, params: [] });
    } else if (cleanOp === 'in' && Array.isArray(val)) {
      if (val.length === 0) return this;
      const placeholders = val.map(() => '?').join(', ');
      this.filters.push({
        sql: `${quoteIdent(col)} NOT IN (${placeholders})`,
        params: val.map(serializeSqliteParam),
      });
    } else if (cleanOp === 'eq') {
      return this.neq(col, val);
    }
    return this;
  }

  or(expr: string) {
    const clauses = parseOrExpression(expr);
    if (clauses.length === 0) return this;
    const subSql: string[] = [];
    const subParams: any[] = [];
    for (const c of clauses) {
      const qCol = quoteIdent(c.col);
      if (c.op === 'eq') {
        subSql.push(`${qCol} = ?`);
        subParams.push(c.val);
      } else if (c.op === 'neq') {
        subSql.push(`${qCol} != ?`);
        subParams.push(c.val);
      } else if (c.op === 'gt') {
        subSql.push(`${qCol} > ?`);
        subParams.push(c.val);
      } else if (c.op === 'gte') {
        subSql.push(`${qCol} >= ?`);
        subParams.push(c.val);
      } else if (c.op === 'lt') {
        subSql.push(`${qCol} < ?`);
        subParams.push(c.val);
      } else if (c.op === 'lte') {
        subSql.push(`${qCol} <= ?`);
        subParams.push(c.val);
      } else if (c.op === 'is' && c.val === 'null') {
        subSql.push(`${qCol} IS NULL`);
      } else if (c.op === 'not.is' && c.val === 'null') {
        subSql.push(`${qCol} IS NOT NULL`);
      } else if (c.op === 'ilike' || c.op === 'like') {
        subSql.push(`LOWER(${qCol}) LIKE LOWER(?)`);
        subParams.push(c.val.replace(/\*/g, '%'));
      }
    }
    if (subSql.length > 0) {
      this.filters.push({ sql: `(${subSql.join(' OR ')})`, params: subParams });
    }
    return this;
  }

  order(col: string, opts?: { ascending?: boolean }) {
    this.orders.push({ col, ascending: opts?.ascending !== false });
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
    return this;
  }

  maybeSingle() {
    this.singleMode = 'maybeSingle';
    return this;
  }

  private getTableColumns(): Set<string> | null {
    try {
      const info = this.db.prepare(`PRAGMA table_info(${quoteIdent(this.table)})`).all() as Array<{ name: string }>;
      if (!Array.isArray(info) || info.length === 0) return null;
      return new Set(info.map((r) => r.name));
    } catch {
      return null;
    }
  }

  private buildWhereClause(): { sql: string; params: any[] } {
    if (this.filters.length === 0) return { sql: '', params: [] };
    return {
      sql: ' WHERE ' + this.filters.map((f) => f.sql).join(' AND '),
      params: this.filters.flatMap((f) => f.params),
    };
  }

  private execute(): { data: any; error: any; count?: number | null } {
    if (!this.db) {
      return { data: null, error: { message: 'Local SQLite database unavailable' } };
    }
    const qTable = quoteIdent(this.table);
    try {
      if (this.op === 'select') {
        const where = this.buildWhereClause();
        let totalCount: number | null = null;
        if (this.countExact || this.headOnly) {
          const cntRow = this.db
            .prepare(`SELECT COUNT(*) AS cnt FROM ${qTable}${where.sql}`)
            .get(...where.params) as { cnt?: number } | undefined;
          totalCount = Number(cntRow?.cnt || 0);
          if (this.headOnly) {
            return { data: null, error: null, count: totalCount };
          }
        }

        const rawCols = this.selectCols.trim();
        let colSql = '*';
        if (rawCols && rawCols !== '*' && !rawCols.includes('(')) {
          const tableCols = this.getTableColumns();
          const requested = rawCols
            .split(',')
            .map((c) => c.trim().split(':')[0].split('!')[0].trim())
            .filter(Boolean)
            .filter((c) => !tableCols || tableCols.has(c));
          if (requested.length > 0) {
            colSql = requested.map(quoteIdent).join(', ');
          }
        }

        let sql = `SELECT ${colSql} FROM ${qTable}${where.sql}`;
        if (this.orders.length > 0) {
          sql +=
            ' ORDER BY ' +
            this.orders
              .map((o) => `${quoteIdent(o.col)} ${o.ascending ? 'ASC' : 'DESC'}`)
              .join(', ');
        }
        if (this.limitVal !== null) {
          sql += ` LIMIT ${this.limitVal}`;
          if (this.offsetVal !== null) {
            sql += ` OFFSET ${this.offsetVal}`;
          }
        }

        const rows = this.db.prepare(sql).all(...where.params) as any[];
        const plainRows = rows.map((r) => ({ ...r }));

        if (this.singleMode === 'single') {
          if (plainRows.length === 0) {
            return { data: null, error: { message: 'Row not found', code: 'PGRST116' }, count: totalCount };
          }
          return { data: plainRows[0], error: null, count: totalCount };
        }
        if (this.singleMode === 'maybeSingle') {
          return { data: plainRows[0] ?? null, error: null, count: totalCount };
        }
        return { data: plainRows, error: null, count: totalCount };
      }

      if (this.op === 'insert' || this.op === 'upsert') {
        const rows: Array<Record<string, any>> = Array.isArray(this.payload)
          ? this.payload
          : this.payload
          ? [this.payload]
          : [];
        if (rows.length === 0) return { data: [], error: null };

        const tableCols = this.getTableColumns();
        const inserted: any[] = [];
        for (const row of rows) {
          const keys = Object.keys(row).filter((k) => !tableCols || tableCols.has(k));
          if (keys.length === 0) continue;
          const colList = keys.map(quoteIdent).join(', ');
          const placeholders = keys.map(() => '?').join(', ');
          const params = keys.map((k) => serializeSqliteParam(row[k]));

          let sql = `INSERT INTO ${qTable} (${colList}) VALUES (${placeholders})`;
          if (this.op === 'upsert') {
            const conflictTargets =
              this.conflictCols.length > 0
                ? this.conflictCols.filter((c) => !tableCols || tableCols.has(c))
                : tableCols && tableCols.has('id')
                ? ['id']
                : [];
            if (conflictTargets.length > 0) {
              const targetSql = conflictTargets.map(quoteIdent).join(', ');
              if (this.ignoreDuplicates) {
                sql += ` ON CONFLICT (${targetSql}) DO NOTHING`;
              } else {
                const updateKeys = keys.filter((k) => !conflictTargets.includes(k));
                if (updateKeys.length > 0) {
                  const setSql = updateKeys
                    .map((k) => `${quoteIdent(k)} = excluded.${quoteIdent(k)}`)
                    .join(', ');
                  sql += ` ON CONFLICT (${targetSql}) DO UPDATE SET ${setSql}`;
                } else {
                  sql += ` ON CONFLICT (${targetSql}) DO NOTHING`;
                }
              }
            } else {
              sql = `INSERT OR REPLACE INTO ${qTable} (${colList}) VALUES (${placeholders})`;
            }
          }
          this.db.prepare(sql).run(...params);
          inserted.push(row);
        }
        return {
          data: this.singleMode !== 'none' ? inserted[0] ?? null : inserted,
          error: null,
        };
      }

      if (this.op === 'update') {
        const obj = (this.payload || {}) as Record<string, any>;
        const tableCols = this.getTableColumns();
        const keys = Object.keys(obj).filter((k) => !tableCols || tableCols.has(k));
        if (keys.length === 0) return { data: [], error: null };
        const setSql = keys.map((k) => `${quoteIdent(k)} = ?`).join(', ');
        const setParams = keys.map((k) => serializeSqliteParam(obj[k]));
        const where = this.buildWhereClause();
        const sql = `UPDATE ${qTable} SET ${setSql}${where.sql}`;
        this.db.prepare(sql).run(...setParams, ...where.params);
        return { data: [], error: null };
      }

      if (this.op === 'delete') {
        const where = this.buildWhereClause();
        const sql = `DELETE FROM ${qTable}${where.sql}`;
        this.db.prepare(sql).run(...where.params);
        return { data: [], error: null };
      }

      return { data: null, error: null };
    } catch (err: any) {
      return { data: null, error: { message: err?.message || String(err) } };
    }
  }

  then<TResult1 = any, TResult2 = never>(
    onfulfilled?: ((value: { data: any; error: any; count?: number | null }) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return Promise.resolve(this.execute()).then(onfulfilled, onrejected);
  }
}

function createLocalSqliteSupabaseShim(): SupabaseClient {
  return {
    from(table: string) {
      const db = getLocalDatabase();
      return new SqliteQueryBuilder(db, table) as any;
    },
    async rpc(_fn: string, _params?: Record<string, any>) {
      return {
        data: null,
        error: { message: 'RPC not implemented in local SQLite mode' },
      } as any;
    },
  } as unknown as SupabaseClient;
}

const env = getClientSupabaseEnv();
let activeClient: SupabaseClient | null = null;

if (env.isRemoteConfigured) {
  activeClient = createClient(env.url, env.key, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
} else if (typeof window === 'undefined' && !isProductionRuntime()) {
  activeClient = createLocalSqliteSupabaseShim();
}

export const supabase: SupabaseClient = activeClient as SupabaseClient;
export const isSupabaseConfigured: boolean = Boolean(
  env.isRemoteConfigured || (typeof window === 'undefined' && !isProductionRuntime())
);
