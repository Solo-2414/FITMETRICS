const API_BASE = 'https://api-us.faceplusplus.com/facepp/v3';
const TIMEOUT_MS = 30_000;

export class AdminFaceProviderError extends Error {
  constructor(provider, kind = 'unavailable') {
    super(`${provider} ${kind}`);
    this.name = 'AdminFaceProviderError';
    this.provider = provider;
    this.kind = kind;
  }
}

const keys = () => {
  const apiKey = process.env.FACEPP_API_KEY?.trim();
  const apiSecret = process.env.FACEPP_API_SECRET?.trim();
  if (!apiKey || !apiSecret) throw new AdminFaceProviderError('Face++', 'not_configured');
  return { apiKey, apiSecret };
};

const readJson = async (response) => {
  try {
    return await response.json();
  } catch {
    throw new AdminFaceProviderError('Face++', 'invalid_response');
  }
};

const concurrencyError = (body) => {
  const value = [body?.error_message, body?.error_code, body?.code].filter((part) => typeof part === 'string').join(' ');
  return /CONCURRENCY_LIMIT_EXCEEDED/i.test(value);
};

const request = async (endpoint, imageFields) => {
  const { apiKey, apiSecret } = keys();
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
      throw new AdminFaceProviderError('Face++');
    }
    if ((response.status === 429 || response.status >= 500) && attempt === 0) continue;
    const result = await readJson(response);
    if (response.ok && !result?.error_message) return result;
    if (concurrencyError(result) && attempt === 0) continue;
    throw new AdminFaceProviderError('Face++', 'unavailable');
  }
  throw new AdminFaceProviderError('Face++');
};

export async function detectFace(imageBuffer) {
  const result = await request('detect', {
    image_base64: imageBuffer.toString('base64'),
    return_attributes: 'blur,facequality,headpose,eyestatus',
  });
  if (!Array.isArray(result?.faces)) throw new AdminFaceProviderError('Face++', 'invalid_response');
  return result.faces;
}

export async function compareFaces(leftBuffer, rightBuffer) {
  const result = await request('compare', {
    image_base64_1: leftBuffer.toString('base64'),
    image_base64_2: rightBuffer.toString('base64'),
  });
  if (!Number.isFinite(Number(result?.confidence)) || !result?.thresholds) {
    throw new AdminFaceProviderError('Face++', 'invalid_response');
  }
  return { confidence: Number(result.confidence), thresholds: result.thresholds };
}
