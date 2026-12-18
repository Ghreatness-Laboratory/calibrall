import { createClient, type SupabaseClient } from '@supabase/supabase-js';

declare global {
  var __calibrallLocalSqliteDb: any;
  var __calibrallLocalTableCols: Map<string, Set<string>> | undefined;
}

export function isProductionRuntime(): boolean {
  return process.env.VERCEL === '1' || process.env.VERCEL_ENV === 'production';
}

function resolveSupabaseCredentials(): { url: string; anonKey: string; isConfigured: boolean } {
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
  const isConfigured = Boolean(
    url &&
      url.startsWith('https://') &&
      !url.includes('your-project-id') &&
      anonKey &&
      !anonKey.includes('your-anon-key')
  );
  return { url, anonKey, isConfigured };
}

export interface PersistenceBackendInfo {
  backend: 'supabase_postgres' | 'local_sqlite' | 'misconfigured';
  isRemoteSupabase: boolean;
  localSqliteAllowed: boolean;
  message: string;
}

export function persistenceBackendInfo(): PersistenceBackendInfo {
  const { isConfigured } = resolveSupabaseCredentials();
  if (isConfigured) {
    return {
      backend: 'supabase_postgres',
      isRemoteSupabase: true,
      localSqliteAllowed: false,
      message: 'Connected to remote Supabase PostgreSQL persistence.',
    };
  }
  if (!isProductionRuntime()) {
    return {
      backend: 'local_sqlite',
      isRemoteSupabase: false,
      localSqliteAllowed: true,
      message: 'Using local SQLite database at data/supabase.db.',
    };
  }
  return {
    backend: 'misconfigured',
    isRemoteSupabase: false,
    localSqliteAllowed: false,
    message:
      'Production persistence is misconfigured: SUPABASE_URL and SUPABASE_ANON_KEY must be set.',
  };
}

export function assertPersistenceConfigured(): void {
  const info = persistenceBackendInfo();
  if (info.backend === 'misconfigured') {
    throw new Error(info.message);
  }
}

function getNodeRequire(): ((id: string) => any) | null {
  try {
    return Function('return typeof require !== "undefined" ? require : null')() as
      | ((id: string) => any)
      | null;
  } catch {
    return null;
  }
}

export function getLocalDatabase(): any {
  if (typeof window !== 'undefined' || isProductionRuntime()) {
    return null;
  }
  if (globalThis.__calibrallLocalSqliteDb) {
    return globalThis.__calibrallLocalSqliteDb;
  }
  try {
    const nodeRequire = getNodeRequire();
    if (!nodeRequire) return null;
    const fs = nodeRequire('node:fs');
    const path = nodeRequire('node:path');
    const { DatabaseSync } = nodeRequire('node:sqlite');
    const dbDir = path.join(process.cwd(), 'data');
    if (!fs.existsSync(dbDir)) {
      fs.mkdirSync(dbDir, { recursive: true });
    }
    const dbPath = path.join(dbDir, 'supabase.db');
    const db = new DatabaseSync(dbPath);
    try {
      db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
    } catch {
      // ignore pragma failure if read-only
    }
    globalThis.__calibrallLocalSqliteDb = db;
    return db;
  } catch {
    return null;
  }
}

function sanitizeIdentifier(name: string): string {
  return String(name || '').replace(/[^a-zA-Z0-9_]/g, '');
}

function toSqlValue(val: unknown): any {
  if (val === undefined || val === null) return null;
  if (typeof val === 'boolean') return val ? 1 : 0;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  if (typeof val === 'bigint' || typeof val === 'string') return val;
  if (val instanceof Uint8Array) return val;
  return JSON.stringify(val);
}

function splitTopLevelCommas(expr: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i];
    if (ch === '(') depth++;
    else if (ch === ')' && depth > 0) depth--;
    else if (ch === ',' && depth === 0) {
      parts.push(expr.slice(start, i).trim());
      start = i + 1;
    }
  }
  const tail = expr.slice(start).trim();
  if (tail) parts.push(tail);
  return parts;
}

