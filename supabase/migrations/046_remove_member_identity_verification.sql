-- The member identity-verification flow is retired. Dropping the table also removes its RLS policies.
drop table if exists public.identity_verifications;
drop type if exists public.identity_verification_status;
