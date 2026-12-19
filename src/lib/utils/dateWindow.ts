export type DayFilterType = 'ALL' | 'today' | 'tomorrow' | 'upcoming' | string;

function toUtcDateKey(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function computeRequestDateWindow(daysAhead: number = 14): {
  dateFrom: string;
  dateTo: string;
  datesList: string[];
} {
  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const totalDays = Math.max(1, Math.min(60, Math.floor(daysAhead)));
  const datesList: string[] = [];

  for (let i = 0; i < totalDays; i++) {
    const d = new Date(start.getTime() + i * 86_400_000);
    datesList.push(toUtcDateKey(d));
  }

  return {
    dateFrom: datesList[0],
    dateTo: datesList[datesList.length - 1],
    datesList,
  };
}

export function matchesDayFilter(kickoffIso: string | null | undefined, filter: DayFilterType): boolean {
  if (!filter || filter === 'ALL' || filter === 'all') return true;
  if (!kickoffIso) return false;

  const ts = Date.parse(kickoffIso);
  if (!Number.isFinite(ts)) return false;

  const targetDate = new Date(ts);
  const now = new Date();
  const todayUtc = toUtcDateKey(now);
  const tomorrowUtc = toUtcDateKey(new Date(now.getTime() + 86_400_000));
  const targetUtc = toUtcDateKey(targetDate);

  const normalized = String(filter).toLowerCase();
  if (normalized === 'today') return targetUtc === todayUtc;
  if (normalized === 'tomorrow') return targetUtc === tomorrowUtc;
  if (normalized === 'upcoming') return targetDate.getTime() >= now.getTime() - 2 * 3600_000;
  if (/^\d{4}-\d{2}-\d{2}$/.test(normalized)) {
    return targetUtc === normalized;
  }
  return true;
}
