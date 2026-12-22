export function chunkArray<T>(items: T[], size: number = 100): T[][] {
  if (!Array.isArray(items) || items.length === 0) return [];
  const step = Math.max(1, Math.floor(size));
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += step) {
    out.push(items.slice(i, i + step));
  }
  return out;
}

export async function fetchAllRows<T = any>(
  fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error?: any }>,
  pageSize: number = 1000,
  maxRows: number = 100000
): Promise<{ data: T[]; error: any }> {
  const rows: T[] = [];
  let offset = 0;
  try {
    while (offset < maxRows) {
      const res = await fetchPage(offset, offset + pageSize - 1);
      if (res?.error) {
        return { data: rows, error: res.error };
      }
      const batch = Array.isArray(res?.data) ? res.data : [];
      rows.push(...batch);
      if (batch.length < pageSize) break;
      offset += batch.length;
    }
    return { data: rows, error: null };
  } catch (error) {
    return { data: rows, error };
  }
}
