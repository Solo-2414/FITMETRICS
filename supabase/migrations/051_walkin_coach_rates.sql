alter table public.coaches
  add column if not exists walkin_addon_amount numeric(12,2);

do $$
declare
  missing_coaches text[];
begin
  select array_agg(required.display_name)
  into missing_coaches
  from (values
    ('Analyn'),
    ('Coach Mark'),
    ('Vincent Castillo Turla')
  ) as required(display_name)
  where not exists (
    select 1
    from public.coaches
    where display_name = required.display_name
  );

  if missing_coaches is not null then
    raise exception 'Cannot set walk-in rates; missing coach records: %',
      array_to_string(missing_coaches, ', ');
  end if;
end;
$$;

update public.coaches
set walkin_addon_amount = case display_name
  when 'Analyn' then 170.00
  when 'Coach Mark' then 200.00
  when 'Vincent Castillo Turla' then 100.00
end
where display_name in ('Analyn', 'Coach Mark', 'Vincent Castillo Turla');
