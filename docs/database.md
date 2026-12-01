# FITMETRICS database

The application schema is applied after [`supabase/schema.sql`](../supabase/schema.sql),
which owns Supabase Auth integration and `profiles`. All business transactions are
performed at the gym front desk. GCash, Maya, and bank transfer are recorded as
payment methods, not online checkout flows.

## Entity relationship diagram

```mermaid
erDiagram
  profiles ||--o| member_details : has
  profiles ||--o{ memberships : owns
  membership_plans ||--o{ memberships : defines
  coaches ||--o{ memberships : requested
  membership_plans ||--o{ walk_in_visits : defines
  walk_in_visits ||--o{ payments : paid_by
  walk_in_visits ||--o{ attendance : checks_in
  memberships ||--o{ payments : paid_by
  profiles ||--o{ payments : member
  profiles ||--o{ attendance : checks_in
  memberships ||--o{ attendance : validates
  profiles ||--o{ notifications : receives
  profiles ||--o{ announcements : authors
  profiles ||--o{ workout_plans : receives
  workout_plans ||--o{ workout_plan_days : contains
  workout_plan_days ||--o{ workout_exercises : contains
  profiles ||--o{ churn_snapshots : scored
  profiles ||--o{ reports : generates
  profiles ||--o{ audit_log : acts
  profiles ||--o{ chatbot_conversations : owns
  chatbot_conversations ||--o{ chatbot_messages : contains
  profiles ||--o{ maintenance_backups : requests
  profiles ||--o| admin_face_enrollments : enrolls
  profiles ||--o{ admin_face_attempts : attempts
  profiles ||--o{ admin_stepup_grants : receives
  profiles ||--o{ admin_stepup_codes : receives
  profiles ||--o{ admin_trusted_devices : trusts
```

## Tables

- `profiles`: existing Auth-linked identity, role, and account status.
- `member_details`: member code, student flag, address, join date, notes, and
  emergency-contact relationship.
- `coaches`: external coach contacts. This is not an authentication role.
- `membership_plans`: admin-managed walk-in and duration-based plan catalog,
  including student pricing and whether the plan may create an account.
- `promos`: future configurable fixed or percentage discounts. No promotions
  are seeded initially.
- `walk_in_visits`: anonymous Session/Walk-In customers without Auth accounts.
- `memberships`: paid member access periods. `start_date` is the payment date;
  the backend computes `end_date` from the plan duration.
- `payments`: immutable member or walk-in payment records with receipt numbers,
  PayMongo identifiers, discounts, and lifecycle status. Corrections use
  voiding and a reason rather than deletion.
- `paymongo_webhook_events`: idempotency and audit record for provider events.
- `attendance`: front-desk check-in/check-out sessions for members or walk-ins.
- `notifications`: per-user read/unread in-app notifications.
- `announcements`: admin-authored, role-targeted, publishable and expiring notices.
- `workout_plans`, `workout_plan_days`, `workout_exercises`: informational,
  staff-authored routines requested by the client. They are not medical advice,
  diagnosis, treatment, or an automatic health-plan generator.
- `video_tutorials`: categorized exercise videos with public/hidden visibility.
- `churn_snapshots`: versioned risk snapshots and inactivity evidence.
- `email_log`, `email_queue`: delivery history and retryable email work.
- `ai_insights`: cached structured AI explanations of aggregate metrics.
- `prediction_snapshots`: explainable attendance, revenue, and renewal estimates.
- `reports`: generated report metadata and result payloads.
- `gym_settings`: the single-row gym identity, hours, notification, reminder,
  maintenance configuration, and member AI enable/disable toggle.
- `audit_log`: sensitive operational action history.
- `admin_trusted_devices`: backend-only HMAC hashes and sanitized labels for
  admin devices trusted after face confirmation.
- `admin_face_enrollments`: backend-only consent version/timestamp, minimal
  enrollment outcome fields, and a private storage object path for the admin's
  reference selfie. The image itself is in the private
  `admin-face-reference` bucket, not in this table.
- `admin_face_attempts`: backend-only outcome and allow-listed reason history;
  cleanup deletes records older than 30 days.
- `admin_stepup_grants` and `admin_stepup_codes`: backend-only, short-lived
  sensitive-action grants and hashed email confirmation codes.
- `chatbot_conversations`, `chatbot_messages`: owner-scoped admin/member AI
  conversation history. Message access follows the parent conversation scope.
- `ai_usage`: backend-only per-user, per-role daily request and token counters
  used for persistent AI quotas.
- `maintenance_backups`: admin-visible data-export status records and row-count
  summaries. These exports are CSV archives, not full Supabase database backups.

## Admin face and trusted-device retention

| Data | Location | Reader | Retention and deletion |
|---|---|---|---|
| Reference selfie | Private `admin-face-reference` bucket; random UUID path | Backend service role; never exposed as a public URL or raw path | Up to `ADMIN_FACE_RETENTION_DAYS` (default 365), or until enrollment removal, retention cleanup, or `admin:reset-face`; reset lists then removes every object under the admin's folder |
| Enrollment metadata and consent timestamp/version | `admin_face_enrollments` | Backend service role | Deleted with enrollment removal, retention cleanup, or full admin face reset |
| Last four ID-number characters, document type, ID name-match result, provider decision and Face++ match band | `admin_face_enrollments` | Backend service role | Deleted with enrollment metadata; no full ID number or enrollment ID image is retained |
| Trusted-device HMAC hash, sanitized label, timestamps and expiry | `admin_trusted_devices` | Backend service role; admin endpoints expose the sanitized label and timestamps, never the hash | Trust expires after `ADMIN_DEVICE_TRUST_DAYS` (default 30); records are removed with enrollment removal/retention cleanup or full reset |
| Step-up grants | `admin_stepup_grants` | Backend service role | Short-lived (`ADMIN_FACE_STEPUP_MINUTES`, default 15); expired grants are removed by cleanup or reset |
| Hashed email codes and request-IP hash | `admin_stepup_codes` | Backend service role | Codes expire after 10 minutes; used/expired rows are removed by cleanup or reset |
| Attempt outcome and allow-listed reason codes | `admin_face_attempts` | Backend service role | Removed after 30 days by cleanup; `--attempts-only` clears these rows |
| Admin-face diagnostics and trusted-device action metadata | `audit_log.details` | Backend writes; authenticated admins can read rows under the existing `audit_admin_read` policy | No application expiry was found for audit rows; deletion is not part of face reset. Diagnostics contain allow-listed provider codes, operation/status, warning codes and response key names only, never provider text or response values |

These face-related tables have RLS enabled, direct access revoked from
`anon` and `authenticated`, and service-role-only policies. The face image
bucket is private and denies direct `anon` and `authenticated` access.

## Rules enforced in SQL

- Every application table has RLS enabled.
- Members can read only their own member, membership, attendance, billing,
  notification, workout, analytics, and member-scoped chatbot rows.
- Clerks can operate on member registration, memberships, payments, attendance,
  and notifications, but cannot edit plans, settings, analytics snapshots, or
  roles/statuses.
- Admins can manage configuration, plans, analytics, reports, and staff actions.
- A member cannot have two open attendance sessions.
- Memberships can be expired by `expire_memberships()`.
- Payment receipt numbers are generated by a database sequence.
- Payment rows are not deleted; voiding requires a reason.
- Session/Walk-In plans cannot create member accounts or member memberships.
- `member_billing_history`, `attendance_daily_summary`,
  `revenue_daily_summary`, and `member_attendance_summary` expose reporting data
  without duplicating aggregates.
