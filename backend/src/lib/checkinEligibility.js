import { today } from '../utils/time.js';

const dateDifference = (later, earlier) => {
  const laterTime = Date.parse(`${later}T00:00:00Z`);
  const earlierTime = Date.parse(`${earlier}T00:00:00Z`);
  return Number.isFinite(laterTime) && Number.isFinite(earlierTime)
    ? Math.round((laterTime - earlierTime) / 86400000)
    : null;
};

export const evaluateCheckinEligibility = ({
  member,
  memberships = [],
  attendance = [],
  currentDate = today(),
}) => {
  if (!member || member.role !== 'member') {
    return { eligible: false, status: 'not_found', reason: 'Member not found.' };
  }
  if (member.status === 'suspended') {
    return { eligible: false, status: 'suspended', reason: 'This member is suspended.' };
  }
  if (member.status !== 'active') {
    return { eligible: false, status: 'inactive', reason: 'This member account is not active.' };
  }

  const activeMemberships = memberships.filter((row) => row.status === 'active');
  const current = activeMemberships
    .filter((row) => row.start_date <= currentDate && row.end_date >= currentDate)
    .sort((a, b) => b.end_date.localeCompare(a.end_date))[0] || null;
  const queued = activeMemberships
    .filter((row) => row.start_date > currentDate)
    .sort((a, b) => a.start_date.localeCompare(b.start_date))[0] || null;
  const lastExpired = activeMemberships
    .filter((row) => row.end_date < currentDate)
    .sort((a, b) => b.end_date.localeCompare(a.end_date))[0] || null;

  if (!current) {
    if (queued) {
      return { eligible: false, status: 'not_started', reason: "This member's membership has not started yet." };
    }
    if (lastExpired) {
      return { eligible: false, status: 'expired', reason: "This member's membership has expired." };
    }
    return { eligible: false, status: 'no_plan', reason: 'This member does not have a current active membership.' };
  }

  if (attendance.some((row) => row.status === 'open' && !row.check_out_at)) {
    return { eligible: false, status: 'already_in', reason: 'This member already has an open check-in.' };
  }
  if (attendance.some((row) => row.status !== 'cancelled')) {
    return { eligible: false, status: 'checked_in_today', reason: 'This member already has a check-in today.' };
  }

  const daysRemaining = dateDifference(current.end_date, currentDate);
  return {
    eligible: true,
    status: daysRemaining !== null && daysRemaining < 7 ? 'expiring' : 'active',
    reason: '',
    membership: current,
  };
};
