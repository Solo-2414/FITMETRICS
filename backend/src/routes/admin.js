import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { createRequire } from 'node:module';
import { supabaseAdmin } from '../config/supabase.js';
import { notifyStaff } from '../services/notify.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { enqueueEmail } from '../services/emailQueue.js';
import { dayStart, nextDayStart } from '../utils/time.js';
import { addDays, manilaDateString, manilaHour, rangeFromDates } from '../lib/time.js';
import { clearSettingsCache, getGymSettings } from '../services/maintenance.js';
import { fanoutAnnouncement } from '../services/announcements.js';
import { sendEmail } from '../services/mailer.js';
import { getOpenMemberAttendanceCount } from '../services/attendance.js';
import { buildReportCsv, buildReportPdf, buildReportXlsx, formatPeriod, reportFileName } from '../lib/reports/index.js';
import { buildSelectiveReportSpec, SELECTIVE_REPORT_SECTIONS } from '../lib/reports/selectiveReport.js';
import { getActiveMemberCount, getMembershipState, getQueuedMemberIds } from '../services/membershipState.js';

const router = Router();
router.use('/admin', requireAuth, requireRole('admin'));
const backupLimiter = rateLimit({ windowMs: 60 * 60_000, limit: 3, message: { error: 'Export limit reached. Try again later.' } });
const PAYMENT_MODES = ['cash', 'qrph'];
class SettingsValidationError extends Error {}
const UUID_PATTERN = /^[0-9a-f-]{36}$/i;
const TIME_RE = /^\d{2}:\d{2}(?::\d{2})?$/;
const timeValue = (value) => {
  if (!TIME_RE.test(String(value || ''))) return null;
  const [hours, minutes, seconds = 0] = String(value).split(':').map(Number);
  return hours < 24 && minutes < 60 && seconds < 60 ? hours * 60 + minutes : null;
};

router.get('/admin/walk-ins/export.csv', async (req, res, next) => {
  try {
    const { data, error } = await supabaseAdmin.from('walk_in_customers').select('customer_code, full_name, phone_normalized, email_normalized, visit_count, last_visit_at').order('last_visit_at', { ascending: false });
    if (error) return next(error);
    const escape = (value) => `"${String(value ?? '').replaceAll('"', '""')}"`;
    const csv = ['customer_code,full_name,phone,email,visits,last_visit_at', ...(data || []).map((row) => [row.customer_code, row.full_name, row.phone_normalized, row.email_normalized, row.visit_count, row.last_visit_at].map(escape).join(','))].join('\r\n');
    await supabaseAdmin.from('audit_log').insert({ actor_id: req.user.id, action: 'walkin_customers_exported', entity_type: 'walk_in_customer', details: { format: 'csv' } });
    res.type('text/csv').set('Content-Disposition', 'attachment; filename="walk-in-customers.csv"').send(csv);
  } catch (error) { next(error); }
});

router.get('/admin/walk-ins', async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit || 25)));
    let query = supabaseAdmin.from('walk_in_customers').select('*', { count: 'exact' }).order('last_visit_at', { ascending: false });
    if (req.query.search) {
      const search = String(req.query.search).replace(/[%,()]/g, '');
      query = query.or(`full_name.ilike.%${search}%,phone_normalized.ilike.%${search}%,email_normalized.ilike.%${search}%,customer_code.ilike.%${search}%`);
    }
    const { data, count, error } = await query.range((page - 1) * limit, page * limit - 1);
    if (error) return next(error);
    const revenue = await supabaseAdmin.from('payments').select('amount, walk_in_visit_id').eq('status', 'paid').not('walk_in_visit_id', 'is', null);
    if (revenue.error) return next(revenue.error);
    res.json({ rows: data || [], total: count || 0, page, limit, revenue: (revenue.data || []).reduce((sum, row) => sum + Number(row.amount || 0), 0) });
  } catch (error) { next(error); }
});

router.get('/admin/walk-ins/:id', async (req, res, next) => {
  try {
    const customer = await supabaseAdmin.from('walk_in_customers').select('*').eq('id', req.params.id).single();
    if (customer.error) return next(customer.error);
    const visits = await supabaseAdmin.from('walk_in_visits').select('*, membership_plans(name), payments!payments_walk_in_visit_id_fkey(amount, method, receipt_number, received_by, paid_at)').eq('customer_id', req.params.id).order('created_at', { ascending: false });
    if (visits.error) return next(visits.error);
    res.json({ customer: customer.data, visits: visits.data || [] });
  } catch (error) { next(error); }
});

const validateSettings = (body, current = {}) => {
  const allowed = ['gym_name', 'address', 'phone', 'email', 'monday_saturday_open', 'monday_saturday_close', 'sunday_open', 'sunday_close', 'expiry_reminder_days', 'notifications', 'maintenance_enabled', 'maintenance_message', 'payment_modes', 'allow_member_registrations', 'show_live_capacity', 'maintenance_starts_at', 'business_legal_name', 'business_address', 'business_tin', 'vat_status', 'receipt_series_prefix', 'bir_permit_note', 'receipt_footer_note', 'support_email', 'support_phone', 'churn_reminder_message'];
  const updates = Object.fromEntries(allowed.filter((key) => Object.hasOwn(body || {}, key)).map((key) => [key, body[key]]));
  if (Object.hasOwn(updates, 'gym_name') && (typeof updates.gym_name !== 'string' || updates.gym_name.trim().length < 1 || updates.gym_name.length > 100)) throw new SettingsValidationError('Gym name must be 1-100 characters.');
  if (Object.hasOwn(updates, 'email') && updates.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(updates.email)) throw new SettingsValidationError('Contact email must be valid or empty.');
  if (Object.hasOwn(updates, 'phone') && (typeof updates.phone !== 'string' || updates.phone.length > 30)) throw new SettingsValidationError('Contact phone must be at most 30 characters.');
  for (const [label, pair] of [['Monday to Saturday', ['monday_saturday_open', 'monday_saturday_close']], ['Sunday', ['sunday_open', 'sunday_close']]]) {
    if (pair.some((key) => Object.hasOwn(updates, key))) {
      const opening = updates[pair[0]] ?? current[pair[0]];
      const closing = updates[pair[1]] ?? current[pair[1]];
      const openingMinutes = timeValue(opening);
      const closingMinutes = timeValue(closing);
      if (openingMinutes === null || closingMinutes === null) throw new SettingsValidationError(`${label}: enter opening and closing times in a valid time format.`);
      if (closingMinutes <= openingMinutes) throw new SettingsValidationError(`${label}: closing time must be later than opening time.`);
    }
  }
  if (Object.hasOwn(updates, 'expiry_reminder_days') && (!Number.isInteger(updates.expiry_reminder_days) || updates.expiry_reminder_days < 1 || updates.expiry_reminder_days > 30)) throw new SettingsValidationError('Expiration reminder days must be an integer from 1 to 30.');
  if (Object.hasOwn(updates, 'payment_modes') && (!Array.isArray(updates.payment_modes) || !updates.payment_modes.every((mode) => PAYMENT_MODES.includes(mode)) || updates.payment_modes.length === 0)) throw new SettingsValidationError('Select at least one valid payment mode.');
  if (Object.hasOwn(updates, 'vat_status') && !['vat', 'non_vat', 'unregistered'].includes(updates.vat_status)) throw new SettingsValidationError('VAT status is invalid.');
  for (const key of ['business_legal_name', 'business_address', 'business_tin', 'receipt_series_prefix', 'bir_permit_note', 'receipt_footer_note', 'support_email', 'support_phone']) {
    if (Object.hasOwn(updates, key) && typeof updates[key] !== 'string') throw new SettingsValidationError(`${key} must be text.`);
  }
  for (const key of ['maintenance_enabled', 'allow_member_registrations', 'show_live_capacity']) if (Object.hasOwn(updates, key) && typeof updates[key] !== 'boolean') throw new SettingsValidationError(`${key} must be a boolean.`);
  if (Object.hasOwn(updates, 'maintenance_message') && (typeof updates.maintenance_message !== 'string' || updates.maintenance_message.length > 300)) throw new SettingsValidationError('Maintenance message must be at most 300 characters.');
  if (Object.hasOwn(updates, 'churn_reminder_message') && (typeof updates.churn_reminder_message !== 'string' || updates.churn_reminder_message.trim().length < 1 || updates.churn_reminder_message.length > 500)) throw new SettingsValidationError('Churn reminder message must be 1-500 characters.');
  if (Object.hasOwn(updates, 'maintenance_starts_at') && updates.maintenance_starts_at !== null && Number.isNaN(Date.parse(updates.maintenance_starts_at))) throw new SettingsValidationError('Maintenance start time must be a valid date.');
  return updates;
};
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buffer) => buffer.reduce((crc, byte) => crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8), 0xffffffff) ^ 0xffffffff;
const csv = (rows) => {
  const keys = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  const clean = (value) => {
    const text = value === null || value === undefined ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value);
    return /^[=+\-@]/.test(text) ? `'${text}` : text;
  };
  const quote = (value) => `"${clean(value).replaceAll('"', '""')}"`;
  return `\uFEFF${keys.map(quote).join(',')}\n${rows.map((row) => keys.map((key) => quote(row[key])).join(',')).join('\n')}\n`;
};
const zip = (files) => {
  const locals = [], centrals = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const nameBuffer = Buffer.from(name);
    const data = Buffer.from(content, 'utf8');
    const crc = crc32(data);
    const local = Buffer.alloc(30 + nameBuffer.length);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8); local.writeUInt16LE(0, 10); local.writeUInt16LE(0, 12); local.writeUInt32LE(crc >>> 0, 14);
    local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(nameBuffer.length, 26); nameBuffer.copy(local, 30);
    locals.push(Buffer.concat([local, data]));
    const central = Buffer.alloc(46 + nameBuffer.length);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0, 8);
    central.writeUInt16LE(0, 10); central.writeUInt16LE(0, 12); central.writeUInt16LE(0, 14); central.writeUInt32LE(crc >>> 0, 16);
    central.writeUInt32LE(data.length, 20); central.writeUInt32LE(data.length, 24); central.writeUInt16LE(nameBuffer.length, 28); nameBuffer.copy(central, 46);
    central.writeUInt32LE(offset, 42); centrals.push(central); offset += local.length + data.length;
  }
  const centralData = Buffer.concat(centrals);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(centrals.length, 8); end.writeUInt16LE(centrals.length, 10);
  end.writeUInt32LE(centralData.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralData, end]);
};

const today = (value = new Date()) => manilaDateString(value);
const dateOr = (value, fallback) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || '')) ? value : fallback;
const range = (query) => {
  const end = dateOr(query.end, today());
  const start = dateOr(query.start, new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10));
  return { start, end };
};
const reportTypes = new Set(['sales', 'collections', 'attendance', 'members']);
const COACH_AMOUNT_PATTERN = /^\d{1,10}(?:\.\d{1,2})?$/;

const parseCoachAmount = (value) => {
  if (!['string', 'number'].includes(typeof value) || !COACH_AMOUNT_PATTERN.test(String(value).trim())) return null;
  const amount = Number(value);
  return Number.isFinite(amount) && amount >= 0 ? amount : null;
};

