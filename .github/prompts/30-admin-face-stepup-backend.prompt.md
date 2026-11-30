---
description: "Backend for an admin face-confirmation step-up (Face++ + ID Analyzer) on top of TOTP: enrollment with ID check, live verification, time-limited grants, email-code fallback."
agent: 'agent'
---
# Task 30: Admin face step-up (backend)

Use `biometric-id-verification`, `supabase-migration-review` and `verify-before-done`.

## Approval
I explicitly approve ID Analyzer API v2 and Face++ (faceplusplus.com, NOT FaceApp) as third-party processors for this task. Images go from the backend only, never from the browser. Do not stop to ask again.

## Goal and scope
Task 29 (TOTP, `aal2` enforced for admins) is already done. This adds a THIRD check for dangerous admin actions: the owner confirms with a live face scan. Backend only; the UI is task 31. Do NOT modify the existing member identity module (`identityVerification.js`, `identityProviders.js`, migration 041); create new files and reuse its helpers by import only.

Design (confirm in your summary, tell me if something is wrong):
- Enrollment happens once, only for the logged-in admin's OWN account (user id from the token, never from the body). It needs `aal2`. The ID check runs once at enrollment: a government ID photo and a selfie go through ID Analyzer and Face++. The ID image is processed in memory and is NOT stored. Only the reference selfie is kept, in a private bucket.
- Live verification: a fresh selfie is processed in memory, compared with the reference, never stored. On pass a time-limited grant is created, bound to the current session.
- Face confirmation never replaces TOTP; the admin must already be `aal2`.
- Face failure (no match, failed liveness) never unlocks a fallback. Only technical unavailability (provider down, no camera) offers an email-code fallback, a different factor.
- Until an admin has enrolled, sensitive actions need only `aal2` (so nobody is locked out during rollout). Say this clearly in the final reply.

## Read first, summarize in 8 lines
`backend/src/middleware/auth.js` (and `lib/authClaims.js` from task 29), `server.js`, `routes/identityVerification.js`, `lib/identityVerification.js`, `services/identityProviders.js`, `jobs/identityRetention.js`, `services/passwordReset.js`, `lib/passwordResetCrypto.js`, `services/emailQueue.js`, `services/mailer.js`, migrations 008, 011, 040 and 041, `routes/admin.js`, `routes/users.js`, `routes/ai.js`, report routes.

