create table if not exists public.admin_trusted_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  device_hash text not null check (device_hash ~ '^[a-f0-9]{64}$'),
  label varchar(80) not null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz not null default now(),
  expires_at timestamptz not null,
  unique (user_id, device_hash),
  check (expires_at > created_at)
);

create index if not exists admin_trusted_devices_user_hash_expiry_idx
  on public.admin_trusted_devices (user_id, device_hash, expires_at);

alter table public.admin_trusted_devices enable row level security;
revoke all on public.admin_trusted_devices from public, anon, authenticated;
grant all on public.admin_trusted_devices to service_role;

drop policy if exists admin_trusted_devices_service_role on public.admin_trusted_devices;
create policy admin_trusted_devices_service_role on public.admin_trusted_devices
  for all to service_role using (true) with check (true);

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
    select 1 from public.admin_face_enrollments where user_id = p_user_id
  ) into face_enrolled;

  if face_enrolled and p_device_hash ~ '^[a-f0-9]{64}$' then
    update public.admin_trusted_devices
    set last_used_at = p_now,
        expires_at = p_now + make_interval(days => p_trust_days)
    where user_id = p_user_id
      and device_hash = p_device_hash
      and expires_at > p_now
    returning admin_trusted_devices.expires_at into trusted_expiry;
  end if;

  return query select face_enrolled, trusted_expiry is not null, trusted_expiry;
end;
$$;

revoke all on function public.check_admin_device_trust(uuid, text, timestamptz, integer)
  from public, anon, authenticated;
grant execute on function public.check_admin_device_trust(uuid, text, timestamptz, integer)
  to service_role;
