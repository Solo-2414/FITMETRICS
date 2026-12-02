import { safeAdminFaceProviderCode } from './adminFaceProviderErrors.js';

const WARNING_DETAILS = Object.freeze({
  UNRECOGNIZED_DOCUMENT: {
    description: 'The provider could not identify a supported document.',
    hint: 'unrecognized_document',
  },
  UNRECOGNIZED_BACK_DOCUMENT: {
    description: 'The provider could not identify the document back.',
    hint: 'unrecognized_back_document',
  },
  UNRECOGNIZED_BACK_BARCODE: {
    description: 'The document barcode could not be read.',
    hint: 'unrecognized_back_barcode',
  },
  INVALID_BACK_DOCUMENT: {
    description: 'The document back did not pass validation.',
    hint: 'invalid_back_document',
  },
  DOCUMENT_EXPIRED: {
    description: 'The document is expired.',
    hint: 'expired_document',
  },
  DOCUMENT_COUNTRY_MISMATCH: {
    description: 'The issuing country was inconsistent across document sides.',
    hint: 'document_country_mismatch',
  },
  DOCUMENT_STATE_MISMATCH: {
    description: 'The issuing region was inconsistent across document sides.',
    hint: 'document_region_mismatch',
  },
  DOCUMENT_NAME_MISMATCH: {
    description: 'The name was inconsistent across document sides.',
    hint: 'document_name_mismatch',
  },
  MISSING_EXPIRY_DATE: {
    description: 'The expiry date could not be read.',
    hint: 'missing_expiry_date',
  },
  MISSING_ISSUE_DATE: {
    description: 'The issue date could not be read.',
    hint: 'missing_issue_date',
  },
  MISSING_BIRTH_DATE: {
    description: 'The birth date could not be read.',
    hint: 'missing_birth_date',
  },
  MISSING_DOCUMENT_NUMBER: {
    description: 'The document number could not be read.',
    hint: 'missing_document_number',
  },
  MISSING_PERSONAL_NUMBER: {
    description: 'The personal number could not be read.',
    hint: 'missing_document_number',
  },
  MISSING_ADDRESS: {
    description: 'The address could not be read.',
    hint: 'missing_address',
  },
  MISSING_NAME: {
    description: 'The name could not be read.',
    hint: 'missing_name',
  },
  NAME_VERIFICATION_FAILED: {
    description: 'The extracted name did not meet the profile verification rule.',
    hint: 'name_verification_failed',
  },
  TYPE_NOT_ACCEPTED: {
    description: 'This document type is not enabled in the active KYC profile.',
    hint: 'document_type_not_accepted',
  },
  COUNTRY_NOT_ACCEPTED: {
    description: 'This issuing country is not enabled in the active KYC profile.',
    hint: 'document_country_not_accepted',
  },
  STATE_NOT_ACCEPTED: {
    description: 'This issuing region is not enabled in the active KYC profile.',
    hint: 'document_region_not_accepted',
  },
  LOW_TEXT_CONFIDENCE: {
    description: 'One or more document text fields had low OCR confidence.',
    hint: 'low_text_confidence',
  },
  GLARE_DETECTED: {
    description: 'Possible glare was detected on the document.',
    hint: 'glare',
  },
  SELFIE_FACE_NOT_FOUND: {
    description: 'A face was not detected in the selfie.',
    hint: 'selfie_face_not_found',
  },
  SELFIE_MULTIPLE_FACES: {
    description: 'More than one face was detected in the selfie.',
    hint: 'selfie_multiple_faces',
  },
  DOCUMENT_FACE_NOT_FOUND: {
    description: 'A face was not detected in the document portrait.',
    hint: 'no_id_face',
  },
  DOCUMENT_FACE_LANDMARK_ERR: {
    description: 'The document portrait was too blurry for face landmarks.',
    hint: 'id_face_blurry',
  },
  SELFIE_FACE_LANDMARK_ERR: {
    description: 'The selfie was too blurry for face landmarks.',
    hint: 'selfie_face_blurry',
  },
  FACE_MISMATCH: {
    description: 'The selfie and document portrait did not meet the face-match rule.',
    hint: 'face_mismatch',
  },
  FACE_IDENTICAL: {
    description: 'The selfie appears to be the same image as the document portrait.',
    hint: 'recaptured_selfie',
  },
  FACE_LIVENESS_ERR: {
    description: 'The selfie did not pass the provider liveness check.',
    hint: 'liveness_failed',
  },
  RECAPTURED_FACE: {
    description: 'The selfie may have been recaptured from another display.',
    hint: 'recaptured_selfie',
  },
  RECAPTURED_DOCUMENT: {
    description: 'The document may have been recaptured from another display.',
    hint: 'recaptured_document',
  },
  SCREEN_DETECTED: {
    description: 'A screen may be visible in the document image.',
    hint: 'recaptured_document',
  },
  IMAGE_FORGERY: {
    description: 'The document image raised an authenticity warning.',
    hint: 'document_authenticity_warning',
  },
  FEATURE_VERIFICATION_FAILED: {
    description: 'Document features did not pass the provider verification rule.',
    hint: 'document_authenticity_warning',
  },
  IMAGE_EDITED: {
    description: 'The document image raised an edit or metadata warning.',
    hint: 'document_authenticity_warning',
  },
  FAKE_ID: {
    description: 'The document raised a sample or counterfeit warning.',
    hint: 'document_authenticity_warning',
  },
  ARTIFICIAL_IMAGE: {
    description: 'The document image raised an artificial-image warning.',
    hint: 'document_authenticity_warning',
  },
  ARTIFICIAL_TEXT: {
    description: 'The document text raised an artificial-text warning.',
    hint: 'document_authenticity_warning',
  },
  TEXT_FORGERY: {
    description: 'The document text raised a tampering warning.',
    hint: 'document_authenticity_warning',
  },
  IMAGE_TOO_SMALL: {
    description: 'The document image resolution was too small for the profile.',
    hint: 'too_small',
  },
  IMAGE_TOO_BLURRY: {
    description: 'The document image was too blurry for reliable extraction.',
    hint: 'blurry',
  },
  INVALID_CAMERA_PERSPECTIVE: {
    description: 'The document image perspective did not look like a direct camera photo.',
    hint: 'crop_or_angle',
  },
  BLACK_WHITE_DOCUMENT: {
    description: 'The document image appears to be a black-and-white copy.',
    hint: 'black_white_document',
  },
  PHYSICAL_DOCUMENT_MISSING: {
    description: 'The provider could not detect a physical document in the image.',
    hint: 'physical_document_missing',
  },
  MRZ_VISUAL_VALID: {
    description: 'Printed document data did not match the machine-readable zone.',
    hint: 'document_authenticity_warning',
  },
  CHECK_DIGIT_FAILED: {
    description: 'A document-number check digit did not pass validation.',
    hint: 'document_number_invalid',
  },
  IP_COUNTRY_MISMATCH: {
    description: 'The connection country and document country differed.',
    hint: 'document_country_mismatch',
  },
  DUPLICATED_DOCUMENT: {
    description: 'The provider flagged a possible duplicate document submission.',
    hint: 'duplicate_document',
  },
});

