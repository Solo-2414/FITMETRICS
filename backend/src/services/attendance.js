import { supabaseAdmin } from '../config/supabase.js';
import { dayStart, today } from '../utils/time.js';
import { notifyStaff } from './notify.js';

export const getOpenMemberAttendanceCount = async () => {
  const { count, error } = await supabaseAdmin.from('attendance')
    .select('id', { count: 'exact', head: true })
    .not('member_id', 'is', null)
    .eq('status', 'open')
    .is('check_out_at', null)
    .gte('check_in_at', dayStart());
  if (error) throw error;
  return count ?? 0;
};

export const checkInMember = async ({
  memberId, method, recordedBy = null, deviceId = null, ipHash = null, userAgent = null, sourceQrId = null,
}) => {
  const { data: member, error: memberError } = await supabaseAdmin.from('profiles')
    .select('id, full_name, email, role, status')
    .eq('id', memberId)
    .maybeSingle();
  if (memberError) throw memberError;
  if (!member || member.role !== 'member') {
    const error = new Error('Member not found.');
    error.statusCode = 404;
    throw error;
  }
  if (member.status !== 'active') {
    const error = new Error('This member account is not active.');
    error.statusCode = 400;
    throw error;
  }

  const { data: membership, error: membershipError } = await supabaseAdmin.from('memberships')
    .select('id, end_date, status, membership_plans(name)')
    .eq('member_id', memberId)
    .eq('status', 'active')
    .lte('start_date', today())
    .gte('end_date', today())
    .order('end_date', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (membershipError) throw membershipError;
  if (!membership) {
    const error = new Error('This member does not have a current active membership.');
    error.statusCode = 400;
    throw error;
  }
  const utcDate = new Date().toISOString().slice(0, 10);
  const utcDateEnd = new Date(`${utcDate}T00:00:00.000Z`);
  utcDateEnd.setUTCDate(utcDateEnd.getUTCDate() + 1);
  const { data: sameDayCheckIn, error: sameDayError } = await supabaseAdmin.from('attendance')
    .select('id')
    .eq('member_id', memberId)
    .neq('status', 'cancelled')
    .gte('check_in_at', `${utcDate}T00:00:00.000Z`)
    .lt('check_in_at', utcDateEnd.toISOString())
    .limit(1)
    .maybeSingle();
  if (sameDayError) throw sameDayError;
  if (sameDayCheckIn) {
    const error = new Error('This member already has a check-in for today.');
    error.statusCode = 409;
    throw error;
  }

  const { data: openCheckIn, error: openError } = await supabaseAdmin.from('attendance')
    .select('id').eq('member_id', memberId).is('check_out_at', null).eq('status', 'open').limit(1).maybeSingle();
  if (openError) throw openError;
  if (openCheckIn) {
    const error = new Error('This member already has an open check-in.');
    error.statusCode = 409;
    throw error;
  }
  const { data, error } = await supabaseAdmin.from('attendance').insert({
    member_id: memberId, membership_id: membership.id, method, recorded_by: recordedBy,
    device_id: deviceId, ip_hash: ipHash, user_agent: userAgent, source_qr_id: sourceQrId,
  }).select().single();
  if (error) throw error;
  await notifyStaff({
    type: 'system',
    title: 'Member checked in',
    message: `A member checked in using ${method === 'qr_phone' ? 'phone QR check-in' : method === 'qr' ? 'the gym QR code' : 'the front desk'}.`,
    meta: { member_id: memberId },
  });
  return {
    ...data,
    member: { id: member.id, full_name: member.full_name, email: member.email },
    plan_name: membership.membership_plans?.name || 'Current plan',
    membership,
  };
};
