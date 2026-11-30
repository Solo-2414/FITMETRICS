const DEFAULT_RETENTION_DAYS = 365;
const DAY_MS = 24 * 60 * 60 * 1000;

export const getAdminFaceRetentionDays = (rawValue = process.env.ADMIN_FACE_RETENTION_DAYS) => {
  const days = rawValue === undefined || rawValue === ''
    ? DEFAULT_RETENTION_DAYS
    : Number(rawValue);
  if (!Number.isInteger(days) || days < 1 || days > 3650) {
    throw new Error('ADMIN_FACE_RETENTION_DAYS must be a whole number from 1 to 3650.');
  }
  return days;
};

export const isAdminFaceRetentionExpired = (enrolledAt, now, retentionDays) => {
  const enrolledAtTime = Date.parse(enrolledAt);
  return !Number.isFinite(enrolledAtTime)
    || enrolledAtTime <= now.getTime() - retentionDays * DAY_MS;
};
