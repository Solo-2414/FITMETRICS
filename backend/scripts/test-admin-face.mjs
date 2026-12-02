import assert from 'node:assert/strict';
import sharp from 'sharp';
import {
  bandPasses,
  evaluateEnrollment,
  evaluateVerification,
  fallbackAllowed,
  faceppBand,
  grantIsValid,
  idAnalyzerHasLivenessWarning,
  lockoutState,
  publicResult,
} from '../src/lib/adminFaceDecision.js';
import { matchAdminName } from '../src/lib/adminNameMatch.js';
import { idQualityHintKeys, safeProviderFailure, sanitizeProviderDiagnostics } from '../src/lib/adminFaceDiagnostics.js';
import { firstIdAnalyzerValue, normalizedNameFromIdAnalyzerScan } from '../src/lib/adminFaceScanData.js';
import {
  buildIdAnalyzerScanDiagnostics,
  isIdAnalyzerDiagnosticsEnabled,
} from '../src/lib/idAnalyzerDiagnostics.js';
import { evaluateIdPortraitFaces, ID_GHOST_FACE_AREA_RATIO } from '../src/lib/adminFacePortrait.js';
import { runAndDeleteIdAnalyzerTransaction } from '../src/lib/adminFaceTransactions.js';
import {
  adminFaceProviderFailureResponse,
  badImageReasonForOperation,
  safeAdminFaceProviderCode,
} from '../src/lib/adminFaceProviderErrors.js';
import {
  FACE_IMAGE_MAX_FILE_BYTES,
  sniffImageMime,
  validateIdentityImage,
} from '../src/lib/faceImageInput.js';
import {
  normalizeAdminFaceImage,
  normalizeAdminFaceImageWithDiagnostics,
} from '../src/lib/adminFaceImages.js';
import { getAdminFaceRetentionDays, isAdminFaceRetentionExpired } from '../src/lib/adminFaceRetention.js';
import { hashAdminStepUpCode, matchesAdminStepUpCode } from '../src/lib/adminFaceOtpCrypto.js';
import { protectEmailPayload, revealEmailPayload } from '../src/lib/emailPayload.js';
import {
  classifyFaceProviderError,
  compareFaces,
  createFaceppRequestQueue,
  detectFace,
} from '../src/services/adminFace/faceppClient.js';
import {
  checkFaceLiveness,
  classifyIdAnalyzerError,
  deleteTransaction,
  getIdAnalyzerConfigurationDiagnostics,
  scanId,
  verifyFaceAgainstReference,
} from '../src/services/adminFace/idAnalyzerClient.js';

const now = Date.now();
const attempt = (minutesAgo, outcome = 'fail', reasonCodes = ['face_no_match']) => ({
  kind: 'verify',
  outcome,
  reason_codes: reasonCodes,
  created_at: new Date(now - minutesAgo * 60_000).toISOString(),
});

assert.deepEqual(evaluateEnrollment({
  qualityOk: true,
  requireId: true,
  idResult: {
    readable: true,
    expired: false,
    authentic: true,
    livenessPassed: true,
    nameResult: 'match',
    faceMatched: true,
  },
  faceBand: 'strong',
}).reasonCodes, []);
assert.equal(evaluateEnrollment({
  qualityOk: false,
  requireId: true,
  idResult: {
    readable: true,
    expired: true,
    authentic: false,
    livenessPassed: false,
    nameResult: 'mismatch',
    faceMatched: false,
  },
  faceBand: 'none',
}).passed, false);
assert.deepEqual(evaluateEnrollment({
  qualityOk: true,
  requireId: false,
  idResult: { livenessPassed: true },
}).reasonCodes, []);
assert.equal(evaluateVerification({
  qualityOk: true,
  livenessPassed: true,
  faceBand: 'match',
}).passed, true);
assert.deepEqual(evaluateVerification({
  qualityOk: true,
  livenessPassed: false,
  faceBand: 'strong',
}).reasonCodes, ['liveness_failed']);
assert.equal(idAnalyzerHasLivenessWarning({ decision: 'accept' }), false);
assert.equal(idAnalyzerHasLivenessWarning({
  decision: 'accept',
  warning: [{ code: 'FACE_LIVENESS_ERR' }],
}), true);

