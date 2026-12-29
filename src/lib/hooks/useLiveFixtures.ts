'use client';

import { useState, useEffect, useLayoutEffect, useCallback, useRef } from 'react';

// useLayoutEffect warns during server rendering; use it only in the browser.
const useIsoLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;
import { Fixture, Sport } from '@/types';
import type { BasketballGameEvaluation } from '@/lib/basketball/picker';

export interface SkippedLeagueDiagnostic {
  leagueCode: string;
  leagueName: string;
  tier: 1 | 2 | 3;
  provider: string;
  reason: string;
}

export interface LiveFixturesHookResult {
  fixtures: Fixture[];
  total: number;
  page: number;
  totalPages: number;
  hasMore: boolean;
  isLoading: boolean;
  isLoadingMore: boolean;
  liveDataAvailable: boolean;
  lastUpdated: string;
  lastSyncTimestamp?: string | null;
  isDelayed?: boolean;
  staleLimitMinutes?: number;
  hasFreeFixturesSource?: boolean;
  storedHistoryMode?: boolean;
  error?: string;
  serverStatus?: number;
  isOffline?: boolean;
  isSavedCopy?: boolean;
  savedCopyTimestamp?: string;
  providerUsed?: string;
  failedProvider?: string;
  quotaHeaders?: Record<string, string>;
  skippedLeagues?: SkippedLeagueDiagnostic[];
  evaluations?: Record<string, BasketballGameEvaluation>;
  freeVisibleLimit?: number | null;
  freeTotalGames?: number | null;
  lockedCount?: number;
  nextGameDate?: string | null;
  refetch: () => Promise<void>;
  loadMore: () => Promise<void>;
}

interface SavedFixturesPayload {
  fixtures: Fixture[];
  total?: number;
  evaluations?: Record<string, BasketballGameEvaluation>;
  lastUpdated: string;
  lastSyncTimestamp: string | null;
  providerUsed?: string;
  savedAt: string;
}

const SAVED_FIXTURES_PREFIX = 'calibrall_saved_fixtures_v1:';
const LIVE_FIXTURES_CLIENT_TTL_MS = 120_000;
// A cached list older than the TTL is still shown instantly on return (then refreshed quietly).
const LIVE_FIXTURES_STALE_SHOW_MS = 30 * 60_000;
const inFlightLiveFixtureRequests = new Map<
  string,
  Promise<{ status: number; ok: boolean; json: any; text: string; swSavedCopyHeader: boolean; swServerError?: string; swServerStatus: number }>
>();
const recentLiveFixtureResponses = new Map<
  string,
  { expiresAt: number; staleUntil: number; payload: { status: number; ok: boolean; json: any; text: string; swSavedCopyHeader: boolean; swServerError?: string; swServerStatus: number } }
>();

async function fetchFixturesDeduplicated(url: string, force: boolean) {
  const now = Date.now();
  if (!force) {
    const cached = recentLiveFixtureResponses.get(url);
    if (cached && cached.expiresAt > now) {
      return cached.payload;
    }
    const existing = inFlightLiveFixtureRequests.get(url);
    if (existing) {
      return existing;
    }
  }

  const reqPromise = (async () => {
    try {
      const res = await fetch(url, { credentials: 'same-origin' });
      const text = await res.text();
      let json: any = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        json = null;
      }
      const swSavedCopyHeader =
        res.headers.get('X-Calibrall-Saved-Copy') === 'true' ||
        res.headers.get('X-Calibrall-Cached') === 'true';
      const swServerError = res.headers.get('X-Calibrall-Server-Error') || undefined;
      const swServerStatusRaw = Number(res.headers.get('X-Calibrall-Server-Status') || 0);
      const swServerStatus = swServerStatusRaw > 0 ? swServerStatusRaw : res.status;

      const payload = {
        status: res.status,
        ok: res.ok,
        json,
        text,
        swSavedCopyHeader,
        swServerError,
        swServerStatus,
      };
      if (res.ok && json && Array.isArray(json.data)) {
        if (recentLiveFixtureResponses.size > 40) {
          const oldest = recentLiveFixtureResponses.keys().next().value;
          if (oldest) recentLiveFixtureResponses.delete(oldest);
        }
        recentLiveFixtureResponses.set(url, {
          expiresAt: Date.now() + LIVE_FIXTURES_CLIENT_TTL_MS,
          staleUntil: Date.now() + LIVE_FIXTURES_STALE_SHOW_MS,
          payload,
        });
      }
      return payload;
    } finally {
      inFlightLiveFixtureRequests.delete(url);
    }
  })();

  inFlightLiveFixtureRequests.set(url, reqPromise);
  return reqPromise;
}