const parseCoachUrl = (value) => {
  if (value === undefined || value === null || value === '') return { valid: true, value: null };
  if (typeof value !== 'string' || value.trim().length > 2048) return { valid: false };
  try {
    const url = new URL(value.trim());
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return { valid: false };
    return { valid: true, value: url.toString() };
  } catch {
    return { valid: false };
  }
};

const auditCoachChange = async (actorId, action, coach, details) => {
  const { error } = await supabaseAdmin.from('audit_log').insert({
    actor_id: actorId,
    action,
    entity_type: 'coach',
    entity_id: coach.id,
    details,
  });
  if (error) throw error;
};
const PROMO_FIELDS = ['code', 'name', 'discount_type', 'discount_value', 'valid_from', 'valid_until', 'usage_limit', 'active', 'applies_to_plan_id'];
const parsePromoUpdates = (body, current = {}, { partial = false } = {}) => {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new SettingsValidationError('Enter valid promo details.');
  if (Object.keys(body).some((key) => !PROMO_FIELDS.includes(key))) throw new SettingsValidationError('Promo contains unsupported fields.');
  const updates = Object.fromEntries(PROMO_FIELDS.filter((key) => Object.hasOwn(body, key)).map((key) => [key, body[key]]));
  if (!partial && ['code', 'name', 'discount_type', 'discount_value'].some((key) => !Object.hasOwn(updates, key))) {
    throw new SettingsValidationError('Promo code, name, discount type, and discount value are required.');
  }
  if (!Object.keys(updates).length) throw new SettingsValidationError('Choose at least one promo field to update.');
  if (Object.hasOwn(updates, 'code')) {
    if (typeof updates.code !== 'string' || !/^[A-Z0-9_-]{2,40}$/i.test(updates.code.trim())) throw new SettingsValidationError('Promo codes must use 2-40 letters, numbers, dashes, or underscores.');
    updates.code = updates.code.trim().toUpperCase();
  }
  if (Object.hasOwn(updates, 'name')) {
    if (typeof updates.name !== 'string' || !updates.name.trim() || updates.name.trim().length > 120) throw new SettingsValidationError('Promo name must be 1-120 characters.');
    updates.name = updates.name.trim();
  }
  if (Object.hasOwn(updates, 'discount_type') && !['percent', 'fixed'].includes(updates.discount_type)) {
    throw new SettingsValidationError('Promo discount type must be percent or fixed.');
  }
  if (Object.hasOwn(updates, 'discount_value')) {
    const raw = updates.discount_value;
    if (!['string', 'number'].includes(typeof raw) || !/^\d{1,10}(?:\.\d{1,2})?$/.test(String(raw).trim())) {
      throw new SettingsValidationError('Promo discount must be a non-negative amount with at most two decimal places.');
    }
    updates.discount_value = Number(raw);
  }
  const discountType = updates.discount_type ?? current.discount_type;
  const discountValue = updates.discount_value ?? current.discount_value;
  if (discountType === 'percent' && Number(discountValue) > 100) throw new SettingsValidationError('Percentage discounts cannot exceed 100%.');
  for (const key of ['valid_from', 'valid_until']) {
    if (!Object.hasOwn(updates, key)) continue;
    if (updates[key] === '' || updates[key] === null) updates[key] = null;
    else if (typeof updates[key] !== 'string' || Number.isNaN(Date.parse(updates[key]))) throw new SettingsValidationError('Promo validity dates must be valid timestamps.');
  }
  const validFrom = Object.hasOwn(updates, 'valid_from') ? updates.valid_from : current.valid_from;
  const validUntil = Object.hasOwn(updates, 'valid_until') ? updates.valid_until : current.valid_until;
  if (validFrom && validUntil && Date.parse(validUntil) <= Date.parse(validFrom)) {
    throw new SettingsValidationError('Promo end time must be later than its start time.');
  }
  if (Object.hasOwn(updates, 'usage_limit')) {
    const value = updates.usage_limit;
    if (value === '' || value === null) updates.usage_limit = null;
    else if (!Number.isInteger(Number(value)) || Number(value) < 1) throw new SettingsValidationError('Promo usage limit must be a positive whole number or empty.');
    else updates.usage_limit = Number(value);
  }
  if (Object.hasOwn(updates, 'active') && typeof updates.active !== 'boolean') throw new SettingsValidationError('Promo active status must be true or false.');
  if (Object.hasOwn(updates, 'applies_to_plan_id')
    && updates.applies_to_plan_id !== null
    && (typeof updates.applies_to_plan_id !== 'string' || !UUID_PATTERN.test(updates.applies_to_plan_id))) {
    throw new SettingsValidationError('Select a valid membership plan for this promo.');
  }
  return updates;
};
const auditPromoChange = async (actorId, action, promoId, details) => {
  const { error } = await supabaseAdmin.from('audit_log').insert({
    actor_id: actorId,
    action,
    entity_type: 'promo',
    entity_id: promoId,
    details,
  });
  if (error) throw error;
};
const reportShifts = new Set(['all', 'morning', 'evening']);
const reportTypeNames = {
  sales: 'Monthly Sales Summary',
  collections: 'Daily Cash & QRPh Collection Log',
  attendance: 'Member Attendance Summary',
  members: 'Expired & Inactive Members List',
};
const reportShiftMatches = (value, shift) => {
  if (!shift || shift === 'all') return true;
  const hour = manilaHour(value);
  return shift === 'morning' ? hour >= 6 && hour < 14 : hour >= 14 && hour < 22;
};
const fetchAllRows = async (buildQuery) => {
  const rows = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await buildQuery().range(offset, offset + 999);
    if (error) throw error;
    rows.push(...(data || []));
    if ((data || []).length < 1000) return rows;
  }
};
const reportFilters = (query) => {
  const { start, end } = range(query);
  const plan = query.plan && query.plan !== 'all' ? String(query.plan) : 'all';
  const shift = String(query.shift || 'all');
  if (!reportTypes.has(String(query.type))) throw new Error('Invalid report type.');
  if (!['csv', 'xlsx', 'pdf'].includes(String(query.format))) throw new Error('Invalid report format.');
  if (!reportShifts.has(shift)) throw new Error('Invalid report shift.');
  if (plan !== 'all' && plan !== 'walk-ins' && !UUID_PATTERN.test(plan)) throw new Error('Invalid report plan.');
  return { start, end, plan, shift };
};
const reportRows = async ({ type, start, end, plan, shift }) => {
  const { from, to } = rangeFromDates(start, addDays(end, 1));
  if (type === 'sales' || type === 'collections') {
    const data = await fetchAllRows(() => supabaseAdmin
      .from('payments')
      .select('id, amount, gross_amount, discount, method, status, reference_number, receipt_number, provider, provider_payment_id, paid_at, created_at, plan_id, membership_id, walk_in_visit_id, memberships(plan_id, membership_plans(name)), walk_in_visits!payments_walk_in_visit_id_fkey(plan_id, membership_plans(name))')
      .gte('created_at', from)
      .lt('created_at', to)
      .order('created_at', { ascending: true })
      .order('id', { ascending: true }));
    const filtered = data.filter((payment) => {
      const timestamp = payment.paid_at || payment.created_at;
      const linkedPlan = payment.plan_id || payment.memberships?.plan_id || payment.walk_in_visits?.plan_id || null;
      return reportShiftMatches(timestamp, shift)
        && (plan === 'all' || (plan === 'walk-ins' ? !linkedPlan : linkedPlan === plan));
    });
    if (type === 'collections') {
      const grouped = new Map();
      for (const payment of filtered) {
        const key = `${manilaDateString(payment.paid_at || payment.created_at)}|${payment.method}`;
        const current = grouped.get(key) || { date: key.split('|')[0], method: payment.method, transactions: 0, paid_amount: 0, voided_amount: 0, refunded_amount: 0 };
        current.transactions += 1;
        if (payment.status === 'paid') current.paid_amount += Number(payment.amount || 0);
        if (payment.status === 'voided') current.voided_amount += Number(payment.amount || 0);
        if (payment.status === 'refunded') current.refunded_amount += Number(payment.amount || 0);
        grouped.set(key, current);
      }
      return [...grouped.values()];
    }
    return filtered.map((payment) => ({
      date: manilaDateString(payment.paid_at || payment.created_at),
      receipt_number: payment.receipt_number,
      plan: payment.memberships?.membership_plans?.name || payment.walk_in_visits?.membership_plans?.name || 'Walk-in',
      method: payment.method,
      status: payment.status,
      gross_amount: Number(payment.gross_amount ?? payment.amount ?? 0),
      discount: Number(payment.discount || 0),
      net_amount: Number(payment.amount || 0),
      reference_number: payment.reference_number || '',
      provider: payment.provider || '',
      provider_payment_id: payment.provider_payment_id || '',
    }));
  }
  if (type === 'attendance') {
    const data = await fetchAllRows(() => supabaseAdmin
      .from('attendance')
      .select('id, check_in_at, check_out_at, method, status, member_id, memberships(membership_plans(name)), walk_in_visits(guest_name, membership_plans(name))')
      .gte('check_in_at', from)
      .lt('check_in_at', to)
      .order('check_in_at', { ascending: true })
      .order('id', { ascending: true }));
    const memberIds = [...new Set(data.map((row) => row.member_id).filter(Boolean))];
    const profiles = memberIds.length
      ? await fetchAllRows(() => supabaseAdmin.from('profiles').select('id, full_name, phone, email').in('id', memberIds).order('id', { ascending: true }))
      : [];
    const names = new Map(profiles.map((profile) => [profile.id, profile]));
    return data.filter((row) => row.status !== 'cancelled' && reportShiftMatches(row.check_in_at, shift)).map((row) => ({
      date: manilaDateString(row.check_in_at),
      member: names.get(row.member_id)?.full_name || row.walk_in_visits?.guest_name || 'Walk-in Guest',
      plan: row.memberships?.membership_plans?.name || row.walk_in_visits?.membership_plans?.name || 'Walk-in',
      check_in: row.check_in_at,
      check_out: row.check_out_at || '',
      method: row.method,
      duration_hours: row.check_out_at ? ((new Date(row.check_out_at) - new Date(row.check_in_at)) / 3600000).toFixed(2) : '',
    }));
  }
  const profiles = await fetchAllRows(() => supabaseAdmin.from('profiles').select('id, full_name, phone, email').eq('role', 'member').order('full_name').order('id', { ascending: true }));
  const ids = profiles.map((profile) => profile.id);
  const membershipStates = await getMembershipState(ids);
  const visits = ids.length
    ? await fetchAllRows(() => supabaseAdmin.from('attendance').select('member_id, check_in_at, id').in('member_id', ids).neq('status', 'cancelled').order('check_in_at', { ascending: false }).order('id', { ascending: false }))
    : [];
  const latestVisit = new Map();
  for (const visit of visits) if (!latestVisit.has(visit.member_id)) latestVisit.set(visit.member_id, visit.check_in_at);
  const todayDate = new Date(`${today()}T00:00:00+08:00`);
  return profiles.map((profile) => {
    const membership = membershipStates.get(profile.id)?.current || null;
    const lastVisit = latestVisit.get(profile.id) || null;
    const expiry = membership?.end_date || null;
    const expiryDate = expiry ? new Date(`${expiry}T00:00:00+08:00`) : null;
    const daysInactive = lastVisit ? Math.max(0, Math.floor((todayDate - new Date(lastVisit)) / 86400000)) : null;
    return { member: profile.full_name || 'Unnamed member', plan_id: membership?.plan_id || null, plan: membership?.membership_plans?.name || 'No active plan', expiry_date: expiry || '', phone: profile.phone || '', email: profile.email || '', last_visit: lastVisit ? manilaDateString(lastVisit) : '', days_inactive: daysInactive ?? '' };
  }).filter((row) => (plan === 'all' || (plan !== 'walk-ins' && row.plan_id === plan) || (plan === 'walk-ins' && !row.plan_id))
    && (row.expiry_date && new Date(`${row.expiry_date}T00:00:00+08:00`) < todayDate || row.days_inactive === '' || Number(row.days_inactive) >= 30));
};
const reportDownloadMetrics = (type, rows, sections = []) => {
  if (type === 'sales') {
    const paidRows = rows.filter((row) => row.status === 'paid');
    return {
      amount: paidRows.reduce((sum, row) => sum + Number(row.net_amount || 0), 0),
      record_count: paidRows.length,
    };
  }
  if (type === 'collections') {
    return {
      amount: rows.reduce((sum, row) => sum + Number(row.paid_amount || 0), 0),
      record_count: rows.reduce((sum, row) => sum + Number(row.transactions || 0), 0),
    };
  }
  if (type === 'selective') {
    return {
      amount: sections.some((section) => section === 'sales' || section === 'membership')
        ? Number(rows.revenue?.total || 0)
        : null,
      record_count: sections.length * 3,
    };
  }
  return { amount: null, record_count: rows.length };
};
const methodNames = { cash: 'Cash', gcash: 'QRPh', maya: 'QRPh', qrph: 'QRPh', bank_transfer: 'Bank transfer', other: 'Other' };
const attendanceMethodNames = { manual: 'Front desk', qr: 'QR', self: 'Member self' };
const buildReportSpec = ({ type, rows, start, end, gymName, generatedBy }) => {
  const base = { gymName, title: reportTypeNames[type], period: formatPeriod(start, end), generatedBy, generatedAt: new Date() };
  if (type === 'sales') {
    const grouped = new Map();
    for (const row of rows) {
      const current = grouped.get(row.plan) || { plan: row.plan, sold: 0, gross: 0, discount: 0, net: 0 };
      if (row.status === 'paid') {
        current.sold += 1;
        current.gross += row.gross_amount;
        current.discount += row.discount;
        current.net += row.net_amount;
      }
      grouped.set(row.plan, current);
    }
    const salesRows = [...grouped.values()];
    const net = salesRows.reduce((sum, row) => sum + row.net, 0);
    return {
      ...base,
      summary: [
        { label: 'Net revenue', value: net, type: 'money' },
        { label: 'Memberships sold', value: salesRows.reduce((sum, row) => sum + row.sold, 0), type: 'int' },
        { label: 'Discounts given', value: salesRows.reduce((sum, row) => sum + row.discount, 0), type: 'money' },
      ],
      columns: [
        { key: 'plan', label: 'Plan' }, { key: 'sold', label: 'Sold', type: 'int' },
        { key: 'gross', label: 'Gross', type: 'money' }, { key: 'discount', label: 'Discounts', type: 'money' },
        { key: 'net', label: 'Net', type: 'money' }, { key: 'share', label: 'Share', type: 'percent' },
      ],
      rows: salesRows.map((row) => ({ ...row, share: net ? row.net / net : 0 })),
      totals: { label: 'Total', values: { sold: salesRows.reduce((sum, row) => sum + row.sold, 0), gross: salesRows.reduce((sum, row) => sum + row.gross, 0), discount: salesRows.reduce((sum, row) => sum + row.discount, 0), net, share: 1 } },
    };
  }
  if (type === 'collections') {
    return {
      ...base,
      summary: [
        { label: 'Total collected', value: rows.reduce((sum, row) => sum + row.paid_amount, 0), type: 'money' },
        { label: 'Cash', value: rows.filter((row) => row.method === 'cash').reduce((sum, row) => sum + row.paid_amount, 0), type: 'money' },
        { label: 'Online', value: rows.filter((row) => ['gcash', 'maya', 'bank_transfer'].includes(row.method)).reduce((sum, row) => sum + row.paid_amount, 0), type: 'money' },
        { label: 'Transactions', value: rows.reduce((sum, row) => sum + row.transactions, 0), type: 'int' },
      ],
      columns: [
        { key: 'date', label: 'Date', type: 'date' }, { key: 'method', label: 'Method' },
        { key: 'transactions', label: 'Transactions', type: 'int' }, { key: 'paid_amount', label: 'Paid', type: 'money' },
        { key: 'voided_amount', label: 'Voided', type: 'money' }, { key: 'refunded_amount', label: 'Refunded', type: 'money' },
      ],
      rows: rows.map((row) => ({ ...row, method: methodNames[row.method] || row.method })),
      totals: { label: 'Total', values: { transactions: rows.reduce((sum, row) => sum + row.transactions, 0), paid_amount: rows.reduce((sum, row) => sum + row.paid_amount, 0), voided_amount: rows.reduce((sum, row) => sum + row.voided_amount, 0), refunded_amount: rows.reduce((sum, row) => sum + row.refunded_amount, 0) } },
    };
  }
  if (type === 'attendance') {
    return {
      ...base,
      summary: [
        { label: 'Total visits', value: rows.length, type: 'int' },
        { label: 'Average per day', value: rows.length / Math.max(1, new Set(rows.map((row) => row.date)).size), type: 'number' },
      ],
      columns: [
        { key: 'date', label: 'Date', type: 'date' }, { key: 'member', label: 'Member' }, { key: 'plan', label: 'Plan' },
        { key: 'check_in', label: 'Check-in', type: 'time' }, { key: 'check_out', label: 'Check-out', type: 'time' },
        { key: 'method', label: 'Method' }, { key: 'duration_hours', label: 'Hours', type: 'number' },
      ],
      rows: rows.map((row) => ({ ...row, method: attendanceMethodNames[row.method] || row.method })),
    };
  }
  return {
    ...base,
    columns: [
      { key: 'member', label: 'Member' }, { key: 'plan', label: 'Plan' }, { key: 'expiry_date', label: 'Expired on', type: 'date' },
      { key: 'phone', label: 'Phone' }, { key: 'email', label: 'Email' },
    ],
    rows,
  };
};
const readView = async (name, query = {}, dateColumn = 'period') => {
  let request = supabaseAdmin.from(name).select('*');
  if (query.start) request = request.gte(dateColumn, query.start);
  if (query.end) request = request.lte(dateColumn, query.end);
  const result = await request;
  if (result.error) throw result.error;
  return result.data || [];
};

