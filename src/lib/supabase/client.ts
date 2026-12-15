import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export interface PersistenceBackendInfo {
  backend: 'supabase_postgres' | 'local_sqlite' | 'misconfigured';
  isRemoteSupabase: boolean;
  localSqliteAllowed: boolean;
  isProduction: boolean;
  message?: string;
}

export function isProductionRuntime(): boolean {
  return (
    process.env.VERCEL === '1' ||
    process.env.VERCEL_ENV === 'production' ||
    process.env.ENVIRONMENT === 'production'
  );
}

function getSupabaseEnvConfig(): {
  url: string;
  serviceRoleKey: string;
  anonKey: string;
  key: string;
  isRemoteConfigured: boolean;
} {
  const url = (
    process.env.SUPABASE_URL?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ||
    ''
  );
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';
  const anonKey = (
    process.env.SUPABASE_ANON_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    ''
  );
  const key = serviceRoleKey || anonKey;
  const hasUrl = Boolean(url && url.startsWith('https://') && !url.includes('your-project-id'));
  return {
    url,
    serviceRoleKey,
    anonKey,
    key,
    isRemoteConfigured: Boolean(hasUrl && key),
  };
}

export function persistenceBackendInfo(): PersistenceBackendInfo {
  const { isRemoteConfigured } = getSupabaseEnvConfig();
  const isProd = isProductionRuntime();
  const localSqliteAllowed = !isProd && typeof window === 'undefined';

  if (isRemoteConfigured) {
    return {
      backend: 'supabase_postgres',
      isRemoteSupabase: true,
      localSqliteAllowed,
      isProduction: isProd,
    };
  }

  if (localSqliteAllowed) {
    return {
      backend: 'local_sqlite',
      isRemoteSupabase: false,
      localSqliteAllowed: true,
      isProduction: isProd,
    };
  }

  return {
    backend: 'misconfigured',
    isRemoteSupabase: false,
    localSqliteAllowed: false,
    isProduction: isProd,
    message:
      'Production database is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.',
  };
}

export function assertPersistenceConfigured(): void {
  const info = persistenceBackendInfo();
  if (info.backend === 'misconfigured') {
    throw new Error(info.message || 'Persistence backend is misconfigured.');
  }
}

const globalForDb = globalThis as typeof globalThis & {
  __calibrallLocalDb?: any;
  __calibrallRemoteSupabase?: SupabaseClient;
};

export function getLocalDatabase(): any | null {
  if (typeof window !== 'undefined') return null;
  if (isProductionRuntime()) return null;

  if (globalForDb.__calibrallLocalDb) {
    return globalForDb.__calibrallLocalDb;
  }

  try {
    const req = eval('require') as NodeRequire;
    const sqlite = req('node:sqlite');
    const fs = req('node:fs');
    const path = req('node:path');
    const dbPath = path.join(process.cwd(), 'data', 'supabase.db');
    if (!fs.existsSync(path.dirname(dbPath))) {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    const db = new sqlite.DatabaseSync(dbPath);
    try {
      db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
    } catch {
      // Ignore pragma errors in read-only environments
    }
    globalForDb.__calibrallLocalDb = db;
    return db;
  } catch (err) {
    console.warn('[LocalDatabase] Failed to open SQLite database:', err);
    return null;
  }
}

// ============================================================================
// SQLite QueryBuilder implementing Supabase PostgREST client API for local mode
// ============================================================================

interface QueryResult<T = any> {
  data: T;
  error: { message: string; code?: string } | null;
  count?: number | null;
}

function safeIdent(ident: string): string {
  const cleaned = ident.trim().replace(/^"+|"+$/g, '');
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(cleaned)) {
    throw new Error(`Invalid SQL identifier: ${ident}`);
  }
  return `"${cleaned}"`;
}

function toSqlParam(val: unknown): string | number | null {
  if (val === undefined || val === null) return null;
  if (typeof val === 'boolean') return val ? 1 : 0;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  if (val instanceof Date) return val.toISOString();
  if (typeof val === 'object') return JSON.stringify(val);
  return String(val);
}

