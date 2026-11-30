-- Coaches did not previously store an add-on rate; existing coaches start at
-- zero until an admin configures a rate. Existing membership snapshots remain unchanged.
alter table public.coaches
  add column if not exists addon_amount numeric(12,2) not null default 0;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.coaches'::regclass
      and conname = 'coaches_addon_amount_nonnegative'
  ) then
    alter table public.coaches
      add constraint coaches_addon_amount_nonnegative check (addon_amount >= 0);
  end if;
end;
$$;

alter table public.checkin_qr_codes
  add column if not exists token_enc text;

create or replace function public.prevent_duplicate_open_checkin()
returns trigger
language plpgsql
as $$
begin
  if exists (
    select 1
    from public.attendance
    where member_id = new.member_id
      and status = 'open'
      and id <> new.id
  ) then
    raise exception 'Member already has an open check-in';
  end if;
  if exists (
    select 1
    from public.attendance
    where member_id = new.member_id
      and timezone('Asia/Manila', check_in_at)::date = timezone('Asia/Manila', new.check_in_at)::date
      and status <> 'cancelled'
      and id <> new.id
  ) then
    raise exception 'Member already has a check-in for this date';
  end if;
  return new;
end;
$$;

create or replace function public.validate_operational_actor()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  actor_id uuid;
begin
  -- Public phone check-ins are written only by the service-role backend.
  if tg_table_name = 'attendance'
    and new.method = 'qr_phone'
    and new.recorded_by is null
    and auth.role() = 'service_role' then
    return new;
  end if;

  if tg_table_name = 'payments' then
    actor_id := new.received_by;
  elsif tg_table_name = 'attendance' then
    actor_id := new.recorded_by;
  else
    actor_id := auth.uid();
  end if;

  if not exists (
    select 1
    from public.profiles
    where id = actor_id
      and role in ('admin', 'clerk')
      and status = 'active'
  ) then
    raise exception 'Only active staff may record operational data';
  end if;

  return new;
end;
$$;

revoke all on function public.validate_operational_actor() from public, anon, authenticated;
