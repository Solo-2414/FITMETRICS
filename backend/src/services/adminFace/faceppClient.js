import {
  classifyAdminFaceProviderError,
  safeAdminFaceProviderCode,
  safeAdminFaceOperation,
} from '../../lib/adminFaceProviderErrors.js';

const API_BASE = 'https://api-us.faceplusplus.com/facepp/v3';
const TIMEOUT_MS = 30_000;
const DEFAULT_MIN_INTERVAL_MS = 1100;

const readMinIntervalMs = () => {
  const value = process.env.FACEPP_MIN_INTERVAL_MS;
  if (value === undefined) return DEFAULT_MIN_INTERVAL_MS;
  const normalized = value.trim();
  if (!/^\d+$/.test(normalized)) {
    throw new Error('FACEPP_MIN_INTERVAL_MS must be a whole number from 0 to 5000.');
  }
  const interval = Number(normalized);
  if (!Number.isInteger(interval) || interval < 0 || interval > 5000) {
    throw new Error('FACEPP_MIN_INTERVAL_MS must be a whole number from 0 to 5000.');
  }
  return interval;
};

export function createFaceppRequestQueue({
  minIntervalMs,
  now = Date.now,
  sleep = (duration) => new Promise((resolve) => setTimeout(resolve, duration)),
}) {
  let tail = Promise.resolve();
  let lastRequestEndedAt = null;

  const run = (task) => {
    const queued = tail.then(async () => task(async (sendRequest) => {
      if (lastRequestEndedAt !== null) {
        const remaining = minIntervalMs - (now() - lastRequestEndedAt);
        if (remaining > 0) await sleep(remaining);
      }
      try {
        return await sendRequest();
      } finally {
        lastRequestEndedAt = now();
      }
    }, sleep));
    tail = queued.then(() => undefined, () => undefined);
    return queued;
  };

  return { run };
}

const faceppRequestQueue = createFaceppRequestQueue({
  minIntervalMs: readMinIntervalMs(),
});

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
  return faceppRequestQueue.run(async (sendRequest, sleep) => {
    let attempts = 0;
    let rateLimitRetries = 0;
    let networkRetries = 0;
    let serverErrorRetries = 0;
    while (attempts < 3) {
      attempts += 1;
      const form = new URLSearchParams({ api_key: apiKey, api_secret: apiSecret, ...imageFields });
      let response;
      let result;
      try {
        ({ response, result } = await sendRequest(async () => {
          const providerResponse = await fetch(`${API_BASE}/${endpoint}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: form,
            signal: AbortSignal.timeout(TIMEOUT_MS),
          });
          try {
            return {
              response: providerResponse,
              result: await readJson(providerResponse, operation),
            };
          } catch (error) {
            if (providerResponse.status !== 429
              && !(providerResponse.status >= 500 && serverErrorRetries === 0)) throw error;
            return { response: providerResponse, result: null };
          }
        }));
      } catch (error) {
        if (error instanceof AdminFaceProviderError) throw error;
        if (networkRetries === 0 && attempts < 3) {
          networkRetries += 1;
          continue;
        }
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
      if (response.ok && !result?.error_message) {
        return { result, status: response.status };
      }

      const failure = classifyAdminFaceProviderError({
        provider: 'Face++',
        status: response.status,
        body: result,
        operation,
      });
      if (failure.kind === 'rate_limited'
        && (response.status === 429 || concurrencyError(result))
        && attempts < 3) {
        await sleep(rateLimitRetries === 0 ? 1500 : 3000);
        rateLimitRetries += 1;
        continue;
      }
      if (response.status >= 500 && serverErrorRetries === 0 && attempts < 3) {
        serverErrorRetries += 1;
        continue;
      }
      throw new AdminFaceProviderError('Face++', failure.kind, {
        operation,
        status: response.status,
        providerCode: failure.providerCode,
      });
    }

    throw new AdminFaceProviderError('Face++', 'unavailable', { operation });
  });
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
