-- Add database-owned marketing fields for member membership and coach cards.
-- Seed only exact known plan codes and exact coach display names; existing custom text is preserved.
alter table public.membership_plans
  add column if not exists description text,
  add column if not exists perks text[] not null default '{}';

alter table public.coaches
  add column if not exists role_title text,
  add column if not exists availability text,
  add column if not exists specialties text[] not null default '{}',
  add column if not exists session_price numeric(12,2);

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.coaches'::regclass
      and conname = 'coaches_session_price_nonnegative'
  ) then
    alter table public.coaches
      add constraint coaches_session_price_nonnegative
      check (session_price is null or session_price >= 0);
  end if;
end;
$$;

update public.membership_plans
set description = '1 Day complete gym floor access',
    perks = array[
      'Full access to gym equipment',
      'Locker availability (bring your own lock)',
      'Unlimited duration within operating hours'
    ]::text[]
where code = 'session'
  and description is null
  and perks = '{}';

update public.membership_plans
set description = '7 consecutive days unlimited access',
    perks = array[
      'Great for short trips or targeted 1-week programs',
      'Free locker usage',
      'Full gym privileges'
    ]::text[]
where code = 'weekly'
  and description is null
  and perks = '{}';

update public.membership_plans
set description = '14 consecutive days access',
    perks = array[
      'Excellent for mid-term habits',
      'No signup fees',
      'Free hydration requests'
    ]::text[]
where code = 'biweekly'
  and description is null
  and perks = '{}';

update public.membership_plans
set description = 'Full 30-day access',
    perks = array[
      'Full 30-day unrestricted access',
      'Eligible for dedicated coach programs',
      'Priority staff support & advice'
    ]::text[]
where code = 'monthly'
  and description is null
  and perks = '{}';

update public.coaches
set role_title = 'Head Coach & Founder',
    availability = 'Morning & Afternoon Sessions',
    specialties = array[
      'Functional Strength',
      'Form Correction',
      'Mobility',
      'Beginner Friendly'
    ]::text[],
    session_price = 100
where display_name = 'Coach Analyn'
  and role_title is null
  and availability is null
  and specialties = '{}';

update public.coaches
set role_title = 'Strength & Conditioning Coach',
    availability = 'Afternoon & Evening Sessions',
    specialties = array[
      'Barbell Mechanics',
      'Powerlifting',
      'Hypertrophy Isolation',
      'Muscle Building'
    ]::text[],
    session_price = 80
where display_name = 'Coach Mark'
  and role_title is null
  and availability is null
  and specialties = '{}';
