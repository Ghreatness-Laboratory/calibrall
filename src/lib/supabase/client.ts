import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export interface PersistenceBackendInfo {
  isRemoteSupabase: boolean;
  isLocalSqlite: boolean;
  localSqliteAllowed: boolean;
  configured: boolean;
  backend: 'supabase_postgres' | 'local_sqlite' | 'misconfigured';
  message: string;
}

function getEnvSupabaseConfig() {
  const url =
    process.env.SUPABASE_URL?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ||
    '';
  const anonKey =
    process.env.SUPABASE_ANON_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    '';
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';

  const hasValidUrl = Boolean(
    url && url.startsWith('https://') && !url.includes('your-project-id')
  );
  const key = serviceRoleKey || anonKey;
  return {
    url,
    key,
    isRemoteConfigured: Boolean(hasValidUrl && key),
  };
}

export function isProductionRuntime(): boolean {
  return (
    process.env.VERCEL === '1' ||
    process.env.VERCEL_ENV === 'production' ||
    process.env.ENVIRONMENT === 'production'
  );
}

let cachedLocalDb: any | null = null;
let cachedLocalDbAttempted = false;

export function getLocalDatabase(): any | null {
  if (typeof window !== 'undefined') return null;
  if (isProductionRuntime()) return null;
  if (cachedLocalDb) return cachedLocalDb;
  if (cachedLocalDbAttempted) return null;
  cachedLocalDbAttempted = true;

  try {
    const sqliteMod =
      (process as any).getBuiltinModule?.('node:sqlite') ??
      Function('return require')()('node:sqlite');
    const pathMod =
      (process as any).getBuiltinModule?.('node:path') ??
      Function('return require')()('node:path');
    const DatabaseSync = sqliteMod?.DatabaseSync;
    if (!DatabaseSync) return null;

    const dbPath =
      process.env.LOCAL_SQLITE_PATH?.trim() ||
      pathMod.join(process.cwd(), 'data', 'supabase.db');
    const db = new DatabaseSync(dbPath);
    try {
      db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
    } catch {
      // ignore pragma failure if read-only
    }
    cachedLocalDb = db;
    return cachedLocalDb;
  } catch (err) {
    console.warn('[persistence] Failed to open local SQLite database:', err);
    return null;
  }
}

function quoteIdent(ident: string): string {
  const clean = String(ident || '').replace(/[^a-zA-Z0-9_]/g, '');
  if (!clean) throw new Error(`Invalid SQL identifier: ${ident}`);
  return `"${clean}"`;
}

function getTableColumns(db: any, table: string): { names: Set<string>; pkCols: string[] } {
  try {
    const rows = db.prepare(`PRAGMA table_info(${quoteIdent(table)})`).all() as Array<{
      name: string;
      pk: number;
    }>;
    const names = new Set<string>();
    const pkList: Array<{ name: string; pk: number }> = [];
    for (const r of rows) {
      names.add(r.name);
      if (r.pk > 0) pkList.push({ name: r.name, pk: r.pk });
    }
    pkList.sort((a, b) => a.pk - b.pk);
    return { names, pkCols: pkList.map((p) => p.name) };
  } catch {
    return { names: new Set(), pkCols: [] };
  }
}

function toSqliteValue(val: unknown): any {
  if (val === undefined || val === null) return null;
  if (typeof val === 'boolean') return val ? 1 : 0;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  if (typeof val === 'string') return val;
  if (val instanceof Date) return val.toISOString();
  if (typeof Uint8Array !== 'undefined' && val instanceof Uint8Array) return val;
  try {
    return JSON.stringify(val);
  } catch {
    return String(val);
  }
}

type WhereClause = { sql: string; params: any[] };