const thresholds = { '1e-3': 60, '1e-4': 70, '1e-5': 80 };
assert.equal(faceppBand({ confidence: 81, thresholds }), 'strong');
assert.equal(faceppBand({ confidence: 75, thresholds }), 'match');
assert.equal(faceppBand({ confidence: 65, thresholds }), 'weak');
assert.equal(faceppBand({ confidence: 50, thresholds }), 'none');
assert.equal(faceppBand({ confidence: 99, thresholds: {} }), 'none');
assert.equal(bandPasses('match', '1e-4'), true);
assert.equal(bandPasses('weak', '1e-4'), false);

assert.equal(matchAdminName('DELA CRUZ, JUAN', 'Juan Dela Cruz'), 'match');
assert.equal(matchAdminName('Juan Dela Cruz', 'Juan Dela Cruz'), 'match');
assert.equal(matchAdminName('MUNOZ, JUAN', 'Juan Muñoz'), 'match');
assert.equal(matchAdminName('Santos, Ma. Luisa', 'Maria Luisa Santos'), 'match');
assert.equal(matchAdminName('Dela Cruz, Juan', 'Juan Santos'), 'partial');
assert.equal(matchAdminName('', 'Juan Santos'), 'unreadable');
assert.equal(matchAdminName('Fernandezz, Juan', 'Juan Fernandez'), 'match');

const fiveFailures = Array.from({ length: 5 }, (_, index) => attempt(index));
assert.equal(lockoutState(fiveFailures, now, 5).locked, true);
assert.equal(lockoutState(fiveFailures.slice(0, 4), now, 5).locked, false);
assert.equal(lockoutState([attempt(16)], now, 1).locked, false);
assert.equal(fallbackAllowed({ lastAttempt: attempt(1, 'provider_unavailable', ['provider_unavailable']), now }), true);
assert.equal(fallbackAllowed({ lastAttempt: attempt(1), noCamera: true, now }), false);
assert.equal(fallbackAllowed({ lastAttempt: attempt(1), noCamera: true, locked: true, now }), false);
assert.equal(fallbackAllowed({ lastAttempt: attempt(1, 'fail', ['liveness_failed']), now }), false);
assert.equal(fallbackAllowed({ noCamera: true, now }), true);

