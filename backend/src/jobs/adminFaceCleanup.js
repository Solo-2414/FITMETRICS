import { supabaseAdmin } from '../config/supabase.js';
import { ADMIN_FACE_BUCKET } from '../lib/adminFaceImages.js';
import { getAdminFaceRetentionDays, isAdminFaceRetentionExpired } from '../lib/adminFaceRetention.js';
import { removeAdminTrustedDevices } from '../services/adminDeviceTrust.js';

const ATTEMPT_RETENTION_DAYS = 30;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const removeReference = async (enrollment, audit = {}) => {
  if (enrollment.reference_image_path) {
    const { error } = await supabaseAdmin.storage.from(ADMIN_FACE_BUCKET)
      .remove([enrollment.reference_image_path]);
    if (error) throw error;
  }
  await removeAdminTrustedDevices(enrollment.user_id, null, 'face_enrollment_cleanup');
  const { error: enrollmentError } = await supabaseAdmin.from('admin_face_enrollments')
    .delete().eq('user_id', enrollment.user_id);
  if (enrollmentError) throw enrollmentError;

  const { error: grantError } = await supabaseAdmin.from('admin_stepup_grants')
    .delete().eq('user_id', enrollment.user_id);
  if (grantError) throw grantError;
  const { error: codeError } = await supabaseAdmin.from('admin_stepup_codes')
    .delete().eq('user_id', enrollment.user_id);
  if (codeError) throw codeError;
  const { error: auditError } = await supabaseAdmin.from('audit_log').insert({
    actor_id: null,
    action: audit.action || 'admin_face_removed',
    entity_type: 'admin_face_enrollment',
    entity_id: enrollment.user_id,
    details: audit.details || { reason_codes: [] },
  });
  if (auditError) throw auditError;
};

const listStorageEntries = async (path) => {
  const entries = [];
  for (let offset = 0; ; offset += 100) {
    const { data, error } = await supabaseAdmin.storage.from(ADMIN_FACE_BUCKET)
      .list(path, { limit: 100, offset });
    if (error) throw error;
    entries.push(...(data || []));
    if (!data || data.length < 100) return entries;
  }
};

const removeOrphanedReferences = async (enrollments) => {
  const storage = supabaseAdmin.storage.from(ADMIN_FACE_BUCKET);
  const folders = [];
  for (let offset = 0; ; offset += 100) {
    const { data, error } = await storage.list('', { limit: 100, offset });
    if (error) throw error;
    folders.push(...(data || []).filter((entry) => !entry.id && UUID_PATTERN.test(entry.name)).map((entry) => entry.name));
    if (!data || data.length < 100) break;
  }
  if (!folders.length) return 0;

  const { data: profiles, error: profileError } = await supabaseAdmin.from('profiles')
    .select('id, role, status')
    .in('id', folders);
  if (profileError) throw profileError;
  const activeAdmins = new Set((profiles || [])
    .filter((profile) => profile.role === 'admin' && profile.status === 'active')
    .map((profile) => profile.id));
  const referenced = new Map((enrollments || []).map((entry) => [entry.user_id, entry.reference_image_path]));
  let removed = 0;

  for (const userId of folders) {
    const files = await listStorageEntries(userId);
    const shouldRemoveAll = !activeAdmins.has(userId);
    const paths = files
      .filter((file) => file.id && (shouldRemoveAll || `${userId}/${file.name}` !== referenced.get(userId)))
      .map((file) => `${userId}/${file.name}`);
    if (!paths.length) continue;
    const { error } = await storage.remove(paths);
    if (error) throw error;
    removed += paths.length;
    if (shouldRemoveAll) {
      await removeAdminTrustedDevices(userId, null, 'face_enrollment_cleanup');
      const { error: enrollmentError } = await supabaseAdmin.from('admin_face_enrollments')
        .delete().eq('user_id', userId);
      if (enrollmentError) throw enrollmentError;
      const { error: grantError } = await supabaseAdmin.from('admin_stepup_grants')
        .delete().eq('user_id', userId);
      if (grantError) throw grantError;
      const { error: codeError } = await supabaseAdmin.from('admin_stepup_codes')
        .delete().eq('user_id', userId);
      if (codeError) throw codeError;
      const { error: auditError } = await supabaseAdmin.from('audit_log').insert({
        actor_id: null,
        action: 'admin_face_removed',
        entity_type: 'admin_face_enrollment',
        entity_id: userId,
        details: { reason_codes: [] },
      });
      if (auditError) throw auditError;
    }
  }
  return removed;
};

export async function runAdminFaceCleanup(now = new Date()) {
  const nowIso = now.toISOString();
  const retentionDays = getAdminFaceRetentionDays();
  const oldAttempts = new Date(now.getTime() - ATTEMPT_RETENTION_DAYS * 86_400_000).toISOString();
  const [expiredGrants, expiredCodes, attempts] = await Promise.all([
    supabaseAdmin.from('admin_stepup_grants').delete({ count: 'exact' }).lte('expires_at', nowIso),
    supabaseAdmin.from('admin_stepup_codes').delete({ count: 'exact' }).or(`expires_at.lte.${nowIso},used_at.not.is.null`),
    supabaseAdmin.from('admin_face_attempts').delete({ count: 'exact' }).lt('created_at', oldAttempts),
  ]);
  if (expiredGrants.error) throw expiredGrants.error;
  if (expiredCodes.error) throw expiredCodes.error;
  if (attempts.error) throw attempts.error;

  const { data: enrollments, error: enrollmentError } = await supabaseAdmin
    .from('admin_face_enrollments')
    .select('user_id, reference_image_path, enrolled_at');
  if (enrollmentError) throw enrollmentError;
  const enrollmentRows = enrollments || [];
  let activeAdmins = new Set();
  if (enrollmentRows.length) {
    const { data: profiles, error: profileError } = await supabaseAdmin.from('profiles')
      .select('id, role, status')
      .in('id', enrollmentRows.map((entry) => entry.user_id));
    if (profileError) throw profileError;
    activeAdmins = new Set((profiles || [])
      .filter((profile) => profile.role === 'admin' && profile.status === 'active')
      .map((profile) => profile.id));
  }
  const inactive = enrollmentRows.filter((entry) => !activeAdmins.has(entry.user_id));
  for (const enrollment of inactive) await removeReference(enrollment);
  const expired = enrollmentRows.filter((entry) => (
    activeAdmins.has(entry.user_id)
    && isAdminFaceRetentionExpired(entry.enrolled_at, now, retentionDays)
  ));
  for (const enrollment of expired) {
    await removeReference(enrollment, {
      action: 'admin_face_retention_deleted',
      details: { retention_days: retentionDays },
    });
  }
  const referencesRemoved = await removeOrphanedReferences(enrollmentRows);

  return {
    grants: expiredGrants.count || 0,
    codes: expiredCodes.count || 0,
    attempts: attempts.count || 0,
    references: inactive.length + expired.length + referencesRemoved,
  };
}
