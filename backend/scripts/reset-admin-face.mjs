import 'dotenv/config';
import { supabaseAdmin } from '../src/config/supabase.js';
import { ADMIN_FACE_BUCKET } from '../src/lib/adminFaceImages.js';

const [email, ...args] = process.argv.slice(2);
const allowedArgs = new Set(['--yes', '--attempts-only']);
if (!email || !args.includes('--yes') || args.some((arg) => !allowedArgs.has(arg))
  || args.filter((arg) => arg === '--yes').length !== 1
  || args.filter((arg) => arg === '--attempts-only').length > 1) {
  console.error('Refusing to reset admin face state. Usage: npm run admin:reset-face -- <admin-email> --yes [--attempts-only]');
  process.exit(1);
}

const attemptsOnly = args.includes('--attempts-only');
class AdminFaceResetError extends Error {}

const ensureNoError = (error, message) => {
  if (error) throw new AdminFaceResetError(message);
};

try {
  const { data: profile, error: profileError } = await supabaseAdmin
    .from('profiles')
    .select('id, email, role')
    .eq('email', email.trim().toLowerCase())
    .maybeSingle();

  ensureNoError(profileError, 'Unable to find the account.');
  if (!profile || profile.role !== 'admin') {
    console.error('No admin account found for that email.');
    process.exit(1);
  }

  const deleteRows = async (table) => {
    const { error } = await supabaseAdmin.from(table).delete().eq('user_id', profile.id);
    ensureNoError(error, `Unable to clear admin face ${table} rows.`);
  };

  const listObjects = async (storage, path) => {
    const entries = [];
    for (let offset = 0; ; offset += 100) {
      const { data, error } = await storage.list(path, { limit: 100, offset });
      ensureNoError(error, 'Unable to list admin face reference objects.');
      entries.push(...(data || []));
      if (!data || data.length < 100) break;
    }

    const objects = [];
    for (const entry of entries) {
      if (entry.id) {
        objects.push(`${path}/${entry.name}`);
      } else {
        objects.push(...await listObjects(storage, `${path}/${entry.name}`));
      }
    }
    return objects;
  };

  if (attemptsOnly) {
    await deleteRows('admin_face_attempts');
  } else {
    const storage = supabaseAdmin.storage.from(ADMIN_FACE_BUCKET);
    const objects = await listObjects(storage, profile.id);
    for (let offset = 0; offset < objects.length; offset += 100) {
      const { error } = await storage.remove(objects.slice(offset, offset + 100));
      ensureNoError(error, 'Unable to remove admin face reference objects.');
    }
    await deleteRows('admin_trusted_devices');
    await deleteRows('admin_stepup_grants');
    await deleteRows('admin_stepup_codes');
    await deleteRows('admin_face_attempts');
    await deleteRows('admin_face_enrollments');
  }

  const { error: auditError } = await supabaseAdmin.from('audit_log').insert({
    actor_id: profile.id,
    action: 'admin_face_reset',
    entity_type: 'admin_face_enrollment',
    entity_id: profile.id,
    details: { via: 'script', scope: attemptsOnly ? 'attempts_only' : 'full_reset' },
  });
  ensureNoError(auditError, 'Admin face state was reset, but the audit log entry failed.');
  console.log(attemptsOnly
    ? `Admin face attempt history cleared for ${profile.email}.`
    : `Admin face state reset for ${profile.email}.`);
} catch (error) {
  console.error(error instanceof AdminFaceResetError
    ? error.message
    : 'Unable to reset admin face state. Provider details were not printed.');
  process.exit(1);
}
