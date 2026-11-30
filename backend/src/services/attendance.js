import { supabaseAdmin } from '../config/supabase.js';
import { dayStart, nextDayStart, today } from '../utils/time.js';
import { evaluateCheckinEligibility } from '../lib/checkinEligibility.js';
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
  const now = new Date();
  const currentDate = today(now);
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
  const [membershipResult, sameDayResult, openResult] = await Promise.all([
    supabaseAdmin.from('memberships')
      .select('id, start_date, end_date, status, membership_plans(name)')
      .eq('member_id', memberId)
      .order('end_date', { ascending: false }),
    supabaseAdmin.from('attendance')
      .select('id, check_out_at, status')
      .eq('member_id', memberId)
      .neq('status', 'cancelled')
      .gte('check_in_at', dayStart(now))
      .lt('check_in_at', nextDayStart(now)),
    supabaseAdmin.from('attendance')
      .select('id, check_out_at, status')
      .eq('member_id', memberId)
      .eq('status', 'open')
      .is('check_out_at', null),
  ]);
  if (membershipResult.error) throw membershipResult.error;
  if (sameDayResult.error) throw sameDayResult.error;
  if (openResult.error) throw openResult.error;

  const eligibility = evaluateCheckinEligibility({
    member,
    memberships: membershipResult.data || [],
    attendance: [...(openResult.data || []), ...(sameDayResult.data || [])],
    currentDate,
  });
  if (!eligibility.eligible) {
    const error = new Error(eligibility.reason);
    error.statusCode = ['already_in', 'checked_in_today'].includes(eligibility.status) ? 409 : 400;
    throw error;
  }
  const membership = eligibility.membership;
  const { data, error } = await supabaseAdmin.from('attendance').insert({
    member_id: memberId, membership_id: membership.id, method, recorded_by: recordedBy,
    device_id: deviceId, ip_hash: ipHash, user_agent: userAgent, source_qr_id: sourceQrId,
  }).select().single();
  if (error) {
    if (error.code === 'P0001' && /already has (?:an open check-in|a check-in for this date)/i.test(error.message || '')) {
      const conflict = new Error(/open check-in/i.test(error.message)
        ? 'This member already has an open check-in.'
        : 'This member already has a check-in today.');
      conflict.statusCode = 409;
      throw conflict;
    }
    throw error;
  }
  try {
    await notifyStaff({
      type: 'system',
      title: 'Member checked in',
      message: `A member checked in using ${method === 'qr_phone' ? 'phone QR check-in' : method === 'qr' ? 'the gym QR code' : 'the front desk'}.`,
      meta: { member_id: memberId },
    });
  } catch (notificationError) {
    console.error(`Attendance ${data.id} was recorded, but staff notification failed (${notificationError.name || 'Error'}).`);
  }
  return {
    ...data,
    member: { id: member.id, full_name: member.full_name, email: member.email },
    plan_name: membership.membership_plans?.name || 'Current plan',
    membership,
  };
};
