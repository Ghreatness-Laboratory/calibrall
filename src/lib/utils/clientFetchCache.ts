export interface CachedFetchOptions extends RequestInit {
  ttlMs?: number;
  bypassCache?: boolean;
}

export interface CachedFetchResult<T> {
  ok: boolean;
  status: number;
  data: T | null;
  fromCache?: boolean;
}

interface CacheEntry {
  expiresAt: number;
  result: CachedFetchResult<any>;
}

const memoryCache = new Map<string, CacheEntry>();
const inflightRequests = new Map<string, Promise<CachedFetchResult<any>>>();

export function bustClientFetchCache(prefix?: string): void {
  if (!prefix) {
    memoryCache.clear();
    return;
  }
  for (const key of Array.from(memoryCache.keys())) {
    if (key.startsWith(prefix)) {
      memoryCache.delete(key);
    }
  }
}

export async function cachedFetchJson<T = any>(
  url: string,
  options?: CachedFetchOptions
): Promise<CachedFetchResult<T>> {
  const ttlMs = options?.ttlMs ?? 30_000;
  const bypassCache = Boolean(options?.bypassCache);
  const method = String(options?.method || 'GET').toUpperCase();
  const cacheKey = `${method}:${url}`;

  if (!bypassCache && method === 'GET' && ttlMs > 0) {
    const existing = memoryCache.get(cacheKey);
    if (existing && existing.expiresAt > Date.now()) {
      return { ...existing.result, fromCache: true };
    }
    const inflight = inflightRequests.get(cacheKey);
    if (inflight) {
      return inflight as Promise<CachedFetchResult<T>>;
    }
  }

  const runFetch = async (): Promise<CachedFetchResult<T>> => {
    try {
      const { ttlMs: _ttl, bypassCache: _bypass, ...fetchInit } = options || {};
      const res = await fetch(url, {
        ...fetchInit,
        cache: bypassCache ? 'no-store' : fetchInit.cache,
      });
      let data: T | null = null;
      try {
        data = (await res.json()) as T;
      } catch {
        data = null;
      }
      const result: CachedFetchResult<T> = {
        ok: res.ok,
        status: res.status,
        data,
        fromCache: false,
      };
      if (method === 'GET' && ttlMs > 0 && res.ok) {
        memoryCache.set(cacheKey, {
          expiresAt: Date.now() + ttlMs,
          result,
        });
      }
      return result;
    } catch {
      return {
        ok: false,
        status: 0,
        data: null,
        fromCache: false,
      };
    } finally {
      inflightRequests.delete(cacheKey);
    }
  };

  const promise = runFetch();
  if (!bypassCache && method === 'GET' && ttlMs > 0) {
    inflightRequests.set(cacheKey, promise);
  }
  return promise;
}
