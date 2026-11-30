import assert from 'node:assert/strict';
import { readAuthClaims } from '../src/lib/authClaims.js';
import { mfaGate } from '../src/lib/mfaGate.js';

function token(payload) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `header.${encode(payload)}.signature`;
}

assert.equal(readAuthClaims(token({ aal: 'aal1', session_id: 's1', iat: 10, amr: [{ method: 'password', timestamp: 10 }] })).aal, 'aal1');
assert.equal(readAuthClaims(token({ aal: 'aal2', session_id: 's2', iat: 20 })).aal, 'aal2');
assert.equal(readAuthClaims(token({ session_id: 's3' })).aal, null);
assert.equal(readAuthClaims('malformed').aal, null);
assert.equal(readAuthClaims(null).sessionId, null);

assert.deepEqual(mfaGate({ role: 'admin', aal: 'aal1', enforced: true }), { allow: false, code: 'MFA_REQUIRED' });
assert.deepEqual(mfaGate({ role: 'admin', aal: null, enforced: true }), { allow: false, code: 'MFA_REQUIRED' });
assert.deepEqual(mfaGate({ role: 'admin', aal: 'aal2', enforced: true }), { allow: true, code: null });
assert.deepEqual(mfaGate({ role: 'admin', aal: 'aal1', enforced: false }), { allow: true, code: null });
for (const role of ['clerk', 'member']) {
  assert.deepEqual(mfaGate({ role, aal: null, enforced: true }), { allow: true, code: null });
}

console.log('Admin MFA offline tests passed.');
