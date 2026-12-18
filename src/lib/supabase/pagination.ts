export function chunkArray<T>(items: T[], chunkSize: number = 250): T[][] {
  if (!Array.isArray(items) || items.length === 0) return [];
  const size = Math.max(1, Math.floor(chunkSize));
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

export async function fetchAllRows<T = any>(
  fetchPage: (from: number, to: number) => Promise<{ data: T[] | null; error: any }> | any,
  pageSize: number = 1000,
  maxRows: number = 25000
): Promise<{ data: T[]; error: any }> {
  const all: T[] = [];
  let offset = 0;

  while (offset < maxRows) {
    const res = await fetchPage(offset, offset + pageSize - 1);
    if (res?.error) {
      return { data: all, error: res.error };
    }
    const rows: T[] = Array.isArray(res?.data) ? res.data : [];
    all.push(...rows);
    if (rows.length < pageSize) {
      break;
    }
    offset += pageSize;
  }

  return { data: all, error: null };
}
