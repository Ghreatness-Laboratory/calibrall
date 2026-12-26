import assert from 'node:assert/strict';
import { getPaddedUtcBoundsForDayFilter } from '../lib/utils/dateWindow';

// fixturesDatabase.ts sends dayBounds.startIso / endIso straight to Postgres.
// If either is missing, Supabase receives the text "undefined" and every fixtures
// query fails with: invalid input syntax for type timestamp with time zone.
const days = ['today', 'tomorrow', 'weekend', 'next7', '2026-12-26', '2026-12-26,2026-12-27'];
for (const tz of ['Africa/Lagos', 'UTC']) {
  for (const day of days) {
    const b: any = getPaddedUtcBoundsForDayFilter(day, tz, new Date('2026-12-26T12:00:00Z'));
    assert.ok(b, `${day}/${tz}: expected bounds`);
    for (const key of ['startIso', 'endIso']) {
      assert.equal(typeof b[key], 'string', `${day}/${tz}: ${key} must be a string`);
      assert.ok(!Number.isNaN(Date.parse(b[key])), `${day}/${tz}: ${key} must be a valid timestamp`);
    }
    assert.ok(Date.parse(b.startIso) < Date.parse(b.endIso), `${day}/${tz}: start must be before end`);
  }
}
for (const none of ['ALL', undefined, null, '']) {
  assert.equal(getPaddedUtcBoundsForDayFilter(none as any, 'Africa/Lagos'), null, `${String(none)} must mean no date filter`);
}
console.log('day_bounds_contract: ok');
