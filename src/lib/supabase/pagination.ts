export function chunkArray<T>(items: readonly T[], chunkSize: number): T[][] {
  const size = Math.max(1, Math.floor(chunkSize));
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

export async function fetchAllRows<T = any>(
  queryPage: (from: number, to: number) => PromiseLike<{ data: any[] | null; error: any }> | { data: any[] | null; error: any },
  pageSize: number = 1000
): Promise<{ data: T[]; error: any }> {
  const all: T[] = [];
  let from = 0;
  const maxPages = 500;

  for (let page = 0; page < maxPages; page++) {
    const to = from + pageSize - 1;
    const res = await queryPage(from, to);
    if (res?.error) {
      return { data: all, error: res.error };
    }
    const rows = Array.isArray(res?.data) ? res.data : [];
    if (rows.length === 0) break;
    all.push(...rows);
    if (rows.length < pageSize) break;
    from += pageSize;
  }

  return { data: all, error: null };
}
