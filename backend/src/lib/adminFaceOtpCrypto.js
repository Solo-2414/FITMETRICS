import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { isValidAdminDeviceId } from './adminDeviceTrust.js';

const signingKey = () => {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new Error('Admin step-up signing key is not configured.');
  return createHmac('sha256', secret).update('fitmetrics:admin-face-stepup-code:v1').digest();
};

export const hashAdminStepUpCode = (userId, code, salt = randomBytes(16).toString('hex')) => {
  const digest = createHmac('sha256', signingKey()).update(`${salt}:${userId}:${code}`).digest('hex');
  return `${salt}.${digest}`;
};

export const matchesAdminStepUpCode = (userId, code, storedHash) => {
  const [salt, expectedHex, ...extra] = String(storedHash || '').split('.');
  if (!/^[a-f0-9]{32}$/i.test(salt || '') || !/^[a-f0-9]{64}$/i.test(expectedHex || '') || extra.length) return false;
  const actual = createHmac('sha256', signingKey()).update(`${salt}:${userId}:${code}`).digest();
  const expected = Buffer.from(expectedHex, 'hex');
  return timingSafeEqual(actual, expected);
};

export const hashAdminStepUpIp = (ip) =>
  createHmac('sha256', signingKey()).update(`ip:${String(ip || 'unknown')}`).digest('hex');

export const hashAdminDeviceId = (deviceId) => {
  if (!isValidAdminDeviceId(deviceId)) throw new TypeError('A valid admin device identifier is required.');
  return createHmac('sha256', signingKey())
    .update(`fitmetrics:admin-device-id:v1:${deviceId}`)
    .digest('hex');
};

export const deriveAdminStepUpEmailPayloadKey = () => createHmac('sha256', signingKey())
  .update('fitmetrics:admin-face-stepup-email-payload:v1')
  .digest();