function normalizeCompParam(competitionId?: string | string[]): string {
  if (!competitionId) return 'ALL';
  const rawList = Array.isArray(competitionId) ? competitionId : competitionId.split(',');
  const cleaned = Array.from(
    new Set(
      rawList
        .map((c) => c.trim())
        .filter((c) => c && c.toUpperCase() !== 'ALL')
    )
  ).sort();
  return cleaned.length > 0 ? cleaned.join(',') : 'ALL';
}

function getSavedFixturesKey(
  sport: Sport | 'all',
  competitionId?: string,
  status?: string,
  day?: string,
  view?: 'main' | 'results',
  timeZone?: string
): string {
  return `${SAVED_FIXTURES_PREFIX}${sport}:${competitionId || 'ALL'}:${status || 'ALL'}:${day || 'ALL'}:${view || 'ALL'}:${timeZone || 'UTC'}`;
}

function readSavedFixturesFromStorage(key: string): SavedFixturesPayload | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedFixturesPayload;
    if (parsed && Array.isArray(parsed.fixtures) && parsed.fixtures.length > 0) {
      return parsed;
    }
  } catch {
    // Ignore storage read/parse errors
  }
  return null;
}

function writeSavedFixturesToStorage(key: string, payload: SavedFixturesPayload): void {
  if (typeof window === 'undefined' || !payload.fixtures || payload.fixtures.length === 0) return;
  const serialized = JSON.stringify(payload);
  try {
    window.localStorage.setItem(key, serialized);
  } catch {
    // Prune older saved fixture keys if storage quota is tight, then retry once
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (k && k.startsWith(SAVED_FIXTURES_PREFIX) && k !== key) {
          keysToRemove.push(k);
        }
      }
      for (const k of keysToRemove) {
        window.localStorage.removeItem(k);
      }
      window.localStorage.setItem(key, serialized);
    } catch {
      // Ignore if still over quota
    }
  }
}

function formatServerFailureReason(status: number, parsedJson: any, fallbackText?: string): string {
  const isBrowserOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
  if (isBrowserOffline) {
    return 'Offline';
  }

  const rawReason =
    (typeof parsedJson?.reason === 'string' && parsedJson.reason.trim()) ||
    (typeof parsedJson?.error === 'string' && parsedJson.error.trim()) ||
    (typeof parsedJson?.message === 'string' && parsedJson.message.trim()) ||
    '';

  // Never propagate a misleading "Offline" label from an older cache/worker when the browser is online
  if (rawReason && rawReason.toLowerCase() !== 'offline' && !rawReason.toLowerCase().includes('live network unavailable')) {
    if (status === 504 && !rawReason.includes('504')) {
      return `server timeout (504): ${rawReason}`;
    }
    if (status >= 500 && !rawReason.includes(String(status))) {
      return `${rawReason} (${status})`;
    }
    return rawReason;
  }

  if (status === 504) return 'server timeout (504)';
  if (status === 502) return 'bad gateway (502)';
  if (status === 503) return 'service unavailable (503)';
  if (status >= 500) return `server error (${status})`;
  if (fallbackText && fallbackText.trim() && !fallbackText.trim().startsWith('<')) {
    return `request failed (${status}): ${fallbackText.trim().slice(0, 120)}`;
  }
  return `request failed (${status})`;
}

