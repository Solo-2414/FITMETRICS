import { Router } from 'express';
import crypto, { randomInt } from 'node:crypto';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import { supabaseAdmin } from '../config/supabase.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { requireFaceStepUp } from '../middleware/faceStepUp.js';
import { FACE_IMAGE_MAX_FILE_BYTES, IdentityInputError } from '../lib/faceImageInput.js';
import { latestGrant } from '../lib/adminFaceGrants.js';
import {
  ADMIN_FACE_BUCKET,
  normalizeAdminFaceImage,
  normalizeAdminFaceImageWithDiagnostics,
} from '../lib/adminFaceImages.js';
import {
  buildIdAnalyzerScanDiagnostics,
  isIdAnalyzerDiagnosticsEnabled,
} from '../lib/idAnalyzerDiagnostics.js';
import {
  firstIdAnalyzerValue,
  normalizedNameFromIdAnalyzerScan,
} from '../lib/adminFaceScanData.js';
import { getAdminFaceRetentionDays } from '../lib/adminFaceRetention.js';
import {
  evaluateEnrollment,
  evaluateVerification,
  fallbackAllowed,
  faceppBand,
  grantIsValid,
  idAnalyzerHasLivenessWarning,
  lockoutState,
  publicResult,
  safeReasonCodes,
} from '../lib/adminFaceDecision.js';
import { matchAdminName } from '../lib/adminNameMatch.js';
import { idQualityHintKeys, safeProviderFailure, sanitizeProviderDiagnostics } from '../lib/adminFaceDiagnostics.js';
import { evaluateIdPortraitFaces } from '../lib/adminFacePortrait.js';
import {
  adminFaceProviderFailureResponse,
  badImageReasonForOperation,
} from '../lib/adminFaceProviderErrors.js';
import { runAndDeleteIdAnalyzerTransaction } from '../lib/adminFaceTransactions.js';
import { hashAdminStepUpCode, hashAdminStepUpIp, matchesAdminStepUpCode } from '../lib/adminFaceOtpCrypto.js';
import { compareFaces, detectFace } from '../services/adminFace/faceppClient.js';
import { removeAdminTrustedDevices } from '../services/adminDeviceTrust.js';
import {
  checkFaceLiveness,
  deleteTransaction,
  scanId,
  verifyFaceAgainstReference,
} from '../services/adminFace/idAnalyzerClient.js';
import { enqueueEmail } from '../services/emailQueue.js';

export const ADMIN_FACE_CONSENT_VERSION = 'admin-face-consent-v3';
const ACCEPTED_FACE_CONSENT_VERSIONS = new Set([
  'admin-face-consent-v1',
  'admin-face-consent-v2',
  ADMIN_FACE_CONSENT_VERSION,
]);
const FAILURE_WINDOW_MS = 15 * 60_000;
const OTP_TTL_MS = 10 * 60_000;
const PASS_BANDS = new Set(['1e-3', '1e-4', '1e-5']);
const MATCH_WARNINGS = new Set(['FACE_MISMATCH', 'FACE_IDENTICAL']);
const QUALITY_WARNINGS = new Set([
  'DOCUMENT_EXPIRED',
  'IMAGE_TOO_BLURRY',
  'GLARE_DETECTED',
  'IMAGE_TOO_SMALL',
  'INVALID_CAMERA_PERSPECTIVE',
  'UNRECOGNIZED_DOCUMENT',
  'SELFIE_FACE_NOT_FOUND',
  'SELFIE_MULTIPLE_FACES',
  'DOCUMENT_FACE_NOT_FOUND',
]);
const ID_UNREADABLE_WARNINGS = new Set([
  'IMAGE_TOO_BLURRY',
  'GLARE_DETECTED',
  'IMAGE_TOO_SMALL',
  'INVALID_CAMERA_PERSPECTIVE',
  'UNRECOGNIZED_DOCUMENT',
  'DOCUMENT_FACE_NOT_FOUND',
  'DOCUMENT_FACE_LANDMARK_ERR',
]);
const consentText = (retentionDays, requireId) => `${requireId
  ? 'I agree to send my ID photo and selfie to ID Analyzer and Face++ for a one-time check.'
  : 'I agree to send my selfie to ID Analyzer for a one-time liveness check. No ID photo is needed and no ID binding is performed.'} A short blink and head-turn check runs in my browser. Live video and intermediate frames are not uploaded; only the final ${requireId ? 'ID photo and selfie' : 'selfie photo'} are sent. ${requireId ? 'My ID photo is not kept.' : 'No ID photo is collected.'} One reference selfie is stored privately for up to ${retentionDays} days, then deleted, or until I remove it. Each later confirmation sends a live selfie for comparison and does not keep it. A new device may also ask me for a live selfie. Processing happens outside the Philippines. Face confirmation is an extra check on top of my authenticator app, not a replacement.`;

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: FACE_IMAGE_MAX_FILE_BYTES, files: 2, fields: 4, fieldSize: 256 },
});
const ipLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many face confirmation requests. Try again later.', code: 'FACE_RATE_LIMITED' },
});
const requireStepUpMfa = (req, res, next) => {
  if (req.auth?.aal === 'aal2') return next();
  return res.status(403).json({ error: 'Confirm with your authenticator app.', code: 'MFA_REQUIRED' });
};

router.use('/admin/face-stepup', requireAuth, requireRole('admin'), requireStepUpMfa, ipLimiter);

