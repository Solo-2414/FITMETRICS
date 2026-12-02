export const CHECKIN_FAILURE_OUTCOMES = ['not_found', 'rate_limited', 'wrong_code'];
export const CHECKIN_FAILURE_LIMITS = {
  phone_hash: 5,
  ip_hash: 30,
  qr_id: 100,
};
export const PUBLIC_CHECKIN_REQUEST_LIMIT = 120;

export const tooManyCheckinFailures = async ({ supabase, column, value, qrId }) => {
  const query = supabase.from('checkin_attempts').select('id', { count: 'exact', head: true })
    .gte('created_at', new Date(Date.now() - 10 * 60 * 1000).toISOString())
    .in('outcome', CHECKIN_FAILURE_OUTCOMES);
  const scoped = column === 'qr_id' ? query.eq(column, qrId) : query.eq(column, value);
  const result = await scoped;
  if (result.error) throw result.error;
  return (result.count || 0) >= CHECKIN_FAILURE_LIMITS[column];
};
