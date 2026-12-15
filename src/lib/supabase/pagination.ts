export function chunkArray<T>(items: T[], chunkSize: number): T[][] {
  if (!Array.isArray(items) || items.length === 0) return [];
  const size = Math.max(1, Math.floor(chunkSize));
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

export async function fetchAllRows<T = any>(
  fetchPage: (
    from: number,
    to: number
  ) => PromiseLike<{ data: T[] | null; error: any }>,
  pageSize: number = 1000
): Promise<{ data: T[]; error: any }> {
  const size = Math.max(1, Math.min(1000, Math.floor(pageSize)));
  const all: T[] = [];
  let from = 0;

  while (true) {
    const to = from + size - 1;
    const { data, error } = await fetchPage(from, to);
    if (error) {
      return { data: all, error };
    }
    const rows = Array.isArray(data) ? data : [];
    all.push(...rows);
    if (rows.length < size) {
      break;
    }
    from += size;
    if (from > 200_000) {
      break;
    }
  }

  return { data: all, error: null };
}
