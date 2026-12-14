export interface CachedFetchOptions {
  ttlMs?: number;
  bypassCache?: boolean;
  headers?: HeadersInit;
}

export interface CachedFetchResult<T> {
  ok: boolean;
  status: number;
  data: T | null;
  fromCache: boolean;
}

interface CacheEntry {
  data: unknown;
  status: number;
  ok: boolean;
  expiresAt: number;
}

const memoryCache = new Map<string, CacheEntry>();
const inFlightRequests = new Map<string, Promise<CachedFetchResult<any>>>();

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
  options: CachedFetchOptions = {}
): Promise<CachedFetchResult<T>> {
  const ttlMs = typeof options.ttlMs === 'number' ? options.ttlMs : 60_000;
  const now = Date.now();

  if (!options.bypassCache && ttlMs > 0) {
    const cached = memoryCache.get(url);
    if (cached && cached.expiresAt > now) {
      return {
        ok: cached.ok,
        status: cached.status,
        data: cached.data as T,
        fromCache: true,
      };
    }
  }

  if (!options.bypassCache) {
    const existing = inFlightRequests.get(url);
    if (existing) {
      return existing as Promise<CachedFetchResult<T>>;
    }
  }

  const requestPromise = (async (): Promise<CachedFetchResult<T>> => {
    try {
      const res = await fetch(url, {
        cache: 'no-store',
        headers: options.headers,
      });
      const data = (await res.json().catch(() => null)) as T | null;
      if (res.ok && ttlMs > 0) {
        memoryCache.set(url, {
          data,
          status: res.status,
          ok: res.ok,
          expiresAt: Date.now() + ttlMs,
        });
      }
      return {
        ok: res.ok,
        status: res.status,
        data,
        fromCache: false,
      };
    } finally {
      inFlightRequests.delete(url);
    }
  })();

  if (!options.bypassCache) {
    inFlightRequests.set(url, requestPromise);
  }

  return requestPromise;
}
