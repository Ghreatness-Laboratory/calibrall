export type DayFilterType = 'ALL' | 'today' | 'tomorrow' | 'weekend' | 'next7';

function toUtcYmd(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function computeRequestDateWindow(daysAhead: number = 14): {
  dateFrom: string;
  dateTo: string;
  datesList: string[];
} {
  const safeDays = Math.max(0, Math.min(60, Math.floor(Number(daysAhead) || 14)));
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);

  const datesList: string[] = [];
  for (let i = 0; i <= safeDays; i++) {
    const cur = new Date(start.getTime() + i * 86_400_000);
    datesList.push(toUtcYmd(cur));
  }

  return {
    dateFrom: datesList[0],
    dateTo: datesList[datesList.length - 1],
    datesList,
  };
}

export function matchesDayFilter(isoOrDate: string | null | undefined, filter: DayFilterType | string): boolean {
  const norm = String(filter || 'ALL').trim().toLowerCase();
  if (!norm || norm === 'all') return true;
  if (!isoOrDate) return false;

  const parsed = new Date(isoOrDate);
  if (Number.isNaN(parsed.getTime())) return false;

  const targetYmd = toUtcYmd(parsed);
  const now = new Date();
  const todayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const todayYmd = toUtcYmd(todayStart);

  if (norm === 'today') {
    return targetYmd === todayYmd;
  }

  if (norm === 'tomorrow') {
    const tomorrow = new Date(todayStart.getTime() + 86_400_000);
    return targetYmd === toUtcYmd(tomorrow);
  }

  if (norm === 'next7') {
    const startMs = todayStart.getTime();
    const endMs = startMs + 7 * 86_400_000 - 1;
    const tMs = parsed.getTime();
    return tMs >= startMs && tMs <= endMs;
  }

  if (norm === 'weekend') {
    const dow = todayStart.getUTCDay(); // 0 = Sun, 6 = Sat
    let satOffset: number;
    let sunOffset: number;
    if (dow === 6) {
      satOffset = 0;
      sunOffset = 1;
    } else if (dow === 0) {
      satOffset = -1;
      sunOffset = 0;
    } else {
      satOffset = 6 - dow;
      sunOffset = 7 - dow;
    }
    const satYmd = toUtcYmd(new Date(todayStart.getTime() + satOffset * 86_400_000));
    const sunYmd = toUtcYmd(new Date(todayStart.getTime() + sunOffset * 86_400_000));
    return targetYmd === satYmd || targetYmd === sunYmd;
  }

  // Exact YYYY-MM-DD fallback
  if (/^\d{4}-\d{2}-\d{2}$/.test(norm)) {
    return targetYmd === norm;
  }

  return true;
}
