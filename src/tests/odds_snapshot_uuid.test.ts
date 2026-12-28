import assert from 'node:assert/strict';
import { buildOddsSnapshotUuid, isValidUuid } from '../lib/utils/uuid';

const base = { match_id: 'sm:1', market_code: 'OU25', selection: 'over', bookmaker: 'bk' };
const a = buildOddsSnapshotUuid({ ...base, source: 'A' });
const b = buildOddsSnapshotUuid({ ...base, source: 'B' });
assert.ok(isValidUuid(a) && isValidUuid(b));
assert.notEqual(a, b, 'different sources must not collide');
assert.equal(a, buildOddsSnapshotUuid({ ...base, source: 'A' }), 'deterministic');
console.log('odds_snapshot_uuid: ok');
