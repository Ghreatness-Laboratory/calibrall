// Client-side fetch deduplication + short memory TTL cache.
// Prevents duplicate concurrent API requests within one view and repeated mount fetches.

interface CachedJsonEntry {
  data: any;
  status: number;
  expiresAt: number;
}

const inFlightJsonRequests = new Map<string, Promise<{ ok: boolean; status: number; data: any }>>();
const memoryJsonCache = new Map<string, CachedJsonEntry>();

export async function cachedFetchJson<T = any>(
  url: string,
  options?: {
    ttlMs?: number;
    bypassCache?: boolean;
    fetchInit?: RequestInit;
  }
): Promise<{ ok: boolean; status: number; data: T | null }> {
  const ttlMs = options?.ttlMs ?? 120_000;
  const bypass = Boolean(options?.bypassCache);
  const now = Date.now();

  if (!bypass && ttlMs > 0) {
    const cached = memoryJsonCache.get(url);
    if (cached && cached.expiresAt > now) {
      return { ok: true, status: cached.status, data: cached.data as T };
    }
    if (cached && cached.expiresAt <= now) {
      memoryJsonCache.delete(url);
    }
  }

  const existingInFlight = inFlightJsonRequests.get(url);
  if (existingInFlight && !bypass) {
    return (await existingInFlight) as { ok: boolean; status: number; data: T | null };
  }

  const promise = (async () => {
    try {
      const res = await fetch(url, {
        credentials: 'same-origin',
        ...(options?.fetchInit || {}),
      });
      const text = await res.text();
      let parsed: any = null;
      try {
        parsed = text ? JSON.parse(text) : null;
      } catch {
        parsed = null;
      }

      if (res.ok && parsed !== null && ttlMs > 0) {
        if (memoryJsonCache.size > 120) {
          const oldestKey = memoryJsonCache.keys().next().value;
          if (oldestKey) memoryJsonCache.delete(oldestKey);
        }
        memoryJsonCache.set(url, {
          data: parsed,
          status: res.status,
          expiresAt: Date.now() + ttlMs,
        });
      }

      return { ok: res.ok, status: res.status, data: parsed };
    } finally {
      inFlightJsonRequests.delete(url);
    }
  })();

  inFlightJsonRequests.set(url, promise);
  return (await promise) as { ok: boolean; status: number; data: T | null };
}

export function bustClientFetchCache(urlPrefix?: string): void {
  if (!urlPrefix) {
    memoryJsonCache.clear();
    return;
  }
  for (const key of Array.from(memoryJsonCache.keys())) {
    if (key.startsWith(urlPrefix)) {
      memoryJsonCache.delete(key);
    }
  }
}
