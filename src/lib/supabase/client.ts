import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export type PersistenceBackend = 'supabase_postgres' | 'local_sqlite' | 'misconfigured';

export interface PersistenceBackendInfo {
  backend: PersistenceBackend;
  isRemoteSupabase: boolean;
  localSqliteAllowed: boolean;
  message: string;
}

const VALID_IDENT = /^[a-zA-Z0-9_]+$/;

function sanitizeIdent(name: string): string {
  if (!VALID_IDENT.test(name)) {
    throw new Error(`Invalid SQL identifier: ${name}`);
  }
  return `"${name}"`;
}

export function isProductionRuntime(): boolean {
  return (
    process.env.VERCEL === '1' ||
    process.env.VERCEL_ENV === 'production' ||
    process.env.ENVIRONMENT === 'production'
  );
}

function getRemoteSupabaseConfig() {
  const url = (
    process.env.SUPABASE_URL?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ||
    ''
  );
  const anonKey = (
    process.env.SUPABASE_ANON_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    ''
  );
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';
  const hasUrl = Boolean(
    url && url.startsWith('https://') && !url.includes('your-project-id')
  );
  const key = serviceKey || anonKey;
  return {
    url,
    key,
    isConfigured: Boolean(hasUrl && key),
  };
}

const globalForSqlite = globalThis as unknown as {
  __calibrallLocalSqliteDb?: any;
  __calibrallRemoteSupabaseClient?: SupabaseClient;
  __calibrallSqliteCompatClient?: any;
  __calibrallTableColsCache?: Map<string, Set<string>>;
};

export function getLocalDatabase(): any | null {
  if (typeof window !== 'undefined') return null;
  if (isProductionRuntime()) return null;

  if (globalForSqlite.__calibrallLocalSqliteDb) {
    return globalForSqlite.__calibrallLocalSqliteDb;
  }

  try {
    // Load node:sqlite dynamically at runtime so client/edge bundlers never trace it
    const req = eval('require') as NodeRequire;
    const path = req('node:path');
    const { DatabaseSync } = req('node:sqlite');
    const dbPath = path.join(process.cwd(), 'data', 'supabase.db');
    const db = new DatabaseSync(dbPath);
    try {
      db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
    } catch {
      // Ignore pragma errors if read-only
    }
    globalForSqlite.__calibrallLocalSqliteDb = db;
    return db;
  } catch {
    return null;
  }
}

export function persistenceBackendInfo(): PersistenceBackendInfo {
  const remote = getRemoteSupabaseConfig();
  if (remote.isConfigured) {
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
        message: 'Using local SQLite database at data/supabase.db.',
      };
    }
  }

  return {
    backend: 'misconfigured',
    isRemoteSupabase: false,
    localSqliteAllowed: false,
    message:
      'Persistence is not configured: set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY/ANON_KEY for production.',
  };
}

export function assertPersistenceConfigured(): void {
  const info = persistenceBackendInfo();
  if (info.backend === 'misconfigured') {
    throw new Error(info.message);
  }
}

function toSqlParam(val: unknown): string | number | null | Uint8Array {
  if (val === undefined || val === null) return null;
  if (typeof val === 'boolean') return val ? 1 : 0;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  if (typeof val === 'string') return val;
  if (val instanceof Date) return val.toISOString();
  if (val instanceof Uint8Array) return val;
  return JSON.stringify(val);
}

function getTableColumns(db: any, table: string): Set<string> {
  if (!globalForSqlite.__calibrallTableColsCache) {
    globalForSqlite.__calibrallTableColsCache = new Map();
  }
  const cached = globalForSqlite.__calibrallTableColsCache.get(table);
  if (cached) return cached;

  const cols = new Set<string>();
  try {
    const rows = db.prepare(`PRAGMA table_info(${sanitizeIdent(table)})`).all() as Array<{
      name?: string;
    }>;
    for (const r of rows) {
      if (r.name) cols.add(r.name);
    }
  } catch {
    // Table might not exist
  }
  if (cols.size > 0) {
    globalForSqlite.__calibrallTableColsCache.set(table, cols);
  }
  return cols;
}

