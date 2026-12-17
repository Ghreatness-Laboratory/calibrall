import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export interface PersistenceBackendInfo {
  backend: 'supabase_postgres' | 'local_sqlite' | 'misconfigured';
  isRemoteSupabase: boolean;
  localSqliteAllowed: boolean;
  message: string;
}

type QueryError = { message: string; code?: string; details?: string; hint?: string } | null;

type QueryResult<T = any> = {
  data: T;
  error: QueryError;
  count?: number | null;
  status?: number;
};

const GLOBAL_DB_KEY = '__calibrall_local_sqlite_db__';

function isValidHttpUrl(raw?: string | null): boolean {
  if (!raw) return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes('YOUR_') || trimmed.includes('placeholder')) return false;
  return /^https?:\/\/[^/\s]+/i.test(trimmed);
}

/**
 * True only when deployed to Vercel production/preview runtime where ephemeral SQLite cannot persist.
 * Local Next.js builds/runs in AI Studio or localhost keep local SQLite persistence enabled.
 */
export function isProductionRuntime(): boolean {
  return process.env.VERCEL === '1' || process.env.VERCEL_ENV === 'production';
}

function getRemoteSupabaseConfig(): { url: string; key: string } | null {
  const isServer = typeof window === 'undefined';
  const url = (isServer ? process.env.SUPABASE_URL : undefined) || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = isServer
    ? process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.SUPABASE_ANON_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    : process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!isValidHttpUrl(url) || !key || !key.trim() || key.includes('YOUR_')) {
    return null;
  }
  return { url: url!.trim(), key: key.trim() };
}

/**
 * Opens and caches the local SQLite database at data/supabase.db using Node 22 built-in node:sqlite.
 * Uses process.getBuiltinModule to keep client/webpack builds completely clean.
 */
export function getLocalDatabase(): any | null {
  if (typeof window !== 'undefined') return null;

  const g = globalThis as Record<string, any>;
  if (g[GLOBAL_DB_KEY]) {
    return g[GLOBAL_DB_KEY];
  }

  try {
    const getBuiltin = (process as any).getBuiltinModule as ((id: string) => any) | undefined;
    const sqliteMod = getBuiltin ? getBuiltin('node:sqlite') : null;
    const pathMod = getBuiltin ? getBuiltin('node:path') : null;
    const DatabaseSync = sqliteMod?.DatabaseSync;
    if (!DatabaseSync || !pathMod) {
      return null;
    }

    const dbPath = pathMod.join(process.cwd(), 'data', 'supabase.db');
    const db = new DatabaseSync(dbPath);
    try {
      db.exec('PRAGMA journal_mode = WAL;');
      db.exec('PRAGMA busy_timeout = 5000;');
    } catch {
      // Ignore pragma errors on read-only handles
    }
    g[GLOBAL_DB_KEY] = db;
    return db;
  } catch (err) {
    console.warn('[Persistence] Failed to initialize local SQLite database:', err);
    return null;
  }
}

