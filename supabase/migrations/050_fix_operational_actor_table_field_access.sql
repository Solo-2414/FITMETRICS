-- Trigger records expose only the columns of the table that fired the trigger.
create or replace function public.validate_operational_actor()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  actor_id uuid;
begin
  if tg_table_name = 'attendance' then
    if new.method::text = 'qr_phone'
      and new.recorded_by is null
      and auth.role() = 'service_role' then
      return new;
    end if;

    actor_id := new.recorded_by;
  elsif tg_table_name = 'payments' then
    actor_id := new.received_by;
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
