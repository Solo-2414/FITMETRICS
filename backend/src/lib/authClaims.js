function decodeBase64Url(value) {
  if (typeof value !== 'string' || value.length === 0) return null;
  try {
    const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
    const json = Buffer.from(padded, 'base64').toString('utf8');
    return JSON.parse(json);
  } catch {
    return null;
  }
}

export function readAuthClaims(accessToken) {
  if (typeof accessToken !== 'string') {
    return { aal: null, sessionId: null, amr: [], issuedAt: null };
  }
  const parts = accessToken.split('.');
  if (parts.length !== 3) {
    return { aal: null, sessionId: null, amr: [], issuedAt: null };
  }
  const payload = decodeBase64Url(parts[1]);
  if (!payload || typeof payload !== 'object') {
    return { aal: null, sessionId: null, amr: [], issuedAt: null };
  }
  const amr = Array.isArray(payload.amr)
    ? payload.amr
      .filter((entry) => entry && typeof entry === 'object')
      .map((entry) => ({
        method: typeof entry.method === 'string' ? entry.method : null,
        timestamp: Number.isFinite(entry.timestamp) ? entry.timestamp : null,
      }))
    : [];
  return {
    aal: typeof payload.aal === 'string' ? payload.aal : null,
    sessionId: typeof payload.session_id === 'string' ? payload.session_id : null,
    amr,
    issuedAt: Number.isFinite(payload.iat) ? payload.iat : null,
  };
}