const config = () => {
  const minutes = Number(process.env.ADMIN_FACE_STEPUP_MINUTES || 15);
  const maxFailures = Number(process.env.ADMIN_FACE_MAX_FAILURES || 5);
  const requireId = process.env.ADMIN_FACE_REQUIRE_ID_ON_ENROLL !== 'false';
  const passBand = process.env.FACEPP_PASS_BAND || '1e-4';
  const retentionDays = getAdminFaceRetentionDays();
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 60) {
    throw new Error('ADMIN_FACE_STEPUP_MINUTES must be a whole number from 1 to 60.');
  }
  if (!Number.isInteger(maxFailures) || maxFailures < 1 || maxFailures > 10) {
    throw new Error('ADMIN_FACE_MAX_FAILURES must be a whole number from 1 to 10.');
  }
  if (!PASS_BANDS.has(passBand)) throw new Error('FACEPP_PASS_BAND must be 1e-3, 1e-4, or 1e-5.');
  return { minutes, maxFailures, requireId, passBand, retentionDays };
};

const audit = async (actorId, action, entityId, reasonCodes = [], providerDiagnostics = null) => {
  const details = { reason_codes: safeReasonCodes(reasonCodes) };
  if (providerDiagnostics) {
    details.provider_diagnostics = sanitizeProviderDiagnostics(providerDiagnostics);
  }
  const { error } = await supabaseAdmin.from('audit_log').insert({
    actor_id: actorId,
    action,
    entity_type: 'admin_face_enrollment',
    entity_id: entityId || null,
    details,
  });
  if (error) throw error;
};

const recordAttempt = async (userId, kind, outcome, reasonCodes = []) => {
  const { error } = await supabaseAdmin.from('admin_face_attempts').insert({
    user_id: userId,
    kind,
    outcome,
    reason_codes: safeReasonCodes(reasonCodes),
  });
  if (error) throw error;
};

const recentAttempts = async (userId) => {
  const { data, error } = await supabaseAdmin.from('admin_face_attempts')
    .select('kind, outcome, reason_codes, created_at')
    .eq('user_id', userId)
    .eq('kind', 'verify')
    .eq('outcome', 'fail')
    .gte('created_at', new Date(Date.now() - FAILURE_WINDOW_MS).toISOString())
    .order('created_at', { ascending: false })
    .limit(10);
  if (error) throw error;
  return data || [];
};

const latestAttempt = async (userId) => {
  const { data, error } = await supabaseAdmin.from('admin_face_attempts')
    .select('kind, outcome, reason_codes, created_at')
    .eq('user_id', userId)
    .eq('kind', 'verify')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data;
};

const getEnrollment = async (userId) => {
  const { data, error } = await supabaseAdmin.from('admin_face_enrollments')
    .select('user_id, reference_image_path, enrolled_at, consent_version, id_doc_type, id_last4, id_name_match, idanalyzer_decision, facepp_band')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;
  return data;
};

const createGrant = async (req, method) => {
  const sessionId = req.auth?.sessionId;
  if (typeof sessionId !== 'string' || !sessionId) {
    throw Object.assign(new Error('A valid admin session is required.'), { statusCode: 403, code: 'SESSION_REQUIRED' });
  }
  const { minutes } = config();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + minutes * 60_000).toISOString();
  const { data, error } = await supabaseAdmin.from('admin_stepup_grants').insert({
    user_id: req.user.id,
    session_id: sessionId,
    method,
    created_at: now.toISOString(),
    expires_at: expiresAt,
  }).select('id, expires_at, method').single();
  if (error) throw error;
  return data;
};

const checkLocked = async (userId) => {
  const settings = config();
  const state = lockoutState(await recentAttempts(userId), Date.now(), settings.maxFailures);
  return { ...state, maxFailures: settings.maxFailures };
};

const requireAal2 = (req, res) => {
  if (req.auth?.aal === 'aal2') return true;
  res.status(403).json({ error: 'Confirm with your authenticator app.', code: 'MFA_REQUIRED' });
  return false;
};

const requireGrant = async (req) => {
  const grant = await latestGrant(req.user.id, req.auth?.sessionId);
  return grantIsValid(grant, req.user.id, req.auth?.sessionId) ? grant : null;
};

const uploadReference = async (path, buffer) => {
  const { error } = await supabaseAdmin.storage.from(ADMIN_FACE_BUCKET).upload(path, buffer, {
    contentType: 'image/jpeg',
    cacheControl: '0',
    upsert: false,
  });
  if (error) throw error;
};

const removeReference = async (path) => {
  if (!path) return;
  const { error } = await supabaseAdmin.storage.from(ADMIN_FACE_BUCKET).remove([path]);
  if (error) throw error;
};

const fileAt = (req, field) => req.files?.[field]?.[0] || null;

const withIdAnalyzerDebugDiagnostics = (payload, diagnostics) => (
  isIdAnalyzerDiagnosticsEnabled() && diagnostics
    ? { ...payload, debug_diagnostics: diagnostics }
    : payload
);

const imageDiagnosticsFromInputError = (error) => {
  const image = error?.imageDiagnostics;
  if (!image || typeof image !== 'object' || Array.isArray(image)) return null;
  return image.purpose === 'document'
    ? { document: image }
    : { selfie: image };
};

const warningCodes = (response) => (Array.isArray(response?.warning) ? response.warning : [])
  .map((warning) => typeof warning?.code === 'string' ? warning.code.toUpperCase() : '')
  .filter(Boolean);

