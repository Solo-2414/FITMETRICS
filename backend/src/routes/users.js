import { Router } from 'express';
import multer from 'multer';
import { supabaseAdmin } from '../config/supabase.js';
import { supabaseAuth } from '../config/supabase.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { getGymSettings } from '../services/maintenance.js';
import { getActiveMemberCount, getMembershipState } from '../services/membershipState.js';
import { today } from '../utils/time.js';

const router = Router();
const ROLES = ['admin', 'clerk', 'member'];
const STATUSES = ['active', 'inactive', 'suspended'];
const DISPLAY_STATUSES = [
  ...STATUSES,
  'expired',
  'upcoming',
  'no_membership',
  'frozen',
  'cancelled',
];
// Same rule as your Forgot Password screen: 8+ chars and a number or symbol
const emailOk = (e) => typeof e === 'string' && /^\S+@\S+\.\S+$/.test(e);
const usernameOk = (u) =>
  typeof u === 'string' && /^[a-z0-9][a-z0-9._-]{2,31}$/.test(u.trim().toLowerCase());
const avatarUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, callback) =>
    callback(null, ['image/jpeg', 'image/png'].includes(file.mimetype)),
});
const passwordOk = (p) =>
  typeof p === 'string' && p.length >= 8 && /[0-9!@#$%^&*(),.?":{}|<>]/.test(p);
const requireAdmin = (req, res, next) => {
  if (req.profile.role !== 'admin') {
    return res
      .status(403)
      .json({
        error: `Manage Users requires an admin account. Current account role: ${req.profile.role}.`,
      });
  }
  next();
};
const memberDisplayStatus = (profile, memberships, currentDate) => {
  if (profile.role !== 'member') return profile.status;
  const activeMemberships = memberships.filter((membership) => membership.status === 'active');
  if (activeMemberships.some((membership) => (
    membership.start_date <= currentDate && membership.end_date >= currentDate
  ))) return 'active';
  if (activeMemberships.some((membership) => membership.start_date > currentDate)) return 'upcoming';
  const latest = [...memberships].sort((a, b) => (
    String(b.created_at || b.start_date || '').localeCompare(String(a.created_at || a.start_date || ''))
  ))[0];
  if (!latest) return 'no_membership';
  if (latest.status === 'expired' || (latest.status === 'active' && latest.end_date < currentDate)) {
    return 'expired';
  }
  return latest.status;
};

// GET /api/me  -> the logged-in user's profile
router.get('/me', requireAuth, async (req, res, next) => {
  try {
<<<<<<< HEAD
    const { data, error } = await supabaseAdmin
      .from('profiles')
      .select('*')
      .eq('id', req.user.id)
      .single();
    if (error) return next(error);

    if (data.role !== 'member') return res.json(data);
    const details = await supabaseAdmin
      .from('member_details')
      .select('notes, emergency_contact_relationship')
      .eq('member_id', req.user.id)
      .maybeSingle();
    if (details.error) return next(details.error);
    res.json({
      ...data,
      emergency_contact_relationship: details.data?.emergency_contact_relationship || '',
      health_notes: details.data?.notes || '',
=======
    const [profileResult, detailsResult] = await Promise.all([
      supabaseAdmin.from('profiles').select('*').eq('id', req.user.id).single(),
      supabaseAdmin.from('member_details')
        .select('emergency_contact_relationship, health_notes')
        .eq('member_id', req.user.id)
        .maybeSingle(),
    ]);
    const failure = [profileResult, detailsResult].find((result) => result.error);
    if (failure) return next(failure.error);
    res.json({
      ...profileResult.data,
      emergency_contact_relationship: detailsResult.data?.emergency_contact_relationship || '',
      health_notes: detailsResult.data?.health_notes || '',
>>>>>>> origin/main-deployment
    });
  } catch (error) {
    next(error);
  }
});

router.patch('/me', requireAuth, async (req, res, next) => {
<<<<<<< HEAD
  try {
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return res.status(400).json({ error: 'Profile updates must be an object.' });
    }

    const allowed = new Set([
      'full_name', 'email', 'phone', 'gender', 'emergency_contact_name',
      'emergency_contact_relationship', 'emergency_contact_phone', 'health_notes',
      'avatar_url', 'profile_photo', 'remove_avatar',
    ]);
    if (Object.keys(body).some((key) => !allowed.has(key))) {
      return res.status(400).json({ error: 'The profile update contains unsupported fields.' });
    }

    const currentResult = await supabaseAdmin
      .from('profiles')
      .select('id, role, email, emergency_contact_name, emergency_contact_phone')
      .eq('id', req.user.id)
      .single();
    if (currentResult.error) return next(currentResult.error);
    const currentProfile = currentResult.data;
    const profileUpdates = {};
    const detailUpdates = {};
    const has = (key) => Object.prototype.hasOwnProperty.call(body, key);
    const cleanText = (value) => typeof value === 'string'
      && !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(value);
    const normalizePhone = (value) => {
      if (typeof value !== 'string') return null;
      const trimmed = value.trim();
      if (/^09\d{9}$/.test(trimmed)) return trimmed;
      if (/^\+?639\d{9}$/.test(trimmed)) return `0${trimmed.replace(/^\+?63/, '')}`;
      return null;
    };

    if (has('email')) {
      if (!cleanText(body.email) || body.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email.trim())) {
        return res.status(422).json({ error: 'Enter a valid email address.' });
      }
      if (body.email.trim().toLowerCase() !== String(currentProfile.email || '').trim().toLowerCase()) {
        return res.status(422).json({ error: 'Email changes are not available in this profile form.' });
      }
    }
    if (has('full_name')) {
      const value = typeof body.full_name === 'string' ? body.full_name.trim() : '';
      if (!cleanText(value) || value.length < 2 || value.length > 120 || !/^[\p{L}\p{M}][\p{L}\p{M} .'-]*$/u.test(value)) {
        return res.status(422).json({ error: 'Full name must be between 2 and 120 characters.' });
      }
      profileUpdates.full_name = value;
    }
    if (has('phone')) {
      const value = normalizePhone(body.phone);
      if (!value) return res.status(422).json({ error: 'Enter a valid Philippine mobile number.' });
      profileUpdates.phone = value;
    }
    if (has('gender')) {
      const value = typeof body.gender === 'string' ? body.gender.trim().toLowerCase() : '';
      if (!['male', 'female', 'other'].includes(value)) {
        return res.status(422).json({ error: 'Choose a valid gender.' });
      }
      profileUpdates.gender = value[0].toUpperCase() + value.slice(1);
    }
    if (has('emergency_contact_name')) {
      const value = typeof body.emergency_contact_name === 'string' ? body.emergency_contact_name.trim() : '';
      if (!cleanText(value) || value.length > 80 || (value && !/^[\p{L}\p{M}][\p{L}\p{M} .'-]*$/u.test(value))) {
        return res.status(422).json({ error: 'Emergency contact name must use up to 80 letters, spaces, apostrophes, periods, or hyphens.' });
      }
      profileUpdates.emergency_contact_name = value || null;
    }
    if (has('emergency_contact_phone')) {
      const rawValue = body.emergency_contact_phone == null
        ? ''
        : typeof body.emergency_contact_phone === 'string' ? body.emergency_contact_phone.trim() : null;
      const value = rawValue === '' ? null : normalizePhone(rawValue);
      if (value === null && rawValue !== '') return res.status(422).json({ error: 'Enter a valid emergency contact mobile number.' });
      profileUpdates.emergency_contact_phone = value;
    }
    if (has('emergency_contact_relationship')) {
      const value = typeof body.emergency_contact_relationship === 'string'
        ? body.emergency_contact_relationship.trim()
        : null;
      if (value === null || !cleanText(value) || value.length > 80) {
        return res.status(422).json({ error: 'Relationship must be 80 characters or fewer.' });
      }
      detailUpdates.emergency_contact_relationship = value || null;
    }
    if (has('health_notes')) {
      if (!cleanText(body.health_notes) || body.health_notes.length > 1000) {
        return res.status(422).json({ error: 'Health notes must be 1,000 characters or fewer.' });
      }
      detailUpdates.notes = body.health_notes.trim() || null;
    }
    if (['emergency_contact_name', 'emergency_contact_phone', 'emergency_contact_relationship'].some(has)) {
      const nextName = has('emergency_contact_name')
        ? profileUpdates.emergency_contact_name
        : currentProfile.emergency_contact_name;
      const nextPhone = has('emergency_contact_phone')
        ? profileUpdates.emergency_contact_phone
        : currentProfile.emergency_contact_phone;
      if (Boolean(nextName) !== Boolean(nextPhone)) {
        return res.status(422).json({ error: 'Provide both an emergency contact name and phone number, or leave both blank.' });
      }
    }
    const avatarValue = has('avatar_url') ? body.avatar_url : body.profile_photo;
    if (has('avatar_url') || has('profile_photo')) {
      if (has('avatar_url') && has('profile_photo') && body.avatar_url !== body.profile_photo) {
        return res.status(422).json({ error: 'Profile photo fields do not match.' });
      }
      if (body.remove_avatar === true) {
        profileUpdates.avatar_url = null;
      } else if (avatarValue === null) {
        profileUpdates.avatar_url = null;
      } else if (
        typeof avatarValue !== 'string'
        || avatarValue.length > 7100000
        || !/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(avatarValue)
      ) {
        return res.status(422).json({ error: 'Profile photo must be a supported image under 5MB.' });
      } else {
        profileUpdates.avatar_url = avatarValue;
      }
    } else if (has('remove_avatar')) {
      if (body.remove_avatar !== true) return res.status(422).json({ error: 'Invalid profile photo removal request.' });
      profileUpdates.avatar_url = null;
    }
    if (has('remove_avatar') && typeof body.remove_avatar !== 'boolean') {
      return res.status(422).json({ error: 'Invalid profile photo removal request.' });
    }
    if (Object.keys(detailUpdates).length && currentProfile.role !== 'member') {
      return res.status(403).json({ error: 'Only member profiles can update member details.' });
    }
    if (!Object.keys(profileUpdates).length && !Object.keys(detailUpdates).length) {
      return res.status(400).json({ error: 'Nothing to update.' });
    }

    let updatedProfile = currentProfile;
    if (Object.keys(profileUpdates).length) {
      const result = await supabaseAdmin
        .from('profiles')
        .update(profileUpdates)
        .eq('id', req.user.id)
        .select('*')
        .single();
      if (result.error) return next(result.error);
      updatedProfile = result.data;
    } else {
      const result = await supabaseAdmin
        .from('profiles')
        .select('*')
        .eq('id', req.user.id)
        .single();
      if (result.error) return next(result.error);
      updatedProfile = result.data;
    }

    let memberDetails = null;
    if (currentProfile.role === 'member' && Object.keys(detailUpdates).length) {
      const result = await supabaseAdmin
        .from('member_details')
        .update(detailUpdates)
        .eq('member_id', req.user.id)
        .select('notes, emergency_contact_relationship')
        .maybeSingle();
      if (result.error) return next(result.error);
      if (!result.data) return res.status(409).json({ error: 'Member details are unavailable for this account.' });
      memberDetails = result.data;
    } else if (currentProfile.role === 'member') {
      const result = await supabaseAdmin
        .from('member_details')
        .select('notes, emergency_contact_relationship')
        .eq('member_id', req.user.id)
        .maybeSingle();
      if (result.error) return next(result.error);
      memberDetails = result.data;
    }

    res.json({
      ...updatedProfile,
      ...(currentProfile.role === 'member' ? {
        emergency_contact_relationship: memberDetails?.emergency_contact_relationship || '',
        health_notes: memberDetails?.notes || '',
      } : {}),
    });
  } catch (error) {
    next(error);
  }
=======
  const allowed = [
    'full_name',
    'phone',
    'gender',
    'emergency_contact_name',
    'emergency_contact_phone',
    'avatar_url',
  ];
  const detailsAllowed = ['emergency_contact_relationship', 'health_notes'];
  const hasDetailsUpdates = detailsAllowed.some((key) => Object.hasOwn(req.body || {}, key));
  if (hasDetailsUpdates && req.profile.role !== 'member') {
    return res.status(403).json({ error: 'Only members can update their emergency relationship and health notes.' });
  }
  const detailsUpdates = {};
  for (const [key, maxLength] of [['emergency_contact_relationship', 80], ['health_notes', 2000]]) {
    if (!Object.hasOwn(req.body || {}, key)) continue;
    const value = req.body[key];
    if (value !== null && typeof value !== 'string') {
      return res.status(400).json({ error: `${key} must be text.` });
    }
    if (typeof value === 'string' && value.length > maxLength) {
      return res.status(400).json({ error: `${key} must be ${maxLength} characters or fewer.` });
    }
    detailsUpdates[key] = typeof value === 'string' && value.trim() ? value.trim() : null;
  }
  const updates = Object.fromEntries(
    allowed
      .filter((key) => Object.prototype.hasOwnProperty.call(req.body || {}, key))
      .map((key) => [key, req.body[key]]),
  );
  if (!Object.keys(updates).length && !Object.keys(detailsUpdates).length) {
    return res.status(400).json({ error: 'Nothing to update.' });
  }
  try {
    if (Object.keys(detailsUpdates).length) {
      const { data: memberDetails, error: detailsError } = await supabaseAdmin
        .from('member_details')
        .update(detailsUpdates)
        .eq('member_id', req.user.id)
        .select('member_id')
        .maybeSingle();
      if (detailsError) return next(detailsError);
      if (!memberDetails) return res.status(404).json({ error: 'Member details were not found.' });
    }
    const profileResult = Object.keys(updates).length
      ? await supabaseAdmin.from('profiles').update(updates).eq('id', req.user.id).select('*').single()
      : await supabaseAdmin.from('profiles').select('*').eq('id', req.user.id).single();
    if (profileResult.error) return next(profileResult.error);
    res.json({ ...profileResult.data, ...detailsUpdates });
  } catch (error) {
    next(error);
  }
>>>>>>> origin/main-deployment
});

router.post('/me/avatar', requireAuth, avatarUpload.single('avatar'), async (req, res, next) => {
  try {
    if (!req.file)
      return res.status(400).json({ error: 'A JPG or PNG avatar under 5MB is required.' });
    const extension = req.file.mimetype === 'image/png' ? 'png' : 'jpg';
    const path = `${req.user.id}/avatar.${extension}`;
    const upload = await supabaseAdmin.storage
      .from('avatars')
      .upload(path, req.file.buffer, { contentType: req.file.mimetype, upsert: true });
    if (upload.error) return next(upload.error);
    const { data: publicUrl } = supabaseAdmin.storage.from('avatars').getPublicUrl(path);
    const { data, error } = await supabaseAdmin
      .from('profiles')
      .update({ avatar_url: publicUrl.publicUrl })
      .eq('id', req.user.id)
      .select('*')
      .single();
    if (error) return next(error);
    res.json(data);
  } catch (error) {
    next(error);
  }
});

router.delete('/me/avatar', requireAuth, async (req, res, next) => {
  try {
    const paths = [`${req.user.id}/avatar.jpg`, `${req.user.id}/avatar.png`];
    const removal = await supabaseAdmin.storage.from('avatars').remove(paths);
    if (removal.error) return next(removal.error);
    const { data, error } = await supabaseAdmin
      .from('profiles')
      .update({ avatar_url: null })
      .eq('id', req.user.id)
      .select('*')
      .single();
    if (error) return next(error);
    res.json(data);
  } catch (error) {
    next(error);
  }
});

router.post('/me/password', requireAuth, async (req, res, next) => {
  try {
    const { current_password, new_password } = req.body || {};
    if (!passwordOk(new_password))
      return res
        .status(400)
        .json({ error: 'Password needs 8+ characters and a number or symbol.' });
    const { data: authUser } = await supabaseAdmin.auth.admin.getUserById(req.user.id);
    if (!authUser?.user?.email)
      return res.status(400).json({ error: 'Your account email is unavailable.' });
    const { error: verifyError } = await supabaseAuth.auth.signInWithPassword({
      email: authUser.user.email,
      password: current_password,
    });
    if (verifyError) return res.status(401).json({ error: 'Current password is incorrect.' });
    const { error } = await supabaseAdmin.auth.admin.updateUserById(req.user.id, {
      password: new_password,
    });
    if (error) return next(error);
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

// GET /api/users?role=&status=&search=   (admin: Manage Users page)
router.get('/users', requireAuth, requireAdmin, async (req, res) => {
  const { role, status, search } = req.query;
  let q = supabaseAdmin.from('profiles').select('*').order('created_at', { ascending: false });
  if (ROLES.includes(role)) q = q.eq('role', role);
  if (search) {
    const s = String(search).replace(/[%,()]/g, '');
    q = q.or(`full_name.ilike.%${s}%,email.ilike.%${s}%,username.ilike.%${s}%`);
  }
  const { data, error } = await q;
  if (error) return res.status(500).json({ error: error.message });
  const profiles = data || [];
  const memberIds = profiles
    .filter((profile) => profile.role === 'member')
    .map((profile) => profile.id);
  const membershipsResult = memberIds.length
    ? await supabaseAdmin
        .from('memberships')
        .select('member_id, status, start_date, end_date, created_at')
        .in('member_id', memberIds)
    : { data: [], error: null };
  if (membershipsResult.error)
    return res.status(500).json({ error: membershipsResult.error.message });
  const membershipsByMember = new Map(memberIds.map((id) => [id, []]));
  for (const membership of membershipsResult.data || []) {
    membershipsByMember.get(membership.member_id)?.push(membership);
  }
  const currentDate = today();
  const users = profiles.map((profile) => ({
    ...profile,
    display_status: memberDisplayStatus(
      profile,
      membershipsByMember.get(profile.id) || [],
      currentDate,
    ),
  }));
  const filteredUsers = !DISPLAY_STATUSES.includes(status)
    ? users
    : status === 'inactive' || status === 'suspended'
      ? users.filter((user) => user.status === status)
      : status === 'active'
        ? users.filter((user) => user.status === 'active' && user.display_status === 'active')
        : users.filter((user) => user.display_status === status);
  res.json(filteredUsers);
});

router.get('/users/summary', requireAuth, requireAdmin, async (_req, res, next) => {
  try {
    const [{ data, error }, activeMembers] = await Promise.all([
      supabaseAdmin.from('profiles').select('role'),
      getActiveMemberCount(),
    ]);
    if (error) return next(error);
    const rows = data || [];
    res.json({
      admins: rows.filter((row) => row.role === 'admin').length,
      clerks: rows.filter((row) => row.role === 'clerk').length,
      members: rows.filter((row) => row.role === 'member').length,
      active_members: activeMembers,
    });
  } catch (error) {
    next(error);
  }
});

router.get('/users/:id/details', requireAuth, requireAdmin, async (req, res) => {
  const { id } = req.params;
  const [profileResult, detailsResult, membershipsResult, membershipState] = await Promise.all([
    supabaseAdmin.from('profiles').select('*').eq('id', id).single(),
    supabaseAdmin.from('member_details').select('*').eq('member_id', id).maybeSingle(),
    supabaseAdmin
      .from('memberships')
      .select(
        'id, plan_id, start_date, end_date, status, coach_addon_amount, membership_plans(id, name, price, student_price, duration_days)',
      )
      .eq('member_id', id)
      .order('created_at', { ascending: false }),
    getMembershipState(id),
  ]);
  const failure = [profileResult, detailsResult, membershipsResult].find((result) => result.error);
  if (failure) return res.status(500).json({ error: failure.error.message });
  if (!profileResult.data) return res.status(404).json({ error: 'User not found.' });
  res.json({
    profile: profileResult.data,
    memberDetails: detailsResult.data,
    memberships: membershipsResult.data || [],
    membership: membershipState.current,
    next_membership: membershipState.queued[0] || null,
  });
});

// POST /api/users   (clerk: Member Registration / admin: add staff)
// Clerks may only create members. Admins may create any role.
router.post('/users', requireAuth, requireRole('admin', 'clerk'), async (req, res) => {
  const {
    email,
    username,
    password,
    full_name,
    phone,
    gender,
    emergency_contact_name,
    emergency_contact_phone,
  } = req.body || {};
  const role = req.body?.role || 'member';

  if (!ROLES.includes(role)) return res.status(400).json({ error: 'Invalid role.' });
  if (req.profile.role === 'clerk' && role !== 'member') {
    return res.status(403).json({ error: 'Clerks can only register members.' });
  }
  if (role === 'member' && !(await getGymSettings()).allow_member_registrations) {
    return res
      .status(403)
      .json({ error: 'Member registrations are currently disabled in gym settings.' });
  }
  if (!emailOk(email)) return res.status(400).json({ error: 'A valid email is required.' });
  if (username !== undefined && !usernameOk(username)) {
    return res
      .status(400)
      .json({
        error: 'Username must be 3-32 lowercase letters, numbers, dots, underscores, or hyphens.',
      });
  }
  if (!passwordOk(password)) {
    return res.status(400).json({ error: 'Password needs 8+ characters and a number or symbol.' });
  }
  if (!full_name?.trim()) return res.status(400).json({ error: 'Full name is required.' });

  const { data, error } = await supabaseAdmin.auth.admin.createUser({
    email: email.trim().toLowerCase(),
    password,
    email_confirm: true, // staff vouch for the email
    user_metadata: {
      username: username?.trim().toLowerCase(),
      full_name,
      phone,
      gender,
      emergency_contact_name,
      emergency_contact_phone,
    },
    app_metadata: { role }, // read by the DB trigger
  });

  if (error) {
    const dup = /already|registered|exists/i.test(error.message);
    return res
      .status(dup ? 409 : 400)
      .json({ error: dup ? 'That email is already registered.' : error.message });
  }

  // The profile trigger defaults to member when older migrations are still
  // installed, so persist the validated server-side role explicitly as well.
  const { error: profileRoleError } = await supabaseAdmin
    .from('profiles')
    .update({ role })
    .eq('id', data.user.id);
  if (profileRoleError) {
    await supabaseAdmin.auth.admin.deleteUser(data.user.id);
    return res
      .status(500)
      .json({
        error: `Account created but its role could not be assigned: ${profileRoleError.message}`,
      });
  }

  const { data: profile, error: profileError } = await supabaseAdmin
    .from('profiles')
    .select('*')
    .eq('id', data.user.id)
    .single();
  if (profileError) return res.status(500).json({ error: profileError.message });
  res.status(201).json(profile);
});

// PATCH /api/users/:id   (admin: change role / status)
router.patch('/users/:id', requireAuth, requireAdmin, async (req, res) => {
  const { id } = req.params;
  const { role, status, full_name, phone } = req.body || {};
  const updates = {};

  if (role !== undefined) {
    if (!ROLES.includes(role)) return res.status(400).json({ error: 'Invalid role.' });
    updates.role = role;
  }
  if (status !== undefined) {
    if (!STATUSES.includes(status)) return res.status(400).json({ error: 'Invalid status.' });
    updates.status = status;
  }
  if (full_name !== undefined) {
    if (typeof full_name !== 'string' || !full_name.trim() || full_name.length > 100)
      return res.status(400).json({ error: 'Full name must be 1-100 characters.' });
    updates.full_name = full_name.trim();
  }
  if (phone !== undefined) {
    if (typeof phone !== 'string' || phone.length > 30)
      return res.status(400).json({ error: 'Phone must be at most 30 characters.' });
    updates.phone = phone.trim();
  }
  if (!Object.keys(updates).length) return res.status(400).json({ error: 'Nothing to update.' });

  if (
    id === req.user.id &&
    (updates.role ||
      (updates.status && updates.status !== 'active') ||
      updates.full_name ||
      updates.phone)
  ) {
    return res
      .status(400)
      .json({ error: "You can't change your own role or deactivate yourself." });
  }

  const { data, error } = await supabaseAdmin
    .from('profiles')
    .update(updates)
    .eq('id', id)
    .select()
    .single();
  if (error)
    return res.status(error.code === 'PGRST116' ? 404 : 500).json({ error: error.message });

  // Block / unblock sign-in at the auth level too (stops token refresh)
  if (updates.status) {
    const { error: banError } = await supabaseAdmin.auth.admin.updateUserById(id, {
      ban_duration: updates.status === 'active' ? 'none' : '876000h',
    });
    if (banError) return res.status(500).json({ error: banError.message });
  }
  await supabaseAdmin.from('audit_log').insert({
    actor_id: req.user.id,
    action: 'user_updated',
    entity_type: 'profile',
    entity_id: id,
    details: updates,
  });
  res.json(data);
});

router.patch('/users/:id/membership', requireAuth, requireAdmin, async (req, res) => {
  const { membershipId, plan_id, start_date, end_date, status } = req.body || {};
  if (!membershipId || !plan_id)
    return res.status(400).json({ error: 'Membership and plan are required.' });
  const { data: plan, error: planError } = await supabaseAdmin
    .from('membership_plans')
    .select('id, duration_days')
    .eq('id', plan_id)
    .eq('active', true)
    .single();
  if (planError || !plan)
    return res.status(400).json({ error: 'The selected membership plan is not active.' });
  const updates = { plan_id };
  if (start_date) updates.start_date = start_date;
  if (end_date) updates.end_date = end_date;
  else if (start_date)
    updates.end_date = new Date(
      new Date(`${start_date}T00:00:00Z`).getTime() + plan.duration_days * 86400000,
    )
      .toISOString()
      .slice(0, 10);
  if (status) {
    if (!['active', 'expired', 'cancelled', 'frozen'].includes(status))
      return res.status(400).json({ error: 'Invalid membership status.' });
    updates.status = status;
  }
  const { data, error } = await supabaseAdmin
    .from('memberships')
    .update(updates)
    .eq('id', membershipId)
    .eq('member_id', req.params.id)
    .select(
      'id, plan_id, start_date, end_date, status, coach_addon_amount, membership_plans(id, name, price, student_price, duration_days)',
    )
    .single();
  if (error)
    return res.status(error.code === 'PGRST116' ? 404 : 400).json({ error: error.message });
  res.json(data);
});

router.delete('/users/:id', requireAuth, requireAdmin, async (req, res) => {
  if (req.params.id === req.user.id)
    return res.status(400).json({ error: 'You cannot delete your own account.' });
  const { data: target, error: targetError } = await supabaseAdmin
    .from('profiles')
    .select('id, role')
    .eq('id', req.params.id)
    .single();
  if (targetError || !target) return res.status(404).json({ error: 'User not found.' });
  const [memberships, payments] = await Promise.all([
    supabaseAdmin
      .from('memberships')
      .select('id', { count: 'exact', head: true })
      .eq('member_id', req.params.id),
    supabaseAdmin
      .from('payments')
      .select('id', { count: 'exact', head: true })
      .eq('member_id', req.params.id),
  ]);
  if (memberships.error || payments.error)
    return res.status(500).json({ error: 'Could not verify account dependencies.' });
  if ((memberships.count || 0) > 0 || (payments.count || 0) > 0) {
    return res
      .status(409)
      .json({
        error:
          'This account has membership or payment history. Disable it instead to preserve gym records.',
      });
  }
  await supabaseAdmin.from('audit_log').insert({
    actor_id: req.user.id,
    action: 'user_deleted',
    entity_type: 'profile',
    entity_id: req.params.id,
    details: { role: target.role },
  });
  const { error } = await supabaseAdmin.auth.admin.deleteUser(req.params.id);
  if (error) return res.status(400).json({ error: error.message });
  res.status(204).end();
});

// POST /api/users/:id/password   (admin: set a new password for someone)
router.post('/users/:id/password', requireAuth, requireAdmin, async (req, res) => {
  const { password } = req.body || {};
  if (!passwordOk(password)) {
    return res.status(400).json({ error: 'Password needs 8+ characters and a number or symbol.' });
  }
  const { error } = await supabaseAdmin.auth.admin.updateUserById(req.params.id, { password });
  if (error) return res.status(400).json({ error: error.message });
  res.json({ ok: true });
});

router.post('/users/:id/password-reset', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    if (req.params.id === req.user.id)
      return res
        .status(400)
        .json({ error: 'Use the self-service password reset flow for your own account.' });
    const { data: target, error: targetError } = await supabaseAdmin
      .from('profiles')
      .select('email')
      .eq('id', req.params.id)
      .single();
    if (targetError || !target?.email)
      return res.status(404).json({ error: 'User email not found.' });
    const { error } = await supabaseAdmin.auth.admin.generateLink({
      type: 'recovery',
      email: target.email,
    });
    if (error) return next(error);
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

export default router;