const grant = {
  user_id: 'admin-1',
  session_id: 'session-1',
  expires_at: new Date(now + 60_000).toISOString(),
};
assert.equal(grantIsValid(grant, 'admin-1', 'session-1', now), true);
assert.equal(grantIsValid(grant, 'admin-1', 'session-2', now), false);
assert.equal(grantIsValid(grant, 'admin-1', 'session-1', now + 60_000), false);
assert.equal(getAdminFaceRetentionDays(''), 365);
assert.equal(getAdminFaceRetentionDays('30'), 30);
assert.throws(() => getAdminFaceRetentionDays('0'), /ADMIN_FACE_RETENTION_DAYS/);
const retentionNow = new Date('2026-01-01T00:00:00.000Z');
assert.equal(isAdminFaceRetentionExpired('2024-12-31T00:00:00.000Z', retentionNow, 365), true);
assert.equal(isAdminFaceRetentionExpired('2025-01-02T00:00:00.000Z', retentionNow, 365), false);
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0x00]);
const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
assert.equal(sniffImageMime(jpeg), 'image/jpeg');
assert.equal(sniffImageMime(png), 'image/png');
assert.equal(validateIdentityImage({ buffer: jpeg, mimetype: 'image/jpeg' }), 'image/jpeg');
assert.equal(validateIdentityImage({ buffer: png, mimetype: 'image/png' }), 'image/png');
assert.throws(() => validateIdentityImage({ buffer: jpeg, mimetype: 'image/png' }), /valid JPG or PNG/);
assert.throws(() => validateIdentityImage({
  buffer: Buffer.alloc(FACE_IMAGE_MAX_FILE_BYTES + 1),
  mimetype: 'image/jpeg',
}), /smaller than 8 MB/);
assert.deepEqual(publicResult({ verified: false, reasonCodes: ['face_no_match', 'score:99'] }), {
  verified: false,
  reason_codes: ['face_no_match'],
});
assert.deepEqual(publicResult({
  verified: false,
  reasonCodes: ['id_not_authentic'],
  hints: ['glare', 'unrecognized_document'],
}), {
  verified: false,
  reason_codes: ['id_not_authentic'],
  hints: ['glare', 'unrecognized_document'],
});
assert.deepEqual(sanitizeProviderDiagnostics({
  decision: ' REVIEW ',
  warningCodes: [
    'GLARE_DETECTED',
    'image_too_blurry',
    'bad code with personal data',
    ...Array.from({ length: 10 }, (_, index) => `CODE_${String.fromCharCode(65 + index)}`),
  ],
  noPortraitFaceFound: true,
}), {
  decision: 'review',
  warning_codes: [
    'GLARE_DETECTED',
    'IMAGE_TOO_BLURRY',
    'CODE_A',
    'CODE_B',
    'CODE_C',
    'CODE_D',
    'CODE_E',
    'CODE_F',
    'CODE_G',
    'CODE_H',
  ],
  no_portrait_face_found: true,
  id_face_count: null,
  response_keys: [],
  decision_present: false,
  transaction_id_present: false,
  response_diagnostics: {},
});
assert.deepEqual(safeProviderFailure({
  name: 'IdAnalyzerError',
  kind: 'not_configured',
  operation: 'scan',
  status: null,
  providerCode: null,
  message: 'Sensitive provider response must not be logged.',
}), {
  provider: 'ID Analyzer',
  operation: 'scan',
  kind: 'not_configured',
  status: null,
  code: null,
});
assert.deepEqual(safeProviderFailure({
  name: 'AdminFaceProviderError',
  kind: 'unexpected',
  operation: 'compare',
  status: 403,
  providerCode: 'not a provider code',
  message: 'Sensitive provider response must not be logged.',
}), {
  provider: 'Face++',
  operation: 'compare',
  kind: 'unavailable',
  status: 403,
  code: null,
});
assert.equal(safeProviderFailure(new Error('unrelated failure')), null);
assert.deepEqual(sanitizeProviderDiagnostics(sanitizeProviderDiagnostics({
  decision: 'accept',
  warningCodes: ['GLARE_DETECTED'],
  noPortraitFaceFound: true,
})), {
  decision: 'accept',
  warning_codes: ['GLARE_DETECTED'],
  no_portrait_face_found: true,
  id_face_count: null,
  response_keys: [],
  decision_present: false,
  transaction_id_present: false,
  response_diagnostics: {},
});
assert.deepEqual(sanitizeProviderDiagnostics({
  decision: 'accept; admin name',
  warningCodes: ['DOCUMENT_NUMBER_1234', 'IMAGE_TOO_SMALL'],
}), {
  decision: null,
  warning_codes: ['IMAGE_TOO_SMALL'],
  no_portrait_face_found: false,
  id_face_count: null,
  response_keys: [],
  decision_present: false,
  transaction_id_present: false,
  response_diagnostics: {},
});
const diagnosticResponse = {
  decision: 'review',
  transactionId: 'private-transaction',
  face: { confidence: 99 },
  faceMatch: { score: 0.9 },
  scores: { faceCompare: 80 },
  verification: { liveness: true },
  data: { fullName: 'Private Admin Name', documentNumber: '123456789' },
  'bad-key': 'not allowed',
};
const sanitizedResponse = sanitizeProviderDiagnostics({ response: diagnosticResponse });
assert.deepEqual(sanitizedResponse.response_keys, [
  'decision',
  'transactionId',
  'face',
  'faceMatch',
  'scores',
  'verification',
  'data',
  'confidence',
  'score',
  'faceCompare',
  'liveness',
  'fullName',
  'documentNumber',
]);
assert.equal(sanitizedResponse.decision_present, true);
assert.equal(sanitizedResponse.transaction_id_present, true);
assert.equal(JSON.stringify(sanitizedResponse).includes('Private Admin Name'), false);
assert.equal(JSON.stringify(sanitizedResponse).includes('123456789'), false);
assert.equal(JSON.stringify(sanitizedResponse).includes('private-transaction'), false);
const responseGroups = sanitizeProviderDiagnostics({
  responseDiagnostics: {
    face_verify: { decision: 'accept', faceMatch: { confidence: 1 } },
    liveness: { decision: 'accept', transactionId: 'private-transaction', verification: { passive: true } },
  },
});
assert.deepEqual(Object.keys(responseGroups.response_diagnostics), ['face_verify', 'liveness']);
assert.equal(responseGroups.decision_present, true);
assert.equal(responseGroups.transaction_id_present, true);
assert.equal(responseGroups.response_keys.includes('confidence'), true);
assert.equal(responseGroups.response_keys.includes('passive'), true);
assert.equal(sanitizeProviderDiagnostics({
  responseKeys: Array.from({ length: 45 }, (_, index) => `Key_${index}`),
}).response_keys.length, 40);
assert.equal(sanitizeProviderDiagnostics({ idFaceCount: 2 }).id_face_count, 2);
assert.equal(ID_GHOST_FACE_AREA_RATIO, 2.5);
assert.deepEqual(evaluateIdPortraitFaces([{
  face_rectangle: { width: 100, height: 100 },
}]), {
  accepted: true,
  noPortraitFaceFound: false,
  idFaceCount: 1,
});
assert.deepEqual(evaluateIdPortraitFaces([]), {
  accepted: false,
  noPortraitFaceFound: true,
  idFaceCount: 0,
});
assert.deepEqual(evaluateIdPortraitFaces([
  { face_rectangle: { width: 100, height: 100 } },
  { face_rectangle: { width: 40, height: 40 } },
]), {
  accepted: true,
  noPortraitFaceFound: false,
  idFaceCount: 2,
});
assert.equal(evaluateIdPortraitFaces([
  { face_rectangle: { width: 100, height: 100 } },
  { face_rectangle: { width: 80, height: 50 } },
]).accepted, true);
assert.equal(evaluateIdPortraitFaces([
  { face_rectangle: { width: 100, height: 100 } },
  { face_rectangle: { width: 100, height: 100 } },
]).accepted, false);
assert.deepEqual(
  classifyFaceProviderError(403, { error_message: 'AUTHENTICATION_ERROR' }, 'detect_selfie'),
  { kind: 'auth_failed', providerCode: 'AUTHENTICATION_ERROR' },
);
assert.deepEqual(
  classifyFaceProviderError(400, { error_code: 'IMAGE_ERROR_UNSUPPORTED_FORMAT' }, 'detect_id'),
  { kind: 'bad_image', providerCode: 'IMAGE_ERROR_UNSUPPORTED_FORMAT' },
);
assert.deepEqual(
  classifyFaceProviderError(403, { error_message: 'CONCURRENCY_LIMIT_EXCEEDED' }, 'scan'),
  { kind: 'rate_limited', providerCode: 'CONCURRENCY_LIMIT_EXCEEDED' },
);
assert.deepEqual(
  classifyFaceProviderError(503, { error_message: 'maintenance' }, 'compare'),
  { kind: 'unavailable', providerCode: 'MAINTENANCE' },
);
assert.deepEqual(
  classifyIdAnalyzerError(400, { error: { code: 'ERROR_BAD_REQUEST', message: 'bad image' } }, 'scan'),
  { kind: 'bad_image', providerCode: 'ERROR_BAD_REQUEST' },
);
assert.deepEqual(
  classifyIdAnalyzerError(400, { error: { code: 'ERROR_BAD_REQUEST', message: 'invalid JSON structure' } }, 'scan'),
  { kind: 'invalid_response', providerCode: 'ERROR_BAD_REQUEST' },
);
assert.deepEqual(
  classifyIdAnalyzerError(401, { error: { code: 'ERROR_UNAUTHORIZED' } }, 'liveness'),
  { kind: 'auth_failed', providerCode: 'ERROR_UNAUTHORIZED' },
);
assert.deepEqual(adminFaceProviderFailureResponse({ kind: 'auth_failed' }), {
  status: 502,
  code: 'FACE_PROVIDER_AUTH_FAILED',
  error: 'The face verification provider rejected the backend credentials. The gym owner should check the provider account, API key and region.',
});
assert.equal(adminFaceProviderFailureResponse({ kind: 'unavailable' }).status, 503);
assert.deepEqual(
  classifyIdAnalyzerError(429, {}, 'face_verify'),
  { kind: 'rate_limited', providerCode: null },
);
assert.deepEqual(
  classifyIdAnalyzerError(500, {}, 'delete_transaction'),
  { kind: 'unavailable', providerCode: null },
);
assert.deepEqual(
  classifyFaceProviderError(400, { error_message: 'unclassified provider message' }, 'compare'),
  { kind: 'invalid_response', providerCode: null },
);
assert.equal(safeAdminFaceProviderCode('valid_provider_code'), 'VALID_PROVIDER_CODE');
assert.equal(safeAdminFaceProviderCode('provider text with details'), null);
assert.equal(badImageReasonForOperation('detect_selfie', true), 'selfie_quality_low');
assert.equal(badImageReasonForOperation('detect_id', true), 'id_unreadable');
assert.equal(badImageReasonForOperation('liveness'), 'selfie_quality_low');
const safeProviderError = safeProviderFailure({
  name: 'AdminFaceProviderError',
  operation: 'detect_selfie',
  kind: 'auth_failed',
  status: 403,
  providerCode: 'INVALID_API_KEY',
  message: 'Sensitive provider response must not be logged.',
});
assert.deepEqual(safeProviderError, {
  provider: 'Face++',
  operation: 'detect_selfie',
  kind: 'auth_failed',
  status: 403,
  code: 'INVALID_API_KEY',
});
assert.equal(JSON.stringify(safeProviderError).includes('Sensitive provider'), false);
assert.deepEqual(idQualityHintKeys([
  'GLARE_DETECTED',
  'IMAGE_TOO_BLURRY',
  'IMAGE_TOO_SMALL',
  'INVALID_CAMERA_PERSPECTIVE',
  'UNRECOGNIZED_DOCUMENT',
  'DOCUMENT_FACE_NOT_FOUND',
  'FAKE_DOCUMENT',
]), [
  'glare',
  'blurry',
  'too_small',
  'crop_or_angle',
  'unrecognized_document',
  'no_id_face',
]);
assert.deepEqual(idQualityHintKeys([], true), ['no_id_face']);

