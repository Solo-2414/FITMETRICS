---
description: "Add requirements.txt for deployment, fully remove the admin Identity Verification page (Operations), and add a GCash-style face check when an admin signs in on a new device. Face verification in Security stays."
agent: 'agent'
---
# Task 39: requirements.txt, remove Identity Verification, new-device face check for admins

Use `design-freeze`, `toast-feedback`, `skeleton-fidelity`, `biometric-id-verification` and `verify-before-done`.

## How to work
- Read the current code first and verify every lead below; my notes come from a snapshot. Edit in place and keep the existing look.
- Never open or print `.env` files. Do NOT run SQL; give me migration files. Do not edit `frontend/dist`.
- `frontend/src/lib/api.js` already holds MFA, maintenance and face step-up handling (tasks 29 to 31): preserve it exactly and only add to it.
- Do the parts in order A, B, C, D. After each part run its checks before moving on.

## Part A: requirements.txt for deployment
The project is Node (backend Express, frontend React/Vite, Supabase), not Python, so pip cannot read this file. Create `requirements.txt` at the repo root as a readable deployment checklist:
1. Header comment: "Informational. Install with `npm ci` in each folder; versions come from package-lock.json."
2. Runtime: the minimum Node version, computed from the highest `engines.node` across both lockfiles (check sharp, vite, exceljs). Also add an `engines` field to both `package.json` files with that value.
3. Backend and frontend runtime dependencies as `name==exact locked version` (read from each `package-lock.json`, not the `^` ranges). Dev dependencies in a separate commented block.
4. Commands: backend `npm ci --omit=dev` then `npm start`; frontend `npm ci` then `npm run build`, serve `frontend/dist`.
5. Environment variable NAMES only, grouped by service (Supabase, SMTP, PayMongo, Gemini, ID Analyzer, Face++, check-in secrets, admin face and device settings), copied from `backend/.env.example` and `frontend/.env.example`. No values.
6. Required migrations: list `supabase/migrations/001` through the newest one, in order.
7. Note that `backend/.env` and `frontend/.env` must never be committed or shared (they were inside my zip); confirm `.gitignore` covers them and tell me if tracked.

## Part B: Remove Identity Verification (admin, Operations) completely
Keep everything about admin FACE verification in Security (`AdminSecurity.jsx` Face confirmation card, `routes/adminFace.js`, `StepUpModal`, `AdminFaceCapture`, `services/adminFace/*`, migration 042).

Remove:
- Frontend: nav item "Identity Verification" in `AdminLayout.jsx`; the route and import in `App.jsx`; `pages/admin/AdminIdentityVerification.jsx` and its `.module.css`; `components/identity/IdentityCapture.jsx` and its `.module.css` (verify nothing else imports them first).
- Backend: `routes/identityVerification.js` and its mount in `server.js`; `jobs/identityRetention.js` and its cron line in `jobs/emailJobs.js`; `services/identityProviders.js` (OCR.space and Face++ member ID flow; `services/adminFace/faceppClient.js` is separate and stays); `scripts/test-identity-verification.mjs` and the `test:identity-verification` npm script; the `identity_verifications` check in `scripts/check-postgrest-embeds.mjs`.
- Docs and config: `docs/identity-verification.md`, the identity lines in `docs/database.md`, `ID_IMAGE_RETENTION_DAYS` and any OCR.space key in `.env.example`, and the `.github/skills/biometric-id-verification` wording that points to the removed page (keep the skill, update it to admin face only). Leave old prompts alone as history.
- Do NOT delete migration 041. Add a new migration (next number) that drops the `identity_verifications` table, its policies and the `identity_verification_status` type, with `if exists`. The `identity-verifications` storage bucket cannot be removed safely by SQL: say so in the final reply and tell me to empty and delete it in the Supabase dashboard.

Decouple first (admin face imports from the file being deleted):
- `routes/adminFace.js` and `lib/adminFaceImages.js` import `IdentityInputError` and `validateIdentityImage` from `lib/identityVerification.js`. Move `IdentityInputError`, `sniffImageMime`, `validateIdentityImage` and the 8 MB constant into a new `lib/faceImageInput.js`, update both imports (and `scripts/test-admin-face.mjs` if needed), then delete `lib/identityVerification.js`.
- In `adminFace.js` remove the three `/admin/identity-verifications/...` step-up guards (lines near 351 to 353). Keep every other guard.

Check: `grep -rniE "identity-verification|identityVerification|IdentityCapture|identity_verifications"` over `backend/src`, `backend/scripts`, `frontend/src`, `docs`, `supabase/schema.sql` returns nothing except the new drop migration and old migration 041.

## Part C: Face verification when an admin signs in on a new device (like GCash)
Today: admin password, then the authenticator gate (`AdminMfaGate`), then face only for sensitive actions. Add a device check after the authenticator gate.

