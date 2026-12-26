export function chunkArray<T>(items: T[], size = 100): T[][] {
  if (!Array.isArray(items) || items.length === 0) return [];
  const step = Math.max(1, Math.floor(size));
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += step) {
    out.push(items.slice(i, i + step));
  }
  return out;
}

export async function fetchAllRows<T = any>(
  queryFactory: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: any }>,
  pageSize = 1000,
  maxRows = 50000
): Promise<{ data: T[]; error: any }> {
  const all: T[] = [];
  let from = 0;
  while (from < maxRows) {
    const to = from + pageSize - 1;
    const { data, error } = await queryFactory(from, to);
    if (error) {
      return { data: all, error };
    }
    const rows = Array.isArray(data) ? data : [];
    if (rows.length === 0) break;
    all.push(...rows);
    if (rows.length < pageSize) break;
    from += pageSize;
  }
  return { data: all, error: null };
}
