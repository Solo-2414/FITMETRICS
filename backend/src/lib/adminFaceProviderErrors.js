const SAFE_PROVIDER_CODE = /^[A-Z_]{3,60}$/;
const SAFE_FACE_OPERATIONS = new Set([
  'detect_selfie',
  'detect_id',
  'compare',
  'scan',
  'liveness',
  'face_verify',
  'delete_transaction',
]);
const AUTH_CODES = new Set([
  'AUTHENTICATION_ERROR',
  'AUTHORIZATION_FAILED',
  'ERROR_UNAUTHORIZED',
  'INVALID_API_SECRET',
  'INVALID_API_KEY',
  'UNAUTHORIZED',
]);
const BAD_IMAGE_CODES = new Set([
  'IMAGE_ERROR_UNSUPPORTED_FORMAT',
  'INVALID_IMAGE_SIZE',
  'IMAGE_FILE_TOO_LARGE',
]);
const IMAGE_ERROR_CODE = /(?:IMAGE|PHOTO|SELFIE|DOCUMENT|FACE)/;
const IMAGE_ERROR_TEXT = /\b(?:image|photo|selfie|document|face)\b/i;

export function safeAdminFaceProviderCode(value) {
  if (typeof value !== 'string') return null;
  const code = value.trim().toUpperCase();
  return SAFE_PROVIDER_CODE.test(code) ? code : null;
}

export function safeAdminFaceOperation(value) {
  return SAFE_FACE_OPERATIONS.has(value) ? value : null;
}

export function adminFaceProviderFailureResponse(error) {
  const credentialsRejected = error?.kind === 'auth_failed';
  return {
    status: credentialsRejected ? 502 : 503,
    code: credentialsRejected ? 'FACE_PROVIDER_AUTH_FAILED' : 'FACE_PROVIDER_UNAVAILABLE',
    error: credentialsRejected
      ? 'The face verification provider rejected the backend credentials. The gym owner should check the provider account, API key and region.'
      : 'The face verification provider is currently unavailable. Try again later.',
  };
}

export function providerCodeFromBody(body) {
  const candidates = [
    body?.error_code,
    body?.code,
    body?.errorCode,
    body?.error?.code,
    body?.error_message,
  ];
  for (const candidate of candidates) {
    const code = safeAdminFaceProviderCode(candidate);
    if (code) return code;
  }
  return null;
}

export function classifyAdminFaceProviderError({
  provider,
  status = null,
  body = null,
  operation,
  networkFailure = false,
  invalidResponse = false,
}) {
  const code = providerCodeFromBody(body);
  if (networkFailure) return { kind: 'unavailable', providerCode: code };
  if (code === 'CONCURRENCY_LIMIT_EXCEEDED' || status === 429) {
    return { kind: 'rate_limited', providerCode: code };
  }
  const authenticationCode = AUTH_CODES.has(code)
    || (/^(?:INVALID|ERROR|FAILED)_/.test(code || '')
      && /(?:AUTH|API_KEY|API_SECRET|CREDENTIAL)/.test(code || ''));
  const imageError = IMAGE_ERROR_CODE.test(code || '')
    || [body?.error_message, body?.message, body?.error?.message]
      .some((message) => typeof message === 'string' && IMAGE_ERROR_TEXT.test(message));
  const idAnalyzerImageError = provider === 'ID Analyzer'
    && status === 400
    && operation !== 'delete_transaction'
    && imageError;
  if (status === 401 || status === 403 || authenticationCode) {
    return { kind: 'auth_failed', providerCode: code };
  }
  if (BAD_IMAGE_CODES.has(code)
    || idAnalyzerImageError) {
    return { kind: 'bad_image', providerCode: code };
  }
  if (Number.isInteger(status) && status >= 500) {
    return { kind: 'unavailable', providerCode: code };
  }
  if (invalidResponse) return { kind: 'invalid_response', providerCode: code };
  return { kind: 'invalid_response', providerCode: code };
}

export function badImageReasonForOperation(operation, hasIdImage = false) {
  return operation === 'detect_selfie' || !hasIdImage
    ? 'selfie_quality_low'
    : 'id_unreadable';
}
