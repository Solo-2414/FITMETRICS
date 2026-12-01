---
name: biometric-id-verification
description: "Use for FITMETRICS administrator face enrollment, new-device checks, and sensitive-action confirmation. Protects admin face images and consent."
---

# Admin face verification rules

Face images and any optional enrollment ID image are sensitive personal data. The gym is in the Philippines, so the Data Privacy Act of 2012 likely applies; tell the owner to confirm requirements with a lawyer or the National Privacy Commission (you are not giving legal advice). Treat this as the most sensitive data in the system.

## Rules
- Scope: administrator's own face enrollment, new-device verification, and sensitive-action confirmation only. Never add face-verification UI, APIs, or text to member or clerk flows.
- Consent first: require an explicit unticked checkbox with purpose and retention text before capture; store consent timestamp and version. Keep v1 accepted when introducing a new consent-text version.
- Storage: use only the private `admin-face-reference` bucket, never `/frontend/public`. Use random UUID paths, strip EXIF, validate file size/MIME/magic bytes, and never expose raw storage paths or public URLs.
- Minimize data: keep only the reference selfie and the minimum enrollment result/ID fields required by the admin face flow. Delete the reference after the configured retention window or when the admin removes enrollment. Do not persist face embeddings/templates.
- Liveness and comparison: use the existing server-side provider flow and state clearly that liveness and face matching do not stop every spoof or impersonation attempt. Never weaken the existing failure window, lockout, or fallback restrictions.
- Optional enrollment ID: validate legibility and never log or display a full ID number; mask all but the final four characters in UI and audit rows. Do not create a member ID-verification or clerk review workflow.
- Libraries/models: verify current official documentation and licenses before changing providers. No new third-party face API without telling the owner first.
- Access and reliability: require admin authentication and MFA, keep storage private, handle camera denial with only the existing backend-allowed email fallback, and provide keyboard/screen-reader labels.
- Backend: validate requests, rate limit attempts, audit enrollment/removal and trusted-device changes, and use RLS on backend-only tables with direct access revoked from `anon` and `authenticated`.
- Provider failures: retain only the allow-listed provider, operation, kind, HTTP status, and provider error code. Never log provider response text, request/response values, images, names, document numbers, or storage paths. Transaction cleanup is best-effort and must not overturn a verification result.
- Recovery: if the private reference object is missing, do not count it as a failed face attempt; return `FACE_REFERENCE_MISSING` and direct the admin to log out and ask the owner to run `npm run admin:reset-face -- <admin-email> --yes`. `--attempts-only` clears only the failure window/lockout.
- Frontend: route action results through toast feedback, load failures through `InlineError`, loading states through matching `Skeleton` components, and preserve existing page design with `design-freeze`.

## Final reply additions
A data inventory table for admin face and trusted-device data: what is stored, where, who can read it, for how long, and how it is deleted.