const readAttendanceForToday = async (from, to) => {
  const rows = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabaseAdmin.from('attendance')
      .select('id, member_id, check_in_at, check_out_at, recorded_by')
      .neq('status', 'cancelled')
      .gte('check_in_at', from)
      .lt('check_in_at', to)
      .order('check_in_at', { ascending: false })
      .range(offset, offset + pageSize - 1);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < pageSize) return rows;
  }
};

router.get('/admin/live-count', async (_req, res, next) => {
  try {
    const now = new Date();
    const [attendance, activeMembers, settings] = await Promise.all([
      supabaseAdmin.from('attendance').select('id', { count: 'exact', head: true })
        .is('check_out_at', null).eq('status', 'open')
        .gte('check_in_at', dayStart(now)).lt('check_in_at', nextDayStart(now)),
      supabaseAdmin.from('profiles').select('id', { count: 'exact', head: true })
        .eq('role', 'member').eq('status', 'active'),
      supabaseAdmin.from('gym_settings').select('floor_capacity').eq('id', true).maybeSingle(),
    ]);
    const failure = [attendance, activeMembers, settings].find((item) => item.error);
    if (failure) return next(failure.error);
    res.json({
      active: attendance.count || 0,
      activeMembers: activeMembers.count || 0,
      capacity: Number(settings.data?.floor_capacity || 50),
      updatedAt: new Date().toISOString(),
    });
  } catch (error) { next(error); }
});

router.get('/admin/notifications/summary', async (req, res, next) => {
  try {
    const { data, error } = await supabaseAdmin.from('notifications')
      .select('id, type, title, message, created_at, read_at, link')
      .eq('user_id', req.user.id).order('created_at', { ascending: false }).limit(5);
    if (error) return next(error);
    const unread = await supabaseAdmin.from('notifications').select('id', { count: 'exact', head: true })
      .eq('user_id', req.user.id).is('read_at', null);
    if (unread.error) return next(unread.error);
    res.json({ unread: unread.count || 0, latest: data || [] });
  } catch (error) { next(error); }
});

router.patch('/admin/notifications/:id', async (req, res, next) => {
  try {
    if (!UUID_PATTERN.test(req.params.id)) return res.status(400).json({ error: 'Invalid notification id.' });
    const { data, error } = await supabaseAdmin.from('notifications')
      .update({ read_at: new Date().toISOString() })
      .eq('id', req.params.id).eq('user_id', req.user.id).is('read_at', null)
      .select('id').maybeSingle();
    if (error) return next(error);
    if (!data) {
      const existing = await supabaseAdmin.from('notifications').select('id')
        .eq('id', req.params.id).eq('user_id', req.user.id).maybeSingle();
      if (existing.error) return next(existing.error);
      if (!existing.data) return res.status(404).json({ error: 'Notification not found.' });
      return res.json({ read: true, alreadyRead: true });
    }
    const audit = await supabaseAdmin.from('audit_log').insert({
      actor_id: req.user.id,
      action: 'admin_notification_read',
      entity_type: 'notification',
      entity_id: data.id,
      details: {},
    });
    if (audit.error) return next(audit.error);
    res.json({ read: true });
  } catch (error) { next(error); }
});

router.patch('/admin/notifications', async (req, res, next) => {
  try {
    const { data, error } = await supabaseAdmin.from('notifications')
      .update({ read_at: new Date().toISOString() })
      .eq('user_id', req.user.id).is('read_at', null).select('id');
    if (error) return next(error);
    const updated = data || [];
    if (updated.length) {
      const audit = await supabaseAdmin.from('audit_log').insert({
        actor_id: req.user.id,
        action: 'admin_notifications_read_all',
        entity_type: 'notification',
        details: { updated_count: updated.length },
      });
      if (audit.error) return next(audit.error);
    }
    res.json({ updated: updated.length });
  } catch (error) { next(error); }
});