## Verify provider APIs from official docs
- ID Analyzer v2 (https://developer.idanalyzer.com): scan (document + face, profile), the 1:1 face and liveness endpoints, US/EU base URL, response fields (decision, warnings, face match, liveness, parsed name and expiry, transaction id), how to delete a transaction. Prefer ONE call that returns both face match and liveness if the docs show it. Tell me which API key scopes were needed (`scan`, `face`, `liveness`, `transaction:delete`).
- Face++ (https://console.faceplusplus.com/documents): `/facepp/v3/detect` attributes for blur, face quality, head pose, eye status; `/facepp/v3/compare` with `confidence` and `thresholds`; QPS/concurrency error messages.
- Unconfirmed fields: parse defensively and list them under "unsure". Do not invent fields.

## Migration 042 (next number, idempotent, never edit 041)
All tables backend-only: RLS on, `revoke all from public, anon, authenticated`, `grant all to service_role`, no policies for authenticated.
- `admin_face_enrollments`: `user_id uuid primary key references profiles(id) on delete cascade`, `reference_image_path text not null`, `enrolled_at timestamptz default now()`, `consent_version text not null`, `consent_at timestamptz not null`, `id_doc_type text`, `id_last4 varchar(4)` (check `^[A-Z0-9]{4}$`), `id_name_match boolean`, `idanalyzer_decision text`, `facepp_band text`. No names, DOB, ID number or raw provider data.
- `admin_stepup_grants`: `id uuid pk`, `user_id`, `session_id text not null`, `method text` (check `face`, `email_otp`), `created_at`, `expires_at`; index on `(user_id, session_id, expires_at)`.
- `admin_face_attempts`: `id`, `user_id`, `kind` (`enroll`, `verify`, `otp`), `outcome` (`pass`, `fail`, `provider_unavailable`), `reason_codes text[]`, `created_at`; index on `(user_id, created_at desc)`.
- `admin_stepup_codes`: mirror `password_reset_codes` from migration 040 (hash only, expiry, attempts, used_at). Add an email type or enum value if `emailQueue`/`mailer` require it.
- Private storage bucket `admin-face-reference` (not public, image/jpeg only, 8 MB), with restrictive deny policies for `anon` and `authenticated` copied from 041.
- Run `supabase-migration-review`. Do NOT run SQL; tell me the file to run.

## Env (`backend/.env.example` only, never `.env`)
Existing: `FACEPP_API_KEY`, `FACEPP_API_SECRET`, `FACEPP_PASS_BAND` (`1e-3`, `1e-4` default, `1e-5`). New: `IDANALYZER_API_KEY`, `IDANALYZER_REGION` (`us`/`eu`), `IDANALYZER_PROFILE`, `ADMIN_FACE_STEPUP_ENFORCED=true`, `ADMIN_FACE_STEPUP_MINUTES=15`, `ADMIN_FACE_REQUIRE_ID_ON_ENROLL=true`, `ADMIN_FACE_MAX_FAILURES=5`.

## New backend files (one responsibility each)
- `services/adminFace/faceppClient.js` (detect, compare with thresholds) and `services/adminFace/idAnalyzerClient.js` (scan, face/liveness, delete transaction). Plain `fetch`, 30 s timeout, retry ONCE on timeout, 429, 5xx and Face++ concurrency errors, typed errors, keys read only from env, nothing logged.
- `lib/adminFaceImages.js`: validate (reuse `validateIdentityImage` from `lib/identityVerification.js` by import), re-encode with sharp (strip metadata, max 1600 px, under 900 KiB).
- `lib/adminFaceDecision.js` (pure, unit tested): `evaluateEnrollment`, `evaluateVerification`, `lockoutState`, `fallbackAllowed`, `grantIsValid`, `publicResult`.
- `lib/adminNameMatch.js`: structured-name match against the admin's `profiles.full_name`. Normalize: NFKD, strip diacritics (Ñ to N), lowercase, drop punctuation and suffixes (jr, sr, ii, iii), expand `ma.` to `maria`, join particles (`dela`, `de la`, `del`, `delos`). Accept `SURNAME, GIVEN` and `GIVEN SURNAME`. A token matches if equal or within 1 edit for tokens of 5+ characters. Result `match` = surname plus at least one given name; otherwise `partial`, `mismatch` or `unreadable`.
- `middleware/faceStepUp.js`: `requireFaceStepUp` (below).
- `routes/adminFace.js` mounted under `/api` with `router.use('/admin/face-stepup', requireAuth, requireRole('admin'))` (path prefix mandatory). Register in `server.js`.
- `jobs/adminFaceCleanup.js` (node-cron, Asia/Manila, like `identityRetention.js`): hourly delete expired grants and codes, delete attempts older than 30 days, remove reference images whose owner is no longer an active admin. Register it the same way the retention job is registered.

## Decision rules
- Face++ band: `strong` (>= 1e-5 threshold), `match` (>= 1e-4), `weak` (>= 1e-3), `none`. A pass needs a band at or above `FACEPP_PASS_BAND`.
- Enrollment passes ONLY if all are true: selfie quality gate OK (Face++ detect: exactly one face, not blurry, roughly frontal, eyes open); ID Analyzer decision `accept` (authentic, not expired), its face match identical and liveness passed; Face++ compare (selfie vs ID photo) at or above the pass band; name result `match`. If `ADMIN_FACE_REQUIRE_ID_ON_ENROLL` is `false`, skip the ID parts and require quality, liveness and a clean single face.
- Verification passes ONLY if: quality OK, server-verified liveness passed, Face++ compare (live vs reference) at or above the pass band. If ID Analyzer's 1:1 face endpoint is usable with the reference, it must agree too (report which you used).
- Lockout: `ADMIN_FACE_MAX_FAILURES` failed verifies in 15 minutes lock the face path for 15 minutes (`429 { code: 'FACE_LOCKED', retry_after }`). `provider_unavailable` does not count as a failure. Also an IP rate limit on every route here.
- Reason codes come from a fixed allowlist: `selfie_quality_low`, `liveness_failed`, `face_no_match`, `face_weak_match`, `id_not_authentic`, `id_expired`, `id_name_mismatch`, `id_unreadable`, `provider_unavailable`, `no_reference`, `locked`. Responses and DB rows contain ONLY codes, never scores, thresholds, provider text, names or ID numbers.

## Endpoints
- `GET /admin/face-stepup/status`: `{ enrolled, enrolled_at, consent_version, grant: { active, expires_at, method }, locked_until, fallback_available, config: { minutes, require_id } }`.
- `POST /admin/face-stepup/enroll` (multipart `selfie_image`, `id_image`, `consent='true'`, `consent_version='admin-face-consent-v1'`): needs `aal2` and consent. If a reference already exists, it also needs an active grant (replacement). Success stores the reference selfie (random UUID path), deletes the previous reference object, creates a grant and audits. Failure returns 422 with reason codes. Delete any ID Analyzer transaction afterwards; treat null id or "not found" as already deleted.
- `POST /admin/face-stepup/verify` (multipart `selfie_image`): pipeline above. Pass: create a grant bound to `req.auth.sessionId` (fail closed if the session id is missing), expiry `ADMIN_FACE_STEPUP_MINUTES`. Fail: 422 `{ verified: false, reason_codes, attempts_left }`.
- `POST /admin/face-stepup/fallback/request` and `/fallback/verify`: email code (6 digits, hashed, 10 min, 5 attempts, single use, 60 s resend cooldown, sent only to the admin's own profile email, same patterns as the password-reset service). Allowed only when the last attempt in the past 15 minutes was `provider_unavailable`, or the client sends `reason: 'no_camera'`. NOT allowed after `face_no_match`, `liveness_failed` or `locked`. Success creates a grant with method `email_otp`.
- `DELETE /admin/face-stepup/enrollment`: needs an active grant; removes the object and the row; audits.
- Optional security alert email on enrollment, replacement and lockout, only if adding an email type is a small change; otherwise skip and report.

## `requireFaceStepUp` and where it applies
Runs after `requireAuth` and `requireRole('admin')`. Behavior: if `ADMIN_FACE_STEPUP_ENFORCED === 'false'`, continue; if the admin has no enrollment, continue; else require a non-expired grant for `(user_id, session_id)`, otherwise respond `403 { code: 'STEPUP_REQUIRED', error: 'Confirm it\u2019s you to continue.' }`.
List all admin routes first, then apply it ONLY to: (a) viewing or deleting identity images and approving/rejecting identity records; (b) creating, changing the role of, deactivating or deleting accounts, and resetting someone's password; (c) changing gym settings: maintenance mode, payment modes and QR settings, email/SMTP settings, AI and analytics settings; (d) downloading or exporting reports and member exports; (e) changing membership plan prices and discounts; (f) replacing or removing the face enrollment. NOT dashboards, attendance analysis, chatbots, read-only lists or announcements. Show me the exact route list in your final reply.

## Audit
`admin_face_enrolled`, `admin_face_enroll_failed`, `admin_face_replaced`, `admin_face_removed`, `admin_face_verified`, `admin_face_verify_failed`, `admin_face_locked`, `admin_stepup_fallback_requested`, `admin_stepup_fallback_verified`. Details contain codes only.

## Tests (offline, mocked `fetch`, `npm run test:admin-face`)
Enrollment and verification decision matrices; name matching (`DELA CRUZ, JUAN`, `Juan Dela Cruz`, `Muñoz`, `Ma. Santos`, partial, unreadable); Face++ band mapping; lockout window; fallback allowed after provider outage but refused after a face mismatch; grants bound to the session id and expiring; provider client retries once; `publicResult` leaks no scores; the live selfie and ID image are never written to storage or logs.

## Verify before done
`node --check` on every touched file, `npm run test:admin-face`, `npm run test:identity-verification` (existing, must still pass), `npm run check:guards`.

## Final reply
1. Files changed and the exact sensitive-route list. 2. Migration 042 to run. 3. Env to set and the ID Analyzer API key scopes needed. 4. Updated data inventory table (reference selfie, enrollment row, grants, attempts, codes: where, who reads, how long, how deleted, including provider-side). 5. Manual test steps (good enrollment, wrong name ID, expired ID, photo of a photo, wrong person, provider down then email code, lockout, replace, remove, grant expiry). 6. Risks: face adds limited protection if my phone and password are both stolen, spoofing and deepfakes, lighting and glasses false rejects, rollout window before enrollment, cross-border processing and legal review. 7. What I ran vs only read, and anything unsure.