Behavior:
1. **Device identity.** The browser keeps a random `fm_device_id` (crypto-random, 32 bytes, base64url) in `localStorage` (try/catch; if storage is blocked, treat as an untrusted device every time). Send it as header `X-Device-Id` from `api()`, `apiText()` and `downloadApi()`. The server stores only a SHA-256 hash (use an HMAC with a server secret from env, same style as `adminFaceOtpCrypto.js`).
2. **Migration** (new file): `admin_trusted_devices` (id, user_id fk profiles on delete cascade, device_hash, label from a sanitized short user-agent summary, created_at, last_used_at, expires_at; unique user_id + device_hash; index on user_id + device_hash + expires_at). RLS on, all rights revoked from anon and authenticated, service_role policy, exactly like migration 042.
3. **Backend** (new `routes/adminDevices.js`, mounted with the other admin routes, auth + admin role + aal2 like `/admin/face-stepup`):
   - `GET /admin/device/status`: returns `{ enrolled, trusted }` for this user and `X-Device-Id`; when trusted, slide `expires_at` forward (`ADMIN_DEVICE_TRUST_DAYS`, default 30).
   - `POST /admin/device/trust`: requires a valid step-up grant for the current session (reuse `latestGrant`/`grantIsValid`; face or the existing email-code grant both count); inserts or refreshes the device row; audit log row.
   - `GET /admin/devices` (label, created, last used, "this device" flag) and `DELETE /admin/devices/:id` (own rows only, audit).
   - Deleting the face enrollment (`DELETE /admin/face-stepup/enrollment`) also deletes this admin's trusted devices.
4. **Server enforcement**, not just UI: in `middleware/auth.js` after the MFA gate, for `role === 'admin'` with an existing face enrollment, require a trusted, unexpired device, else `403 { code: 'DEVICE_VERIFICATION_REQUIRED' }`. Exempt only `/api/admin/face-stepup/*`, `/api/admin/device/*`, and the auth endpoints. Not enrolled means allowed (same rule as `requireFaceStepUp`). Env flag `ADMIN_DEVICE_VERIFICATION_ENFORCED` (default true; `false` disables) like the other flags, documented in `.env.example`. Keep it to one indexed query per request and make a missing table fail closed with a clear log, not a silent pass.
5. **Frontend gate**: new `components/admin/AdminDeviceGate.jsx` (+ module css, matching `AdminMfaGate` look), placed in `ProtectedRoute.jsx` as `<AdminMfaGate><AdminDeviceGate><Outlet/></AdminDeviceGate></AdminMfaGate>`. Also react to a `fitmetrics:device-required` event that `api()` dispatches on `DEVICE_VERIFICATION_REQUIRED`.
   - Trusted: render children, no flash (skeleton or the existing "Checking..." style while checking).
   - New device and enrolled: full-screen "Confirm it's you on this device". Reuse the capture and verify flow from `StepUpModal` (live selfie, attempts left, lockout message, email-code fallback only when the backend allows it, never after a face mismatch). Extract shared logic into a hook or component rather than copying. On success call `/admin/device/trust`, toast, continue. "Log out" button always visible.
   - New device and NOT enrolled: screen "Set up Face ID for your admin account" with the existing enrollment wizard (consent, ID if `require_id`, selfie, review). Extract the wizard from `AdminSecurity.jsx` into `components/admin/AdminFaceEnrollWizard.jsx` and use it in both places. After a successful enroll, trust this device automatically. Also a visible "Set up later" link that lets them in without trusting the device (they will be asked again next sign-in).
6. **Security page**: new "Trusted devices" card (list with "This device" tag, Remove with confirm dialog; removing this device logs a re-check on next request). Skeleton and `InlineError` for loading and failure, matching the page layout.
7. Rate limits, lockout and the 15-minute face failure window stay as they are. Do not weaken any existing check.

## Part D: Disclaimers
Add this notice (short, calm, plain English) at the top of the Face confirmation card in `AdminSecurity.jsx` and on both new gate screens: "Face verification is for administrators only. It is used by the admin to verify their own identity on a new device and for sensitive actions. It is not used for members or staff, and it is not a member ID check." Do not show any face-verification UI or text in the clerk or member areas. Mention in the consent text that a new device may ask for a live selfie (keep consent version `admin-face-consent-v1` unless you must change wording; if you change it, bump to `v2`, accept both on the server, and say so).

## Tests and checks
- Backend: `node --check` on every changed file; new `scripts/test-admin-device.mjs` (+ `test:admin-device` npm script) for the pure logic: hashing, expiry and sliding window, trusted/untrusted decision, exempt-path matching, label sanitizing. Extend `test-admin-face.mjs` if imports changed. `npm run check:guards`, `npm run test:admin-face`, `npm run test:admin-mfa`.
- Frontend: `npm run build`, `npm run lint`, `node scripts/check-css-module-scope.mjs`, `node scripts/check-toast-migration.mjs`.

## Final reply
1. Files added, changed, deleted. 2. New migration filenames and the order to apply them (I run them in Supabase). 3. Env variables added. 4. Manual tests: sign in on a trusted device (no prompt); new browser with enrolled face (selfie prompt, then trusted); wrong person (no email fallback); camera denied then email code; no enrollment (enroll at the gate, and "Set up later"); remove a trusted device then sign in again; remove face enrollment clears devices; direct API call from a new device returns `DEVICE_VERIFICATION_REQUIRED`; clerk and member unaffected; Identity Verification nav and URL gone. 5. Remaining risks and what you ran versus only read.
