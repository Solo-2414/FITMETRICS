create or replace function public.check_admin_device_trust(
  p_user_id uuid,
  p_device_hash text,
  p_now timestamptz,
  p_trust_days integer
)
returns table (enrolled boolean, trusted boolean, expires_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  face_enrolled boolean;
  trusted_expiry timestamptz;
begin
  if p_user_id is null or p_now is null or p_trust_days is null or p_trust_days not between 1 and 365 then
    raise exception 'Invalid admin device trust arguments.';
  end if;

  select exists (
    select 1
    from public.admin_face_enrollments as enrollment
    where enrollment.user_id = p_user_id
  ) into face_enrolled;

  if face_enrolled and p_device_hash ~ '^[a-f0-9]{64}$' then
    update public.admin_trusted_devices as trusted_device
    set last_used_at = p_now,
        expires_at = p_now + make_interval(days => p_trust_days)
    where trusted_device.user_id = p_user_id
      and trusted_device.device_hash = p_device_hash
      and trusted_device.expires_at > p_now
      and trusted_device.last_used_at < p_now - interval '1 hour'
    returning trusted_device.expires_at into trusted_expiry;

    if not found then
      select trusted_device.expires_at
      into trusted_expiry
      from public.admin_trusted_devices as trusted_device
      where trusted_device.user_id = p_user_id
        and trusted_device.device_hash = p_device_hash
        and trusted_device.expires_at > p_now;
    end if;
  end if;

  return query select face_enrolled, trusted_expiry is not null, trusted_expiry;
end;
$$;

revoke all on function public.check_admin_device_trust(uuid, text, timestamptz, integer)
  from public, anon, authenticated;
grant execute on function public.check_admin_device_trust(uuid, text, timestamptz, integer)
  to service_role;