process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-secret-for-offline-tests';
const codeHash = hashAdminStepUpCode('admin-1', '012345');
assert.equal(matchesAdminStepUpCode('admin-1', '012345', codeHash), true);
assert.equal(matchesAdminStepUpCode('admin-1', '012346', codeHash), false);
const protectedOtp = protectEmailPayload('admin_stepup_otp', { otp: '012345' });
assert.equal(JSON.stringify(protectedOtp).includes('012345'), false);
assert.deepEqual(revealEmailPayload('admin_stepup_otp', protectedOtp), { otp: '012345' });

let fakeNow = 0;
let activeFaceppCalls = 0;
let maxActiveFaceppCalls = 0;
const faceppCallStarts = [];
const faceppCallEnds = [];
const queueWithFakeClock = createFaceppRequestQueue({
  minIntervalMs: 100,
  now: () => fakeNow,
  sleep: async (duration) => { fakeNow += duration; },
});
const queuedFaceppCall = () => queueWithFakeClock.run(async (sendRequest) => sendRequest(async () => {
  activeFaceppCalls += 1;
  maxActiveFaceppCalls = Math.max(maxActiveFaceppCalls, activeFaceppCalls);
  faceppCallStarts.push(fakeNow);
  await Promise.resolve();
  activeFaceppCalls -= 1;
  faceppCallEnds.push(fakeNow);
}));
await Promise.all([queuedFaceppCall(), queuedFaceppCall()]);
assert.equal(maxActiveFaceppCalls, 1);
assert.ok(faceppCallStarts[1] - faceppCallEnds[0] >= 100);