function parseOrToken(token: string): { sql: string; params: any[] } | null {
  const trimmed = token.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('and(') && trimmed.endsWith(')')) {
    const inner = trimmed.slice(4, -1);
    const subParts = splitTopLevelCommas(inner).map(parseOrToken).filter(Boolean) as Array<{
      sql: string;
      params: any[];
    }>;
    if (subParts.length === 0) return null;
    return {
      sql: `(${subParts.map((s) => s.sql).join(' AND ')})`,
      params: subParts.flatMap((s) => s.params),
    };
  }
  if (trimmed.startsWith('or(') && trimmed.endsWith(')')) {
    const inner = trimmed.slice(3, -1);
    const subParts = splitTopLevelCommas(inner).map(parseOrToken).filter(Boolean) as Array<{
      sql: string;
      params: any[];
    }>;
    if (subParts.length === 0) return null;
    return {
      sql: `(${subParts.map((s) => s.sql).join(' OR ')})`,
      params: subParts.flatMap((s) => s.params),
    };
  }

  const firstDot = trimmed.indexOf('.');
  if (firstDot <= 0) return null;
  const col = sanitizeIdentifier(trimmed.slice(0, firstDot));
  const rest = trimmed.slice(firstDot + 1);
  const secondDot = rest.indexOf('.');
  if (secondDot <= 0) return null;
  const op = rest.slice(0, secondDot).toLowerCase();
  const rawVal = rest.slice(secondDot + 1);
  if (!col) return null;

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
    case 'ilike':
    case 'like': {
      const pattern = rawVal.replace(/\*/g, '%');
      return { sql: `LOWER(${col}) LIKE LOWER(?)`, params: [pattern] };
    }
    case 'is': {
      const low = rawVal.toLowerCase();
      if (low === 'null') return { sql: `${col} IS NULL`, params: [] };
      if (low === 'true') return { sql: `${col} = 1`, params: [] };
      if (low === 'false') return { sql: `${col} = 0`, params: [] };
      return { sql: `${col} IS ?`, params: [rawVal] };
    }
    default:
      return null;
  }
}

function getTableColumns(db: any, table: string): Set<string> | null {
  if (!globalThis.__calibrallLocalTableCols) {
    globalThis.__calibrallLocalTableCols = new Map();
  }
  const cached = globalThis.__calibrallLocalTableCols.get(table);
  if (cached) return cached;
  try {
    const info = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    if (Array.isArray(info) && info.length > 0) {
      const cols = new Set(info.map((c) => c.name));
      globalThis.__calibrallLocalTableCols.set(table, cols);
      return cols;
    }
  } catch {
    // ignore
  }
  return null;
}

