import {
  classifyAdminFaceProviderError,
  safeAdminFaceProviderCode,
  safeAdminFaceOperation,
} from '../../lib/adminFaceProviderErrors.js';
import { buildIdAnalyzerScanDiagnostics } from '../../lib/idAnalyzerDiagnostics.js';

const TIMEOUT_MS = 30_000;
const REGION_BASE_URLS = Object.freeze({
  us: 'https://api2.idanalyzer.com',
  eu: 'https://api2-eu.idanalyzer.com',
});
const REQUEST_HEADER_NAMES = Object.freeze(['X-API-KEY', 'Accept']);

export function getIdAnalyzerConfigurationDiagnostics() {
  const rawApiKey = process.env.IDANALYZER_API_KEY || '';
  const rawProfile = process.env.IDANALYZER_PROFILE || '';
  const rawRegion = process.env.IDANALYZER_REGION || '';
  const apiKey = rawApiKey.trim();
  const profile = rawProfile.trim();
  const region = rawRegion.trim().toLowerCase() || 'us';
  return {
    region,
    endpoint: REGION_BASE_URLS[region] || null,
    request_header_names: REQUEST_HEADER_NAMES,
    json_body_header_names: Object.freeze(['Content-Type']),
    api_key_configured: Boolean(apiKey),
    api_key_trimmed: rawApiKey !== apiKey,
    profile_configured: Boolean(profile),
    profile_trimmed: rawProfile !== profile,
  };
}

export class IdAnalyzerError extends Error {
  constructor(kind = 'unavailable', {
    operation,
    status = null,
    providerCode = null,
    debugDiagnostics = null,
  } = {}) {
    super(`ID Analyzer ${kind}`);
    this.name = 'IdAnalyzerError';
    this.kind = kind;
    this.operation = safeAdminFaceOperation(operation);
    this.status = Number.isInteger(status) ? status : null;
    this.providerCode = safeAdminFaceProviderCode(providerCode);
    this.debugDiagnostics = debugDiagnostics;
  }
}

const configuration = (operation) => {
  const apiKey = process.env.IDANALYZER_API_KEY?.trim();
  const profile = process.env.IDANALYZER_PROFILE?.trim();
  const { endpoint } = getIdAnalyzerConfigurationDiagnostics();
  if (!apiKey || !profile || !endpoint) {
    throw new IdAnalyzerError('not_configured', { operation });
  }
  return {
    apiKey,
    profile,
    baseUrl: endpoint,
  };
};

const parseJson = async (response, operation, diagnosticContext = null) => {
  try {
    return await response.json();
  } catch {
    const failure = classifyAdminFaceProviderError({
      provider: 'ID Analyzer',
      status: response.status,
      operation,
      invalidResponse: true,
    });
    throw new IdAnalyzerError(failure.kind, {
      operation,
      status: response.status,
      providerCode: failure.providerCode,
      debugDiagnostics: diagnosticContext
        ? buildIdAnalyzerScanDiagnostics({
          httpStatus: response.status,
          requestProfile: diagnosticContext.profile,
          imageDiagnostics: diagnosticContext.images,
          providerFailure: {
            kind: failure.kind,
            providerCode: failure.providerCode,
          },
        })
        : null,
    });
  }
};

export const classifyIdAnalyzerError = (status, body, operation) => (
  classifyAdminFaceProviderError({ provider: 'ID Analyzer', status, body, operation })
);

