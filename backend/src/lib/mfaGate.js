export function mfaGate({ role, aal, enforced }) {
  if (role !== 'admin') return { allow: true, code: null };
  if (enforced === false) return { allow: true, code: null };
  if (aal !== 'aal2') return { allow: false, code: 'MFA_REQUIRED' };
  return { allow: true, code: null };
}
