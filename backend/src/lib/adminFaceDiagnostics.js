const SAFE_WARNING_CODE = /^[A-Z_]{3,40}$/;
const SAFE_DECISIONS = new Set(['accept', 'review', 'reject']);
const PROVIDER_BY_ERROR_NAME = new Map([
  ['AdminFaceProviderError', 'Face++'],
  ['IdAnalyzerError', 'ID Analyzer'],
]);
const SAFE_PROVIDER_ERROR_KINDS = new Set(['not_configured', 'invalid_response', 'unavailable']);

const HINT_BY_WARNING = new Map([
  ['GLARE_DETECTED', 'glare'],
  ['IMAGE_TOO_BLURRY', 'blurry'],
  ['IMAGE_TOO_SMALL', 'too_small'],
  ['INVALID_CAMERA_PERSPECTIVE', 'crop_or_angle'],
  ['UNRECOGNIZED_DOCUMENT', 'unrecognized_document'],
  ['DOCUMENT_FACE_NOT_FOUND', 'no_id_face'],
]);

export function sanitizeProviderDiagnostics({
  decision,
  warningCodes,
  warning_codes: warningCodesSnakeCase,
  noPortraitFaceFound,
  no_portrait_face_found: noPortraitFaceFoundSnakeCase,
} = {}) {
  const normalizedDecision = typeof decision === 'string' ? decision.trim().toLowerCase() : '';
  const receivedWarningCodes = warningCodes ?? warningCodesSnakeCase ?? [];
  const portraitNotFound = noPortraitFaceFound ?? noPortraitFaceFoundSnakeCase;
  const safeWarnings = [...new Set(
    (Array.isArray(receivedWarningCodes) ? receivedWarningCodes : [])
      .filter((code) => typeof code === 'string')
      .map((code) => code.toUpperCase())
      .filter((code) => SAFE_WARNING_CODE.test(code)),
  )].slice(0, 10);

  return {
    decision: SAFE_DECISIONS.has(normalizedDecision) ? normalizedDecision : null,
    warning_codes: safeWarnings,
    no_portrait_face_found: portraitNotFound === true,
  };
}

export function safeProviderFailure(error) {
  const provider = PROVIDER_BY_ERROR_NAME.get(error?.name);
  if (!provider) return null;
  return {
    provider,
    kind: SAFE_PROVIDER_ERROR_KINDS.has(error.kind) ? error.kind : 'unavailable',
  };
}

export function idQualityHintKeys(warningCodes = [], noPortraitFaceFound = false) {
  const hints = new Set();
  if (noPortraitFaceFound) hints.add('no_id_face');
  for (const code of Array.isArray(warningCodes) ? warningCodes : []) {
    if (typeof code !== 'string') continue;
    const hint = HINT_BY_WARNING.get(code.toUpperCase());
    if (hint) hints.add(hint);
  }
  return [...hints];
}