const request = async (
  path,
  method,
  body = null,
  allowNotFound = false,
  operation,
  diagnosticContext = null,
) => {
  const { apiKey, baseUrl } = configuration(operation);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    let response;
    try {
      response = await fetch(`${baseUrl}${path}`, {
        method,
        headers: {
          'X-API-KEY': apiKey,
          Accept: 'application/json',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      if (attempt === 0) continue;
      const failure = classifyAdminFaceProviderError({
        provider: 'ID Analyzer',
        operation,
        networkFailure: true,
      });
      throw new IdAnalyzerError(failure.kind, {
        operation,
        providerCode: failure.providerCode,
        debugDiagnostics: diagnosticContext
          ? buildIdAnalyzerScanDiagnostics({
            requestProfile: diagnosticContext.profile,
            imageDiagnostics: diagnosticContext.images,
            providerFailure: {
              kind: failure.kind,
              providerCode: failure.providerCode,
            },
          })
          : null,
      });
    }
    if (allowNotFound && response.status === 404) return { result: null, status: response.status };
    if (response.status === 204 && allowNotFound) return { result: null, status: response.status };
    if ((response.status === 429 || response.status >= 500) && attempt === 0) continue;
    const result = await parseJson(response, operation, diagnosticContext);
    if (response.ok && result?.success !== false) {
      return {
        result,
        status: response.status,
        debugDiagnostics: diagnosticContext
          ? buildIdAnalyzerScanDiagnostics({
            httpStatus: response.status,
            requestProfile: diagnosticContext.profile,
            response: result,
            imageDiagnostics: diagnosticContext.images,
          })
          : null,
      };
    }
    const errorText = [
      result?.code,
      result?.errorCode,
      result?.error?.code,
      result?.error?.message,
    ].filter((value) => typeof value === 'string').join(' ').toLowerCase();
    if (allowNotFound && errorText.includes('not found')) return null;
    const failure = classifyAdminFaceProviderError({
      provider: 'ID Analyzer',
      status: response.status,
      body: result,
      operation,
    });
    throw new IdAnalyzerError(failure.kind, {
      operation,
      status: response.status,
      providerCode: failure.providerCode,
      debugDiagnostics: diagnosticContext
        ? buildIdAnalyzerScanDiagnostics({
          httpStatus: response.status,
          requestProfile: diagnosticContext.profile,
          response: result,
          imageDiagnostics: diagnosticContext.images,
          providerFailure: {
            kind: failure.kind,
            providerCode: failure.providerCode,
          },
        })
        : null,
    });
  }
  throw new IdAnalyzerError('unavailable', {
    operation,
    debugDiagnostics: diagnosticContext
      ? buildIdAnalyzerScanDiagnostics({
        requestProfile: diagnosticContext.profile,
        imageDiagnostics: diagnosticContext.images,
        providerFailure: { kind: 'unavailable' },
      })
      : null,
  });
};

export async function scanId(documentBuffer, selfieBuffer, {
  imageDiagnostics = {},
  onDiagnostics,
} = {}) {
  const document = documentBuffer.toString('base64');
  const face = selfieBuffer.toString('base64');
  const images = {
    document: {
      ...imageDiagnostics.document,
      base64_characters: document.length,
    },
    selfie: {
      ...imageDiagnostics.selfie,
      base64_characters: face.length,
    },
  };
  let profile;
  try {
    profile = configuration('scan').profile;
  } catch (error) {
    if (error instanceof IdAnalyzerError) {
      error.debugDiagnostics = buildIdAnalyzerScanDiagnostics({
        requestProfile: process.env.IDANALYZER_PROFILE?.trim() || null,
        imageDiagnostics: images,
        providerFailure: {
          kind: error.kind,
          providerCode: error.providerCode,
        },
      });
    }
    throw error;
  }
  const requestDiagnostics = {
    profile,
    images,
  };
  const { result, debugDiagnostics } = await request('/scan', 'POST', {
    profile,
    document,
    face,
  }, false, 'scan', requestDiagnostics);
  if (typeof onDiagnostics === 'function') onDiagnostics(debugDiagnostics);
  return result;
}

export async function checkFaceLiveness(selfieBuffer) {
  const { profile } = configuration('liveness');
  const { result } = await request('/liveness', 'POST', {
    profile,
    face: selfieBuffer.toString('base64'),
  }, false, 'liveness');
  return result;
}

export async function verifyFaceAgainstReference(referenceBuffer, selfieBuffer) {
  const { profile } = configuration('face_verify');
  const { result } = await request('/face', 'POST', {
    profile,
    reference: referenceBuffer.toString('base64'),
    face: selfieBuffer.toString('base64'),
  }, false, 'face_verify');
  return result;
}

export async function deleteTransaction(transactionId) {
  if (typeof transactionId !== 'string' || transactionId.length === 0) return;
  await request(`/transaction/${encodeURIComponent(transactionId)}`, 'DELETE', null, true, 'delete_transaction');
}
