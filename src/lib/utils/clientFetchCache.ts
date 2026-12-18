// In-memory client fetch cache with TTL and in-flight request deduplication

interface CacheEntry<T = any> {
  expiresAt: number;
  ok: boolean;
  status: number;
  data: T | null;
}

export interface CachedFetchResult<T = any> {
  ok: boolean;
  status: number;
  data: T | null;
  fromCache: boolean;
}

export interface CachedFetchOptions {
  ttlMs?: number;
  bypassCache?: boolean;
  fetchInit?: RequestInit;
}

const responseCache = new Map<string, CacheEntry>();
const inFlightRequests = new Map<string, Promise<CachedFetchResult<any>>>();

export function bustClientFetchCache(urlPrefix?: string): void {
  if (!urlPrefix) {
    responseCache.clear();
    return;
  }
  for (const key of Array.from(responseCache.keys())) {
    if (key.startsWith(urlPrefix)) {
      responseCache.delete(key);
    }
  }
}

export async function cachedFetchJson<T = any>(
  url: string,
  options: CachedFetchOptions = {}
): Promise<CachedFetchResult<T>> {
  const ttlMs = typeof options.ttlMs === 'number' ? Math.max(0, options.ttlMs) : 60_000;
  const bypassCache = Boolean(options.bypassCache);
  const now = Date.now();

  if (!bypassCache && ttlMs > 0) {
    const cached = responseCache.get(url);
    if (cached && cached.expiresAt > now) {
      return {
        ok: cached.ok,
        status: cached.status,
        data: cached.data as T | null,
        fromCache: true,
      };
    }
  }

  if (!bypassCache) {
    const existing = inFlightRequests.get(url);
    if (existing) {
      return existing as Promise<CachedFetchResult<T>>;
    }
  }

  const run = (async (): Promise<CachedFetchResult<T>> => {
    try {
      const res = await fetch(url, {
        cache: 'no-store',
        ...options.fetchInit,
      });
      let parsed: T | null = null;
      try {
        parsed = (await res.json()) as T;
      } catch {
        parsed = null;
      }

      if (res.ok && ttlMs > 0) {
        if (responseCache.size > 200) {
          const oldestKey = responseCache.keys().next().value;
          if (oldestKey) responseCache.delete(oldestKey);
        }
        responseCache.set(url, {
          expiresAt: Date.now() + ttlMs,
          ok: res.ok,
          status: res.status,
          data: parsed,
        });
      }

      return {
        ok: res.ok,
        status: res.status,
        data: parsed,
        fromCache: false,
      };
    } finally {
      inFlightRequests.delete(url);
    }
  })();

  if (!bypassCache) {
    inFlightRequests.set(url, run);
  }
  return run;
}
