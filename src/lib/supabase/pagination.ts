export function chunkArray<T>(items: T[], size: number = 200): T[][] {
  if (!Array.isArray(items) || items.length === 0) return [];
  const chunkSize = Math.max(1, Math.floor(size));
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    out.push(items.slice(i, i + chunkSize));
  }
  return out;
}

export async function fetchAllRows<T = any>(
  buildQuery: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: any }> | any,
  options?: { pageSize?: number; maxRows?: number } | number
): Promise<{ data: T[]; error: any }> {
  const pageSize = typeof options === 'number' ? Math.max(1, options) : Math.max(1, options?.pageSize ?? 1000);
  const maxRows = typeof options === 'number' ? 50_000 : options?.maxRows ?? 50_000;
  const rows: T[] = [];
  let offset = 0;
  let lastError: any = null;

  while (rows.length < maxRows) {
    const to = offset + pageSize - 1;
    const res = await buildQuery(offset, to);
    const data = Array.isArray(res?.data) ? (res.data as T[]) : [];
    if (res?.error) {
      lastError = res.error;
      break;
    }
    if (data.length === 0) break;
    rows.push(...data);
    if (data.length < pageSize) break;
    offset += pageSize;
  }

  return {
    data: rows.slice(0, maxRows),
    error: rows.length > 0 ? null : lastError,
  };
}
