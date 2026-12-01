# FITMETRICS – Auth setup (Supabase + Express + React)

## What's in this package
| Path | New / Replaces | Purpose |
|---|---|---|
| `supabase/schema.sql` | new | profiles table, roles, RLS, signup trigger |
| `backend/` (whole folder) | new (your `backend/` was empty) | Express API: create users, manage roles/status |
| `frontend/src/lib/supabase.js`, `lib/api.js` | new | Supabase client + helper to call your backend |
| `frontend/src/context/AuthContext.jsx` | new | session, profile, role, signIn/signOut |
| `frontend/src/components/ProtectedRoute.jsx` | new | role-based route guard |
| `frontend/src/App.jsx` | **replaces** | routes grouped by role + `AuthProvider` |
| `frontend/src/pages/Login.jsx` | **replaces** | real login (markup unchanged) |
| `frontend/src/pages/ForgotPassword.jsx` | **replaces** | real email-OTP reset (markup unchanged) |
| `frontend/src/components/{admin,clerk,member}/*Layout.jsx` | **replace** | working Log Out + real user name |

Copy the files over your repo keeping the same paths. Commit first so you can diff.

## How it works
- **Login / sessions / tokens:** the frontend calls Supabase Auth directly. Supabase issues a short-lived JWT access token + refresh token, stores them, and refreshes automatically. You don't write token code.
- **Roles:** `profiles.role` = `admin | clerk | member`. `ProtectedRoute` sends each role to its own area.
- **No public sign-up** (matches your login screen text). Accounts are created only by staff through `POST /api/users`, using the service-role key on the server. Clerks can create members only; admins can create any role.
- **Real security** is the database (RLS) and the backend role checks. React route guards are just UX.
- **Suspended/inactive** users: blocked at sign-in (auth ban), rejected by the backend, and denied by every RLS policy that uses `is_staff()` / `is_admin()` / `current_app_role()`.

## Setup steps
1. **Supabase project** → Project Settings → API: copy the URL, the public anon/publishable key, and the secret `service_role` key.
2. **Authentication → Providers → Email:** turn **off** "Allow new users to sign up".
3. **SQL Editor:** paste and run `supabase/schema.sql`, then run every numbered
   migration in `supabase/migrations/` order. Run `supabase/seed.sql` only for
   development or initial gym configuration.
4. **First admin:** Authentication → Users → Add user (tick *Auto Confirm User*), then run:
   `update public.profiles set role = 'admin' where email = 'your@email.com';`
5. **Forgot-password OTP:** The self-service reset flow sends a six-digit code
   through the backend email queue. The Supabase Auth *Reset Password* email
   template is not used by this flow.
6. **Backend:** `cd backend && cp .env.example .env` (fill it, including
   `SUPABASE_ANON_KEY`), `npm install`, `npm run dev`. The anon key is used by
   the server-side password sign-in endpoint; the service-role key never reaches
   the browser.
7. **Frontend:** `cd frontend && npm install @supabase/supabase-js`, `cp .env.example .env` (fill it), `npm run dev`.
8. Log in as the admin. Never commit `.env`, and the `service_role` key must never appear in `frontend/`.

## Phase 2 email setup

1. Create and verify a sender in Brevo, then copy the primary SMTP values from
   `backend/.env.example` into `backend/.env`: `SMTP_HOST`, `SMTP_PORT`,
   `SMTP_USER`, `SMTP_PASS`, and `MAIL_FROM`.
2. Optionally configure Mailjet as backup with `SMTP2_HOST`, `SMTP2_PORT`,
   `SMTP2_USER`, and `SMTP2_PASS`. Leave all SMTP2 values empty to run with the
   primary provider only.
3. Set `EMAIL_DAILY_LIMIT_PRIMARY`, `EMAIL_DAILY_LIMIT_BACKUP`,
   `EMAIL_TRANSACTIONAL_RESERVE`, and `EMAIL_BULK_PER_MINUTE` to stay within
   provider limits. Transactional messages (`password_otp`, receipts, expiry
   messages, and information overviews) are prioritized over announcements and
   promotions.
4. Set `EMAIL_MAX_ATTEMPTS`, `EMAIL_RETRY_BASE_MINUTES`, and `CRON_TIMEZONE` if
   the defaults are not suitable. The worker retries failed sends with
   exponential backoff and records every result and provider in `email_log`.
4. Restart the backend after changing environment variables. The backend runs
   the queue worker every minute and runs the membership-expiry job daily at
   00:05 in `CRON_TIMEZONE`. The daily job calls `expire_memberships()` and
   queues reminders using `gym_settings.expiry_reminder_days`.
5. Apply `supabase/migrations/011_email_provider_priority.sql` after the existing
   email migrations. Admins can inspect provider usage at
   `GET /api/admin/email-status`.
