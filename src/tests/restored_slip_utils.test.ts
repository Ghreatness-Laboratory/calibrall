import assert from 'node:assert/strict';
import { parseTextSlipLegs } from '../lib/slips/textSlipParser';
import { classifySlipScanResponseError, SLIP_SCAN_ERROR_MESSAGES } from '../lib/slips/slipErrorClassifier';
import { sanitizeServerErrorMessage } from '../lib/utils/sanitizeError';

const parsed = parseTextSlipLegs('Arsenal vs Chelsea | Match Result | Home | 1.85\nLeeds v Everton | 1X | @1.40');
assert.equal(parsed.legs.length, 2);
assert.equal(parsed.legs[0].homeTeam, 'Arsenal');
assert.equal(parsed.legs[0].odds, 1.85);
assert.equal(parseTextSlipLegs('AB12CD').containsBookingCodeNotice, true);
assert.deepEqual(parseTextSlipLegs('').legs, []);

assert.equal(classifySlipScanResponseError({ status: 422, code: 'UNREADABLE_SLIP' }), SLIP_SCAN_ERROR_MESSAGES.UNREADABLE);
assert.equal(classifySlipScanResponseError({ status: 429 }), SLIP_SCAN_ERROR_MESSAGES.QUOTA_OR_RATE_LIMIT);
assert.equal(classifySlipScanResponseError({ status: 403 }), SLIP_SCAN_ERROR_MESSAGES.PREMIUM_REQUIRED);
assert.equal(classifySlipScanResponseError({ status: 503 }), SLIP_SCAN_ERROR_MESSAGES.SERVER_OR_NETWORK);

const s = sanitizeServerErrorMessage(new Error('fail Bearer abc.def-123 at postgres://u:p@h/db'));
assert.ok(!s.includes('abc.def') && !s.includes('u:p@'));
console.log('restored_slip_utils: ok');
