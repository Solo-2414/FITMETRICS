---
description: "Member fixes: make 'Add New Exercise' save and follow the weekly split, and replace hardcoded plan/coach content on Membership & Passes with real data."
agent: 'agent'
---
# Task 34: Member Workout Plans and Membership & Passes

Use `design-freeze`, `toast-feedback`, `skeleton-fidelity`, `supabase-migration-review` and `verify-before-done`.

## How to use my notes
The notes come from an older snapshot. Read the current code first and treat each note as a lead to verify. Edit existing files in place and keep the current look. Never open or edit `.env`. Do NOT run SQL; give me migration files. Task 32 added `coaches.addon_amount`; build on it (check the migrations).

## Part A: Workout Plans, "Add New Exercise"
Files: `frontend/src/pages/member/MemberWorkoutPlans.jsx` (`handleExerciseAdd`, `handleDeleteExercise`, `handleSavePlan`, the split templates and "Configure Split" modal), `backend/src/routes/member.js` (`GET/PUT /member/workout-plan`, `POST /member/workout-plan/exercises`, `DELETE .../exercises/:id`, `exerciseInput`, `dayInput`), tables `workout_plans`, `workout_plan_days` (title, focus, is_rest), `workout_exercises`.
Leads: `handleExerciseAdd` only changes React state, so nothing is saved until a separate "save plan" click (easy to miss, lost on refresh). `handleDeleteExercise` is also local only. The backend already has per-exercise POST and DELETE endpoints that the page never calls. The draft id (`draft-name-day-count`) can collide. Empty weight or rest becomes `0` through `Number('')`. Nothing checks that the exercise fits the selected day's split.
Required behavior:
1. **Saves immediately.** Adding or deleting an exercise persists through the backend right away (use the existing endpoints, or PUT if cleaner), with optimistic UI, rollback on failure and a toast. Works when the member has no plan yet (create a "Custom Program"), and when the day is a rest day (ask to turn it into a training day with a confirm).
2. **Follows the split.** Create `frontend/src/lib/workoutSplit.js` (pure, no I/O) that maps a day's title/focus to its muscle groups: Push (chest, shoulders, triceps), Pull (back, biceps, rear delts), Legs (quads, hamstrings, glutes, calves), Upper, Lower, Full Body, single-muscle "bro" days (chest, back, shoulders, arms, legs), Core/Abs, Cardio, and Custom (any). Include a built-in library of common exercises per muscle group (8 to 12 each, no external API).
3. **The modal adapts to the selected day.** Show the day's split name, restrict "Target muscle" to that day's groups (plus "Other"), and suggest exercise names for the chosen muscle (datalist or combobox, free text still allowed). Choosing a muscle outside the day's focus shows an inline warning and a confirm ("This doesn't match your Push day. Add anyway?").
4. **Validation (client and server):** name required and at most 120 characters; sets a whole number 1 to 100; reps free text up to 40 characters such as `8-12`; weight empty or 0 to 10000; rest seconds empty or 0 to 3600; unit kg or lbs; at most 15 exercises per day; warn on a duplicate name on the same day. Empty numeric fields stay empty (null), never 0. Friendly inline errors.
5. The weekly muscle-volume summary updates after every change. Changing the split through "Configure Split" never deletes existing exercises; flag the ones that no longer match.
6. Loading uses the existing skeleton; failures use `InlineError`; success uses toast. Modal is keyboard operable with a focus trap and Escape to close.
Add a small offline test for `workoutSplit.js` and, if you touch the backend validation, for it too.

## Part B: Membership & Passes, remove hardcoded content
Files: `frontend/src/pages/member/MemberMembership.jsx` (hardcoded `MEMBERSHIP_PLANS`, `COACHES_LIST`, `+₱500 / mo`, name-matching `matchKeys`), `backend/src/routes/member.js` (`GET /member/membership` already returns `current`, `next_membership`, `plans`, `coaches`), `membership_plans` and `coaches` schemas, `frontend/src/pages/admin/AdminMembershipPlans.jsx`.
Leads: the API already returns real plans and coaches but the page ignores them and renders hardcoded prices, descriptions, perks, student rates, coach names, roles, availability, focus tags, monthly and session prices, and a fixed `+₱500 / mo`. Current plan and coach are highlighted by matching names against keywords instead of ids.
Required behavior:
1. Render plans and coaches ONLY from the API response. Plan price, student price (shown only if set), duration and name come from the database. The assigned coach add-on amount comes from the member's membership (`coach_addon_amount`) or the coach's rate, not a constant.
2. Highlight the current plan and coach by id (`current.plan_id` / `membership_plans.id`, `coach_id`), never by name keywords. Show the queued next membership if present. Compute "valid until" and days remaining from the data.
3. The hardcoded marketing text (plan descriptions, perk lists, coach role, availability, focus tags, session price) must come from the database. Add the next migration with nullable columns: `membership_plans.description text`, `membership_plans.perks text[] not null default '{}'`, `coaches.role_title text`, `coaches.availability text`, `coaches.specialties text[] not null default '{}'`, `coaches.session_price numeric(12,2)`. Seed them from the current hardcoded content with careful `update ... where` statements by plan `code` and by exact coach display name, so existing rows keep their text and nothing else changes. Cards simply hide any field that is empty.
4. Add these fields to the admin plan and coach editors in `AdminMembershipPlans.jsx` and the matching admin endpoints, with validation (lengths, non-negative prices, at most 12 perks and 8 specialties).
5. Format money with `Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' })` through one helper. Gym name and contact text come from the settings hook created in task 35 if it exists; otherwise leave them and list them for task 35.
6. Loading skeleton, empty states ("No plans available yet"), friendly error with retry. Keep the layout and classes.
7. Search the rest of the member area for the same kind of hardcoded plan or coach values (`MemberDashboard`, `MemberBilling`, `MemberProfile`, `MemberNotifications`) and fix or list them.

## Verify before done
Backend: `node --check` on touched files, related tests, `npm run check:guards`. Frontend: `npm run build` and `npm run lint`. Confirm by reading that no hardcoded price, coach name or plan name remains in `MemberMembership.jsx`.

## Final reply
1. Files changed. 2. Migration to run and what it seeds. 3. Remaining hardcoded values you found elsewhere. 4. Manual tests: add exercise on a Push day, on a rest day, with a mismatching muscle, refresh to confirm it persisted, delete it; membership page for a member with a coach, with no coach, with a queued plan, and a plan with no student price. 5. Risks and anything unverified. 6. What you ran vs only read.
