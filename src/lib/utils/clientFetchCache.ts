export interface CachedFetchResult<T = any> {
  ok: boolean;
  status: number;
  data: T | null;
  error?: string;
  fromCache?: boolean;
}

interface CacheEntry {
  result: CachedFetchResult<any>;
  expiresAt: number;
}

const responseCache = new Map<string, CacheEntry>();
const inflightRequests = new Map<string, Promise<CachedFetchResult<any>>>();

export function bustClientFetchCache(prefixOrKey?: string): void {
  if (!prefixOrKey) {
    responseCache.clear();
    return;
  }
  for (const key of Array.from(responseCache.keys())) {
    if (key.includes(prefixOrKey)) {
      responseCache.delete(key);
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
  const ttlMs = options?.ttlMs ?? 30_000;
  const bypass = Boolean(options?.bypassCache);
  const now = Date.now();

  if (!bypass && ttlMs > 0) {
    const cached = responseCache.get(url);
    if (cached && cached.expiresAt > now) {
      return { ...cached.result, fromCache: true };
    }
  }

  if (!bypass) {
    const pending = inflightRequests.get(url);
    if (pending) {
      return pending as Promise<CachedFetchResult<T>>;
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
        ...(res.ok ? {} : { error: (data as any)?.error || `HTTP ${res.status}` }),
      };
      if (res.ok && ttlMs > 0) {
        responseCache.set(url, {
          result,
          expiresAt: Date.now() + ttlMs,
        });
      }
      return result;
    } catch (err: any) {
      return {
        ok: false,
        status: 0,
        data: null,
        error: err?.message || 'Network request failed',
      };
    } finally {
      inflightRequests.delete(url);
    }
  })();

  if (!bypass) {
    inflightRequests.set(url, run);
  }
  return run;
}
