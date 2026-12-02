import { supabaseAdmin } from '../config/supabase.js';
import { today } from '../utils/time.js';

const stateFor = (rows, date) => {
  const active = (rows || []).filter((row) => row.status === 'active');
  const current = active
    .filter((row) => row.start_date <= date && row.end_date >= date)
    .sort((a, b) => b.end_date.localeCompare(a.end_date))[0] || null;
  const queued = active
    .filter((row) => row.start_date > date)
    .sort((a, b) => a.start_date.localeCompare(b.start_date));
  const lastExpired = (rows || [])
    .filter((row) => row.status === 'expired' || (row.status === 'active' && row.end_date < date))
    .sort((a, b) => b.end_date.localeCompare(a.end_date))[0] || null;
  return { current, queued, last_expired: lastExpired };
};

export const getMembershipState = async (memberIdOrIds) => {
  const ids = Array.isArray(memberIdOrIds) ? memberIdOrIds : [memberIdOrIds];
  const validIds = ids.filter(Boolean);
  if (!validIds.length) return Array.isArray(memberIdOrIds) ? new Map() : { current: null, queued: [], last_expired: null };
  const { data, error } = await supabaseAdmin
    .from('memberships')
    .select('*, membership_plans(*), coaches(*)')
    .in('member_id', validIds)
    .order('start_date', { ascending: true });
  if (error) throw error;
  const grouped = new Map(validIds.map((id) => [id, []]));
  for (const row of data || []) grouped.get(row.member_id)?.push(row);
  if (Array.isArray(memberIdOrIds)) {
    return new Map(validIds.map((id) => [id, stateFor(grouped.get(id), today())]));
  }
  return stateFor(grouped.get(validIds[0]), today());
};

export const isMembershipExpired = async (memberId) => {
  const currentDate = today();
  const validMembership = await supabaseAdmin.from('memberships').select('id')
    .eq('member_id', memberId).eq('status', 'active').gte('end_date', currentDate)
    .limit(1).maybeSingle();
  if (validMembership.error) throw validMembership.error;
  if (validMembership.data) return false;

  const expiredMembership = await supabaseAdmin.from('memberships').select('id')
    .eq('member_id', memberId)
    .or(`status.eq.expired,and(status.eq.active,end_date.lt.${currentDate})`)
    .limit(1).maybeSingle();
  if (expiredMembership.error) throw expiredMembership.error;
  return Boolean(expiredMembership.data);
};

export const MEMBERSHIP_EXPIRED_MESSAGE = 'Your membership has expired. Please renew your membership to access your account.';

export const getActiveMemberCount = async (currentDate = today()) => {
  const { data, error } = await supabaseAdmin.from('memberships')
    .select('member_id, profiles!memberships_member_id_fkey(status)')
    .eq('status', 'active')
    .lte('start_date', currentDate)
    .gte('end_date', currentDate);
  if (error) throw error;
  return new Set((data || [])
    .filter((membership) => membership.profiles?.status === 'active')
    .map((membership) => membership.member_id)).size;
};

export const getQueuedMemberIds = async (currentDate = today()) => {
  const { data, error } = await supabaseAdmin.from('memberships')
    .select('member_id, profiles!memberships_member_id_fkey(status)')
    .eq('status', 'active')
    .gt('start_date', currentDate);
  if (error) throw error;
  return new Set((data || [])
    .filter((membership) => membership.profiles?.status === 'active')
    .map((membership) => membership.member_id));
};

export { stateFor };
