export function chunkArray<T>(items: T[], size: number = 200): T[][] {
  if (!Array.isArray(items) || items.length === 0) return [];
  const step = Math.max(1, Math.floor(size));
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += step) {
    chunks.push(items.slice(i, i + step));
  }
  return chunks;
}

export async function fetchAllRows<T = any>(
  fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error?: any } | any> | any,
  pageSize: number = 1000,
  maxRows: number = 50000
): Promise<{ data: T[]; error: any }> {
  const allRows: T[] = [];
  let from = 0;
  let lastError: any = null;

  while (from < maxRows) {
    const to = from + pageSize - 1;
    const result = await fetchPage(from, to);
    if (result?.error) {
      lastError = result.error;
      break;
    }
    const batch = Array.isArray(result?.data) ? result.data : [];
    if (batch.length === 0) break;
    allRows.push(...batch);
    if (batch.length < pageSize) break;
    from += pageSize;
  }

  return { data: allRows, error: lastError };
}
