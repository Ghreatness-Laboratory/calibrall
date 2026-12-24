export type DayFilterType = 'ALL' | 'today' | 'tomorrow' | 'next_3_days' | 'weekend' | string;

export function sanitizeTimeZone(tz?: string | null): string {
  if (!tz || typeof tz !== 'string') return 'UTC';
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return tz;
  } catch {
    return 'UTC';
  }
}

export function getClientTimeZone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return sanitizeTimeZone(tz);
  } catch {
    return 'UTC';
  }
}

export function formatDateInTimeZone(date: Date, timeZone: string = 'UTC'): string {
  const tz = sanitizeTimeZone(timeZone);
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // fallback below
  }
  return date.toISOString().slice(0, 10);
}

export function addDaysToIsoDate(isoDate: string, days: number): string {
  const [y, m, d] = String(isoDate).slice(0, 10).split('-').map(Number);
  const dt = new Date(Date.UTC(y || 1970, (m || 1) - 1, (d || 1) + days));
  return dt.toISOString().slice(0, 10);
}

export function computeRequestDateWindow(
  daysAhead: number = 14,
  timeZone: string = 'UTC'
): { dateFrom: string; dateTo: string; datesList: string[] } {
  const tz = sanitizeTimeZone(timeZone);
  const dateFrom = formatDateInTimeZone(new Date(), tz);
  const dateTo = addDaysToIsoDate(dateFrom, Math.max(0, daysAhead));
  const datesList: string[] = [];
  for (let i = 0; i <= Math.max(0, daysAhead); i++) {
    datesList.push(addDaysToIsoDate(dateFrom, i));
  }
  return { dateFrom, dateTo, datesList };
}

export function matchesDayFilter(
  kickoffIso?: string | null,
  dayFilter: DayFilterType = 'ALL',
  nowOrTimeZone?: Date | string,
  explicitTimeZone?: string
): boolean {
  const filter = String(dayFilter || 'ALL').trim().toLowerCase();
  if (!filter || filter === 'all') return true;
  if (!kickoffIso) return false;
  const d = new Date(kickoffIso);
  if (Number.isNaN(d.getTime())) return false;

  const now = nowOrTimeZone instanceof Date ? nowOrTimeZone : new Date();
  const tzArg = typeof nowOrTimeZone === 'string' ? nowOrTimeZone : explicitTimeZone;
  const tz = sanitizeTimeZone(tzArg || getClientTimeZone());
  const fixtureDate = formatDateInTimeZone(d, tz);
  const todayIso = formatDateInTimeZone(now, tz);

  if (filter === 'today') return fixtureDate === todayIso;
  if (filter === 'tomorrow') return fixtureDate === addDaysToIsoDate(todayIso, 1);
  if (filter === 'next_3_days' || filter === '3d') {
    const day1 = addDaysToIsoDate(todayIso, 1);
    const day2 = addDaysToIsoDate(todayIso, 2);
    return fixtureDate === todayIso || fixtureDate === day1 || fixtureDate === day2;
  }
  if (filter === 'yesterday') return fixtureDate === addDaysToIsoDate(todayIso, -1);
  if (filter === 'weekend') {
    const weekday = d.getUTCDay();
    return weekday === 0 || weekday === 5 || weekday === 6;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(filter)) {
    return fixtureDate === filter;
  }
  return true;
}
