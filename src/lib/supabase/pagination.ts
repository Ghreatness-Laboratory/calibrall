export function chunkArray<T>(items: readonly T[], size: number): T[][] {
  const safeSize = Math.max(1, Math.floor(size));
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += safeSize) {
    out.push(items.slice(i, i + safeSize));
  }
  return out;
}

export async function fetchAllRows<T = any>(
  fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: any }>,
  pageSize: number = 1000,
  maxRows: number = 50_000
): Promise<{ data: T[]; error: any }> {
  const all: T[] = [];
  let from = 0;
  const step = Math.max(1, Math.min(5000, Math.floor(pageSize)));

  while (all.length < maxRows) {
    const to = from + step - 1;
    const res = await fetchPage(from, to);
    if (res?.error) {
      return { data: all, error: res.error };
    }
    const batch = Array.isArray(res?.data) ? res.data : [];
    if (batch.length === 0) break;
    all.push(...batch);
    if (batch.length < step) break;
    from += step;
  }

  return { data: all, error: null };
}
