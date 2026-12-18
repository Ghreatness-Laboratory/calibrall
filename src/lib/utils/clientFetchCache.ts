export interface CachedFetchResult<T> {
  ok: boolean;
  status: number;
  data: T | null;
  fromCache?: boolean;
}

interface CacheEntry<T> {
  expiresAt: number;
  result: CachedFetchResult<T>;
}

const memoryCache = new Map<string, CacheEntry<any>>();
const inflightRequests = new Map<string, Promise<CachedFetchResult<any>>>();

export function bustClientFetchCache(prefixOrExact?: string): void {
  if (!prefixOrExact) {
    memoryCache.clear();
    return;
  }
  for (const key of memoryCache.keys()) {
    if (key === prefixOrExact || key.startsWith(prefixOrExact)) {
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
      return { ...hit.result, fromCache: true };
    }
    const inflight = inflightRequests.get(url);
    if (inflight) {
      return inflight;
    }
  }

  const run = (async (): Promise<CachedFetchResult<T>> => {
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
          expiresAt: Date.now() + ttlMs,
          result,
        });
      }
      return result;
    } finally {
      inflightRequests.delete(url);
    }
  })();

  if (!bypassCache && ttlMs > 0) {
    inflightRequests.set(url, run);
  }
  return run;
}
