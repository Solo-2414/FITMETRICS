-- =====================================================================
-- FITMETRICS : auth & accounts schema  (run in Supabase > SQL Editor)
-- Roles match your frontend: admin (owner), clerk (desk staff), member
-- =====================================================================

create type public.user_role   as enum ('admin', 'clerk', 'member');
create type public.user_status as enum ('active', 'inactive', 'suspended');

create table public.profiles (
  id                       uuid primary key references auth.users(id) on delete cascade,
  email                    text,
  full_name                text,
  phone                    text,
  gender                   text,
  emergency_contact_name   text,
  emergency_contact_phone  text,
  avatar_url               text,
  role                     public.user_role   not null default 'member',
  status                   public.user_status not null default 'active',
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now()
);

create index profiles_role_idx   on public.profiles (role);
create index profiles_status_idx on public.profiles (status);

-- ---------------------------------------------------------------------
-- Auto-create a profile for every new auth user.
-- Role is read from app_metadata (only the server / service_role can set
-- it; a user can NEVER set it themselves). Everything else is user_metadata.
-- ---------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (
    id, email, full_name, phone, gender,
    emergency_contact_name, emergency_contact_phone, role
  )
  values (
    new.id,
    new.email,
    new.raw_user_meta_data ->> 'full_name',
    new.raw_user_meta_data ->> 'phone',
    new.raw_user_meta_data ->> 'gender',
    new.raw_user_meta_data ->> 'emergency_contact_name',
    new.raw_user_meta_data ->> 'emergency_contact_phone',
    coalesce((new.raw_app_meta_data ->> 'role')::public.user_role, 'member')
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- keep updated_at fresh
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end; $$;

create trigger profiles_touch before update on public.profiles
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------
-- Role helpers for RLS policies on ALL future tables.
-- security definer => no recursive-RLS problems.
-- A suspended/inactive user has NO role, so every policy denies them.
-- ---------------------------------------------------------------------
create or replace function public.current_app_role()
returns public.user_role
language sql stable security definer
set search_path = public
as $$
  select role from public.profiles
  where id = auth.uid() and status = 'active';
$$;

create or replace function public.is_staff()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.current_app_role() in ('admin', 'clerk'), false);
$$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.current_app_role() = 'admin', false);
$$;

-- ---------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------
alter table public.profiles enable row level security;

create policy "read own profile"
  on public.profiles for select
  to authenticated
  using (id = auth.uid());

create policy "staff read all profiles"
  on public.profiles for select
  to authenticated
  using (public.is_staff());

create policy "update own profile"
  on public.profiles for update
  to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- Users may only edit harmless columns of their own profile.
-- role / status / email can only be changed by the backend (service_role).
revoke update on public.profiles from authenticated, anon;
grant  update (full_name, phone, gender,
               emergency_contact_name, emergency_contact_phone, avatar_url)
  on public.profiles to authenticated;

-- No insert/delete policies on purpose: profiles are created by the trigger
-- and managed by the backend only.

-- ---------------------------------------------------------------------
-- FIRST ADMIN (do once):
--   1. Supabase > Authentication > Users > "Add user" (tick Auto Confirm)
--   2. Then run, with that user's email:
--
--   update public.profiles set role = 'admin' where email = 'owner@example.com';
-- ---------------------------------------------------------------------

-- ---------------------------------------------------------------------
-- Admin face confirmation and trusted-device state
-- ---------------------------------------------------------------------
create table if not exists public.admin_face_enrollments (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  reference_image_path text not null,
  enrolled_at timestamptz not null default now(),
  consent_version text not null,
  consent_at timestamptz not null,
  id_doc_type text,
  id_last4 varchar(4) check (id_last4 is null or id_last4 ~ '^[A-Z0-9]{4}$'),
  id_name_match boolean,
  idanalyzer_decision text,
  facepp_band text check (facepp_band is null or facepp_band in ('strong', 'match', 'weak', 'none'))
);

create table if not exists public.admin_stepup_grants (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  session_id text not null,
  method text not null check (method in ('face', 'email_otp')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  check (expires_at > created_at)
);

create table if not exists public.admin_face_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('enroll', 'verify', 'otp')),
  outcome text not null check (outcome in ('pass', 'fail', 'provider_unavailable')),
  reason_codes text[] not null default '{}'
    check (reason_codes <@ array[
      'selfie_quality_low', 'liveness_failed', 'face_no_match', 'face_weak_match',
      'id_not_authentic', 'id_expired', 'id_name_mismatch', 'id_unreadable',
      'provider_unavailable', 'no_reference', 'locked'
    ]::text[]),
  created_at timestamptz not null default now()
);

create table if not exists public.admin_stepup_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  code_hash text not null,
  expires_at timestamptz not null,
  attempts integer not null default 0 check (attempts between 0 and 5),
  used_at timestamptz,
  created_at timestamptz not null default now(),
  request_ip_hash text not null
);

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

create index if not exists admin_stepup_grants_session_expiry_idx
  on public.admin_stepup_grants (user_id, session_id, expires_at);
create index if not exists admin_face_attempts_user_created_idx
  on public.admin_face_attempts (user_id, created_at desc);
create index if not exists admin_stepup_codes_user_created_idx
  on public.admin_stepup_codes (user_id, created_at desc);
