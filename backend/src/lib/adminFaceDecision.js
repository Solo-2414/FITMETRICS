const REASON_CODES = new Set([
  'selfie_quality_low',
  'liveness_failed',
  'face_no_match',
  'face_weak_match',
  'id_not_authentic',
  'id_expired',
  'id_name_mismatch',
  'id_unreadable',
  'provider_unavailable',
  'no_reference',
  'locked',
]);

const BAND_RANK = Object.freeze({ none: 0, weak: 1, match: 2, strong: 3 });
const FAILURE_WINDOW_MS = 15 * 60_000;
const LIVENESS_WARNINGS = new Set(['FACE_LIVENESS_ERR', 'RECAPTURED_FACE']);

const finiteNumber = (value) => {
  if ((typeof value !== 'number' && typeof value !== 'string') || String(value).trim() === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

export const safeReasonCodes = (codes = []) => Array.isArray(codes)
  ? [...new Set(codes.filter((code) => REASON_CODES.has(code)))]
  : [];

export function idAnalyzerHasLivenessWarning(result) {
  const warnings = Array.isArray(result?.warning) ? result.warning : [];
  return warnings.some((warning) =>
    typeof warning?.code === 'string' && LIVENESS_WARNINGS.has(warning.code.toUpperCase()));
}

export function faceppBand(result) {
  const confidence = finiteNumber(result?.confidence);
  const thresholds = result?.thresholds;
  if (confidence === null || !thresholds || typeof thresholds !== 'object') return 'none';
  const strong = finiteNumber(thresholds['1e-5']);
  const match = finiteNumber(thresholds['1e-4']);
  const weak = finiteNumber(thresholds['1e-3']);
  if ([strong, match, weak].some((value) => value === null)) return 'none';
  if (confidence >= strong) return 'strong';
  if (confidence >= match) return 'match';
  if (confidence >= weak) return 'weak';
  return 'none';
}

export function bandPasses(band, configuredBand = '1e-4') {
  const required = { '1e-3': 'weak', '1e-4': 'match', '1e-5': 'strong' }[configuredBand];
  return Boolean(required && BAND_RANK[band] >= BAND_RANK[required]);
}

export function evaluateEnrollment({
  qualityOk,
  requireId = true,
  idResult = null,
  faceBand = 'none',
  passBand = '1e-4',
}) {
  const reasons = [];
  if (!qualityOk) reasons.push('selfie_quality_low');
  if (requireId) {
    if (!idResult?.readable) reasons.push('id_unreadable');
    else {
      if (idResult.expired) reasons.push('id_expired');
      if (!idResult.authentic) reasons.push('id_not_authentic');
      if (!idResult.livenessPassed) reasons.push('liveness_failed');
      if (idResult.nameResult !== 'match') reasons.push(idResult.nameResult === 'unreadable' ? 'id_unreadable' : 'id_name_mismatch');
      if (!idResult.faceMatched) reasons.push('face_no_match');
    }
  } else if (!idResult?.livenessPassed) {
    reasons.push('liveness_failed');
  }
  if (requireId && !bandPasses(faceBand, passBand)) {
    reasons.push(faceBand === 'none' ? 'face_no_match' : 'face_weak_match');
  }
  return { passed: reasons.length === 0, reasonCodes: safeReasonCodes(reasons) };
}

export function evaluateVerification({
  qualityOk,
  livenessPassed,
  faceBand = 'none',
  passBand = '1e-4',
  hasReference = true,
}) {
  const reasons = [];
  if (!hasReference) reasons.push('no_reference');
  if (!qualityOk) reasons.push('selfie_quality_low');
  if (!livenessPassed) reasons.push('liveness_failed');
  if (!bandPasses(faceBand, passBand)) {
    reasons.push(faceBand === 'none' ? 'face_no_match' : 'face_weak_match');
  }
  return { passed: reasons.length === 0, reasonCodes: safeReasonCodes(reasons) };
}

export function lockoutState(attempts, now = Date.now(), maxFailures = 5) {
  const cutoff = now - FAILURE_WINDOW_MS;
  const failures = (attempts || [])
    .filter((attempt) => attempt?.kind === 'verify'
      && attempt?.outcome === 'fail'
      && Date.parse(attempt.created_at) > cutoff)
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  const retryAt = failures.length >= maxFailures
    ? Date.parse(failures[0].created_at) + FAILURE_WINDOW_MS
    : null;
  const lockedUntil = retryAt && retryAt > now ? new Date(retryAt).toISOString() : null;
  return {
    locked: Boolean(lockedUntil),
    lockedUntil,
    attemptsLeft: Math.max(0, maxFailures - failures.length),
    failures: failures.length,
  };
}

export function fallbackAllowed({ lastAttempt, noCamera = false, locked = false, now = Date.now() }) {
  if (locked) return false;
  const timestamp = Date.parse(lastAttempt?.created_at);
  const isRecent = Number.isFinite(timestamp) && timestamp > now - FAILURE_WINDOW_MS;
  const reasonCodes = safeReasonCodes(lastAttempt?.reason_codes || []);
  if (isRecent && lastAttempt?.kind === 'verify'
    && (reasonCodes.includes('face_no_match') || reasonCodes.includes('face_weak_match')
      || reasonCodes.includes('liveness_failed') || reasonCodes.includes('locked'))) {
    return false;
  }
  return Boolean(noCamera || (isRecent && lastAttempt?.outcome === 'provider_unavailable'));
}

export function grantIsValid(grant, userId, sessionId, now = Date.now()) {
  return Boolean(grant
    && grant.user_id === userId
    && typeof sessionId === 'string'
    && sessionId.length > 0
    && grant.session_id === sessionId
    && Date.parse(grant.expires_at) > now);
}

export function publicResult({
  verified = false,
  reasonCodes = [],
  attemptsLeft = null,
  retryAfter = null,
  hints = [],
} = {}) {
  return {
    verified: Boolean(verified),
    reason_codes: safeReasonCodes(reasonCodes),
    ...(Number.isInteger(attemptsLeft) ? { attempts_left: attemptsLeft } : {}),
    ...(Number.isInteger(retryAfter) ? { retry_after: retryAfter } : {}),
    ...(Array.isArray(hints) && hints.length ? { hints } : {}),
  };
}
