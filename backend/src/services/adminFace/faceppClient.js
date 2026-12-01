import {
  classifyAdminFaceProviderError,
  safeAdminFaceProviderCode,
  safeAdminFaceOperation,
} from '../../lib/adminFaceProviderErrors.js';

const API_BASE = 'https://api-us.faceplusplus.com/facepp/v3';
const TIMEOUT_MS = 30_000;

export class AdminFaceProviderError extends Error {
  constructor(provider, kind = 'unavailable', {
    operation,
    status = null,
    providerCode = null,
  } = {}) {
    super(`${provider} ${kind}`);
    this.name = 'AdminFaceProviderError';
    this.provider = provider;
    this.kind = kind;
    this.operation = safeAdminFaceOperation(operation);
    this.status = Number.isInteger(status) ? status : null;
    this.providerCode = safeAdminFaceProviderCode(providerCode);
  }
}

const keys = (operation) => {
  const apiKey = process.env.FACEPP_API_KEY?.trim();
  const apiSecret = process.env.FACEPP_API_SECRET?.trim();
  if (!apiKey || !apiSecret) {
    throw new AdminFaceProviderError('Face++', 'not_configured', { operation });
  }
  return { apiKey, apiSecret };
};

const readJson = async (response, operation) => {
  try {
    return await response.json();
  } catch {
    const failure = classifyAdminFaceProviderError({
      provider: 'Face++',
      status: response.status,
      operation,
      invalidResponse: true,
    });
    throw new AdminFaceProviderError('Face++', failure.kind, {
      operation,
      status: response.status,
      providerCode: failure.providerCode,
    });
  }
};

const concurrencyError = (body) => {
  const value = [body?.error_message, body?.error_code, body?.code].filter((part) => typeof part === 'string').join(' ');
  return /CONCURRENCY_LIMIT_EXCEEDED/i.test(value);
};

export const classifyFaceProviderError = (status, body, operation) => (
  classifyAdminFaceProviderError({ provider: 'Face++', status, body, operation })
);

const request = async (endpoint, imageFields, operation) => {
  const { apiKey, apiSecret } = keys(operation);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const form = new URLSearchParams({ api_key: apiKey, api_secret: apiSecret, ...imageFields });
    let response;
    try {
      response = await fetch(`${API_BASE}/${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      if (attempt === 0) continue;
      const failure = classifyAdminFaceProviderError({
        provider: 'Face++',
        operation,
        networkFailure: true,
      });
      throw new AdminFaceProviderError('Face++', failure.kind, {
        operation,
        providerCode: failure.providerCode,
      });
    }
    if ((response.status === 429 || response.status >= 500) && attempt === 0) continue;
    const result = await readJson(response, operation);
    if (response.ok && !result?.error_message) {
      return { result, status: response.status };
    }
    if (concurrencyError(result) && attempt === 0) continue;
    const failure = classifyAdminFaceProviderError({
      provider: 'Face++',
      status: response.status,
      body: result,
      operation,
    });
    throw new AdminFaceProviderError('Face++', failure.kind, {
      operation,
      status: response.status,
      providerCode: failure.providerCode,
    });
  }
  throw new AdminFaceProviderError('Face++', 'unavailable', { operation });
};

export async function detectFace(imageBuffer, operation = 'detect_selfie') {
  const { result, status } = await request('detect', {
    image_base64: imageBuffer.toString('base64'),
    return_attributes: 'blur,facequality,headpose,eyestatus',
  }, operation);
  if (!Array.isArray(result?.faces)) {
    throw new AdminFaceProviderError('Face++', 'invalid_response', { operation, status });
  }
  return result.faces;
}

export async function compareFaces(leftBuffer, rightBuffer) {
  const { result, status } = await request('compare', {
    image_base64_1: leftBuffer.toString('base64'),
    image_base64_2: rightBuffer.toString('base64'),
  }, 'compare');
  if (!Number.isFinite(Number(result?.confidence)) || !result?.thresholds) {
    throw new AdminFaceProviderError('Face++', 'invalid_response', { operation: 'compare', status });
  }
  return { confidence: Number(result.confidence), thresholds: result.thresholds };
}