router.get('/admin/dashboard', async (req, res, next) => {
  try {
    const now = new Date();
    const currentDay = today(now);
    const dayFrom = dayStart(now);
    const dayTo = nextDayStart(now);
    const monthRange = rangeFromDates(`${currentDay.slice(0, 7)}-01`, addDays(currentDay, 1));
    const [kpis, revenue, growth, peak, distribution, retention, daily, weekly, monthly, todayPayments, monthlyPayments, todayAttendance, expiringSoon, activeMemberships, activeMemberCount, queuedMemberIds, recentActivity] = await Promise.all([
      supabaseAdmin.from('analytics_kpis').select('*').single(),
      readView('revenue_trend'),
      readView('membership_growth_trend'),
      readView('attendance_peak_analysis'),
      readView('membership_type_distribution'),
      readView('retention_trend'),
      readView('revenue_daily_summary', { start: dateOr(req.query.start, today()), end: today() }, 'revenue_date'),
      readView('revenue_daily_summary', { start: addDays(currentDay, -6), end: currentDay }, 'revenue_date'),
      readView('revenue_daily_summary', { start: `${currentDay.slice(0, 7)}-01`, end: currentDay }, 'revenue_date'),
      supabaseAdmin.from('payments').select('amount, paid_at').eq('status', 'paid').gte('paid_at', dayFrom).lt('paid_at', dayTo),
      supabaseAdmin.from('payments').select('amount, paid_at').eq('status', 'paid').gte('paid_at', monthRange.from).lt('paid_at', monthRange.to).order('paid_at'),
      readAttendanceForToday(dayFrom, dayTo).then((data) => ({ data, error: null })),
      supabaseAdmin.from('memberships').select('id, member_id, end_date, membership_plans(name, price, duration_days)').eq('status', 'active').gte('end_date', currentDay).lte('end_date', addDays(currentDay, 3)).order('end_date').limit(20),
      supabaseAdmin.from('memberships').select('member_id, plan_id, membership_plans(id, name, price)').eq('status', 'active').lte('start_date', currentDay).gte('end_date', currentDay),
      getActiveMemberCount(currentDay),
      getQueuedMemberIds(currentDay),
      supabaseAdmin.from('audit_log').select('id, actor_id, action, entity_type, entity_id, created_at').order('created_at', { ascending: false }).limit(6),
    ]);
    const failure = [kpis, revenue, growth, peak, distribution, retention, daily, weekly, monthly, todayPayments, monthlyPayments, todayAttendance, expiringSoon, activeMemberships, recentActivity].find((item) => item.error);
    if (failure) return next(failure.error);
    const attendance = todayAttendance.data || [];
    const expiringMemberships = (expiringSoon.data || []).filter((membership) => !queuedMemberIds.has(membership.member_id));
    const profileIds = [...new Set([
      ...attendance.map((row) => row.member_id),
      ...expiringMemberships.map((row) => row.member_id),
      ...(recentActivity.data || []).map((row) => row.actor_id),
    ].filter(Boolean))];
    const profileResult = profileIds.length
      ? await supabaseAdmin.from('profiles').select('id, full_name, email, member_details(member_code)').in('id', profileIds)
      : { data: [], error: null };
    if (profileResult.error) return next(profileResult.error);
    const profiles = new Map((profileResult.data || []).map((profile) => [profile.id, profile]));
    const staffIds = [...new Set(attendance.map((row) => row.recorded_by).filter(Boolean))];
    const staffResult = staffIds.length
      ? await supabaseAdmin.from('profiles').select('id, full_name').in('id', staffIds)
      : { data: [], error: null };
    if (staffResult.error) return next(staffResult.error);
    const staff = new Map((staffResult.data || []).map((profile) => [profile.id, profile.full_name]));
    const hourlyVisits = Array.from({ length: 24 }, (_, hour) => ({ hour, visits: attendance.filter((row) => manilaHour(row.check_in_at) === hour).length }));
    const hourlySalesTotals = Array(24).fill(0);
    for (const payment of todayPayments.data || []) {
      hourlySalesTotals[manilaHour(payment.paid_at)] += Number(payment.amount || 0);
    }
    const hourlySales = hourlySalesTotals.map((amount, hour) => ({ hour, amount }));
    const monthlyRevenue = new Map();
    for (const payment of monthlyPayments.data || []) {
      const date = manilaDateString(payment.paid_at);
      monthlyRevenue.set(date, (monthlyRevenue.get(date) || 0) + Number(payment.amount || 0));
    }
    const planCounts = new Map();
    (activeMemberships.data || []).forEach((membership) => {
      const plan = membership.membership_plans;
      if (plan) planCounts.set(plan.id, { ...plan, count: (planCounts.get(plan.id)?.count || 0) + 1 });
    });

    const memberPlans = new Map((activeMemberships.data || []).map((membership) => [membership.member_id, membership.membership_plans?.name]));
    res.json({
      kpis: { ...kpis.data, active_members: activeMemberCount },
      activeMembers: activeMemberCount,
      charts: { revenue, membershipGrowth: growth, attendancePeak: peak, membershipTypes: distribution, retention },
      sales: { daily, weekly, monthly, monthlyRevenue: [...monthlyRevenue].map(([date, amount]) => ({ date, amount })) },
      today: {
        sales: (todayPayments.data || []).reduce((total, payment) => total + Number(payment.amount || 0), 0),
        hourlySales,
        checkIns: attendance.length,
        openVisits: attendance.filter((row) => !row.check_out_at).length,
        expiringCount: expiringMemberships.length,
        hourlyVisits,
      },
      recentCheckIns: attendance.slice(0, 5).map((row) => ({ ...row, member: profiles.has(row.member_id) ? { ...profiles.get(row.member_id), membership_plan: memberPlans.get(row.member_id) } : null, recordedByName: staff.get(row.recorded_by) || 'Staff' })),
      expiringSoon: expiringMemberships.map((membership) => ({ ...membership, member: profiles.get(membership.member_id) || null })),
      recentActivity: (recentActivity.data || []).map((row) => ({ ...row, actorName: profiles.get(row.actor_id)?.full_name || 'System' })),
      planDistribution: [...planCounts.values()],
      updatedAt: new Date().toISOString(),
    });
  } catch (error) { next(error); }
});

router.get('/admin/live-count', async (_req, res, next) => {
  try {
    const [attendance, settings] = await Promise.all([
      getOpenMemberAttendanceCount(),
      supabaseAdmin.from('gym_settings').select('floor_capacity').eq('id', true).maybeSingle(),
    ]);
    if (settings.error) return next(settings.error);
    res.json({ active: attendance, capacity: Number(settings.data?.floor_capacity || 50), updatedAt: new Date().toISOString() });
  } catch (error) { next(error); }
});

router.get('/admin/notifications/summary', async (req, res, next) => {
  try {
    const { data, error } = await supabaseAdmin.from('notifications')
      .select('id, type, title, message, created_at, read_at, link')
      .eq('user_id', req.user.id).order('created_at', { ascending: false }).limit(5);
    if (error) return next(error);
    const unread = await supabaseAdmin.from('notifications').select('id', { count: 'exact', head: true })
      .eq('user_id', req.user.id).is('read_at', null);
    if (unread.error) return next(unread.error);
    res.json({ unread: unread.count || 0, latest: data || [] });
  } catch (error) { next(error); }
});

router.patch('/admin/notifications/:id', async (req, res, next) => {
  try {
    if (!UUID_PATTERN.test(req.params.id)) return res.status(400).json({ error: 'Invalid notification ID.' });
    const { data, error } = await supabaseAdmin.from('notifications')
      .update({ read_at: new Date().toISOString() })
      .eq('id', req.params.id)
      .eq('user_id', req.user.id)
      .select()
      .maybeSingle();
    if (error) return next(error);
    if (!data) return res.status(404).json({ error: 'Notification not found.' });
    res.json(data);
  } catch (error) { next(error); }
});

router.patch('/admin/notifications', async (req, res, next) => {
  try {
    const { error } = await supabaseAdmin.from('notifications')
      .update({ read_at: new Date().toISOString() })
      .eq('user_id', req.user.id)
      .is('read_at', null);
    if (error) return next(error);
    res.json({ ok: true });
  } catch (error) { next(error); }
});

const addMonthsToDate = (date, months) => {
  const [year, month] = date.slice(0, 7).split('-').map(Number);
  return new Date(Date.UTC(year, month - 1 + months, 1)).toISOString().slice(0, 10);
};
const dateMonthEnd = (date) => addDays(addMonthsToDate(date, 1), -1);
const dateWeekday = (date) => new Date(`${date}T00:00:00Z`).getUTCDay();