const ERROR_DETAILS = Object.freeze({
  ERROR_UNAUTHORIZED: 'ID Analyzer rejected the configured API credentials.',
  INVALID_API_KEY: 'ID Analyzer rejected the configured API key.',
  INVALID_API_SECRET: 'ID Analyzer rejected the configured API secret.',
  INVALID_IMAGE_SIZE: 'ID Analyzer rejected the submitted image dimensions.',
  IMAGE_ERROR_UNSUPPORTED_FORMAT: 'ID Analyzer rejected the submitted image format.',
  IMAGE_FILE_TOO_LARGE: 'ID Analyzer rejected the submitted image size.',
});
const SAFE_DECISIONS = new Set(['accept', 'review', 'reject']);
const SAFE_WARNING_SEVERITIES = new Set(['none', 'low', 'medium', 'high']);
const SAFE_ERROR_KINDS = new Set([
  'not_configured',
  'auth_failed',
  'bad_image',
  'rate_limited',
  'unavailable',
  'invalid_response',
]);
const PROFILE_ID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;
const WARNING_CODE_PATTERN = /^[A-Z][A-Z0-9_]{2,59}$/;

const safeProfileId = (value) => (
  typeof value === 'string' && PROFILE_ID_PATTERN.test(value.trim())
    ? value.trim()
    : null
);

const safeDecision = (value) => {
  const decision = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return SAFE_DECISIONS.has(decision) ? decision : null;
};

const safeInteger = (value, max = Number.MAX_SAFE_INTEGER) => (
  Number.isSafeInteger(value) && value >= 0 && value <= max ? value : null
);

const safeImageDiagnostics = (image) => {
  const source = image && typeof image === 'object' && !Array.isArray(image) ? image : {};
  return {
    declared_mime: source.declared_mime === 'image/jpeg' || source.declared_mime === 'image/png'
      ? source.declared_mime
      : 'unsupported',
    detected_mime: source.detected_mime === 'image/jpeg' || source.detected_mime === 'image/png'
      ? source.detected_mime
      : 'unsupported',
    input_bytes: safeInteger(source.input_bytes, 8 * 1024 * 1024),
    input_width: safeInteger(source.input_width, 100_000),
    input_height: safeInteger(source.input_height, 100_000),
    normalized_mime: source.normalized_mime === 'image/jpeg' ? source.normalized_mime : null,
    normalized_bytes: safeInteger(source.normalized_bytes, 3 * 1024 * 1024),
    normalized_width: safeInteger(source.normalized_width, 100_000),
    normalized_height: safeInteger(source.normalized_height, 100_000),
    jpeg_quality: safeInteger(source.jpeg_quality, 100),
    downscaled: source.downscaled === true,
    scale_ratio: typeof source.scale_ratio === 'number'
      && Number.isFinite(source.scale_ratio)
      && source.scale_ratio >= 0
      && source.scale_ratio <= 1
      ? Number(source.scale_ratio.toFixed(3))
      : null,
    downscaled_by_more_than_half: source.downscaled_by_more_than_half === true,
    malformed: source.malformed === true,
    base64_characters: safeInteger(source.base64_characters, 12 * 1024 * 1024),
    data_uri_prefix_sent: false,
  };
};

