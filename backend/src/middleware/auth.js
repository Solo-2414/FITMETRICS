import { supabaseAdmin } from '../config/supabase.js';
import { getGymSettings, maintenanceStatus } from '../services/maintenance.js';
import { readAuthClaims } from '../lib/authClaims.js';
import { mfaGate } from '../lib/mfaGate.js';
import { hashAdminDeviceId } from '../lib/adminFaceOtpCrypto.js';
import { isAdminDeviceExemptPath, isValidAdminDeviceId } from '../lib/adminDeviceTrust.js';
import { getAdminDeviceStatus } from '../services/adminDeviceTrust.js';
import { isMembershipExpired, MEMBERSHIP_EXPIRED_MESSAGE } from '../services/membershipState.js';

/**
 * Verifies the Supabase access token (JWT) sent by the frontend as
 *   Authorization: Bearer <token>
 * then loads the user's profile and rejects inactive/suspended accounts.
 */
export async function requireAuth(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return res.status(401).json({ error: 'Missing access token.' });

    const { data, error } = await supabaseAdmin.auth.getUser(token);
    if (error || !data?.user) {
      return res.status(401).json({ error: 'Invalid or expired token.' });
    }

    const { data: profile, error: profileError } = await supabaseAdmin
      .from('profiles')
      .select('id, email, full_name, role, status')
      .eq('id', data.user.id)
      .single();

    if (profileError || !profile) {
      return res.status(403).json({ error: 'No profile found for this account.' });
    }
    if (profile.status !== 'active') {
      return res.status(403).json({ error: `Account is ${profile.status}.` });
    }
    if (profile.role === 'member') {
      if (await isMembershipExpired(profile.id)) {
        return res.status(403).json({
          error: MEMBERSHIP_EXPIRED_MESSAGE,
          code: 'MEMBERSHIP_EXPIRED',
        });
      }
      const status = maintenanceStatus(await getGymSettings());
      if (status.maintenance) return res.status(503).json(status);
    }

    req.user = data.user;
    req.profile = profile;
    req.auth = readAuthClaims(token);
    const enforced = process.env.ADMIN_MFA_ENFORCED !== 'false';
    const gate = mfaGate({ role: profile.role, aal: req.auth.aal, enforced });
    if (!gate.allow) {
      return res.status(403).json({
        error: 'Confirm with your authenticator app.',
        code: gate.code,
      });
    }
    if (profile.role === 'admin'
      && process.env.ADMIN_DEVICE_VERIFICATION_ENFORCED !== 'false'
      && !isAdminDeviceExemptPath(req.originalUrl)) {
      try {
        const deviceId = req.get('X-Device-Id');
        const deviceHash = isValidAdminDeviceId(deviceId) ? hashAdminDeviceId(deviceId) : null;
        const deviceStatus = await getAdminDeviceStatus(profile.id, deviceHash);
        if (deviceStatus.enrolled && !deviceStatus.trusted) {
          return res.status(403).json({
            error: 'Confirm your identity on this device.',
            code: 'DEVICE_VERIFICATION_REQUIRED',
          });
        }
      } catch (deviceError) {
        console.error('Admin device verification failed closed; check migration 047 and server settings.', deviceError.message);
        return res.status(503).json({
          error: 'Admin device verification is temporarily unavailable.',
          code: 'DEVICE_VERIFICATION_UNAVAILABLE',
        });
      }
    }
    next();
  } catch (err) {
    next(err);
  }
}

/** Usage: router.get('/x', requireAuth, requireRole('admin', 'clerk'), handler) */
export const requireRole = (...allowed) => (req, res, next) => {
  if (!allowed.includes(req.profile.role)) {
    return res.status(403).json({ error: 'You do not have permission to do this.' });
  }
  next();
};