router.get('/admin/churn', async (_req, res, next) => {
  try {
    const { data: members, error } = await supabaseAdmin.from('profiles')
      .select('id, full_name, email, phone, memberships!memberships_member_id_fkey(id, end_date, status, membership_plans(name))')
      .eq('role', 'member').eq('status', 'active');
    if (error) return next(error);
    const ids = members.map((member) => member.id);
    const todayDate = today();
    const currentMonthStart = `${todayDate.slice(0, 7)}-01`;
    const historyStart = addMonthsToDate(currentMonthStart, -11);
    const attendanceFrom = rangeFromDates(addMonthsToDate(currentMonthStart, -5), addDays(todayDate, 1)).from;
    const attendanceRows = await fetchAllRows(() => supabaseAdmin.from('attendance')
      .select('id, member_id, check_in_at')
      .gte('check_in_at', attendanceFrom)
      .neq('status', 'cancelled')
      .order('check_in_at', { ascending: true })
      .order('id', { ascending: true }));
    const membershipRows = await fetchAllRows(() => supabaseAdmin.from('memberships')
      .select('member_id, start_date, end_date, status, cancelled_at, id')
      .order('member_id', { ascending: true })
      .order('start_date', { ascending: true })
      .order('id', { ascending: true }));
    const visits = ids.length
      ? await supabaseAdmin.from('member_attendance_summary').select('member_id, last_visit_date, visit_count').in('member_id', ids)
      : { data: [], error: null };
    if (visits.error) return next(visits.error);
    const visitMap = new Map((visits.data || []).map((visit) => [visit.member_id, visit]));
    const snapshots = members.map((member) => {
      const visit = visitMap.get(member.id);
      const daysInactive = visit?.last_visit_date
        ? Math.max(0, Math.floor((new Date(`${todayDate}T00:00:00Z`) - new Date(`${visit.last_visit_date}T00:00:00Z`)) / 86400000))
        : 999;
      const expiry = member.memberships?.find((item) => item.status === 'active')?.end_date;
      const daysToExpiry = expiry ? Math.ceil((new Date(`${expiry}T00:00:00Z`) - new Date(`${todayDate}T00:00:00Z`)) / 86400000) : 999;
      const riskScore = Math.min(100, (daysInactive >= 30 ? 70 : daysInactive >= 14 ? 45 : daysInactive >= 7 ? 25 : 0) + (daysToExpiry <= 7 ? 30 : daysToExpiry <= 14 ? 15 : 0));
      return { member_id: member.id, full_name: member.full_name, email: member.email, phone: member.phone, risk_score: riskScore, last_visit_date: visit?.last_visit_date || null, days_inactive: daysInactive, expiry_date: expiry || null, plan_name: member.memberships?.find((item) => item.status === 'active')?.membership_plans?.name || null };
    }).filter((row) => row.risk_score > 0).sort((a, b) => b.risk_score - a.risk_score);
    if (snapshots.length) {
      const rows = snapshots.map(({ expiry_date: _expiry, full_name: _name, email: _email, phone: _phone, plan_name: _plan, ...snapshot }) => snapshot);
      const write = await supabaseAdmin.from('churn_snapshots').upsert(rows, { onConflict: 'member_id,snapshot_date,model_version' });
      if (write.error) return next(write.error);
    }
    const membershipsByMember = new Map();
    const firstMemberships = new Map();
    const latestMemberships = new Map();
    for (const membership of membershipRows) {
      const byMember = membershipsByMember.get(membership.member_id) || [];
      byMember.push(membership);
      membershipsByMember.set(membership.member_id, byMember);
      const first = firstMemberships.get(membership.member_id);
      if (!first || membership.start_date < first) firstMemberships.set(membership.member_id, membership.start_date);
      const latest = latestMemberships.get(membership.member_id);
      if (!latest || membership.start_date > latest.start_date || (membership.start_date === latest.start_date && membership.end_date > latest.end_date)) {
        latestMemberships.set(membership.member_id, membership);
      }
    }
    const history = Array.from({ length: 12 }, (_, index) => {
      const start = addMonthsToDate(historyStart, index);
      const nextMonth = addMonthsToDate(start, 1);
      const activeAtStart = new Set(membershipRows
        .filter((membership) => membership.status === 'active' || membership.status === 'expired')
        .filter((membership) => membership.status !== 'cancelled'
          && membership.start_date <= start
          && membership.end_date >= start
          && (!membership.cancelled_at || manilaDateString(membership.cancelled_at) > start))
        .map((membership) => membership.member_id));
      const newMembers = [...firstMemberships.values()].filter((date) => date >= start && date < nextMonth).length;
      const lostMembers = [...latestMemberships.values()].filter((membership) => {
        const lostDate = membership.status === 'cancelled' && membership.cancelled_at
          ? manilaDateString(membership.cancelled_at)
          : membership.end_date;
        const ended = membership.status === 'expired' || membership.status === 'cancelled'
          || (membership.status === 'active' && membership.end_date < todayDate);
        return ended && lostDate >= start && lostDate < nextMonth && lostDate <= todayDate;
      }).length;
      const exposedMembers = activeAtStart.size + newMembers;
      const churnRate = exposedMembers ? Number(((lostMembers / exposedMembers) * 100).toFixed(1)) : null;
      return {
        label: new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', month: 'short' }).format(new Date(`${start}T12:00:00+08:00`)),
        start,
        newMembers,
        lostMembers,
        churnRate,
      };
    });
    const monthVisits = new Set(attendanceRows
      .filter((row) => row.member_id && manilaDateString(row.check_in_at) >= currentMonthStart)
      .map((row) => row.member_id)).size;
    const trend = Array.from({ length: 6 }, (_, index) => {
      const start = addMonthsToDate(currentMonthStart, index - 5);
      const nextMonth = addMonthsToDate(start, 1);
      const monthRows = attendanceRows.filter((row) => {
        const date = manilaDateString(row.check_in_at);
        return date >= start && date < nextMonth;
      });
      const monthMembers = new Set(monthRows.map((row) => row.member_id).filter(Boolean));
      return {
        label: new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', month: 'short' }).format(new Date(`${start}T12:00:00+08:00`)),
        visits: monthRows.length,
        returning_members: monthMembers.size,
      };
    });
    const renewals = await supabaseAdmin.from('memberships').select('member_id, start_date, status').lte('start_date', today());
    if (renewals.error) return next(renewals.error);
    const currentMonthStarts = (renewals.data || []).filter((membership) => membership.status === 'active' && membership.start_date >= currentMonthStart);
    const membersWithPreviousMembership = new Set((renewals.data || []).filter((membership) => membership.start_date < currentMonthStart).map((membership) => membership.member_id));
    const renewedThisMonth = currentMonthStarts.filter((membership) => membersWithPreviousMembership.has(membership.member_id)).length;
    const renewalRate = members.length ? Math.round((renewedThisMonth / Math.max(1, members.length)) * 100) : 0;
    const currentHistory = history[history.length - 1];
    res.json({
      members: snapshots,
      stats: {
        visitedThisMonth: monthVisits,
        inactive14: snapshots.filter((row) => row.days_inactive >= 14).length,
        endingSoon: snapshots.filter((row) => row.expiry_date && Math.ceil((new Date(`${row.expiry_date}T00:00:00Z`) - new Date(`${todayDate}T00:00:00Z`)) / 86400000) <= 7).length,
        renewedThisMonth,
        renewalRate,
        churnRate: currentHistory.churnRate,
      },
      trend,
      history,
      cohorts: Array.from({ length: 6 }, (_, index) => {
        const start = addMonthsToDate(currentMonthStart, index - 5);
        const nextMonth = addMonthsToDate(start, 1);
        const cohortMembers = new Set([...firstMemberships]
          .filter(([, firstDate]) => firstDate >= start && firstDate < nextMonth)
          .map(([memberId]) => memberId));
        if (!cohortMembers.size) return null;
        const values = Array.from({ length: 6 }, (_, monthIndex) => {
          const asOf = dateMonthEnd(addMonthsToDate(start, monthIndex));
          if (asOf > todayDate || !cohortMembers.size) return null;
          const retained = new Set([...cohortMembers].filter((memberId) =>
            (membershipsByMember.get(memberId) || []).some((membership) =>
              (membership.status === 'active' || membership.status === 'expired')
                && membership.start_date <= asOf
                && membership.end_date >= asOf
                && (!membership.cancelled_at || manilaDateString(membership.cancelled_at) > asOf))));
          return Number(((retained.size / cohortMembers.size) * 100).toFixed(1));
        });
        return {
          label: new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', month: 'short', year: 'numeric' }).format(new Date(`${start}T12:00:00+08:00`)),
          values,
        };
      }).filter(Boolean),
      exitReasons: [],
      loadedAt: new Date().toISOString(),
    });
  } catch (error) { next(error); }
});

router.post('/admin/churn/:memberId/reminder', async (req, res, next) => {
  try {
    const { data: member, error } = await supabaseAdmin.from('profiles').select('id, full_name, email').eq('id', req.params.memberId).eq('role', 'member').single();
    if (error) return next(error);
    if (!member.email) return res.status(400).json({ error: 'This member has no email address.' });
    const settings = await supabaseAdmin.from('gym_settings').select('churn_reminder_message').eq('id', true).maybeSingle();
    if (settings.error) return next(settings.error);
    const queued = await enqueueEmail({
      emailType: 'expiry_reminder',
      recipient: member.email,
      payload: {
        memberName: member.full_name,
        customMessage: String(
          req.body?.message ||
            settings.data?.churn_reminder_message ||
            'We miss you at the gym. Come get your workout in today!',
        ).slice(0, 500),
        reminderKind: 'churn',
      },
    });
    res.status(202).json({ queued: true, email: queued });
  } catch (error) { next(error); }
});

    router.post('/admin/expiry-reminders/send-all', async (req, res, next) => {
      try {
        const settings = await supabaseAdmin.from('gym_settings').select('expiry_reminder_days').eq('id', true).maybeSingle();
        if (settings.error) return next(settings.error);
        const endDate = new Date(`${today()}T00:00:00+08:00`);
        endDate.setUTCDate(endDate.getUTCDate() + Number(settings.data?.expiry_reminder_days || 3));
        const memberships = await supabaseAdmin.from('memberships')
          .select('id, end_date, membership_plans(name), profiles!memberships_member_id_fkey(full_name, email)')
          .eq('status', 'active').gte('end_date', today()).lte('end_date', endDate.toISOString().slice(0, 10));
        if (memberships.error) return next(memberships.error);
        let sent = 0; let skipped = 0; let noEmail = 0;
        for (const membership of memberships.data || []) {
          if (!membership.profiles?.email) { noEmail += 1; continue; }
          const queued = await enqueueEmail({
            emailType: 'expiry_reminder',
            recipient: membership.profiles.email,
            dedupeKey: `membership:${membership.id}:day:${today()}`,
            payload: { memberName: membership.profiles.full_name, planName: membership.membership_plans?.name, expiryDate: membership.end_date },
          });
          if (queued?.skipped || queued?.deduped) skipped += 1; else sent += 1;
        }
        res.status(202).json({ total: (memberships.data || []).length, sent, skipped, noEmail });
      } catch (error) { next(error); }
    });

    router.get('/admin/promos', async (_req, res, next) => {
      try {
        const { data, error } = await supabaseAdmin.from('promos').select('*').order('created_at', { ascending: false });
        if (error) return next(error);
        res.json(data || []);
      } catch (error) { next(error); }
    });

    router.post('/admin/promos', async (req, res, next) => {
      try {
        const updates = parsePromoUpdates(req.body);
        const { data, error } = await supabaseAdmin.from('promos').insert({ ...updates, created_by: req.user.id }).select().single();
        if (error) return next(error);
        await auditPromoChange(req.user.id, 'promo_created', data.id, { code: data.code, discount_type: data.discount_type, discount_value: data.discount_value });
        res.status(201).json(data);
      } catch (error) {
        if (error instanceof SettingsValidationError) return res.status(400).json({ error: error.message });
        next(error);
      }
    });

    router.patch('/admin/promos/:id', async (req, res, next) => {
      try {
        const current = await supabaseAdmin.from('promos').select('*').eq('id', req.params.id).maybeSingle();
        if (current.error) return next(current.error);
        if (!current.data) return res.status(404).json({ error: 'Promo not found.' });
        const updates = parsePromoUpdates(req.body, current.data, { partial: true });
        const { data, error } = await supabaseAdmin.from('promos').update(updates).eq('id', req.params.id).select().single();
        if (error) return next(error);
        await auditPromoChange(req.user.id, 'promo_updated', data.id, { code: data.code, changes: updates });
        res.json(data);
      } catch (error) {
        if (error instanceof SettingsValidationError) return res.status(400).json({ error: error.message });
        next(error);
      }
    });

    router.delete('/admin/promos/:id', async (req, res, next) => {
      try {
        const { data, error } = await supabaseAdmin.from('promos').delete().eq('id', req.params.id).select('id, code').maybeSingle();
        if (error) return next(error);
        if (!data) return res.status(404).json({ error: 'Promo not found.' });
        await auditPromoChange(req.user.id, 'promo_deleted', data.id, { code: data.code });
        res.status(204).end();
      } catch (error) { next(error); }
    });

    router.get('/admin/coaches', async (_req, res, next) => {
      try {
        const { data, error } = await supabaseAdmin.from('coaches').select('*').order('display_name');
        if (error) return next(error);
        res.json(data || []);
      } catch (error) { next(error); }
    });

    router.post('/admin/coaches', async (req, res, next) => {
      try {
        const body = req.body;
        if (!body || typeof body !== 'object' || Array.isArray(body)) return res.status(422).json({ error: 'Enter valid coach details.' });
        const displayName = typeof body.display_name === 'string' ? body.display_name.trim() : '';
        const addonAmount = parseCoachAmount(body.addon_amount === undefined ? 0 : body.addon_amount);
        const externalContact = parseCoachUrl(body.external_contact_url);
        const roleTitle = typeof body.role_title === 'string' ? body.role_title.trim() : null;
        const availability = typeof body.availability === 'string' ? body.availability.trim() : null;
        const specialties = body.specialties == null ? [] : body.specialties;
        const sessionPrice = body.session_price == null || body.session_price === '' ? null : parseCoachAmount(body.session_price);
        const active = body.active === undefined ? true : body.active;
        if (!displayName || displayName.length > 80
          || addonAmount === null || !externalContact.valid || typeof active !== 'boolean'
          || (roleTitle && roleTitle.length > 120)
          || (availability && availability.length > 160)
          || !Array.isArray(specialties) || specialties.length > 8
          || specialties.some((item) => typeof item !== 'string' || !item.trim() || item.trim().length > 80)
          || (body.session_price != null && body.session_price !== '' && sessionPrice === null)) {
          return res.status(422).json({ error: 'Enter valid coach details: name, non-negative rates, role/availability lengths, and up to 8 specialties.' });
        }
        const { data, error } = await supabaseAdmin.from('coaches').insert({
          display_name: displayName,
          addon_amount: addonAmount,
          external_contact_url: externalContact.value,
          role_title: roleTitle,
          availability,
          specialties: specialties.map((item) => item.trim()),
          session_price: sessionPrice,
          active,
        }).select().single();
        if (error) return next(error);
        await auditCoachChange(req.user.id, 'coach_created', data, {
          display_name: data.display_name, addon_amount: data.addon_amount, active: data.active,
        });
        res.status(201).json(data);
      } catch (error) { next(error); }
    });

    router.patch('/admin/coaches/:id', async (req, res, next) => {
      try {
        const body = req.body;
        if (!body || typeof body !== 'object' || Array.isArray(body)) return res.status(422).json({ error: 'Enter valid coach details.' });
        const updates = {};
        if (body.display_name !== undefined) {
          if (typeof body.display_name !== 'string' || !body.display_name.trim() || body.display_name.trim().length > 80) {
            return res.status(422).json({ error: 'Coach name must be between 1 and 80 characters.' });
          }
          updates.display_name = body.display_name.trim();
        }
        if (body.addon_amount !== undefined) {
          const addonAmount = parseCoachAmount(body.addon_amount);
          if (addonAmount === null) return res.status(422).json({ error: 'Coach rate must be non-negative with at most two decimal places.' });
          updates.addon_amount = addonAmount;
        }
        if (body.external_contact_url !== undefined) {
          const externalContact = parseCoachUrl(body.external_contact_url);
          if (!externalContact.valid) return res.status(422).json({ error: 'Enter a valid contact URL.' });
          updates.external_contact_url = externalContact.value;
        }
        if (body.role_title !== undefined) {
          if (body.role_title !== null && (typeof body.role_title !== 'string' || body.role_title.trim().length > 120)) {
            return res.status(422).json({ error: 'Coach role title must be at most 120 characters.' });
          }
          updates.role_title = body.role_title == null ? null : body.role_title.trim();
        }
        if (body.availability !== undefined) {
          if (body.availability !== null && (typeof body.availability !== 'string' || body.availability.trim().length > 160)) {
            return res.status(422).json({ error: 'Coach availability must be at most 160 characters.' });
          }
          updates.availability = body.availability == null ? null : body.availability.trim();
        }
        if (body.specialties !== undefined) {
          if (!Array.isArray(body.specialties) || body.specialties.length > 8 || body.specialties.some((item) => typeof item !== 'string' || !item.trim() || item.trim().length > 80)) {
            return res.status(422).json({ error: 'Specialties must contain at most 8 items of 80 characters each.' });
          }
          updates.specialties = body.specialties.map((item) => item.trim());
        }
        if (body.session_price !== undefined) {
          if (body.session_price === null || body.session_price === '') {
            updates.session_price = null;
          } else {
            const sessionPrice = parseCoachAmount(body.session_price);
            if (sessionPrice === null) return res.status(422).json({ error: 'Session price must be non-negative with at most two decimal places.' });
            updates.session_price = sessionPrice;
          }
        }
        if (body.active !== undefined) {
          if (typeof body.active !== 'boolean') return res.status(422).json({ error: 'Coach active status must be true or false.' });
          updates.active = body.active;
        }
        if (!Object.keys(updates).length) return res.status(422).json({ error: 'Choose at least one coach field to update.' });
        const { data, error } = await supabaseAdmin.from('coaches').update(updates).eq('id', req.params.id).select().single();
        if (error) return next(error);
        const auditedChanges = { ...updates };
        delete auditedChanges.external_contact_url;
        await auditCoachChange(req.user.id, 'coach_updated', data, {
          changes: auditedChanges,
        });
        res.json(data);
      } catch (error) { next(error); }
    });