6. Apply `supabase/migrations/040_password_reset_otp.sql` in the Supabase SQL
   Editor. Password-reset codes are sent through the backend Brevo/Mailjet
   queue; the Supabase Auth "Reset Password" email template is no longer used
   by the self-service password-reset flow.

## Admin face recovery

Apply migrations in numbered order. Migration
[`048_admin_device_trust_throttle.sql`](supabase/migrations/048_admin_device_trust_throttle.sql)
must be run after `047_admin_trusted_devices.sql` in the Supabase SQL Editor.
For existing databases, also run
[`049_fix_operational_actor_qr_phone_enum_cast.sql`](supabase/migrations/049_fix_operational_actor_qr_phone_enum_cast.sql)
in the SQL Editor. It fixes member registration and renewal payment inserts by
preventing the attendance-only `qr_phone` value from being cast to the
`payment_method` enum. If migration 049 has already been applied, run
[`050_fix_operational_actor_table_field_access.sql`](supabase/migrations/050_fix_operational_actor_table_field_access.sql)
next. It ensures the trigger reads only fields present on the table that fired
it, preventing payment inserts from trying to read `recorded_by`. Apply these
migrations to the Supabase project used by the local backend; if localhost uses
a separate database, apply them there as well.
Migration
[`051_walkin_coach_rates.sql`](supabase/migrations/051_walkin_coach_rates.sql)
must be run after `050_fix_operational_actor_table_field_access.sql`. It sets
the walk-in-only rates for Analyn, Coach Mark, and Vincent Castillo Turla; it
leaves the shared member registration and renewal rates unchanged.

From `backend/`, reset all face-verification state for one administrator with:

```text
npm run admin:reset-face -- <admin-email> --yes
```

This removes the administrator's trusted devices, grants, email codes, attempt
history, enrollment row, and every stored reference object under that admin's
private bucket folder, then writes an audit entry. To clear a face lockout
without changing enrollment, trusted devices, grants, or codes, use:

```text
npm run admin:reset-face -- <admin-email> --yes --attempts-only
```

Only run the full reset after verifying the administrator's identity. Face
matching and liveness are supplementary checks and do not prevent every spoof
or impersonation attempt. Confirm applicable Philippine data-protection
requirements with a lawyer or the National Privacy Commission; this is not
legal advice.

Receipt emails are queued after paid member payments. Walk-in Session Passes
do not receive a receipt email because they do not create a member account or
have a member email address. Failed email delivery is retained in `email_log`
after the configured retry limit for administrator review.

## Phase 3 PayMongo setup

1. Apply `supabase/migrations/009_payment_discounts.sql` after migration 008.
2. Create PayMongo test-mode credentials and add them only to `backend/.env`:
   `PAYMONGO_SECRET_KEY` and `PAYMONGO_WEBHOOK_SECRET`.
3. The online checkout endpoint is restricted to admin and clerk sessions:
   `POST /api/payments/online`. It creates a pending payment and returns the
   PayMongo Checkout URL.
4. Configure the PayMongo webhook URL as:
   `https://YOUR_PUBLIC_HOST/api/paymongo/webhook`.
   The endpoint verifies `Paymongo-Signature` against the raw request body and
   ignores duplicate event IDs.
5. For local testing, run the backend and expose port 5000 through ngrok or
   another HTTPS tunnel. Configure the resulting `/api/paymongo/webhook` URL in
   the PayMongo dashboard, then complete a test checkout.
6. Paid events activate the membership and queue a receipt email. Failed and
   expired events update the pending payment without creating a membership.

## Backend endpoints
| Method | Path | Who |
|---|---|---|
| POST | `/api/auth/login` | public; email or username plus password |
| GET | `/api/me` | any logged-in user |
| PATCH | `/api/me` | logged-in user; permitted profile fields only |
| GET | `/api/users?role=&status=&search=` | admin |
| POST | `/api/users` | admin, clerk (clerk → member only) |
| PATCH | `/api/users/:id` `{role?, status?}` | admin |
| POST | `/api/users/:id/password` `{password}` | admin |

Example: `await api("/users", { method: "POST", body: { email, password, full_name, phone, gender, emergency_contact_name, emergency_contact_phone } })`

## Using roles in future tables
```sql
create policy "members see own, staff see all" on public.attendance for select to authenticated
  using (member_id = auth.uid() or public.is_staff());
```

## Heads-up
- Your root README mentions PostgreSQL + `JWT_SECRET` + `DATABASE_URL`; with Supabase you need `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` instead, and Vite runs on port 5173, not 3000.
- If someone verifies the reset code but abandons step 3, they stay signed in (Supabase treats the code as proof of email ownership).
- Not wired yet: the Clerk *Member Registration* form and Admin *Manage Users* page still use static UI. Next step is calling `POST /api/users` and `GET/PATCH /api/users` from them.