function createSqliteQueryBuilder(rawTable: string) {
  const table = sanitizeIdentifier(rawTable);
  const state: {
    action: 'select' | 'insert' | 'upsert' | 'update' | 'delete';
    selectCols: string;
    countExact: boolean;
    headOnly: boolean;
    payload: any;
    upsertConflict: string | null;
    ignoreDuplicates: boolean;
    wheres: Array<{ sql: string; params: any[] }>;
    orders: Array<{ col: string; ascending: boolean }>;
    limitVal: number | null;
    offsetVal: number | null;
    singleMode: 'none' | 'single' | 'maybeSingle';
    returnRows: boolean;
  } = {
    action: 'select',
    selectCols: '*',
    countExact: false,
    headOnly: false,
    payload: null,
    upsertConflict: null,
    ignoreDuplicates: false,
    wheres: [],
    orders: [],
    limitVal: null,
    offsetVal: null,
    singleMode: 'none',
    returnRows: false,
  };

  const execute = (): { data: any; error: any; count?: number | null } => {
    const db = getLocalDatabase();
    if (!db) {
      return {
        data: null,
        error: { message: 'Local SQLite database is unavailable.' },
        count: null,
      };
    }

    try {
      const buildWhere = () => {
        if (state.wheres.length === 0) return { clause: '', params: [] as any[] };
        return {
          clause: `WHERE ${state.wheres.map((w) => w.sql).join(' AND ')}`,
          params: state.wheres.flatMap((w) => w.params),
        };
      };

      const buildSelectClause = () => {
        const raw = (state.selectCols || '*').trim();
        if (raw === '*' || raw.toLowerCase() === 'count') return '*';
        const cols = raw
          .split(',')
          .map((c) => c.trim())
          .filter((c) => c && !c.includes('(') && !c.includes(':'))
          .map((c) => sanitizeIdentifier(c.split(/\s+/)[0]))
          .filter(Boolean);
        return cols.length > 0 ? cols.join(', ') : '*';
      };

      if (state.action === 'select') {
        const { clause, params } = buildWhere();
        let totalCount: number | null = null;
        if (state.countExact || state.headOnly || state.selectCols.trim().toLowerCase() === 'count') {
          const countRow = db
            .prepare(`SELECT COUNT(*) AS cnt FROM ${table} ${clause}`)
            .get(...params) as { cnt: number } | undefined;
          totalCount = Number(countRow?.cnt ?? 0);
        }

        if (state.headOnly) {
          return { data: null, error: null, count: totalCount };
        }

        const orderClause =
          state.orders.length > 0
            ? `ORDER BY ${state.orders.map((o) => `${o.col} ${o.ascending ? 'ASC' : 'DESC'}`).join(', ')}`
            : '';
        let limitClause = '';
        if (state.limitVal !== null && state.offsetVal !== null) {
          limitClause = `LIMIT ${state.limitVal} OFFSET ${state.offsetVal}`;
        } else if (state.limitVal !== null) {
          limitClause = `LIMIT ${state.limitVal}`;
        } else if (state.offsetVal !== null) {
          limitClause = `LIMIT -1 OFFSET ${state.offsetVal}`;
        }

        const cols = buildSelectClause();
        const sql = `SELECT ${cols} FROM ${table} ${clause} ${orderClause} ${limitClause}`;
        const rows = db.prepare(sql).all(...params) as any[];

        if (state.singleMode === 'single') {
          if (rows.length === 0) {
            return { data: null, error: { message: 'Row not found', code: 'PGRST116' }, count: totalCount };
          }
          return { data: rows[0], error: null, count: totalCount };
        }
        if (state.singleMode === 'maybeSingle') {
          return { data: rows[0] ?? null, error: null, count: totalCount };
        }
        return { data: rows, error: null, count: totalCount };
      }

      const tableCols = getTableColumns(db, table);

      if (state.action === 'insert' || state.action === 'upsert') {
        const items = Array.isArray(state.payload) ? state.payload : [state.payload];
        if (items.length === 0) {
          return { data: state.returnRows ? [] : null, error: null };
        }

        const insertedRows: any[] = [];
        for (const item of items) {
          if (!item || typeof item !== 'object') continue;
          const keys = Object.keys(item)
            .map((k) => sanitizeIdentifier(k))
            .filter((k) => k && (!tableCols || tableCols.has(k)));
          if (keys.length === 0) continue;

          const placeholders = keys.map(() => '?').join(', ');
          const values = keys.map((k) => toSqlValue(item[k]));

          let sql: string;
          if (state.action === 'upsert') {
            if (state.ignoreDuplicates) {
              sql = `INSERT OR IGNORE INTO ${table} (${keys.join(', ')}) VALUES (${placeholders})`;
            } else if (state.upsertConflict) {
              const conflictCols = state.upsertConflict
                .split(',')
                .map((c) => sanitizeIdentifier(c.trim()))
                .filter(Boolean);
              const conflictSet = new Set(conflictCols);
              const updateCols = keys.filter((k) => !conflictSet.has(k));
              if (conflictCols.length > 0 && updateCols.length > 0) {
                const updates = updateCols.map((k) => `${k} = excluded.${k}`).join(', ');
                sql = `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${placeholders}) ON CONFLICT(${conflictCols.join(', ')}) DO UPDATE SET ${updates}`;
              } else {
                sql = `INSERT OR REPLACE INTO ${table} (${keys.join(', ')}) VALUES (${placeholders})`;
              }
            } else {
              sql = `INSERT OR REPLACE INTO ${table} (${keys.join(', ')}) VALUES (${placeholders})`;
            }
          } else {
            sql = `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${placeholders})`;
          }

          if (state.returnRows) {
            try {
              const row = db.prepare(`${sql} RETURNING *`).get(...values);
              if (row) insertedRows.push(row);
            } catch {
              db.prepare(sql).run(...values);
              insertedRows.push(item);
            }
          } else {
            db.prepare(sql).run(...values);
          }
        }

        if (state.singleMode === 'single') {
          return { data: insertedRows[0] ?? items[0] ?? null, error: null };
        }
        if (state.singleMode === 'maybeSingle') {
          return { data: insertedRows[0] ?? null, error: null };
        }
        return { data: state.returnRows ? insertedRows : null, error: null };
      }

      if (state.action === 'update') {
        const obj = state.payload && typeof state.payload === 'object' ? state.payload : {};
        const keys = Object.keys(obj)
          .map((k) => sanitizeIdentifier(k))
          .filter((k) => k && (!tableCols || tableCols.has(k)));
        if (keys.length === 0) {
          return { data: state.returnRows ? [] : null, error: null };
        }
        const setClause = keys.map((k) => `${k} = ?`).join(', ');
        const setParams = keys.map((k) => toSqlValue(obj[k]));
        const { clause, params } = buildWhere();

        if (state.returnRows) {
          try {
            const rows = db
              .prepare(`UPDATE ${table} SET ${setClause} ${clause} RETURNING *`)
              .all(...setParams, ...params);
            if (state.singleMode === 'single') {
              return rows.length > 0
                ? { data: rows[0], error: null }
                : { data: null, error: { message: 'Row not found', code: 'PGRST116' } };
            }
            if (state.singleMode === 'maybeSingle') {
              return { data: rows[0] ?? null, error: null };
            }
            return { data: rows, error: null };
          } catch {
            db.prepare(`UPDATE ${table} SET ${setClause} ${clause}`).run(...setParams, ...params);
            const rows = db.prepare(`SELECT * FROM ${table} ${clause}`).all(...params);
            if (state.singleMode === 'single') return { data: rows[0] ?? null, error: null };
            if (state.singleMode === 'maybeSingle') return { data: rows[0] ?? null, error: null };
            return { data: rows, error: null };
          }
        }

        db.prepare(`UPDATE ${table} SET ${setClause} ${clause}`).run(...setParams, ...params);
        return { data: null, error: null };
      }

      if (state.action === 'delete') {
        const { clause, params } = buildWhere();
        db.prepare(`DELETE FROM ${table} ${clause}`).run(...params);
        return { data: null, error: null };
      }

      return { data: null, error: null };
    } catch (err: any) {
      return {
        data: null,
        error: { message: err?.message || 'Local SQLite query error' },
        count: null,
      };
    }
  };

  const builder: any = {
    select(cols = '*', opts?: { count?: 'exact' | 'planned' | 'estimated'; head?: boolean }) {
      if (state.action === 'select') {
        state.selectCols = cols;
        if (opts?.count === 'exact') state.countExact = true;
        if (opts?.head) state.headOnly = true;
      } else {
        state.returnRows = true;
        if (cols) state.selectCols = cols;
      }
      return builder;
    },
    insert(rows: any) {
      state.action = 'insert';
      state.payload = rows;
      return builder;
    },
    upsert(rows: any, opts?: { onConflict?: string; ignoreDuplicates?: boolean }) {
      state.action = 'upsert';
      state.payload = rows;
      state.upsertConflict = opts?.onConflict ?? null;
      state.ignoreDuplicates = Boolean(opts?.ignoreDuplicates);
      return builder;
    },
    update(values: Record<string, any>) {
      state.action = 'update';
      state.payload = values;
      return builder;
    },
    delete() {
      state.action = 'delete';
      return builder;
    },
    eq(col: string, val: any) {
      const c = sanitizeIdentifier(col);
      if (c) state.wheres.push({ sql: `${c} = ?`, params: [toSqlValue(val)] });
      return builder;
    },
    neq(col: string, val: any) {
      const c = sanitizeIdentifier(col);
      if (c) state.wheres.push({ sql: `${c} != ?`, params: [toSqlValue(val)] });
      return builder;
    },
    gt(col: string, val: any) {
      const c = sanitizeIdentifier(col);
      if (c) state.wheres.push({ sql: `${c} > ?`, params: [toSqlValue(val)] });
      return builder;
    },
    gte(col: string, val: any) {
      const c = sanitizeIdentifier(col);
      if (c) state.wheres.push({ sql: `${c} >= ?`, params: [toSqlValue(val)] });
      return builder;
    },
    lt(col: string, val: any) {
      const c = sanitizeIdentifier(col);
      if (c) state.wheres.push({ sql: `${c} < ?`, params: [toSqlValue(val)] });
      return builder;
    },
    lte(col: string, val: any) {
      const c = sanitizeIdentifier(col);
      if (c) state.wheres.push({ sql: `${c} <= ?`, params: [toSqlValue(val)] });
      return builder;
    },
    in(col: string, vals: any[]) {
      const c = sanitizeIdentifier(col);
      if (!c) return builder;
      if (!Array.isArray(vals) || vals.length === 0) {
        state.wheres.push({ sql: '1 = 0', params: [] });
        return builder;
      }
      const placeholders = vals.map(() => '?').join(', ');
      state.wheres.push({ sql: `${c} IN (${placeholders})`, params: vals.map(toSqlValue) });
      return builder;
    },
    is(col: string, val: any) {
      const c = sanitizeIdentifier(col);
      if (!c) return builder;
      if (val === null) state.wheres.push({ sql: `${c} IS NULL`, params: [] });
      else if (val === true) state.wheres.push({ sql: `${c} = 1`, params: [] });
      else if (val === false) state.wheres.push({ sql: `${c} = 0`, params: [] });
      else state.wheres.push({ sql: `${c} IS ?`, params: [toSqlValue(val)] });
      return builder;
    },
    not(col: string, op: string, val: any) {
      const c = sanitizeIdentifier(col);
      if (!c) return builder;
      const lowerOp = String(op || '').toLowerCase();
      if (lowerOp === 'is' && val === null) {
        state.wheres.push({ sql: `${c} IS NOT NULL`, params: [] });
      } else if (lowerOp === 'eq') {
        state.wheres.push({ sql: `${c} != ?`, params: [toSqlValue(val)] });
      } else if (lowerOp === 'in' && Array.isArray(val) && val.length > 0) {
        const placeholders = val.map(() => '?').join(', ');
        state.wheres.push({ sql: `${c} NOT IN (${placeholders})`, params: val.map(toSqlValue) });
      }
      return builder;
    },
    ilike(col: string, pattern: string) {
      const c = sanitizeIdentifier(col);
      if (c) state.wheres.push({ sql: `LOWER(${c}) LIKE LOWER(?)`, params: [String(pattern)] });
      return builder;
    },
    like(col: string, pattern: string) {
      const c = sanitizeIdentifier(col);
      if (c) state.wheres.push({ sql: `${c} LIKE ?`, params: [String(pattern)] });
      return builder;
    },
    or(expr: string) {
      const parts = splitTopLevelCommas(expr).map(parseOrToken).filter(Boolean) as Array<{
        sql: string;
        params: any[];
      }>;
      if (parts.length > 0) {
        state.wheres.push({
          sql: `(${parts.map((p) => p.sql).join(' OR ')})`,
          params: parts.flatMap((p) => p.params),
        });
      }
      return builder;
    },
    order(col: string, opts?: { ascending?: boolean }) {
      const c = sanitizeIdentifier(col);
      if (c) state.orders.push({ col: c, ascending: opts?.ascending !== false });
      return builder;
    },
    limit(n: number) {
      if (Number.isFinite(n) && n >= 0) state.limitVal = Math.floor(n);
      return builder;
    },
    range(from: number, to: number) {
      const f = Math.max(0, Math.floor(from));
      const t = Math.max(f, Math.floor(to));
      state.offsetVal = f;
      state.limitVal = t - f + 1;
      return builder;
    },
    single() {
      state.singleMode = 'single';
      return builder;
    },
    maybeSingle() {
      state.singleMode = 'maybeSingle';
      return builder;
    },
    then(onFulfilled: (val: any) => any, onRejected?: (err: any) => any) {
      return Promise.resolve().then(() => execute()).then(onFulfilled, onRejected);
    },
  };

  return builder;
}

const localSupabaseShim: any = {
  from(table: string) {
    return createSqliteQueryBuilder(table);
  },
  async rpc() {
    return { data: null, error: { message: 'RPC not supported in local SQLite adapter' } };
  },
  storage: {
    from() {
      return {
        getPublicUrl(key: string) {
          return { data: { publicUrl: key } };
        },
        async list() {
          return { data: [], error: null };
        },
      };
    },
  },
};

const creds = resolveSupabaseCredentials();
const backend = persistenceBackendInfo();

export const isSupabaseConfigured: boolean =
  creds.isConfigured || backend.backend === 'local_sqlite';

export const supabase: any = creds.isConfigured
  ? createClient<any>(creds.url, creds.anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
  : backend.backend === 'local_sqlite'
  ? (localSupabaseShim as unknown as SupabaseClient<any>)
  : null;