router.get('/admin/predictive', async (_req, res, next) => {
  try {
    const todayDate = today();
    const historyStart = addDays(todayDate, -55);
    const { from, to } = rangeFromDates(historyStart, addDays(todayDate, 1));
    const [attendanceRows, paymentRows, memberships, peaks, settings] = await Promise.all([
      fetchAllRows(() => supabaseAdmin.from('attendance').select('id, check_in_at').gte('check_in_at', from).lt('check_in_at', to).neq('status', 'cancelled').order('check_in_at', { ascending: true }).order('id', { ascending: true })),
      fetchAllRows(() => supabaseAdmin.from('payments').select('id, amount, created_at').eq('status', 'paid').gte('created_at', from).lt('created_at', to).order('created_at', { ascending: true }).order('id', { ascending: true })),
      fetchAllRows(() => supabaseAdmin.from('memberships').select('member_id, start_date, end_date, status, membership_plans(name), profiles!memberships_member_id_fkey(full_name, email), id').eq('status', 'active').lte('start_date', todayDate).gte('end_date', todayDate).lte('end_date', addDays(todayDate, 14)).order('id', { ascending: true })),
      supabaseAdmin.from('attendance_peak_analysis').select('*'),
      supabaseAdmin.from('gym_settings').select('churn_reminder_message').eq('id', true).maybeSingle(),
    ]);
    const failure = [peaks, settings].find((result) => result.error);
    if (failure) return next(failure.error);
    const rows = attendanceRows;
    const weekdayVisits = Array(7).fill(0);
    const weekdayDays = Array(7).fill(0);
    for (let offset = 0; offset < 56; offset += 1) {
      const date = addDays(todayDate, offset - 55);
      weekdayDays[dateWeekday(date)] += 1;
    }
    for (const row of rows) {
      weekdayVisits[dateWeekday(manilaDateString(row.check_in_at))] += 1;
    }
    const byWeekday = weekdayVisits.map((visits, weekday) => visits / weekdayDays[weekday]);
    const forecast = Array.from({ length: 14 }, (_, index) => {
      const date = addDays(todayDate, index + 1);
      return { date, visits: Math.round(byWeekday[dateWeekday(date)] || 0) };
    });
    const tomorrow = forecast[0]?.visits || 0;
    const dailyRevenue = paymentRows.reduce((sum, payment) => sum + Number(payment.amount || 0), 0) / 56;
    const daysInMonth = Number(dateMonthEnd(todayDate).slice(-2));
    const renewals14 = memberships.filter((membership) => {
      return membership.start_date <= todayDate && membership.end_date >= todayDate && membership.end_date <= addDays(todayDate, 14);
    });
    const peak = (peaks.data || []).sort((a, b) => Number(b.visits) - Number(a.visits))[0] || {};
    const forecastRows = forecast.map((item) => ({ ...item, predicted_visits: item.visits }));
    const predictionRows = forecastRows.map((item) => ({
      prediction_date: todayDate,
      target_date: item.date,
      predicted_visits: item.visits,
      predicted_revenue: dailyRevenue,
      predicted_renewals: renewals14.length,
      confidence_note: 'Historical weekday average from the last 56 days; confidence depends on recorded attendance volume.',
      method_version: 'weekday-average-v1',
      explanation: { source_days: new Set(rows.map((row) => manilaDateString(row.check_in_at))).size, source_window_days: 56 },
    }));
    const write = await supabaseAdmin.from('prediction_snapshots').upsert(predictionRows, { onConflict: 'prediction_date,target_date,method_version' });
    if (write.error) return next(write.error);
    res.json({
      stats: { expectedTomorrow: tomorrow, projectedMonthlyRevenue: Math.round(dailyRevenue * daysInMonth), renewalsNext14: renewals14.length },
      forecast: forecastRows,
      peak: { hour: peak.hour ?? null, visits: peak.visits ?? 0 },
      renewals: renewals14.map((membership) => ({ ...membership, full_name: membership.profiles?.full_name, email: membership.profiles?.email })),
      lowData: new Set(rows.map((row) => manilaDateString(row.check_in_at))).size < 14,
      dataWindow: { start: `${historyStart}T00:00:00+08:00`, end: new Date().toISOString(), attendanceDays: new Set(rows.map((row) => manilaDateString(row.check_in_at))).size },
      reminderMessage: settings.data?.churn_reminder_message || null,
      advisory: { busyEvening: Number(peak.hour) >= 17 && Number(peak.hour) <= 20, staffing: tomorrow >= 30 ? 'Schedule at least 2 staff during peak hours.' : 'Standard desk coverage is sufficient.' },
    });
  } catch (error) { next(error); }
});

router.get('/admin/reports', async (req, res, next) => {
  try {
    const [reportsResult, downloadsResult] = await Promise.all([
      supabaseAdmin.from('reports').select('id, report_type, period_start, period_end, filters, generated_by, generated_at, result').order('generated_at', { ascending: false }).limit(100),
      supabaseAdmin.from('report_downloads').select('id, report_type, period_start, period_end, filters, format, amount, record_count, generated_by, created_at').order('created_at', { ascending: false }).limit(100),
    ]);
    if (reportsResult.error) return next(reportsResult.error);
    if (downloadsResult.error) return next(downloadsResult.error);
    const ids = [...new Set([...(reportsResult.data || []), ...(downloadsResult.data || [])].map((row) => row.generated_by).filter(Boolean))];
    const profiles = ids.length ? await supabaseAdmin.from('profiles').select('id, full_name').in('id', ids) : { data: [], error: null };
    if (profiles.error) return next(profiles.error);
    const names = new Map((profiles.data || []).map((profile) => [profile.id, profile.full_name || 'Unknown user']));
    res.json({
      reports: (reportsResult.data || []).map((row) => ({ ...row, generated_by_name: names.get(row.generated_by) || 'Unknown user' })),
      downloads: (downloadsResult.data || []).map((row) => ({ ...row, generated_by_name: names.get(row.generated_by) || 'Unknown user' })),
    });
  } catch (error) { next(error); }
});