const hasWarning = (response, codes) => warningCodes(response).some((code) => codes.has(code));
const livenessResult = (result) => {
  const decision = typeof result?.decision === 'string' ? result.decision.toLowerCase() : '';
  return decision === 'accept' && !idAnalyzerHasLivenessWarning(result);
};

const scanResult = (scan, profileName) => {
  const name = normalizedNameFromIdAnalyzerScan(scan);
  const documentNumber = firstIdAnalyzerValue(scan?.data?.documentNumber);
  const documentType = firstIdAnalyzerValue(scan?.data?.documentType);
  const warnings = warningCodes(scan);
  const decision = typeof scan?.decision === 'string' ? scan.decision.toLowerCase() : '';
  const score = Number(scan?.scores?.faceCompare);
  const parsedType = documentType.trim().slice(0, 40);
  const safeType = /^[\p{L}\p{N} _-]{1,40}$/u.test(parsedType) ? parsedType : null;
  const idLast4 = documentNumber.replace(/[^a-z0-9]/gi, '').slice(-4).toUpperCase();
  const nameResult = matchAdminName(name, profileName);
  return {
    readable: Boolean(name) && !warnings.some((code) => ID_UNREADABLE_WARNINGS.has(code)),
    expired: warnings.includes('DOCUMENT_EXPIRED'),
    authentic: decision === 'accept' && !warnings.some((code) => QUALITY_WARNINGS.has(code)),
    faceMatched: Number.isFinite(score) && score > 0 && !hasWarning(scan, MATCH_WARNINGS),
    livenessPassed: !idAnalyzerHasLivenessWarning(scan),
    nameResult,
    decision,
    idDocType: safeType,
    idLast4: /^[A-Z0-9]{4}$/.test(idLast4) ? idLast4 : null,
  };
};

const faceVerificationResult = (result) => ({
  livenessPassed: !idAnalyzerHasLivenessWarning(result),
  faceMatched: typeof result?.decision === 'string'
    && result.decision.toLowerCase() === 'accept'
    && !hasWarning(result, MATCH_WARNINGS),
});

