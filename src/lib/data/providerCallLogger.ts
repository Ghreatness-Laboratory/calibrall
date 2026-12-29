// CALIBRALL: Persistent Provider Call Logger, Quota Header Extractor & Sync State Store
// Captures every external provider call (HTTP status, truncated body, quota headers, timestamp),
// persists last-known-good sync state in Supabase/SQLite, and exposes the last 20 calls for /api/admin/provider-check.

import {
  supabase,
  isSupabaseConfigured,
  isProductionRuntime,
  getLocalDatabase,
  persistenceBackendInfo,
} from '@/lib/supabase/client';
import { fetchAllRows } from '@/lib/supabase/pagination';
import { serverCache } from '@/lib/cache/serverCache';
import {
  ProviderId,
  SkippedLeagueRecord,
  PROVIDER_BUDGETS,
  FIXTURE_STALE_LIMIT_MINUTES,
} from './providerBudget';

export const SHARED_DAILY_ODDS_CAP = PROVIDER_BUDGETS['the-odds-api'].dailyQuotaLimit ?? 16;
const BASKETBALL_LEAGUE_LOG_CODES = new Set(['BB_NBA', 'BB_NCAAB', 'BB_EUROLEAGUE']);

export interface ProviderCallLogEntry {
  id: string;
  timestamp: string;
  provider: string;
  endpoint: string;
  method: string;
  statusCode: number | null;
  ok: boolean;
  latencyMs: number;
  leagueCode?: string | null;
  syncMode?: string | null;
  quotaHeaders: Record<string, string>;
  quotaRemaining?: string | null;
  responseBody: string;
  error?: string | null;
}

export interface ProviderSyncStateRecord {
  id: string;
  sport: string;
  providerName: string;
  status: string;
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
  lastHttpStatus: number | null;
  lastResponseBody: string | null;
  quotaRemaining: string | null;
  quotaHeaders: Record<string, string>;
  skippedLeagues: SkippedLeagueRecord[];
  callsUsedLastRun: number;
  callsToday: number;
  budgetDate: string;
  updatedAt: string;
}

export const FOOTBALL_DATA_ORG_MIN_INTERVAL_MS = 7_000;
const FD_ORG_DEFAULT_429_WAIT_MS = 10_000;
const FD_ORG_MAX_429_WAIT_MS = 120_000;

declare global {
  var __calibrallProviderCallLogs: ProviderCallLogEntry[] | undefined;
  var __calibrallProviderSyncState: Map<string, ProviderSyncStateRecord> | undefined;
  var __calibrallFdOrgThrottleState:
    | {
        nextAllowedAtMs: number;
        queue: Promise<void>;
      }
    | undefined;
}

function getFdOrgThrottleState() {
  if (!globalThis.__calibrallFdOrgThrottleState) {
    globalThis.__calibrallFdOrgThrottleState = {
      nextAllowedAtMs: 0,
      queue: Promise.resolve(),
    };
  }
  return globalThis.__calibrallFdOrgThrottleState;
}

function sleepMs(ms: number): Promise<void> {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();
}

