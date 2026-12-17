export type DayFilterType = 'ALL' | 'today' | 'tomorrow' | 'weekend';

function toUtcDateString(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function computeRequestDateWindow(daysForward: number = 14): {
  dateFrom: string;
  dateTo: string;
  datesList: string[];
} {
  const now = new Date();
  const startUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const clampedDays = Math.max(1, Math.min(60, Math.round(daysForward || 14)));
  const datesList: string[] = [];
  for (let i = 0; i <= clampedDays; i++) {
    const d = new Date(startUtc.getTime() + i * 86_400_000);
    datesList.push(toUtcDateString(d));
  }
  return {
    dateFrom: datesList[0],
    dateTo: datesList[datesList.length - 1],
    datesList,
  };
}

export function matchesDayFilter(
  kickoffTime: string | null | undefined,
  dayFilter: DayFilterType | string | undefined | null,
  nowMs: number = Date.now()
): boolean {
  if (!dayFilter || dayFilter === 'ALL' || dayFilter === 'all') return true;
  if (!kickoffTime) return false;
  const koMs = Date.parse(kickoffTime);
  if (!Number.isFinite(koMs)) return false;

  const koDate = new Date(koMs);
  const now = new Date(nowMs);

  const todayKey = toUtcDateString(now);
  const koKey = toUtcDateString(koDate);

  if (dayFilter === 'today') {
    return koKey === todayKey;
  }

  if (dayFilter === 'tomorrow') {
    const tomorrow = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
    return koKey === toUtcDateString(tomorrow);
  }

  if (dayFilter === 'weekend') {
    // Upcoming/current Friday, Saturday, or Sunday within next 7 days
    const startOfTodayMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const diffDays = (koMs - startOfTodayMs) / 86_400_000;
    if (diffDays < -0.5 || diffDays > 7.5) return false;
    const dow = koDate.getUTCDay(); // 0=Sun, 5=Fri, 6=Sat
    return dow === 5 || dow === 6 || dow === 0;
  }

  return true;
}
