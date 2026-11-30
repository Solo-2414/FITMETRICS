const TIMEOUT_MS = 30_000;

export class IdAnalyzerError extends Error {
  constructor(kind = 'unavailable') {
    super(`ID Analyzer ${kind}`);
    this.name = 'IdAnalyzerError';
    this.kind = kind;
  }
}

const configuration = () => {
  const apiKey = process.env.IDANALYZER_API_KEY?.trim();
  const region = process.env.IDANALYZER_REGION || 'us';
  const profile = process.env.IDANALYZER_PROFILE?.trim();
  if (!apiKey || !profile || !['us', 'eu'].includes(region)) {
    throw new IdAnalyzerError('not_configured');
  }
  return {
    apiKey,
    profile,
    baseUrl: region === 'eu' ? 'https://api2-eu.idanalyzer.com' : 'https://api2.idanalyzer.com',
  };
};

const parseJson = async (response) => {
  try {
    return await response.json();
  } catch {
    throw new IdAnalyzerError('invalid_response');
  }
};

const request = async (path, method, body = null, allowNotFound = false) => {
  const { apiKey, baseUrl } = configuration();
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
      throw new IdAnalyzerError();
    }
    if (allowNotFound && response.status === 404) return null;
    if (response.status === 204 && allowNotFound) return null;
    if ((response.status === 429 || response.status >= 500) && attempt === 0) continue;
    const result = await parseJson(response);
    if (response.ok && result?.success !== false) return result;
    const errorText = [result?.code, result?.errorCode, result?.error, result?.message]
      .filter((value) => typeof value === 'string')
      .join(' ')
      .toLowerCase();
    if (allowNotFound && errorText.includes('not found')) return null;
    throw new IdAnalyzerError('unavailable');
  }
  throw new IdAnalyzerError();
};

export async function scanId(documentBuffer, selfieBuffer) {
  const { profile } = configuration();
  const result = await request('/scan', 'POST', {
    profile,
    document: documentBuffer.toString('base64'),
    face: selfieBuffer.toString('base64'),
  });
  return result;
}

export async function checkFaceLiveness(selfieBuffer) {
  const { profile } = configuration();
  return request('/liveness', 'POST', {
    profile,
    face: selfieBuffer.toString('base64'),
  });
}

export async function verifyFaceAgainstReference(referenceBuffer, selfieBuffer) {
  const { profile } = configuration();
  return request('/face', 'POST', {
    profile,
    reference: referenceBuffer.toString('base64'),
    face: selfieBuffer.toString('base64'),
  });
}

export async function deleteTransaction(transactionId) {
  if (typeof transactionId !== 'string' || transactionId.length === 0) return;
  await request(`/transaction/${encodeURIComponent(transactionId)}`, 'DELETE', null, true);
}
