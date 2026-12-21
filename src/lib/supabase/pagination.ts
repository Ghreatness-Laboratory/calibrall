export function chunkArray<T>(items: T[], size: number): T[][] {
  const safeSize = Math.max(1, Math.floor(size));
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += safeSize) {
    chunks.push(items.slice(i, i + safeSize));
  }
  return chunks;
}

export async function fetchAllRows<T = any>(
  buildQuery: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: any }>,
  pageSize: number = 1000,
  maxRows: number = 50_000
): Promise<{ data: T[]; error: any }> {
  const safePageSize = Math.max(1, Math.floor(pageSize));
  const allRows: T[] = [];
  let from = 0;

  while (allRows.length < maxRows) {
    const to = from + safePageSize - 1;
    const { data, error } = await buildQuery(from, to);
    if (error) {
      return { data: allRows, error };
    }
    if (!Array.isArray(data) || data.length === 0) {
      break;
    }
    allRows.push(...data);
    if (data.length < safePageSize) {
      break;
    }
    from += safePageSize;
  }

  return { data: allRows, error: null };
}
