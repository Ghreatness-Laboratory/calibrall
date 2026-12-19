export function chunkArray<T>(items: T[], size: number): T[][] {
  if (!Array.isArray(items) || items.length === 0) return [];
  const chunkSize = Math.max(1, Math.floor(size));
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    out.push(items.slice(i, i + chunkSize));
  }
  return out;
}

export async function fetchAllRows<T = any>(
  queryPage: (from: number, to: number) => PromiseLike<{ data: any[] | null; error: any }>,
  pageSize: number = 1000,
  maxRows: number = 50_000
): Promise<{ data: T[]; error: any }> {
  const all: T[] = [];
  let from = 0;

  while (all.length < maxRows) {
    const to = from + pageSize - 1;
    const { data, error } = await queryPage(from, to);
    if (error) {
      return { data: all, error };
    }
    const batch = Array.isArray(data) ? data : [];
    if (batch.length === 0) break;
    all.push(...batch);
    if (batch.length < pageSize) break;
    from += pageSize;
  }

  return { data: all, error: null };
}
