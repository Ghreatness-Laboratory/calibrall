import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export type PersistenceBackendKind = 'supabase_postgres' | 'local_sqlite' | 'misconfigured';

export interface PersistenceBackendInfo {
  backend: PersistenceBackendKind;
  isRemoteSupabase: boolean;
  localSqliteAllowed: boolean;
  message: string;
}

export function isProductionRuntime(): boolean {
  return process.env.VERCEL === '1' || process.env.VERCEL_ENV === 'production';
}

function getSupabaseEnv() {
  const url = (
    process.env.SUPABASE_URL?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ||
    ''
  );
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';
  const anonKey = (
    process.env.SUPABASE_ANON_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    ''
  );
  const key = typeof window === 'undefined' ? serviceKey || anonKey : anonKey;
  const hasValidUrl = Boolean(
    url && (url.startsWith('https://') || url.startsWith('http://')) && !url.includes('your-project-id')
  );
  return { url, key, hasValidUrl };
}

export function persistenceBackendInfo(): PersistenceBackendInfo {
  const { hasValidUrl, key } = getSupabaseEnv();
  if (hasValidUrl && key) {
    return {
      backend: 'supabase_postgres',
      isRemoteSupabase: true,
      localSqliteAllowed: false,
      message: 'Connected to remote Supabase PostgreSQL backend.',
    };
  }
  if (!isProductionRuntime()) {
    return {
      backend: 'local_sqlite',
      isRemoteSupabase: false,
      localSqliteAllowed: true,
      message: 'Using local SQLite fallback database at data/supabase.db.',
    };
  }
  return {
    backend: 'misconfigured',
    isRemoteSupabase: false,
    localSqliteAllowed: false,
    message:
      'Supabase environment variables (SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY / ANON_KEY) are required in production.',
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
    const getBuiltin = (process as unknown as { getBuiltinModule?: (id: string) => any }).getBuiltinModule;
    if (typeof getBuiltin !== 'function') return null;
    const sqliteMod = getBuiltin('node:sqlite');
    const pathMod = getBuiltin('node:path');
    if (!sqliteMod?.DatabaseSync || !pathMod?.resolve) return null;
    const dbPath = pathMod.resolve(process.cwd(), 'data', 'supabase.db');
    cachedLocalDb = new sqliteMod.DatabaseSync(dbPath);
    try {
      cachedLocalDb.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
    } catch {
      // Ignore pragma warnings on read-only mounts
    }
    return cachedLocalDb;
  } catch (err) {
    console.warn('[calibrall] Failed to open local SQLite database:', err);
    return null;
  }
}

// ---------- Local SQLite PostgREST-compatible Query Builder ----------

type SqlValue = string | number | bigint | Uint8Array | null;

function toSqlParam(val: unknown): SqlValue {
  if (val === undefined || val === null) return null;
  if (typeof val === 'boolean') return val ? 1 : 0;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  if (typeof val === 'bigint' || val instanceof Uint8Array) return val;
  if (typeof val === 'string') return val;
  if (val instanceof Date) return val.toISOString();
  try {
    return JSON.stringify(val);
  } catch {
    return String(val);
  }
}

function quoteIdent(ident: string): string {
  const cleaned = ident.replace(/[^A-Za-z0-9_]/g, '');
  return `"${cleaned}"`;
}