type WhereClause = { sql: string; params: any[] };

function parseSelectColumns(selectStr: string): string {
  const trimmed = (selectStr || '*').trim();
  if (!trimmed || trimmed === '*' || trimmed.toLowerCase() === 'count') {
    return '*';
  }
  // Support basic column lists and PostgREST aliases/casts stripped cleanly
  const cols = trimmed
    .split(',')
    .map((c) => c.trim())
    .filter((c) => c && !c.includes('('))
    .map((c) => {
      const colonIdx = c.indexOf(':');
      const colName = (colonIdx >= 0 ? c.slice(colonIdx + 1) : c).trim();
      if (colName === '*') return '*';
      return VALID_IDENT.test(colName) ? sanitizeIdent(colName) : null;
    })
    .filter((c): c is string => Boolean(c));
  return cols.length > 0 ? cols.join(', ') : '*';
}

function buildOrClause(expr: string): WhereClause {
  // Parse simple PostgREST OR expressions like: "col.eq.val,col2.ilike.%foo%"
  const parts: string[] = [];
  let current = '';
  let depth = 0;
  for (const ch of expr) {
    if (ch === '(') depth++;
    if (ch === ')') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) {
      if (current.trim()) parts.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());

  const sqlParts: string[] = [];
  const params: any[] = [];

  for (const rawPart of parts) {
    const part = rawPart.trim();
    if (part.startsWith('and(') && part.endsWith(')')) {
      const inner = buildOrClause(part.slice(4, -1));
      if (inner.sql) {
        sqlParts.push(`(${inner.sql.replace(/\sOR\s/g, ' AND ')})`);
        params.push(...inner.params);
      }
      continue;
    }

    const firstDot = part.indexOf('.');
    if (firstDot <= 0) continue;
    const col = part.slice(0, firstDot).trim();
    const rest = part.slice(firstDot + 1);
    const secondDot = rest.indexOf('.');
    if (secondDot <= 0) continue;
    const op = rest.slice(0, secondDot).trim().toLowerCase();
    const rawVal = rest.slice(secondDot + 1).replace(/^"|"$/g, '');
    const colSql = sanitizeIdent(col);

    if (op === 'eq') {
      sqlParts.push(`${colSql} = ?`);
      params.push(rawVal);
    } else if (op === 'neq') {
      sqlParts.push(`${colSql} != ?`);
      params.push(rawVal);
    } else if (op === 'gt') {
      sqlParts.push(`${colSql} > ?`);
      params.push(rawVal);
    } else if (op === 'gte') {
      sqlParts.push(`${colSql} >= ?`);
      params.push(rawVal);
    } else if (op === 'lt') {
      sqlParts.push(`${colSql} < ?`);
      params.push(rawVal);
    } else if (op === 'lte') {
      sqlParts.push(`${colSql} <= ?`);
      params.push(rawVal);
    } else if (op === 'ilike' || op === 'like') {
      sqlParts.push(`LOWER(${colSql}) LIKE LOWER(?)`);
      params.push(rawVal.replace(/\*/g, '%'));
    } else if (op === 'is') {
      if (rawVal.toLowerCase() === 'null') {
        sqlParts.push(`${colSql} IS NULL`);
      } else if (rawVal.toLowerCase() === 'true') {
        sqlParts.push(`${colSql} = 1`);
      } else if (rawVal.toLowerCase() === 'false') {
        sqlParts.push(`${colSql} = 0`);
      }
    } else if (op === 'in') {
      const innerList = rawVal.replace(/^\(|\)$/g, '');
      const items = innerList
        .split(',')
        .map((v) => v.trim().replace(/^"|"$/g, ''))
        .filter((v) => v.length > 0);
      if (items.length > 0) {
        sqlParts.push(`${colSql} IN (${items.map(() => '?').join(', ')})`);
        params.push(...items);
      }
    }
  }

  if (sqlParts.length === 0) {
    return { sql: '1=1', params: [] };
  }
  return { sql: `(${sqlParts.join(' OR ')})`, params };
}

