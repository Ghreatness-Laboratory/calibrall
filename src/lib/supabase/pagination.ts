export function chunkArray<T>(items: T[], size: number): T[][] {
  if (!Array.isArray(items) || items.length === 0) return [];
  const safeSize = Math.max(1, Math.floor(size) || 1);
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += safeSize) {
    chunks.push(items.slice(i, i + safeSize));
  }
  return chunks;
}

export async function fetchAllRows<T = any>(
  queryFn: (
    from: number,
    to: number
  ) =>
    | PromiseLike<{ data: any; error: any }>
    | { data: any; error: any },
  pageSize: number = 1000
): Promise<{ data: T[]; error: any }> {
  const safePageSize = Math.max(1, Math.floor(pageSize) || 1000);
  const all: T[] = [];
  let from = 0;

  for (let page = 0; page < 500; page++) {
    const to = from + safePageSize - 1;
    const { data, error } = await queryFn(from, to);
    if (error) {
      return { data: all, error };
    }
    const batch = Array.isArray(data) ? data : [];
    all.push(...batch);
    if (batch.length < safePageSize) {
      break;
    }
    from += safePageSize;
  }

  return { data: all, error: null };
}
