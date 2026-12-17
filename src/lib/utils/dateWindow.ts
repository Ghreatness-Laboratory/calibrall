export type DayFilterType = 'ALL' | 'today' | 'tomorrow' | 'weekend';

function utcDateStr(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function computeRequestDateWindow(daysAhead: number = 14): {
  dateFrom: string;
  dateTo: string;
  datesList: string[];
} {
  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const count = Math.max(1, Math.floor(daysAhead) || 14);
  const datesList: string[] = [];
  for (let i = 0; i <= count; i++) {
    datesList.push(utcDateStr(new Date(start.getTime() + i * 86_400_000)));
  }
  return {
    dateFrom: datesList[0],
    dateTo: datesList[datesList.length - 1],
    datesList,
  };
}

export function matchesDayFilter(
  kickoffIso: string | null | undefined,
  dayFilter: DayFilterType | string | undefined | null
): boolean {
  if (!dayFilter || String(dayFilter).toUpperCase() === 'ALL') return true;
  if (!kickoffIso) return false;
  const ts = Date.parse(kickoffIso);
  if (!Number.isFinite(ts)) return false;

  const kickoffDate = new Date(ts);
  const kDay = utcDateStr(kickoffDate);

  const now = new Date();
  const todayStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const todayStr = utcDateStr(new Date(todayStart));
  const tomorrowStr = utcDateStr(new Date(todayStart + 86_400_000));
  const yesterdayStr = utcDateStr(new Date(todayStart - 86_400_000));

  const normalized = String(dayFilter).toLowerCase();
  if (normalized === 'today') {
    return kDay === todayStr;
  }
  if (normalized === 'tomorrow') {
    return kDay === tomorrowStr;
  }
  if (normalized === 'yesterday') {
    return kDay === yesterdayStr;
  }
  if (normalized === 'next3') {
    const endStr = utcDateStr(new Date(todayStart + 2 * 86_400_000));
    return kDay >= todayStr && kDay <= endStr;
  }
  if (normalized === 'next7') {
    const endStr = utcDateStr(new Date(todayStart + 6 * 86_400_000));
    return kDay >= todayStr && kDay <= endStr;
  }
  if (normalized === 'weekend') {
    const dow = kickoffDate.getUTCDay();
    const endStr = utcDateStr(new Date(todayStart + 6 * 86_400_000));
    return kDay >= todayStr && kDay <= endStr && (dow === 0 || dow === 5 || dow === 6);
  }

  return true;
}