function parseOrExpression(expr: string): WhereClause {
  // Split top-level commas outside parentheses
  const parts: string[] = [];
  let depth = 0;
  let cur = '';
  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i];
    if (ch === '(') depth++;
    else if (ch === ')' && depth > 0) depth--;
    if (ch === ',' && depth === 0) {
      if (cur.trim()) parts.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) parts.push(cur.trim());

  const clauses: string[] = [];
  const params: any[] = [];

  for (const part of parts) {
    if (part.startsWith('and(') && part.endsWith(')')) {
      const inner = part.slice(4, -1);
      const subParts = inner.split(',').map((s) => s.trim()).filter(Boolean);
      const subClauses: string[] = [];
      for (const sp of subParts) {
        const parsed = parseSimplePostgrestPred(sp);
        if (parsed) {
          subClauses.push(parsed.sql);
          params.push(...parsed.params);
        }
      }
      if (subClauses.length > 0) {
        clauses.push(`(${subClauses.join(' AND ')})`);
      }
    } else {
      const parsed = parseSimplePostgrestPred(part);
      if (parsed) {
        clauses.push(parsed.sql);
        params.push(...parsed.params);
      }
    }
  }

  if (clauses.length === 0) return { sql: '1=1', params: [] };
  return { sql: `(${clauses.join(' OR ')})`, params };
}

function parseSimplePostgrestPred(token: string): WhereClause | null {
  const firstDot = token.indexOf('.');
  if (firstDot <= 0) return null;
  const col = quoteIdent(token.slice(0, firstDot));
  const rest = token.slice(firstDot + 1);
  const secondDot = rest.indexOf('.');
  if (secondDot <= 0) return null;
  const op = rest.slice(0, secondDot).toLowerCase();
  const rawVal = rest.slice(secondDot + 1);

  switch (op) {
    case 'eq':
      return { sql: `${col} = ?`, params: [rawVal] };
    case 'neq':
      return { sql: `${col} != ?`, params: [rawVal] };
    case 'gt':
      return { sql: `${col} > ?`, params: [rawVal] };
    case 'gte':
      return { sql: `${col} >= ?`, params: [rawVal] };
    case 'lt':
      return { sql: `${col} < ?`, params: [rawVal] };
    case 'lte':
      return { sql: `${col} <= ?`, params: [rawVal] };
    case 'like':
      return { sql: `${col} LIKE ?`, params: [rawVal] };
    case 'ilike':
      return { sql: `LOWER(${col}) LIKE LOWER(?)`, params: [rawVal] };
    case 'is':
      if (rawVal === 'null') return { sql: `${col} IS NULL`, params: [] };
      if (rawVal === 'true') return { sql: `${col} = 1`, params: [] };
      if (rawVal === 'false') return { sql: `${col} = 0`, params: [] };
      return { sql: `${col} IS NULL`, params: [] };
    default:
      return null;
  }
}

class SqliteQueryBuilder {
  private db: any;
  private table: string;
  private mode: 'select' | 'insert' | 'upsert' | 'update' | 'delete' = 'select';
  private selectCols: string = '*';
  private wantSelectAfterMutation: boolean = false;
  private countExact: boolean = false;
  private headOnly: boolean = false;
  private payloadRows: Record<string, any>[] = [];
  private updatePatch: Record<string, any> | null = null;
  private onConflict: string | undefined;
  private ignoreDuplicates: boolean = false;
  private wheres: WhereClause[] = [];
  private orders: Array<{ col: string; asc: boolean }> = [];
  private limitVal: number | null = null;
  private rangeFrom: number | null = null;
  private rangeTo: number | null = null;
  private singleMode: 'none' | 'single' | 'maybeSingle' = 'none';

  constructor(db: any, table: string) {
    this.db = db;
    this.table = table;
  }

  select(columns: string = '*', opts?: { count?: 'exact' | 'planned' | 'estimated'; head?: boolean }) {
    if (this.mode !== 'select') {
      this.wantSelectAfterMutation = true;
    }
    this.selectCols = columns || '*';
    if (opts?.count === 'exact') this.countExact = true;
    if (opts?.head) this.headOnly = true;
    return this;
  }

  insert(values: Record<string, any> | Record<string, any>[]) {
    this.mode = 'insert';
    this.payloadRows = Array.isArray(values) ? values : [values];
    return this;
  }

  upsert(
    values: Record<string, any> | Record<string, any>[],
    opts?: { onConflict?: string; ignoreDuplicates?: boolean }
  ) {
    this.mode = 'upsert';
    this.payloadRows = Array.isArray(values) ? values : [values];
    this.onConflict = opts?.onConflict;
    this.ignoreDuplicates = Boolean(opts?.ignoreDuplicates);
    return this;
  }