export function parseFootballDataRetryWaitMs(
  headers: Headers | Record<string, string>,
  bodyText: string
): number {
  const getHeader = (name: string): string | null => {
    if (headers instanceof Headers) {
      return headers.get(name);
    }
    const lower = name.toLowerCase();
    for (const [k, v] of Object.entries(headers || {})) {
      if (k.toLowerCase() === lower) return v;
    }
    return null;
  };

  // 1. Retry-After header (numeric seconds or HTTP date)
  const retryAfter = getHeader('retry-after')?.trim();
  if (retryAfter) {
    const secs = Number(retryAfter);
    if (Number.isFinite(secs) && secs > 0) {
      return Math.min(FD_ORG_MAX_429_WAIT_MS, Math.max(1_000, Math.ceil(secs * 1000) + 250));
    }
    const targetMs = Date.parse(retryAfter);
    if (Number.isFinite(targetMs)) {
      const diff = targetMs - Date.now();
      if (diff > 0) {
        return Math.min(FD_ORG_MAX_429_WAIT_MS, Math.max(1_000, diff + 250));
      }
    }
  }

  // 2. X-RequestCounter-Reset / X-RateLimit-Reset header (Football-Data.org uses seconds until reset)
  const resetHeader =
    getHeader('x-requestcounter-reset')?.trim() ||
    getHeader('x-ratelimit-reset')?.trim() ||
    getHeader('x-rate-limit-reset')?.trim();
  if (resetHeader) {
    const num = Number(resetHeader);
    if (Number.isFinite(num) && num > 0) {
      if (num > 1_000_000_000) {
        const diff = num * 1000 - Date.now();
        if (diff > 0) {
          return Math.min(FD_ORG_MAX_429_WAIT_MS, Math.max(1_000, diff + 250));
        }
      } else {
        return Math.min(FD_ORG_MAX_429_WAIT_MS, Math.max(1_000, Math.ceil(num * 1000) + 250));
      }
    }
  }

  // 3. Body message e.g. "You reached your request limit. Wait 45 seconds."
  let searchText = String(bodyText || '');
  try {
    const parsed = JSON.parse(searchText);
    if (parsed && typeof parsed.message === 'string') {
      searchText = `${parsed.message} ${searchText}`;
    }
  } catch {
    // plain text
  }

  const minMatch = searchText.match(/wait\s+(\d+(?:\.\d+)?)\s*(?:m|min|mins|minute|minutes)\b/i);
  if (minMatch) {
    const mins = Number(minMatch[1]);
    if (Number.isFinite(mins) && mins > 0) {
      return Math.min(FD_ORG_MAX_429_WAIT_MS, Math.max(1_000, Math.ceil(mins * 60_000) + 250));
    }
  }

  const secMatch =
    searchText.match(/(?:wait|retry\s*(?:in|after)?)\s+(\d+(?:\.\d+)?)\s*(?:s|sec|secs|second|seconds)?\b/i) ||
    searchText.match(/(\d+(?:\.\d+)?)\s*(?:seconds?|secs?)\b/i);
  if (secMatch) {
    const secs = Number(secMatch[1]);
    if (Number.isFinite(secs) && secs > 0) {
      return Math.min(FD_ORG_MAX_429_WAIT_MS, Math.max(1_000, Math.ceil(secs * 1000) + 250));
    }
  }

  return FD_ORG_DEFAULT_429_WAIT_MS;
}

export function bumpFootballDataOrgWait(waitMs: number): void {
  if (!Number.isFinite(waitMs) || waitMs <= 0) return;
  const state = getFdOrgThrottleState();
  state.nextAllowedAtMs = Math.max(state.nextAllowedAtMs, Date.now() + waitMs);
}

export async function waitForFootballDataOrgSlot(deadlineMs?: number): Promise<{
  allowed: boolean;
  waitMs: number;
}> {
  const state = getFdOrgThrottleState();
  let result: { allowed: boolean; waitMs: number } = { allowed: true, waitMs: 0 };

  const run = state.queue.then(async () => {
    const waitMs = Math.max(0, state.nextAllowedAtMs - Date.now());
    if (deadlineMs !== undefined && Date.now() + waitMs + 1_500 > deadlineMs) {
      result = { allowed: false, waitMs };
      return;
    }
    if (waitMs > 0) {
      await sleepMs(waitMs);
    }
    state.nextAllowedAtMs = Date.now() + FOOTBALL_DATA_ORG_MIN_INTERVAL_MS;
    result = { allowed: true, waitMs };
  });

  state.queue = run.catch(() => {});
  await run;
  return result;
}

function getMemoryLogs(): ProviderCallLogEntry[] {
  if (!globalThis.__calibrallProviderCallLogs) {
    globalThis.__calibrallProviderCallLogs = [];
  }
  return globalThis.__calibrallProviderCallLogs;
}

function getMemoryStateMap(): Map<string, ProviderSyncStateRecord> {
  if (!globalThis.__calibrallProviderSyncState) {
    globalThis.__calibrallProviderSyncState = new Map();
  }
  return globalThis.__calibrallProviderSyncState;
}

export function sanitizeProviderUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    const sensitiveParams = ['apiKey', 'apikey', 'api_token', 'token', 'key', 'auth'];
    for (const p of sensitiveParams) {
      if (u.searchParams.has(p)) {
        u.searchParams.set(p, 'REDACTED');
      }
    }
    return u.toString();
  } catch {
    return rawUrl.replace(/(api_token|apiKey|token|key)=[^&\s]+/gi, '$1=REDACTED');
  }
}

