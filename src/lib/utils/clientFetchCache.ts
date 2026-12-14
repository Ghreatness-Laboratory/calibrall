export interface CachedFetchOptions extends RequestInit {
  ttlMs?: number;
  bypassCache?: boolean;
}

export interface CachedFetchResult<T> {
  ok: boolean;
  status: number;
  data: T | null;
  fromCache: boolean;
}

interface CacheEntry<T> {
  data: T | null;
  status: number;
  ok: boolean;
  expiresAt: number;
}

const memoryCache = new Map<string, CacheEntry<any>>();
const inflightRequests = new Map<string, Promise<CachedFetchResult<any>>>();

export function bustClientFetchCache(prefixOrUrl?: string): void {
  if (!prefixOrUrl) {
    memoryCache.clear();
    return;
  }
  for (const key of Array.from(memoryCache.keys())) {
    if (key === prefixOrUrl || key.startsWith(prefixOrUrl)) {
      memoryCache.delete(key);
    }
  }
}

export async function cachedFetchJson<T = any>(
  url: string,
  options: CachedFetchOptions = {}
): Promise<CachedFetchResult<T>> {
  const { ttlMs = 60_000, bypassCache = false, ...fetchInit } = options;
  const method = String(fetchInit.method || 'GET').toUpperCase();
  const cacheKey = `${method}:${url}`;

  if (!bypassCache && method === 'GET') {
    const cached = memoryCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return {
        ok: cached.ok,
        status: cached.status,
        data: cached.data as T | null,
        fromCache: true,
      };
    }

    const inflight = inflightRequests.get(cacheKey);
    if (inflight) {
      return inflight as Promise<CachedFetchResult<T>>;
    }
  }

  const exec = (async (): Promise<CachedFetchResult<T>> => {
    try {
      const res = await fetch(url, {
        ...fetchInit,
        cache: bypassCache ? 'no-store' : fetchInit.cache,
      });
      let parsed: T | null = null;
      try {
        parsed = (await res.json()) as T;
      } catch {
        parsed = null;
      }

      const result: CachedFetchResult<T> = {
        ok: res.ok,
        status: res.status,
        data: parsed,
        fromCache: false,
      };

      if (res.ok && method === 'GET' && ttlMs > 0) {
        memoryCache.set(cacheKey, {
          data: parsed,
          status: res.status,
          ok: res.ok,
          expiresAt: Date.now() + ttlMs,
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
  })();

  if (method === 'GET' && !bypassCache) {
    inflightRequests.set(cacheKey, exec);
  }

  return exec;
}