create index if not exists admin_stepup_codes_ip_created_idx
  on public.admin_stepup_codes (request_ip_hash, created_at desc);
create index if not exists admin_trusted_devices_user_hash_expiry_idx
  on public.admin_trusted_devices (user_id, device_hash, expires_at);

alter table public.admin_face_enrollments enable row level security;
alter table public.admin_stepup_grants enable row level security;
alter table public.admin_face_attempts enable row level security;
alter table public.admin_stepup_codes enable row level security;
alter table public.admin_trusted_devices enable row level security;

revoke all on public.admin_face_enrollments from public, anon, authenticated;
revoke all on public.admin_stepup_grants from public, anon, authenticated;
revoke all on public.admin_face_attempts from public, anon, authenticated;
revoke all on public.admin_stepup_codes from public, anon, authenticated;
revoke all on public.admin_trusted_devices from public, anon, authenticated;
grant all on public.admin_face_enrollments to service_role;
grant all on public.admin_stepup_grants to service_role;
grant all on public.admin_face_attempts to service_role;
grant all on public.admin_stepup_codes to service_role;
grant all on public.admin_trusted_devices to service_role;

drop policy if exists admin_face_enrollments_service_role on public.admin_face_enrollments;
create policy admin_face_enrollments_service_role on public.admin_face_enrollments
  for all to service_role using (true) with check (true);
drop policy if exists admin_stepup_grants_service_role on public.admin_stepup_grants;
create policy admin_stepup_grants_service_role on public.admin_stepup_grants
  for all to service_role using (true) with check (true);
drop policy if exists admin_face_attempts_service_role on public.admin_face_attempts;
create policy admin_face_attempts_service_role on public.admin_face_attempts
  for all to service_role using (true) with check (true);
drop policy if exists admin_stepup_codes_service_role on public.admin_stepup_codes;
create policy admin_stepup_codes_service_role on public.admin_stepup_codes
  for all to service_role using (true) with check (true);
drop policy if exists admin_trusted_devices_service_role on public.admin_trusted_devices;
create policy admin_trusted_devices_service_role on public.admin_trusted_devices
  for all to service_role using (true) with check (true);

create or replace function public.create_admin_stepup_code(
  p_user_id uuid,
  p_code_hash text,
  p_expires_at timestamptz,
  p_created_at timestamptz,
  p_request_ip_hash text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  new_code_id uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('admin-stepup:user:' || p_user_id::text, 0));
  if exists (
    select 1
    from public.admin_stepup_codes
    where user_id = p_user_id
      and created_at >= p_created_at - interval '60 seconds'
  ) then
    return null;
  end if;

  update public.admin_stepup_codes
  set used_at = p_created_at
  where user_id = p_user_id and used_at is null;

  insert into public.admin_stepup_codes (
    user_id, code_hash, expires_at, attempts, created_at, request_ip_hash
  ) values (
    p_user_id, p_code_hash, p_expires_at, 0, p_created_at, p_request_ip_hash
  )
  returning id into new_code_id;
  return new_code_id;
end;
$$;

revoke all on function public.create_admin_stepup_code(uuid, text, timestamptz, timestamptz, text)
  from public, anon, authenticated;
grant execute on function public.create_admin_stepup_code(uuid, text, timestamptz, timestamptz, text)
  to service_role;

create or replace function public.increment_admin_stepup_code_attempt(
  p_code_id uuid,
  p_user_id uuid
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  updated_attempts integer;
begin
  update public.admin_stepup_codes
  set attempts = attempts + 1
  where id = p_code_id
    and user_id = p_user_id
    and attempts < 5
    and used_at is null
    and expires_at > now()
  returning attempts into updated_attempts;
  return updated_attempts;
end;
$$;

revoke all on function public.increment_admin_stepup_code_attempt(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.increment_admin_stepup_code_attempt(uuid, uuid)
  to service_role;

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

do $$
declare
  email_type_constraint text;
begin
  if to_regclass('public.email_log') is not null then
    for email_type_constraint in
      select conname
      from pg_constraint
      where conrelid = 'public.email_log'::regclass
        and contype = 'c'
        and pg_get_constraintdef(oid) ilike '%email_type%'
    loop
      execute format('alter table public.email_log drop constraint %I', email_type_constraint);
    end loop;

    alter table public.email_log
      add constraint email_log_email_type_check
      check (email_type in (
        'expiry_reminder',
        'expiry_notice',
        'receipt',
        'password_otp',
        'password_changed',
        'information_overview',
        'announcement',
        'promo',
        'welcome',
        'checkin_code',
        'admin_stepup_otp'
      ));
  end if;
end
$$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('admin-face-reference', 'admin-face-reference', false, 8388608, array['image/jpeg'])
on conflict (id) do update
set name = excluded.name,
    public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists admin_face_reference_objects_deny_anon on storage.objects;
create policy admin_face_reference_objects_deny_anon
  on storage.objects as restrictive for all
  to anon
  using (bucket_id <> 'admin-face-reference')
  with check (bucket_id <> 'admin-face-reference');

drop policy if exists admin_face_reference_objects_deny_authenticated on storage.objects;
create policy admin_face_reference_objects_deny_authenticated
  on storage.objects as restrictive for all
  to authenticated
  using (bucket_id <> 'admin-face-reference')
  with check (bucket_id <> 'admin-face-reference');
