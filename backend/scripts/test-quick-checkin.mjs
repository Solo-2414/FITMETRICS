import assert from 'node:assert/strict';
import { evaluateCheckinEligibility } from '../src/lib/checkinEligibility.js';

const currentDate = '2026-12-01';
const member = { role: 'member', status: 'active' };
const activePlan = { id: 'm1', status: 'active', start_date: '2026-11-01', end_date: '2026-12-20' };
const results = [];
const test = (name, fn) => {
  try { fn(); results.push(['PASS', name]); }
  catch (error) { results.push(['FAIL', name, error.message]); }
};

test('active current membership permits check-in', () => {
  const result = evaluateCheckinEligibility({ member, memberships: [activePlan], currentDate });
  assert.equal(result.eligible, true);
  assert.equal(result.membership.id, 'm1');
});
test('membership expiring within seven days remains eligible', () => {
  const result = evaluateCheckinEligibility({
    member, memberships: [{ ...activePlan, end_date: '2026-12-06' }], currentDate,
  });
  assert.equal(result.status, 'expiring');
});
test('expired, future, and missing plans return distinct reasons', () => {
  assert.equal(evaluateCheckinEligibility({
    member, memberships: [{ ...activePlan, end_date: '2026-11-30' }], currentDate,
  }).status, 'expired');
  assert.equal(evaluateCheckinEligibility({
    member, memberships: [{ ...activePlan, start_date: '2026-12-02' }], currentDate,
  }).status, 'not_started');
  assert.equal(evaluateCheckinEligibility({ member, currentDate }).status, 'no_plan');
});
test('suspended and inactive accounts are rejected before membership lookup', () => {
  assert.equal(evaluateCheckinEligibility({
    member: { ...member, status: 'suspended' }, memberships: [activePlan], currentDate,
  }).reason, 'This member is suspended.');
  assert.equal(evaluateCheckinEligibility({
    member: { ...member, status: 'inactive' }, memberships: [activePlan], currentDate,
  }).status, 'inactive');
});
test('open and already-completed same-day visits cannot check in again', () => {
  assert.equal(evaluateCheckinEligibility({
    member, memberships: [activePlan], attendance: [{ status: 'open', check_out_at: null }], currentDate,
  }).status, 'already_in');
  assert.equal(evaluateCheckinEligibility({
    member, memberships: [activePlan], attendance: [{ status: 'completed', check_out_at: '2026-12-01T04:00:00Z' }], currentDate,
  }).status, 'checked_in_today');
});
test('cancelled attendance does not block check-in', () => {
  assert.equal(evaluateCheckinEligibility({
    member, memberships: [activePlan], attendance: [{ status: 'cancelled' }], currentDate,
  }).eligible, true);
});

for (const [status, name, message] of results) console.log(`${status}  ${name}${message ? `\n      -> ${message}` : ''}`);
process.exit(results.some(([status]) => status === 'FAIL') ? 1 : 0);
