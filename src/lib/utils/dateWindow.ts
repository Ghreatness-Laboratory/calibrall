export type DayFilterType =
  | 'ALL'
  | 'all'
  | 'today'
  | 'tomorrow'
  | 'yesterday'
  | 'next3'
  | 'next7'
  | 'weekend'
  | 'upcoming'
  | 'past'
  | (string & {});

function toUtcDateKey(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function computeRequestDateWindow(daysAhead: number = 14, now: Date = new Date()): {
  dateFrom: string;
  dateTo: string;
  datesList: string[];
} {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const count = Math.max(1, Math.round(daysAhead));
  const datesList: string[] = [];
  for (let i = 0; i <= count; i++) {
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
  kickoffIso: string | Date | null | undefined,
  filter: DayFilterType,
  now: Date = new Date()
): boolean {
  const norm = String(filter || 'ALL').trim().toLowerCase();
  if (!norm || norm === 'all') return true;
  if (!kickoffIso) return false;

  const ts = kickoffIso instanceof Date ? kickoffIso.getTime() : Date.parse(String(kickoffIso));
  if (!Number.isFinite(ts)) return false;

  const target = new Date(ts);
  const startOfToday = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const startOfTarget = Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), target.getUTCDate());
  const dayDiff = Math.round((startOfTarget - startOfToday) / 86_400_000);

  if (norm === 'today') return dayDiff === 0;
  if (norm === 'tomorrow') return dayDiff === 1;
  if (norm === 'yesterday') return dayDiff === -1;
  if (norm === 'next3') return dayDiff >= 0 && dayDiff <= 2;
  if (norm === 'next7' || norm === 'week') return dayDiff >= 0 && dayDiff <= 6;
  if (norm === 'upcoming') return ts >= now.getTime() - 2 * 3_600_000;
  if (norm === 'past') return ts < startOfToday;
  if (norm === 'weekend') {
    const dow = target.getUTCDay();
    return dayDiff >= 0 && dayDiff <= 6 && (dow === 0 || dow === 5 || dow === 6);
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(norm)) {
    return toUtcDateKey(target) === norm;
  }
  return true;
}
