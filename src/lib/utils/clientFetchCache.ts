'use client';

interface CacheEntry<T = any> {
  expiresAt: number;
  value: { ok: boolean; status: number; data: T | null };
}

const memoryCache = new Map<string, CacheEntry>();
const inFlightRequests = new Map<string, Promise<{ ok: boolean; status: number; data: any }>>();

export async function cachedFetchJson<T = any>(
  url: string,
  options?: {
    ttlMs?: number;
    bypassCache?: boolean;
    fetchInit?: RequestInit;
  }
): Promise<{ ok: boolean; status: number; data: T | null }> {
  const ttlMs = options?.ttlMs ?? 30_000;
  const bypassCache = Boolean(options?.bypassCache);
  const now = Date.now();

  if (!bypassCache && ttlMs > 0) {
    const existing = memoryCache.get(url);
    if (existing && existing.expiresAt > now) {
      return existing.value as { ok: boolean; status: number; data: T | null };
    }
  }

  if (!bypassCache) {
    const pending = inFlightRequests.get(url);
    if (pending) {
      return pending as Promise<{ ok: boolean; status: number; data: T | null }>;
    }
  }

  const reqPromise = (async () => {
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
      const result = { ok: res.ok, status: res.status, data };
      if (res.ok && ttlMs > 0) {
        memoryCache.set(url, {
          expiresAt: Date.now() + ttlMs,
          value: result,
        });
      }
      return result;
    } catch {
      return { ok: false, status: 0, data: null };
    } finally {
      inFlightRequests.delete(url);
    }
  })();

  if (!bypassCache) {
    inFlightRequests.set(url, reqPromise);
  }

  return reqPromise;
}

export function bustClientFetchCache(prefixOrUrl?: string): void {
  if (!prefixOrUrl) {
    memoryCache.clear();
    return;
  }
  const keys = Array.from(memoryCache.keys());
  for (const k of keys) {
    if (k === prefixOrUrl || k.startsWith(prefixOrUrl)) {
      memoryCache.delete(k);
    }
  }
}
