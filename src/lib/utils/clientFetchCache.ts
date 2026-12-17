interface CacheEntry<T> {
  data: T;
  status: number;
  expiresAt: number;
}

const memoryCache = new Map<string, CacheEntry<any>>();
const inflightRequests = new Map<string, Promise<CachedFetchResult<any>>>();

export interface CachedFetchResult<T> {
  ok: boolean;
  status: number;
  data: T | null;
  fromCache: boolean;
}

export interface CachedFetchOptions extends RequestInit {
  ttlMs?: number;
  bypassCache?: boolean;
}

export function bustClientFetchCache(urlPrefix?: string): void {
  if (!urlPrefix) {
    memoryCache.clear();
    return;
  }
  for (const key of Array.from(memoryCache.keys())) {
    if (key.startsWith(urlPrefix)) {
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
  const now = Date.now();

  if (method === 'GET' && !bypassCache) {
    const existing = memoryCache.get(cacheKey);
    if (existing && existing.expiresAt > now) {
      return {
        ok: existing.status >= 200 && existing.status < 300,
        status: existing.status,
        data: existing.data as T,
        fromCache: true,
      };
    }

    const pending = inflightRequests.get(cacheKey);
    if (pending) {
      return pending as Promise<CachedFetchResult<T>>;
    }
  }

  const exec = (async (): Promise<CachedFetchResult<T>> => {
    try {
      const response = await fetch(url, {
        ...fetchInit,
        headers: {
          Accept: 'application/json',
          ...(fetchInit.headers || {}),
        },
      });
      const data = (await response.json().catch(() => null)) as T | null;
      if (method === 'GET' && response.ok && ttlMs > 0) {
        memoryCache.set(cacheKey, {
          data,
          status: response.status,
          expiresAt: Date.now() + ttlMs,
        });
      }
      return {
        ok: response.ok,
        status: response.status,
        data,
        fromCache: false,
      };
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
