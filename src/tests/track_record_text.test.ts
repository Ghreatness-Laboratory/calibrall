import assert from 'node:assert/strict';
import { trackRecordText } from '../lib/markets/trackRecordText';

assert.equal(trackRecordText({ label: 'Corners', settled: 0, hitRate: null }), 'Corners: no settled picks yet.');
assert.equal(trackRecordText({ label: 'Corners', settled: 12, hitRate: 0.75 }), 'Corners: only 12 settled so far, too few to judge.');
assert.equal(trackRecordText({ label: 'Asian Handicap', settled: 67, hitRate: 0.6531 }), 'Our Asian Handicap picks: 65% right across 67 settled.');
console.log('track_record_text OK');