const finiteNumber = (value) => {
  if ((typeof value !== 'number' && typeof value !== 'string') || String(value).trim() === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const faceQuality = (face) => {
  const attributes = face?.attributes;
  const quality = attributes?.facequality;
  const blur = attributes?.blur?.blurness;
  const pose = attributes?.headpose;
  const eyes = attributes?.eyestatus;
  const qualityValue = finiteNumber(quality?.value);
  const qualityThreshold = finiteNumber(quality?.threshold);
  const blurValue = finiteNumber(blur?.value);
  const blurThreshold = finiteNumber(blur?.threshold);
  const qualityOk = qualityValue !== null
    && qualityThreshold !== null
    && qualityValue >= qualityThreshold;
  const blurOk = blurValue !== null
    && blurThreshold !== null
    && blurValue <= blurThreshold;
  const poseOk = [pose?.yaw_angle, pose?.pitch_angle, pose?.roll_angle]
    .every((angle) => finiteNumber(angle) !== null && Math.abs(finiteNumber(angle)) <= 20);
  const eyeOpen = (eye) => (finiteNumber(eye?.no_glass_eye_open) ?? 0) >= 50
    || (finiteNumber(eye?.normal_glass_eye_open) ?? 0) >= 50;
  const eyesOk = eyeOpen(eyes?.left_eye_status) && eyeOpen(eyes?.right_eye_status);
  return qualityOk && blurOk && poseOk && eyesOk;
};

const detectedSelfieQuality = async (image) => {
  const faces = await detectFace(image, 'detect_selfie');
  return faces.length === 1 && faceQuality(faces[0]);
};

const detectIdPortrait = async (image) => {
  const faces = await detectFace(image, 'detect_id');
  return evaluateIdPortraitFaces(faces);
};

const errorIsProviderUnavailable = (error) =>
  error?.name === 'AdminFaceProviderError' || error?.name === 'IdAnalyzerError';

const logProviderFailure = (operation, error) => {
  const failure = safeProviderFailure(error);
  if (failure) {
    console.warn(`[admin-face] ${operation} provider failure`, JSON.stringify({
      provider_error: failure,
    }));
  }
  return failure;
};

const runIdAnalyzerTransaction = (operation, call) => runAndDeleteIdAnalyzerTransaction(
  operation,
  call,
  deleteTransaction,
  (error) => logProviderFailure('transaction cleanup', error),
  (missingOperation) => {
    const failure = safeProviderFailure({
      provider: 'ID Analyzer',
      operation: missingOperation,
      kind: 'invalid_response',
    });
    console.warn('[admin-face] ID Analyzer transaction missing', JSON.stringify({
      provider_error: failure,
    }));
  },
);

const isMissingStorageObject = (error) => [error?.statusCode, error?.status]
  .some((status) => Number(status) === 404)
  || error?.error === 'Object not found'
  || error?.message === 'Object not found';

const attemptsResponse = async (userId) => {
  const state = await checkLocked(userId);
  if (state.locked) {
    const retryAfter = Math.max(1, Math.ceil((Date.parse(state.lockedUntil) - Date.now()) / 1000));
    return { locked: true, retryAfter, state };
  }
  return { locked: false, retryAfter: null, state };
};

const codeAllowedForRequest = async (userId, reason, locked) => {
  if (reason !== undefined && reason !== 'no_camera') return false;
  const latest = await latestAttempt(userId);
  return fallbackAllowed({
    lastAttempt: latest,
    noCamera: reason === 'no_camera',
    locked,
  });
};
const fieldsAreOnly = (body, allowed) => Object.keys(body || {}).every((key) => allowed.includes(key));

router.get('/admin/walk-ins/export.csv', requireAuth, requireRole('admin'), requireFaceStepUp, (_req, _res, next) => next());
router.get('/admin/reports/export', requireAuth, requireRole('admin'), requireFaceStepUp, (_req, _res, next) => next());
router.post('/admin/maintenance/backups', requireAuth, requireRole('admin'), requireFaceStepUp, (_req, _res, next) => next());
router.patch('/admin/settings', requireAuth, requireRole('admin'), requireFaceStepUp, (_req, _res, next) => next());
router.post('/admin/promos', requireAuth, requireRole('admin'), requireFaceStepUp, (_req, _res, next) => next());
router.patch('/admin/promos/:id', requireAuth, requireRole('admin'), requireFaceStepUp, (_req, _res, next) => next());
router.delete('/admin/promos/:id', requireAuth, requireRole('admin'), requireFaceStepUp, (_req, _res, next) => next());
router.post(['/plans', '/membership-plans'], requireAuth, requireRole('admin'), requireFaceStepUp, (_req, _res, next) => next());
router.patch(['/plans/:id', '/membership-plans/:id'], requireAuth, requireRole('admin'), requireFaceStepUp, (_req, _res, next) => next());
router.post('/users', requireAuth, (req, res, next) => (
  req.profile?.role === 'admin' ? requireFaceStepUp(req, res, next) : next()
));
router.patch('/users/:id', requireAuth, requireRole('admin'), requireFaceStepUp, (_req, _res, next) => next());
router.delete('/users/:id', requireAuth, requireRole('admin'), requireFaceStepUp, (_req, _res, next) => next());
router.post('/users/:id/password', requireAuth, requireRole('admin'), requireFaceStepUp, (_req, _res, next) => next());
router.post('/users/:id/password-reset', requireAuth, requireRole('admin'), requireFaceStepUp, (_req, _res, next) => next());

router.get('/admin/face-stepup/status', async (req, res, next) => {
  try {
    const settings = config();
    const [enrollment, grant, recent, last] = await Promise.all([
      getEnrollment(req.user.id),
      latestGrant(req.user.id, req.auth?.sessionId),
      recentAttempts(req.user.id),
      latestAttempt(req.user.id),
    ]);
    const lockout = lockoutState(recent, Date.now(), settings.maxFailures);
    res.json({
      enrolled: Boolean(enrollment),
      enrolled_at: enrollment?.enrolled_at || null,
      consent_version: enrollment?.consent_version || null,
      grant: {
        active: grantIsValid(grant, req.user.id, req.auth?.sessionId),
        expires_at: grant?.expires_at || null,
        method: grant?.method || null,
      },
      locked_until: lockout.lockedUntil,
      fallback_available: fallbackAllowed({ lastAttempt: last, noCamera: true, locked: lockout.locked }),
      config: {
        minutes: settings.minutes,
        require_id: settings.requireId,
        consent_text: consentText(settings.retentionDays, settings.requireId),
        consent_version: ADMIN_FACE_CONSENT_VERSION,
        retention_days: settings.retentionDays,
        profile_name: req.profile?.full_name || '',
      },
    });
  } catch (error) {
    next(error);
  }
});

router.post('/admin/face-stepup/enroll', upload.fields([
  { name: 'selfie_image', maxCount: 1 },
  { name: 'id_image', maxCount: 1 },
]), async (req, res, next) => {
  let uploadedPath = null;
  let previousPath = null;
  let attemptRecorded = false;
  let providerDiagnostics = null;
  let scanDebugDiagnostics = null;
  let imagePrecheckDiagnostics = null;
  try {
    if (!requireAal2(req, res)) return;
    if (!fieldsAreOnly(req.body, ['consent', 'consent_version'])) {
      throw new IdentityInputError('The enrollment request contains unsupported fields.');
    }
    const settings = config();
    const currentEnrollment = await getEnrollment(req.user.id);
    if (currentEnrollment && !await requireGrant(req)) {
      return res.status(403).json({
        code: 'STEPUP_REQUIRED',
        error: 'Confirm it’s you to replace your face confirmation.',
      });
    }
    if (req.body?.consent !== 'true' || !ACCEPTED_FACE_CONSENT_VERSIONS.has(req.body?.consent_version)) {
      throw new IdentityInputError('Record your explicit consent before uploading photos.');
    }
    const selfieFile = fileAt(req, 'selfie_image');
    const idFile = fileAt(req, 'id_image');
    if (!selfieFile) throw new IdentityInputError('A selfie is required.');
    if (settings.requireId && !idFile) throw new IdentityInputError('A government ID photo is required.');
    if (!settings.requireId && idFile) throw new IdentityInputError('An ID photo is not needed for this enrollment.');
    const [selfieResult, idImageResult] = await Promise.all([
      normalizeAdminFaceImageWithDiagnostics(selfieFile, 'selfie'),
      idFile
        ? normalizeAdminFaceImageWithDiagnostics(idFile, 'document')
        : Promise.resolve(null),
    ]);
    const selfie = selfieResult.buffer;
    const idImage = idImageResult?.buffer || null;
    imagePrecheckDiagnostics = {
      selfie: selfieResult.diagnostics,
      document: idImageResult?.diagnostics || null,
    };

    const qualityOk = await detectedSelfieQuality(selfie);
    let idResult = null;
    let idFaceBand = 'none';
    let scan = null;
    let liveness;
    if (idImage) {
      const portraitCheck = await detectIdPortrait(idImage);
      if (!portraitCheck.accepted) {
        scanDebugDiagnostics = buildIdAnalyzerScanDiagnostics({
          imageDiagnostics: imagePrecheckDiagnostics,
          localCheck: {
            portraitCheckAccepted: false,
            portraitFaceCount: portraitCheck.idFaceCount,
          },
        });
        providerDiagnostics = sanitizeProviderDiagnostics({
          noPortraitFaceFound: portraitCheck.noPortraitFaceFound,
          idFaceCount: portraitCheck.idFaceCount,
        });
        idResult = { readable: true, authentic: false, expired: false, livenessPassed: false, faceMatched: false, nameResult: 'unreadable' };
      } else {
        scan = await runIdAnalyzerTransaction('scan', () => scanId(idImage, selfie, {
          imageDiagnostics: imagePrecheckDiagnostics,
          onDiagnostics: (diagnostics) => {
            scanDebugDiagnostics = diagnostics;
          },
        }));
        providerDiagnostics = sanitizeProviderDiagnostics({
          response: scan,
          decision: scan?.decision,
          warningCodes: warningCodes(scan),
          idFaceCount: portraitCheck.idFaceCount,
        });
        idResult = scanResult(scan, req.profile.full_name || '');
        idFaceBand = faceppBand(await compareFaces(selfie, idImage));
      }
    } else {
      liveness = await runIdAnalyzerTransaction('liveness', () => checkFaceLiveness(selfie));
      providerDiagnostics = sanitizeProviderDiagnostics({
        response: liveness,
        decision: liveness?.decision,
        warningCodes: warningCodes(liveness),
      });
      idResult = { livenessPassed: livenessResult(liveness) };
    }
    const result = evaluateEnrollment({
      qualityOk,
      requireId: settings.requireId,
      idResult,
      faceBand: idFaceBand,
      passBand: settings.passBand,
    });
    if (!result.passed) {
      await recordAttempt(req.user.id, 'enroll', 'fail', result.reasonCodes);
      attemptRecorded = true;
      await audit(req.user.id, 'admin_face_enroll_failed', req.user.id, result.reasonCodes, providerDiagnostics);
      if (providerDiagnostics) {
        console.warn('[admin-face] enrollment ID diagnostics', JSON.stringify(providerDiagnostics));
      }
      return res.status(422).json(withIdAnalyzerDebugDiagnostics(publicResult({
        verified: false,
        reasonCodes: result.reasonCodes,
        hints: idQualityHintKeys(
          providerDiagnostics?.warning_codes,
          providerDiagnostics?.no_portrait_face_found,
        ),
      }), scanDebugDiagnostics));
    }

    const referencePath = `${req.user.id}/${crypto.randomUUID()}.jpg`;
    await uploadReference(referencePath, selfie);
    uploadedPath = referencePath;
    previousPath = currentEnrollment?.reference_image_path || null;
    const now = new Date().toISOString();
    const upsert = {
      user_id: req.user.id,
      reference_image_path: referencePath,
      enrolled_at: now,
      consent_version: ADMIN_FACE_CONSENT_VERSION,
      consent_at: now,
      id_doc_type: idResult?.idDocType || null,
      id_last4: idResult?.idLast4 || null,
      id_name_match: settings.requireId ? idResult.nameResult === 'match' : null,
      idanalyzer_decision: settings.requireId ? idResult.decision : null,
      facepp_band: settings.requireId ? idFaceBand : null,
    };
    if (currentEnrollment) {
      const { data: updated, error } = await supabaseAdmin.from('admin_face_enrollments')
        .update(upsert)
        .eq('user_id', req.user.id)
        .eq('reference_image_path', currentEnrollment.reference_image_path)
        .select('user_id')
        .maybeSingle();
      if (error) throw error;
      if (!updated) throw Object.assign(new Error('The enrollment changed. Try again.'), { statusCode: 409 });
    } else {
      const { error } = await supabaseAdmin.from('admin_face_enrollments').insert(upsert);
      if (error) throw error;
    }
    uploadedPath = null;
    if (previousPath) {
      try {
        await removeReference(previousPath);
      } catch (error) {
        const { error: rollbackError } = await supabaseAdmin.from('admin_face_enrollments')
          .update({
            reference_image_path: currentEnrollment.reference_image_path,
            enrolled_at: currentEnrollment.enrolled_at,
            consent_version: currentEnrollment.consent_version,
            consent_at: currentEnrollment.consent_at,
            id_doc_type: currentEnrollment.id_doc_type,
            id_last4: currentEnrollment.id_last4,
            id_name_match: currentEnrollment.id_name_match,
            idanalyzer_decision: currentEnrollment.idanalyzer_decision,
            facepp_band: currentEnrollment.facepp_band,
          })
          .eq('user_id', req.user.id);
        if (rollbackError) throw rollbackError;
        await removeReference(referencePath);
        throw error;
      }
    }
    const grant = await createGrant(req, 'face');
    await recordAttempt(req.user.id, 'enroll', 'pass');
    attemptRecorded = true;
    await audit(
      req.user.id,
      currentEnrollment ? 'admin_face_replaced' : 'admin_face_enrolled',
      req.user.id,
    );
    res.status(201).json(withIdAnalyzerDebugDiagnostics({
      enrolled: true,
      grant: { expires_at: grant.expires_at, method: grant.method },
    }, scanDebugDiagnostics));
  } catch (error) {
    if (uploadedPath) await removeReference(uploadedPath);
    if (error instanceof IdentityInputError) {
      const inputDiagnostics = imageDiagnosticsFromInputError(error);
      const debugDiagnostics = inputDiagnostics
        ? buildIdAnalyzerScanDiagnostics({ imageDiagnostics: inputDiagnostics })
        : null;
      return res.status(error.statusCode).json(withIdAnalyzerDebugDiagnostics({
        error: error.message,
      }, debugDiagnostics));
    }
    if (!attemptRecorded) {
      if (error?.debugDiagnostics) scanDebugDiagnostics = error.debugDiagnostics;
      const providerError = errorIsProviderUnavailable(error)
        ? logProviderFailure('enrollment', error)
        : null;
      if (providerError) {
        providerDiagnostics = sanitizeProviderDiagnostics({
          ...providerDiagnostics,
          providerError,
        });
      }
      const badImage = providerError?.kind === 'bad_image';
      const providerUnavailable = Boolean(providerError && !badImage);
      const reasonCodes = badImage
        ? [badImageReasonForOperation(error.operation, Boolean(fileAt(req, 'id_image')))]
        : providerUnavailable ? ['provider_unavailable'] : [];
      await recordAttempt(
        req.user.id,
        'enroll',
        providerUnavailable ? 'provider_unavailable' : 'fail',
        reasonCodes,
      );
      await audit(req.user.id, 'admin_face_enroll_failed', req.user.id, reasonCodes, providerDiagnostics);
      if (providerUnavailable) {
        const failure = adminFaceProviderFailureResponse(providerError);
        return res.status(failure.status).json(withIdAnalyzerDebugDiagnostics({
          ...publicResult({ verified: false, reasonCodes }),
          code: failure.code,
          error: failure.error,
        }, scanDebugDiagnostics));
      }
      if (badImage) {
        return res.status(422).json(withIdAnalyzerDebugDiagnostics(
          publicResult({ verified: false, reasonCodes }),
          scanDebugDiagnostics,
        ));
      }
    }
    next(error);
  }
});

router.post('/admin/face-stepup/verify', upload.fields([
  { name: 'selfie_image', maxCount: 1 },
]), async (req, res, next) => {
  let providerDiagnostics = null;
  try {
    if (!fieldsAreOnly(req.body, [])) throw new IdentityInputError('The verification request contains unsupported fields.');
    const sessionId = req.auth?.sessionId;
    if (typeof sessionId !== 'string' || !sessionId) {
      return res.status(403).json({ error: 'A valid admin session is required.', code: 'SESSION_REQUIRED' });
    }
    const locked = await attemptsResponse(req.user.id);
    if (locked.locked) {
      await audit(req.user.id, 'admin_face_locked', req.user.id, ['locked']);
      return res.status(429).json({
        ...publicResult({
        verified: false,
        reasonCodes: ['locked'],
        attemptsLeft: 0,
        retryAfter: locked.retryAfter,
        }),
        code: 'FACE_LOCKED',
      });
    }
    const enrollment = await getEnrollment(req.user.id);
    if (!enrollment) {
      return res.status(409).json(publicResult({ verified: false, reasonCodes: ['no_reference'] }));
    }
    const referenceResult = await supabaseAdmin.storage.from(ADMIN_FACE_BUCKET).download(enrollment.reference_image_path);
    if (referenceResult.error && isMissingStorageObject(referenceResult.error)) {
      console.warn('[admin-face] face reference unavailable', JSON.stringify({
        code: 'FACE_REFERENCE_MISSING',
      }));
      return res.status(409).json({
        ...publicResult({ verified: false, reasonCodes: ['no_reference'] }),
        code: 'FACE_REFERENCE_MISSING',
      });
    }
    if (referenceResult.error) throw referenceResult.error;
    const selfieFile = fileAt(req, 'selfie_image');
    if (!selfieFile) throw new IdentityInputError('A selfie is required.');
    const selfie = await normalizeAdminFaceImage(selfieFile);
    const qualityOk = await detectedSelfieQuality(selfie);
    const invalidateCodes = await supabaseAdmin.from('admin_stepup_codes')
      .update({ used_at: new Date().toISOString() })
      .eq('user_id', req.user.id)
      .is('used_at', null);
    if (invalidateCodes.error) return next(invalidateCodes.error);
    const reference = Buffer.from(await referenceResult.data.arrayBuffer());
    const responseResults = {};
    const captureResponse = (operation, response) => {
      responseResults[operation] = response;
      const responses = Object.values(responseResults);
      providerDiagnostics = sanitizeProviderDiagnostics({
        responseDiagnostics: responseResults,
        decision: responseResults.face_verify?.decision,
        warningCodes: responses.flatMap(warningCodes),
      });
    };
    const verificationResults = await Promise.allSettled([
      runIdAnalyzerTransaction('face_verify', () => verifyFaceAgainstReference(reference, selfie)),
      runIdAnalyzerTransaction('liveness', () => checkFaceLiveness(selfie)),
      compareFaces(selfie, reference),
    ]);
    const [faceResponse, livenessResponse, faceppResponse] = verificationResults;
    if (faceResponse.status === 'fulfilled') captureResponse('face_verify', faceResponse.value);
    if (livenessResponse.status === 'fulfilled') captureResponse('liveness', livenessResponse.value);
    const failedResult = verificationResults.find((result) => result.status === 'rejected');
    if (failedResult) throw failedResult.reason;
    const faceResult = faceResponse.value;
    const livenessCheck = livenessResponse.value;
    const faceppResult = faceppResponse.value;
    const idFace = faceVerificationResult(faceResult);
    const band = faceppBand(faceppResult);
    const result = evaluateVerification({
      qualityOk,
      livenessPassed: idFace.livenessPassed && livenessResult(livenessCheck),
      faceBand: band,
      passBand: config().passBand,
      hasReference: true,
    });
    if (!idFace.faceMatched && !result.reasonCodes.includes('liveness_failed')) {
      result.reasonCodes = safeReasonCodes([...result.reasonCodes, 'face_no_match']);
      result.passed = false;
    }
    if (result.passed) {
      const grant = await createGrant(req, 'face');
      await recordAttempt(req.user.id, 'verify', 'pass');
      await audit(req.user.id, 'admin_face_verified', req.user.id);
      return res.json({ ...publicResult({ verified: true }), grant: { expires_at: grant.expires_at, method: grant.method } });
    }
    const reasonCodes = result.reasonCodes;
    await recordAttempt(req.user.id, 'verify', 'fail', reasonCodes);
    await audit(req.user.id, 'admin_face_verify_failed', req.user.id, reasonCodes, providerDiagnostics);
    const lockState = await checkLocked(req.user.id);
    if (lockState.locked) {
      const retryAfter = Math.max(1, Math.ceil((Date.parse(lockState.lockedUntil) - Date.now()) / 1000));
      await audit(req.user.id, 'admin_face_locked', req.user.id, ['locked']);
      return res.status(429).json({
        ...publicResult({ verified: false, reasonCodes: ['locked'], attemptsLeft: 0, retryAfter }),
        code: 'FACE_LOCKED',
      });
    }
    return res.status(422).json(publicResult({
      verified: false,
      reasonCodes,
      attemptsLeft: Math.max(0, locked.state.maxFailures - locked.state.failures - 1),
    }));
  } catch (error) {
    if (error instanceof IdentityInputError) return res.status(error.statusCode).json({ error: error.message });
    if (errorIsProviderUnavailable(error)) {
      const providerError = logProviderFailure('verification', error);
      providerDiagnostics = sanitizeProviderDiagnostics({
        ...providerDiagnostics,
        providerError,
      });
      const badImage = providerError?.kind === 'bad_image';
      const reasonCodes = badImage
        ? [badImageReasonForOperation(error.operation)]
        : ['provider_unavailable'];
      try {
        const invalidateCodes = await supabaseAdmin.from('admin_stepup_codes')
          .update({ used_at: new Date().toISOString() })
          .eq('user_id', req.user.id)
          .is('used_at', null);
        if (invalidateCodes.error) throw invalidateCodes.error;
        await recordAttempt(
          req.user.id,
          'verify',
          badImage ? 'fail' : 'provider_unavailable',
          reasonCodes,
        );
        await audit(req.user.id, 'admin_face_verify_failed', req.user.id, reasonCodes, providerDiagnostics);
      } catch (auditError) {
        return next(auditError);
      }
      if (badImage) {
        return res.status(422).json(publicResult({ verified: false, reasonCodes }));
      }
      const failure = adminFaceProviderFailureResponse(providerError);
      return res.status(failure.status).json({
        ...publicResult({ verified: false, reasonCodes: ['provider_unavailable'] }),
        code: failure.code,
        error: failure.error,
      });
    }
    next(error);
  }
});

router.post('/admin/face-stepup/fallback/request', async (req, res, next) => {
  try {
    if (!requireAal2(req, res)) return;
    if (!fieldsAreOnly(req.body, ['reason'])) {
      return res.status(400).json({ error: 'The request contains unsupported fields.' });
    }
    const lockout = await checkLocked(req.user.id);
    if (lockout.locked) {
      const retryAfter = Math.max(1, Math.ceil((Date.parse(lockout.lockedUntil) - Date.now()) / 1000));
      return res.status(429).json({ code: 'FACE_LOCKED', retry_after: retryAfter });
    }
    const reason = req.body?.reason;
    if (!await codeAllowedForRequest(req.user.id, reason, lockout.locked)) {
      return res.status(403).json({ error: 'Email confirmation is not available for this attempt.', code: 'FALLBACK_NOT_ALLOWED' });
    }
    const email = req.profile.email;
    if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      return res.status(503).json({ error: 'No usable email is configured for this admin account.', code: 'EMAIL_UNAVAILABLE' });
    }
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const now = Date.now();
    const createdAt = new Date(now).toISOString();
    const { data: codeId, error: createError } = await supabaseAdmin.rpc('create_admin_stepup_code', {
      p_user_id: req.user.id,
      p_code_hash: hashAdminStepUpCode(req.user.id, code),
      p_expires_at: new Date(now + OTP_TTL_MS).toISOString(),
      p_created_at: createdAt,
      p_request_ip_hash: hashAdminStepUpIp(req.ip || req.socket.remoteAddress),
    });
    if (createError) return next(createError);
    if (!codeId) return res.status(429).json({ error: 'Wait before requesting another code.', code: 'RESEND_COOLDOWN', resend_after: 60 });
    try {
      const queued = await enqueueEmail({
        emailType: 'admin_stepup_otp',
        recipient: email,
        payload: { otp: code },
        priority: 1,
      });
      if (!queued) throw new Error('Email was not queued.');
    } catch {
      const { error: invalidateError } = await supabaseAdmin.from('admin_stepup_codes')
        .update({ used_at: createdAt }).eq('id', codeId).is('used_at', null);
      if (invalidateError) return next(invalidateError);
      return res.status(503).json({ error: 'The confirmation code could not be sent.', code: 'EMAIL_UNAVAILABLE' });
    }
    await audit(req.user.id, 'admin_stepup_fallback_requested', req.user.id);
    res.status(202).json({ requested: true, expires_in: 600, resend_after: 60 });
  } catch (error) {
    next(error);
  }
});

router.post('/admin/face-stepup/fallback/verify', async (req, res, next) => {
  try {
    if (!requireAal2(req, res)) return;
    if (!fieldsAreOnly(req.body, ['code'])) {
      return res.status(400).json({ error: 'The request contains unsupported fields.' });
    }
    const { code } = req.body || {};
    if (typeof code !== 'string' || !/^\d{6}$/.test(code)) {
      return res.status(422).json({ code: 'STEPUP_CODE_INVALID' });
    }
    const lockout = await checkLocked(req.user.id);
    if (lockout.locked) {
      const retryAfter = Math.max(1, Math.ceil((Date.parse(lockout.lockedUntil) - Date.now()) / 1000));
      return res.status(429).json({ code: 'FACE_LOCKED', retry_after: retryAfter });
    }
    const { data: resetCode, error } = await supabaseAdmin.from('admin_stepup_codes')
      .select('id, user_id, code_hash, expires_at, attempts, used_at')
      .eq('user_id', req.user.id)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) return next(error);
    if (!resetCode || resetCode.used_at || Number(resetCode.attempts) >= 5
      || Date.parse(resetCode.expires_at) <= Date.now()) {
      return res.status(422).json({ code: 'STEPUP_CODE_INVALID' });
    }
    if (!matchesAdminStepUpCode(req.user.id, code, resetCode.code_hash)) {
      const { data: attemptsUsed, error: attemptError } = await supabaseAdmin.rpc('increment_admin_stepup_code_attempt', {
        p_code_id: resetCode.id,
        p_user_id: req.user.id,
      });
      if (attemptError) return next(attemptError);
      if (!Number.isInteger(attemptsUsed)) return res.status(422).json({ code: 'STEPUP_CODE_INVALID' });
      await recordAttempt(req.user.id, 'otp', 'fail');
      return res.status(422).json({ code: 'STEPUP_CODE_INVALID', attempts_left: Math.max(0, 5 - attemptsUsed) });
    }
    const usedAt = new Date().toISOString();
    const { data: consumed, error: consumeError } = await supabaseAdmin.from('admin_stepup_codes')
      .update({ used_at: usedAt })
      .eq('id', resetCode.id)
      .eq('user_id', req.user.id)
      .eq('attempts', resetCode.attempts)
      .lt('attempts', 5)
      .gt('expires_at', usedAt)
      .is('used_at', null)
      .select('id')
      .maybeSingle();
    if (consumeError) return next(consumeError);
    if (!consumed) return res.status(422).json({ code: 'STEPUP_CODE_INVALID' });

    const grant = await createGrant(req, 'email_otp');
    await recordAttempt(req.user.id, 'otp', 'pass');
    await audit(req.user.id, 'admin_stepup_fallback_verified', req.user.id);
    res.json({ ...publicResult({ verified: true }), grant: { expires_at: grant.expires_at, method: grant.method } });
  } catch (error) {
    next(error);
  }
});

