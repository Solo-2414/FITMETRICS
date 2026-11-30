---
description: "Make every editable Admin Settings control work end to end and replace hardcoded gym details across the whole app with the saved settings."
agent: 'agent'
---
# Task 35: Admin Settings fully functional, no hardcoded gym details

Use `design-freeze`, `toast-feedback`, `skeleton-fidelity`, `supabase-migration-review` and `verify-before-done`.

## How to use my notes
Notes come from an older snapshot; read the current code first and verify each lead. Edit in place, keep the look. Never open `.env`. Do NOT run SQL; give me migration files. Settings changes are a protected admin action (face step-up from tasks 30 and 31): keep that working.

## Part A: Audit every setting
Files: `frontend/src/pages/admin/AdminSettings.jsx`, `backend/src/routes/admin.js` (`GET/PATCH /admin/settings`, `validateSettings`), `backend/src/services/maintenance.js` (`getGymSettings`, cache, `clearSettingsCache`), `gym_settings` columns across migrations 001, 011, 012, 029, 035 and later.
Build a table (in your final reply) with one row per editable control: control label, column, validated on the server?, saved?, reloaded after refresh?, and WHO CONSUMES IT. Then make each one work end to end:
- Saved with validation, audited, cache cleared, and the page shows the saved value after a hard refresh.
- Actually used by the feature it controls. Examples to check: `expiry_reminder_days` drives the reminder job; `notifications.email` and `notifications.in_app` gate sending; `allow_member_registrations` gates registration; `show_live_capacity` controls what members see; `floor_capacity` (the live-capacity code reads it but the PATCH allowlist in the snapshot does not include it; verify); `payment_modes` limits clerk payment options; maintenance mode, message and scheduled start; the business and receipt fields (legal name, address, TIN, VAT status, series prefix, BIR note, footer note) appear on receipts, receipt emails and report headers; support email and phone; `churn_reminder_message`; email provider priority and analytics settings if they are on the page.
- A control that is editable but has no real effect: wire it up if reasonable; otherwise remove or disable it with an honest note and list it for me. No fake switches.
Page UX: dirty-state tracking, per-field inline validation errors, an unsaved-changes warning, a confirm before turning maintenance on, edits preserved when a save fails, matching skeleton, toast on success.

## Part B: Replace hardcoded gym details everywhere
Leads: "Analyn's Fitness Gym" and "FITMETRICS" strings, the phone number, email address and opening hours are written directly in `Footer.jsx`, `Navbar.jsx`, `LandingPage.jsx`, `Login.jsx`, `ForgotPassword.jsx`, `CheckIn.jsx`, `MaintenanceScreen.jsx`, the three layouts (`AdminLayout`, `ClerkLayout`, `MemberLayout`), several member pages, `backend/src/lib/reports/pdfReport.js`, `xlsxReport.js`, the fallback in `admin.js`, and the email templates in `backend/src/services/mailer.js` (the `gymName` payload may be filled inconsistently).
Do:
1. Backend: `GET /api/public/gym-info` (no auth, rate limited, cached about 60 seconds with an ETag, using `getGymSettings`). It returns ONLY safe public fields: `gym_name`, `address`, `phone`, `email`, `support_email`, `support_phone`, the four hours values, `show_live_capacity`, `allow_member_registrations`. Never return TIN, legal name, payment modes, receipt notes or maintenance internals beyond what `/public/status` already exposes. Put the projection in a pure function with a test.
2. Frontend: `GymSettingsProvider` and `useGymSettings()` that fetch once, keep the value in memory, and refresh when an admin saves (dispatch a `fitmetrics:settings-changed` event after a successful PATCH). While loading, show neutral placeholders (not the old hardcoded brand) to avoid flashes. A single `formatHours()` helper builds "Mon-Sat 7:00 AM - 9:00 PM, Sun 3:00 PM - 9:00 PM" and handles empty values.
3. Replace the hardcoded values in every file above. Keep "FITMETRICS" only where it is the product name, and use `gym_name` wherever the text means the gym. Backend report builders, receipts and emails read the gym name and contact from settings (single helper), never a literal.
4. Leave the landing page's plans, coaches and statistics for task 38, but do the header, footer, hours and contact parts of it now.
5. Search the whole repo (frontend and backend) for leftover literals: the gym name, the phone number, the email, "7:00 AM", "9:00 PM", the address. List anything intentionally kept and why.

## Tests
`backend/scripts/test-settings.mjs` (offline, `npm run test:settings`): `validateSettings` cases (hours order, reminder days range, payment modes, booleans, lengths), the public projection (contains no private keys), `formatHours` cases. If `validateSettings` is not exported, extract it to `backend/src/lib/settingsValidation.js` with no behavior change.

## Verify before done
`node --check` on touched backend files, the tests, `npm run check:guards`; frontend `npm run build` and `npm run lint`.

## Final reply
1. The settings audit table. 2. Files changed and migrations (if any). 3. Controls you wired, removed or disabled, and why. 4. Leftover hardcoded literals. 5. Manual tests: change the gym name, hours and phone, refresh each role's pages and the landing page; toggle `allow_member_registrations`, `show_live_capacity`, payment modes and maintenance; check a receipt and a report header. 6. Risks and anything unverified. 7. What you ran vs only read.