export function extractQuotaHeaders(headers: Headers): {
  quotaHeaders: Record<string, string>;
  quotaRemaining: string | null;
} {
  const quotaHeaders: Record<string, string> = {};
  headers.forEach((val, key) => {
    const lower = key.toLowerCase();
    if (
      lower.includes('quota') ||
      lower.includes('request') ||
      lower.includes('rate') ||
      lower.includes('limit') ||
      lower === 'retry-after'
    ) {
      quotaHeaders[lower] = val;
    }
  });

  const remainingCandidates = [
    quotaHeaders['x-requests-remaining'],
    quotaHeaders['x-requests-available'],
    quotaHeaders['x-requests-available-minute'],
    quotaHeaders['x-ratelimit-remaining'],
    quotaHeaders['x-rate-limit-remaining'],
  ].filter(Boolean);

  return {
    quotaHeaders,
    quotaRemaining: remainingCandidates[0] ?? null,
  };
}

function makeLogId(): string {
  return `pcall_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export async function recordProviderCall(entry: Omit<ProviderCallLogEntry, 'id'>): Promise<ProviderCallLogEntry> {
  const full: ProviderCallLogEntry = {
    id: makeLogId(),
    ...entry,
  };

  const mem = getMemoryLogs();
  mem.unshift(full);
  if (mem.length > 200) mem.length = 200;

  if (isSupabaseConfigured && supabase) {
    try {
      const { error } = await supabase.from('provider_call_logs').upsert(
        {
          id: full.id,
          timestamp: full.timestamp,
          provider: full.provider,
          endpoint: full.endpoint,
          method: full.method,
          status_code: full.statusCode,
          ok: full.ok ? 1 : 0,
          latency_ms: full.latencyMs,
          league_code: full.leagueCode || null,
          sync_mode: full.syncMode || null,
          quota_headers_json: JSON.stringify(full.quotaHeaders || {}),
          quota_remaining: full.quotaRemaining || null,
          response_body: full.responseBody.slice(0, 600),
          error: full.error || null,
        },
        { onConflict: 'id' }
      );
      if (error) {
        console.error('[provider_call_logs upsert error]:', error.message);
      }
    } catch (err: any) {
      console.error('[provider_call_logs upsert exception]:', err?.message || err);
    }
  }

  return full;
}

export async function loggedProviderFetch(
  provider: string,
  url: string,
  init: RequestInit & {
    leagueCode?: string;
    syncMode?: string;
    timeoutMs?: number;
    deadlineMs?: number;
    max429Retries?: number;
  } = {}
): Promise<{
  ok: boolean;
  status: number | null;
  bodyText: string;
  json: any;
  quotaHeaders: Record<string, string>;
  quotaRemaining: string | null;
  latencyMs: number;
  retryAfterMs?: number;
  budgetExceeded?: boolean;
  error?: string;
}> {
  const {
    leagueCode,
    syncMode,
    timeoutMs = 10000,
    deadlineMs,
    max429Retries,
    ...fetchInit
  } = init;
  const sanitizedEndpoint = sanitizeProviderUrl(url);
  const method = (fetchInit.method || 'GET').toUpperCase();
  const isFootballData = provider === 'football-data';
  const retryLimit = isFootballData ? Math.max(0, Math.floor(max429Retries ?? 2)) : 0;

  for (let attempt = 0; attempt <= retryLimit; attempt++) {
    if (isFootballData) {
      const slot = await waitForFootballDataOrgSlot(deadlineMs);
      if (!slot.allowed) {
        return {
          ok: false,
          status: 429,
          bodyText: 'Batch time budget reached while waiting for Football-Data.org throttle slot',
          json: null,
          quotaHeaders: {},
          quotaRemaining: null,
          latencyMs: 0,
          retryAfterMs: slot.waitMs,
          budgetExceeded: true,
          error: 'Batch time budget reached while waiting for Football-Data.org throttle slot',
        };
      }
    }

    const effectiveTimeoutMs =
      deadlineMs !== undefined
        ? Math.max(1_500, Math.min(timeoutMs, deadlineMs - Date.now()))
        : timeoutMs;
    const timestamp = new Date().toISOString();
    const t0 = Date.now();
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), effectiveTimeoutMs);

    try {
      const res = await fetch(url, {
        ...fetchInit,
        signal: fetchInit.signal || controller.signal,
        cache: 'no-store',
      });
      clearTimeout(timeoutId);

      const latencyMs = Date.now() - t0;
      const { quotaHeaders, quotaRemaining } = extractQuotaHeaders(res.headers);
      const bodyText = await res.text().catch(() => '');
      let json: any = null;
      try {
        json = bodyText ? JSON.parse(bodyText) : null;
      } catch {
        json = null;
      }

      const snippet = res.ok
        ? `OK (${bodyText.length} bytes)`
        : bodyText.slice(0, 500) || res.statusText || `HTTP ${res.status}`;

      const errorMsg = res.ok
        ? null
        : `HTTP ${res.status}${bodyText ? `: ${bodyText.slice(0, 240)}` : ''}`;

      await recordProviderCall({
        timestamp,
        provider,
        endpoint: sanitizedEndpoint,
        method,
        statusCode: res.status,
        ok: res.ok,
        latencyMs,
        leagueCode: leagueCode || null,
        syncMode: syncMode || null,
        quotaHeaders,
        quotaRemaining,
        responseBody: snippet,
        error: errorMsg,
      });

      if (isFootballData && res.status === 429) {
        const retryWaitMs = parseFootballDataRetryWaitMs(res.headers, bodyText);
        bumpFootballDataOrgWait(retryWaitMs);

        if (attempt < retryLimit) {
          if (deadlineMs !== undefined && Date.now() + retryWaitMs + 1_500 > deadlineMs) {
            return {
              ok: false,
              status: 429,
              bodyText,
              json,
              quotaHeaders,
              quotaRemaining,
              latencyMs,
              retryAfterMs: retryWaitMs,
              budgetExceeded: true,
              error: errorMsg || `HTTP 429 (wait ${Math.ceil(retryWaitMs / 1000)}s exceeds batch budget)`,
            };
          }
          await sleepMs(retryWaitMs);
          continue;
        }

        return {
          ok: false,
          status: 429,
          bodyText,
          json,
          quotaHeaders,
          quotaRemaining,
          latencyMs,
          retryAfterMs: retryWaitMs,
          error: errorMsg || undefined,
        };
      }

      return {
        ok: res.ok,
        status: res.status,
        bodyText,
        json,
        quotaHeaders,
        quotaRemaining,
        latencyMs,
        error: errorMsg || undefined,
      };
    } catch (err: any) {
      clearTimeout(timeoutId);
      const latencyMs = Date.now() - t0;
      const errorMsg = err?.name === 'AbortError'
        ? `Request timeout after ${effectiveTimeoutMs}ms`
        : err?.message || 'Network failure';

      await recordProviderCall({
        timestamp,
        provider,
        endpoint: sanitizedEndpoint,
        method,
        statusCode: null,
        ok: false,
        latencyMs,
        leagueCode: leagueCode || null,
        syncMode: syncMode || null,
        quotaHeaders: {},
        quotaRemaining: null,
        responseBody: errorMsg,
        error: errorMsg,
      });

      return {
        ok: false,
        status: null,
        bodyText: errorMsg,
        json: null,
        quotaHeaders: {},
        quotaRemaining: null,
        latencyMs,
        error: errorMsg,
      };
    }
  }

  return {
    ok: false,
    status: 429,
    bodyText: 'Rate limit retries exhausted',
    json: null,
    quotaHeaders: {},
    quotaRemaining: null,
    latencyMs: 0,
    error: 'Rate limit retries exhausted',
  };
}

export async function getRecentProviderCalls(limit = 20): Promise<ProviderCallLogEntry[]> {
  if (isSupabaseConfigured && supabase) {
    try {
      const { data, error } = await supabase
        .from('provider_call_logs')
        .select('*')
        .order('timestamp', { ascending: false })
        .limit(limit);

      if (!error && Array.isArray(data) && data.length > 0) {
        return data.map((row: any) => {
          let parsedHeaders: Record<string, string> = {};
          try {
            parsedHeaders = row.quota_headers_json ? JSON.parse(row.quota_headers_json) : {};
          } catch {
            parsedHeaders = {};
          }
          return {
            id: String(row.id),
            timestamp: String(row.timestamp),
            provider: String(row.provider),
            endpoint: String(row.endpoint),
            method: String(row.method || 'GET'),
            statusCode: row.status_code ?? null,
            ok: Boolean(row.ok === 1 || row.ok === true),
            latencyMs: Number(row.latency_ms) || 0,
            leagueCode: row.league_code || null,
            syncMode: row.sync_mode || null,
            quotaHeaders: parsedHeaders,
            quotaRemaining: row.quota_remaining || null,
            responseBody: String(row.response_body || ''),
            error: row.error || null,
          };
        });
      }
    } catch {
      // Fallback to memory
    }
  }

  return getMemoryLogs().slice(0, limit);
}

export async function getProviderCallCountToday(providerFilter?: string): Promise<number> {
  const todayPrefix = new Date().toISOString().slice(0, 10);
  if (isSupabaseConfigured && supabase) {
    try {
      let query = supabase
        .from('provider_call_logs')
        .select('id', { count: 'exact', head: true })
        .gte('timestamp', `${todayPrefix}T00:00:00.000Z`);
      if (providerFilter) {
        query = query.eq('provider', providerFilter);
      }
      const { count, error } = await query;
      if (!error && typeof count === 'number') {
        return count;
      }
    } catch {
      // Fallback
    }
  }

  return getMemoryLogs().filter(l =>
    l.timestamp.startsWith(todayPrefix) &&
    (!providerFilter || l.provider === providerFilter)
  ).length;
}

function parseOddsApiCreditCost(
  headers: Record<string, string>,
  endpoint: string,
  leagueCode: string
): number {
  const rawLast = headers['x-requests-last'];
  if (rawLast !== undefined) {
    const parsed = Number(rawLast);
    if (Number.isFinite(parsed) && parsed >= 0) {
      return parsed;
    }
  }
  if (BASKETBALL_LEAGUE_LOG_CODES.has(leagueCode)) {
    return endpoint.includes('/events/') ? 2 : 1;
  }
  return 2;
}

/**
 * Computes today's shared The Odds API credit spend across Football + Basketball
 * using full paginated log reads (never truncated at 200 recent calls).
 */
export async function getTheOddsApiCreditsUsedToday(): Promise<{
  total: number;
  football: number;
  basketball: number;
  callsTotal: number;
}> {
  const todayPrefix = new Date().toISOString().slice(0, 10);
  let football = 0;
  let basketball = 0;
  let callsTotal = 0;

  if (isSupabaseConfigured && supabase) {
    try {
      const { data, error } = await fetchAllRows<any>((from, to) =>
        supabase
          .from('provider_call_logs')
          .select('id, provider, league_code, sync_mode, endpoint, quota_headers_json, timestamp')
          .eq('provider', 'the-odds-api')
          .gte('timestamp', `${todayPrefix}T00:00:00.000Z`)
          .order('timestamp', { ascending: false })
          .order('id', { ascending: true })
          .range(from, to)
      );

      if (!error && Array.isArray(data)) {
        for (const row of data) {
          if (String(row.sync_mode || '') === 'health_probe') continue;
          let headers: Record<string, string> = {};
          try {
            headers = row.quota_headers_json ? JSON.parse(row.quota_headers_json) : {};
          } catch {
            headers = {};
          }
          const code = String(row.league_code || '').toUpperCase();
          const endpoint = String(row.endpoint || '');
          const cost = parseOddsApiCreditCost(headers, endpoint, code);
          callsTotal++;
          if (BASKETBALL_LEAGUE_LOG_CODES.has(code)) {
            basketball += cost;
          } else {
            football += cost;
          }
        }
        return {
          total: football + basketball,
          football,
          basketball,
          callsTotal,
        };
      }
    } catch {
      // Fallback to in-memory log buffer
    }
  }

  for (const l of getMemoryLogs()) {
    if (l.provider !== 'the-odds-api') continue;
    if (!l.timestamp.startsWith(todayPrefix)) continue;
    if (l.syncMode === 'health_probe') continue;
    const code = String(l.leagueCode || '').toUpperCase();
    const cost = parseOddsApiCreditCost(l.quotaHeaders || {}, l.endpoint || '', code);
    callsTotal++;
    if (BASKETBALL_LEAGUE_LOG_CODES.has(code)) {
      basketball += cost;
    } else {
      football += cost;
    }
  }

  return {
    total: football + basketball,
    football,
    basketball,
    callsTotal,
  };
}

export async function getOddsSnapshotsFreshnessSummary(freshHours = 3): Promise<{
  newestOddsTimestamp: string | null;
  freshFixturesCount: number;
  freshSnapshotsCount: number;
}> {
  const cutoffIso = new Date(Date.now() - Math.max(1, freshHours) * 3600_000).toISOString();
  const isRemote = persistenceBackendInfo().isRemoteSupabase;

  if (isSupabaseConfigured && supabase) {
    if (!isRemote && !isProductionRuntime()) {
      try {
        const db = getLocalDatabase();
        if (db) {
          const maxRow = db
            .prepare(`SELECT MAX(observed_at) AS newest FROM odds_snapshots WHERE observed_at IS NOT NULL`)
            .get() as { newest?: string | null } | undefined;
          const freshRow = db
            .prepare(
              `SELECT COUNT(DISTINCT match_id) AS fixturesCount, COUNT(*) AS snapshotsCount FROM odds_snapshots WHERE observed_at IS NOT NULL AND observed_at >= ?`
            )
            .get(cutoffIso) as { fixturesCount?: number; snapshotsCount?: number } | undefined;
          return {
            newestOddsTimestamp: maxRow?.newest ? String(maxRow.newest) : null,
            freshFixturesCount: Number(freshRow?.fixturesCount) || 0,
            freshSnapshotsCount: Number(freshRow?.snapshotsCount) || 0,
          };
        }
      } catch {
        // Fallback below
      }
    }

    try {
      const [latestRes, freshRowsRes] = await Promise.all([
        supabase
          .from('odds_snapshots')
          .select('observed_at')
          .not('observed_at', 'is', null)
          .order('observed_at', { ascending: false })
          .limit(1),
        fetchAllRows<{ match_id: string }>((from, to) =>
          supabase
            .from('odds_snapshots')
            .select('match_id')
            .gte('observed_at', cutoffIso)
            .order('observed_at', { ascending: false })
            .order('id', { ascending: true })
            .range(from, to)
        ),
      ]);

      const newestOddsTimestamp =
        !latestRes.error && Array.isArray(latestRes.data) && latestRes.data[0]?.observed_at
          ? String(latestRes.data[0].observed_at)
          : null;
      const freshMatchIds = new Set<string>();
      const freshRows = freshRowsRes.data || [];
      for (const r of freshRows) {
        if (r?.match_id) freshMatchIds.add(String(r.match_id));
      }
      return {
        newestOddsTimestamp,
        freshFixturesCount: freshMatchIds.size,
        freshSnapshotsCount: freshRows.length,
      };
    } catch {
      return {
        newestOddsTimestamp: null,
        freshFixturesCount: 0,
        freshSnapshotsCount: 0,
      };
    }
  }

  return {
    newestOddsTimestamp: null,
    freshFixturesCount: 0,
    freshSnapshotsCount: 0,
  };
}

export async function upsertProviderSyncState(
  id: string,
  patch: Partial<Omit<ProviderSyncStateRecord, 'id' | 'updatedAt'>>
): Promise<void> {
  const existing = await getProviderSyncState(id);
  const todayStr = new Date().toISOString().slice(0, 10);
  const nowIso = new Date().toISOString();

  const merged: ProviderSyncStateRecord = {
    id,
    sport: patch.sport ?? existing?.sport ?? 'football',
    providerName: patch.providerName ?? existing?.providerName ?? id,
    status: patch.status ?? existing?.status ?? 'ONLINE',
    lastAttemptAt: patch.lastAttemptAt ?? existing?.lastAttemptAt ?? nowIso,
    lastSuccessAt: patch.lastSuccessAt !== undefined ? patch.lastSuccessAt : (existing?.lastSuccessAt ?? null),
    lastError: patch.lastError !== undefined ? patch.lastError : (existing?.lastError ?? null),
    lastHttpStatus: patch.lastHttpStatus !== undefined ? patch.lastHttpStatus : (existing?.lastHttpStatus ?? null),
    lastResponseBody: patch.lastResponseBody !== undefined ? patch.lastResponseBody : (existing?.lastResponseBody ?? null),
    quotaRemaining: patch.quotaRemaining !== undefined ? patch.quotaRemaining : (existing?.quotaRemaining ?? null),
    quotaHeaders: patch.quotaHeaders ?? existing?.quotaHeaders ?? {},
    skippedLeagues: patch.skippedLeagues ?? existing?.skippedLeagues ?? [],
    callsUsedLastRun: patch.callsUsedLastRun ?? existing?.callsUsedLastRun ?? 0,
    callsToday:
      existing?.budgetDate === todayStr
        ? (patch.callsToday ?? (existing.callsToday + (patch.callsUsedLastRun ?? 0)))
        : (patch.callsToday ?? patch.callsUsedLastRun ?? 0),
    budgetDate: patch.budgetDate ?? todayStr,
    updatedAt: nowIso,
  };

  getMemoryStateMap().set(id, merged);

  if (isSupabaseConfigured && supabase) {
    const { error } = await supabase.from('provider_sync_state').upsert(
      {
        id: merged.id,
        sport: merged.sport,
        provider_name: merged.providerName,
        status: merged.status,
        last_attempt_at: merged.lastAttemptAt,
        last_success_at: merged.lastSuccessAt,
        last_error: merged.lastError,
        last_http_status: merged.lastHttpStatus,
        last_response_body: merged.lastResponseBody ? merged.lastResponseBody.slice(0, 500) : null,
        quota_remaining: merged.quotaRemaining,
        quota_headers_json: JSON.stringify(merged.quotaHeaders || {}),
        skipped_leagues_json: JSON.stringify(merged.skippedLeagues || []),
        calls_used_last_run: merged.callsUsedLastRun,
        calls_today: merged.callsToday,
        budget_date: merged.budgetDate,
        updated_at: merged.updatedAt,
      },
      { onConflict: 'id' }
    );
    if (error) {
      console.error(`[provider_sync_state upsert error for ${id}]:`, error.message);
      if (isProductionRuntime() || error.code === 'PERSISTENCE_MISCONFIGURED') {
        throw new Error(`Failed to write provider_sync_state (${id}): ${error.message}`);
      }
    }
  }

  if (id === 'football') {
    await serverCache.bust('live_fixtures:');
  }
}

function mapSyncStateRow(row: any): ProviderSyncStateRecord {
  let quotaHeaders: Record<string, string> = {};
  let skippedLeagues: SkippedLeagueRecord[] = [];
  try {
    quotaHeaders = row.quota_headers_json ? JSON.parse(row.quota_headers_json) : {};
  } catch {}
  try {
    skippedLeagues = row.skipped_leagues_json ? JSON.parse(row.skipped_leagues_json) : [];
  } catch {}

  return {
    id: String(row.id),
    sport: String(row.sport || 'football'),
    providerName: String(row.provider_name || row.id),
    status: String(row.status || 'UNKNOWN'),
    lastAttemptAt: row.last_attempt_at || null,
    lastSuccessAt: row.last_success_at || null,
    lastError: row.last_error || null,
    lastHttpStatus: row.last_http_status ?? null,
    lastResponseBody: row.last_response_body || null,
    quotaRemaining: row.quota_remaining || null,
    quotaHeaders,
    skippedLeagues,
    callsUsedLastRun: Number(row.calls_used_last_run) || 0,
    callsToday: Number(row.calls_today) || 0,
    budgetDate: String(row.budget_date || new Date().toISOString().slice(0, 10)),
    updatedAt: String(row.updated_at || new Date().toISOString()),
  };
}

export async function getProviderSyncState(id: string): Promise<ProviderSyncStateRecord | null> {
  if (isSupabaseConfigured && supabase) {
    try {
      const { data, error } = await supabase
        .from('provider_sync_state')
        .select('*')
        .eq('id', id)
        .limit(1);

      if (!error && Array.isArray(data) && data.length > 0) {
        return mapSyncStateRow(data[0]);
      }
    } catch {
      // Fallback
    }
  }
  return getMemoryStateMap().get(id) || null;
}

export async function getAllProviderSyncStates(): Promise<ProviderSyncStateRecord[]> {
  if (isSupabaseConfigured && supabase) {
    try {
      const { data, error } = await supabase
        .from('provider_sync_state')
        .select('*');

      if (!error && Array.isArray(data) && data.length > 0) {
        return data.map(mapSyncStateRow);
      }
    } catch {
      // Fallback
    }
  }
  return Array.from(getMemoryStateMap().values());
}

export function formatUtcTimeStamp(isoString: string | null | undefined): string {
  if (!isoString) return 'never';
  const d = new Date(isoString);
  if (isNaN(d.getTime())) return 'never';
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} UTC`;
}

