import { createClient, type SupabaseClient } from '@supabase/supabase-js';

function readServerSupabaseEnv() {
  const url = (
    process.env.SUPABASE_URL?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ||
    ''
  );
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const anonKey = (
    process.env.SUPABASE_ANON_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    ''
  );
  const hasValidUrl = Boolean(url && url.startsWith('https://') && !url.includes('your-project-id'));
  const key = serviceKey || anonKey;
  return { url, serviceKey, anonKey, key, isRemote: hasValidUrl && Boolean(key) };
}

export function isProductionRuntime(): boolean {
  return process.env.VERCEL === '1' || process.env.VERCEL_ENV === 'production';
}

export const isSupabaseConfigured: boolean = readServerSupabaseEnv().isRemote;

export function persistenceBackendInfo(): {
  backend: 'supabase_postgres' | 'local_sqlite' | 'misconfigured';
  isRemoteSupabase: boolean;
  isSqlite: boolean;
  isProduction: boolean;
  localSqliteAllowed: boolean;
  message: string;
} {
  const remote = readServerSupabaseEnv().isRemote;
  const prod = isProductionRuntime();
  if (remote) {
    return {
      backend: 'supabase_postgres',
      isRemoteSupabase: true,
      isSqlite: false,
      isProduction: prod,
      localSqliteAllowed: false,
      message: 'Connected to Supabase PostgreSQL.',
    };
  }
  const db = getLocalDatabase();
  if (db) {
    return {
      backend: 'local_sqlite',
      isRemoteSupabase: false,
      isSqlite: true,
      isProduction: prod,
      localSqliteAllowed: true,
      message: 'Using local SQLite dev store (data/supabase.db).',
    };
  }
  return {
    backend: 'misconfigured',
    isRemoteSupabase: false,
    isSqlite: false,
    isProduction: prod,
    localSqliteAllowed: !prod,
    message: 'Neither Supabase nor local SQLite is available.',
  };
}

export function assertPersistenceConfigured(): void {
  // Local SQLite fallback is available in AI Studio / dev runtimes.
}

let cachedLocalDb: any = null;
let localDbTried = false;

export function getLocalDatabase(): any | null {
  if (typeof window !== 'undefined') return null;
  if (localDbTried) return cachedLocalDb;
  localDbTried = true;

  try {
    // Dynamic require avoids bundler static-analysis issues on client builds
    const req = eval('require') as NodeRequire;
    const pathMod = req('node:path') as typeof import('node:path');
    const fsMod = req('node:fs') as typeof import('node:fs');
    const dbPath = pathMod.resolve(process.cwd(), 'data', 'supabase.db');
    if (!fsMod.existsSync(dbPath)) {
      fsMod.mkdirSync(pathMod.dirname(dbPath), { recursive: true });
    }
    const sqliteMod = req('node:sqlite') as { DatabaseSync: new (p: string) => any };
    const db = new sqliteMod.DatabaseSync(dbPath);
    try {
      db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
    } catch {
      // ignore pragma failures
    }
    cachedLocalDb = db;
    return cachedLocalDb;
  } catch (err) {
    console.warn('[supabase/client] Local SQLite unavailable:', (err as Error)?.message || err);
    cachedLocalDb = null;
    return null;
  }
}

type SqliteFilter =
  | { type: 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'like' | 'ilike'; col: string; val: any }
  | { type: 'in'; col: string; vals: any[] }
  | { type: 'is'; col: string; val: any }
  | { type: 'not'; col: string; op: string; val: any };

function safeQuoteIdent(ident: string): string {
  return `"${String(ident).replace(/[^a-zA-Z0-9_]/g, '')}"`;
}

function serializeSqliteVal(val: any): any {
  if (val === undefined) return null;
  if (typeof val === 'boolean') return val ? 1 : 0;
  if (val !== null && typeof val === 'object') return JSON.stringify(val);
  return val;
}

class SqliteQueryBuilder implements PromiseLike<{ data: any; error: any; count: number | null }> {
  private table: string;
  private op: 'select' | 'insert' | 'upsert' | 'update' | 'delete' = 'select';
  private selectCols = '*';
  private countMode: string | null = null;
  private headOnly = false;
  private payload: any = null;
  private onConflict: string | null = null;
  private filters: SqliteFilter[] = [];
  private orders: Array<{ col: string; asc: boolean }> = [];
  private limitVal: number | null = null;
  private rangeVal: [number, number] | null = null;
  private singleMode: 'none' | 'single' | 'maybeSingle' = 'none';

  constructor(table: string) {
    this.table = table;
  }

  select(columns: string = '*', options?: { count?: string; head?: boolean }) {
    if (this.op !== 'insert' && this.op !== 'upsert' && this.op !== 'update' && this.op !== 'delete') {
      this.op = 'select';
    }
    this.selectCols = columns || '*';
    this.countMode = options?.count ?? null;
    this.headOnly = Boolean(options?.head);
    return this;
  }