  update(patch: Record<string, any>) {
    this.mode = 'update';
    this.updatePatch = patch || {};
    return this;
  }

  delete() {
    this.mode = 'delete';
    return this;
  }

  eq(col: string, val: any) {
    if (val === null || val === undefined) {
      this.wheres.push({ sql: `${quoteIdent(col)} IS NULL`, params: [] });
    } else {
      this.wheres.push({ sql: `${quoteIdent(col)} = ?`, params: [toSqliteValue(val)] });
    }
    return this;
  }

  neq(col: string, val: any) {
    if (val === null || val === undefined) {
      this.wheres.push({ sql: `${quoteIdent(col)} IS NOT NULL`, params: [] });
    } else {
      this.wheres.push({ sql: `${quoteIdent(col)} != ?`, params: [toSqliteValue(val)] });
    }
    return this;
  }

  gt(col: string, val: any) {
    this.wheres.push({ sql: `${quoteIdent(col)} > ?`, params: [toSqliteValue(val)] });
    return this;
  }

  gte(col: string, val: any) {
    this.wheres.push({ sql: `${quoteIdent(col)} >= ?`, params: [toSqliteValue(val)] });
    return this;
  }

  lt(col: string, val: any) {
    this.wheres.push({ sql: `${quoteIdent(col)} < ?`, params: [toSqliteValue(val)] });
    return this;
  }

  lte(col: string, val: any) {
    this.wheres.push({ sql: `${quoteIdent(col)} <= ?`, params: [toSqliteValue(val)] });
    return this;
  }

  like(col: string, pattern: string) {
    this.wheres.push({ sql: `${quoteIdent(col)} LIKE ?`, params: [pattern] });
    return this;
  }

  ilike(col: string, pattern: string) {
    this.wheres.push({ sql: `LOWER(${quoteIdent(col)}) LIKE LOWER(?)`, params: [pattern] });
    return this;
  }

  is(col: string, val: any) {
    const q = quoteIdent(col);
    if (val === null) this.wheres.push({ sql: `${q} IS NULL`, params: [] });
    else if (val === true) this.wheres.push({ sql: `${q} = 1`, params: [] });
    else if (val === false) this.wheres.push({ sql: `${q} = 0`, params: [] });
    else this.wheres.push({ sql: `${q} IS ?`, params: [toSqliteValue(val)] });
    return this;
  }

  in(col: string, values: any[]) {
    if (!Array.isArray(values) || values.length === 0) {
      this.wheres.push({ sql: '1=0', params: [] });
      return this;
    }
    const q = quoteIdent(col);
    const placeholders = values.map(() => '?').join(', ');
    this.wheres.push({
      sql: `${q} IN (${placeholders})`,
      params: values.map(toSqliteValue),
    });
    return this;
  }

  not(col: string, operator: string, value: any) {
    const q = quoteIdent(col);
    const op = String(operator || '').toLowerCase();
    if (op === 'is' && value === null) {
      this.wheres.push({ sql: `${q} IS NOT NULL`, params: [] });
    } else if (op === 'eq') {
      this.wheres.push({ sql: `(${q} IS NULL OR ${q} != ?)`, params: [toSqliteValue(value)] });
    } else if (op === 'in') {
      const list = Array.isArray(value)
        ? value
        : String(value || '')
            .replace(/^\(|\)$/g, '')
            .split(',')
            .map((v) => v.trim())
            .filter(Boolean);
      if (list.length > 0) {
        const placeholders = list.map(() => '?').join(', ');
        this.wheres.push({
          sql: `(${q} IS NULL OR ${q} NOT IN (${placeholders}))`,
          params: list.map(toSqliteValue),
        });
      }
    } else if (op === 'ilike') {
      this.wheres.push({ sql: `LOWER(${q}) NOT LIKE LOWER(?)`, params: [value] });
    } else if (op === 'like') {
      this.wheres.push({ sql: `${q} NOT LIKE ?`, params: [value] });
    }
    return this;
  }

  or(expr: string) {
    if (expr && expr.trim()) {
      this.wheres.push(parseOrExpression(expr));
    }
    return this;
  }

