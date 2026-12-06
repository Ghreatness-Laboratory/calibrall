import assert from 'node:assert/strict';
import { isOddsSnapshotUnchanged } from '../lib/data/matchesStore';
import { isBbOddsQuoteUnchanged } from '../lib/basketball/oddsService';
import { parseSafeJsonResponseText } from '../lib/admin/safeFetchJson';
import { computeBackfillBatchOffsets } from '../lib/admin/backfillStatsHelpers';
import {
  computeSyncFreshnessSummary,
  getNextEvenUtcHourIso,
  getNextUtcMidnightIso,
} from '../lib/admin/syncFreshnessHelpers';

function runTests() {
  // 1. Football diff-only odds snapshot detection
  assert.equal(
    isOddsSnapshotUnchanged(
      { decimal_odds: 1.95, snapshot_type: 'live_pre_kickoff', selection: 'Home win' },
      { decimal_odds: 1.9504, snapshot_type: 'live_pre_kickoff', selection: 'Home win' }
    ),
    true,
    'Identical decimal odds (<0.001 delta) should be skipped'
  );
  assert.equal(
    isOddsSnapshotUnchanged(
      { decimal_odds: 1.95, snapshot_type: 'live_pre_kickoff', selection: 'Home win' },
      { decimal_odds: 1.98, snapshot_type: 'live_pre_kickoff', selection: 'Home win' }
    ),
    false,
    'Changed decimal odds must be persisted'
  );
  assert.equal(
    isOddsSnapshotUnchanged(
      { decimal_odds: 1.95, snapshot_type: 'live_pre_kickoff', selection: 'Home win' },
      { decimal_odds: 1.95, snapshot_type: 'csv_closing', selection: 'Home win' }
    ),
    false,
    'Upgrade to csv_closing snapshot_type must always be persisted'
  );

  // 2. Basketball diff-only odds quote detection
  assert.equal(
    isBbOddsQuoteUnchanged(
      { line: 224.5, over_odds: 1.91, under_odds: 1.91 },
      { line: 224.5, over_odds: 1.91, under_odds: 1.91 }
    ),
    true
  );
  assert.equal(
    isBbOddsQuoteUnchanged(
      { line: 224.5, over_odds: 1.91, under_odds: 1.91 },
      { line: 225.0, over_odds: 1.91, under_odds: 1.91 }
    ),
    false
  );

  // 3. Safe JSON parsing on non-JSON Vercel crash/timeout pages
  const plainCrashText = 'An error occurred with your application and your request could not be completed. '.repeat(5);
  const nonJsonRes = parseSafeJsonResponseText(504, false, plainCrashText, 'Gateway Timeout');
  assert.equal(nonJsonRes.ok, false);
  assert.equal(nonJsonRes.status, 504);
  assert.ok(nonJsonRes.error?.startsWith('HTTP 504: An error occurred'));
  assert.ok((nonJsonRes.rawTextSnippet || '').length <= 200);

  const validJsonRes = parseSafeJsonResponseText<{ success: boolean }>(200, true, '{"success":true}');
  assert.equal(validJsonRes.ok, true);
  assert.equal(validJsonRes.data?.success, true);

  // 4. Resumable backfill cursor math (58 candidates across batches of 25)
  const batch1 = computeBackfillBatchOffsets({
    totalCandidates: 58,
    offset: 0,
    rowsUpdated: 18,
    rowsSkipped: 7,
  });
  assert.deepEqual(batch1, {
    nextOffset: 7,
    rowsLeft: 33,
    hasMore: true,
    stillPending: 40,
  });

  const batch2 = computeBackfillBatchOffsets({
    totalCandidates: 40,
    offset: batch1.nextOffset,
    rowsUpdated: 15,
    rowsSkipped: 10,
  });
  assert.deepEqual(batch2, {
    nextOffset: 17,
    rowsLeft: 8,
    hasMore: true,
    stillPending: 25,
  });

  const batch3 = computeBackfillBatchOffsets({
    totalCandidates: 25,
    offset: batch2.nextOffset,
    rowsUpdated: 6,
    rowsSkipped: 2,
  });
  assert.deepEqual(batch3, {
    nextOffset: 19,
    rowsLeft: 0,
    hasMore: false,
    stillPending: 19,
  });

  // 5. Sync freshness, cron schedule (0 */2 * * *), and >6h stale alert logic
  const fixedNowMs = Date.parse('2026-12-06T03:15:00.000Z');
  assert.equal(getNextEvenUtcHourIso(fixedNowMs), '2026-12-06T04:00:00.000Z');
  assert.equal(
    getNextEvenUtcHourIso(Date.parse('2026-12-06T22:05:00.000Z')),
    '2026-12-07T00:00:00.000Z'
  );
  assert.equal(getNextUtcMidnightIso(fixedNowMs), '2026-12-07T00:00:00.000Z');

  const staleSummary = computeSyncFreshnessSummary({
    syncStates: [{ lastSuccessAt: '2026-12-05T21:14:00.000Z', lastAttemptAt: '2026-12-05T21:14:00.000Z' }],
    nowMs: fixedNowMs,
  });
  assert.equal(staleSummary.syncAgeMinutes, 361);
  assert.equal(staleSummary.isSyncStaleOver6h, true);

  const freshSummary = computeSyncFreshnessSummary({
    syncStates: [{ lastSuccessAt: '2026-12-05T21:16:00.000Z', lastAttemptAt: '2026-12-05T21:16:00.000Z' }],
    nowMs: fixedNowMs,
  });
  assert.equal(freshSummary.syncAgeMinutes, 359);
  assert.equal(freshSummary.isSyncStaleOver6h, false);

  console.log('ALL ADMIN EMERGENCY FIXES TESTS PASSED');
}

runTests();