const sourceJpeg = await sharp({
  create: { width: 20, height: 30, channels: 3, background: '#777777' },
}).jpeg().withMetadata({ orientation: 6 }).toBuffer();
const normalized = await normalizeAdminFaceImage({ buffer: sourceJpeg, mimetype: 'image/jpeg' });
const normalizedMetadata = await sharp(normalized).metadata();
assert.equal(normalizedMetadata.format, 'jpeg');
assert.equal(normalizedMetadata.orientation, undefined);
assert.ok(normalized.length <= 900 * 1024);
const largeDocument = await sharp({
  create: { width: 2600, height: 1800, channels: 3, background: '#777777' },
}).png().toBuffer();
const normalizedDocument = await normalizeAdminFaceImageWithDiagnostics({
  buffer: largeDocument,
  mimetype: 'image/png',
}, 'document');
const normalizedDocumentMetadata = await sharp(normalizedDocument.buffer).metadata();
assert.equal(normalizedDocumentMetadata.format, 'jpeg');
assert.equal(normalizedDocumentMetadata.width, 2400);
assert.equal(normalizedDocument.diagnostics.jpeg_quality, 90);
assert.equal(normalizedDocument.diagnostics.downscaled_by_more_than_half, false);
const veryLargeDocument = await sharp({
  create: { width: 5000, height: 1000, channels: 3, background: '#777777' },
}).png().toBuffer();
const heavilyDownscaledDocument = await normalizeAdminFaceImageWithDiagnostics({
  buffer: veryLargeDocument,
  mimetype: 'image/png',
}, 'document');
assert.equal(heavilyDownscaledDocument.diagnostics.downscaled_by_more_than_half, true);
assert.ok(heavilyDownscaledDocument.diagnostics.scale_ratio < 0.5);
await assert.rejects(
  normalizeAdminFaceImageWithDiagnostics({
    buffer: Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x01]),
    mimetype: 'image/jpeg',
  }, 'document'),
  (error) => {
    assert.equal(error.imageDiagnostics.malformed, true);
    return true;
  },
);
assert.equal(firstIdAnalyzerValue([{ value: 'Rina' }, { value: 'ignored' }]), 'Rina');
assert.equal(normalizedNameFromIdAnalyzerScan({
  data: { firstName: [{ value: 'Rina' }], lastName: [{ value: 'Santos' }] },
}), 'Rina Santos');