  filter(col: string, operator: string, value: any) {
    const op = String(operator || '').toLowerCase();
    if (op === 'eq') return this.eq(col, value);
    if (op === 'neq') return this.neq(col, value);
    if (op === 'gt') return this.gt(col, value);
    if (op === 'gte') return this.gte(col, value);
    if (op === 'lt') return this.lt(col, value);
    if (op === 'lte') return this.lte(col, value);
    if (op === 'is') return this.is(col, value);
    if (op === 'ilike') return this.ilike(col, String(value));
    if (op === 'like') return this.like(col, String(value));
    if (op === 'in') {
      const arr = Array.isArray(value)
        ? value
        : String(value || '')
            .replace(/^\(|\)$/g, '')
            .split(',')
            .map((v) => v.trim())
            .filter(Boolean);
      return this.in(col, arr);
    }
    return this;
  }

  match(query: Record<string, any>) {
    for (const [k, v] of Object.entries(query || {})) {
      this.eq(k, v);
    }
    return this;
  }

  order(col: string, opts?: { ascending?: boolean }) {
    this.orders.push({ col, asc: opts?.ascending !== false });
    return this;
  }

  limit(n: number) {
    this.limitVal = Math.max(0, Math.floor(Number(n) || 0));
    return this;
  }

  range(from: number, to: number) {
    this.rangeFrom = Math.max(0, Math.floor(Number(from) || 0));
    this.rangeTo = Math.max(this.rangeFrom, Math.floor(Number(to) || 0));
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

  private buildWhereSql(): { sql: string; params: any[] } {
    if (this.wheres.length === 0) return { sql: '', params: [] };
    const clauses = this.wheres.map((w) => w.sql);
    const params = this.wheres.flatMap((w) => w.params);
    return { sql: ` WHERE ${clauses.join(' AND ')}`, params };
  }

  private buildSelectProjection(): string {
    const raw = (this.selectCols || '*').trim();
    if (!raw || raw === '*') return '*';
    const cols = raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => {
        const clean = s.replace(/\s+as\s+/i, ' ').split(' ')[0];
        if (clean === '*') return '*';
        return quoteIdent(clean);
      });
    return cols.length > 0 ? cols.join(', ') : '*';
  }

  private finalizeSingle(rows: any[]): { data: any; error: any; count: number | null } {
    if (this.singleMode === 'single') {
      if (!rows || rows.length === 0) {
        return { data: null, error: { message: 'Row not found', code: 'PGRST116' }, count: null };
      }
      return { data: rows[0], error: null, count: 1 };
    }
    if (this.singleMode === 'maybeSingle') {
      return { data: rows[0] ?? null, error: null, count: rows.length };
    }
    return { data: rows, error: null, count: null };
  }

