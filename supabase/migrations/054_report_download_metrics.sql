alter table public.report_downloads
  add column if not exists amount numeric(12,2),
  add column if not exists record_count integer;

with payment_rows as (
  select
    downloads.id as download_id,
    payment.amount,
    payment.status,
    payment.paid_at,
    payment.created_at,
    coalesce(payment.plan_id, membership.plan_id, walk_in.plan_id) as effective_plan_id
  from public.report_downloads downloads
  join public.payments payment
    on payment.created_at >= (downloads.period_start::timestamp at time zone 'Asia/Manila')
   and payment.created_at < ((downloads.period_end + 1)::timestamp at time zone 'Asia/Manila')
  left join public.memberships membership on membership.id = payment.membership_id
  left join public.walk_in_visits walk_in on walk_in.id = payment.walk_in_visit_id
  where downloads.report_type in ('sales', 'collections')
    and (
      coalesce(downloads.filters->>'plan', 'all') = 'all'
      or (downloads.filters->>'plan' = 'walk-ins' and coalesce(payment.plan_id, membership.plan_id, walk_in.plan_id) is null)
      or coalesce(payment.plan_id, membership.plan_id, walk_in.plan_id)::text = downloads.filters->>'plan'
    )
    and (
      coalesce(downloads.filters->>'shift', 'all') = 'all'
      or (downloads.filters->>'shift' = 'morning' and extract(hour from timezone('Asia/Manila', coalesce(payment.paid_at, payment.created_at))) >= 6 and extract(hour from timezone('Asia/Manila', coalesce(payment.paid_at, payment.created_at))) < 14)
      or (downloads.filters->>'shift' = 'evening' and extract(hour from timezone('Asia/Manila', coalesce(payment.paid_at, payment.created_at))) >= 14 and extract(hour from timezone('Asia/Manila', coalesce(payment.paid_at, payment.created_at))) < 22)
    )
)
update public.report_downloads downloads
set amount = coalesce((
      select sum(metric_row.amount)
      from payment_rows metric_row
      where metric_row.download_id = downloads.id
        and metric_row.status = 'paid'
    ), 0),
    record_count = (
      select count(*)::integer
      from payment_rows metric_row
      where metric_row.download_id = downloads.id
        and (downloads.report_type = 'collections' or metric_row.status = 'paid')
    )
where downloads.report_type in ('sales', 'collections');

update public.report_downloads downloads
set amount = null,
    record_count = (
      select count(*)::integer
      from public.attendance attendance
      where attendance.check_in_at >= (downloads.period_start::timestamp at time zone 'Asia/Manila')
        and attendance.check_in_at < ((downloads.period_end + 1)::timestamp at time zone 'Asia/Manila')
        and attendance.status <> 'cancelled'
        and (
          coalesce(downloads.filters->>'shift', 'all') = 'all'
          or (downloads.filters->>'shift' = 'morning' and extract(hour from timezone('Asia/Manila', attendance.check_in_at)) >= 6 and extract(hour from timezone('Asia/Manila', attendance.check_in_at)) < 14)
          or (downloads.filters->>'shift' = 'evening' and extract(hour from timezone('Asia/Manila', attendance.check_in_at)) >= 14 and extract(hour from timezone('Asia/Manila', attendance.check_in_at)) < 22)
        )
    )
where downloads.report_type = 'attendance';

update public.report_downloads downloads
set amount = null,
    record_count = (
      select count(*)::integer
      from public.profiles profile
      left join lateral (
        select membership.end_date, membership.plan_id
        from public.memberships membership
        where membership.member_id = profile.id
          and membership.status = 'active'
          and membership.start_date <= (timezone('Asia/Manila', now()))::date
          and membership.end_date >= (timezone('Asia/Manila', now()))::date
        order by membership.end_date desc
        limit 1
      ) current_membership on true
      left join lateral (
        select max(attendance.check_in_at) as last_visit
        from public.attendance attendance
        where attendance.member_id = profile.id
          and attendance.status <> 'cancelled'
      ) member_visits on true
      where profile.role = 'member'
        and (
          member_visits.last_visit is null
          or member_visits.last_visit <= (((timezone('Asia/Manila', now()))::date - 30)::timestamp at time zone 'Asia/Manila')
        )
        and (
          coalesce(downloads.filters->>'plan', 'all') = 'all'
          or (downloads.filters->>'plan' = 'walk-ins' and current_membership.plan_id is null)
          or current_membership.plan_id::text = downloads.filters->>'plan'
        )
    )
where downloads.report_type = 'members';

update public.report_downloads downloads
set amount = case
      when downloads.filters->'sections' ? 'sales' or downloads.filters->'sections' ? 'membership'
        then (
          public.reports_summary(
            downloads.period_start,
            downloads.period_end,
            case
              when downloads.filters->>'plan' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                then (downloads.filters->>'plan')::uuid
              else null
            end,
            coalesce(downloads.filters->>'shift', 'all'),
            downloads.filters->>'plan' = 'walk-ins'
          )->'revenue'->>'total'
        )::numeric(12,2)
      else null
    end,
    record_count = coalesce(jsonb_array_length(downloads.filters->'sections'), 0) * 3
where downloads.report_type = 'selective';
