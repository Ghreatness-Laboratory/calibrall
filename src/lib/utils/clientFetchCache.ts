interface CacheEntry<T> {
  data: T;
  ok: boolean;
  status: number;
  expiresAt: number;
}

const memoryCache = new Map<string, CacheEntry<any>>();
const inFlightRequests = new Map<string, Promise<{ ok: boolean; status: number; data: any }>>();

export interface CachedFetchOptions extends RequestInit {
  ttlMs?: number;
  bypassCache?: boolean;
}

export async function cachedFetchJson<T = any>(
  url: string,
  options: CachedFetchOptions = {}
): Promise<{ ok: boolean; status: number; data: T | null }> {
  const { ttlMs = 60_000, bypassCache = false, ...fetchInit } = options;
  const method = (fetchInit.method || 'GET').toUpperCase();
  const cacheKey = `${method}:${url}`;

  if (!bypassCache && method === 'GET') {
    const hit = memoryCache.get(cacheKey);
    if (hit && hit.expiresAt > Date.now()) {
      return { ok: hit.ok, status: hit.status, data: hit.data };
    }
    const existing = inFlightRequests.get(cacheKey);
    if (existing) {
      return existing;
    }
  }

  const exec = async (): Promise<{ ok: boolean; status: number; data: T | null }> => {
    try {
      const res = await fetch(url, {
        ...fetchInit,
        headers: {
          Accept: 'application/json',
          ...(fetchInit.headers || {}),
        },
      });
      let parsed: T | null = null;
      try {
        parsed = (await res.json()) as T;
      } catch {
        parsed = null;
      }
      if (method === 'GET' && res.ok && ttlMs > 0) {
        memoryCache.set(cacheKey, {
          ok: res.ok,
          status: res.status,
          data: parsed,
          expiresAt: Date.now() + ttlMs,
        });
      }
      return { ok: res.ok, status: res.status, data: parsed };
    } finally {
      inFlightRequests.delete(cacheKey);
    }
  };

  if (method === 'GET' && !bypassCache) {
    const promise = exec();
    inFlightRequests.set(cacheKey, promise);
    return promise;
  }

  return exec();
}

export function bustClientFetchCache(prefixOrUrl?: string): void {
  if (!prefixOrUrl) {
    memoryCache.clear();
    return;
  }
  for (const key of Array.from(memoryCache.keys())) {
    if (key.includes(prefixOrUrl)) {
      memoryCache.delete(key);
    }
  }
}
