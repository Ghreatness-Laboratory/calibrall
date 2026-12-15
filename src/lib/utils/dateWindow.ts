export type DayFilterType =
  | 'ALL'
  | 'today'
  | 'tomorrow'
  | 'weekend'
  | 'next3'
  | 'next7'
  | 'yesterday'
  | string;

function utcDateKey(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function matchesDayFilter(
  isoDate: string | null | undefined,
  day: DayFilterType | undefined | null
): boolean {
  if (!day) return true;
  const norm = String(day).trim().toLowerCase();
  if (!norm || norm === 'all') return true;
  if (!isoDate) return false;

  const ts = Date.parse(isoDate);
  if (!Number.isFinite(ts)) return false;

  const target = new Date(ts);
  const targetKey = utcDateKey(target);
  const now = new Date();
  const todayUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const todayKey = utcDateKey(todayUtc);

  if (norm === 'today') {
    return targetKey === todayKey;
  }

  if (norm === 'tomorrow') {
    const tom = new Date(todayUtc.getTime() + 86_400_000);
    return targetKey === utcDateKey(tom);
  }

  if (norm === 'yesterday') {
    const yest = new Date(todayUtc.getTime() - 86_400_000);
    return targetKey === utcDateKey(yest);
  }

  if (norm === 'weekend') {
    const dow = todayUtc.getUTCDay(); // 0=Sun..6=Sat
    const diffToFri = dow === 0 ? -2 : dow <= 5 ? 5 - dow : -1;
    const fri = new Date(todayUtc.getTime() + diffToFri * 86_400_000);
    const sun = new Date(fri.getTime() + 2 * 86_400_000);
    const friKey = utcDateKey(fri);
    const sunKey = utcDateKey(sun);
    return targetKey >= friKey && targetKey <= sunKey;
  }

  if (norm === 'next3') {
    const endKey = utcDateKey(new Date(todayUtc.getTime() + 3 * 86_400_000));
    return targetKey >= todayKey && targetKey <= endKey;
  }

  if (norm === 'next7') {
    const endKey = utcDateKey(new Date(todayUtc.getTime() + 7 * 86_400_000));
    return targetKey >= todayKey && targetKey <= endKey;
  }

  if (/^\d{4}-\d{2}-\d{2}$/.test(norm)) {
    return targetKey === norm;
  }

  return true;
}

export function computeRequestDateWindow(daysAhead: number = 14): {
  dateFrom: string;
  dateTo: string;
  datesList: string[];
} {
  const safeDays = Math.max(1, Math.min(60, Math.floor(daysAhead)));
  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const datesList: string[] = [];
  for (let i = 0; i <= safeDays; i++) {
    datesList.push(utcDateKey(new Date(start.getTime() + i * 86_400_000)));
  }
  return {
    dateFrom: datesList[0],
    dateTo: datesList[datesList.length - 1],
    datesList,
  };
}
