export type DayFilterType = 'ALL' | 'today' | 'tomorrow' | 'next_3_days' | 'weekend' | string;

export const DEFAULT_DISPLAY_TIME_ZONE = 'Africa/Lagos';

export interface DateChipOption {
  isoDate: string;
  label: string;
  shortWeekday: string;
  dayNumber: number;
  isToday: boolean;
  isTomorrow: boolean;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function sanitizeTimeZone(tz?: string | null, fallback: string = DEFAULT_DISPLAY_TIME_ZONE): string {
  if (!tz || typeof tz !== 'string') return fallback;
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return tz;
  } catch {
    return fallback;
  }
}

export function getClientTimeZone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!tz || typeof tz !== 'string' || tz === 'UTC') {
      return DEFAULT_DISPLAY_TIME_ZONE;
    }
    return sanitizeTimeZone(tz, DEFAULT_DISPLAY_TIME_ZONE);
  } catch {
    return DEFAULT_DISPLAY_TIME_ZONE;
  }
}

export function formatDateInTimeZone(date: Date, timeZone: string = DEFAULT_DISPLAY_TIME_ZONE): string {
  const tz = sanitizeTimeZone(timeZone, 'UTC');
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
  const safeIso = typeof isoDate === 'string' ? isoDate : '';
  const d = new Date(`${safeIso.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return safeIso;
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function expandIsoDateRange(startIso: string, endIso: string, maxDays = 366): string[] {
  const out: string[] = [];
  if (!startIso || !endIso) return out;
  let curr = String(startIso).slice(0, 10);
  const end = String(endIso).slice(0, 10);
  const limit = Math.max(1, Math.min(366, maxDays));
  let guard = 0;
  while (curr <= end && guard < limit) {
    out.push(curr);
    curr = addDaysToIsoDate(curr, 1);
    guard += 1;
  }
  return out;
}

export function getWeekdayForIsoDate(isoDate: string): number {
  const [y, m, d] = isoDate.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).getUTCDay();
}

function resolveTodayIso(todayOrNow?: string | Date, tz?: string): string {
  const safeTz = sanitizeTimeZone(tz || getClientTimeZone());
  if (todayOrNow instanceof Date) {
    return formatDateInTimeZone(todayOrNow, safeTz);
  }
  if (typeof todayOrNow === 'string' && todayOrNow.trim()) {
    return todayOrNow.trim().slice(0, 10);
  }
  return formatDateInTimeZone(new Date(), safeTz);
}

export function formatStickyDateHeader(
  isoDate: string,
  todayOrNow?: string | Date,
  tz?: string
): string {
  const safeIso = typeof isoDate === 'string' ? isoDate.slice(0, 10) : '';
  const today = resolveTodayIso(todayOrNow, tz);
  if (safeIso === today) return 'Today';
  if (safeIso === addDaysToIsoDate(today, 1)) return 'Tomorrow';
  const d = new Date(`${safeIso}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return safeIso || String(isoDate ?? '');
  return d.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

/**
 * Returns the upcoming Saturday and Sunday ISO dates [satIso, sunIso] in the given timezone.
 * - On Sunday (0): returns [yesterday Sat, today Sun] so "Weekend" includes today (Sunday).
 * - On Saturday (6): returns [today Sat, tomorrow Sun].
 * - Mon–Fri (1–5): returns upcoming [Sat, Sun].
 */
export function getWeekendDates(
  now: Date = new Date(),
  timeZone: string = DEFAULT_DISPLAY_TIME_ZONE
): [string, string] {
  const tz = sanitizeTimeZone(timeZone, DEFAULT_DISPLAY_TIME_ZONE);
  const todayIso = formatDateInTimeZone(now, tz);
  const weekday = getWeekdayForIsoDate(todayIso);
  if (weekday === 0) {
    return [addDaysToIsoDate(todayIso, -1), todayIso];
  }
  if (weekday === 6) {
    return [todayIso, addDaysToIsoDate(todayIso, 1)];
  }
  const daysUntilSat = 6 - weekday;
  const satIso = addDaysToIsoDate(todayIso, daysUntilSat);
  return [satIso, addDaysToIsoDate(satIso, 1)];
}

/**
 * Parses a URL/filter date value into a sorted, deduplicated list of ISO dates (`YYYY-MM-DD`).
 * Empty array means "ALL" (no date restriction).
 * Supports:
 * - 'ALL' / empty -> []
 * - 'today' -> [today]
 * - 'tomorrow' -> [tomorrow]
 * - 'yesterday' -> [yesterday]
 * - 'next_3_days' / '3d' -> [today, +1, +2]
 * - 'weekend' -> [satIso, sunIso]
 * - '2026-12-27' -> ['2026-12-27']
 * - '2026-12-27,2026-12-28' -> ['2026-12-27', '2026-12-28']
 * - '2026-12-27..2026-12-29' -> ['2026-12-27', '2026-12-28', '2026-12-29']
 */
export function parseSelectedDatesParam(
  raw?: string | null,
  timeZone: string = DEFAULT_DISPLAY_TIME_ZONE,
  now: Date = new Date()
): string[] {
  const trimmed = String(raw || '').trim();
  if (!trimmed || trimmed.toUpperCase() === 'ALL') return [];

  const tz = sanitizeTimeZone(timeZone, DEFAULT_DISPLAY_TIME_ZONE);
  const todayIso = formatDateInTimeZone(now, tz);
  return Array.from({ length: count }, (_, idx) => {
    const iso = addDaysToIsoDate(todayIso, idx);
    const d = new Date(`${iso}T12:00:00Z`);
    const label =
      idx === 0
        ? 'Today'
        : idx === 1
        ? 'Tomorrow'
        : d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', timeZone: 'UTC' });
    return { iso, isoDate: iso, label, shortLabel: label, isToday: idx === 0, isTomorrow: idx === 1 };
  });
}

export function isPastIsoDate(
  isoDate: string,
  todayOrNow?: string | Date,
  tz?: string
): boolean {
  const today = resolveTodayIso(todayOrNow, tz || DEFAULT_DISPLAY_TIME_ZONE);
  const safeIso = typeof isoDate === 'string' ? isoDate.slice(0, 10) : '';
  return safeIso < today;
}

export function isSameDateSet(a: string[], b: string[]): boolean {
  const sa = Array.from(new Set(a)).sort();
  const sb = Array.from(new Set(b)).sort();
  if (sa.length !== sb.length) return false;
  return sa.every((v, i) => v === sb[i]);
}

export function isPastIsoDate(
  isoDate: string,
  now: Date = new Date(),
  timeZone: string = DEFAULT_DISPLAY_TIME_ZONE
): boolean {
  if (!isValidIsoDate(isoDate)) return false;
  const tz = sanitizeTimeZone(timeZone, DEFAULT_DISPLAY_TIME_ZONE);
  const todayIso = formatDateInTimeZone(now, tz);
  return isoDate < todayIso;
}

/**
 * Returns the date chips starting at Today, Tomorrow, then the next 7 days (total 9 chips).
 * Individual chips beyond Tomorrow are labelled e.g. "Sat 27", "Sun 28".
 */
export function getDateChipOptions(
  now: Date = new Date(),
  timeZone: string = DEFAULT_DISPLAY_TIME_ZONE,
  extraDaysAfterTomorrow: number = 7
): DateChipOption[] {
  const tz = sanitizeTimeZone(timeZone, DEFAULT_DISPLAY_TIME_ZONE);
  const todayIso = formatDateInTimeZone(now, tz);
  const total = 2 + Math.max(0, extraDaysAfterTomorrow);
  const options: DateChipOption[] = [];

  for (let i = 0; i < total; i++) {
    const isoDate = addDaysToIsoDate(todayIso, i);
    const [y, m, d] = isoDate.split('-').map(Number);
    const mid = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
    const shortWeekday = mid.toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' });
    const label = i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : `${shortWeekday} ${d}`;
    options.push({
      isoDate,
      label,
      shortWeekday,
      dayNumber: d,
      isToday: i === 0,
      isTomorrow: i === 1,
    });
  }
  return options;
}

export function formatSelectedDatesSummary(
  dates: string[],
  todayOrNow?: string | Date,
  tz?: string
): string {
  if (!dates.length) return 'All dates';
  const today = resolveTodayIso(todayOrNow, tz || DEFAULT_DISPLAY_TIME_ZONE);
  if (dates.length === 1) return formatStickyDateHeader(dates[0], today);
  return `${dates.length} dates`;
}

export function formatShortIsoDateLabel(isoDate: string): string {
  if (!isValidIsoDate(isoDate)) return isoDate;
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return dt.toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
}

export function matchesDayFilter(
  isoTimestamp: string | null | undefined,
  dayFilter: DayFilterType,
  tzOrNow: string | Date = DEFAULT_DISPLAY_TIME_ZONE,
  tz?: string
): boolean {
  const token = String(dayFilter || 'ALL').trim().toLowerCase();
  if (!token || token === 'all') return true;
  const now = tzOrNow instanceof Date ? tzOrNow : new Date();
  const safeTz = sanitizeTimeZone(
    tzOrNow instanceof Date ? tz || DEFAULT_DISPLAY_TIME_ZONE : tzOrNow
  );
  const dates = parseSelectedDatesParam(token, safeTz, now);
  if (!dates.length) return true;
  return matchesAnyDate(isoTimestamp, dates, safeTz);
}

/**
 * Returns generous UTC start/end bounds covering the selected dates in the given timezone
 * (padded ±1 day so timezone offsets never drop boundary matches prior to exact filtering).
 */
export function getPaddedUtcBoundsForDayFilter(
  day?: string | null,
  timeZone: string = 'UTC',
  now: Date = new Date()
): { startIso: string; endIso: string } | null {
  const dates = parseSelectedDatesParam(day, timeZone, now);
  if (dates.length === 0) return null;
  const minIso = addDaysToIsoDate(dates[0], -1);
  const maxIso = addDaysToIsoDate(dates[dates.length - 1], 2);
  const startMs = Date.parse(`${minIso}T00:00:00.000Z`);
  const endMs = Date.parse(`${maxIso}T00:00:00.000Z`);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return null;
  return {
    startIso: new Date(startMs).toISOString(),
    endIso: new Date(endMs).toISOString(),
  };
}

export function computeRequestDateWindow(
  daysAhead: number = 14,
  timeZone: string = 'UTC'
): { dateFrom: string; dateTo: string; datesList: string[] } {
  const tz = sanitizeTimeZone(timeZone, 'UTC');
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
  const rawFilter = String(dayFilter || 'ALL').trim();
  const filter = rawFilter.toLowerCase();
  if (!filter || filter === 'all') return true;
  if (!kickoffIso) return false;
  const d = new Date(kickoffIso);
  if (Number.isNaN(d.getTime())) return false;

  const now = nowOrTimeZone instanceof Date ? nowOrTimeZone : new Date();
  const tzArg = typeof nowOrTimeZone === 'string' ? nowOrTimeZone : explicitTimeZone;
  const tz = sanitizeTimeZone(tzArg || getClientTimeZone(), DEFAULT_DISPLAY_TIME_ZONE);
  const fixtureDate = formatDateInTimeZone(d, tz);

  const parsedDates = parseSelectedDatesParam(rawFilter, tz, now);
  if (parsedDates.length > 0) {
    return parsedDates.includes(fixtureDate);
  }
  return true;
}

