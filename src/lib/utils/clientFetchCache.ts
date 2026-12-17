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
  fromCache?: boolean;
}

const memoryCache = new Map<string, CacheEntry<any>>();
const inFlightRequests = new Map<string, Promise<CachedFetchResult<any>>>();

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
  options?: {
    ttlMs?: number;
    bypassCache?: boolean;
    fetchInit?: RequestInit;
  }
): Promise<CachedFetchResult<T>> {
  const ttlMs = options?.ttlMs ?? 60_000;
  const bypassCache = Boolean(options?.bypassCache);
  const now = Date.now();

  if (!bypassCache && ttlMs > 0) {
    const hit = memoryCache.get(url);
    if (hit && hit.expiresAt > now) {
      return {
        ok: hit.ok,
        status: hit.status,
        data: hit.data as T | null,
        fromCache: true,
      };
    }
  } else if (bypassCache) {
    memoryCache.delete(url);
  }

  const existingInFlight = !bypassCache ? inFlightRequests.get(url) : undefined;
  if (existingInFlight) {
    return existingInFlight as Promise<CachedFetchResult<T>>;
  }

  const requestPromise = (async (): Promise<CachedFetchResult<T>> => {
    try {
      const res = await fetch(url, {
        cache: 'no-store',
        ...(options?.fetchInit || {}),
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
      if (res.ok && ttlMs > 0) {
        memoryCache.set(url, {
          ok: true,
          status: res.status,
          data,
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
      inFlightRequests.delete(url);
    }
  })();

  inFlightRequests.set(url, requestPromise);
  return requestPromise;
}
