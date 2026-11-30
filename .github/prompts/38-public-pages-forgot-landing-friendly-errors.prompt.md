---
description: "Public pages: make every forgot-password step work, show real data on the landing page, and replace technical warnings with friendly messages everywhere."
agent: 'agent'
---
# Task 38: Forgot password, Landing page data, friendly messages

Use `design-freeze`, `toast-feedback`, `skeleton-fidelity` and `verify-before-done`.

## How to use my notes
Notes come from an older snapshot; read the current code first and verify each lead. Edit in place, keep the look. Never open `.env`. Do NOT run SQL; give me migration files. `frontend/src/lib/api.js` now contains MFA and face step-up handling from tasks 29 to 31: preserve it exactly. Task 35 added `useGymSettings()` and `GET /api/public/gym-info`; reuse them (if missing, say so and create them minimally).

## Part A: Forgot password, all steps functional
Files: `frontend/src/pages/ForgotPassword.jsx` (3 steps: email, OTP, new password), `frontend/src/lib/api.js` (`requestPasswordResetOtp`, `verifyPasswordResetOtp`, `confirmPasswordReset`), `backend/src/routes/auth.js` (`/auth/password-reset/request|verify|confirm`, limiters), `backend/src/services/passwordReset.js`, `backend/src/lib/passwordResetCrypto.js`, `backend/src/services/emailQueue.js`, `backend/src/services/mailer.js` (`password_otp`, `password_changed`), `backend/src/jobs/emailJobs.js`, migration 040 and the `email_log` type constraint, `backend/scripts/test-password-reset.mjs`.
Trace every step end to end and fix what fails. Leads to verify:
1. **Step 1, request.** The OTP email is queued with priority 1 and sent by the email job. If the job runs on a schedule, the code can arrive late or expire before it is sent. Send the OTP immediately (call the send path right after enqueue, falling back to the queue and retries), and make sure delivery works with the configured provider. Responses stay generic so nobody can learn which emails have accounts.
2. **Step 2, verify.** Correct code returns a reset token; wrong, expired, used and too-many-attempts cases each give a clear friendly message; the resend cooldown and countdown match the server's `resendAfter`; resend invalidates the old code.
3. **Step 3, confirm.** The password rules in the UI match the server (8 or more characters and a number or symbol), with a show/hide toggle and live hints. Success updates the password, revokes old sessions, writes the audit row, sends the "password changed" email, then redirects to login with a success message. Failure paths (expired token, reused token) send the user back to the right step with a clear message.
4. Confirm migration 040 objects exist and the `email_log` type check allows `password_otp` and `password_changed`. Verify admin accounts with enforced MFA can still reset a password and then sign in (password plus authenticator code).
5. Back button, refresh in the middle of the flow, double clicks and slow networks must not break or double submit.
Extend `test-password-reset.mjs` for any changed logic. In the final reply list every email-provider setting that must be configured for the OTP email to arrive, without printing any secret.

## Part B: Landing page, replace hardcoded values with real data
Files: `frontend/src/pages/LandingPage.jsx`, `Footer.jsx`, `Navbar.jsx`, a new public endpoint in `backend/src/routes/public.js`.
1. Go through `LandingPage.jsx` line by line and classify every factual value: hours, phone, email, address, plan names and prices and student rates, coach names and rates and specialties, counts or statistics, perk lists. Marketing copy (taglines, descriptions) may stay; any factual claim must come from the database or be removed.
2. Backend: `GET /api/public/landing` (no auth, rate limited, cached about 60 seconds). Returns only public data: gym info (reuse the public projection from task 35), active plans (name, price, student price, duration, description, perks), active coaches (display name, add-on rate, role title, specialties; the columns from task 34), and aggregate numbers only if they are non-sensitive (for example live capacity when `show_live_capacity` is on). No personal data, no inactive records, no internal ids that are not needed.
3. Frontend: render from that response with a skeleton while loading and no layout shift; hide a section gracefully if it has no data or the request fails (never show stale hardcoded prices); format money through the shared PHP currency helper; hours through `formatHours()`.
4. Check `Login.jsx`, `CheckIn.jsx` and `MaintenanceScreen.jsx` for remaining hardcoded gym details and fix them.

## Part C: Friendly warnings instead of technical text
Goal: users never see messages like "Invalid or expired token.", "Missing access token.", "No profile found for this account.", "Request failed (500)", database or PostgREST text, UUID or JWT wording. Examples of the desired result: "Session expired. Please log in again.", "Incorrect username or password.", "Something went wrong on our side. Please try again."
Files: `frontend/src/lib/api.js` (`getFriendlyError`, `api`, `apiText`, `downloadApi`), `backend/src/middleware/auth.js` messages, `backend/src/lib/errorMapper.js` and the error handler, every `res.status(...).json({ error: '...' })` in `backend/src/routes`, `Login.jsx` and `AuthContext` (Supabase auth errors, including MFA code errors such as an invalid or expired TOTP code), and every page that shows `error.message` directly (`toast.error(error.message)`, `setError(err.message)`).
Lead: `api()` currently sets `error.message` to the server's raw text, so technical wording reaches the toast. `getFriendlyError` exists but is not applied to `error.message`.
Do:
1. Create `frontend/src/lib/friendlyMessages.js` (pure, no I/O): `friendlyMessage({ status, code, message, source })` with a table of known technical patterns and per-status defaults. Cover 401 and expired or invalid tokens ("Session expired. Please log in again."), missing profile, suspended or inactive accounts, 403, 404, 409, 422, 429, 5xx, network failures, Supabase auth errors, MFA code errors, file upload size and type errors, and database or constraint leaks (anything containing words such as `violates`, `constraint`, `relation`, `column`, `PGRST`, `JWT`, `uuid`, `syntax`, `stack`). Business-rule messages that are already readable (validation, "already checked in") pass through unchanged.
2. Make `api()`, `apiText()` and `downloadApi()` set `error.message` to the friendly text and keep the original in `error.rawMessage` plus `error.requestId` for support. Preserve all existing error fields, the maintenance handling and the MFA and step-up behavior.
3. On a 401 from an authenticated request: one toast "Session expired. Please log in again.", sign out, redirect to `/login` keeping the original location in `state.from`, no redirect loops, no repeated toasts from parallel requests.
4. Backend: replace technical strings with readable ones at the source (auth middleware, route handlers, error handler) using `errorMapper`, keeping HTTP status codes and `code` fields stable. Never expose stack traces or SQL in responses.
5. Replace remaining raw `error.message` uses that bypass `api()` (Supabase client calls, thrown frontend errors) with `friendlyMessage`.
6. Produce an inventory (in the final reply) of each message changed: location, before, after.
7. Tests: `frontend/scripts/test-friendly-messages.mjs` (add an npm script) covering every pattern and passthrough case; extend `backend/scripts/test-error-mapper.mjs`.

## Verify before done
`node --check` on touched backend files, `npm run test:password-reset`, `npm run test:error-mapper`, the new tests, `npm run check:guards`; frontend `npm run build` and `npm run lint`.

## Final reply
1. Root cause(s) found for forgot password, per step. 2. Files changed and migrations. 3. The landing page value inventory (kept as copy, now from data, removed). 4. The message inventory (before and after). 5. Manual tests: full reset flow with a real inbox, wrong code, expired code, resend, weak password, expired session on an admin page, wrong login, landing page with plans edited in admin, landing page with the API down. 6. Risks and anything unverified. 7. What you ran vs only read.
