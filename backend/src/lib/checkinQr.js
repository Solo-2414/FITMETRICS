import crypto from 'node:crypto';

const WINDOW_SECONDS = 60;

const savedQrKey = (secretValue = process.env.CHECKIN_CONFIRM_SECRET) => {
  if (!secretValue) {
    const error = new Error('Phone check-in isn’t set up yet. Ask the admin to finish setup.');
    error.statusCode = 503;
    throw error;
  }
  return Buffer.from(crypto.hkdfSync(
    'sha256',
    Buffer.from(secretValue, 'utf8'),
    Buffer.from('FITMETRICS:saved-checkin-qr:v1', 'utf8'),
    Buffer.from('token-encryption', 'utf8'),
    32,
  ));
};

const secret = () => {
  const value = process.env.CHECKIN_QR_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!value) {
    const error = new Error('Member QR check-in is not configured.');
    error.statusCode = 503;
    throw error;
  }
  return value;
};

const signatureFor = (window) => crypto.createHmac('sha256', secret()).update(String(window)).digest('base64url');

export const createCheckinToken = (now = Date.now()) => {
  const window = Math.floor(now / 1000 / WINDOW_SECONDS);
  return `${window}.${signatureFor(window)}`;
};

export const verifyCheckinToken = (token, now = Date.now()) => {
  if (typeof token !== 'string') return false;
  const [windowText, signature] = token.split('.');
  const window = Number(windowText);
  if (!Number.isInteger(window) || !signature) return false;
  const currentWindow = Math.floor(now / 1000 / WINDOW_SECONDS);
  if (window < currentWindow - 1 || window > currentWindow) return false;
  const expected = signatureFor(window);
  const actual = Buffer.from(signature);
  const wanted = Buffer.from(expected);
  return actual.length === wanted.length && crypto.timingSafeEqual(actual, wanted);
};

export const checkinQrExpiry = (now = Date.now()) => {
  const currentWindow = Math.floor(now / 1000 / WINDOW_SECONDS);
  return new Date((currentWindow + 1) * WINDOW_SECONDS * 1000).toISOString();
};

export const encryptSavedCheckinToken = (token, secretValue) => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', savedQrKey(secretValue), iv);
  const encrypted = Buffer.concat([cipher.update(String(token), 'utf8'), cipher.final()]);
  return `v1.${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${encrypted.toString('base64url')}`;
};

export const decryptSavedCheckinToken = (value, secretValue) => {
  const [version, ivValue, tagValue, encryptedValue] = String(value || '').split('.');
  if (version !== 'v1' || !ivValue || !tagValue || !encryptedValue) {
    throw new Error('Saved QR code data is invalid.');
  }
  const decipher = crypto.createDecipheriv('aes-256-gcm', savedQrKey(secretValue), Buffer.from(ivValue, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagValue, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(encryptedValue, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
};

export const checkinQrStatus = (code, now = Date.now()) => {
  if (code?.revoked_at) return 'revoked';
  if (code?.expires_at && new Date(code.expires_at).getTime() <= now) return 'expired';
  return 'active';
};