/**
 * Computes stored fixture freshness & staleness strictly from Supabase/DB timestamps.
 * Never returns synthetic fixtures; flags `isStaleBeyondLimit` only when stored fixtures
 * are empty or older than `FIXTURE_STALE_LIMIT_MINUTES` (120 minutes).
 */
type StoredSportFreshness = {
  fixtureCount: number;
  newestUpdatedAt: string | null;
  lastUpdatedFormatted: string;
  ageMinutes: number | null;
  isStaleBeyondLimit: boolean;
  syncState: ProviderSyncStateRecord | null;
};

// The freshness check runs an exact row count over the whole fixtures table, and every
// fixtures request used to do it (sometimes twice). Share one result for a short time.
const FRESHNESS_CACHE_TTL_MS = 60_000;
const freshnessCache = new Map<string, { at: number; value: StoredSportFreshness }>();
const freshnessInFlight = new Map<string, Promise<StoredSportFreshness>>();

export async function getStoredSportFreshness(
  sport: 'football' | 'basketball'
): Promise<StoredSportFreshness> {
  const hit = freshnessCache.get(sport);
  if (hit && Date.now() - hit.at < FRESHNESS_CACHE_TTL_MS) return hit.value;
  const running = freshnessInFlight.get(sport);
  if (running) return running;
  const p = computeStoredSportFreshness(sport)
    .then((value) => {
      freshnessCache.set(sport, { at: Date.now(), value });
      return value;
    })
    .finally(() => freshnessInFlight.delete(sport));
  freshnessInFlight.set(sport, p);
  return p;
}