  execute(): { data: any; error: { message: string; code?: string } | null; count: number | null } {
    try {
      const tableIdent = quoteIdent(this.table);
      const schemaInfo = getTableColumns(this.db, this.table);

      if (this.mode === 'select') {
        const where = this.buildWhereSql();
        let exactCount: number | null = null;
        if (this.countExact || this.headOnly) {
          const countRow = this.db
            .prepare(`SELECT COUNT(*) AS cnt FROM ${tableIdent}${where.sql}`)
            .get(...where.params) as { cnt: number };
          exactCount = Number(countRow?.cnt ?? 0);
          if (this.headOnly) {
            return { data: null, error: null, count: exactCount };
          }
        }

        const proj = this.buildSelectProjection();
        let sql = `SELECT ${proj} FROM ${tableIdent}${where.sql}`;
        if (this.orders.length > 0) {
          const orderSql = this.orders
            .map((o) => `${quoteIdent(o.col)} ${o.asc ? 'ASC' : 'DESC'}`)
            .join(', ');
          sql += ` ORDER BY ${orderSql}`;
        }
        if (this.rangeFrom !== null && this.rangeTo !== null) {
          const take = Math.max(0, this.rangeTo - this.rangeFrom + 1);
          sql += ` LIMIT ${take} OFFSET ${this.rangeFrom}`;
        } else if (this.limitVal !== null) {
          sql += ` LIMIT ${this.limitVal}`;
        }

        const rows = this.db.prepare(sql).all(...where.params) as any[];
        if (this.singleMode !== 'none') {
          const res = this.finalizeSingle(rows);
          return { ...res, count: this.countExact ? exactCount : res.count };
        }
        return { data: rows, error: null, count: this.countExact ? exactCount : null };
      }

      if (this.mode === 'insert' || this.mode === 'upsert') {
        if (this.payloadRows.length === 0) {
          return { data: this.singleMode !== 'none' ? null : [], error: null, count: 0 };
        }

        const colSet = new Set<string>();
        for (const r of this.payloadRows) {
          for (const k of Object.keys(r || {})) {
            if (schemaInfo.names.size === 0 || schemaInfo.names.has(k)) {
              colSet.add(k);
            }
          }
        }
        const cols = Array.from(colSet);
        if (cols.length === 0) {
          return { data: this.singleMode !== 'none' ? null : [], error: null, count: 0 };
        }

        const colListSql = cols.map(quoteIdent).join(', ');
        const placeholders = cols.map(() => '?').join(', ');

        let conflictSql = '';
        if (this.mode === 'upsert') {
          const conflictCols = this.onConflict
            ? this.onConflict
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean)
            : schemaInfo.pkCols;

          if (conflictCols.length > 0) {
            const targetSql = conflictCols.map(quoteIdent).join(', ');
            if (this.ignoreDuplicates) {
              conflictSql = ` ON CONFLICT(${targetSql}) DO NOTHING`;
            } else {
              const updatable = cols.filter((c) => !conflictCols.includes(c));
              if (updatable.length > 0) {
                const setSql = updatable
                  .map((c) => `${quoteIdent(c)} = excluded.${quoteIdent(c)}`)
                  .join(', ');
                conflictSql = ` ON CONFLICT(${targetSql}) DO UPDATE SET ${setSql}`;
              } else {
                conflictSql = ` ON CONFLICT(${targetSql}) DO NOTHING`;
              }
            }
          }
        }

        const returningSql = this.wantSelectAfterMutation
          ? ` RETURNING ${this.buildSelectProjection()}`
          : '';
        const stmt = this.db.prepare(
          `INSERT INTO ${tableIdent} (${colListSql}) VALUES (${placeholders})${conflictSql}${returningSql}`
        );

        const returnedRows: any[] = [];
        this.db.exec('BEGIN');
        try {
          for (const row of this.payloadRows) {
            const vals = cols.map((c) => toSqliteValue(row?.[c]));
            if (this.wantSelectAfterMutation) {
              const resRows = stmt.all(...vals) as any[];
              returnedRows.push(...resRows);
            } else {
              stmt.run(...vals);
            }
          }
          this.db.exec('COMMIT');
        } catch (err) {
          try {
            this.db.exec('ROLLBACK');
          } catch {}
          throw err;
        }

        if (this.wantSelectAfterMutation) {
          return this.finalizeSingle(returnedRows);
        }
        return { data: null, error: null, count: this.payloadRows.length };
      }

      if (this.mode === 'update') {
        const entries = Object.entries(this.updatePatch || {}).filter(
          ([k]) => schemaInfo.names.size === 0 || schemaInfo.names.has(k)
        );
        if (entries.length === 0) {
          return { data: this.wantSelectAfterMutation ? [] : null, error: null, count: 0 };
        }
        const setSql = entries.map(([k]) => `${quoteIdent(k)} = ?`).join(', ');
        const setParams = entries.map(([, v]) => toSqliteValue(v));
        const where = this.buildWhereSql();
        const returningSql = this.wantSelectAfterMutation
          ? ` RETURNING ${this.buildSelectProjection()}`
          : '';
        const sql = `UPDATE ${tableIdent} SET ${setSql}${where.sql}${returningSql}`;
        const stmt = this.db.prepare(sql);
        if (this.wantSelectAfterMutation) {
          const rows = stmt.all(...setParams, ...where.params) as any[];
          return this.finalizeSingle(rows);
        }
        const info = stmt.run(...setParams, ...where.params);
        return { data: null, error: null, count: Number(info?.changes ?? 0) };
      }

      if (this.mode === 'delete') {
        const where = this.buildWhereSql();
        const returningSql = this.wantSelectAfterMutation
          ? ` RETURNING ${this.buildSelectProjection()}`
          : '';
        const sql = `DELETE FROM ${tableIdent}${where.sql}${returningSql}`;
        const stmt = this.db.prepare(sql);
        if (this.wantSelectAfterMutation) {
          const rows = stmt.all(...where.params) as any[];
          return this.finalizeSingle(rows);
        }
        const info = stmt.run(...where.params);
        return { data: null, error: null, count: Number(info?.changes ?? 0) };
      }

      return { data: null, error: null, count: null };
    } catch (err: any) {
      return {
        data: null,
        error: { message: err?.message || 'SQLite query failed' },
        count: null,
      };
    }
  }

  then<TResult1 = any, TResult2 = never>(
    onfulfilled?:
      | ((value: { data: any; error: any; count: number | null }) => TResult1 | PromiseLike<TResult1>)
      | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    const res = this.execute();
    return Promise.resolve(res).then(onfulfilled, onrejected);
  }
}

