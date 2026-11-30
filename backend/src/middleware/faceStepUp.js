import { supabaseAdmin } from '../config/supabase.js';
import { grantIsValid } from '../lib/adminFaceDecision.js';

export async function requireFaceStepUp(req, res, next) {
  try {
    if (process.env.ADMIN_FACE_STEPUP_ENFORCED === 'false') return next();
    const userId = req.user?.id;
    const sessionId = req.auth?.sessionId;
    if (!userId || req.profile?.role !== 'admin') {
      return res.status(403).json({ error: 'You do not have permission to do this.' });
    }

    const { data: enrollment, error: enrollmentError } = await supabaseAdmin
      .from('admin_face_enrollments')
      .select('user_id')
      .eq('user_id', userId)
      .maybeSingle();
    if (enrollmentError) return next(enrollmentError);
    if (!enrollment) return next();

    if (typeof sessionId === 'string' && sessionId.length > 0) {
      const { data: grants, error: grantError } = await supabaseAdmin
        .from('admin_stepup_grants')
        .select('user_id, session_id, expires_at')
        .eq('user_id', userId)
        .eq('session_id', sessionId)
        .gt('expires_at', new Date().toISOString())
        .order('expires_at', { ascending: false })
        .limit(1);
      if (grantError) return next(grantError);
      if (grantIsValid(grants?.[0], userId, sessionId)) return next();
    }

    return res.status(403).json({
      code: 'STEPUP_REQUIRED',
      error: 'Confirm it’s you to continue.',
    });
  } catch (error) {
    return next(error);
  }
}
