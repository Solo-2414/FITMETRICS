import assert from 'node:assert/strict';
import { getCoachAddonAmount, getWalkInCoachAddonAmount, totalWithCoachAddon } from '../src/lib/coachPricing.js';

const results = [];
const test = (name, fn) => {
  try { fn(); results.push(['PASS', name]); }
  catch (error) { results.push(['FAIL', name, error.message]); }
};

test('database coach rate is used and added to the plan price', () => {
  const coach = { addon_amount: '600.00' };
  assert.equal(getCoachAddonAmount(coach), 600);
  assert.equal(totalWithCoachAddon(1200, coach), 1800);
});
test('walk-in rate overrides only the walk-in coach add-on', () => {
  const coach = { addon_amount: '600.00', walkin_addon_amount: '100.00' };
  assert.equal(getWalkInCoachAddonAmount(coach), 100);
  assert.equal(getCoachAddonAmount(coach), 600);
});
test('unconfigured walk-in rate falls back to the shared coach rate', () => {
  assert.equal(getWalkInCoachAddonAmount({ addon_amount: '600.00', walkin_addon_amount: null }), 600);
});
test('no selected coach adds no fee', () => {
  assert.equal(getCoachAddonAmount(null), 0);
  assert.equal(getWalkInCoachAddonAmount(null), 0);
  assert.equal(totalWithCoachAddon(1200, null), 1200);
});
test('missing, negative, and non-numeric rates are rejected instead of trusted from callers', () => {
  for (const coach of [{}, { addon_amount: '-1' }, { addon_amount: 'not-a-price' }]) {
    assert.throws(() => getCoachAddonAmount(coach), /Coach pricing is unavailable/);
  }
  for (const coach of [
    { addon_amount: '600.00', walkin_addon_amount: '-1' },
    { addon_amount: '600.00', walkin_addon_amount: 'not-a-price' },
  ]) {
    assert.throws(() => getWalkInCoachAddonAmount(coach), /Coach pricing is unavailable/);
  }
});
test('invalid plan prices are rejected', () => {
  assert.throws(() => totalWithCoachAddon('not-a-price', { addon_amount: 0 }), /membership price is invalid/i);
});

for (const [status, name, message] of results) console.log(`${status}  ${name}${message ? `\n      -> ${message}` : ''}`);
process.exit(results.some(([status]) => status === 'FAIL') ? 1 : 0);