const diagnosticSummary = buildIdAnalyzerScanDiagnostics({
  httpStatus: 200,
  requestProfile: 'profile-id',
  response: {
    decision: 'review',
    profileId: 'profile-id',
    warning: [
      { code: 'IMAGE_TOO_BLURRY', description: 'private raw provider text' },
      { code: 'ODD_WARNING_42', description: 'private text' },
    ],
  },
  imageDiagnostics: {
    document: {
      declared_mime: 'image/png',
      detected_mime: 'image/png',
      input_bytes: largeDocument.length,
      input_width: 2600,
      input_height: 1800,
      normalized_mime: 'image/jpeg',
      normalized_bytes: normalizedDocument.buffer.length,
      normalized_width: 2400,
      normalized_height: 1662,
      jpeg_quality: 90,
      downscaled: true,
      scale_ratio: 2400 / 2600,
      base64_characters: 100,
    },
  },
});
assert.equal(diagnosticSummary.decision, 'review');
assert.equal(diagnosticSummary.http_status, 200);
assert.deepEqual(diagnosticSummary.warnings.map(({ code }) => code), ['IMAGE_TOO_BLURRY']);
assert.deepEqual(diagnosticSummary.unmapped_warning_codes, ['ODD_WARNING_42']);
assert.equal(diagnosticSummary.profile.response_matches_request, true);
assert.equal(diagnosticSummary.profile.portal_rules_available_in_scan_response, false);
assert.equal(diagnosticSummary.images.document.data_uri_prefix_sent, false);
assert.equal(JSON.stringify(diagnosticSummary).includes('private raw provider text'), false);
const emptyImageDiagnostics = buildIdAnalyzerScanDiagnostics({
  imageDiagnostics: { document: null, selfie: 'not-an-image-object' },
  response: null,
  providerFailure: null,
  localCheck: null,
});
assert.equal(emptyImageDiagnostics.images.document.declared_mime, 'unsupported');
assert.equal(emptyImageDiagnostics.images.selfie.declared_mime, 'unsupported');
assert.equal(emptyImageDiagnostics.error, null);
assert.doesNotThrow(() => buildIdAnalyzerScanDiagnostics(null));
assert.doesNotThrow(() => buildIdAnalyzerScanDiagnostics({ imageDiagnostics: null }));
assert.equal(isIdAnalyzerDiagnosticsEnabled(null), true);

const originalFetch = global.fetch;
const providerCalls = [];
process.env.FACEPP_API_KEY = 'face-key';
process.env.FACEPP_API_SECRET = 'face-secret';
process.env.IDANALYZER_API_KEY = '  id-key  ';
process.env.IDANALYZER_PROFILE = ' profile-id ';
process.env.IDANALYZER_REGION = ' EU ';
const idAnalyzerConfigDiagnostics = getIdAnalyzerConfigurationDiagnostics();
assert.deepEqual(idAnalyzerConfigDiagnostics, {
  region: 'eu',
  endpoint: 'https://api2-eu.idanalyzer.com',
  request_header_names: ['X-API-KEY', 'Accept'],
  json_body_header_names: ['Content-Type'],
  api_key_configured: true,
  api_key_trimmed: true,
  profile_configured: true,
  profile_trimmed: true,
});
process.env.IDANALYZER_REGION = ' us ';
assert.equal(getIdAnalyzerConfigurationDiagnostics().endpoint, 'https://api2.idanalyzer.com');
process.env.IDANALYZER_REGION = ' EU ';

const response = (status, body = null) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
});

