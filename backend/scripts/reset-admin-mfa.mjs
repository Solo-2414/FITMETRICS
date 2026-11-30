import 'dotenv/config';
import { supabaseAdmin } from '../src/config/supabase.js';

const [email, ...args] = process.argv.slice(2);
if (!email || !args.includes('--yes')) {
  console.error('Refusing to reset MFA. Usage: npm run admin:reset-mfa -- <admin-email> --yes');
  process.exit(1);
}

const { data: profile, error: profileError } = await supabaseAdmin
  .from('profiles')
  .select('id, email, role')
  .ilike('email', email.trim())
  .maybeSingle();

if (profileError) {
  console.error('Unable to find the account.');
  process.exit(1);
}
if (!profile || profile.role !== 'admin') {
  console.error('No admin account found for that email.');
  process.exit(1);
}

const { data: factorData, error: listError } =
  await supabaseAdmin.auth.admin.mfa.listFactors({ userId: profile.id });
if (listError) {
  console.error('Unable to list MFA factors.');
  process.exit(1);
}

for (const factor of factorData?.factors || []) {
  const { error } = await supabaseAdmin.auth.admin.mfa.deleteFactor({
    id: factor.id,
    userId: profile.id,
  });
  if (error) {
    console.error('Unable to remove one or more MFA factors.');
    process.exit(1);
  }
}

const { error: auditError } = await supabaseAdmin.from('audit_log').insert({
  actor_id: profile.id,
  action: 'admin_mfa_reset',
  entity_type: 'auth_factor',
  details: { via: 'script' },
});
if (auditError) {
  console.error('MFA factors were removed, but the audit log entry failed.');
  process.exit(1);
}

console.log(`MFA factors reset for ${profile.email}.`);
