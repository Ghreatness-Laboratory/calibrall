export function chunkArray<T>(items: T[], size: number = 200): T[][] {
  if (!Array.isArray(items) || items.length === 0) return [];
  const step = Math.max(1, Math.floor(size));
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += step) {
    out.push(items.slice(i, i + step));
  }
  return out;
}

export async function fetchAllRows<T = Record<string, any>>(
  buildPageQuery: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: any }>,
  pageSize: number = 1000,
  maxRows: number = 50_000
): Promise<{ data: T[]; error: any }> {
  const results: T[] = [];
  const step = Math.max(1, Math.floor(pageSize));
  let from = 0;

  while (results.length < maxRows) {
    const to = from + step - 1;
    const { data, error } = await buildPageQuery(from, to);
    if (error) {
      return { data: results, error };
    }
    if (!Array.isArray(data) || data.length === 0) {
      break;
    }
    results.push(...data);
    if (data.length < step) {
      break;
    }
    from += step;
  }

  return { data: results, error: null };
}
