export type DayFilterType =
  | 'ALL'
  | 'today'
  | 'tomorrow'
  | 'weekend'
  | 'next_7_days'
  | 'yesterday'
  | string;

function toUtcDateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function computeRequestDateWindow(daysAhead: number = 14): {
  dateFrom: string;
  dateTo: string;
  datesList: string[];
} {
  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const totalDays = Math.max(1, Math.floor(daysAhead));
  const datesList: string[] = [];

  for (let i = 0; i <= totalDays; i++) {
    const d = new Date(start.getTime() + i * 86_400_000);
    datesList.push(toUtcDateKey(d));
  }

  return {
    dateFrom: datesList[0],
    dateTo: datesList[datesList.length - 1],
    datesList,
  };
}

export function matchesDayFilter(
  kickoffIso: string | null | undefined,
  dayFilter: DayFilterType | null | undefined
): boolean {
  if (!dayFilter) return true;
  const normalized = String(dayFilter).trim().toLowerCase();
  if (!normalized || normalized === 'all') return true;
  if (!kickoffIso) return false;

  const ts = Date.parse(kickoffIso);
  if (!Number.isFinite(ts)) return false;

  const target = new Date(ts);
  const targetKey = toUtcDateKey(target);

  const now = new Date();
  const todayUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const todayKey = toUtcDateKey(todayUtc);

  if (normalized === 'today') {
    return targetKey === todayKey;
  }

  if (normalized === 'tomorrow') {
    const tomorrowUtc = new Date(todayUtc.getTime() + 86_400_000);
    return targetKey === toUtcDateKey(tomorrowUtc);
  }

  if (normalized === 'yesterday') {
    const yesterdayUtc = new Date(todayUtc.getTime() - 86_400_000);
    return targetKey === toUtcDateKey(yesterdayUtc);
  }

  if (normalized === 'weekend') {
    const dow = target.getUTCDay();
    const diffDays = Math.floor((Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), target.getUTCDate()) - todayUtc.getTime()) / 86_400_000);
    return (dow === 0 || dow === 5 || dow === 6) && diffDays >= -1 && diffDays <= 7;
  }

  if (normalized === 'next_7_days' || normalized === 'week' || normalized === '7d') {
    const diffMs = Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), target.getUTCDate()) - todayUtc.getTime();
    return diffMs >= 0 && diffMs <= 7 * 86_400_000;
  }

  if (/^\d{4}-\d{2}-\d{2}$/.test(normalized)) {
    return targetKey === normalized;
  }

  return true;
}