try {
  const configuredApiKey = process.env.IDANALYZER_API_KEY;
  process.env.IDANALYZER_API_KEY = '';
  await assert.rejects(scanId(Buffer.from('id-image'), Buffer.from('selfie')), (error) => {
    assert.equal(error.kind, 'not_configured');
    assert.equal(error.debugDiagnostics.error.kind, 'not_configured');
    assert.equal(error.debugDiagnostics.profile.request_profile_id, 'profile-id');
    return true;
  });
  process.env.IDANALYZER_API_KEY = configuredApiKey;

  let idAuthCalls = 0;
  global.fetch = async () => {
    idAuthCalls += 1;
    return response(401, { error: { code: 'ERROR_UNAUTHORIZED' } });
  };
  await assert.rejects(scanId(Buffer.from('id-image'), Buffer.from('selfie'), {
    imageDiagnostics: {
      document: { declared_mime: 'image/jpeg', input_bytes: 8 },
      selfie: { declared_mime: 'image/jpeg', input_bytes: 6 },
    },
  }), (error) => {
    assert.equal(error.kind, 'auth_failed');
    assert.equal(error.operation, 'scan');
    assert.equal(error.status, 401);
    assert.equal(error.providerCode, 'ERROR_UNAUTHORIZED');
    assert.equal(error.debugDiagnostics.http_status, 401);
    assert.equal(error.debugDiagnostics.error.code, 'ERROR_UNAUTHORIZED');
    assert.equal(error.debugDiagnostics.profile.request_profile_id, 'profile-id');
    assert.equal(JSON.stringify(error.debugDiagnostics).includes('id-key'), false);
    return true;
  });
  assert.equal(idAuthCalls, 1);

  let faceDetectCalls = 0;
  global.fetch = async (url, options) => {
    providerCalls.push({ url: String(url), options });
    if (String(url).endsWith('/detect')) {
      faceDetectCalls += 1;
      if (faceDetectCalls === 1) return response(403, { error_code: 'CONCURRENCY_LIMIT_EXCEEDED' });
      return response(200, { faces: [] });
    }
    if (String(url).endsWith('/compare')) {
      return response(200, { confidence: 90, thresholds });
    }
    if (String(url).endsWith('/face')) {
      const faceCalls = providerCalls.filter((call) => call.url.endsWith('/face')).length;
      if (faceCalls === 1) throw new Error('simulated timeout');
      return response(200, { success: true, transactionId: 'transaction-1', decision: 'accept' });
    }
    if (String(url).endsWith('/liveness')) {
      return response(200, { success: true, transactionId: 'transaction-3', decision: 'accept' });
    }
    if (String(url).endsWith('/scan')) {
      return response(200, { success: true, transactionId: 'transaction-2', decision: 'accept' });
    }
    if (String(url).includes('/transaction/')) return response(404);
    throw new Error(`Unexpected mocked request: ${url}`);
  };

  assert.deepEqual(await detectFace(Buffer.from('selfie')), []);
  assert.equal(faceDetectCalls, 2);
  assert.equal(await compareFaces(Buffer.from('selfie'), Buffer.from('reference')).then(faceppBand), 'strong');
  const faceResult = await verifyFaceAgainstReference(Buffer.from('reference'), Buffer.from('selfie'));
  assert.equal(faceResult.decision, 'accept');
  assert.equal(providerCalls.filter((call) => call.url.endsWith('/face')).length, 2);
  const livenessResult = await checkFaceLiveness(Buffer.from('selfie'));
  assert.equal(livenessResult.decision, 'accept');
  assert.equal(providerCalls.some((call) => call.url.endsWith('/liveness')), true);
  const livenessBody = JSON.parse(providerCalls.find((call) => call.url.endsWith('/liveness')).options.body);
  assert.deepEqual(Object.keys(livenessBody).sort(), ['face', 'profile']);
  let successfulScanDiagnostics = null;
  const idResult = await scanId(Buffer.from('id-image'), Buffer.from('selfie'), {
    imageDiagnostics: {
      document: { declared_mime: 'image/jpeg', input_bytes: 8 },
      selfie: { declared_mime: 'image/jpeg', input_bytes: 6 },
    },
    onDiagnostics: (diagnostics) => {
      successfulScanDiagnostics = diagnostics;
    },
  });
  assert.equal(idResult.transactionId, 'transaction-2');
  assert.equal(successfulScanDiagnostics.http_status, 200);
  assert.equal(successfulScanDiagnostics.decision, 'accept');
  assert.equal(successfulScanDiagnostics.images.document.base64_characters, 12);
  const scanCall = providerCalls.find((call) => call.url.endsWith('/scan'));
  const scanBody = JSON.parse(scanCall.options.body);
  assert.deepEqual(Object.keys(scanBody).sort(), ['document', 'face', 'profile']);
  assert.equal(scanBody.profile, 'profile-id');
  assert.equal(Buffer.from(scanBody.document, 'base64').toString(), 'id-image');
  assert.equal(Buffer.from(scanBody.face, 'base64').toString(), 'selfie');
  assert.equal(scanCall.url.startsWith('https://api2-eu.idanalyzer.com/'), true);
  assert.equal(scanCall.options.headers['X-API-KEY'], 'id-key');
  assert.equal(scanCall.options.headers.Accept, 'application/json');
  assert.equal(scanCall.options.headers['Content-Type'], 'application/json');
  await deleteTransaction('transaction-2');
  assert.equal(providerCalls.some((call) => call.options.headers?.['X-API-KEY'] === 'id-key'), true);

  let limitedCalls = 0;
  global.fetch = async () => {
    limitedCalls += 1;
    return response(403, { error_code: 'CONCURRENCY_LIMIT_EXCEEDED' });
  };
  await assert.rejects(detectFace(Buffer.from('selfie')), (error) => {
    assert.equal(error.kind, 'rate_limited');
    assert.equal(error.status, 403);
    assert.equal(error.providerCode, 'CONCURRENCY_LIMIT_EXCEEDED');
    return true;
  });
  assert.equal(limitedCalls, 3);

  let http429Calls = 0;
  global.fetch = async () => {
    http429Calls += 1;
    return http429Calls === 1
      ? response(429, { error_code: 'RATE_LIMIT_EXCEEDED' })
      : response(200, { faces: [] });
  };
  assert.deepEqual(await detectFace(Buffer.from('selfie')), []);
  assert.equal(http429Calls, 2);
} finally {
  global.fetch = originalFetch;
}

