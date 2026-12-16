export function chunkArray<T>(items: T[], size: number = 200): T[][] {
  if (!Array.isArray(items) || items.length === 0) return [];
  const safeSize = Math.max(1, Math.floor(size));
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += safeSize) {
    chunks.push(items.slice(i, i + safeSize));
  }
  return chunks;
}

export async function fetchAllRows<T = any>(
  fetchPage: (
    from: number,
    to: number
  ) => PromiseLike<{ data: T[] | null; error: { message?: string } | null }>,
  pageSize: number = 1000,
  maxRows: number = 50_000
): Promise<{ data: T[]; error: { message?: string } | null }> {
  const safePageSize = Math.max(1, Math.floor(pageSize));
  const collected: T[] = [];
  let offset = 0;

  while (offset < maxRows) {
    const to = offset + safePageSize - 1;
    const res = await fetchPage(offset, to);
    if (res.error) {
      return { data: collected, error: res.error };
    }
    const batch = Array.isArray(res.data) ? res.data : [];
    collected.push(...batch);
    if (batch.length < safePageSize) {
      break;
    }
    offset += safePageSize;
  }

  return { data: collected, error: null };
}