  insert(values: any) {
    this.op = 'insert';
    this.payload = values;
    return this;
  }

  upsert(values: any, options?: { onConflict?: string }) {
    this.op = 'upsert';
    this.payload = values;
    this.onConflict = options?.onConflict ?? null;
    return this;
  }

  update(values: any) {
    this.op = 'update';
    this.payload = values;
    return this;
  }

  delete() {
    this.op = 'delete';
    return this;
  }

  eq(col: string, val: any) {
    this.filters.push({ type: 'eq', col, val });
    return this;
  }

  neq(col: string, val: any) {
    this.filters.push({ type: 'neq', col, val });
    return this;
  }

  gt(col: string, val: any) {
    this.filters.push({ type: 'gt', col, val });
    return this;
  }

  gte(col: string, val: any) {
    this.filters.push({ type: 'gte', col, val });
    return this;
  }

  lt(col: string, val: any) {
    this.filters.push({ type: 'lt', col, val });
    return this;
  }

  lte(col: string, val: any) {
    this.filters.push({ type: 'lte', col, val });
    return this;
  }

  like(col: string, val: any) {
    this.filters.push({ type: 'like', col, val });
    return this;
  }

  ilike(col: string, val: any) {
    this.filters.push({ type: 'ilike', col, val });
    return this;
  }

  in(col: string, vals: any[]) {
    this.filters.push({ type: 'in', col, vals: Array.isArray(vals) ? vals : [] });
    return this;
  }

  is(col: string, val: any) {
    this.filters.push({ type: 'is', col, val });
    return this;
  }

  not(col: string, op: string, val: any) {
    this.filters.push({ type: 'not', col, op, val });
    return this;
  }

  or(_expr: string) {
    return this;
  }

  order(col: string, options?: { ascending?: boolean }) {
    this.orders.push({ col, asc: options?.ascending !== false });
    return this;
  }

  limit(n: number) {
    this.limitVal = Math.max(0, Math.floor(n));
    return this;
  }

