import { Router } from 'express';
import { supabaseAdmin } from '../config/supabase.js';
import { getGymSettings, maintenanceStatus } from '../services/maintenance.js';

const router = Router();

router.get('/public/status', async (_req, res, next) => {
  try {
    res.json(maintenanceStatus(await getGymSettings()));
  } catch (error) {
    next(error);
  }
});

router.get('/public/site-content', async (_req, res, next) => {
  try {
    const [settings, plans, coaches, promos] = await Promise.all([
      getGymSettings(),
      supabaseAdmin.from('membership_plans')
      .select('id, code, name, category, duration_days, price, student_price, description, perks, account_eligible')
      .eq('active', true)
      .order('duration_days'),
      supabaseAdmin.from('coaches')
      .select('id, display_name, role_title, availability, specialties, addon_amount, session_price')
      .eq('active', true)
      .order('display_name'),
      supabaseAdmin.from('promos')
      .select('id, code, name, discount_type, discount_value, valid_from, valid_until, applies_to_plan_id')
      .eq('active', true)
      .order('created_at', { ascending: false }),
    ]);
    if (plans.error) return next(plans.error);
    if (coaches.error) return next(coaches.error);
    if (promos.error) return next(promos.error);
    const now = Date.now();
    res.json({
      settings: {
      gym_name: settings?.gym_name || null,
      address: settings?.address || null,
      phone: settings?.phone || null,
      email: settings?.email || null,
      monday_saturday_open: settings?.monday_saturday_open || null,
      monday_saturday_close: settings?.monday_saturday_close || null,
      sunday_open: settings?.sunday_open || null,
      sunday_close: settings?.sunday_close || null,
      payment_modes: settings?.payment_modes || [],
      },
      plans: plans.data || [],
      coaches: coaches.data || [],
      promos: (promos.data || []).filter((promo) =>
        (!promo.valid_from || new Date(promo.valid_from).getTime() <= now)
        && (!promo.valid_until || new Date(promo.valid_until).getTime() > now)),
    });
  } catch (error) {
    next(error);
  }
});

export default router;
