import assert from 'node:assert/strict';
import {
  CHECKIN_FAILURE_LIMITS,
  PUBLIC_CHECKIN_REQUEST_LIMIT,
  tooManyCheckinFailures,
} from '../src/lib/checkinRateLimits.js';

const attempts = [];
const supabase = {
  from: () => ({
    select: () => {
      const filters = [];
      const query = {
        gte: (column, value) => {
          filters.push((row) => row[column] >= value);
          return query;
        },
        in: (column, values) => {
          filters.push((row) => values.includes(row[column]));
          return query;
        },
        eq: (column, value) => {
          filters.push((row) => row[column] === value);
          return query;
        },
        then: (resolve) => resolve({
          count: attempts.filter((row) => filters.every((filter) => filter(row))).length,
          error: null,
        }),
      };
      return query;
    },
  }),
};

const addAttempt = (outcome, phoneHash, ipHash = 'shared-wifi', qrId = 'gym-qr') => {
  attempts.push({ outcome, phone_hash: phoneHash, ip_hash: ipHash, qr_id: qrId, created_at: new Date().toISOString() });
};

assert.equal(PUBLIC_CHECKIN_REQUEST_LIMIT, 120);
assert.deepEqual(CHECKIN_FAILURE_LIMITS, { phone_hash: 5, ip_hash: 30, qr_id: 100 });
assert.ok(10 * 3 < PUBLIC_CHECKIN_REQUEST_LIMIT);

for (let member = 0; member < 10; member += 1) {
  const phoneHash = `member-${member}`;
  addAttempt('lookup', phoneHash);
  addAttempt('confirm_issued', phoneHash);
  addAttempt('confirmed', phoneHash);
}

for (let member = 0; member < 10; member += 1) {
  assert.equal(await tooManyCheckinFailures({ supabase, column: 'ip_hash', value: 'shared-wifi' }), false);
  assert.equal(await tooManyCheckinFailures({ supabase, column: 'phone_hash', value: `member-${member}` }), false);
  assert.equal(await tooManyCheckinFailures({ supabase, column: 'qr_id', qrId: 'gym-qr' }), false);
}

let responseStatus = 200;
for (let lookup = 0; lookup < 6; lookup += 1) {
  const phoneLimited = await tooManyCheckinFailures({ supabase, column: 'phone_hash', value: 'unknown-phone' });
  const ipLimited = await tooManyCheckinFailures({ supabase, column: 'ip_hash', value: 'shared-wifi' });
  const qrLimited = await tooManyCheckinFailures({ supabase, column: 'qr_id', qrId: 'gym-qr' });
  if (phoneLimited || ipLimited || qrLimited) {
    addAttempt('rate_limited', 'unknown-phone');
    responseStatus = 429;
    break;
  }
  addAttempt('not_found', 'unknown-phone');
}

assert.equal(responseStatus, 429);
assert.equal(attempts.filter((row) => row.phone_hash === 'unknown-phone' && row.outcome === 'not_found').length, 5);
assert.equal(attempts.filter((row) => row.phone_hash === 'unknown-phone' && row.outcome === 'rate_limited').length, 1);
assert.equal(await tooManyCheckinFailures({ supabase, column: 'phone_hash', value: 'unknown-phone' }), true);

for (let attempt = 0; attempt < 5; attempt += 1) addAttempt('wrong_code', 'code-phone');
assert.equal(await tooManyCheckinFailures({ supabase, column: 'phone_hash', value: 'code-phone' }), true);
console.log('PASS 10 successful shared-IP check-ins stay below failure limits');
console.log('PASS sixth failed lookup for one phone number is rate-limited with 429');
console.log('PASS wrong-code attempts count toward the per-phone failure limit');