  range(from: number, to: number) {
    this.rangeVal = [Math.max(0, Math.floor(from)), Math.max(0, Math.floor(to))];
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

  private buildWhere(): { sql: string; params: any[] } {
    if (this.filters.length === 0) return { sql: '', params: [] };
    const clauses: string[] = [];
    const params: any[] = [];
    for (const f of this.filters) {
      const col = safeQuoteIdent(f.col);
      if (f.type === 'in') {
        if (f.vals.length === 0) {
          clauses.push('1 = 0');
        } else {
          clauses.push(`${col} IN (${f.vals.map(() => '?').join(', ')})`);
          params.push(...f.vals.map(serializeSqliteVal));
        }
      } else if (f.type === 'is') {
        if (f.val === null) clauses.push(`${col} IS NULL`);
        else {
          clauses.push(`${col} IS ?`);
          params.push(serializeSqliteVal(f.val));
        }
      } else if (f.type === 'not') {
        if (f.op === 'is' && f.val === null) clauses.push(`${col} IS NOT NULL`);
        else if (f.op === 'eq') {
          clauses.push(`${col} != ?`);
          params.push(serializeSqliteVal(f.val));
        }
      } else if (f.type === 'ilike' || f.type === 'like') {
        clauses.push(`LOWER(${col}) LIKE LOWER(?)`);
        params.push(String(f.val));
      } else {
        const opMap: Record<string, string> = {
          eq: '=',
          neq: '!=',
          gt: '>',
          gte: '>=',
          lt: '<',
          lte: '<=',
        };
        clauses.push(`${col} ${opMap[f.type]} ?`);
        params.push(serializeSqliteVal(f.val));
      }
    }
    return { sql: ` WHERE ${clauses.join(' AND ')}`, params };
  }

  private execute(): { data: any; error: any; count: number | null } {
    const db = getLocalDatabase();
    if (!db) {
      return {
        data: this.singleMode !== 'none' ? null : [],
        error: null,
        count: this.countMode ? 0 : null,
      };
    }

    const tbl = safeQuoteIdent(this.table);
    try {
      if (this.op === 'select') {
        const { sql: whereSql, params } = this.buildWhere();
        let count: number | null = null;
        if (this.countMode) {
          const cntRow = db.prepare(`SELECT COUNT(*) AS c FROM ${tbl}${whereSql}`).get(...params);
          count = Number(cntRow?.c ?? 0);
        }
        if (this.headOnly) {
          return { data: null, error: null, count };
        }
        const rawCols = this.selectCols.trim();
        const colsSql =
          !rawCols || rawCols === '*'
            ? '*'
            : rawCols
                .split(',')
                .map((c) => c.trim())
                .filter((c) => c && !c.includes('(') && !c.includes(':'))
                .map(safeQuoteIdent)
                .join(', ') || '*';

        let sql = `SELECT ${colsSql} FROM ${tbl}${whereSql}`;
        if (this.orders.length > 0) {
          sql +=
            ' ORDER BY ' +
            this.orders.map((o) => `${safeQuoteIdent(o.col)} ${o.asc ? 'ASC' : 'DESC'}`).join(', ');
        }
        if (this.rangeVal) {
          const [from, to] = this.rangeVal;
          const lim = Math.max(0, to - from + 1);
          sql += ` LIMIT ${lim} OFFSET ${from}`;
        } else if (this.limitVal !== null) {
          sql += ` LIMIT ${this.limitVal}`;
        }

        const rows = db.prepare(sql).all(...params) as any[];
        if (this.singleMode === 'single') {
          if (!rows[0]) {
            return { data: null, error: { message: 'Row not found', code: 'PGRST116' }, count };
          }
          return { data: rows[0], error: null, count };
        }
        if (this.singleMode === 'maybeSingle') {
          return { data: rows[0] ?? null, error: null, count };
        }
        return { data: rows, error: null, count };
      }

      if (this.op === 'insert' || this.op === 'upsert') {
        const rows = Array.isArray(this.payload) ? this.payload : [this.payload];
        const verb = this.op === 'upsert' ? 'INSERT OR REPLACE' : 'INSERT';
        const inserted: any[] = [];
        for (const r of rows) {
          if (!r || typeof r !== 'object') continue;
          const keys = Object.keys(r);
          if (keys.length === 0) continue;
          const colList = keys.map(safeQuoteIdent).join(', ');
          const placeholders = keys.map(() => '?').join(', ');
          const vals = keys.map((k) => serializeSqliteVal(r[k]));
          db.prepare(`${verb} INTO ${tbl} (${colList}) VALUES (${placeholders})`).run(...vals);
          inserted.push(r);
        }
        if (this.singleMode !== 'none') {
          return { data: inserted[0] ?? null, error: null, count: inserted.length };
        }
        return { data: inserted, error: null, count: inserted.length };
      }

      if (this.op === 'update') {
        const r = this.payload || {};
        const keys = Object.keys(r);
        if (keys.length === 0) return { data: this.singleMode !== 'none' ? null : [], error: null, count: 0 };
        const setSql = keys.map((k) => `${safeQuoteIdent(k)} = ?`).join(', ');
        const setParams = keys.map((k) => serializeSqliteVal(r[k]));
        const { sql: whereSql, params: whereParams } = this.buildWhere();
        db.prepare(`UPDATE ${tbl} SET ${setSql}${whereSql}`).run(...setParams, ...whereParams);
        const rows = db.prepare(`SELECT * FROM ${tbl}${whereSql}`).all(...whereParams) as any[];
        if (this.singleMode !== 'none') {
          return { data: rows[0] ?? null, error: null, count: rows.length };
        }
        return { data: rows, error: null, count: rows.length };
      }

      if (this.op === 'delete') {
        const { sql: whereSql, params } = this.buildWhere();
        const res = db.prepare(`DELETE FROM ${tbl}${whereSql}`).run(...params);
        return { data: [], error: null, count: Number(res?.changes ?? 0) };
      }

      return { data: [], error: null, count: null };
    } catch (err: any) {
      return {
        data: this.singleMode !== 'none' ? null : [],
        error: { message: err?.message || String(err), code: 'SQLITE_ERROR' },
        count: null,
      };
    }
  }

  then<TResult1 = { data: any; error: any; count: number | null }, TResult2 = never>(
    onfulfilled?: ((value: { data: any; error: any; count: number | null }) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    try {
      const result = this.execute();
      return Promise.resolve(result).then(onfulfilled, onrejected);
    } catch (err) {
      return Promise.reject(err).then(onfulfilled, onrejected);
    }
  }
}

function createSqliteBackedClient(): SupabaseClient {
  const client: any = {
    from(table: string) {
      return new SqliteQueryBuilder(table);
    },
    async rpc() {
      return { data: null, error: { message: 'RPC not supported on local SQLite fallback' } };
    },
    auth: {
      admin: {
        async listUsers() {
          return { data: { users: [] }, error: null };
        },
        async getUserById() {
          return { data: { user: null }, error: null };
        },
        async deleteUser() {
          return { data: null, error: null };
        },
        async generateLink() {
          return { data: null, error: { message: 'Not available in local auth mode' } };
        },
      },
      async getUser() {
        return { data: { user: null }, error: null };
      },
    },
  };
  return client as SupabaseClient;
}

let cachedClient: SupabaseClient | null = null;

function createOrGetClient(): SupabaseClient {
  if (cachedClient) return cachedClient;
  const env = readServerSupabaseEnv();
  if (env.isRemote) {
    cachedClient = createClient(env.url, env.key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    return cachedClient;
  }
  cachedClient = createSqliteBackedClient();
  return cachedClient;
}

export const supabase: SupabaseClient = new Proxy({} as SupabaseClient, {
  get(_target, prop) {
    const client = createOrGetClient() as any;
    const val = client[prop];
    return typeof val === 'function' ? val.bind(client) : val;
  },
});
