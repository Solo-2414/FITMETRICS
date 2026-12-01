import { supabaseAdmin } from '../config/supabase.js';

export async function latestGrant(userId, sessionId) {
  if (typeof sessionId !== 'string' || !sessionId) return null;
  const { data, error } = await supabaseAdmin.from('admin_stepup_grants')
    .select('id, user_id, session_id, method, expires_at')
    .eq('user_id', userId)
    .eq('session_id', sessionId)
    .gt('expires_at', new Date().toISOString())
    .order('expires_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data;
}
