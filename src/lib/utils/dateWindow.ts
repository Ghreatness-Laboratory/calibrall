export type DayFilterType =
  | 'ALL'
  | 'today'
  | 'tomorrow'
  | 'weekend'
  | 'yesterday'
  | 'next7'
  | 'upcoming'
  | (string & {});

function toIsoDate(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function computeRequestDateWindow(
  daysAhead: number = 14,
  now: Date = new Date()
): { dateFrom: string; dateTo: string; datesList: string[] } {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const totalDays = Math.max(1, Math.min(60, Math.floor(daysAhead)));
  const datesList: string[] = [];
  for (let i = 0; i < totalDays; i++) {
    datesList.push(toIsoDate(new Date(start.getTime() + i * 86_400_000)));
  }
  const dateFrom = datesList[0];
  const dateTo = datesList[datesList.length - 1];
  return { dateFrom, dateTo, datesList };
}

export function matchesDayFilter(
  kickoffTime: string | Date | null | undefined,
  dayFilter: DayFilterType,
  now: Date = new Date()
): boolean {
  if (!dayFilter || String(dayFilter).toUpperCase() === 'ALL') return true;
  if (!kickoffTime) return false;
  const ts = typeof kickoffTime === 'string' ? Date.parse(kickoffTime) : kickoffTime.getTime();
  if (!Number.isFinite(ts)) return false;

  const d = new Date(ts);
  const dKey = toIsoDate(d);
  const todayUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const todayKey = toIsoDate(todayUtc);
  const tomorrowKey = toIsoDate(new Date(todayUtc.getTime() + 86_400_000));
  const yesterdayKey = toIsoDate(new Date(todayUtc.getTime() - 86_400_000));
  const filter = String(dayFilter).toLowerCase().trim();

  if (filter === 'today') return dKey === todayKey;
  if (filter === 'tomorrow') return dKey === tomorrowKey;
  if (filter === 'yesterday') return dKey === yesterdayKey;
  if (filter === 'weekend') {
    const dow = d.getUTCDay();
    const diffDays = (ts - todayUtc.getTime()) / 86_400_000;
    return diffDays >= -1 && diffDays <= 7 && (dow === 0 || dow === 6 || dow === 5);
  }
  if (filter === 'next7' || filter === 'upcoming') {
    const diffDays = (ts - todayUtc.getTime()) / 86_400_000;
    return diffDays >= 0 && diffDays <= 7;
  }
  // Support exact YYYY-MM-DD match
  if (/^\d{4}-\d{2}-\d{2}$/.test(filter)) {
    return dKey === filter;
  }
  return true;
}
