interface CacheEntry<T = any> {
  data: T;
  status: number;
  ok: boolean;
  expiresAt: number;
}

const memoryCache = new Map<string, CacheEntry<any>>();
const inflightRequests = new Map<string, Promise<CacheEntry<any>>>();

export interface CachedFetchResult<T = any> {
  ok: boolean;
  status: number;
  data: T | null;
  fromCache: boolean;
}

export async function cachedFetchJson<T = any>(
  url: string,
  options: RequestInit & { ttlMs?: number; bypassCache?: boolean } = {}
): Promise<CachedFetchResult<T>> {
  const { ttlMs = 60_000, bypassCache = false, ...fetchInit } = options;
  const method = String(fetchInit.method || 'GET').toUpperCase();
  const canCache = method === 'GET' && !bypassCache;
  const cacheKey = `${method}:${url}`;

  if (canCache) {
    const existing = memoryCache.get(cacheKey);
    if (existing && existing.expiresAt > Date.now()) {
      return {
        ok: existing.ok,
        status: existing.status,
        data: existing.data as T,
        fromCache: true,
      };
    }

    const inflight = inflightRequests.get(cacheKey);
    if (inflight) {
      const resolved = await inflight;
      return {
        ok: resolved.ok,
        status: resolved.status,
        data: resolved.data as T,
        fromCache: true,
      };
    }
  }

  const run = (async (): Promise<CacheEntry<T | null>> => {
    const res = await fetch(url, {
      ...fetchInit,
      cache: bypassCache ? 'no-store' : fetchInit.cache ?? 'default',
    });
    let data: T | null = null;
    try {
      data = (await res.json()) as T;
    } catch {
      data = null;
    }
    const entry: CacheEntry<T | null> = {
      ok: res.ok,
      status: res.status,
      data,
      expiresAt: Date.now() + Math.max(0, ttlMs),
    };
    if (method === 'GET' && res.ok && ttlMs > 0) {
      memoryCache.set(cacheKey, entry);
    }
    return entry;
  })();

  if (canCache) {
    inflightRequests.set(cacheKey, run);
  }

  try {
    const entry = await run;
    return {
      ok: entry.ok,
      status: entry.status,
      data: entry.data,
      fromCache: false,
    };
  } finally {
    if (canCache) {
      inflightRequests.delete(cacheKey);
    }
  }
}

export function bustClientFetchCache(prefix?: string): void {
  if (!prefix) {
    memoryCache.clear();
    return;
  }
  for (const key of Array.from(memoryCache.keys())) {
    if (key.includes(prefix)) {
      memoryCache.delete(key);
    }
  }
}
