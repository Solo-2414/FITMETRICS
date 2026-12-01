export function parseTrustProxyHops(value) {
  if (value === undefined) return 0;
  const normalized = String(value).trim();
  if (!/^\d+$/.test(normalized)) {
    throw new Error('TRUST_PROXY_HOPS must be a whole number from 0 to 5.');
  }
  const hops = Number(normalized);
  if (!Number.isInteger(hops) || hops < 0 || hops > 5) {
    throw new Error('TRUST_PROXY_HOPS must be a whole number from 0 to 5.');
  }
  return hops;
}