router.delete('/admin/face-stepup/enrollment', requireFaceStepUp, async (req, res, next) => {
  try {
    const enrollment = await getEnrollment(req.user.id);
    if (!enrollment) return res.status(404).json({ error: 'No face confirmation is enrolled.' });
    const storedReference = await supabaseAdmin.storage.from(ADMIN_FACE_BUCKET)
      .download(enrollment.reference_image_path);
    if (storedReference.error && !isMissingStorageObject(storedReference.error)) {
      return next(storedReference.error);
    }
    const referenceBuffer = storedReference.data
      ? Buffer.from(await storedReference.data.arrayBuffer())
      : null;
    await removeAdminTrustedDevices(req.user.id, req.user.id, 'face_enrollment_removed');
    if (referenceBuffer) await removeReference(enrollment.reference_image_path);
    const { data: deleted, error } = await supabaseAdmin.from('admin_face_enrollments')
      .delete().eq('user_id', req.user.id)
      .select('user_id')
      .maybeSingle();
    if (error || !deleted) {
      if (referenceBuffer) {
        try {
          await uploadReference(enrollment.reference_image_path, referenceBuffer);
        } catch (restoreError) {
          return next(restoreError);
        }
      }
      if (error) return next(error);
      return res.status(409).json({ error: 'The face confirmation changed. Try again.' });
    }
    const { error: grantError } = await supabaseAdmin.from('admin_stepup_grants')
      .delete().eq('user_id', req.user.id);
    if (grantError) return next(grantError);
    await audit(req.user.id, 'admin_face_removed', req.user.id);
    res.json({ removed: true });
  } catch (error) {
    next(error);
  }
});

router.use((error, _req, res, next) => {
  if (error instanceof IdentityInputError) return res.status(error.statusCode).json({ error: error.message });
  if (error instanceof multer.MulterError) {
    const message = error.code === 'LIMIT_FILE_SIZE'
      ? 'Choose images smaller than 8 MB.'
      : 'Upload one selfie and, when requested, one ID photo.';
    return res.status(error.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ error: message });
  }
  return next(error);
});

export default router;
