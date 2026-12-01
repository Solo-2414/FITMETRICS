const DEVICE_ID_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const isValidAdminDeviceId = (value) =>
  typeof value === 'string' && DEVICE_ID_PATTERN.test(value);

export const isUuid = (value) =>
  typeof value === 'string' && UUID_PATTERN.test(value);

export function getAdminDeviceTrustDays(value = process.env.ADMIN_DEVICE_TRUST_DAYS) {
  const days = Number(value || 30);
  if (!Number.isInteger(days) || days < 1 || days > 365) {
    throw new Error('ADMIN_DEVICE_TRUST_DAYS must be a whole number from 1 to 365.');
  }
  return days;
}

export function deviceExpiryFrom(now = Date.now(), days = getAdminDeviceTrustDays()) {
  const timestamp = now instanceof Date ? now.getTime() : Number(now);
  if (!Number.isFinite(timestamp) || !Number.isInteger(days) || days < 1 || days > 365) {
    throw new TypeError('A valid timestamp and device trust period are required.');
  }
  return new Date(timestamp + days * 24 * 60 * 60 * 1000).toISOString();
}

export function isTrustedDevice({ expectedHash, storedHash, expiresAt, now = Date.now() }) {
  const expiry = Date.parse(expiresAt);
  const timestamp = now instanceof Date ? now.getTime() : Number(now);
  return Boolean(expectedHash
    && storedHash === expectedHash
    && Number.isFinite(expiry)
    && Number.isFinite(timestamp)
    && expiry > timestamp);
}

export function sanitizeDeviceLabel(userAgent) {
  const value = typeof userAgent === 'string' ? userAgent.slice(0, 1000) : '';
  const browser = /(?:EdgA?|EdgiOS)\//i.test(value) ? 'Edge'
    : /(?:OPR|Opera)\//i.test(value) ? 'Opera'
      : /Firefox\//i.test(value) ? 'Firefox'
        : /CriOS\//i.test(value) ? 'Chrome'
          : /Chrome\//i.test(value) ? 'Chrome'
            : /Version\/[\d.]+.*Safari\//i.test(value) ? 'Safari'
              : 'Browser';
  const platform = /Android/i.test(value) ? 'Android'
    : /iPhone|iPad|iPod/i.test(value) ? 'iOS'
      : /Windows NT/i.test(value) ? 'Windows'
        : /Macintosh|Mac OS X/i.test(value) ? 'macOS'
          : /Linux/i.test(value) ? 'Linux'
            : 'device';
  return `${browser} on ${platform}`.slice(0, 80);
}

export function isAdminDeviceExemptPath(value) {
  if (typeof value !== 'string') return false;
  const path = value.split('?')[0];
  return ['/api/auth', '/api/admin/face-stepup', '/api/admin/device']
    .some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}
