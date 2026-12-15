import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export function isProductionRuntime(): boolean {
  return process.env.VERCEL === '1' || process.env.VERCEL_ENV === 'production';
}

function getRemoteSupabaseEnv() {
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
  const validUrl = Boolean(url && url.startsWith('https://') && !url.includes('your-project-id'));
  return {
    url,
    key,
    isConfigured: Boolean(validUrl && key),
  };
}

let cachedLocalDb: DatabaseSync | null | undefined;

export function getLocalDatabase(): DatabaseSync | null {
  if (typeof window !== 'undefined') return null;
  if (isProductionRuntime()) return null;
  if (cachedLocalDb !== undefined) return cachedLocalDb;

  try {
    const dbPath = path.join(process.cwd(), 'data', 'supabase.db');
    if (!fs.existsSync(dbPath)) {
      cachedLocalDb = null;
      return null;
    }
    const db = new DatabaseSync(dbPath);
    try {
      db.exec('PRAGMA busy_timeout = 5000;');
    } catch {}
    cachedLocalDb = db;
    return db;
  } catch {
    cachedLocalDb = null;
    return null;
  }
}

export function persistenceBackendInfo(): {
  backend: 'supabase_postgres' | 'local_sqlite' | 'misconfigured';
  isRemoteSupabase: boolean;
  localSqliteAllowed: boolean;
  message: string;
} {
  const remote = getRemoteSupabaseEnv();
  if (remote.isConfigured) {
    return {
      backend: 'supabase_postgres',
      isRemoteSupabase: true,
      localSqliteAllowed: !isProductionRuntime(),
      message: 'Connected to remote Supabase PostgreSQL database.',
    };
  }

  const localDb = getLocalDatabase();
  if (!isProductionRuntime() && localDb) {
    return {
      backend: 'local_sqlite',
      isRemoteSupabase: false,
      localSqliteAllowed: true,
      message: 'Using local SQLite fallback database (data/supabase.db).',
    };
  }

  return {
    backend: 'misconfigured',
    isRemoteSupabase: false,
    localSqliteAllowed: !isProductionRuntime(),
    message: isProductionRuntime()
      ? 'Supabase PostgreSQL environment variables are missing in production.'
      : 'Neither remote Supabase nor local data/supabase.db is available.',
  };
}

export function assertPersistenceConfigured(): void {
  const info = persistenceBackendInfo();
  if (info.backend === 'misconfigured') {
    throw new Error(`Persistence not configured: ${info.message}`);
  }
}

// ---------------------------------------------------------------------------
// Local SQLite Query Builder (Supabase PostgREST-compatible subset)
// ---------------------------------------------------------------------------

const tableColumnsCache = new Map<string, Set<string>>();

function quoteIdent(name: string): string {
  const clean = name.replace(/[^A-Za-z0-9_]/g, '');
  if (!clean) throw new Error(`Invalid SQL identifier: ${name}`);
  return `"${clean}"`;
}

function getTableColumns(db: DatabaseSync, table: string): Set<string> {
  const cached = tableColumnsCache.get(table);
  if (cached) return cached;
  const cols = new Set<string>();
  try {
    const rows = db.prepare(`PRAGMA table_info(${quoteIdent(table)})`).all() as Array<{
      name?: string;
    }>;
    for (const r of rows) {
      if (r.name) cols.add(r.name);
    }
    if (cols.size > 0) {
      tableColumnsCache.set(table, cols);
    }
  } catch {}
  return cols;
}

function toSqlValue(val: unknown): string | number | bigint | Uint8Array | null {
  if (val === undefined || val === null) return null;
  if (typeof val === 'boolean') return val ? 1 : 0;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  if (typeof val === 'bigint' || typeof val === 'string') return val;
  if (val instanceof Uint8Array) return val;
  if (val instanceof Date) return val.toISOString();
  try {
    return JSON.stringify(val);
  } catch {
    return String(val);
  }
}

