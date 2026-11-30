import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { deriveEmailPayloadKey } from './passwordResetCrypto.js';
import { deriveAdminStepUpEmailPayloadKey } from './adminFaceOtpCrypto.js';

const ENCRYPTED_PREFIX = 'encrypted-v1:';

export const protectEmailPayload = (emailType, payload) => {
  if (!['password_otp', 'admin_stepup_otp'].includes(emailType)) return payload;
  const iv = randomBytes(12);
  const key = emailType === 'admin_stepup_otp' ? deriveAdminStepUpEmailPayloadKey() : deriveEmailPayloadKey();
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(payload), 'utf8'),
    cipher.final(),
  ]);
  const encrypted = [
    iv.toString('base64url'),
    cipher.getAuthTag().toString('base64url'),
    ciphertext.toString('base64url'),
  ].join('.');
  return { encrypted_payload: `${ENCRYPTED_PREFIX}${encrypted}` };
};

export const revealEmailPayload = (emailType, payload) => {
  if (!['password_otp', 'admin_stepup_otp'].includes(emailType)) return payload;
  const encrypted = payload?.encrypted_payload;
  if (typeof encrypted !== 'string' || !encrypted.startsWith(ENCRYPTED_PREFIX)) {
    throw new Error('One-time email payload is not encrypted.');
  }
  const [ivValue, tagValue, ciphertextValue, ...extra] = encrypted
    .slice(ENCRYPTED_PREFIX.length)
    .split('.');
  if (!ivValue || !tagValue || !ciphertextValue || extra.length) {
    throw new Error('One-time email payload is malformed.');
  }
  const key = emailType === 'admin_stepup_otp' ? deriveAdminStepUpEmailPayloadKey() : deriveEmailPayloadKey();
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivValue, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagValue, 'base64url'));
  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(ciphertextValue, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
  return JSON.parse(plaintext);
};
