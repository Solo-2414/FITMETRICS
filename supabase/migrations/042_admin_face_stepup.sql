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

create index if not exists admin_stepup_grants_session_expiry_idx
  on public.admin_stepup_grants (user_id, session_id, expires_at);
create index if not exists admin_face_attempts_user_created_idx
  on public.admin_face_attempts (user_id, created_at desc);
create index if not exists admin_stepup_codes_user_created_idx
  on public.admin_stepup_codes (user_id, created_at desc);
create index if not exists admin_stepup_codes_ip_created_idx
  on public.admin_stepup_codes (request_ip_hash, created_at desc);

alter table public.admin_face_enrollments enable row level security;
alter table public.admin_stepup_grants enable row level security;
alter table public.admin_face_attempts enable row level security;
alter table public.admin_stepup_codes enable row level security;

revoke all on public.admin_face_enrollments from public, anon, authenticated;
revoke all on public.admin_stepup_grants from public, anon, authenticated;
revoke all on public.admin_face_attempts from public, anon, authenticated;
revoke all on public.admin_stepup_codes from public, anon, authenticated;
grant all on public.admin_face_enrollments to service_role;
grant all on public.admin_stepup_grants to service_role;
grant all on public.admin_face_attempts to service_role;
grant all on public.admin_stepup_codes to service_role;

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

do $$
declare
  email_type_constraint text;
begin
  for email_type_constraint in
    select conname
    from pg_constraint
    where conrelid = 'public.email_log'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%email_type%'
  loop
    execute format('alter table public.email_log drop constraint %I', email_type_constraint);
  end loop;
end
$$;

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