class SqliteQueryBuilder implements PromiseLike<{ data: any; error: any; count?: number | null }> {
  private db: any;
  private table: string;
  private action: 'select' | 'insert' | 'upsert' | 'update' | 'delete' = 'select';
  private selectCols = '*';
  private selectOptions: { count?: 'exact' | 'planned' | 'estimated'; head?: boolean } = {};
  private payload: any = null;
  private upsertOptions: { onConflict?: string; ignoreDuplicates?: boolean } = {};
  private wheres: WhereClause[] = [];
  private orders: string[] = [];
  private limitVal: number | null = null;
  private offsetVal: number | null = null;
  private singleMode: 'none' | 'single' | 'maybeSingle' = 'none';
  private returnRowsAfterMutation = false;

  constructor(db: any, table: string) {
    this.db = db;
    this.table = table;
  }

  select(columns: string = '*', options?: { count?: 'exact' | 'planned' | 'estimated'; head?: boolean }) {
    if (this.action === 'insert' || this.action === 'upsert' || this.action === 'update' || this.action === 'delete') {
      this.returnRowsAfterMutation = true;
      this.selectCols = parseSelectColumns(columns);
    } else {
      this.action = 'select';
      this.selectCols = parseSelectColumns(columns);
      if (options) this.selectOptions = options;
    }
    return this;
  }

  insert(rows: Record<string, any> | Array<Record<string, any>>) {
    this.action = 'insert';
    this.payload = rows;
    return this;
  }

  upsert(
    rows: Record<string, any> | Array<Record<string, any>>,
    options?: { onConflict?: string; ignoreDuplicates?: boolean }
  ) {
    this.action = 'upsert';
    this.payload = rows;
    this.upsertOptions = options || {};
    return this;
  }

  update(values: Record<string, any>) {
    this.action = 'update';
    this.payload = values;
    return this;
  }

  delete() {
    this.action = 'delete';
    return this;
  }

  eq(col: string, val: any) {
    if (typeof val === 'boolean') {
      const c = sanitizeIdent(col);
      this.wheres.push({ sql: `(${c} = ? OR ${c} = ?)`, params: [val ? 1 : 0, val ? 'true' : 'false'] });
    } else {
      this.wheres.push({ sql: `${sanitizeIdent(col)} = ?`, params: [toSqlParam(val)] });
    }
    return this;
  }

  neq(col: string, val: any) {
    if (typeof val === 'boolean') {
      const c = sanitizeIdent(col);
      this.wheres.push({ sql: `(${c} IS NULL OR (${c} != ? AND ${c} != ?))`, params: [val ? 1 : 0, val ? 'true' : 'false'] });
    } else {
      this.wheres.push({ sql: `(${sanitizeIdent(col)} IS NULL OR ${sanitizeIdent(col)} != ?)`, params: [toSqlParam(val)] });
    }
    return this;
  }

  gt(col: string, val: any) {
    this.wheres.push({ sql: `${sanitizeIdent(col)} > ?`, params: [toSqlParam(val)] });
    return this;
  }

  gte(col: string, val: any) {
    this.wheres.push({ sql: `${sanitizeIdent(col)} >= ?`, params: [toSqlParam(val)] });
    return this;
  }

  lt(col: string, val: any) {
    this.wheres.push({ sql: `${sanitizeIdent(col)} < ?`, params: [toSqlParam(val)] });
    return this;
  }

  lte(col: string, val: any) {
    this.wheres.push({ sql: `${sanitizeIdent(col)} <= ?`, params: [toSqlParam(val)] });
    return this;
  }

  like(col: string, pattern: string) {
    this.wheres.push({ sql: `${sanitizeIdent(col)} LIKE ?`, params: [pattern] });
    return this;
  }

