---
description: "Load the sample records from Data.csv into the database with a safe, repeatable seed script (no emails sent, no real accounts touched, easy to remove)."
agent: 'agent'
---
# Task 33: Inject sample records from Data.csv

Use `supabase-migration-review` and `verify-before-done`.

## Input
The file is `backend/seed/Data.csv`. If it is not there, STOP and tell me where you looked. Do not invent data. Read the header row and a sample of rows first, then show me (in your reply) a mapping table: CSV column to target table and column, plus any column you could not map and what you did with it. Do not guess silently.

## Goal
Fill the database with realistic sample data so the dashboards, reports, attendance analysis, churn and the AI assistant have something to show. Build a repeatable script, not a one-off. No migration is expected unless a needed column is missing; if so, add the next numbered migration and tell me.

## Read first, summarize in 8 lines
`docs/database.md`, migrations 001 to the latest, `backend/src/services/registration.js`, `backend/src/services/membership.js`, `backend/src/services/membershipState.js`, `backend/src/routes/auth.js`, `backend/src/jobs/emailJobs.js`, `backend/src/config/supabase.js`, and `backend/scripts/*` for the existing style. Identify the order and constraints: `auth.users` (profiles are created by the `handle_new_user` trigger and `profiles.id` references auth users), `profiles`, `member_details` (member_code), `membership_plans`, `coaches`, `memberships`, `payments` (receipt numbers, methods, statuses), `walk_in_customers` / `walk_in_visits`, `attendance`, plus any analytics tables or views that are filled by jobs (`churn_snapshots`, `prediction_snapshots`, attendance summaries).

## Script: `backend/scripts/seed-sample-data.mjs`
npm scripts: `seed:sample` and `seed:sample:reset`.
Rules:
1. **Safety.** Print the Supabase project host it will write to. Refuse to run unless `SEED_SAMPLE_DATA=true` is set in the environment AND `--yes` is passed. Support `--dry-run` (parse, validate and report counts without writing). Never read or print keys.
2. **Never touch real data.** Do not modify or delete any existing profile, auth user, plan, coach, membership, payment or attendance row that was not created by this script. Never change the admin or clerk accounts.
3. **Tag everything it creates** so it can be removed: sample members use the email domain `@sample.fitmetrics.test` (generated, never the CSV's real-looking emails), and every sample row is recorded in a small `sample_seed_rows(table_name, row_id, seed_run_id, created_at)` table (new migration, backend-only RLS) or an equivalent you justify. `seed:sample:reset` deletes ONLY tagged rows, in dependency order, including the auth users it created.
4. **Idempotent.** Running it twice must not duplicate anything (deterministic keys such as member_code, receipt number, or a hash of the CSV row). Re-running after a schema change should only add what is missing.
5. **No emails and no side effects.** Do NOT call the registration, payment or email services if they enqueue emails, notifications or receipts. Insert directly with the service role. Do not send anything to any address from the CSV. Check that no job or trigger will email sample users, and if one could, report it.
6. **Respect constraints.** Valid enum values, check constraints, foreign keys, receipt numbering and series, Manila timezone for dates and times, `recorded_by` must be an existing staff profile (use the first admin; fail with a clear message if none exists), memberships must not overlap incorrectly for one member, attendance check-out after check-in, payments consistent with plan price and student price and any coach add-on.
7. **Passwords.** Sample auth users get random passwords that are never printed or stored; they are not meant to log in.
8. **Realism checks.** If the CSV contains data that looks like real personal information (real-looking phone numbers, personal emails), mask phone numbers and replace emails with the sample domain, and say so in your reply.
9. After loading, run whatever refresh is needed for derived analytics (existing functions or jobs that fill churn, prediction or attendance summary data), or tell me exactly how to trigger them.
10. Print a final report: rows created per table, rows skipped as duplicates, rows rejected with reasons, and a few spot-check queries.

## Tests
`backend/scripts/test-seed-sample-data.mjs` (offline): CSV parsing edge cases (quotes, commas, BOM, empty cells, bad dates), the mapping function, deterministic keys (second run creates nothing), the safety gates (refuses without the env var and `--yes`), and that email values are never copied from the CSV.

## Verify before done
`node --check` on the script, the new test, `npm run check:guards`, and a `--dry-run` against the real CSV (include its output). Do not run the real load; I will.

## Final reply
1. The column mapping table and anything unmapped. 2. Files and migration(s) to run. 3. The exact commands for dry run, load and reset. 4. Spot-check SQL I can run afterwards. 5. What each page should show after seeding (dashboard, reports, attendance analysis, churn, AI assistant). 6. Risks and anything you could not verify. 7. What you ran vs only read.