router.get('/admin/reports/summary', async (req, res, next) => {
  try {
    const { start, end } = range(req.query || {});
    const plan = req.query.plan && req.query.plan !== 'all' && req.query.plan !== 'walk-ins' ? String(req.query.plan) : null;
    const shift = ['all', 'morning', 'evening'].includes(String(req.query.shift || 'all')) ? String(req.query.shift || 'all') : null;
    if (req.query.plan && req.query.plan !== 'all' && req.query.plan !== 'walk-ins' && !UUID_PATTERN.test(plan)) return res.status(400).json({ error: 'Invalid report plan.' });
    if (!shift) return res.status(400).json({ error: 'Invalid report shift.' });
    const { data, error } = await supabaseAdmin.rpc('reports_summary', { p_start: start, p_end: end, p_plan: plan, p_shift: shift, p_walk_ins: req.query.plan === 'walk-ins' });
    if (error) return next(error);
    res.json({ ...data, period: { start, end }, loadedAt: new Date().toISOString() });
  } catch (error) { next(error); }
});

router.get('/admin/reports/export', async (req, res, next) => {
  try {
    const type = String(req.query.type || '');
    const format = String(req.query.format || '');
    const filters = reportFilters({ ...req.query, type, format });
    const rows = await reportRows({ type, ...filters });
    const profile = await supabaseAdmin.from('profiles').select('full_name').eq('id', req.user.id).maybeSingle();
    if (profile.error) return next(profile.error);
    const settings = await supabaseAdmin.from('gym_settings').select('gym_name').eq('id', true).maybeSingle();
    if (settings.error) return next(settings.error);
    const generatedBy = profile.data?.full_name || 'FITMETRICS';
    const filterDetails = { plan: filters.plan, shift: filters.shift };
    const metrics = reportDownloadMetrics(type, rows);
    const spec = buildReportSpec({
      type,
      rows,
      start: filters.start,
      end: filters.end,
      gymName: settings.data?.gym_name || 'FITMETRICS',
      generatedBy,
    });
    const content = format === 'pdf'
      ? await buildReportPdf(spec)
      : format === 'xlsx'
        ? await buildReportXlsx(spec)
        : buildReportCsv(spec);
    const extension = format === 'xlsx' ? 'xlsx' : format;
    const contentType = format === 'pdf'
      ? 'application/pdf'
      : format === 'xlsx'
        ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        : 'text/csv; charset=utf-8';
    const { data: download, error: downloadError } = await supabaseAdmin.from('report_downloads').insert({
      report_type: type,
      period_start: filters.start,
      period_end: filters.end,
      filters: filterDetails,
      format,
      ...metrics,
      generated_by: req.user.id,
    }).select().single();
    if (downloadError) return next(downloadError);
    const { error: auditError } = await supabaseAdmin.from('audit_log').insert({
      actor_id: req.user.id,
      action: 'report_downloaded',
      entity_type: 'report_download',
      entity_id: download.id,
      details: { report_type: type, format, period_start: filters.start, period_end: filters.end, filters: filterDetails, row_count: rows.length },
    });
    if (auditError) return next(auditError);
    return res.status(200).set({
      'Content-Type': contentType,
      'Content-Disposition': `attachment; filename="${reportFileName(type, `${filters.start}-to-${filters.end}`, extension)}"`,
    }).send(content);
  } catch (error) {
    if (error.message?.startsWith('Invalid report')) return res.status(400).json({ error: error.message });
    next(error);
  }
});

router.get('/admin/reports/selective-export', async (req, res, next) => {
  try {
    const format = String(req.query.format || '');
    if (!['csv', 'pdf'].includes(format)) return res.status(400).json({ error: 'Invalid selective report format.' });
    const filters = reportFilters({ ...req.query, type: 'sales', format });
    const requestedSections = String(req.query.sections || '').split(',');
    const sections = [...new Set(requestedSections)];
    if (!sections.length || requestedSections.some((section) => !SELECTIVE_REPORT_SECTIONS.includes(section))) {
      return res.status(400).json({ error: 'Invalid selective report sections.' });
    }

    const summary = await supabaseAdmin.rpc('reports_summary', {
      p_start: filters.start,
      p_end: filters.end,
      p_plan: filters.plan === 'all' || filters.plan === 'walk-ins' ? null : filters.plan,
      p_shift: filters.shift,
      p_walk_ins: filters.plan === 'walk-ins',
    });
    if (summary.error) return next(summary.error);
    const profile = await supabaseAdmin.from('profiles').select('full_name').eq('id', req.user.id).maybeSingle();
    if (profile.error) return next(profile.error);
    const settings = await supabaseAdmin.from('gym_settings').select('gym_name').eq('id', true).maybeSingle();
    if (settings.error) return next(settings.error);

    const spec = buildSelectiveReportSpec({
      summary: summary.data,
      sections,
      start: filters.start,
      end: filters.end,
      gymName: settings.data?.gym_name || 'FITMETRICS',
      generatedBy: profile.data?.full_name || 'FITMETRICS',
    });
    const metrics = reportDownloadMetrics('selective', summary.data, sections);
    const content = format === 'pdf' ? await buildReportPdf(spec) : buildReportCsv(spec);
    const contentType = format === 'pdf' ? 'application/pdf' : 'text/csv; charset=utf-8';
    const filterDetails = { plan: filters.plan, shift: filters.shift, sections };
    const { data: download, error: downloadError } = await supabaseAdmin.from('report_downloads').insert({
      report_type: 'selective',
      period_start: filters.start,
      period_end: filters.end,
      filters: filterDetails,
      format,
      ...metrics,
      generated_by: req.user.id,
    }).select().single();
    if (downloadError) return next(downloadError);
    const { error: auditError } = await supabaseAdmin.from('audit_log').insert({
      actor_id: req.user.id,
      action: 'report_downloaded',
      entity_type: 'report_download',
      entity_id: download.id,
      details: { report_type: 'selective', format, period_start: filters.start, period_end: filters.end, filters: filterDetails, row_count: spec.rows.length },
    });
    if (auditError) return next(auditError);

    return res.status(200).set({
      'Content-Type': contentType,
      'Content-Disposition': `attachment; filename="${reportFileName('selective-summary', `${filters.start}-to-${filters.end}`, format)}"`,
    }).send(content);
  } catch (error) {
    if (error.message?.startsWith('Invalid report')) return res.status(400).json({ error: error.message });
    next(error);
  }
});

router.post('/admin/reports', async (req, res, next) => {
  try {
    const type = ['revenue', 'attendance', 'memberships'].includes(req.body?.report_type) ? req.body.report_type : null;
    if (!type) return res.status(400).json({ error: 'Report type must be revenue, attendance, or memberships.' });
    const { start, end } = range(req.body || {});
    const filters = req.body.filters && typeof req.body.filters === 'object' && !Array.isArray(req.body.filters) ? req.body.filters : {};
    const plan = filters.plan && filters.plan !== 'all' ? String(filters.plan) : null;
    const shift = ['all', 'morning', 'evening'].includes(String(filters.shift || 'all')) ? String(filters.shift || 'all') : 'all';
    if (plan && plan !== 'walk-ins' && !UUID_PATTERN.test(plan)) return res.status(400).json({ error: 'Invalid report plan.' });
    const summary = await supabaseAdmin.rpc('reports_summary', { p_start: start, p_end: end, p_plan: plan === 'walk-ins' ? null : plan, p_shift: shift, p_walk_ins: plan === 'walk-ins' });
    if (summary.error) return next(summary.error);
    const insert = await supabaseAdmin.from('reports').insert({ report_type: type, period_start: start, period_end: end, filters: { ...filters, shift, plan }, generated_by: req.user.id, result: summary.data }).select().single();
    if (insert.error) return next(insert.error);
    const profile = await supabaseAdmin.from('profiles').select('full_name').eq('id', req.user.id).single();
    res.status(201).json({ ...insert.data, generated_by_name: profile.data?.full_name || 'Unknown user' });
  } catch (error) { next(error); }
});

const announcementInput = (body = {}, current = null) => {
  const title = body.title ?? current?.title;
  const text = body.body ?? current?.body;
  const audience = body.audience ?? current?.audience ?? 'all';
  const status = body.status ?? current?.status ?? 'published';
  const publishAt = Object.hasOwn(body, 'publish_at') ? body.publish_at : current?.publish_at ?? null;
  const expiresAt = Object.hasOwn(body, 'expires_at') ? body.expires_at : current?.expires_at ?? null;
  const pinned = body.pinned ?? current?.pinned ?? false;
  const sendEmail = body.send_email ?? current?.send_email ?? false;
  if (typeof title !== 'string' || title.trim().length < 3 || title.trim().length > 120) throw new Error('Title must be 3-120 characters.');
  if (typeof text !== 'string' || text.trim().length < 1 || text.trim().length > 500) throw new Error('Body must be 1-500 characters.');
  if (!['all', 'admin', 'clerk', 'member'].includes(audience)) throw new Error('Invalid announcement audience.');
  if (!['draft', 'scheduled', 'published'].includes(status)) throw new Error('Status must be draft, scheduled, or published.');
  if (typeof pinned !== 'boolean' || typeof sendEmail !== 'boolean') throw new Error('Pinned and send_email must be boolean values.');
  if ((publishAt !== null && typeof publishAt !== 'string') || (publishAt && Number.isNaN(Date.parse(publishAt)))) throw new Error('Publish time must be a valid date.');
  if ((expiresAt !== null && typeof expiresAt !== 'string')) throw new Error('Expiry time must be a valid date.');
  if (expiresAt) {
    const effectivePublishAt = publishAt || (status === 'published' ? new Date().toISOString() : null);
    if (Number.isNaN(Date.parse(expiresAt)) || (effectivePublishAt && new Date(expiresAt) <= new Date(effectivePublishAt))) {
      throw new Error('Expiry time must be after publish time.');
    }
  }
  if (status === 'scheduled' && (!publishAt || new Date(publishAt) <= new Date())) throw new Error('Scheduled publish time must be in the future.');
  return { title: title.trim(), body: text.trim(), audience, status, publish_at: publishAt, expires_at: expiresAt, pinned, send_email: sendEmail };
};

const auditAnnouncement = async (actorId, action, id, details = {}) => {
  const { error } = await supabaseAdmin.from('audit_log').insert({ actor_id: actorId, action, entity_type: 'announcement', entity_id: id, details });
  if (error) throw error;
};

const withAnnouncementStats = async (rows) => {
  const ids = rows.map((row) => row.id);
  if (!ids.length) return [];
  const [notifications, emails] = await Promise.all([
    supabaseAdmin.from('notifications').select('announcement_id, read_at').in('announcement_id', ids),
    supabaseAdmin.from('email_log').select('status, payload').eq('email_type', 'announcement').limit(10000),
  ]);
  if (notifications.error) throw notifications.error;
  if (emails.error) throw emails.error;
  const notificationStats = Object.fromEntries(ids.map((id) => [id, { delivered: 0, read: 0 }]));
  for (const notification of notifications.data || []) {
    if (!notificationStats[notification.announcement_id]) continue;
    notificationStats[notification.announcement_id].delivered += 1;
    if (notification.read_at) notificationStats[notification.announcement_id].read += 1;
  }
  const emailStats = Object.fromEntries(ids.map((id) => [id, { queued: 0, sent: 0, failed: 0 }]));
  for (const email of emails.data || []) {
    const id = email.payload?.announcement_id;
    if (!emailStats[id]) continue;
    if (email.status === 'queued') emailStats[id].queued += 1;
    if (email.status === 'sent') emailStats[id].sent += 1;
    if (email.status === 'failed') emailStats[id].failed += 1;
  }
  return rows.map((row) => {
    const inApp = notificationStats[row.id];
    const email = emailStats[row.id];
    return { ...row, delivery: { inAppDelivered: inApp.delivered, read: inApp.read, readRate: inApp.delivered ? Math.round((inApp.read / inApp.delivered) * 100) : 0, emailsQueued: email.queued, emailsSent: email.sent, emailsFailed: email.failed } };
  });
};