  ilike(col: string, pattern: string) {
    this.wheres.push({ sql: `LOWER(${sanitizeIdent(col)}) LIKE LOWER(?)`, params: [pattern] });
    return this;
  }

  in(col: string, values: any[]) {
    if (!Array.isArray(values) || values.length === 0) {
      this.wheres.push({ sql: '1=0', params: [] });
      return this;
    }
    const placeholders = values.map(() => '?').join(', ');
    this.wheres.push({
      sql: `${sanitizeIdent(col)} IN (${placeholders})`,
      params: values.map(toSqlParam),
    });
    return this;
  }

  is(col: string, val: null | boolean) {
    const c = sanitizeIdent(col);
    if (val === null) {
      this.wheres.push({ sql: `${c} IS NULL`, params: [] });
    } else if (val === true) {
      this.wheres.push({ sql: `(${c} = 1 OR ${c} = 'true')`, params: [] });
    } else {
      this.wheres.push({ sql: `(${c} = 0 OR ${c} = 'false')`, params: [] });
    }
    return this;
  }

  not(col: string, operator: string, val: any) {
    const op = operator.toLowerCase();
    const c = sanitizeIdent(col);
    if (op === 'is' && val === null) {
      this.wheres.push({ sql: `${c} IS NOT NULL`, params: [] });
    } else if (op === 'eq') {
      this.neq(col, val);
    } else if (op === 'in') {
      if (Array.isArray(val) && val.length > 0) {
        this.wheres.push({
          sql: `(${c} IS NULL OR ${c} NOT IN (${val.map(() => '?').join(', ')}))`,
          params: val.map(toSqlParam),
        });
      }
    } else if (op === 'ilike' || op === 'like') {
      this.wheres.push({
        sql: `(${c} IS NULL OR LOWER(${c}) NOT LIKE LOWER(?))`,
        params: [String(val)],
      });
    }
    return this;
  }

  filter(col: string, operator: string, val: any) {
    const op = operator.toLowerCase();
    if (op === 'eq') return this.eq(col, val);
    if (op === 'neq') return this.neq(col, val);
    if (op === 'gt') return this.gt(col, val);
    if (op === 'gte') return this.gte(col, val);
    if (op === 'lt') return this.lt(col, val);
    if (op === 'lte') return this.lte(col, val);
    if (op === 'is') return this.is(col, val);
    if (op === 'ilike') return this.ilike(col, String(val));
    if (op === 'like') return this.like(col, String(val));
    if (op === 'in' && Array.isArray(val)) return this.in(col, val);
    return this;
  }

  or(expr: string) {
    if (expr && expr.trim()) {
      this.wheres.push(buildOrClause(expr));
    }
    return this;
  }

  contains(col: string, val: any) {
    const needle = typeof val === 'string' ? val : JSON.stringify(val);
    this.wheres.push({ sql: `${sanitizeIdent(col)} LIKE ?`, params: [`%${needle}%`] });
    return this;
  }

  overlaps(col: string, val: any[]) {
    if (!Array.isArray(val) || val.length === 0) {
      this.wheres.push({ sql: '1=0', params: [] });
      return this;
    }
    const sub = val.map(() => `${sanitizeIdent(col)} LIKE ?`).join(' OR ');
    this.wheres.push({
      sql: `(${sub})`,
      params: val.map((v) => `%${String(v)}%`),
    });
    return this;
  }

  order(col: string, opts?: { ascending?: boolean; nullsFirst?: boolean }) {
    const dir = opts?.ascending === false ? 'DESC' : 'ASC';
    this.orders.push(`${sanitizeIdent(col)} ${dir}`);
    return this;
  }

  limit(n: number) {
    if (Number.isFinite(n) && n >= 0) {
      this.limitVal = Math.floor(n);
    }
    return this;
  }

