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
  queryPage: (
    from: number,
    to: number
  ) => PromiseLike<{ data: T[] | null; error: any }> | { data: T[] | null; error: any },
  pageSize: number = 1000,
  maxRows: number = 100_000
): Promise<{ data: T[]; error: any }> {
  const all: T[] = [];
  let offset = 0;
  const step = Math.max(1, Math.floor(pageSize));

  while (offset < maxRows) {
    const { data, error } = await queryPage(offset, offset + step - 1);
    if (error) {
      return { data: all, error };
    }
    if (!Array.isArray(data) || data.length === 0) {
      break;
    }
    all.push(...data);
    if (data.length < step) {
      break;
    }
    offset += data.length;
  }

  return { data: all, error: null };
}