function splitTopLevelComma(input: string): string[] {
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

function parseFilterAtom(expr: string): { sql: string; params: SqlValue[] } {
  const trimmed = expr.trim();
  if (trimmed.startsWith('and(') && trimmed.endsWith(')')) {
    const inner = splitTopLevelComma(trimmed.slice(4, -1));
    const sub = inner.map(parseFilterAtom);
    return {
      sql: `(${sub.map((s) => s.sql).join(' AND ')})`,
      params: sub.flatMap((s) => s.params),
    };
  }
  if (trimmed.startsWith('or(') && trimmed.endsWith(')')) {
    const inner = splitTopLevelComma(trimmed.slice(3, -1));
    const sub = inner.map(parseFilterAtom);
    return {
      sql: `(${sub.map((s) => s.sql).join(' OR ')})`,
      params: sub.flatMap((s) => s.params),
    };
  }

  // Handle column.not.op.val (e.g. tier_expires_at.not.is.null)
  const dotIdx = trimmed.indexOf('.');
  if (dotIdx === -1) return { sql: '1=1', params: [] };
  const col = quoteIdent(trimmed.slice(0, dotIdx));
  let rest = trimmed.slice(dotIdx + 1);
  let negated = false;
  if (rest.startsWith('not.')) {
    negated = true;
    rest = rest.slice(4);
  }

  const opDot = rest.indexOf('.');
  if (opDot === -1) return { sql: '1=1', params: [] };
  const op = rest.slice(0, opDot).toLowerCase();
  const rawVal = rest.slice(opDot + 1);

  const wrapNeg = (sql: string, params: SqlValue[]) =>
    negated ? { sql: `NOT (${sql})`, params } : { sql, params };

  switch (op) {
    case 'is': {
      const lower = rawVal.toLowerCase();
      if (lower === 'null') return wrapNeg(`${col} IS NULL`, []);
      if (lower === 'true') return wrapNeg(`${col} = 1`, []);
      if (lower === 'false') return wrapNeg(`${col} = 0`, []);
      return wrapNeg(`${col} IS ?`, [rawVal]);
    }
    case 'eq':
      return wrapNeg(`${col} = ?`, [toSqlParam(rawVal)]);
    case 'neq':
      return wrapNeg(`${col} != ?`, [toSqlParam(rawVal)]);
    case 'gt':
      return wrapNeg(`${col} > ?`, [toSqlParam(rawVal)]);
    case 'gte':
      return wrapNeg(`${col} >= ?`, [toSqlParam(rawVal)]);
    case 'lt':
      return wrapNeg(`${col} < ?`, [toSqlParam(rawVal)]);
    case 'lte':
      return wrapNeg(`${col} <= ?`, [toSqlParam(rawVal)]);
    case 'like':
      return wrapNeg(`${col} LIKE ?`, [rawVal.replace(/\*/g, '%')]);
    case 'ilike':
      return wrapNeg(`LOWER(${col}) LIKE LOWER(?)`, [rawVal.replace(/\*/g, '%')]);
    case 'in': {
      let inner = rawVal.trim();
      if (inner.startsWith('(') && inner.endsWith(')')) {
        inner = inner.slice(1, -1);
      }
      const items = splitTopLevelComma(inner).map((item) =>
        item.replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, '$1')
      );
      if (items.length === 0) return wrapNeg('1=0', []);
      return wrapNeg(`${col} IN (${items.map(() => '?').join(', ')})`, items);
    }
    default:
      return { sql: '1=1', params: [] };
  }
}

const tableColumnsCache = new Map<string, Set<string>>();

function getTableColumns(db: any, table: string): Set<string> {
  const cached = tableColumnsCache.get(table);
  if (cached) return cached;
  try {
    const info = db.prepare(`PRAGMA table_info(${quoteIdent(table)})`).all() as { name: string }[];
    const set = new Set(info.map((r) => r.name));
    tableColumnsCache.set(table, set);
    return set;
  } catch {
    return new Set();
  }
}

interface QueryClause {
  sql: string;
  params: SqlValue[];
}

class LocalSqliteQueryBuilder implements PromiseLike<{ data: any; error: any; count?: number | null }> {
  private table: string;
  private action: 'select' | 'insert' | 'upsert' | 'update' | 'delete' = 'select';
  private selectCols = '*';
  private wantCount = false;
  private headOnly = false;
  private payloadRows: Record<string, any>[] = [];
  private updatePatch: Record<string, any> | null = null;
  private conflictCols: string[] = [];
  private ignoreDuplicates = false;
  private returning = false;
  private wheres: QueryClause[] = [];
  private orders: { col: string; ascending: boolean }[] = [];
  private limitNum: number | null = null;
  private offsetNum: number | null = null;
  private expectSingle = false;
  private expectMaybeSingle = false;

  constructor(table: string) {
    this.table = table;
  }

  select(columns = '*', options?: { count?: 'exact' | 'planned' | 'estimated'; head?: boolean }) {
    if (this.action === 'select') {
      this.selectCols = columns;
    } else {
      this.returning = true;
      this.selectCols = columns;
    }
    if (options?.count) this.wantCount = true;
    if (options?.head) this.headOnly = true;
    return this;
  }

  insert(rows: Record<string, any> | Record<string, any>[]) {
    this.action = 'insert';
    this.payloadRows = Array.isArray(rows) ? rows : [rows];
    return this;
  }

