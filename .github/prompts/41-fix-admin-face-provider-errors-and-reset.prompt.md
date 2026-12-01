---
description: "Fix admin face verification: classify Face++ and ID Analyzer errors safely (stop hiding real causes behind provider_unavailable), make ID Analyzer transaction cleanup best-effort, handle ID ghost portraits, add a reset-admin-face script, recover cleanly from a missing reference image, throttle the device-trust write, and set trust proxy."
agent: 'agent'
---
# Task 41: Admin face verification reliability and recovery

Use `design-freeze`, `toast-feedback`, `biometric-id-verification`, `supabase-migration-review` and `verify-before-done`.

## How to work
- Read the current code first and verify every lead below; my notes come from a review of a zip snapshot. Edit in place and keep the look.
- Never open or print `.env` files. Do NOT run SQL; if the database needs a change, give me a migration file (next number after 047). Do not edit `frontend/dist`.
- Preserve everything from tasks 29 to 31, 39 and 40 (MFA, step-up, new-device gate, blink liveness, `api.js` handling). Do not weaken any server-side check: the server keeps doing its own quality, liveness, face match, name match, lockout and fallback rules.
- Admin area only. Clerk and member areas must not change.
- Do the parts in order A to H. After each part run its checks before moving on.

## What the audit log showed (context)
`audit_log` rows for `admin_face_enroll_failed` are a mix of:
1. `["provider_unavailable"]` with NULL diagnostics (most rows). The real cause is thrown away: `faceppClient.js` and `idAnalyzerClient.js` turn every non-OK response (bad key, bad image, wrong region, rate limit, real outage) into the same `unavailable` error.
2. `["id_not_authentic","id_name_mismatch"]` with `decision: "reject"` and warning codes such as `MISSING_ADDRESS` and `TEXT_FORGERY`. That is ID Analyzer rejecting the document, not a code fault. It is mostly the ID Analyzer profile and the photo.
3. `["provider_unavailable"]` where diagnostics already exist but `decision` is null and warnings are empty. A scan result was read and then a later call failed, or the scan response has no recognizable `decision`.

## Part A: Classify provider errors safely
In `backend/src/services/adminFace/faceppClient.js` and `idAnalyzerClient.js`:
1. Keep the retry behavior, but when a request finally fails, throw an error that carries `kind` from this set: `not_configured`, `auth_failed` (HTTP 401 or 403, or Face++ `AUTHENTICATION_ERROR`, `INVALID_API_KEY`-style codes), `bad_image` (Face++ `IMAGE_ERROR_UNSUPPORTED_FORMAT`, `INVALID_IMAGE_SIZE`, `IMAGE_FILE_TOO_LARGE`, ID Analyzer 400 about the image), `rate_limited` (429, `CONCURRENCY_LIMIT_EXCEEDED`), `unavailable` (network, timeout, 5xx), `invalid_response`.
2. Also carry `operation` (`detect_selfie`, `detect_id`, `compare`, `scan`, `liveness`, `face_verify`, `delete_transaction`), the HTTP `status` as an integer, and a `providerCode`: the provider's error code string, uppercase, kept only if it matches `/^[A-Z_]{3,60}$/`, otherwise null. Pass `operation` in from the callers. Never keep provider error text, request bodies, images, names or document numbers.
3. Extend `lib/adminFaceDiagnostics.js` (`safeProviderFailure`) so it returns `{ provider, operation, kind, status, code }` with allow-listed values only.
4. In `routes/adminFace.js`, in the enrollment and verification catch blocks, put that object in `audit_log.details.provider_diagnostics.provider_error` and print one `console.warn` line with the same safe object. Keep `admin_face_attempts` reason codes exactly as they are (its check constraint stays).
5. Mapping to the user:
   - `bad_image` on the selfie becomes `selfie_quality_low`; on the ID becomes `id_unreadable`. Return 422, not 503, and record outcome `fail`.
   - Every other kind keeps today's `provider_unavailable` behavior and today's fallback rules. Do NOT change who gets the email fallback; I will decide that separately. Mention this risk in the final reply: a bad key currently looks like an outage and can unlock the email fallback.
6. Add the safe config summary at startup (already there for presence). Add the `ADMIN_FACE_REQUIRE_ID_ON_ENROLL` value and `IDANALYZER_REGION` value to it. No secrets.

## Part B: ID Analyzer cleanup must never overturn a result
In `routes/adminFace.js`, `runAndDeleteIdAnalyzerTransaction`:
1. A failed `deleteTransaction` must be caught, logged as a safe `console.warn` (`provider_error` object, no transaction id), and must NOT replace the returned result or turn it into `provider_unavailable`.
2. A response with no `transactionId` must not fail the check. Log one safe warning and continue; just skip the delete.
3. Keep deleting whenever an id is present, including when the result itself is a failure.

