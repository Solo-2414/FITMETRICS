import assert from 'node:assert/strict';
import {
  deviceExpiryFrom,
  getAdminDeviceTrustDays,
  isAdminDeviceExemptPath,
  isTrustedDevice,
  isValidAdminDeviceId,
  sanitizeDeviceLabel,
} from '../src/lib/adminDeviceTrust.js';
import { hashAdminDeviceId } from '../src/lib/adminFaceOtpCrypto.js';
import { parseTrustProxyHops } from '../src/lib/trustProxy.js';

process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-secret-for-offline-device-tests';

const deviceId = 'A'.repeat(43);
assert.equal(isValidAdminDeviceId(deviceId), true);
assert.equal(isValidAdminDeviceId(`${deviceId}A`), false);
const deviceHash = hashAdminDeviceId(deviceId);
assert.match(deviceHash, /^[a-f0-9]{64}$/);
assert.equal(hashAdminDeviceId(deviceId), deviceHash);
assert.notEqual(hashAdminDeviceId('B'.repeat(43)), deviceHash);

assert.equal(getAdminDeviceTrustDays('30'), 30);
assert.throws(() => getAdminDeviceTrustDays('0'), /ADMIN_DEVICE_TRUST_DAYS/);
assert.equal(parseTrustProxyHops(undefined), 0);
assert.equal(parseTrustProxyHops('0'), 0);
assert.equal(parseTrustProxyHops('1'), 1);
assert.equal(parseTrustProxyHops('5'), 5);
assert.throws(() => parseTrustProxyHops(''), /TRUST_PROXY_HOPS/);
assert.throws(() => parseTrustProxyHops('1.5'), /TRUST_PROXY_HOPS/);
assert.throws(() => parseTrustProxyHops('-1'), /TRUST_PROXY_HOPS/);
assert.throws(() => parseTrustProxyHops('6'), /TRUST_PROXY_HOPS/);
const now = Date.parse('2026-01-01T00:00:00.000Z');
const firstExpiry = deviceExpiryFrom(now, 30);
const laterExpiry = deviceExpiryFrom(now + 7 * 86_400_000, 30);
assert.equal(firstExpiry, '2026-01-31T00:00:00.000Z');
assert.ok(Date.parse(laterExpiry) > Date.parse(firstExpiry));
assert.equal(isTrustedDevice({
  expectedHash: deviceHash,
  storedHash: deviceHash,
  expiresAt: firstExpiry,
  now,
}), true);
assert.equal(isTrustedDevice({
  expectedHash: deviceHash,
  storedHash: deviceHash,
  expiresAt: firstExpiry,
  now: Date.parse(firstExpiry),
}), false);
assert.equal(isTrustedDevice({
  expectedHash: 'f'.repeat(64),
  storedHash: deviceHash,
  expiresAt: firstExpiry,
  now,
}), false);

assert.equal(isAdminDeviceExemptPath('/api/auth/session'), true);
assert.equal(isAdminDeviceExemptPath('/api/admin/face-stepup/verify?x=1'), true);
assert.equal(isAdminDeviceExemptPath('/api/admin/device/status'), true);
assert.equal(isAdminDeviceExemptPath('/api/admin/deviceevil'), false);
assert.equal(isAdminDeviceExemptPath('/api/admin/devices'), false);

assert.equal(sanitizeDeviceLabel('Mozilla/5.0 (Windows NT 10.0) Chrome/120.0.0.0'), 'Chrome on Windows');
assert.equal(sanitizeDeviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Version/17.0 Mobile Safari/604.1'), 'Safari on iOS');
assert.equal(sanitizeDeviceLabel('<script>alert(1)</script>'), 'Browser on device');

console.log('Admin trusted-device offline tests passed.');