router.get('/admin/announcements', async (_req, res, next) => {
  try {
    const { data, error } = await supabaseAdmin.from('announcements').select('*').order('pinned', { ascending: false }).order('created_at', { ascending: false });
    if (error) return next(error);
    res.json(await withAnnouncementStats(data || []));
  } catch (error) { next(error); }
});

router.get('/admin/announcements/summary', async (_req, res, next) => {
  try {
    const result = await supabaseAdmin.from('announcements').select('*');
    if (result.error) return next(result.error);
    const profiles = await supabaseAdmin.from('profiles').select('role').eq('status', 'active');
    if (profiles.error) return next(profiles.error);
    const activeRecipients = { all: profiles.data?.length || 0, admin: 0, clerk: 0, member: 0 };
    for (const profile of profiles.data || []) if (Object.hasOwn(activeRecipients, profile.role)) activeRecipients[profile.role] += 1;
    const rows = await withAnnouncementStats(result.data || []);
    const delivered = rows.reduce((sum, row) => sum + row.delivery.inAppDelivered, 0);
    const read = rows.reduce((sum, row) => sum + row.delivery.read, 0);
    res.json({ total: rows.length, active: rows.filter((row) => row.status === 'published').length, scheduled: rows.filter((row) => row.status === 'scheduled').length, active_recipients: activeRecipients, delivered, read, readRate: delivered ? Math.round((read / delivered) * 100) : 0, emailsSent: rows.reduce((sum, row) => sum + row.delivery.emailsSent, 0), emailsQueued: rows.reduce((sum, row) => sum + row.delivery.emailsQueued, 0), emailsFailed: rows.reduce((sum, row) => sum + row.delivery.emailsFailed, 0), dailyEmailLimit: Number(process.env.EMAIL_DAILY_LIMIT || 400) });
  } catch (error) { next(error); }
});

router.post('/admin/announcements', async (req, res, next) => {
  try {
    const input = announcementInput(req.body);
    const { data, error } = await supabaseAdmin.from('announcements').insert({ ...input, publish_at: input.publish_at || (input.status === 'published' ? new Date().toISOString() : null), author_id: req.user.id }).select().single();
    if (error) return next(error);
    let warning = null;
    if (data.status === 'published') ({ warning } = await fanoutAnnouncement(data));
    await auditAnnouncement(req.user.id, 'announcement_created', data.id, { status: data.status, audience: data.audience });
    res.status(201).json({ ...(await withAnnouncementStats([data]))[0], warning });
  } catch (error) { if (error.message?.includes('must be') || error.message?.includes('Invalid')) return res.status(400).json({ error: error.message }); next(error); }
});

router.patch('/admin/announcements/:id', async (req, res, next) => {
  try {
    const current = await supabaseAdmin.from('announcements').select('*').eq('id', req.params.id).single();
    if (current.error) return next(current.error);
    if (current.data.status === 'published' && ['audience', 'status', 'publish_at', 'expires_at', 'send_email'].some((key) => Object.hasOwn(req.body || {}, key))) return res.status(400).json({ error: 'Published announcements can only change title, body, or pinned.' });
    const input = announcementInput(req.body, current.data);
    const updates = Object.fromEntries(Object.keys(input).filter((key) => Object.hasOwn(req.body || {}, key)).map((key) => [key, input[key]]));
    if (input.status === 'published' && current.data.status !== 'published') updates.publish_at = input.publish_at || new Date().toISOString();
    const { data, error } = await supabaseAdmin.from('announcements').update(updates).eq('id', req.params.id).select().single();
    if (error) return next(error);
    let warning = null;
    if (data.status === 'published' && !current.data.fanout_done_at) ({ warning } = await fanoutAnnouncement(data));
    await auditAnnouncement(req.user.id, data.status === 'published' && current.data.status !== 'published' ? 'announcement_published' : 'announcement_edited', data.id, { changes: updates });
    res.json({ ...(await withAnnouncementStats([data]))[0], warning });
  } catch (error) { if (error.message?.includes('must be') || error.message?.includes('Invalid')) return res.status(400).json({ error: error.message }); next(error); }
});

router.delete('/admin/announcements/:id', async (req, res, next) => {
  try {
    const current = await supabaseAdmin.from('announcements').select('id, status').eq('id', req.params.id).single();
    if (current.error) return next(current.error);
    const operation = current.data.status === 'draft' ? supabaseAdmin.from('announcements').delete().eq('id', req.params.id) : supabaseAdmin.from('announcements').update({ status: 'archived' }).eq('id', req.params.id);
    const { error } = await operation;
    if (error) return next(error);
    await auditAnnouncement(req.user.id, current.data.status === 'draft' ? 'announcement_deleted' : 'announcement_archived', req.params.id);
    res.status(204).end();
  } catch (error) { next(error); }
});

router.post('/admin/announcements/test-email', async (req, res, next) => {
  try {
    const settings = await getGymSettings();
    if (!req.profile.email) return res.status(400).json({ error: 'The logged-in admin has no email address.' });
    const input = announcementInput({ title: req.body?.title, body: req.body?.body, send_email: true });
    const result = await sendEmail({ recipient: req.profile.email, emailType: 'announcement', payload: { ...input, memberName: req.profile.full_name, gymName: settings.gym_name || 'FITMETRICS', replyTo: settings.email || null } });
    res.json({ ok: true, recipient: req.profile.email, provider: result.provider });
  } catch (error) { next(error); }
});

router.get('/admin/settings', async (_req, res, next) => {
  try {
    res.json(await getGymSettings());
  } catch (error) { next(error); }
});

router.get('/admin/email-status', async (_req, res, next) => {
  try {
    const start = dayStart();
    const end = nextDayStart();
    const countSent = async (provider) => {
      const result = await supabaseAdmin.from('email_log').select('id', { count: 'exact', head: true }).eq('status', 'sent').eq('provider', provider).gte('sent_at', start).lt('sent_at', end);
      if (result.error) throw result.error;
      return result.count || 0;
    };
    const countStatus = async (status) => {
      const result = await supabaseAdmin.from('email_log').select('id', { count: 'exact', head: true }).eq('status', status);
      if (result.error) throw result.error;
      return result.count || 0;
    };
    res.json({
      date: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date()),
      dailyLimit: Number(process.env.EMAIL_DAILY_LIMIT || 400),
      providers: {
        primary: { sent: await countSent('primary'), cap: Number(process.env.EMAIL_DAILY_LIMIT_PRIMARY || 280) },
        backup: { sent: await countSent('backup'), cap: Number(process.env.EMAIL_DAILY_LIMIT_BACKUP || 180) },
      },
      transactionalReserve: Number(process.env.EMAIL_TRANSACTIONAL_RESERVE || 100),
      queued: await countStatus('queued'),
      failed: await countStatus('failed'),
    });
  } catch (error) { next(error); }
});

router.patch('/admin/settings', async (req, res, next) => {
  try {
    const current = await getGymSettings();
    const updates = validateSettings(req.body, current);
    const changed = Object.fromEntries(Object.entries(updates).filter(([key, value]) => JSON.stringify(current[key]) !== JSON.stringify(value)));
    if (Object.keys(changed).length === 0) return res.json(current);
    const { data, error } = await supabaseAdmin.from('gym_settings').update({ ...updates, updated_by: req.user.id }).eq('id', true).select().single();
    if (error) return next(error);
    const { error: auditError } = await supabaseAdmin.from('audit_log').insert({ actor_id: req.user.id, action: 'settings_updated', entity_type: 'gym_settings', details: { changes: Object.fromEntries(Object.keys(changed).map((key) => [key, { from: current[key] ?? null, to: changed[key] }])) } });
    if (auditError) return next(auditError);
    clearSettingsCache();
    res.json(data);
  } catch (error) {
    if (error instanceof SettingsValidationError) return res.status(400).json({ error: error.message });
    next(error);
  }
});

router.get('/admin/system-info', async (_req, res, next) => {
  try {
    const require = createRequire(import.meta.url);
    const packageJson = require('../../package.json');
    const [{ data: size, error: sizeError }, { data: lastBackup, error: backupError }] = await Promise.all([
      supabaseAdmin.rpc('get_database_size_bytes'),
      supabaseAdmin.from('maintenance_backups').select('*').eq('status', 'completed').order('completed_at', { ascending: false }).limit(1).maybeSingle(),
    ]);
    if (sizeError) return next(sizeError);
    if (backupError) return next(backupError);
    res.json({ version: packageJson.version, databaseSizeBytes: Number(size || 0), databaseLimitBytes: Number(process.env.DB_PLAN_LIMIT_MB || 500) * 1024 * 1024, lastBackup });
  } catch (error) { next(error); }
});

router.get('/admin/maintenance/backups', async (_req, res, next) => {
  try {
    const { data, error } = await supabaseAdmin.from('maintenance_backups').select('*').order('created_at', { ascending: false }).limit(50);
    if (error) return next(error);
    res.json(data);
  } catch (error) { next(error); }
});

router.post('/admin/maintenance/backups', backupLimiter, async (req, res, next) => {
  try {
    const tables = ['profiles', 'member_details', 'memberships', 'membership_plans', 'payments', 'attendance', 'walk_in_visits', 'announcements', 'notifications', 'promos', 'gym_settings', 'audit_log'];
    const summary = {};
    const files = {};
    for (const table of tables) {
      const { data, error } = await supabaseAdmin.from(table).select('*');
      if (error) throw error;
      summary[table] = data?.length || 0;
      files[`${table}.csv`] = csv(data || []);
    }
    const archive = zip(files);
    const { data: backup, error } = await supabaseAdmin.from('maintenance_backups').insert({ provider: 'data-export', status: 'completed', requested_by: req.user.id, summary, started_at: new Date().toISOString(), completed_at: new Date().toISOString() }).select().single();
    if (error) return next(error);
    const { error: auditError } = await supabaseAdmin.from('audit_log').insert({ actor_id: req.user.id, action: 'data_exported', entity_type: 'maintenance_backup', entity_id: backup.id, details: { summary } });
    if (auditError) return next(auditError);
    res.status(200).set({ 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="fitmetrics-data-export-${new Date().toISOString().slice(0, 10)}.zip"` }).send(archive);
  } catch (error) {
    await supabaseAdmin.from('maintenance_backups').insert({ provider: 'data-export', status: 'failed', requested_by: req.user.id, error: error.message, completed_at: new Date().toISOString() });
    next(error);
  }
});

export default router;
