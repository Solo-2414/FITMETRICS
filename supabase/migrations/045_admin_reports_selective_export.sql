do $$
declare
  report_type_constraint text;
begin
  select conname
    into report_type_constraint
  from pg_constraint
  where conrelid = 'public.report_downloads'::regclass
    and contype = 'c'
    and pg_get_constraintdef(oid) like '%report_type%'
    and pg_get_constraintdef(oid) like '%sales%'
    and pg_get_constraintdef(oid) like '%members%'
  limit 1;

  if report_type_constraint is not null then
    execute format('alter table public.report_downloads drop constraint %I', report_type_constraint);
  end if;

  alter table public.report_downloads
    add constraint report_downloads_report_type_check
    check (report_type in ('sales', 'collections', 'attendance', 'members', 'selective'));
end $$;
