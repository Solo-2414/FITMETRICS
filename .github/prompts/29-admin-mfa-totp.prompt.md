---
description: "Require an authenticator-app code (Supabase MFA, aal2) for every admin account. Enforced in the backend, with enrollment/challenge screens, a security page and a break-glass reset script."
agent: 'agent'
---
# Task 29: Admin MFA with an authenticator app (TOTP)

Use `design-freeze`, `toast-feedback`, `skeleton-fidelity` and `verify-before-done`.

## Goal and scope
Protect the admin (owner) side: a password alone must no longer open ANY admin API route. Admin role only; clerk and member behavior must not change. This is task 1 of 3 (29 TOTP, 30 face step-up backend, 31 face step-up frontend). Do ONLY this task. No SMS, no phone MFA, no face or ID code here. No database migration is expected.

## Read first, then summarize in 8 lines
`backend/src/middleware/auth.js`, `backend/src/server.js`, `backend/scripts/check-guards.mjs`, `frontend/src/context/AuthContext*`, `frontend/src/pages/Login.jsx`, `frontend/src/components/ProtectedRoute.jsx`, `frontend/src/lib/api.js`, `frontend/src/lib/supabase.js`, `frontend/src/App.jsx`, `frontend/src/components/admin/AdminLayout.jsx`.
Confirm these facts from the code (and correct me if wrong): admin login is password only; `requireAuth` validates the JWT with `getUser` but ignores the assurance level; the backend uses the service-role client so database policies do not protect admin routes; the frontend route guard is not a security boundary.

## Verify from official docs, not memory
Supabase MFA docs (https://supabase.com/docs/guides/auth/auth-mfa and the TOTP page) and the JS reference for the INSTALLED `@supabase/supabase-js` version: `mfa.enroll` (QR code, secret, uri), `mfa.challenge`, `mfa.verify` / `challengeAndVerify`, `mfa.listFactors`, `mfa.unenroll`, `mfa.getAuthenticatorAssuranceLevel`, refreshing the session after enrollment, the admin API for deleting a user's factors, and the access-token claims (`aal`, `amr` with timestamps, `session_id`). If TOTP MFA must be enabled in the Supabase dashboard, tell me where. If something cannot be confirmed, write it defensively and list it under "unsure".

## Backend
1. `backend/src/lib/authClaims.js`: pure `readAuthClaims(accessToken)` returning `{ aal, sessionId, amr: [{ method, timestamp }], issuedAt }` by decoding the JWT payload (base64url). It must never throw on malformed input (return nulls). It is NOT verification; `requireAuth` has already validated the token with Supabase.
2. `backend/src/lib/mfaGate.js`: pure `mfaGate({ role, aal, enforced })` returning `{ allow: boolean, code }`. Admin with `aal !== 'aal2'` is denied with code `MFA_REQUIRED`. Fail closed when `aal` is missing. Other roles are always allowed.
3. `middleware/auth.js`: after the profile is loaded, set `req.auth = readAuthClaims(token)` and apply `mfaGate`. On deny respond `403 { error: 'Confirm with your authenticator app.', code: 'MFA_REQUIRED' }`. Keep the middleware thin, keep the existing exports and behavior for other roles, and write no path-less router guards. The emergency switch is `ADMIN_MFA_ENFORCED` (enforced unless exactly `false`); document that it is for server operators only.
4. Search every router (including `publicCheckin`, `ai`, `videos`, reports) for admin-capable routes that do NOT go through `requireAuth`. Fix only trivial in-scope cases; report everything else.
5. `backend/scripts/reset-admin-mfa.mjs <admin-email> --yes`: break-glass for a lost phone. Uses the service role to remove that admin's MFA factors, writes an `audit_log` row (`admin_mfa_reset`, `details: { via: 'script' }`), refuses to run without `--yes`, never prints keys. Add `npm run admin:reset-mfa`.
6. Do not add client-reported audit endpoints. Supabase's own Auth logs record factor enroll/verify events; say so in the final reply.
7. Tests: `backend/scripts/test-admin-mfa.mjs` (offline, add `npm run test:admin-mfa`): `readAuthClaims` with aal1, aal2, missing and malformed tokens; `mfaGate` for admin/clerk/member, enforced on/off, missing claim.
8. `backend/.env.example`: add `ADMIN_MFA_ENFORCED=true`. Never touch `.env`.

## Frontend (edit in place, `design-freeze`)
- `components/admin/AdminMfaGate.jsx`, used by `ProtectedRoute` for the admin role only. Use `getAuthenticatorAssuranceLevel`:
  - session `aal1` and no verified factor: enrollment screen (explanation, QR code, copyable manual secret, 6-digit input, verify, then refresh the session). If an unverified leftover factor exists, remove it and start fresh. After success show a toast and a note recommending a second device.
  - session `aal1` and a verified factor exists: challenge screen (6-digit input, autofocus, `inputMode="numeric"`, `autoComplete="one-time-code"`, verify, log-out button).
  - `aal2`: render the app as today.
  - Errors through `InlineError` and toast; clear loading, error and empty states; keyboard and screen-reader labels.
- `frontend/src/lib/api.js`: when a response is `403` with `code: 'MFA_REQUIRED'`, trigger a re-check of the assurance level so the gate appears. Do not loop and do not change other error handling.
- New page `pages/admin/AdminSecurity.jsx` at `/admin/security` plus one nav link in `AdminLayout.jsx` using existing nav styles. It lists the authenticator devices (name, added date), lets me add another device (recommend two) and remove one with a confirm dialog. Removing the LAST verified factor must be blocked in the UI with an explanation. Use a matching `Skeleton` while loading and a new `AdminSecurity.module.css` that copies the look of `AdminSettings`.
- Do not change the login page layout. Admin sessions stay tab-only (`setSessionPersistence(false)`).

## Verify before done
Backend: `node --check` on every touched file, `npm run test:admin-mfa`, `npm run check:guards`. Frontend: `npm run build` and `npm run lint`.

## Final reply
1. Files changed. 2. No migration. 3. What I must do in the Supabase dashboard (enable TOTP MFA, check MFA rate limits) and the env var. 4. Manual tests: admin with no factor, wrong code, expired code, add a second device, removing the last factor is blocked, an admin API call with an aal1 token returns `403 MFA_REQUIRED`, clerk and member unaffected, the emergency switch, the reset script. 5. Risks: lost phone (use two devices or the script), admins already signed in will be challenged, I must enroll right after deploying. 6. What I ran vs only read, and anything unsure.