function splitTopLevelCommas(input: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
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

function coerceSqlValue(val: unknown): any {
  if (val === undefined) return null;
  if (val === null) return null;
  if (typeof val === 'boolean') return val ? 1 : 0;
  if (val instanceof Date) return val.toISOString();
  if (typeof val === 'object') return JSON.stringify(val);
  return val;
}

function parseFilterValue(raw: string): any {
  if (raw === 'null') return null;
  if (raw === 'true') return 1;
  if (raw === 'false') return 0;
  if (
    (raw.startsWith('"') && raw.endsWith('"')) ||
    (raw.startsWith("'") && raw.endsWith("'"))
  ) {
    return raw.slice(1, -1);
  }
  return raw;
}

function parsePostgrestExpr(
  expr: string,
  params: any[],
  allowedColumns: Set<string>
): string {
  const trimmed = expr.trim();
  if (!trimmed) return '1=1';

  const groupMatch = trimmed.match(/^(and|or)\(([\s\S]*)\)$/i);
  if (groupMatch) {
    const op = groupMatch[1].toUpperCase();
    const inner = splitTopLevelCommas(groupMatch[2]);
    if (inner.length === 0) return '1=1';
    const subClauses = inner.map((part) => parsePostgrestExpr(part, params, allowedColumns));
    return `(${subClauses.join(` ${op} `)})`;
  }

  // Leaf predicate: column.op.value or column.not.op.value
  const dot1 = trimmed.indexOf('.');
  if (dot1 <= 0) return '1=1';
  const col = trimmed.slice(0, dot1).trim();
  if (!/^[a-zA-Z0-9_]+$/.test(col)) return '1=1';
  if (allowedColumns.size > 0 && !allowedColumns.has(col)) return '1=1';

  const rest = trimmed.slice(dot1 + 1);
  const dot2 = rest.indexOf('.');
  if (dot2 <= 0) return '1=1';
  let operator = rest.slice(0, dot2).trim().toLowerCase();
  let valStr = rest.slice(dot2 + 1);
  let negated = false;

  if (operator === 'not') {
    negated = true;
    const dot3 = valStr.indexOf('.');
    if (dot3 <= 0) return '1=1';
    operator = valStr.slice(0, dot3).trim().toLowerCase();
    valStr = valStr.slice(dot3 + 1);
  }

  const wrapNeg = (sql: string) => (negated ? `NOT (${sql})` : sql);
  const qCol = `"${col}"`;

  switch (operator) {
    case 'is': {
      const lower = valStr.trim().toLowerCase();
      if (lower === 'null') return wrapNeg(`${qCol} IS NULL`);
      if (lower === 'true') return wrapNeg(`${qCol} = 1`);
      if (lower === 'false') return wrapNeg(`${qCol} = 0`);
      params.push(parseFilterValue(valStr));
      return wrapNeg(`${qCol} IS ?`);
    }
    case 'eq': {
      const v = parseFilterValue(valStr);
      if (v === null) return wrapNeg(`${qCol} IS NULL`);
      params.push(v);
      return wrapNeg(`${qCol} = ?`);
    }
    case 'neq': {
      const v = parseFilterValue(valStr);
      if (v === null) return wrapNeg(`${qCol} IS NOT NULL`);
      params.push(v);
      return wrapNeg(`(${qCol} != ? OR ${qCol} IS NULL)`);
    }
    case 'gt': {
      params.push(parseFilterValue(valStr));
      return wrapNeg(`${qCol} > ?`);
    }
    case 'gte': {
      params.push(parseFilterValue(valStr));
      return wrapNeg(`${qCol} >= ?`);
    }
    case 'lt': {
      params.push(parseFilterValue(valStr));
      return wrapNeg(`${qCol} < ?`);
    }
    case 'lte': {
      params.push(parseFilterValue(valStr));
      return wrapNeg(`${qCol} <= ?`);
    }
    case 'like': {
      params.push(parseFilterValue(valStr).replace(/\*/g, '%'));
      return wrapNeg(`${qCol} LIKE ?`);
    }
    case 'ilike': {
      params.push(String(parseFilterValue(valStr)).replace(/\*/g, '%').toLowerCase());
      return wrapNeg(`LOWER(CAST(${qCol} AS TEXT)) LIKE ?`);
    }
    case 'in': {
      let inner = valStr.trim();
      if (inner.startsWith('(') && inner.endsWith(')')) {
        inner = inner.slice(1, -1);
      }
      const items = splitTopLevelCommas(inner).map((s) => parseFilterValue(s));
      if (items.length === 0) return wrapNeg('0=1');
      const placeholders = items.map(() => '?').join(', ');
      params.push(...items);
      return wrapNeg(`${qCol} IN (${placeholders})`);
    }
    default:
      return '1=1';
  }
}

class SqliteQueryBuilder implements PromiseLike<QueryResult<any>> {
  private db: any;
  private table: string;
  private action: 'select' | 'insert' | 'upsert' | 'update' | 'delete' = 'select';
  private selectCols: string = '*';
  private selectCountMode: 'exact' | null = null;
  private selectHead: boolean = false;
  private returnAfterMutate: boolean = false;
  private payloadRows: Record<string, any>[] = [];
  private updatePatch: Record<string, any> | null = null;
  private onConflictCol: string = 'id';
  private ignoreDuplicates: boolean = false;
  private whereClauses: Array<{ sql: string; params: any[] }> = [];
  private orderByClauses: string[] = [];
  private rangeBounds: { from: number; to: number } | null = null;
  private limitCount: number | null = null;
  private expectSingle: 'single' | 'maybeSingle' | null = null;

  constructor(db: any, table: string) {
    this.db = db;
    this.table = table;
  }

  private getTableColumns(): Set<string> {
    try {
      const info = this.db.prepare(`PRAGMA table_info("${this.table}")`).all() as Array<{ name: string }>;
      return new Set(info.map((r) => r.name));
    } catch {
      return new Set();
    }
  }

  select(columns: string = '*', options?: { count?: 'exact' | 'planned' | 'estimated'; head?: boolean }) {
    if (this.action !== 'select') {
      this.returnAfterMutate = true;
    }
    this.selectCols = columns || '*';
    if (options?.count === 'exact') this.selectCountMode = 'exact';
    if (options?.head) this.selectHead = true;
    return this;
  }

  insert(values: Record<string, any> | Record<string, any>[]) {
    this.action = 'insert';
    this.payloadRows = Array.isArray(values) ? values : [values];
    return this;
  }

  upsert(
    values: Record<string, any> | Record<string, any>[],
    options?: { onConflict?: string; ignoreDuplicates?: boolean }
  ) {
    this.action = 'upsert';
    this.payloadRows = Array.isArray(values) ? values : [values];
    if (options?.onConflict) this.onConflictCol = options.onConflict;
    if (options?.ignoreDuplicates) this.ignoreDuplicates = true;
    return this;
  }

  update(patch: Record<string, any>) {
    this.action = 'update';
    this.updatePatch = patch;
    return this;
  }

  delete() {
    this.action = 'delete';
    return this;
  }

  eq(col: string, val: any) {
    if (val === null) {
      this.whereClauses.push({ sql: `"${col}" IS NULL`, params: [] });
    } else {
      this.whereClauses.push({ sql: `"${col}" = ?`, params: [coerceSqlValue(val)] });
    }
    return this;
  }

  neq(col: string, val: any) {
    if (val === null) {
      this.whereClauses.push({ sql: `"${col}" IS NOT NULL`, params: [] });
    } else {
      this.whereClauses.push({ sql: `("${col}" != ? OR "${col}" IS NULL)`, params: [coerceSqlValue(val)] });
    }
    return this;
  }

  gt(col: string, val: any) {
    this.whereClauses.push({ sql: `"${col}" > ?`, params: [coerceSqlValue(val)] });
    return this;
  }

  gte(col: string, val: any) {
    this.whereClauses.push({ sql: `"${col}" >= ?`, params: [coerceSqlValue(val)] });
    return this;
  }

  lt(col: string, val: any) {
    this.whereClauses.push({ sql: `"${col}" < ?`, params: [coerceSqlValue(val)] });
    return this;
  }

  lte(col: string, val: any) {
    this.whereClauses.push({ sql: `"${col}" <= ?`, params: [coerceSqlValue(val)] });
    return this;
  }

  like(col: string, pattern: string) {
    this.whereClauses.push({ sql: `"${col}" LIKE ?`, params: [pattern] });
    return this;
  }

  ilike(col: string, pattern: string) {
    this.whereClauses.push({ sql: `LOWER(CAST("${col}" AS TEXT)) LIKE ?`, params: [pattern.toLowerCase()] });
    return this;
  }

  is(col: string, val: any) {
    if (val === null) {
      this.whereClauses.push({ sql: `"${col}" IS NULL`, params: [] });
    } else if (typeof val === 'boolean') {
      this.whereClauses.push({ sql: `"${col}" = ?`, params: [val ? 1 : 0] });
    } else {
      this.whereClauses.push({ sql: `"${col}" IS ?`, params: [coerceSqlValue(val)] });
    }
    return this;
  }

  in(col: string, values: any[]) {
    if (!Array.isArray(values) || values.length === 0) {
      this.whereClauses.push({ sql: '0=1', params: [] });
      return this;
    }
    const placeholders = values.map(() => '?').join(', ');
    this.whereClauses.push({
      sql: `"${col}" IN (${placeholders})`,
      params: values.map((v) => coerceSqlValue(v)),
    });
    return this;
  }

  not(col: string, operator: string, val: any) {
    const op = operator.toLowerCase();
    if (op === 'is' && val === null) {
      this.whereClauses.push({ sql: `"${col}" IS NOT NULL`, params: [] });
    } else if (op === 'eq') {
      this.neq(col, val);
    } else if (op === 'in' && Array.isArray(val)) {
      if (val.length === 0) return this;
      const placeholders = val.map(() => '?').join(', ');
      this.whereClauses.push({
        sql: `("${col}" NOT IN (${placeholders}) OR "${col}" IS NULL)`,
        params: val.map((v) => coerceSqlValue(v)),
      });
    } else if (op === 'ilike') {
      this.whereClauses.push({
        sql: `(LOWER(CAST("${col}" AS TEXT)) NOT LIKE ? OR "${col}" IS NULL)`,
        params: [String(val).toLowerCase()],
      });
    }
    return this;
  }

  or(expr: string) {
    const params: any[] = [];
    const allowed = this.getTableColumns();
    const parts = splitTopLevelCommas(expr);
    if (parts.length > 0) {
      const clauses = parts.map((p) => parsePostgrestExpr(p, params, allowed));
      this.whereClauses.push({ sql: `(${clauses.join(' OR ')})`, params });
    }
    return this;
  }

  order(col: string, options?: { ascending?: boolean; nullsFirst?: boolean }) {
    const dir = options?.ascending === false ? 'DESC' : 'ASC';
    this.orderByClauses.push(`"${col}" ${dir}`);
    return this;
  }

  range(from: number, to: number) {
    this.rangeBounds = { from, to };
    return this;
  }

  limit(count: number) {
    this.limitCount = count;
    return this;
  }

  single() {
    this.expectSingle = 'single';
    return this;
  }

  maybeSingle() {
    this.expectSingle = 'maybeSingle';
    return this;
  }

  private buildWhereSql(): { sql: string; params: any[] } {
    if (this.whereClauses.length === 0) return { sql: '', params: [] };
    const sql = ' WHERE ' + this.whereClauses.map((c) => `(${c.sql})`).join(' AND ');
    const params = this.whereClauses.flatMap((c) => c.params);
    return { sql, params };
  }

  private resolveSelectClause(): string {
    const raw = this.selectCols.trim();
    if (!raw || raw === '*' || raw === 'count') return '*';
    const cols = raw
      .split(',')
      .map((s) => s.trim())
      .filter((s) => /^[a-zA-Z0-9_]+$/.test(s));
    if (cols.length === 0) return '*';
    return cols.map((c) => `"${c}"`).join(', ');
  }

  private execute(): QueryResult<any> {
    try {
      const validCols = this.getTableColumns();

      if (this.action === 'select') {
        const { sql: whereSql, params: whereParams } = this.buildWhereSql();

        let totalCount: number | null = null;
        if (this.selectCountMode === 'exact') {
          const countRow = this.db
            .prepare(`SELECT COUNT(*) AS cnt FROM "${this.table}"${whereSql}`)
            .get(...whereParams) as { cnt: number } | undefined;
          totalCount = Number(countRow?.cnt ?? 0);
        }

        if (this.selectHead) {
          return { data: null, error: null, count: totalCount };
        }

        const selectClause = this.resolveSelectClause();
        let sql = `SELECT ${selectClause} FROM "${this.table}"${whereSql}`;
        if (this.orderByClauses.length > 0) {
          sql += ` ORDER BY ${this.orderByClauses.join(', ')}`;
        }
        if (this.rangeBounds) {
          const limit = Math.max(0, this.rangeBounds.to - this.rangeBounds.from + 1);
          const offset = Math.max(0, this.rangeBounds.from);
          sql += ` LIMIT ${limit} OFFSET ${offset}`;
        } else if (this.limitCount !== null) {
          sql += ` LIMIT ${Math.max(0, this.limitCount)}`;
        }

        const rows = this.db.prepare(sql).all(...whereParams) as Record<string, any>[];

        if (this.expectSingle === 'single') {
          if (rows.length === 0) {
            return { data: null, error: { message: 'JSON object requested, multiple (or no) rows returned', code: 'PGRST116' }, count: totalCount };
          }
          return { data: rows[0], error: null, count: totalCount };
        }
        if (this.expectSingle === 'maybeSingle') {
          return { data: rows[0] ?? null, error: null, count: totalCount };
        }
        return { data: rows, error: null, count: totalCount };
      }

      if (this.action === 'insert' || this.action === 'upsert') {
        if (this.payloadRows.length === 0) {
          return { data: this.returnAfterMutate ? [] : null, error: null };
        }

        const insertedRows: Record<string, any>[] = [];
        for (const row of this.payloadRows) {
          const entries = Object.entries(row).filter(
            ([k, v]) => v !== undefined && (validCols.size === 0 || validCols.has(k))
          );
          if (entries.length === 0) continue;

          const cols = entries.map(([k]) => `"${k}"`).join(', ');
          const placeholders = entries.map(() => '?').join(', ');
          const values = entries.map(([, v]) => coerceSqlValue(v));

          let sql: string;
          if (this.action === 'insert') {
            sql = `INSERT INTO "${this.table}" (${cols}) VALUES (${placeholders})`;
          } else {
            const conflictCols = this.onConflictCol
              .split(',')
              .map((c) => `"${c.trim()}"`)
              .join(', ');
            if (this.ignoreDuplicates) {
              sql = `INSERT INTO "${this.table}" (${cols}) VALUES (${placeholders}) ON CONFLICT (${conflictCols}) DO NOTHING`;
            } else {
              const conflictSet = new Set(this.onConflictCol.split(',').map((c) => c.trim()));
              const updateAssignments = entries
                .filter(([k]) => !conflictSet.has(k))
                .map(([k]) => `"${k}" = excluded."${k}"`)
                .join(', ');
              sql = updateAssignments
                ? `INSERT INTO "${this.table}" (${cols}) VALUES (${placeholders}) ON CONFLICT (${conflictCols}) DO UPDATE SET ${updateAssignments}`
                : `INSERT INTO "${this.table}" (${cols}) VALUES (${placeholders}) ON CONFLICT (${conflictCols}) DO NOTHING`;
            }
          }

          this.db.prepare(sql).run(...values);
          insertedRows.push(row);
        }

        if (this.expectSingle === 'single' || this.expectSingle === 'maybeSingle') {
          return { data: insertedRows[0] ?? null, error: null };
        }
        return { data: this.returnAfterMutate ? insertedRows : null, error: null };
      }

      if (this.action === 'update') {
        if (!this.updatePatch) return { data: null, error: null };
        const entries = Object.entries(this.updatePatch).filter(
          ([k, v]) => v !== undefined && (validCols.size === 0 || validCols.has(k))
        );
        if (entries.length === 0) return { data: null, error: null };

        const setClause = entries.map(([k]) => `"${k}" = ?`).join(', ');
        const setParams = entries.map(([, v]) => coerceSqlValue(v));
        const { sql: whereSql, params: whereParams } = this.buildWhereSql();
        const sql = `UPDATE "${this.table}" SET ${setClause}${whereSql}`;
        this.db.prepare(sql).run(...setParams, ...whereParams);

        if (this.returnAfterMutate) {
          const rows = this.db
            .prepare(`SELECT * FROM "${this.table}"${whereSql}`)
            .all(...whereParams);
          if (this.expectSingle) {
            return { data: rows[0] ?? null, error: null };
          }
          return { data: rows, error: null };
        }
        return { data: null, error: null };
      }

      if (this.action === 'delete') {
        const { sql: whereSql, params: whereParams } = this.buildWhereSql();
        if (!whereSql) {
          this.db.prepare(`DELETE FROM "${this.table}"`).run();
        } else {
          this.db.prepare(`DELETE FROM "${this.table}"${whereSql}`).run(...whereParams);
        }
        return { data: null, error: null };
      }

      return { data: null, error: null };
    } catch (err: any) {
      return {
        data: this.action === 'select' && !this.expectSingle ? [] : null,
        error: { message: err?.message || 'SQLite query error' },
      };
    }
  }

  then<TResult1 = QueryResult<any>, TResult2 = never>(
    onfulfilled?: ((value: QueryResult<any>) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return Promise.resolve(this.execute()).then(onfulfilled, onrejected);
  }
}

function createSqliteCompatClient(db: any): any {
  const emptyAuthResult = { data: { user: null, session: null }, error: null };
  return {
    from(table: string) {
      return new SqliteQueryBuilder(db, table);
    },
    async rpc(_fn: string, _args?: Record<string, any>) {
      return {
        data: null,
        error: { message: 'RPC unavailable on local SQLite store; falling back to table queries.' },
      };
    },
    storage: {
      from(_bucket: string) {
        return {
          async upload(_path: string, _data: any, _opts?: any) {
            return { data: null, error: { message: 'Remote Supabase storage is not configured in local mode.' } };
          },
          getPublicUrl(filePath: string) {
            return { data: { publicUrl: filePath.startsWith('/') ? filePath : `/${filePath}` } };
          },
          async list() {
            return { data: [], error: null };
          },
          async remove() {
            return { data: [], error: null };
          },
        };
      },
    },
    auth: {
      async getUser() {
        return { data: { user: null }, error: null };
      },
      async getSession() {
        return emptyAuthResult;
      },
      async signOut() {
        return { error: null };
      },
      async signInWithPassword() {
        return emptyAuthResult;
      },
      async signUp() {
        return emptyAuthResult;
      },
      async signInWithOAuth() {
        return { data: { provider: 'google', url: null }, error: { message: 'Supabase Auth not configured.' } };
      },
      async resetPasswordForEmail() {
        return { data: {}, error: { message: 'Supabase Auth not configured.' } };
      },
      async updateUser() {
        return { data: { user: null }, error: { message: 'Supabase Auth not configured.' } };
      },
      async exchangeCodeForSession() {
        return emptyAuthResult;
      },
      async verifyOtp() {
        return emptyAuthResult;
      },
      onAuthStateChange() {
        return {
          data: {
            subscription: {
              unsubscribe() {},
            },
          },
        };
      },
    },
  };
}

let cachedRemoteClient: SupabaseClient | null = null;
let cachedLocalCompatClient: any = null;

function resolveSupabaseClient(): { configured: boolean; client: any } {
  const remote = getRemoteSupabaseConfig();
  if (remote) {
    if (!cachedRemoteClient) {
      cachedRemoteClient = createClient(remote.url, remote.key, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
      });
    }
    return { configured: true, client: cachedRemoteClient };
  }

  if (typeof window === 'undefined' && !isProductionRuntime()) {
    const db = getLocalDatabase();
    if (db) {
      if (!cachedLocalCompatClient) {
        cachedLocalCompatClient = createSqliteCompatClient(db);
      }
      return { configured: true, client: cachedLocalCompatClient };
    }
  }

  return { configured: false, client: null };
}

const resolved = resolveSupabaseClient();

export const isSupabaseConfigured: boolean = resolved.configured;
export const supabase: any = resolved.client;

export function persistenceBackendInfo(): PersistenceBackendInfo {
  const remote = getRemoteSupabaseConfig();
  if (remote) {
    return {
      backend: 'supabase_postgres',
      isRemoteSupabase: true,
      localSqliteAllowed: false,
      message: 'Connected to remote Supabase PostgreSQL.',
    };
  }

  if (isProductionRuntime()) {
    return {
      backend: 'misconfigured',
      isRemoteSupabase: false,
      localSqliteAllowed: false,
      message:
        'Production deployment requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (or NEXT_PUBLIC_SUPABASE_URL).',
    };
  }

  if (typeof window === 'undefined') {
    const db = getLocalDatabase();
    if (db) {
      return {
        backend: 'local_sqlite',
        isRemoteSupabase: false,
        localSqliteAllowed: true,
        message: 'Local SQLite store (data/supabase.db) active.',
      };
    }
    return {
      backend: 'misconfigured',
      isRemoteSupabase: false,
      localSqliteAllowed: false,
      message: 'Unable to open local SQLite database at data/supabase.db.',
    };
  }

  return {
    backend: 'local_sqlite',
    isRemoteSupabase: false,
    localSqliteAllowed: true,
    message: 'Server persistence via local SQLite store.',
  };
}

export function assertPersistenceConfigured(): void {
  const info = persistenceBackendInfo();
  if (info.backend === 'misconfigured') {
    throw new Error(info.message);
  }
}