function splitTopLevelCommas(expr: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i];
    if (ch === '(') depth++;
    else if (ch === ')' && depth > 0) depth--;
    if (ch === ',' && depth === 0) {
      if (current.trim()) parts.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function parseFilterValue(raw: string): unknown {
  const trimmed = raw.trim();
  if (trimmed === 'null' || trimmed === 'NULL') return null;
  if (trimmed === 'true') return 1;
  if (trimmed === 'false') return 0;
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function buildFilterExprSql(
  expr: string,
  params: Array<string | number | bigint | Uint8Array | null>,
  combinator: 'OR' | 'AND' = 'OR'
): string {
  const tokens = splitTopLevelCommas(expr);
  if (tokens.length === 0) return '1=1';

  const clauses: string[] = [];
  for (const token of tokens) {
    if (/^and\s*\(/i.test(token) && token.endsWith(')')) {
      const inner = token.slice(token.indexOf('(') + 1, -1);
      clauses.push(`(${buildFilterExprSql(inner, params, 'AND')})`);
      continue;
    }
    if (/^or\s*\(/i.test(token) && token.endsWith(')')) {
      const inner = token.slice(token.indexOf('(') + 1, -1);
      clauses.push(`(${buildFilterExprSql(inner, params, 'OR')})`);
      continue;
    }

    const dot1 = token.indexOf('.');
    if (dot1 <= 0) continue;
    const col = quoteIdent(token.slice(0, dot1));
    const rest = token.slice(dot1 + 1);
    const dot2 = rest.indexOf('.');
    if (dot2 <= 0) continue;
    const op = rest.slice(0, dot2).toLowerCase();
    const rawVal = rest.slice(dot2 + 1);

    if (op === 'eq') {
      const v = parseFilterValue(rawVal);
      if (v === null) clauses.push(`${col} IS NULL`);
      else {
        params.push(toSqlValue(v));
        clauses.push(`${col} = ?`);
      }
    } else if (op === 'neq') {
      const v = parseFilterValue(rawVal);
      if (v === null) clauses.push(`${col} IS NOT NULL`);
      else {
        params.push(toSqlValue(v));
        clauses.push(`(${col} IS NULL OR ${col} != ?)`);
      }
    } else if (op === 'gt') {
      params.push(toSqlValue(parseFilterValue(rawVal)));
      clauses.push(`${col} > ?`);
    } else if (op === 'gte') {
      params.push(toSqlValue(parseFilterValue(rawVal)));
      clauses.push(`${col} >= ?`);
    } else if (op === 'lt') {
      params.push(toSqlValue(parseFilterValue(rawVal)));
      clauses.push(`${col} < ?`);
    } else if (op === 'lte') {
      params.push(toSqlValue(parseFilterValue(rawVal)));
      clauses.push(`${col} <= ?`);
    } else if (op === 'is') {
      const v = parseFilterValue(rawVal);
      if (v === null) clauses.push(`${col} IS NULL`);
      else {
        params.push(toSqlValue(v));
        clauses.push(`${col} IS ?`);
      }
    } else if (op === 'ilike' || op === 'like') {
      const pat = String(parseFilterValue(rawVal) ?? '').replace(/\*/g, '%');
      params.push(pat);
      clauses.push(`LOWER(COALESCE(${col}, '')) LIKE LOWER(?)`);
    } else if (op === 'in') {
      const inner = rawVal.replace(/^\(/, '').replace(/\)$/, '');
      const items = splitTopLevelCommas(inner).map((x) => toSqlValue(parseFilterValue(x)));
      if (items.length === 0) {
        clauses.push('0=1');
      } else {
        params.push(...items);
        clauses.push(`${col} IN (${items.map(() => '?').join(', ')})`);
      }
    }
  }

  return clauses.length > 0 ? clauses.join(` ${combinator} `) : '1=1';
}

interface QueryResult<T = any> {
  data: T;
  error: { message: string; code?: string; details?: string } | null;
  count?: number | null;
  status?: number;
  statusText?: string;
}

class SqliteQueryBuilder {
  private db: DatabaseSync;
  private table: string;
  private operation: 'select' | 'insert' | 'upsert' | 'update' | 'delete' = 'select';
  private selectCols = '*';
  private countMode: 'exact' | 'planned' | 'estimated' | null = null;
  private headOnly = false;
  private returnAfterWrite = false;
  private payload: any = null;
  private upsertOptions: { onConflict?: string; ignoreDuplicates?: boolean } = {};
  private whereParts: Array<{ sql: string; params: Array<string | number | bigint | Uint8Array | null> }> = [];
  private orders: Array<{ column: string; ascending: boolean; nullsFirst?: boolean }> = [];
  private limitVal: number | null = null;
  private offsetVal: number | null = null;
  private singleMode: 'none' | 'single' | 'maybeSingle' = 'none';

  constructor(db: DatabaseSync, table: string) {
    this.db = db;
    this.table = table.replace(/[^A-Za-z0-9_]/g, '');
  }

  select(columns: string = '*', options?: { count?: 'exact' | 'planned' | 'estimated'; head?: boolean }) {
    if (this.operation !== 'select') {
      this.returnAfterWrite = true;
    } else {
      this.operation = 'select';
    }
    this.selectCols = columns || '*';
    if (options?.count) this.countMode = options.count;
    if (options?.head) this.headOnly = true;
    return this;
  }

  insert(values: Record<string, any> | Array<Record<string, any>>) {
    this.operation = 'insert';
    this.payload = values;
    return this;
  }

  upsert(
    values: Record<string, any> | Array<Record<string, any>>,
    options?: { onConflict?: string; ignoreDuplicates?: boolean }
  ) {
    this.operation = 'upsert';
    this.payload = values;
    this.upsertOptions = options || {};
    return this;
  }

  update(values: Record<string, any>) {
    this.operation = 'update';
    this.payload = values;
    return this;
  }

  delete() {
    this.operation = 'delete';
    return this;
  }

  eq(col: string, val: unknown) {
    if (val === null) {
      this.whereParts.push({ sql: `${quoteIdent(col)} IS NULL`, params: [] });
    } else {
      this.whereParts.push({ sql: `${quoteIdent(col)} = ?`, params: [toSqlValue(val)] });
    }
    return this;
  }

  neq(col: string, val: unknown) {
    if (val === null) {
      this.whereParts.push({ sql: `${quoteIdent(col)} IS NOT NULL`, params: [] });
    } else {
      this.whereParts.push({
        sql: `(${quoteIdent(col)} IS NULL OR ${quoteIdent(col)} != ?)`,
        params: [toSqlValue(val)],
      });
    }
    return this;
  }

  gt(col: string, val: unknown) {
    this.whereParts.push({ sql: `${quoteIdent(col)} > ?`, params: [toSqlValue(val)] });
    return this;
  }

  gte(col: string, val: unknown) {
    this.whereParts.push({ sql: `${quoteIdent(col)} >= ?`, params: [toSqlValue(val)] });
    return this;
  }

  lt(col: string, val: unknown) {
    this.whereParts.push({ sql: `${quoteIdent(col)} < ?`, params: [toSqlValue(val)] });
    return this;
  }

  lte(col: string, val: unknown) {
    this.whereParts.push({ sql: `${quoteIdent(col)} <= ?`, params: [toSqlValue(val)] });
    return this;
  }

  is(col: string, val: unknown) {
    if (val === null) {
      this.whereParts.push({ sql: `${quoteIdent(col)} IS NULL`, params: [] });
    } else {
      this.whereParts.push({ sql: `${quoteIdent(col)} IS ?`, params: [toSqlValue(val)] });
    }
    return this;
  }

  not(col: string, operator: string, val: unknown) {
    const op = operator.toLowerCase();
    const qCol = quoteIdent(col);
    if (op === 'is' && val === null) {
      this.whereParts.push({ sql: `${qCol} IS NOT NULL`, params: [] });
    } else if (op === 'eq') {
      this.whereParts.push({ sql: `(${qCol} IS NULL OR ${qCol} != ?)`, params: [toSqlValue(val)] });
    } else if (op === 'in') {
      const arr = Array.isArray(val) ? val : [];
      if (arr.length > 0) {
        this.whereParts.push({
          sql: `(${qCol} IS NULL OR ${qCol} NOT IN (${arr.map(() => '?').join(', ')}))`,
          params: arr.map((x) => toSqlValue(x)),
        });
      }
    } else if (op === 'ilike' || op === 'like') {
      this.whereParts.push({
        sql: `LOWER(COALESCE(${qCol}, '')) NOT LIKE LOWER(?)`,
        params: [String(val ?? '')],
      });
    }
    return this;
  }

  in(col: string, values: unknown[]) {
    if (!Array.isArray(values) || values.length === 0) {
      this.whereParts.push({ sql: '0=1', params: [] });
      return this;
    }
    this.whereParts.push({
      sql: `${quoteIdent(col)} IN (${values.map(() => '?').join(', ')})`,
      params: values.map((v) => toSqlValue(v)),
    });
    return this;
  }

  ilike(col: string, pattern: string) {
    this.whereParts.push({
      sql: `LOWER(COALESCE(${quoteIdent(col)}, '')) LIKE LOWER(?)`,
      params: [pattern.replace(/\*/g, '%')],
    });
    return this;
  }

  like(col: string, pattern: string) {
    this.whereParts.push({
      sql: `COALESCE(${quoteIdent(col)}, '') LIKE ?`,
      params: [pattern.replace(/\*/g, '%')],
    });
    return this;
  }

  contains(col: string, value: unknown) {
    const str = typeof value === 'string' ? value : JSON.stringify(value);
    this.whereParts.push({
      sql: `COALESCE(${quoteIdent(col)}, '') LIKE ?`,
      params: [`%${str}%`],
    });
    return this;
  }

  or(expr: string) {
    const params: Array<string | number | bigint | Uint8Array | null> = [];
    const sql = buildFilterExprSql(expr, params, 'OR');
    this.whereParts.push({ sql: `(${sql})`, params });
    return this;
  }

  order(column: string, options?: { ascending?: boolean; nullsFirst?: boolean }) {
    this.orders.push({
      column,
      ascending: options?.ascending !== false,
      nullsFirst: options?.nullsFirst,
    });
    return this;
  }

  limit(n: number) {
    this.limitVal = Math.max(0, Math.floor(n));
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
    return this;
  }

  maybeSingle() {
    this.singleMode = 'maybeSingle';
    return this;
  }

  then<TResult1 = QueryResult, TResult2 = never>(
    onfulfilled?: ((value: QueryResult) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return this.execute().then(onfulfilled, onrejected);
  }

  private buildWhere(): { clause: string; params: Array<string | number | bigint | Uint8Array | null> } {
    if (this.whereParts.length === 0) return { clause: '', params: [] };
    const sqls: string[] = [];
    const params: Array<string | number | bigint | Uint8Array | null> = [];
    for (const part of this.whereParts) {
      sqls.push(part.sql);
      params.push(...part.params);
    }
    return { clause: ` WHERE ${sqls.join(' AND ')}`, params };
  }

  private buildSelectList(knownCols: Set<string>): string {
    const raw = this.selectCols.trim();
    if (!raw || raw === '*') return '*';
    // Strip embedded resource specs like fixtures(...) or aliases if present
    const cleaned = raw
      .replace(/[A-Za-z0-9_]+\s*\([^)]*\)/g, '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (cleaned.length === 0) return '*';
    const valid: string[] = [];
    for (const item of cleaned) {
      const colName = item.split(':').pop()?.split(' ')[0]?.replace(/[^A-Za-z0-9_]/g, '') || '';
      if (!colName) continue;
      if (knownCols.size === 0 || knownCols.has(colName)) {
        valid.push(quoteIdent(colName));
      }
    }
    return valid.length > 0 ? valid.join(', ') : '*';
  }

  private finalizeSingle(rows: any[], count: number | null): QueryResult {
    if (this.singleMode === 'single') {
      if (rows.length === 0) {
        return {
          data: null,
          error: { message: 'JSON object requested, multiple (or no) rows returned', code: 'PGRST116' },
          count,
        };
      }
      return { data: rows[0], error: null, count };
    }
    if (this.singleMode === 'maybeSingle') {
      return { data: rows[0] ?? null, error: null, count };
    }
    return { data: this.headOnly ? null : rows, error: null, count };
  }

  private async execute(): Promise<QueryResult> {
    try {
      const tableSql = quoteIdent(this.table);
      const knownCols = getTableColumns(this.db, this.table);

      if (this.operation === 'select') {
        const { clause, params } = this.buildWhere();
        let totalCount: number | null = null;
        if (this.countMode === 'exact') {
          const countRow = this.db
            .prepare(`SELECT COUNT(*) AS cnt FROM ${tableSql}${clause}`)
            .get(...params) as { cnt?: number } | undefined;
          totalCount = Number(countRow?.cnt ?? 0);
        }

        if (this.headOnly) {
          return { data: null, error: null, count: totalCount };
        }

        const selectList = this.buildSelectList(knownCols);
        let sql = `SELECT ${selectList} FROM ${tableSql}${clause}`;

        if (this.orders.length > 0) {
          const orderSql = this.orders.map((o) => {
            const col = quoteIdent(o.column);
            const dir = o.ascending ? 'ASC' : 'DESC';
            if (o.nullsFirst === true) return `${col} IS NOT NULL, ${col} ${dir}`;
            if (o.nullsFirst === false) return `${col} IS NULL, ${col} ${dir}`;
            return `${col} ${dir}`;
          });
          sql += ` ORDER BY ${orderSql.join(', ')}`;
        }

        const effectiveLimit =
          this.singleMode !== 'none' && (this.limitVal === null || this.limitVal > 1)
            ? 2
            : this.limitVal;
        if (effectiveLimit !== null) {
          sql += ` LIMIT ${effectiveLimit}`;
        } else if (this.offsetVal !== null) {
          sql += ' LIMIT -1';
        }
        if (this.offsetVal !== null) {
          sql += ` OFFSET ${this.offsetVal}`;
        }

        const rows = this.db.prepare(sql).all(...params) as any[];
        return this.finalizeSingle(rows, totalCount);
      }

      if (this.operation === 'insert' || this.operation === 'upsert') {
        const rowsInput: Array<Record<string, any>> = Array.isArray(this.payload)
          ? this.payload
          : this.payload
          ? [this.payload]
          : [];
        if (rowsInput.length === 0) {
          return { data: this.returnAfterWrite ? [] : null, error: null };
        }

        const insertedRows: any[] = [];
        const conflictCols = (this.upsertOptions.onConflict || 'id')
          .split(',')
          .map((c) => c.trim().replace(/[^A-Za-z0-9_]/g, ''))
          .filter((c) => c && (knownCols.size === 0 || knownCols.has(c)));

        for (const rawRow of rowsInput) {
          const entries = Object.entries(rawRow).filter(([k, v]) => {
            if (v === undefined) return false;
            return knownCols.size === 0 || knownCols.has(k);
          });
          if (entries.length === 0) continue;

          const colsSql = entries.map(([k]) => quoteIdent(k)).join(', ');
          const placeholders = entries.map(() => '?').join(', ');
          const values = entries.map(([, v]) => toSqlValue(v));

          let sql = `INSERT INTO ${tableSql} (${colsSql}) VALUES (${placeholders})`;
          if (this.operation === 'upsert' && conflictCols.length > 0) {
            const target = conflictCols.map((c) => quoteIdent(c)).join(', ');
            if (this.upsertOptions.ignoreDuplicates) {
              sql += ` ON CONFLICT (${target}) DO NOTHING`;
            } else {
              const updateCols = entries
                .map(([k]) => k)
                .filter((k) => !conflictCols.includes(k));
              if (updateCols.length > 0) {
                const setSql = updateCols
                  .map((c) => `${quoteIdent(c)} = excluded.${quoteIdent(c)}`)
                  .join(', ');
                sql += ` ON CONFLICT (${target}) DO UPDATE SET ${setSql}`;
              } else {
                sql += ` ON CONFLICT (${target}) DO NOTHING`;
              }
            }
          }

          if (this.returnAfterWrite) {
            sql += ' RETURNING *';
            const row = this.db.prepare(sql).get(...values);
            if (row) insertedRows.push(row);
          } else {
            this.db.prepare(sql).run(...values);
          }
        }

        if (!this.returnAfterWrite) {
          return { data: null, error: null };
        }
        return this.finalizeSingle(insertedRows, insertedRows.length);
      }

      if (this.operation === 'update') {
        const patch = (this.payload || {}) as Record<string, any>;
        const entries = Object.entries(patch).filter(([k, v]) => {
          if (v === undefined) return false;
          return knownCols.size === 0 || knownCols.has(k);
        });
        if (entries.length === 0) {
          return { data: this.returnAfterWrite ? null : null, error: null };
        }
        const setSql = entries.map(([k]) => `${quoteIdent(k)} = ?`).join(', ');
        const setParams = entries.map(([, v]) => toSqlValue(v));
        const { clause, params } = this.buildWhere();

        let sql = `UPDATE ${tableSql} SET ${setSql}${clause}`;
        if (this.returnAfterWrite) {
          sql += ' RETURNING *';
          const rows = this.db.prepare(sql).all(...setParams, ...params) as any[];
          return this.finalizeSingle(rows, rows.length);
        }
        this.db.prepare(sql).run(...setParams, ...params);
        return { data: null, error: null };
      }

      if (this.operation === 'delete') {
        const { clause, params } = this.buildWhere();
        let sql = `DELETE FROM ${tableSql}${clause}`;
        if (this.returnAfterWrite) {
          sql += ' RETURNING *';
          const rows = this.db.prepare(sql).all(...params) as any[];
          return this.finalizeSingle(rows, rows.length);
        }
        this.db.prepare(sql).run(...params);
        return { data: null, error: null };
      }

      return { data: null, error: null };
    } catch (err: any) {
      return {
        data: null,
        error: {
          message: err?.message || 'SQLite query error',
        },
      };
    }
  }
}

function createSqliteCompatClient(db: DatabaseSync): SupabaseClient {
  const clientLike = {
    from(table: string) {
      return new SqliteQueryBuilder(db, table);
    },
    async rpc(_fn: string, _params?: Record<string, any>) {
      return {
        data: null,
        error: { message: 'RPC not supported on local sqlite fallback' },
      };
    },
  };
  return clientLike as unknown as SupabaseClient;
}

const remoteEnv = getRemoteSupabaseEnv();
const localDb = remoteEnv.isConfigured ? null : getLocalDatabase();

export const isSupabaseConfigured: boolean = Boolean(remoteEnv.isConfigured || localDb);

export const supabase: SupabaseClient = (() => {
  if (remoteEnv.isConfigured) {
    return createClient(remoteEnv.url, remoteEnv.key, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
  }
  if (localDb) {
    return createSqliteCompatClient(localDb);
  }
  return new Proxy({} as SupabaseClient, {
    get(_target, prop) {
      if (prop === 'from') {
        return () => {
          throw new Error('Supabase client is not configured and local SQLite database is unavailable.');
        };
      }
      if (prop === 'rpc') {
        return async () => ({
          data: null,
          error: { message: 'Persistence not configured' },
        });
      }
      return undefined;
    },
  });
})();