export function createLocalSqliteSupabaseClient(dbOverride?: any) {
  const resolveDb = () => dbOverride || getLocalDatabase();

  return {
    from(table: string) {
      const db = resolveDb();
      if (!db) {
        return {
          then(resolve: any) {
            return Promise.resolve({
              data: null,
              error: { message: 'Local SQLite database unavailable' },
              count: null,
            }).then(resolve);
          },
        } as any;
      }
      return new SqliteQueryBuilder(db, table);
    },
    async rpc(_fn: string, _args?: Record<string, any>) {
      return {
        data: null,
        error: { message: 'RPC not supported on local SQLite adapter' },
      };
    },
  };
}

let cachedSupabaseClient: SupabaseClient | any | null = null;
let resolvedRemoteSupabase = false;

function initSupabaseClient(): SupabaseClient | any | null {
  if (cachedSupabaseClient) return cachedSupabaseClient;
  const { url, key, isRemoteConfigured } = getEnvSupabaseConfig();
  if (isRemoteConfigured) {
    resolvedRemoteSupabase = true;
    cachedSupabaseClient = createClient(url, key, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
    return cachedSupabaseClient;
  }

  if (typeof window === 'undefined' && !isProductionRuntime()) {
    const localDb = getLocalDatabase();
    if (localDb) {
      resolvedRemoteSupabase = false;
      cachedSupabaseClient = createLocalSqliteSupabaseClient(localDb);
      return cachedSupabaseClient;
    }
  }

  return null;
}

export const supabase: any = initSupabaseClient();

export const isSupabaseConfigured: boolean = Boolean(
  getEnvSupabaseConfig().isRemoteConfigured ||
    (typeof window === 'undefined' && !isProductionRuntime() && getLocalDatabase())
);

export function persistenceBackendInfo(): PersistenceBackendInfo {
  const { isRemoteConfigured } = getEnvSupabaseConfig();
  const localSqliteAllowed = !isProductionRuntime();
  if (isRemoteConfigured || resolvedRemoteSupabase) {
    return {
      isRemoteSupabase: true,
      isLocalSqlite: false,
      localSqliteAllowed,
      configured: true,
      backend: 'supabase_postgres',
      message: 'Connected to remote Supabase PostgreSQL backend.',
    };
  }
  const db = typeof window === 'undefined' ? getLocalDatabase() : null;
  if (db) {
    return {
      isRemoteSupabase: false,
      isLocalSqlite: true,
      localSqliteAllowed,
      configured: true,
      backend: 'local_sqlite',
      message: 'Connected to local SQLite persistence database (data/supabase.db).',
    };
  }
  return {
    isRemoteSupabase: false,
    isLocalSqlite: false,
    localSqliteAllowed,
    configured: false,
    backend: 'misconfigured',
    message:
      'No persistence backend configured. Provide SUPABASE_URL and SUPABASE_ANON_KEY or local SQLite file.',
  };
}

export function assertPersistenceConfigured(): void {
  const info = persistenceBackendInfo();
  if (!info.configured) {
    throw new Error(info.message);
  }
}
