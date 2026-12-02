  alter table public.member_details
    add column if not exists health_notes text;
