import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { supabaseAdmin } from '../config/supabase.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { latestGrant } from '../lib/adminFaceGrants.js';
import { grantIsValid } from '../lib/adminFaceDecision.js';
import {
  deviceExpiryFrom,
  getAdminDeviceTrustDays,
  isUuid,
  isValidAdminDeviceId,
  sanitizeDeviceLabel,
} from '../lib/adminDeviceTrust.js';
import { hashAdminDeviceId } from '../lib/adminFaceOtpCrypto.js';
import { getAdminDeviceStatus } from '../services/adminDeviceTrust.js';

const router = Router();
const requireAal2 = (req, res, next) => {
  if (req.auth?.aal === 'aal2') return next();
  return res.status(403).json({ error: 'Confirm with your authenticator app.', code: 'MFA_REQUIRED' });
};
const ipLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many device verification requests. Try again later.' },
});
const deviceIdFromRequest = (req) => {
  const value = req.get('X-Device-Id');
  return isValidAdminDeviceId(value) ? value : null;
};
const auditDeviceAction = async (req, action, device) => {
  const { error } = await supabaseAdmin.from('audit_log').insert({
    actor_id: req.user.id,
    action,
    entity_type: 'admin_trusted_device',
    entity_id: device.id,
    details: { label: device.label },
  });
  if (error) throw error;
};
const logDeviceStatusFailure = (error) => {
  const code = typeof error?.code === 'string' && /^[A-Z0-9]{5}$/.test(error.code)
    ? error.code
    : 'UNKNOWN';
  console.error('[admin-device] status lookup failed', JSON.stringify({
    route: '/api/admin/device/status',
    operation: 'check_admin_device_trust',
    database_code: code,
  }));
};

router.use('/admin/device', requireAuth, requireRole('admin'), requireAal2, ipLimiter);
router.use('/admin/devices', requireAuth, requireRole('admin'), requireAal2, ipLimiter);

router.get('/admin/device/status', async (req, res, next) => {
  try {
    const deviceId = deviceIdFromRequest(req);
    const status = await getAdminDeviceStatus(
      req.user.id,
      deviceId ? hashAdminDeviceId(deviceId) : null,
    );
    res.json({
      ...status,
      enforced: process.env.ADMIN_DEVICE_VERIFICATION_ENFORCED !== 'false',
    });
  } catch (error) {
    logDeviceStatusFailure(error);
    next(error);
  }
});

router.post('/admin/device/trust', async (req, res, next) => {
  try {
    if (Object.keys(req.body || {}).length > 0) {
      return res.status(400).json({ error: 'This request does not accept a body.' });
    }
    const deviceId = deviceIdFromRequest(req);
    if (!deviceId) return res.status(400).json({ error: 'A valid device identifier is required.' });
    const grant = await latestGrant(req.user.id, req.auth?.sessionId);
    if (!grantIsValid(grant, req.user.id, req.auth?.sessionId)) {
      return res.status(403).json({ error: 'Confirm your identity before trusting this device.', code: 'STEPUP_REQUIRED' });
    }
    const { data: enrollment, error: enrollmentError } = await supabaseAdmin.from('admin_face_enrollments')
      .select('user_id')
      .eq('user_id', req.user.id)
      .maybeSingle();
    if (enrollmentError) throw enrollmentError;
    if (!enrollment) return res.status(409).json({ error: 'Set up face confirmation before trusting this device.' });

    const now = new Date();
    const label = sanitizeDeviceLabel(req.get('user-agent'));
    const { data: device, error } = await supabaseAdmin.from('admin_trusted_devices')
      .upsert({
        user_id: req.user.id,
        device_hash: hashAdminDeviceId(deviceId),
        label,
        last_used_at: now.toISOString(),
        expires_at: deviceExpiryFrom(now, getAdminDeviceTrustDays()),
      }, { onConflict: 'user_id,device_hash' })
      .select('id, label')
      .single();
    if (error) throw error;
    await auditDeviceAction(req, 'admin_device_trusted', device);
    res.status(201).json({ trusted: true, device: { id: device.id, label: device.label } });
  } catch (error) {
    next(error);
  }
});

router.get('/admin/devices', async (req, res, next) => {
  try {
    const currentDeviceId = deviceIdFromRequest(req);
    const currentDeviceHash = currentDeviceId ? hashAdminDeviceId(currentDeviceId) : null;
    const { data, error } = await supabaseAdmin.from('admin_trusted_devices')
      .select('id, device_hash, label, created_at, last_used_at, expires_at')
      .eq('user_id', req.user.id)
      .order('created_at', { ascending: false });
    if (error) throw error;
    res.json({
      devices: (data || []).map(({ device_hash: deviceHash, ...device }) => ({
        ...device,
        this_device: Boolean(currentDeviceHash && deviceHash === currentDeviceHash),
      })),
    });
  } catch (error) {
    next(error);
  }
});

router.delete('/admin/devices/:id', async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return res.status(400).json({ error: 'Choose a valid trusted device.' });
    const { data: device, error } = await supabaseAdmin.from('admin_trusted_devices')
      .delete()
      .eq('user_id', req.user.id)
      .eq('id', req.params.id)
      .select('id, device_hash, label')
      .maybeSingle();
    if (error) throw error;
    if (!device) return res.status(404).json({ error: 'Trusted device not found.' });
    await auditDeviceAction(req, 'admin_device_removed', device);
    const currentDeviceId = deviceIdFromRequest(req);
    res.json({
      removed: true,
      this_device: Boolean(currentDeviceId && device.device_hash === hashAdminDeviceId(currentDeviceId)),
    });
  } catch (error) {
    next(error);
  }
});

export default router;
