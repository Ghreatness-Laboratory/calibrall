import assert from 'node:assert/strict';
import {
  DEFAULT_DISPLAY_TIME_ZONE,
  formatDateSelectionParam,
  formatMatchDateTime,
  formatSelectedDatesSummary,
  formatStickyDateHeader,
  getDateChipOptions,
  getPaddedUtcBoundsForDayFilter,
  getWeekendDates,
  isPastIsoDate,
  isSameDateSet,
  matchesAnyDate,
  matchesDayFilter,
  parseSelectedDatesParam,
} from '@/lib/utils/dateWindow';

// Fixed reference: Wednesday 24 Dec 2026 10:00 UTC (11:00 Africa/Lagos)
const NOW = new Date('2026-12-24T10:00:00.000Z');
const TZ = DEFAULT_DISPLAY_TIME_ZONE; // Africa/Lagos (UTC+1)

// 1. Default timezone is Africa/Lagos
assert.equal(TZ, 'Africa/Lagos', 'Default timezone must be Africa/Lagos');

// 2. Weekend shortcut returns Saturday & Sunday (Sat 26 Dec, Sun 27 Dec)
const weekend = getWeekendDates(NOW, TZ);
assert.deepEqual(weekend, ['2026-12-26', '2026-12-27']);
assert.deepEqual(parseSelectedDatesParam('weekend', TZ, NOW), ['2026-12-26', '2026-12-27']);

// On Sunday, Weekend returns [Saturday, Sunday] including today
const SUNDAY = new Date('2026-12-27T12:00:00.000Z');
assert.deepEqual(getWeekendDates(SUNDAY, TZ), ['2026-12-26', '2026-12-27']);

// Untapping one day after Weekend keeps only the other day
const onlySunday = weekend.filter((d) => d !== '2026-12-26');
assert.deepEqual(onlySunday, ['2026-12-27']);
assert.equal(formatDateSelectionParam(onlySunday), '2026-12-27');

// 3. Single day, multi-day CSV, and date ranges
assert.deepEqual(parseSelectedDatesParam('2026-12-27', TZ, NOW), ['2026-12-27']);
assert.deepEqual(parseSelectedDatesParam('2026-12-27,2026-12-29', TZ, NOW), ['2026-12-27', '2026-12-29']);
assert.deepEqual(parseSelectedDatesParam('2026-12-27..2026-12-29', TZ, NOW), [
  '2026-12-27',
  '2026-12-28',
  '2026-12-29',
]);
assert.equal(formatDateSelectionParam(['2026-12-27', '2026-12-28', '2026-12-29']), '2026-12-27..2026-12-29');
assert.equal(formatDateSelectionParam(['2026-12-26', '2026-12-27']), '2026-12-26,2026-12-27');
assert.equal(isSameDateSet(['2026-12-27', '2026-12-26'], weekend), true);

// 4. Date chips: Today, Tomorrow, then next 7 days labelled "Sat 26", "Sun 27", etc.
const chips = getDateChipOptions(NOW, TZ, 7);
assert.equal(chips.length, 9);
assert.equal(chips[0].label, 'Today');
assert.equal(chips[1].label, 'Tomorrow');
assert.equal(chips[2].label, 'Sat 26');
assert.equal(chips[3].label, 'Sun 27');

// 5. Match date-time formatting: "Sat 26 Dec · 13:30" in Africa/Lagos (UTC+1)
const formatted = formatMatchDateTime('2026-12-26T12:30:00.000Z', 'Africa/Lagos');
assert.equal(formatted, 'Sat 26 Dec · 13:30');

// Sticky header & summary labels
assert.equal(formatStickyDateHeader('2026-12-24', NOW, TZ), 'Today · Thu 24 Dec');
assert.equal(formatStickyDateHeader('2026-12-25', NOW, TZ), 'Tomorrow · Fri 25 Dec');
assert.equal(formatStickyDateHeader('2026-12-26', NOW, TZ), 'Sat 26 Dec');
assert.equal(formatSelectedDatesSummary(weekend, NOW, TZ), 'Weekend');
assert.equal(
  formatSelectedDatesSummary(['2026-12-26', '2026-12-27', '2026-12-28'], NOW, TZ),
  'Sat 26 Dec – Mon 28 Dec'
);

// 6. Past-date detection (in Africa/Lagos)
assert.equal(isPastIsoDate('2026-12-23', NOW, TZ), true);
assert.equal(isPastIsoDate('2026-12-24', NOW, TZ), false);
assert.equal(isPastIsoDate('2026-12-25', NOW, TZ), false);

// 7. Timezone-boundary filtering: 2026-12-26T23:30Z is 2026-12-27 00:30 in Africa/Lagos!
assert.equal(matchesDayFilter('2026-12-26T23:30:00.000Z', '2026-12-27', NOW, 'Africa/Lagos'), true);
assert.equal(matchesDayFilter('2026-12-26T23:30:00.000Z', '2026-12-26', NOW, 'Africa/Lagos'), false);
assert.equal(matchesAnyDate('2026-12-26T23:30:00.000Z', ['2026-12-27'], 'Africa/Lagos'), true);
assert.equal(matchesDayFilter('2026-12-25T15:00:00.000Z', 'weekend', NOW, 'Africa/Lagos'), false); // Friday is NOT weekend
assert.equal(matchesDayFilter('2026-12-26T15:00:00.000Z', 'weekend', NOW, 'Africa/Lagos'), true); // Saturday IS weekend
assert.equal(matchesDayFilter('2026-12-27T15:00:00.000Z', 'weekend', NOW, 'Africa/Lagos'), true); // Sunday IS weekend

// 8. Padded UTC SQL bounds cover ±1 day around selection
const bounds = getPaddedUtcBoundsForDayFilter('2026-12-26..2026-12-28', 'Africa/Lagos', NOW);
assert.ok(bounds);
assert.equal(bounds.startIso, '2026-12-25T00:00:00.000Z');
assert.equal(bounds.endIso, '2026-12-30T00:00:00.000Z');

console.log('date_picker_utils.test.ts: ALL CHECKS PASSED');
