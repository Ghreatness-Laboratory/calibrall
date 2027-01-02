import assert from 'node:assert/strict';
import { riskCeilingAdvice } from '../lib/slips/riskCeilingAdvice';

assert.equal(riskCeilingAdvice(4, 'safe'), null);
assert.equal(riskCeilingAdvice(5, 'safe'), null);
assert.equal(
  riskCeilingAdvice(50, 'safe'),
  '50.00 odds is above what Lower risk slips are built for (up to 5.00). Try Risky (up to 50.00).'
);
assert.equal(
  riskCeilingAdvice(12, 'safe'),
  '12.00 odds is above what Lower risk slips are built for (up to 5.00). Try Balanced (up to 15.00).'
);
assert.match(String(riskCeilingAdvice(200, 'bold')), /Try Risky with a lower target/);
console.log('slip_risk_ceiling_message ok');