const cleanupWarnings = [];
const retainedScanResult = { transactionId: 'private-id', decision: 'accept' };
const cleanupResult = await runAndDeleteIdAnalyzerTransaction(
  'scan',
  async () => retainedScanResult,
  async () => {
    throw new Error('delete failed for private-id');
  },
  (error) => cleanupWarnings.push(error.message),
  () => assert.fail('A transaction id was present.'),
);
assert.strictEqual(cleanupResult, retainedScanResult);
assert.deepEqual(cleanupWarnings, ['delete failed for private-id']);
const missingTransactionWarnings = [];
const responseWithoutTransaction = { decision: 'accept' };
const responseWithoutTransactionResult = await runAndDeleteIdAnalyzerTransaction(
  'liveness',
  async () => responseWithoutTransaction,
  async () => assert.fail('A missing transaction must not be deleted.'),
  () => assert.fail('There was no delete failure.'),
  (operation) => missingTransactionWarnings.push(operation),
);
assert.strictEqual(responseWithoutTransactionResult, responseWithoutTransaction);
assert.deepEqual(missingTransactionWarnings, ['liveness']);

try {
  const providerText = 'provider message must not escape';
  let authCalls = 0;
  global.fetch = async () => {
    authCalls += 1;
    return response(401, {
      error_message: 'AUTHENTICATION_ERROR',
      message: providerText,
    });
  };
  await assert.rejects(detectFace(Buffer.from('selfie'), 'detect_selfie'), (error) => {
    assert.equal(error.kind, 'auth_failed');
    assert.equal(error.operation, 'detect_selfie');
    assert.equal(error.status, 401);
    assert.equal(error.providerCode, 'AUTHENTICATION_ERROR');
    assert.equal(error.message.includes(providerText), false);
    assert.equal(JSON.stringify(safeProviderFailure(error)).includes(providerText), false);
    return true;
  });
  assert.equal(authCalls, 1);

  let networkAttempts = 0;
  global.fetch = async () => {
    networkAttempts += 1;
    throw new Error(providerText);
  };
  await assert.rejects(checkFaceLiveness(Buffer.from('selfie')), (error) => {
    assert.equal(error.kind, 'unavailable');
    assert.equal(error.operation, 'liveness');
    assert.equal(error.status, null);
    assert.equal(error.message.includes(providerText), false);
    return true;
  });
  assert.equal(networkAttempts, 2);

  global.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => { throw new Error(providerText); },
  });
  await assert.rejects(detectFace(Buffer.from('selfie')), (error) => {
    assert.equal(error.kind, 'invalid_response');
    assert.equal(error.operation, 'detect_selfie');
    assert.equal(error.status, 200);
    assert.equal(error.message.includes(providerText), false);
    return true;
  });

  const faceKey = process.env.FACEPP_API_KEY;
  process.env.FACEPP_API_KEY = '';
  await assert.rejects(detectFace(Buffer.from('selfie')), (error) => {
    assert.equal(error.kind, 'not_configured');
    assert.equal(error.operation, 'detect_selfie');
    return true;
  });
  process.env.FACEPP_API_KEY = faceKey;
} finally {
  global.fetch = originalFetch;
}

console.log('Admin face step-up offline tests passed.');