async function computeStoredSportFreshness(sport: 'football' | 'basketball'): Promise<{
  fixtureCount: number;
  newestUpdatedAt: string | null;
  lastUpdatedFormatted: string;
  ageMinutes: number | null;
  isStaleBeyondLimit: boolean;
  syncState: ProviderSyncStateRecord | null;
}> {
  const syncState = await getProviderSyncState(sport);
  let fixtureCount = 0;
  let newestUpdatedAt: string | null = syncState?.lastSuccessAt || null;

  if (isSupabaseConfigured && supabase) {
    try {
      if (sport === 'basketball') {
        const [countRes, latestRes] = await Promise.all([
          supabase.from('bb_games').select('id', { count: 'exact', head: true }),
          supabase.from('bb_games').select('updated_at').order('updated_at', { ascending: false }).limit(1),
        ]);
        if (!countRes.error && typeof countRes.count === 'number') {
          fixtureCount = countRes.count;
        }
        if (!latestRes.error && Array.isArray(latestRes.data) && latestRes.data[0]?.updated_at) {
          const candidateTs = String(latestRes.data[0].updated_at);
          if (!newestUpdatedAt || candidateTs > newestUpdatedAt) {
            newestUpdatedAt = candidateTs;
          }
        }
      } else {
        const [countRes, latestRes] = await Promise.all([
          supabase
            .from('fixtures')
            .select('id', { count: 'exact', head: true })
            .neq('competition_id', 'comp_nba'),
          supabase
            .from('fixtures')
            .select('updated_at')
            .neq('competition_id', 'comp_nba')
            .order('updated_at', { ascending: false })
            .limit(1),
        ]);
        if (!countRes.error && typeof countRes.count === 'number') {
          fixtureCount = countRes.count;
        }
        if (!latestRes.error && Array.isArray(latestRes.data) && latestRes.data[0]?.updated_at) {
          const candidateTs = String(latestRes.data[0].updated_at);
          if (!newestUpdatedAt || candidateTs > newestUpdatedAt) {
            newestUpdatedAt = candidateTs;
          }
        }
      }
    } catch {
      // Non-fatal
    }
  }

  let ageMinutes: number | null = null;
  if (newestUpdatedAt) {
    const ms = new Date(newestUpdatedAt).getTime();
    if (!isNaN(ms)) {
      ageMinutes = Math.max(0, Math.round((Date.now() - ms) / 60000));
    }
  }

  const isStaleBeyondLimit =
    fixtureCount === 0 ||
    ageMinutes === null ||
    ageMinutes > FIXTURE_STALE_LIMIT_MINUTES;

  return {
    fixtureCount,
    newestUpdatedAt,
    lastUpdatedFormatted: formatUtcTimeStamp(newestUpdatedAt),
    ageMinutes,
    isStaleBeyondLimit,
    syncState,
  };
}

export function getProviderBudgetMeta(id: ProviderId) {
  return PROVIDER_BUDGETS[id];
}
