import { supabaseAdmin } from '../config/supabase.js';
import { getAdminDeviceTrustDays } from '../lib/adminDeviceTrust.js';

export async function getAdminDeviceStatus(userId, deviceHash, now = new Date()) {
  const { data, error } = await supabaseAdmin.rpc('check_admin_device_trust', {
    p_user_id: userId,
    p_device_hash: deviceHash,
    p_now: now.toISOString(),
    p_trust_days: getAdminDeviceTrustDays(),
  });
  if (error) throw error;
  const result = Array.isArray(data) ? data[0] : data;
  if (!result || typeof result.enrolled !== 'boolean' || typeof result.trusted !== 'boolean') {
    throw new Error('Admin device status returned an invalid database result.');
  }
  return { enrolled: result.enrolled, trusted: result.trusted };
}

export async function removeAdminTrustedDevices(userId, actorId, reason) {
  const { data, error } = await supabaseAdmin.from('admin_trusted_devices')
    .delete()
    .eq('user_id', userId)
    .select('id');
  if (error) throw error;
  if (data?.length) {
    const { error: auditError } = await supabaseAdmin.from('audit_log').insert({
      actor_id: actorId,
      action: 'admin_devices_cleared',
      entity_type: 'admin_trusted_device',
      details: { count: data.length, reason },
    });
    if (auditError) throw auditError;
  }
  return data?.length || 0;
}