export function summarizeIdAnalyzerWarnings(warnings = []) {
  const summary = [];
  const unmappedCodes = [];
  for (const warning of Array.isArray(warnings) ? warnings : []) {
    const rawCode = typeof warning?.code === 'string' ? warning.code.trim().toUpperCase() : '';
    const details = WARNING_DETAILS[rawCode];
    if (!details) {
      if (WARNING_CODE_PATTERN.test(rawCode)) unmappedCodes.push(rawCode);
      continue;
    }
    summary.push({
      code: rawCode,
      description: details.description,
      hint: details.hint,
      severity: SAFE_WARNING_SEVERITIES.has(String(warning?.severity || '').toLowerCase())
        ? String(warning.severity).toLowerCase()
        : null,
      decision: safeDecision(warning?.decision),
    });
  }
  return {
    warnings: summary.slice(0, 20),
    unmapped_warning_codes: [...new Set(unmappedCodes)].slice(0, 20),
    unmapped_warning_count: unmappedCodes.length,
  };
}

export function idAnalyzerHintsFromWarnings(warnings = []) {
  return [...new Set(summarizeIdAnalyzerWarnings(warnings).warnings.map((warning) => warning.hint))];
}

export function buildIdAnalyzerScanDiagnostics(options = {}) {
  const input = options && typeof options === 'object' && !Array.isArray(options) ? options : {};
  const {
    httpStatus = null,
    requestProfile = null,
    response = null,
    providerFailure = null,
    imageDiagnostics = {},
    localCheck = null,
  } = input;
  const images = imageDiagnostics && typeof imageDiagnostics === 'object' && !Array.isArray(imageDiagnostics)
    ? imageDiagnostics
    : {};
  const requestedProfileId = safeProfileId(requestProfile);
  const responseProfileId = safeProfileId(response?.profileId);
  const warningSummary = summarizeIdAnalyzerWarnings(response?.warning);
  const rawErrorCode = providerFailure?.providerCode
    ?? response?.error?.code
    ?? response?.errorCode
    ?? null;
  const errorCode = safeAdminFaceProviderCode(rawErrorCode);
  const errorKind = SAFE_ERROR_KINDS.has(providerFailure?.kind) ? providerFailure.kind : null;
  const hasProviderError = Boolean(errorCode || errorKind || response?.success === false);
  const safeLocalCheck = localCheck && typeof localCheck === 'object'
    ? {
      portrait_check_accepted: localCheck.portraitCheckAccepted === true,
      portrait_face_count: safeInteger(localCheck.portraitFaceCount, 10),
    }
    : null;

  return {
    http_status: Number.isInteger(httpStatus) && httpStatus >= 100 && httpStatus <= 599
      ? httpStatus
      : null,
    decision: safeDecision(response?.decision),
    warnings: warningSummary.warnings,
    unmapped_warning_codes: warningSummary.unmapped_warning_codes,
    unmapped_warning_count: warningSummary.unmapped_warning_count,
    error: hasProviderError
      ? {
        kind: errorKind,
        code: errorCode,
        description: ERROR_DETAILS[errorCode]
          || (errorKind === 'bad_image'
            ? 'The provider rejected the image or its encoding.'
            : errorKind === 'auth_failed'
              ? 'The provider rejected the configured credentials.'
              : errorKind === 'not_configured'
                ? 'The provider credentials or profile are not configured.'
                : 'The provider request did not complete successfully.'),
      }
      : null,
    profile: {
      request_profile_id: requestedProfileId,
      response_profile_id: responseProfileId,
      response_matches_request: requestedProfileId && responseProfileId
        ? requestedProfileId === responseProfileId
        : null,
      profile_override_sent: false,
      request_restrictions: {
        restrict_type: null,
        restrict_country: null,
        restrict_state: null,
      },
      portal_rules_available_in_scan_response: false,
      portal_rules_note: 'Accepted document types, countries and decision thresholds are managed in the ID Analyzer portal and are not returned by /scan.',
    },
    images: {
      document: safeImageDiagnostics(images.document),
      selfie: safeImageDiagnostics(images.selfie),
    },
    ...(safeLocalCheck ? { local_check: safeLocalCheck } : {}),
  };
}

export function isIdAnalyzerDiagnosticsEnabled(env = process.env) {
  const settings = env && typeof env === 'object' ? env : {};
  return settings.NODE_ENV !== 'production' || settings.ADMIN_FACE_DEBUG_DIAGNOSTICS === 'true';
}