## Part C: Find out where the face-match score really is (no guessing)
`scanResult()` reads `scan.scores.faceCompare`. I could not confirm that field name in ID Analyzer's docs, and a third-party spec lists `faceMatch` instead. Do not change the logic yet.
1. Extend `sanitizeProviderDiagnostics` with `response_keys`: the top-level key names of the scan response, plus the key names under `face`, `faceMatch`, `scores`, `verification` and `data` when those are objects. Key names only, each matching `/^[A-Za-z][A-Za-z0-9_]{0,39}$/`, max 40 total. Never values.
2. Also add booleans `decision_present` and `transaction_id_present`.
3. Write these into the failure diagnostics for both enrollment and verification (the `/face` and `/liveness` responses too).
4. In the final reply, tell me exactly how to read these new keys from `audit_log`, so we can decide in a follow-up task which field holds the face match and whether the separate `/liveness` call is redundant (ID Analyzer's docs say `/face` includes passive liveness).

## Part D: ID ghost portraits
`detectIdPortrait` currently fails unless Face++ finds exactly one face on the ID. Many IDs print a second, smaller ghost portrait.
1. Keep zero faces as a failure (`no_portrait_face_found: true`).
2. For two or more faces, use `face_rectangle` area. Treat the ID as valid when the largest face is at least 2.5 times the area of the next largest; otherwise keep failing. Put the threshold in a named constant.
3. Record `id_face_count` (integer) in diagnostics.
4. Confirm in Face++ documentation that `compare` uses the largest face in each image; if it does not, crop to the largest face before comparing. Say what you found.
5. Unit tests: one face, zero faces, ghost portrait accepted, two equal faces rejected.

## Part E: reset-admin-face script and clean missing-image handling
1. New `backend/scripts/reset-admin-face.mjs`, modeled on `reset-admin-mfa.mjs` (same safety style, `--yes` required, admin email argument, never prints secrets). Default action: remove that admin's trusted devices, grants, codes, attempts and enrollment row, and remove every object under `<user_id>/` in the `admin-face-reference` bucket using the storage API (list then remove, not SQL). Add `--attempts-only` which only deletes `admin_face_attempts` rows (clears a lockout and nothing else). Write one `audit_log` row (`admin_face_reset`, via script). Add npm script `admin:reset-face`. Document it in `SETUP.md` or the existing admin recovery notes.
2. In `/admin/face-stepup/verify`: if the reference image cannot be downloaded (object missing), do not return a generic 500. Log a safe warning, record nothing as a failed face attempt, and return 409 with `reason_codes: ['no_reference']` and `code: 'FACE_REFERENCE_MISSING'`.
3. In `DELETE /admin/face-stepup/enrollment`: if the stored object is already missing, continue and delete the row, devices and grants instead of aborting. Keep `requireFaceStepUp` on that route.
4. Frontend (`StepUpModal.jsx`, `AdminDeviceGate.jsx`): when `FACE_REFERENCE_MISSING` is returned, show a plain message that the stored face photo is missing and the owner must run the reset, with the existing Log out button. No new flows, no weakening of enrollment replacement.

## Part F: Smaller reliability fixes
1. Migration `048_admin_device_trust_throttle.sql`: replace `check_admin_device_trust` so it only slides `last_used_at` and `expires_at` when `last_used_at` is older than 1 hour. Same signature, same return columns, same grants, `create or replace`. Update `test-admin-device.mjs` if any pure logic changes.
2. `jobs/adminFaceCleanup.js`: pass `{ count: 'exact' }` to the three delete calls so the returned counts are real.
3. `server.js`: add `app.set('trust proxy', ...)` driven by a new env var `TRUST_PROXY_HOPS` (whole number 0 to 5, default 0, invalid value throws at startup with a clear message). Add it to `.env.example` with a comment: set to 1 when the API runs behind one proxy such as a hosting platform, otherwise rate limits and IP hashing see the proxy address for everyone.
4. Do not change the email fallback rules, lockout rules, thresholds or the consent text.

## Part G: schema.sql
`supabase/schema.sql` has none of the admin face objects. Append the tables, indexes, RLS, grants, policies, the three RPCs, the email type constraint value and the bucket from migrations 042, 047 and 048 so a rebuild from schema.sql matches the migrations. Do not touch earlier content. Say how you verified it matches.

## Part H: Docs
Update `docs/database.md` and the biometric skill only where they are now wrong. Leave old prompts alone.

## Tests and checks
- Extend `backend/scripts/test-admin-face.mjs`: error classifier (each kind, code allow-list, no leakage of provider text), diagnostics `response_keys` sanitizer, transaction delete failing without changing the result, missing `transactionId`, ghost portrait rules, `bad_image` mapping.
- Backend: `node --check` on every changed file; `npm run test:admin-face`, `npm run test:admin-device`, `npm run test:admin-mfa`, `npm run check:guards`.
- Frontend: `npm run build`, `npm run lint`, `node scripts/check-css-module-scope.mjs`, `node scripts/check-toast-migration.mjs` (report any failure and whether it existed before your change).

## Final reply
1. Files added, changed, deleted. 2. Migration filename and the order to apply (I run it in Supabase). 3. Env variables added. 4. How to read the new `provider_error` and `response_keys` from `audit_log` (give me one read-only SQL query). 5. Which ID Analyzer warning codes come from the profile and how to relax them in the dashboard, specifically `MISSING_ADDRESS` (the profile requires an address field that many IDs do not have) and `TEXT_FORGERY` (an authenticity warning that photos of screens, photocopies and sample images commonly trigger; keep it generic in the UI). 6. Manual tests: wrong Face++ key shows a specific safe code in the log; Face++ outage; ID with a ghost portrait; delete-transaction failure still passes a good check; missing reference image gives `FACE_REFERENCE_MISSING`; `admin:reset-face` for one admin and `--attempts-only` clears a lockout; many parallel admin requests no longer write the device row each time. 7. Remaining risks and what you ran versus only read.
