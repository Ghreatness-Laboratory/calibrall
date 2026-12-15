export async function fetchAllRows<T = any>(
  fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: any }>,
  pageSize: number = 1000
): Promise<{ data: T[]; error: any }> {
  const safePageSize = Math.max(1, Math.min(5000, Math.floor(pageSize)));
  const all: T[] = [];
  let from = 0;

  while (true) {
    const to = from + safePageSize - 1;
    const res = await fetchPage(from, to);
    if (res.error) {
      return { data: all, error: res.error };
    }
    const rows = Array.isArray(res.data) ? res.data : [];
    all.push(...rows);
    if (rows.length < safePageSize) {
      break;
    }
    from += safePageSize;
  }

  return { data: all, error: null };
}

export function chunkArray<T>(items: T[], size: number = 200): T[][] {
  if (!Array.isArray(items) || items.length === 0) return [];
  const safeSize = Math.max(1, Math.floor(size));
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += safeSize) {
    chunks.push(items.slice(i, i + safeSize));
  }
  return chunks;
}
