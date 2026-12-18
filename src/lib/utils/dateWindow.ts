export type DayFilterType = 'ALL' | 'today' | 'tomorrow' | 'weekend';

function toUtcDateKey(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function computeRequestDateWindow(
  daysAhead: number = 14,
  nowMs: number = Date.now()
): { dateFrom: string; dateTo: string; datesList: string[] } {
  const start = new Date(nowMs);
  const dateFrom = toUtcDateKey(start);
  const datesList: string[] = [];
  const totalDays = Math.max(1, Math.floor(daysAhead));
  for (let i = 0; i <= totalDays; i++) {
    datesList.push(toUtcDateKey(new Date(nowMs + i * 86_400_000)));
  }
  const dateTo = datesList[datesList.length - 1];
  return { dateFrom, dateTo, datesList };
}

export function matchesDayFilter(
  kickoffIso: string | null | undefined,
  dayFilter: DayFilterType | string | null | undefined,
  nowMs: number = Date.now()
): boolean {
  const norm = String(dayFilter || 'ALL').trim().toLowerCase();
  if (!norm || norm === 'all') return true;
  if (!kickoffIso) return false;
  const ts = Date.parse(kickoffIso);
  if (!Number.isFinite(ts)) return false;

  const target = new Date(ts);
  const now = new Date(nowMs);

  const startOfTodayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const startOfTomorrowUtc = startOfTodayUtc + 86_400_000;
  const startOfDayAfterUtc = startOfTomorrowUtc + 86_400_000;

  if (norm === 'today') {
    return ts >= startOfTodayUtc && ts < startOfTomorrowUtc;
  }
  if (norm === 'tomorrow') {
    return ts >= startOfTomorrowUtc && ts < startOfDayAfterUtc;
  }
  if (norm === 'next7') {
    return ts >= startOfTodayUtc && ts < startOfTodayUtc + 7 * 86_400_000;
  }
  if (norm === 'weekend') {
    const dow = target.getUTCDay();
    return (dow === 5 || dow === 6 || dow === 0) && ts >= startOfTodayUtc && ts < startOfTodayUtc + 8 * 86_400_000;
  }
  return true;
}
