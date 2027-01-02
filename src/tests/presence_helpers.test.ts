import assert from 'node:assert/strict';
import { isValidVisitorId, presenceCutoffIso, PRESENCE_ACTIVE_WINDOW_MS } from '../lib/presence/presence';
assert.equal(isValidVisitorId('3f2b8c1e-9d4a-4e7b-8a6c-1b2c3d4e5f60'), true);
assert.equal(isValidVisitorId('not-an-id'), false);
assert.equal(isValidVisitorId(''), false);
assert.equal(isValidVisitorId(null), false);
assert.equal(isValidVisitorId("3f2b8c1e-9d4a-4e7b-8a6c-1b2c3d4e5f60'; drop table x"), false);
assert.equal(presenceCutoffIso(Date.parse('2027-01-02T10:00:00Z'), PRESENCE_ACTIVE_WINDOW_MS), '2027-01-02T09:58:00.000Z');
console.log('presence_helpers: ok');