export function useLiveFixtures(
  competitionId?: string | string[],
  status?: string,
  sport: Sport | 'all' = 'football',
  day?: string,
  limit = 25,
  view?: 'main' | 'results',
  timeZone?: string
): LiveFixturesHookResult {
  const normalizedCompId = normalizeCompParam(competitionId);
  const safeLimit = Math.max(1, Math.min(100, Math.floor(limit || 25)));
  const [fixtures, setFixtures] = useState<Fixture[]>([]);
  const [total, setTotal] = useState<number>(0);
  const [page, setPage] = useState<number>(1);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [hasMore, setHasMore] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [liveDataAvailable, setLiveDataAvailable] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<string>('');
  const [lastSyncTimestamp, setLastSyncTimestamp] = useState<string | null>(null);
  const [isDelayed, setIsDelayed] = useState<boolean>(false);
  const [staleLimitMinutes, setStaleLimitMinutes] = useState<number>(4320);
  const [hasFreeFixturesSource, setHasFreeFixturesSource] = useState<boolean>(true);
  const [storedHistoryMode, setStoredHistoryMode] = useState<boolean>(false);
  const [error, setError] = useState<string | undefined>();
  const [serverStatus, setServerStatus] = useState<number | undefined>();
  const [isOffline, setIsOffline] = useState<boolean>(false);
  const [isSavedCopy, setIsSavedCopy] = useState<boolean>(false);
  const [savedCopyTimestamp, setSavedCopyTimestamp] = useState<string | undefined>();
  const [providerUsed, setProviderUsed] = useState<string | undefined>();
  const [failedProvider, setFailedProvider] = useState<string | undefined>();
  const [quotaHeaders, setQuotaHeaders] = useState<Record<string, string> | undefined>();
  const [skippedLeagues, setSkippedLeagues] = useState<SkippedLeagueDiagnostic[]>([]);
  const [evaluations, setEvaluations] = useState<Record<string, BasketballGameEvaluation>>({});
  const [freeVisibleLimit, setFreeVisibleLimit] = useState<number | null>(null);
  const [freeTotalGames, setFreeTotalGames] = useState<number | null>(null);
  const [lockedCount, setLockedCount] = useState<number>(0);
  const [nextGameDate, setNextGameDate] = useState<string | null>(null);
  const fixturesRef = useRef<Fixture[]>([]);
  const evaluationsRef = useRef<Record<string, BasketballGameEvaluation>>({});
  const lastUpdatedRef = useRef<string>('');
  const pageRef = useRef<number>(1);
  const lastFetchedAtRef = useRef<number>(0);

  const applySavedFallback = useCallback(
    (storageKey: string, failureReason: string, httpStatus: number | undefined, offlineFlag: boolean) => {
      const inMemory = fixturesRef.current;
      if (inMemory.length > 0) {
        setIsSavedCopy(true);
        setSavedCopyTimestamp(lastUpdatedRef.current || undefined);
        setLiveDataAvailable(true);
        setIsDelayed(true);
        setIsOffline(offlineFlag);
        setServerStatus(httpStatus);
        setError(failureReason);
        return;
      }

      const stored = readSavedFixturesFromStorage(storageKey);
      if (stored && stored.fixtures.length > 0) {
        fixturesRef.current = stored.fixtures;
        evaluationsRef.current = stored.evaluations || {};
        lastUpdatedRef.current = stored.lastUpdated || lastUpdatedRef.current;
        setFixtures(stored.fixtures);
        setTotal(stored.total ?? stored.fixtures.length);
        setHasMore(false);
        setEvaluations(stored.evaluations || {});
        if (stored.lastUpdated) setLastUpdated(stored.lastUpdated);
        if (stored.lastSyncTimestamp) setLastSyncTimestamp(stored.lastSyncTimestamp);
        if (stored.providerUsed) setProviderUsed(stored.providerUsed);
        setIsSavedCopy(true);
        setSavedCopyTimestamp(stored.lastUpdated || stored.savedAt);
        setLiveDataAvailable(true);
        setIsDelayed(true);
        setIsOffline(offlineFlag);
        setServerStatus(httpStatus);
        setError(failureReason);
        return;
      }

      setLiveDataAvailable(false);
      setIsSavedCopy(false);
      setIsDelayed(true);
      setIsOffline(offlineFlag);
      setServerStatus(httpStatus);
      setError(failureReason);
    },
    []
  );

  // Only the newest filter set may write results: an older request that finishes late
  // (for example the first request before the timezone/date settled) must not overwrite them.
  const latestFilterKeyRef = useRef<string>('');

  const fetchPage = useCallback(
    async (targetPage: number, append: boolean, force = false) => {
      const storageKey = getSavedFixturesKey(sport, normalizedCompId, status, day, view, timeZone);
      const filterKey = `${sport}|${normalizedCompId}|${status}|${day}|${view}|${timeZone}`;
      latestFilterKeyRef.current = filterKey;
      let isStale = false;
      const browserOfflineNow = typeof navigator !== 'undefined' && navigator.onLine === false;

      try {
        const query = new URLSearchParams();
        query.set('sport', sport);
        query.set('page', String(targetPage));
        query.set('limit', String(safeLimit));
        if (normalizedCompId && normalizedCompId !== 'ALL') {
          query.set('competition_id', normalizedCompId);
        }
        if (status && status !== 'ALL') query.set('status', status);
        if (day && day !== 'ALL') query.set('day', day);
        if (view) query.set('view', view);
        if (timeZone) query.set('tz', timeZone);

        const requestUrl = `/api/v1/fixtures?${query.toString()}`;
        const cachedEntry =
          !force && !append ? recentLiveFixtureResponses.get(requestUrl) : undefined;
        const hasFreshCache = Boolean(cachedEntry && cachedEntry.expiresAt > Date.now());

        if (append) setIsLoadingMore(true);
        else if (!hasFreshCache && fixturesRef.current.length === 0) setIsLoading(true);

        const res = await fetchFixturesDeduplicated(requestUrl, force || append);
        if (latestFilterKeyRef.current !== filterKey) {
          isStale = true;
          return;
        }
        const { json, text, swSavedCopyHeader, swServerError, swServerStatus } = res;
        lastFetchedAtRef.current = Date.now();

        if (res.status === 401 || res.status === 403) {
          if (!append) {
            try {
              window.localStorage.removeItem(storageKey);
            } catch {}
            fixturesRef.current = [];
            evaluationsRef.current = {};
            setFixtures([]);
            setTotal(0);
            setHasMore(false);
            setEvaluations({});
            setLiveDataAvailable(false);
            setIsSavedCopy(false);
            setServerStatus(res.status);
            setError('Authentication required.');
          }
          return;
        }

        if (!res.ok) {
          if (!append) {
            const offlineFlag = browserOfflineNow || (typeof navigator !== 'undefined' && navigator.onLine === false);
            const reason = formatServerFailureReason(res.status, json, text);
            applySavedFallback(storageKey, reason, res.status, offlineFlag);
          }
          return;
        }

        if (!json || !Array.isArray(json.data)) {
          if (!append) {
            const offlineFlag = typeof navigator !== 'undefined' && navigator.onLine === false;
            const reason = offlineFlag ? 'Offline' : 'Invalid JSON response from fixtures API';
            applySavedFallback(storageKey, reason, res.status, offlineFlag);
          }
          return;
        }

        const incomingList: Fixture[] = json.data || [];
        const incomingEvals: Record<string, BasketballGameEvaluation> =
          json.evaluations && typeof json.evaluations === 'object' ? json.evaluations : {};

        let mergedFixtures = incomingList;
        let mergedEvals = incomingEvals;
        if (append) {
          const seen = new Set(fixturesRef.current.map((f) => f.id));
          mergedFixtures = [
            ...fixturesRef.current,
            ...incomingList.filter((f) => !seen.has(f.id)),
          ];
          mergedEvals = { ...evaluationsRef.current, ...incomingEvals };
        }

        const serverTotal = typeof json.total === 'number' ? json.total : mergedFixtures.length;
        const serverTotalPages =
          typeof json.totalPages === 'number'
            ? json.totalPages
            : Math.max(1, Math.ceil(serverTotal / safeLimit));
        const serverHasMore =
          typeof json.hasMore === 'boolean' ? json.hasMore : targetPage < serverTotalPages;

        if (mergedFixtures.length > 0) {
          fixturesRef.current = mergedFixtures;
          evaluationsRef.current = mergedEvals;
          if (!swSavedCopyHeader) {
            writeSavedFixturesToStorage(storageKey, {
              fixtures: mergedFixtures,
              total: serverTotal,
              evaluations: mergedEvals,
              lastUpdated: json.lastUpdated || '',
              lastSyncTimestamp: json.lastSyncTimestamp || null,
              providerUsed: json.providerUsed,
              savedAt: new Date().toISOString(),
            });
          }
        }

        pageRef.current = targetPage;
        setPage(targetPage);
        setTotal(serverTotal);
        setTotalPages(serverTotalPages);
        setHasMore(serverHasMore);
        setFixtures(mergedFixtures);
        setEvaluations(mergedEvals);
        setLiveDataAvailable(Boolean(json.liveDataAvailable || mergedFixtures.length > 0));
        setIsDelayed(Boolean(json.isDelayed || swSavedCopyHeader));
        if (typeof json.staleLimitMinutes === 'number') {
          setStaleLimitMinutes(json.staleLimitMinutes);
        }
        setHasFreeFixturesSource(json.hasFreeFixturesSource !== false);
        setStoredHistoryMode(Boolean(json.storedHistoryMode));
        setLastSyncTimestamp(json.lastSyncTimestamp || null);
        setProviderUsed(json.providerUsed);
        setFailedProvider(json.failedProvider);
        setQuotaHeaders(json.quotaHeaders);
        setSkippedLeagues(Array.isArray(json.skippedLeagues) ? json.skippedLeagues : []);
        setFreeVisibleLimit(typeof json.freeVisibleLimit === 'number' ? json.freeVisibleLimit : null);
        setFreeTotalGames(typeof json.freeTotalGames === 'number' ? json.freeTotalGames : null);
        setLockedCount(typeof json.lockedCount === 'number' ? json.lockedCount : 0);
        setNextGameDate(typeof json.nextGameDate === 'string' ? json.nextGameDate : null);
        if (json.lastUpdated) {
          lastUpdatedRef.current = json.lastUpdated;
          setLastUpdated(json.lastUpdated);
        }

        const offlineFlag = typeof navigator !== 'undefined' && navigator.onLine === false;
        setIsOffline(offlineFlag);
        setServerStatus(swServerStatus);

        if (swSavedCopyHeader && mergedFixtures.length > 0) {
          setIsSavedCopy(true);
          setSavedCopyTimestamp(json.lastUpdated || undefined);
          setError(offlineFlag ? 'Offline' : swServerError || 'Server unavailable, showing saved copy');
        } else {
          setIsSavedCopy(false);
          setSavedCopyTimestamp(undefined);
          if (!json.storedHistoryMode && json.error && (json.isDelayed || mergedFixtures.length === 0)) {
            setError(json.error);
          } else {
            setError(undefined);
          }
        }
      } catch (err: any) {
        if (latestFilterKeyRef.current !== filterKey) {
          isStale = true;
          return;
        }
        if (!append) {
          const offlineFlag = typeof navigator !== 'undefined' && navigator.onLine === false;
          let reason = 'Offline';
          if (!offlineFlag) {
            const msg = err instanceof Error ? err.message : 'Network error';
            reason = msg.toLowerCase().includes('timeout')
              ? 'server timeout (504)'
              : `network error (${msg})`;
          }
          applySavedFallback(storageKey, reason, offlineFlag ? 503 : undefined, offlineFlag);
        }
      } finally {
        if (!isStale) {
          setIsLoading(false);
          setIsLoadingMore(false);
        }
      }
    },
    [normalizedCompId, status, sport, day, view, timeZone, safeLimit, applySavedFallback]
  );

  const load = useCallback(async () => {
    await fetchPage(1, false, false);
  }, [fetchPage]);

  const forceRefetch = useCallback(async () => {
    await fetchPage(1, false, true);
  }, [fetchPage]);

  const loadMore = useCallback(async () => {
    if (isLoadingMore || !hasMore) return;
    await fetchPage(pageRef.current + 1, true, true);
  }, [fetchPage, hasMore, isLoadingMore]);

  useIsoLayoutEffect(() => {
    const query = new URLSearchParams();
    query.set('sport', sport);
    query.set('page', '1');
    query.set('limit', String(safeLimit));
    if (normalizedCompId && normalizedCompId !== 'ALL') {
      query.set('competition_id', normalizedCompId);
    }
    if (status && status !== 'ALL') query.set('status', status);
    if (day && day !== 'ALL') query.set('day', day);
    if (view) query.set('view', view);
    if (timeZone) query.set('tz', timeZone);
    const requestUrl = `/api/v1/fixtures?${query.toString()}`;
    const cachedEntry = recentLiveFixtureResponses.get(requestUrl);
    // Show any recent list straight away (stale-while-revalidate): coming back from a match
    // analysis must not start from a blank skeleton. load() below refreshes it quietly.
    const hasFreshCache = Boolean(cachedEntry && cachedEntry.staleUntil > Date.now());

    const storageKey = getSavedFixturesKey(sport, normalizedCompId, status, day, view, timeZone);
    const stored = !hasFreshCache ? readSavedFixturesFromStorage(storageKey) : null;
    pageRef.current = 1;
    setPage(1);
    if (hasFreshCache && cachedEntry?.payload?.json && Array.isArray(cachedEntry.payload.json.data)) {
      const cList = cachedEntry.payload.json.data as Fixture[];
      const cEvals =
        cachedEntry.payload.json.evaluations && typeof cachedEntry.payload.json.evaluations === 'object'
          ? cachedEntry.payload.json.evaluations
          : {};
      fixturesRef.current = cList;
      evaluationsRef.current = cEvals;
      setFixtures(cList);
      setTotal(typeof cachedEntry.payload.json.total === 'number' ? cachedEntry.payload.json.total : cList.length);
      setEvaluations(cEvals);
      setIsLoading(false);
    } else if (stored) {
      fixturesRef.current = stored.fixtures;
      evaluationsRef.current = stored.evaluations || {};
      lastUpdatedRef.current = stored.lastUpdated || '';
      setFixtures(stored.fixtures);
      setTotal(stored.total ?? stored.fixtures.length);
      setEvaluations(stored.evaluations || {});
    } else {
      fixturesRef.current = [];
      evaluationsRef.current = {};
      lastUpdatedRef.current = '';
      setFixtures([]);
      setTotal(0);
      setEvaluations({});
    }
    load();
  }, [normalizedCompId, status, sport, day, view, timeZone, safeLimit, load]);

  return {
    fixtures,
    total,
    page,
    totalPages,
    hasMore,
    isLoading,
    isLoadingMore,
    liveDataAvailable,
    lastUpdated,
    lastSyncTimestamp,
    isDelayed,
    staleLimitMinutes,
    hasFreeFixturesSource,
    storedHistoryMode,
    error,
    serverStatus,
    isOffline,
    isSavedCopy,
    savedCopyTimestamp,
    providerUsed,
    failedProvider,
    quotaHeaders,
    skippedLeagues,
    evaluations,
    freeVisibleLimit,
    freeTotalGames,
    lockedCount,
    nextGameDate,
    refetch: forceRefetch,
    loadMore,
  };
}
