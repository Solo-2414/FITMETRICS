import assert from 'node:assert/strict';
import {
  checkinQrStatus,
  decryptSavedCheckinToken,
  encryptSavedCheckinToken,
} from '../src/lib/checkinQr.js';

const secret = 'offline-test-secret-with-enough-entropy';
const results = [];
const test = (name, fn) => {
  try { fn(); results.push(['PASS', name]); }
  catch (error) { results.push(['FAIL', name, error.message]); }
};

test('saved QR token encryption round-trips with the same secret', () => {
  const token = 'phone-check-in-token';
  const encrypted = encryptSavedCheckinToken(token, secret);
  assert.notEqual(encrypted, token);
  assert.equal(decryptSavedCheckinToken(encrypted, secret), token);
});
test('encrypted QR tokens require the original secret and valid data', () => {
  const encrypted = encryptSavedCheckinToken('phone-check-in-token', secret);
  assert.throws(() => decryptSavedCheckinToken(encrypted, 'a-different-secret'));
  assert.throws(() => decryptSavedCheckinToken('invalid', secret), /data is invalid/i);
  assert.throws(() => encryptSavedCheckinToken('token', ''));
});
test('status derivation gives revocation priority, then expiry', () => {
  const now = Date.parse('2026-12-01T00:00:00Z');
  assert.equal(checkinQrStatus({ expires_at: null }, now), 'active');
  assert.equal(checkinQrStatus({ expires_at: '2026-11-30T23:59:59Z' }, now), 'expired');
  assert.equal(checkinQrStatus({ expires_at: '2026-11-30T23:59:59Z', revoked_at: '2026-11-30T23:00:00Z' }, now), 'revoked');
});

for (const [status, name, message] of results) console.log(`${status}  ${name}${message ? `\n      -> ${message}` : ''}`);
process.exit(results.some(([status]) => status === 'FAIL') ? 1 : 0);