  upsert(
    rows: Record<string, any> | Record<string, any>[],
    options?: { onConflict?: string; ignoreDuplicates?: boolean }
  ) {
    this.action = 'upsert';
    this.payloadRows = Array.isArray(rows) ? rows : [rows];
    this.conflictCols = (options?.onConflict || 'id')
      .split(',')
      .map((c) => c.trim())
      .filter(Boolean);
    this.ignoreDuplicates = Boolean(options?.ignoreDuplicates);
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

  eq(col: string, val: unknown) {
    if (val === null) return this.is(col, null);
    this.wheres.push({ sql: `${quoteIdent(col)} = ?`, params: [toSqlParam(val)] });
    return this;
  }

  neq(col: string, val: unknown) {
    if (val === null) return this.not(col, 'is', null);
    this.wheres.push({ sql: `${quoteIdent(col)} != ?`, params: [toSqlParam(val)] });
    return this;
  }

  gt(col: string, val: unknown) {
    this.wheres.push({ sql: `${quoteIdent(col)} > ?`, params: [toSqlParam(val)] });
    return this;
  }

  gte(col: string, val: unknown) {
    this.wheres.push({ sql: `${quoteIdent(col)} >= ?`, params: [toSqlParam(val)] });
    return this;
  }

  lt(col: string, val: unknown) {
    this.wheres.push({ sql: `${quoteIdent(col)} < ?`, params: [toSqlParam(val)] });
    return this;
  }

  lte(col: string, val: unknown) {
    this.wheres.push({ sql: `${quoteIdent(col)} <= ?`, params: [toSqlParam(val)] });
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

  is(col: string, val: null | boolean) {
    if (val === null) {
      this.wheres.push({ sql: `${quoteIdent(col)} IS NULL`, params: [] });
    } else {
      this.wheres.push({ sql: `${quoteIdent(col)} = ?`, params: [val ? 1 : 0] });
    }
    return this;
  }

  not(col: string, op: string, val: unknown) {
    const q = quoteIdent(col);
    const lowOp = op.toLowerCase();
    if (lowOp === 'is' && val === null) {
      this.wheres.push({ sql: `${q} IS NOT NULL`, params: [] });
    } else if (lowOp === 'eq') {
      this.wheres.push({ sql: `${q} != ?`, params: [toSqlParam(val)] });
    } else if (lowOp === 'in' && Array.isArray(val)) {
      if (val.length > 0) {
        this.wheres.push({
          sql: `${q} NOT IN (${val.map(() => '?').join(', ')})`,
          params: val.map(toSqlParam),
        });
      }
    } else {
      const parsed = parseFilterAtom(`${col}.not.${op}.${String(val)}`);
      this.wheres.push(parsed);
    }
    return this;
  }

  in(col: string, values: unknown[]) {
    if (!Array.isArray(values) || values.length === 0) {
      this.wheres.push({ sql: '1=0', params: [] });
      return this;
    }
    this.wheres.push({
      sql: `${quoteIdent(col)} IN (${values.map(() => '?').join(', ')})`,
      params: values.map(toSqlParam),
    });
    return this;
  }

  or(filters: string) {
    const parts = splitTopLevelComma(filters);
    if (parts.length === 0) return this;
    const parsed = parts.map(parseFilterAtom);
    this.wheres.push({
      sql: `(${parsed.map((p) => p.sql).join(' OR ')})`,
      params: parsed.flatMap((p) => p.params),
    });
    return this;
  }

  order(col: string, opts?: { ascending?: boolean; nullsFirst?: boolean }) {
    this.orders.push({ col, ascending: opts?.ascending !== false });
    return this;
  }

  limit(n: number) {
    this.limitNum = Math.max(0, Math.floor(n));
    return this;
  }

  range(from: number, to: number) {
    const start = Math.max(0, Math.floor(from));
    const end = Math.max(start, Math.floor(to));
    this.offsetNum = start;
    this.limitNum = end - start + 1;
    return this;
  }

  single() {
    this.expectSingle = true;
    this.limitNum = 1;
    return this;
  }

  maybeSingle() {
    this.expectMaybeSingle = true;
    this.limitNum = 1;
    return this;
  }

  private buildSelectList(validCols: Set<string>): string {
    const raw = this.selectCols.trim();
    if (!raw || raw === '*') return '*';
    const cols = raw
      .split(',')
      .map((s) => s.trim().split(':')[0].split('(')[0].trim())
      .filter((c) => c === '*' || validCols.size === 0 || validCols.has(c));
    if (cols.length === 0 || cols.includes('*')) return '*';
    return cols.map(quoteIdent).join(', ');
  }

  private buildWhereClause(): { clause: string; params: SqlValue[] } {
    if (this.wheres.length === 0) return { clause: '', params: [] };
    return {
      clause: ` WHERE ${this.wheres.map((w) => w.sql).join(' AND ')}`,
      params: this.wheres.flatMap((w) => w.params),
    };
  }

  private execute(): { data: any; error: any; count?: number | null } {
    const db = getLocalDatabase();
    if (!db) {
      return { data: null, error: { message: 'Local SQLite database is unavailable.' }, count: null };
    }

    const qTable = quoteIdent(this.table);
    const validCols = getTableColumns(db, this.table);

    try {
      if (this.action === 'select') {
        const { clause, params } = this.buildWhereClause();
        let totalCount: number | null = null;
        if (this.wantCount) {
          const cntRow = db
            .prepare(`SELECT COUNT(*) AS cnt FROM ${qTable}${clause}`)
            .get(...params) as { cnt: number } | undefined;
          totalCount = cntRow ? Number(cntRow.cnt) : 0;
        }
        if (this.headOnly) {
          return { data: null, error: null, count: totalCount };
        }

        const sel = this.buildSelectList(validCols);
        let sql = `SELECT ${sel} FROM ${qTable}${clause}`;
        if (this.orders.length > 0) {
          sql +=
            ' ORDER BY ' +
            this.orders
              .map((o) => `${quoteIdent(o.col)} ${o.ascending ? 'ASC' : 'DESC'}`)
              .join(', ');
        }
        if (this.limitNum !== null) {
          sql += ` LIMIT ${this.limitNum}`;
          if (this.offsetNum !== null) sql += ` OFFSET ${this.offsetNum}`;
        } else if (this.offsetNum !== null) {
          sql += ` LIMIT -1 OFFSET ${this.offsetNum}`;
        }

        const rows = db.prepare(sql).all(...params) as Record<string, any>[];
        if (this.expectSingle) {
          if (rows.length === 0) {
            return { data: null, error: { code: 'PGRST116', message: 'Row not found' }, count: totalCount };
          }
          return { data: rows[0], error: null, count: totalCount };
        }
        if (this.expectMaybeSingle) {
          return { data: rows[0] ?? null, error: null, count: totalCount };
        }
        return { data: rows, error: null, count: totalCount };
      }

      if (this.action === 'insert' || this.action === 'upsert') {
        const rows = this.payloadRows.filter((r) => r && typeof r === 'object');
        if (rows.length === 0) return { data: [], error: null };

        const insertedOrUpdated: Record<string, any>[] = [];
        db.exec('BEGIN');
        try {
          for (const rawRow of rows) {
            const entries = Object.entries(rawRow).filter(
              ([k]) => validCols.size === 0 || validCols.has(k)
            );
            if (entries.length === 0) continue;

            if (this.action === 'upsert') {
              const conflictKeys = this.conflictCols.filter(
                (k) => (validCols.size === 0 || validCols.has(k)) && rawRow[k] !== undefined
              );
              if (conflictKeys.length > 0) {
                const matchSql = `SELECT rowid AS _rid FROM ${qTable} WHERE ${conflictKeys
                  .map((k) => `${quoteIdent(k)} = ?`)
                  .join(' AND ')} LIMIT 1`;
                const existing = db
                  .prepare(matchSql)
                  .get(...conflictKeys.map((k) => toSqlParam(rawRow[k]))) as { _rid: number } | undefined;

                if (existing) {
                  if (!this.ignoreDuplicates) {
                    const updateEntries = entries.filter(([k]) => !conflictKeys.includes(k));
                    if (updateEntries.length > 0) {
                      const setSql = updateEntries.map(([k]) => `${quoteIdent(k)} = ?`).join(', ');
                      db.prepare(`UPDATE ${qTable} SET ${setSql} WHERE rowid = ?`).run(
                        ...updateEntries.map(([, v]) => toSqlParam(v)),
                        existing._rid
                      );
                    }
                  }
                  if (this.returning) {
                    const rowOut = db
                      .prepare(`SELECT * FROM ${qTable} WHERE rowid = ?`)
                      .get(existing._rid) as Record<string, any>;
                    if (rowOut) insertedOrUpdated.push(rowOut);
                  }
                  continue;
                }
              }
            }

            const colsSql = entries.map(([k]) => quoteIdent(k)).join(', ');
            const phSql = entries.map(() => '?').join(', ');
            const res = db
              .prepare(`INSERT INTO ${qTable} (${colsSql}) VALUES (${phSql})`)
              .run(...entries.map(([, v]) => toSqlParam(v)));

            if (this.returning) {
              const rowOut = db
                .prepare(`SELECT * FROM ${qTable} WHERE rowid = ?`)
                .get(res.lastInsertRowid) as Record<string, any>;
              if (rowOut) insertedOrUpdated.push(rowOut);
            }
          }
          db.exec('COMMIT');
        } catch (err) {
          try { db.exec('ROLLBACK'); } catch {}
          throw err;
        }

        if (this.returning) {
          if (this.expectSingle) return { data: insertedOrUpdated[0] ?? null, error: null };
          if (this.expectMaybeSingle) return { data: insertedOrUpdated[0] ?? null, error: null };
          return { data: insertedOrUpdated, error: null };
        }
        return { data: rows, error: null };
      }

      if (this.action === 'update') {
        const patch = this.updatePatch || {};
        const entries = Object.entries(patch).filter(
          ([k]) => validCols.size === 0 || validCols.has(k)
        );
        if (entries.length === 0) return { data: [], error: null };

        const { clause, params } = this.buildWhereClause();
        let affectedRows: Record<string, any>[] = [];
        if (this.returning) {
          const rids = db
            .prepare(`SELECT rowid AS _rid FROM ${qTable}${clause}`)
            .all(...params) as { _rid: number }[];
          const setSql = entries.map(([k]) => `${quoteIdent(k)} = ?`).join(', ');
          db.prepare(`UPDATE ${qTable} SET ${setSql}${clause}`).run(
            ...entries.map(([, v]) => toSqlParam(v)),
            ...params
          );
          if (rids.length > 0) {
            affectedRows = db
              .prepare(`SELECT * FROM ${qTable} WHERE rowid IN (${rids.map(() => '?').join(', ')})`)
              .all(...rids.map((r) => r._rid)) as Record<string, any>[];
          }
          if (this.expectSingle || this.expectMaybeSingle) {
            return { data: affectedRows[0] ?? null, error: null };
          }
          return { data: affectedRows, error: null };
        }

        const setSql = entries.map(([k]) => `${quoteIdent(k)} = ?`).join(', ');
        db.prepare(`UPDATE ${qTable} SET ${setSql}${clause}`).run(
          ...entries.map(([, v]) => toSqlParam(v)),
          ...params
        );
        return { data: null, error: null };
      }

      if (this.action === 'delete') {
        const { clause, params } = this.buildWhereClause();
        let deletedRows: Record<string, any>[] = [];
        if (this.returning) {
          deletedRows = db
            .prepare(`SELECT * FROM ${qTable}${clause}`)
            .all(...params) as Record<string, any>[];
        }
        db.prepare(`DELETE FROM ${qTable}${clause}`).run(...params);
        if (this.returning) {
          return { data: deletedRows, error: null };
        }
        return { data: null, error: null };
      }

      return { data: null, error: null };
    } catch (err: any) {
      return {
        data: null,
        error: { message: err?.message || String(err) },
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

function createLocalSqliteSupabaseClient(): SupabaseClient {
  const clientLike = {
    from(table: string) {
      return new LocalSqliteQueryBuilder(table);
    },
    async rpc(fnName: string, _args?: Record<string, any>) {
      return {
        data: null,
        error: { message: `Local SQLite fallback: RPC "${fnName}" is handled by store fallback.` },
      };
    },
  };
  return clientLike as unknown as SupabaseClient;
}

const backendInfo = persistenceBackendInfo();
const env = getSupabaseEnv();

export const isSupabaseConfigured: boolean = backendInfo.backend !== 'misconfigured';

let resolvedClient: SupabaseClient | null = null;
if (backendInfo.backend === 'supabase_postgres' && env.hasValidUrl && env.key) {
  resolvedClient = createClient(env.url, env.key, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
} else if (backendInfo.backend === 'local_sqlite' && typeof window === 'undefined') {
  resolvedClient = createLocalSqliteSupabaseClient();
}

export const supabase: SupabaseClient = resolvedClient as SupabaseClient;
