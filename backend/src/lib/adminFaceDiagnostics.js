import {
  safeAdminFaceOperation,
  safeAdminFaceProviderCode,
} from './adminFaceProviderErrors.js';

const SAFE_WARNING_CODE = /^[A-Z_]{3,40}$/;
const SAFE_RESPONSE_KEY = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;
const SAFE_DECISIONS = new Set(['accept', 'review', 'reject']);
const PROVIDER_BY_ERROR_NAME = new Map([
  ['AdminFaceProviderError', 'Face++'],
  ['IdAnalyzerError', 'ID Analyzer'],
]);
const SAFE_PROVIDER_ERROR_KINDS = new Set([
  'not_configured',
  'auth_failed',
  'bad_image',
  'rate_limited',
  'unavailable',
  'invalid_response',
]);
const SAFE_RESPONSE_OPERATIONS = new Set(['scan', 'liveness', 'face_verify']);
const NESTED_RESPONSE_KEYS = ['face', 'faceMatch', 'scores', 'verification', 'data'];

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
  idFaceCount,
  id_face_count: idFaceCountSnakeCase,
  response,
  responseKeys,
  response_keys: responseKeysSnakeCase,
  responseDiagnostics,
  response_diagnostics: responseDiagnosticsSnakeCase,
  decisionPresent,
  decision_present: decisionPresentSnakeCase,
  transactionIdPresent,
  transaction_id_present: transactionIdPresentSnakeCase,
  providerError,
  provider_error: providerErrorSnakeCase,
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
  const responseGroups = responseDiagnostics ?? responseDiagnosticsSnakeCase ?? {};
  const safeResponseDiagnostics = {};
  for (const [operation, value] of Object.entries(responseGroups || {})) {
    if (!SAFE_RESPONSE_OPERATIONS.has(operation)) continue;
    safeResponseDiagnostics[operation] = sanitizeResponseKeys(value);
  }
  const receivedResponseKeys = [
    ...responseKeysFromObject(response),
    ...(Array.isArray(responseKeys ?? responseKeysSnakeCase) ? responseKeys ?? responseKeysSnakeCase : []),
    ...Object.values(safeResponseDiagnostics).flatMap((group) => group.response_keys),
  ];
  const idFaceCountValue = idFaceCount ?? idFaceCountSnakeCase;
  const safeProviderError = safeProviderFailure(providerError ?? providerErrorSnakeCase);

  return {
    decision: SAFE_DECISIONS.has(normalizedDecision) ? normalizedDecision : null,
    warning_codes: safeWarnings,
    no_portrait_face_found: portraitNotFound === true,
    id_face_count: Number.isInteger(idFaceCountValue) && idFaceCountValue >= 0
      ? idFaceCountValue
      : null,
    response_keys: safeResponseKeys(receivedResponseKeys).slice(0, 40),
    decision_present: (decisionPresent ?? decisionPresentSnakeCase) === true
      || Boolean(response && Object.prototype.hasOwnProperty.call(response, 'decision'))
      || Object.values(safeResponseDiagnostics).some((group) => group.decision_present),
    transaction_id_present: (transactionIdPresent ?? transactionIdPresentSnakeCase) === true
      || Boolean(response && (
        Object.prototype.hasOwnProperty.call(response, 'transactionId')
        || Object.prototype.hasOwnProperty.call(response, 'transaction_id')
      ))
      || Object.values(safeResponseDiagnostics).some((group) => group.transaction_id_present),
    response_diagnostics: safeResponseDiagnostics,
    ...(safeProviderError ? { provider_error: safeProviderError } : {}),
  };
}

export function safeProviderFailure(error) {
  const provider = PROVIDER_BY_ERROR_NAME.get(error?.name)
    || (error?.provider === 'Face++' || error?.provider === 'ID Analyzer' ? error.provider : null);
  if (!provider) return null;
  return {
    provider,
    operation: safeAdminFaceOperation(error.operation),
    kind: SAFE_PROVIDER_ERROR_KINDS.has(error.kind) ? error.kind : 'unavailable',
    status: Number.isInteger(error.status) && error.status >= 100 && error.status <= 599
      ? error.status
      : null,
    code: safeAdminFaceProviderCode(error.providerCode ?? error.code),
  };
}

const safeResponseKeys = (keys) => [...new Set(
  (Array.isArray(keys) ? keys : [])
    .filter((key) => typeof key === 'string' && SAFE_RESPONSE_KEY.test(key)),
)];

const responseKeysFromObject = (response) => {
  if (!response || typeof response !== 'object' || Array.isArray(response)) return [];
  const keys = Object.keys(response);
  for (const nestedKey of NESTED_RESPONSE_KEYS) {
    const nestedValue = response[nestedKey];
    if (nestedValue && typeof nestedValue === 'object' && !Array.isArray(nestedValue)) {
      keys.push(...Object.keys(nestedValue));
    }
  }
  return keys;
};

function sanitizeResponseKeys(value) {
  const responseValue = value?.response && typeof value.response === 'object'
    ? value.response
    : value;
  const existingKeys = value?.response_keys ?? value?.responseKeys;
  return {
    response_keys: safeResponseKeys([
      ...responseKeysFromObject(responseValue),
      ...(Array.isArray(existingKeys) ? existingKeys : []),
    ]).slice(0, 40),
    decision_present: value?.decision_present === true
      || Boolean(responseValue && Object.prototype.hasOwnProperty.call(responseValue, 'decision')),
    transaction_id_present: value?.transaction_id_present === true
      || Boolean(responseValue && (
        Object.prototype.hasOwnProperty.call(responseValue, 'transactionId')
        || Object.prototype.hasOwnProperty.call(responseValue, 'transaction_id')
      )),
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
