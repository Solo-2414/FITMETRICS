---
description: "Frontend for the admin face step-up: enrollment wizard, a global 'Confirm it's you' modal that retries blocked requests, and email-code fallback."
agent: 'agent'
---
# Task 31: Admin face step-up (frontend)

Use `design-freeze`, `toast-feedback`, `skeleton-fidelity`, `biometric-id-verification` and `verify-before-done`.

## Goal and scope
Tasks 29 (TOTP) and 30 (face step-up backend) are done. Build the UI for task 30's endpoints. Admin area only. Do not change the login page, the clerk or member areas, or the existing member identity-verification page. Edit existing files in place and match the existing look.

## Read first, summarize in 8 lines
`frontend/src/lib/api.js`, `frontend/src/App.jsx`, `components/admin/AdminLayout.jsx`, `pages/admin/AdminSecurity.jsx` (from task 29), `components/ui/toast/*` (toast, `ConfirmProvider`, `ConfirmDialog.module.css`), `components/ui/InlineError.jsx`, `components/ui/Skeleton.jsx`, and the backend contract in `backend/src/routes/adminFace.js` and `backend/src/middleware/faceStepUp.js`. Use the real response shapes from that code.

## Build
1. **Global step-up handling.** In `lib/api.js`, when a response is `403` with `code: 'STEPUP_REQUIRED'` (and the request is not one of the `/admin/face-stepup/` endpoints), call a registered handler that opens the step-up modal. If the admin confirms, retry the ORIGINAL request exactly once; if cancelled, reject with a normal friendly error. No loops, no double prompts when several requests fail at once (queue them behind one modal).
2. **Find every caller that bypasses `api()`** (report downloads as blob, `window.open`, plain `fetch`, `<a href>` with a token) and hits a protected endpoint. Make them go through the same step-up handling, or report them. List the protected routes from `adminFace`/`faceStepUp.js` usage and check each one's frontend caller.
3. `context/StepUpProvider.jsx`, mounted inside `AdminLayout` only, exposing `requestStepUp(): Promise<boolean>` and registering itself with `api.js`.
4. `components/admin/StepUpModal.jsx`, reusing the existing modal and confirm-dialog styles: title "Confirm it's you", short guidance (centered face, good light, no hat or mask), live preview, Capture, retake and Submit. States: camera loading, camera denied or missing, verifying (disabled buttons, `aria-live`), failed (plain-English message from reason codes and attempts left), locked (when it can try again), provider unavailable, success. Focus trap, Escape cancels, keyboard operable, screen-reader labels.
5. **Email-code fallback** inside the same modal: show "Send a code to my email" ONLY when the backend says fallback is available (camera missing, provider unavailable). Never offer it after a face mismatch or failed liveness. Flow: request, 6-digit input, verify, resend cooldown, then continue like a normal success.
6. `components/admin/AdminFaceCapture.jsx`: camera lifecycle with full cleanup (stop all tracks on close and unmount, revoke object URLs), mirrored preview, capture one frame as JPEG (max 1280 px). Nothing is uploaded until the admin presses Submit. Do not keep captured images in state after submit. No MediaPipe needed; liveness is verified on the server.
7. **Face section in `AdminSecurity.jsx`:** a "Face confirmation" card. Status (not enrolled, or enrolled on a date), then a wizard: (a) consent text with an unticked checkbox, using `admin-face-consent-v1`; (b) government ID photo (upload or camera) when `config.require_id` is true; (c) live selfie; (d) review and submit; (e) result via toast and reason-code messages. Also "Replace" (the step-up modal appears automatically) and "Remove" (confirm dialog, then step-up). Use the existing Skeleton for loading and `InlineError` for load failures.
8. **Consent text** (owner and privacy counsel should review the wording): says the ID photo and selfie are sent to ID Analyzer and Face++ for a one-time check; that the ID photo is not kept; that one reference selfie is kept privately until I remove it; that each later confirmation sends a live selfie for comparison and it is not kept; that processing happens outside the Philippines; and that face confirmation is an extra check on top of the authenticator app, not a replacement.
9. `lib/adminFaceReasons.js`: reason code to plain English (no scores, no technical terms, no hints that help someone beat the check).
10. A small banner on the admin dashboard, shown only while not enrolled, linking to the Security page, using existing alert styles.

## Rules
- Toast for results, `InlineError` for load failures, matching Skeleton for loading. Keep all copy short and calm; never blame the user on a failed check.
- No `console.log` of images, blobs or API responses. No secrets in the frontend.
- Keep the `design-freeze`: no restyling of existing pages; add only the new components and the minimal new CSS classes.

## Verify before done
Frontend: `npm run build` and `npm run lint`. Check by reading that every protected endpoint's caller is covered by step-up handling.

## Final reply
1. Files changed and the list of protected actions with the frontend caller of each. 2. Manual tests: enroll with a good ID and selfie; wrong-name ID; expired ID; camera denied then email code; wrong person (no fallback offered); report download triggers the modal and then succeeds after confirming; two protected requests at once show one modal; grant expires after the configured minutes; a new login needs a new confirmation; replace; remove; clerk and member unaffected. 3. Remaining risks and anything I could not verify. 4. What I ran vs only read.