function splitTopLevelCommas(expr: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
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

function parsePostgrestScalar(raw: string): string | number | null {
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

function compilePostgrestToken(
  token: string,
  params: Array<string | number | null>
): string {
  const t = token.trim();
  if (t.startsWith('and(') && t.endsWith(')')) {
    const inner = splitTopLevelCommas(t.slice(4, -1));
    const compiled = inner.map((sub) => compilePostgrestToken(sub, params)).filter(Boolean);
    return compiled.length > 0 ? `(${compiled.join(' AND ')})` : '1=1';
  }
  if (t.startsWith('or(') && t.endsWith(')')) {
    const inner = splitTopLevelCommas(t.slice(3, -1));
    const compiled = inner.map((sub) => compilePostgrestToken(sub, params)).filter(Boolean);
    return compiled.length > 0 ? `(${compiled.join(' OR ')})` : '1=1';
  }

  const firstDot = t.indexOf('.');
  if (firstDot <= 0) return '1=1';
  const col = safeIdent(t.slice(0, firstDot));
  const rest = t.slice(firstDot + 1);
  const secondDot = rest.indexOf('.');
  if (secondDot <= 0) return '1=1';
  const op = rest.slice(0, secondDot).toLowerCase();
  const rawVal = rest.slice(secondDot + 1);

  if (op === 'eq') {
    const v = parsePostgrestScalar(rawVal);
    if (v === null) return `${col} IS NULL`;
    params.push(v);
    return `${col} = ?`;
  }
  if (op === 'neq') {
    const v = parsePostgrestScalar(rawVal);
    if (v === null) return `${col} IS NOT NULL`;
    params.push(v);
    return `${col} != ?`;
  }
  if (op === 'gt') {
    params.push(parsePostgrestScalar(rawVal));
    return `${col} > ?`;
  }
  if (op === 'gte') {
    params.push(parsePostgrestScalar(rawVal));
    return `${col} >= ?`;
  }
  if (op === 'lt') {
    params.push(parsePostgrestScalar(rawVal));
    return `${col} < ?`;
  }
  if (op === 'lte') {
    params.push(parsePostgrestScalar(rawVal));
    return `${col} <= ?`;
  }
  if (op === 'is') {
    const lower = rawVal.trim().toLowerCase();
    if (lower === 'null') return `${col} IS NULL`;
    if (lower === 'true') return `${col} = 1`;
    if (lower === 'false') return `${col} = 0`;
    params.push(parsePostgrestScalar(rawVal));
    return `${col} IS ?`;
  }
  if (op === 'ilike' || op === 'like') {
    const pat = String(parsePostgrestScalar(rawVal) ?? '').replace(/\*/g, '%');
    params.push(pat);
    return `LOWER(COALESCE(${col}, '')) LIKE LOWER(?)`;
  }
  if (op === 'in') {
    const inner = rawVal.trim().replace(/^\(|\)$/g, '');
    const items = splitTopLevelCommas(inner).map((x) => parsePostgrestScalar(x));
    if (items.length === 0) return '1=0';
    for (const item of items) params.push(item);
    return `${col} IN (${items.map(() => '?').join(', ')})`;
  }
  if (op === 'not') {
    const subDot = rawVal.indexOf('.');
    if (subDot > 0) {
      const subOp = rawVal.slice(0, subDot).toLowerCase();
      const subVal = rawVal.slice(subDot + 1);
      if (subOp === 'is' && subVal.trim().toLowerCase() === 'null') {
        return `${col} IS NOT NULL`;
      }
      const subExpr = compilePostgrestToken(`${t.slice(0, firstDot)}.${rawVal}`, params);
      return `NOT (${subExpr})`;
    }
  }
  return '1=1';
}

interface TableMeta {
  columns: Set<string>;
  uniqueSets: string[][];
}

const tableMetaCache = new Map<string, TableMeta>();

function getTableMeta(db: any, tableName: string): TableMeta {
  const cached = tableMetaCache.get(tableName);
  if (cached) return cached;

  const cols = new Set<string>();
  const pkCols: string[] = [];
  const uniqueSets: string[][] = [];

  try {
    const colRows = db.prepare(`PRAGMA table_info(${safeIdent(tableName)})`).all() as Array<{
      name: string;
      pk: number;
    }>;
    for (const r of colRows) {
      cols.add(r.name);
      if (r.pk > 0) pkCols.push(r.name);
    }
    if (pkCols.length > 0) {
      uniqueSets.push(pkCols);
    }
    const idxList = db.prepare(`PRAGMA index_list(${safeIdent(tableName)})`).all() as Array<{
      name: string;
      unique: number;
    }>;
    for (const idx of idxList) {
      if (idx.unique) {
        const idxInfo = db.prepare(`PRAGMA index_info(${safeIdent(idx.name)})`).all() as Array<{
          name: string;
        }>;
        const names = idxInfo.map((i) => i.name).filter(Boolean);
        if (names.length > 0) uniqueSets.push(names);
      }
    }
  } catch {
    // Table may not exist yet
  }

  const meta = { columns: cols, uniqueSets };
  if (cols.size > 0) {
    tableMetaCache.set(tableName, meta);
  }
  return meta;
}

function sameColSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const setA = new Set(a);
  return b.every((c) => setA.has(c));
}

class LocalSqliteQueryBuilder implements PromiseLike<QueryResult<any>> {
  private op: 'select' | 'insert' | 'upsert' | 'update' | 'delete' = 'select';
  private selectCols = '*';
  private countMode: 'exact' | null = null;
  private headOnly = false;
  private payloadRows: Record<string, any>[] = [];
  private updateValues: Record<string, any> | null = null;
  private onConflictCols: string[] = [];
  private returnSelectAfterMutate = false;
  private whereClauses: string[] = [];
  private whereParams: Array<string | number | null> = [];
  private orderClauses: string[] = [];
  private limitVal: number | null = null;
  private offsetVal: number | null = null;
  private singleMode: 'none' | 'single' | 'maybeSingle' = 'none';

  constructor(
    private db: any,
    private table: string
  ) {}

  select(columns: string = '*', options?: { count?: 'exact' | 'planned' | 'estimated'; head?: boolean }): this {
    if (this.op === 'insert' || this.op === 'upsert' || this.op === 'update' || this.op === 'delete') {
      this.returnSelectAfterMutate = true;
    } else {
      this.op = 'select';
    }
    this.selectCols = columns || '*';
    if (options?.count === 'exact') this.countMode = 'exact';
    if (options?.head) this.headOnly = true;
    return this;
  }

  insert(values: Record<string, any> | Record<string, any>[]): this {
    this.op = 'insert';
    this.payloadRows = Array.isArray(values) ? values : [values];
    return this;
  }

  upsert(
    values: Record<string, any> | Record<string, any>[],
    options?: { onConflict?: string; ignoreDuplicates?: boolean }
  ): this {
    this.op = 'upsert';
    this.payloadRows = Array.isArray(values) ? values : [values];
    if (options?.onConflict) {
      this.onConflictCols = options.onConflict
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean);
    }
    return this;
  }

  update(values: Record<string, any>): this {
    this.op = 'update';
    this.updateValues = values;
    return this;
  }

  delete(): this {
    this.op = 'delete';
    return this;
  }

  eq(col: string, val: unknown): this {
    const c = safeIdent(col);
    const p = toSqlParam(val);
    if (p === null) {
      this.whereClauses.push(`${c} IS NULL`);
    } else {
      this.whereClauses.push(`${c} = ?`);
      this.whereParams.push(p);
    }
    return this;
  }

  neq(col: string, val: unknown): this {
    const c = safeIdent(col);
    const p = toSqlParam(val);
    if (p === null) {
      this.whereClauses.push(`${c} IS NOT NULL`);
    } else {
      this.whereClauses.push(`${c} != ?`);
      this.whereParams.push(p);
    }
    return this;
  }

  gt(col: string, val: unknown): this {
    this.whereClauses.push(`${safeIdent(col)} > ?`);
    this.whereParams.push(toSqlParam(val));
    return this;
  }

  gte(col: string, val: unknown): this {
    this.whereClauses.push(`${safeIdent(col)} >= ?`);
    this.whereParams.push(toSqlParam(val));
    return this;
  }

  lt(col: string, val: unknown): this {
    this.whereClauses.push(`${safeIdent(col)} < ?`);
    this.whereParams.push(toSqlParam(val));
    return this;
  }

  lte(col: string, val: unknown): this {
    this.whereClauses.push(`${safeIdent(col)} <= ?`);
    this.whereParams.push(toSqlParam(val));
    return this;
  }

  in(col: string, values: unknown[]): this {
    if (!Array.isArray(values) || values.length === 0) {
      this.whereClauses.push('1=0');
      return this;
    }
    const c = safeIdent(col);
    const placeholders = values.map(() => '?').join(', ');
    this.whereClauses.push(`${c} IN (${placeholders})`);
    for (const v of values) this.whereParams.push(toSqlParam(v));
    return this;
  }

  is(col: string, val: unknown): this {
    const c = safeIdent(col);
    if (val === null || val === undefined) {
      this.whereClauses.push(`${c} IS NULL`);
    } else if (val === true) {
      this.whereClauses.push(`${c} = 1`);
    } else if (val === false) {
      this.whereClauses.push(`${c} = 0`);
    } else {
      this.whereClauses.push(`${c} IS ?`);
      this.whereParams.push(toSqlParam(val));
    }
    return this;
  }

  not(col: string, operator: string, val: unknown): this {
    const c = safeIdent(col);
    const op = operator.toLowerCase();
    if (op === 'is' && (val === null || val === undefined)) {
      this.whereClauses.push(`${c} IS NOT NULL`);
      return this;
    }
    if (op === 'in' && Array.isArray(val)) {
      if (val.length === 0) return this;
      this.whereClauses.push(`${c} NOT IN (${val.map(() => '?').join(', ')})`);
      for (const v of val) this.whereParams.push(toSqlParam(v));
      return this;
    }
    if (op === 'eq') return this.neq(col, val);
    return this;
  }

  ilike(col: string, pattern: string): this {
    this.whereClauses.push(`LOWER(COALESCE(${safeIdent(col)}, '')) LIKE LOWER(?)`);
    this.whereParams.push(pattern);
    return this;
  }

  like(col: string, pattern: string): this {
    this.whereClauses.push(`${safeIdent(col)} LIKE ?`);
    this.whereParams.push(pattern);
    return this;
  }

  contains(col: string, val: unknown): this {
    const str = typeof val === 'string' ? val : JSON.stringify(val);
    this.whereClauses.push(`${safeIdent(col)} LIKE ?`);
    this.whereParams.push(`%${str}%`);
    return this;
  }

  or(filters: string): this {
    const tokens = splitTopLevelCommas(filters);
    const compiled = tokens.map((tok) => compilePostgrestToken(tok, this.whereParams)).filter(Boolean);
    if (compiled.length > 0) {
      this.whereClauses.push(`(${compiled.join(' OR ')})`);
    }
    return this;
  }

  order(col: string, options?: { ascending?: boolean; nullsFirst?: boolean }): this {
    const c = safeIdent(col);
    const dir = options?.ascending === false ? 'DESC' : 'ASC';
    this.orderClauses.push(`${c} ${dir}`);
    return this;
  }

  limit(n: number): this {
    this.limitVal = Math.max(0, Math.floor(n));
    return this;
  }

  range(from: number, to: number): this {
    const start = Math.max(0, Math.floor(from));
    const end = Math.max(start, Math.floor(to));
    this.offsetVal = start;
    this.limitVal = end - start + 1;
    return this;
  }

  single(): this {
    this.singleMode = 'single';
    if (this.limitVal === null) this.limitVal = 2;
    return this;
  }

  maybeSingle(): this {
    this.singleMode = 'maybeSingle';
    if (this.limitVal === null) this.limitVal = 1;
    return this;
  }

  private buildWhereSql(): string {
    if (this.whereClauses.length === 0) return '';
    return ` WHERE ${this.whereClauses.join(' AND ')}`;
  }

  private formatSelectColumns(): string {
    const trimmed = this.selectCols.trim();
    if (!trimmed || trimmed === '*' || trimmed === 'count') return '*';
    const parts = trimmed
      .split(',')
      .map((p) => p.trim())
      .filter((p) => p && !p.includes('('));
    if (parts.length === 0) return '*';
    return parts.map((p) => safeIdent(p)).join(', ');
  }

  private executeSync(): QueryResult<any> {
    if (!this.db) {
      return { data: null, error: { message: 'Local SQLite database unavailable' } };
    }

    try {
      const tableSql = safeIdent(this.table);
      const meta = getTableMeta(this.db, this.table);

      if (this.op === 'select') {
        const whereSql = this.buildWhereSql();
        let exactCount: number | null = null;
        if (this.countMode === 'exact') {
          const countRow = this.db
            .prepare(`SELECT COUNT(*) AS cnt FROM ${tableSql}${whereSql}`)
            .get(...this.whereParams) as { cnt: number } | undefined;
          exactCount = Number(countRow?.cnt ?? 0);
        }

        if (this.headOnly) {
          return { data: null, error: null, count: exactCount };
        }

        const colsSql = this.formatSelectColumns();
        const orderSql = this.orderClauses.length > 0 ? ` ORDER BY ${this.orderClauses.join(', ')}` : '';
        const limitSql = this.limitVal !== null ? ` LIMIT ${this.limitVal}` : '';
        const offsetSql =
          this.offsetVal !== null
            ? `${this.limitVal === null ? ' LIMIT -1' : ''} OFFSET ${this.offsetVal}`
            : '';

        const rows = this.db
          .prepare(`SELECT ${colsSql} FROM ${tableSql}${whereSql}${orderSql}${limitSql}${offsetSql}`)
          .all(...this.whereParams);

        if (this.singleMode === 'single') {
          if (!rows || rows.length === 0) {
            return { data: null, error: { message: 'Row not found', code: 'PGRST116' }, count: exactCount };
          }
          return { data: rows[0], error: null, count: exactCount };
        }
        if (this.singleMode === 'maybeSingle') {
          return { data: rows?.[0] ?? null, error: null, count: exactCount };
        }
        return { data: rows, error: null, count: exactCount };
      }

      if (this.op === 'insert') {
        if (this.payloadRows.length === 0) {
          return { data: this.returnSelectAfterMutate ? [] : null, error: null };
        }
        const inserted: any[] = [];
        for (const rawRow of this.payloadRows) {
          const keys = Object.keys(rawRow).filter(
            (k) => meta.columns.size === 0 || meta.columns.has(k)
          );
          if (keys.length === 0) continue;
          const colsSql = keys.map((k) => safeIdent(k)).join(', ');
          const qs = keys.map(() => '?').join(', ');
          const vals = keys.map((k) => toSqlParam(rawRow[k]));
          this.db.prepare(`INSERT INTO ${tableSql} (${colsSql}) VALUES (${qs})`).run(...vals);
          inserted.push(rawRow);
        }
        return {
          data: this.returnSelectAfterMutate
            ? this.singleMode === 'single' || this.singleMode === 'maybeSingle'
              ? inserted[0] ?? null
              : inserted
            : null,
          error: null,
        };
      }

      if (this.op === 'upsert') {
        if (this.payloadRows.length === 0) {
          return { data: this.returnSelectAfterMutate ? [] : null, error: null };
        }
        const conflictCols = this.onConflictCols.length > 0 ? this.onConflictCols : ['id'];
        const hasNativeConflictConstraint = meta.uniqueSets.some((u) => sameColSet(u, conflictCols));

        const upserted: any[] = [];
        for (const rawRow of this.payloadRows) {
          const keys = Object.keys(rawRow).filter(
            (k) => meta.columns.size === 0 || meta.columns.has(k)
          );
          if (keys.length === 0) continue;

          if (hasNativeConflictConstraint) {
            const colsSql = keys.map((k) => safeIdent(k)).join(', ');
            const qs = keys.map(() => '?').join(', ');
            const conflictSql = conflictCols.map((k) => safeIdent(k)).join(', ');
            const updateKeys = keys.filter((k) => !conflictCols.includes(k));
            const conflictAction =
              updateKeys.length > 0
                ? `DO UPDATE SET ${updateKeys
                    .map((k) => `${safeIdent(k)} = excluded.${safeIdent(k)}`)
                    .join(', ')}`
                : 'DO NOTHING';
            const vals = keys.map((k) => toSqlParam(rawRow[k]));
            this.db
              .prepare(
                `INSERT INTO ${tableSql} (${colsSql}) VALUES (${qs}) ON CONFLICT(${conflictSql}) ${conflictAction}`
              )
              .run(...vals);
            upserted.push(rawRow);
          } else {
            // Table has no UNIQUE index on conflictCols (e.g. fixtures.provider_id): manual check + update or insert
            const validConflictCols = conflictCols.filter((c) => rawRow[c] !== undefined && rawRow[c] !== null);
            let updated = false;
            if (validConflictCols.length > 0) {
              const matchWhere = validConflictCols.map((c) => `${safeIdent(c)} = ?`).join(' AND ');
              const matchVals = validConflictCols.map((c) => toSqlParam(rawRow[c]));
              const existing = this.db
                .prepare(`SELECT rowid FROM ${tableSql} WHERE ${matchWhere} LIMIT 1`)
                .get(...matchVals) as { rowid: number } | undefined;
              if (existing) {
                const updateKeys = keys.filter((k) => k !== 'id');
                if (updateKeys.length > 0) {
                  const setSql = updateKeys.map((k) => `${safeIdent(k)} = ?`).join(', ');
                  const setVals = updateKeys.map((k) => toSqlParam(rawRow[k]));
                  this.db
                    .prepare(`UPDATE ${tableSql} SET ${setSql} WHERE rowid = ?`)
                    .run(...setVals, existing.rowid);
                }
                updated = true;
              }
            }
            if (!updated) {
              const colsSql = keys.map((k) => safeIdent(k)).join(', ');
              const qs = keys.map(() => '?').join(', ');
              const vals = keys.map((k) => toSqlParam(rawRow[k]));
              this.db
                .prepare(`INSERT OR REPLACE INTO ${tableSql} (${colsSql}) VALUES (${qs})`)
                .run(...vals);
            }
            upserted.push(rawRow);
          }
        }
        return {
          data: this.returnSelectAfterMutate
            ? this.singleMode === 'single' || this.singleMode === 'maybeSingle'
              ? upserted[0] ?? null
              : upserted
            : null,
          error: null,
        };
      }

      if (this.op === 'update') {
        const valsObj = this.updateValues || {};
        const keys = Object.keys(valsObj).filter(
          (k) => meta.columns.size === 0 || meta.columns.has(k)
        );
        if (keys.length === 0) {
          return { data: this.returnSelectAfterMutate ? [] : null, error: null };
        }
        const setSql = keys.map((k) => `${safeIdent(k)} = ?`).join(', ');
        const setParams = keys.map((k) => toSqlParam(valsObj[k]));
        const whereSql = this.buildWhereSql();
        this.db
          .prepare(`UPDATE ${tableSql} SET ${setSql}${whereSql}`)
          .run(...setParams, ...this.whereParams);
        if (this.returnSelectAfterMutate) {
          const rows = this.db
            .prepare(`SELECT * FROM ${tableSql}${whereSql}`)
            .all(...this.whereParams);
          return {
            data:
              this.singleMode === 'single' || this.singleMode === 'maybeSingle'
                ? rows[0] ?? null
                : rows,
            error: null,
          };
        }
        return { data: null, error: null };
      }

      if (this.op === 'delete') {
        const whereSql = this.buildWhereSql();
        let rows: any[] = [];
        if (this.returnSelectAfterMutate) {
          rows = this.db
            .prepare(`SELECT * FROM ${tableSql}${whereSql}`)
            .all(...this.whereParams);
        }
        this.db.prepare(`DELETE FROM ${tableSql}${whereSql}`).run(...this.whereParams);
        return {
          data: this.returnSelectAfterMutate ? rows : null,
          error: null,
        };
      }

      return { data: null, error: null };
    } catch (err: any) {
      return {
        data: null,
        error: { message: err?.message || 'SQLite query failed' },
      };
    }
  }

  then<TResult1 = QueryResult<any>, TResult2 = never>(
    onfulfilled?: ((value: QueryResult<any>) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return Promise.resolve(this.executeSync()).then(onfulfilled, onrejected);
  }
}

function executeLocalRpc(db: any, fnName: string, args: Record<string, any> = {}): QueryResult<any> {
  if (!db) {
    return { data: null, error: { message: 'Local SQLite database unavailable' } };
  }

  try {
    if (fnName === 'get_fixture_teams_recent_matches') {
      const teamIds: string[] = Array.isArray(args.team_ids) ? args.team_ids.filter(Boolean) : [];
      const perTeamLimit = Math.max(10, Number(args.per_team_limit) || 120);
      const fixtureIds: string[] = Array.isArray(args.fixture_ids) ? args.fixture_ids.filter(Boolean) : [];
      const refereeNames: string[] = Array.isArray(args.referee_names) ? args.referee_names.filter(Boolean) : [];

      const matchMap = new Map<string, any>();
      if (teamIds.length > 0) {
        const stmt = db.prepare(
          `SELECT * FROM matches
           WHERE (home_team_id = ? OR away_team_id = ?)
             AND home_score IS NOT NULL AND away_score IS NOT NULL
           ORDER BY kickoff_time DESC
           LIMIT ?`
        );
        for (const tid of teamIds) {
          const rows = stmt.all(tid, tid, perTeamLimit) as any[];
          for (const r of rows) {
            matchMap.set(r.id || r.provider_id, r);
          }
        }
      }

      if (refereeNames.length > 0) {
        const placeholders = refereeNames.map(() => '?').join(', ');
        const refRows = db
          .prepare(
            `SELECT * FROM matches
             WHERE referee IN (${placeholders})
               AND home_score IS NOT NULL AND away_score IS NOT NULL
             ORDER BY kickoff_time DESC
             LIMIT 400`
          )
          .all(...refereeNames) as any[];
        for (const r of refRows) {
          matchMap.set(r.id || r.provider_id, r);
        }
      }

      let odds: any[] = [];
      if (fixtureIds.length > 0) {
        const placeholders = fixtureIds.map(() => '?').join(', ');
        odds = db
          .prepare(`SELECT * FROM odds_snapshots WHERE match_id IN (${placeholders})`)
          .all(...fixtureIds) as any[];
      }

      const promotedRows = db
        .prepare(`SELECT id FROM teams WHERE is_promoted = 1`)
        .all() as Array<{ id: string }>;

      return {
        data: {
          matches: Array.from(matchMap.values()),
          odds,
          promoted_team_ids: promotedRows.map((r) => r.id),
        },
        error: null,
      };
    }

    if (fnName === 'get_calibrall_data_status_aggregates') {
      const totals = db
        .prepare(
          `SELECT COUNT(*) AS totalMatches, MIN(kickoff_date) AS earliestDate, MAX(kickoff_date) AS latestDate FROM matches`
        )
        .get() as { totalMatches: number; earliestDate: string | null; latestDate: string | null };

      const matchesPerLeagueAndSeason = db
        .prepare(
          `SELECT competition_code AS league, season, COUNT(*) AS count, MIN(kickoff_date) AS earliestDate, MAX(kickoff_date) AS latestDate
           FROM matches
           GROUP BY competition_code, season`
        )
        .all();

      const leagueAggsRows = db
        .prepare(
          `SELECT competition_code AS league, COUNT(*) AS count, MIN(kickoff_date) AS earliestDate, MAX(kickoff_date) AS latestDate,
                  SUM(CASE WHEN home_yellow_cards IS NOT NULL OR away_yellow_cards IS NOT NULL THEN 1 ELSE 0 END) AS cardsCount,
                  SUM(CASE WHEN home_corners IS NOT NULL OR away_corners IS NOT NULL THEN 1 ELSE 0 END) AS cornersCount,
                  SUM(CASE WHEN home_half_time_score IS NOT NULL AND away_half_time_score IS NOT NULL THEN 1 ELSE 0 END) AS halfTimeGoalsCount,
                  SUM(CASE WHEN referee IS NOT NULL AND TRIM(referee) != '' THEN 1 ELSE 0 END) AS refereeCount
           FROM matches
           GROUP BY competition_code`
        )
        .all();

      const teamAggs = db
        .prepare(
          `SELECT teamId, COUNT(*) AS totalCount, SUM(finished) AS finishedCount, MIN(dt) AS earliestDate, MAX(dt) AS latestDate
           FROM (
             SELECT home_team_id AS teamId, CASE WHEN status = 'FINISHED' THEN 1 ELSE 0 END AS finished, kickoff_date AS dt FROM matches
             UNION ALL
             SELECT away_team_id AS teamId, CASE WHEN status = 'FINISHED' THEN 1 ELSE 0 END AS finished, kickoff_date AS dt FROM matches
           )
           GROUP BY teamId`
        )
        .all();

      return {
        data: {
          totalMatches: Number(totals?.totalMatches ?? 0),
          earliestDate: totals?.earliestDate ?? null,
          latestDate: totals?.latestDate ?? null,
          matchesPerLeagueAndSeason,
          leagueAggs: leagueAggsRows,
          leagueAhAggs: [],
          teamAggs,
        },
        error: null,
      };
    }

    if (fnName === 'get_bb_data_status_aggregates') {
      const totals = db
        .prepare(
          `SELECT COUNT(*) AS totalGames, MIN(game_date) AS earliestDate, MAX(game_date) AS latestDate FROM bb_games`
        )
        .get() as { totalGames: number; earliestDate: string | null; latestDate: string | null };
      const teamCntRow = db.prepare(`SELECT COUNT(*) AS cnt FROM bb_teams`).get() as { cnt: number };

      const perSeasonRaw = db
        .prepare(
          `SELECT league, season, COUNT(*) AS count,
                  SUM(CASE WHEN status = 'FINISHED' THEN 1 ELSE 0 END) AS finishedCount,
                  SUM(CASE WHEN h1_home IS NOT NULL AND h1_away IS NOT NULL THEN 1 ELSE 0 END) AS withHalfScoresCount,
                  MIN(game_date) AS earliestDate,
                  MAX(CASE WHEN status = 'FINISHED' THEN game_date ELSE NULL END) AS latestDate
           FROM bb_games
           GROUP BY league, season`
        )
        .all() as any[];

      const gamesPerLeagueAndSeason = perSeasonRaw.map((r) => ({
        ...r,
        halfScoresPct: r.count > 0 ? Math.round((Number(r.withHalfScoresCount) * 1000) / Number(r.count)) / 10 : 0,
      }));

      const leagueRaw = db
        .prepare(
          `SELECT league, COUNT(*) AS count,
                  SUM(CASE WHEN status = 'FINISHED' THEN 1 ELSE 0 END) AS finishedCount,
                  SUM(CASE WHEN h1_home IS NOT NULL AND h1_away IS NOT NULL THEN 1 ELSE 0 END) AS withHalfScoresCount,
                  MIN(game_date) AS earliestDate,
                  MAX(CASE WHEN status = 'FINISHED' THEN game_date ELSE NULL END) AS latestDate
           FROM bb_games
           GROUP BY league`
        )
        .all() as any[];

      const leagueSummary = leagueRaw.map((r) => ({
        ...r,
        halfScoresPct: r.count > 0 ? Math.round((Number(r.withHalfScoresCount) * 1000) / Number(r.count)) / 10 : 0,
      }));

      return {
        data: {
          totalGames: Number(totals?.totalGames ?? 0),
          totalTeams: Number(teamCntRow?.cnt ?? 0),
          earliestDate: totals?.earliestDate ?? null,
          latestDate: totals?.latestDate ?? null,
          gamesPerLeagueAndSeason,
          leagueSummary,
        },
        error: null,
      };
    }

    return {
      data: null,
      error: { message: `RPC function ${fnName} is not implemented in local SQLite mode` },
    };
  } catch (err: any) {
    return {
      data: null,
      error: { message: err?.message || `RPC ${fnName} failed` },
    };
  }
}

function createLocalSupabaseClient(): any {
  return {
    from(table: string) {
      return new LocalSqliteQueryBuilder(getLocalDatabase(), table);
    },
    rpc(fnName: string, args?: Record<string, any>) {
      return Promise.resolve(executeLocalRpc(getLocalDatabase(), fnName, args));
    },
    auth: {
      async getUser() {
        return { data: { user: null }, error: null };
      },
      async getSession() {
        return { data: { session: null }, error: null };
      },
      async signOut() {
        return { error: null };
      },
      onAuthStateChange() {
        return {
          data: {
            subscription: {
              unsubscribe: () => {},
            },
          },
        };
      },
    },
  };
}

function resolveSupabaseExport(): {
  client: any;
  configured: boolean;
} {
  const { url, key, isRemoteConfigured } = getSupabaseEnvConfig();
  if (isRemoteConfigured) {
    if (!globalForDb.__calibrallRemoteSupabase) {
      globalForDb.__calibrallRemoteSupabase = createClient(url, key, {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      });
    }
    return {
      client: globalForDb.__calibrallRemoteSupabase,
      configured: true,
    };
  }

  const info = persistenceBackendInfo();
  if (info.backend === 'local_sqlite') {
    return {
      client: createLocalSupabaseClient(),
      configured: true,
    };
  }

  return {
    client: null,
    configured: false,
  };
}

const resolved = resolveSupabaseExport();

export const supabase: any = resolved.client;
export const isSupabaseConfigured: boolean = resolved.configured;
