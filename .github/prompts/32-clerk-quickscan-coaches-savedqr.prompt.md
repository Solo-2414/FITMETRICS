---
description: "Clerk fixes: Quick Scan check-in must save attendance, registration coach assistance must load real coaches and rates, and Saved QR codes must be fully usable."
agent: 'agent'
---
# Task 32: Clerk fixes (Quick Scan, coach assistance, Saved QR codes)

Use `design-freeze`, `toast-feedback`, `skeleton-fidelity`, `supabase-migration-review` and `verify-before-done`.

## How to use my notes
The notes below come from an older snapshot of the code. The code has changed since. Treat every note as a LEAD to verify, not a fact. Read the current code first, find the real root cause, then fix it. Edit existing files in place and keep the current look. Never open or edit `.env` files. Do NOT run SQL; give me exact migration files and any SQL I should run. If something depends on database state you cannot see, give me a short diagnostic SQL query for the Supabase SQL editor.

## Part A: Quick Scan check-in does not save attendance
Symptom: the clerk clicks Quick Scan, types a member's name, selects the member, presses "Log Check-In", and no attendance is recorded.
Files: `frontend/src/components/clerk/ClerkLayout.jsx` (`handleCheckInSubmit`, member lookup effect, modal and its `form="fast-check-in-form"` submit button, barcode-scanner keydown handler), `backend/src/routes/clerk.js` (`GET /clerk/members/lookup`, `POST /clerk/attendance`), `backend/src/services/attendance.js` (`checkInMember`), `backend/src/services/membershipState.js`, and the attendance table, enum, triggers and policies in `supabase/migrations` (001, 002, 003, 006, 007, 019, 031, 032, 033).
Trace the whole chain (button, request, route, service, database) and find where it fails. Candidate causes to check:
1. The submit button is enabled only when the lookup `status` is `active` or `expiring`. The lookup derives that status from `getMembershipState`, but `checkInMember` separately requires a `memberships` row with `status = 'active'` and today between `start_date` and `end_date`. The two rules can disagree. Use ONE shared eligibility function for both.
2. Database triggers or policies (`attendance_staff_only`, `attendance_no_duplicate_open`, `attendance_subject_check`, the `attendance_method` enum, `recorded_by` NOT NULL) rejecting a service-role insert.
3. The footer button submitting a form it is not inside, because of how `ClerkModal` renders.
4. Errors swallowed or shown as raw messages; the list and live floor not refreshing after a successful check-in.
Acceptance: after choosing a member and pressing Log Check-In, exactly one `attendance` row is created (method `manual`, `recorded_by` = the clerk), a success toast appears, and the Attendance page (live floor, today's log, stats) refreshes. A duplicate open check-in, an expired membership, a suspended member or no plan each show a friendly reason, and the button explains why it is disabled. Enter key works. The barcode-scanner path uses the same logic. Add an offline test for the shared eligibility function (`backend/scripts/test-quick-checkin.mjs`, `npm run test:quick-checkin`).

## Part B: Registration page, "Optional Coach Assistance" does not load coaches and rates
Files: `frontend/src/pages/clerk/ClerkMemberRegistration.jsx` (coach select, quote, totals), `backend/src/routes/clerk.js` (`GET /clerk/coaches`, `/clerk/payments/quote`, `/clerk/register/*`, `/clerk/memberships`), `backend/src/services/membership.js`, `backend/src/services/registration.js`, `backend/src/routes/admin.js` (`/admin/coaches`), `frontend/src/pages/admin/AdminMembershipPlans.jsx`, `frontend/src/pages/clerk/ClerkPayments.jsx`, `frontend/src/pages/clerk/ClerkMembership.jsx`.
Lead: in the snapshot the `coaches` table (migration 001) has NO rate column, yet the UI and services read `addon_amount || monthly_price` and the admin POST inserts `addon_amount`. No migration adds that column. Verify against the current migrations and the live schema. If the column is missing:
- Add the next migration: `alter table public.coaches add column if not exists addon_amount numeric(12,2) not null default 0 check (addon_amount >= 0)`. Idempotent. Do not rewrite old `memberships.coach_addon_amount` snapshots.
- Make the admin coach create/edit UI set the rate and active flag, and validate it.
- `GET /clerk/coaches` returns only what the picker needs (`id`, `display_name`, `addon_amount`) for active coaches.
- The server is the authority on price: the quote, registration, renewal and walk-in flows must look the coach up by id and use the database rate. Never trust an amount sent by the browser.
- The picker shows each real coach with the rate (for example "Coach Name (+₱600 / month)"), has a loading state, an empty state ("No active coaches yet"), and a friendly error if loading fails. Selecting a coach updates the total due; unticking clears it.
- Check the other coach pickers (`ClerkPayments`, `ClerkMembership`) and make them consistent.
Add an offline test for the coach pricing logic.

## Part C: Attendance page, "Saved QR codes" must be functional
Files: `frontend/src/pages/clerk/ClerkAttendance.jsx` (QR station, Saved QR codes list), `backend/src/routes/clerk.js` (`/clerk/attendance/qr-codes` list, create, revoke; `/clerk/attendance/qr`), `backend/src/routes/publicCheckin.js`, `frontend/src/pages/CheckIn.jsx`, `backend/src/lib/checkinQr.js`, migrations 019, 032 and 033.
Leads: the list shows only the label, scan count and a Revoke button. The API already returns `expires_at`, `revoked_at`, `last_used_at` and `created_at`, but the UI ignores them, so revoked and expired codes look active and still show Revoke (which then fails with "not found or already revoked"). The plaintext token is never stored (only a SHA-256 hash), so a saved code cannot be shown, printed or downloaded again.
Make it functional:
- Each saved code shows a status badge (Active, Expired, Revoked), created date, expiry, last used and scan count. Revoke only for active codes, with a confirm dialog. Empty and loading states.
- Actions: View QR (modal with the code), Download PNG, Print, Copy link, Revoke.
- To re-display a code, store the token encrypted at rest in a new nullable column `token_enc` (AES-256-GCM, random IV, auth tag, key derived from `CHECKIN_CONFIRM_SECRET`). Keep `token_hash` verification exactly as it is. Codes made before this change have no `token_enc`; the UI says "Created before saving was enabled. Generate a new code to print it." and still allows Revoke. Explain this trade-off in your final reply.
- Verify a saved code works end to end: scanning opens `/check-in?t=...`, `publicCheckin.js` accepts a valid code and rejects expired and revoked ones, and `scan_count` and `last_used_at` update. Fix anything broken.
- If `PUBLIC_APP_URL` or the secret is not configured, show a friendly message to the clerk ("Phone check-in isn't set up yet. Ask the admin to finish setup.") and never show environment variable names to clerks.
Add offline tests for encryption round-trip and status derivation.

## Verify before done
Backend: `node --check` on every touched file, the new tests, existing tests that touch these areas, `npm run check:guards`. Frontend: `npm run build` and `npm run lint`.

## Final reply
1. The root cause you found for Part A (with the file and line), and for B and C. 2. Files changed. 3. Migration files to run, in order, and any diagnostic SQL for me. 4. Manual test steps for each part (include a member with an expired plan, a duplicate check-in, a coach with a rate, a revoked code). 5. Risks and anything you could not verify. 6. What you ran vs only read.
