import {
  classifyAdminFaceProviderError,
  safeAdminFaceProviderCode,
  safeAdminFaceOperation,
} from '../../lib/adminFaceProviderErrors.js';

const TIMEOUT_MS = 30_000;

export class IdAnalyzerError extends Error {
  constructor(kind = 'unavailable', {
    operation,
    status = null,
    providerCode = null,
  } = {}) {
    super(`ID Analyzer ${kind}`);
    this.name = 'IdAnalyzerError';
    this.kind = kind;
    this.operation = safeAdminFaceOperation(operation);
    this.status = Number.isInteger(status) ? status : null;
    this.providerCode = safeAdminFaceProviderCode(providerCode);
  }
}

const configuration = (operation) => {
  const apiKey = process.env.IDANALYZER_API_KEY?.trim();
  const region = process.env.IDANALYZER_REGION || 'us';
  const profile = process.env.IDANALYZER_PROFILE?.trim();
  if (!apiKey || !profile || !['us', 'eu'].includes(region)) {
    throw new IdAnalyzerError('not_configured', { operation });
  }
  return {
    apiKey,
    profile,
    baseUrl: region === 'eu' ? 'https://api2-eu.idanalyzer.com' : 'https://api2.idanalyzer.com',
  };
};

const parseJson = async (response, operation) => {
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
    });
  }
};

export const classifyIdAnalyzerError = (status, body, operation) => (
  classifyAdminFaceProviderError({ provider: 'ID Analyzer', status, body, operation })
);

const request = async (path, method, body = null, allowNotFound = false, operation) => {
  const { apiKey, baseUrl } = configuration(operation);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    let response;
    try {
      response = await fetch(`${baseUrl}${path}`, {
        method,
        headers: {
          'X-API-KEY': apiKey,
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
      });
    }
    if (allowNotFound && response.status === 404) return { result: null, status: response.status };
    if (response.status === 204 && allowNotFound) return { result: null, status: response.status };
    if ((response.status === 429 || response.status >= 500) && attempt === 0) continue;
    const result = await parseJson(response, operation);
    if (response.ok && result?.success !== false) {
      return { result, status: response.status };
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
    });
  }
  throw new IdAnalyzerError('unavailable', { operation });
};

export async function scanId(documentBuffer, selfieBuffer) {
  const { profile } = configuration('scan');
  const { result } = await request('/scan', 'POST', {
    profile,
    document: documentBuffer.toString('base64'),
    face: selfieBuffer.toString('base64'),
  }, false, 'scan');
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
