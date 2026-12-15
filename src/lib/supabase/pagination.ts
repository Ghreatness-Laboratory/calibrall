export function chunkArray<T>(items: T[], chunkSize: number): T[][] {
  if (!Array.isArray(items) || items.length === 0) return [];
  const size = Math.max(1, Math.floor(chunkSize));
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

export async function fetchAllRows<T = any>(
  fetchPage: (
    from: number,
    to: number
  ) => PromiseLike<{ data: any; error: any }>,
  pageSize: number = 1000
): Promise<{ data: T[]; error: any }> {
  const safePageSize = Math.max(1, Math.floor(pageSize));
  const allRows: T[] = [];
  let from = 0;

  while (true) {
    const to = from + safePageSize - 1;
    const { data, error } = await fetchPage(from, to);
    if (error) {
      return { data: allRows, error };
    }
    const batch = Array.isArray(data) ? data : [];
    allRows.push(...batch);
    if (batch.length < safePageSize) {
      break;
    }
    from += safePageSize;
  }

  return { data: allRows, error: null };
}
