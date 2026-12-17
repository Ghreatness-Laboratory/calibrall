export function chunkArray<T>(items: T[], size: number = 200): T[][] {
  if (!Array.isArray(items) || items.length === 0) return [];
  const safeSize = Math.max(1, Math.floor(size) || 200);
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += safeSize) {
    out.push(items.slice(i, i + safeSize));
  }
  return out;
}

export interface PaginatedQueryResult<T> {
  data: T[] | null;
  error: { message: string; code?: string } | null;
}

export async function fetchAllRows<T = any>(
  queryPage: (from: number, to: number) => PromiseLike<PaginatedQueryResult<T>>,
  pageSize: number = 1000
): Promise<{ data: T[]; error: { message: string; code?: string } | null }> {
  const safePageSize = Math.max(1, Math.min(1000, Math.floor(pageSize) || 1000));
  const allRows: T[] = [];
  let from = 0;

  for (let page = 0; page < 500; page++) {
    const to = from + safePageSize - 1;
    const res = await queryPage(from, to);
    if (res.error) {
      return { data: allRows, error: res.error };
    }
    const batch = Array.isArray(res.data) ? res.data : [];
    if (batch.length === 0) {
      break;
    }
    allRows.push(...batch);
    if (batch.length < safePageSize) {
      break;
    }
    from += safePageSize;
  }

  return { data: allRows, error: null };
}