  range(from: number, to: number) {
    const start = Math.max(0, Math.floor(from));
    const end = Math.max(start, Math.floor(to));
    this.offsetVal = start;
    this.limitVal = end - start + 1;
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

  private buildWhereSql(): { sql: string; params: any[] } {
    if (this.wheres.length === 0) {
      return { sql: '', params: [] };
    }
    const sql = ' WHERE ' + this.wheres.map((w) => w.sql).join(' AND ');
    const params = this.wheres.flatMap((w) => w.params);
    return { sql, params };
  }

  private execute(): { data: any; error: any; count?: number | null } {
    try {
      const tableSql = sanitizeIdent(this.table);
      const validCols = getTableColumns(this.db, this.table);

      if (this.action === 'select') {
        const where = this.buildWhereSql();
        let count: number | null = null;

        if (this.selectOptions.count) {
          const countRow = this.db
            .prepare(`SELECT COUNT(*) AS c FROM ${tableSql}${where.sql}`)
            .get(...where.params) as { c?: number } | undefined;
          count = Number(countRow?.c ?? 0);
        }

        if (this.selectOptions.head) {
          return { data: null, error: null, count };
        }

        const orderSql = this.orders.length > 0 ? ` ORDER BY ${this.orders.join(', ')}` : '';
        const limitSql =
          this.limitVal !== null
            ? ` LIMIT ${this.limitVal}${this.offsetVal !== null ? ` OFFSET ${this.offsetVal}` : ''}`
            : this.offsetVal !== null
            ? ` LIMIT -1 OFFSET ${this.offsetVal}`
            : '';

        const rows = this.db
          .prepare(`SELECT ${this.selectCols} FROM ${tableSql}${where.sql}${orderSql}${limitSql}`)
          .all(...where.params);

        if (this.singleMode === 'single') {
          if (!rows || rows.length === 0) {
            return {
              data: null,
              error: { message: `Row not found in ${this.table}`, code: 'PGRST116' },
              count,
            };
          }
          return { data: rows[0], error: null, count };
        }
        if (this.singleMode === 'maybeSingle') {
          return { data: rows?.[0] ?? null, error: null, count };
        }
        return { data: rows || [], error: null, count };
      }

      if (this.action === 'insert' || this.action === 'upsert') {
        const inputRows = Array.isArray(this.payload) ? this.payload : [this.payload];
        if (inputRows.length === 0) {
          return { data: [], error: null };
        }

        const conflictCols = (this.upsertOptions.onConflict || '')
          .split(',')
          .map((c) => c.trim())
          .filter((c) => c && VALID_IDENT.test(c));

        const insertedRows: any[] = [];

        for (const rawRow of inputRows) {
          if (!rawRow || typeof rawRow !== 'object') continue;
          const entries = Object.entries(rawRow).filter(([k, v]) => {
            if (v === undefined || !VALID_IDENT.test(k)) return false;
            if (validCols.size > 0 && !validCols.has(k)) return false;
            return true;
          });
          if (entries.length === 0) continue;

          const colNames = entries.map(([k]) => sanitizeIdent(k));
          const placeholders = entries.map(() => '?');
          const params = entries.map(([, v]) => toSqlParam(v));

          let conflictClause = '';
          if (this.action === 'upsert' && conflictCols.length > 0) {
            const target = conflictCols.map((c) => sanitizeIdent(c)).join(', ');
            if (this.upsertOptions.ignoreDuplicates) {
              conflictClause = ` ON CONFLICT(${target}) DO NOTHING`;
            } else {
              const updateCols = entries
                .map(([k]) => k)
                .filter((k) => !conflictCols.includes(k));
              if (updateCols.length > 0) {
                conflictClause =
                  ` ON CONFLICT(${target}) DO UPDATE SET ` +
                  updateCols
                    .map((k) => `${sanitizeIdent(k)} = excluded.${sanitizeIdent(k)}`)
                    .join(', ');
              } else {
                conflictClause = ` ON CONFLICT(${target}) DO NOTHING`;
              }
            }
          }

          const returningClause = this.returnRowsAfterMutation ? ` RETURNING ${this.selectCols}` : '';
          const sql = `INSERT INTO ${tableSql} (${colNames.join(', ')}) VALUES (${placeholders.join(
            ', '
          )})${conflictClause}${returningClause}`;

          const stmt = this.db.prepare(sql);
          if (this.returnRowsAfterMutation) {
            const row = stmt.get(...params);
            if (row !== undefined) insertedRows.push(row);
          } else {
            stmt.run(...params);
          }
        }

        if (this.returnRowsAfterMutation) {
          if (this.singleMode === 'single' || this.singleMode === 'maybeSingle') {
            return { data: insertedRows[0] ?? null, error: null };
          }
          return { data: insertedRows, error: null };
        }
        return { data: null, error: null };
      }

      if (this.action === 'update') {
        const entries = Object.entries(this.payload || {}).filter(([k, v]) => {
          if (v === undefined || !VALID_IDENT.test(k)) return false;
          if (validCols.size > 0 && !validCols.has(k)) return false;
          return true;
        });
        if (entries.length === 0) {
          return { data: this.singleMode === 'none' ? [] : null, error: null };
        }

        const setSql = entries.map(([k]) => `${sanitizeIdent(k)} = ?`).join(', ');
        const setParams = entries.map(([, v]) => toSqlParam(v));
        const where = this.buildWhereSql();
        const returningClause = this.returnRowsAfterMutation ? ` RETURNING ${this.selectCols}` : '';
        const sql = `UPDATE ${tableSql} SET ${setSql}${where.sql}${returningClause}`;
        const stmt = this.db.prepare(sql);

        if (this.returnRowsAfterMutation) {
          const rows = stmt.all(...setParams, ...where.params);
          if (this.singleMode === 'single' || this.singleMode === 'maybeSingle') {
            return { data: rows?.[0] ?? null, error: null };
          }
          return { data: rows || [], error: null };
        }
        stmt.run(...setParams, ...where.params);
        return { data: null, error: null };
      }

      if (this.action === 'delete') {
        const where = this.buildWhereSql();
        const returningClause = this.returnRowsAfterMutation ? ` RETURNING ${this.selectCols}` : '';
        const sql = `DELETE FROM ${tableSql}${where.sql}${returningClause}`;
        const stmt = this.db.prepare(sql);
        if (this.returnRowsAfterMutation) {
          const rows = stmt.all(...where.params);
          return { data: rows || [], error: null };
        }
        stmt.run(...where.params);
        return { data: null, error: null };
      }

      return { data: null, error: null };
    } catch (err: any) {
      return {
        data: null,
        error: { message: err?.message || 'SQLite query error' },
        count: null,
      };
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

function createSqliteSupabaseCompatClient(db: any) {
  return {
    from(table: string) {
      return new SqliteQueryBuilder(db, table);
    },
    async rpc(fnName: string, _args?: Record<string, any>) {
      return {
        data: null,
        error: { message: `RPC ${fnName} is unavailable in local SQLite mode.` },
      };
    },
  };
}

function resolveSupabaseClient(): { client: any; configured: boolean } {
  const remote = getRemoteSupabaseConfig();
  if (remote.isConfigured) {
    if (!globalForSqlite.__calibrallRemoteSupabaseClient) {
      globalForSqlite.__calibrallRemoteSupabaseClient = createClient(remote.url, remote.key, {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      });
    }
    return { client: globalForSqlite.__calibrallRemoteSupabaseClient, configured: true };
  }

  const db = getLocalDatabase();
  if (db) {
    if (!globalForSqlite.__calibrallSqliteCompatClient) {
      globalForSqlite.__calibrallSqliteCompatClient = createSqliteSupabaseCompatClient(db);
    }
    return { client: globalForSqlite.__calibrallSqliteCompatClient, configured: true };
  }

  return { client: null, configured: false };
}

const resolved = resolveSupabaseClient();
export const supabase: any = resolved.client;
export const isSupabaseConfigured: boolean = resolved.configured;
