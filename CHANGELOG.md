# Changelog

## Unreleased: real-time office and technician app

### Real-time for the office and operation supervisors
- **Signals:** saves send a Supabase Realtime Broadcast signal `{module, id, action, by, at}`. Records never travel on the channel. Every device pulls the change through `ops-sync` with its own permissions, so salaries, bank details and IBAN never travel over real-time.
- **Rooms:** there is a room for the whole company, one per department, one per technician and one for the office. RLS (`ops_rt_can`) on `realtime.messages` uses the same rule as the app.
- **Presence and activity:**
  - **Online now** list and activity feed, filtered by role;
  - toasts for HSE incidents, crew changes, job delays, expiring certificates and leave decisions;
  - an **HSE incident** button in dispatch threads.
- **Follow me** mode.
- **Editing and connection:**
  - a warning when someone else saved the record you are editing;
  - offline badge and queue;
  - polling fallback every 10 s;
  - saves are sent within 200 ms while live.
- **Local tabs:** windows on the same PC (no cloud) sync and show presence through `BroadcastChannel`.
- **Tests:** a stand-in Realtime server.
  - 3 browser windows show a change in under 1 s;
  - a lower-permission user never receives data they may not see;
  - a 50-user load test.

### Technician app (Arabic RTL and English)
- **Layout:** a separate phone app with no sidebar, settings or tables. Home has **My job, My days, Leave, My certificates** and **Help**.
- **Language and sign-in:**
  - language choice on first launch, remembered, with a one-tap switch;
  - name list or employee number, a 4-digit PIN keypad, and keep me signed in.
- **Features:**
  - **My job:** Start and Finish the job, with a directions link when the site has coordinates (new optional `map` column in Settings → Sites);
  - **My days:** read-only colour calendar with totals;
  - **Leave:** 3-step request with its status;
  - **My certificates:** expiry colours with words, and a certificate photo taken with the camera (new action `ccert/submit`, own records only).
- **Office side:** the office sees new photos with a 📷 badge and can mark them checked.
- **Offline:** actions are saved on the phone and sent when it is back online. Errors are in plain language.
- **Payslip:** the technician's own payslip only, when **Settings → Technician app → payslip button** is on.
- **Translations:** one file, `ops/src/field-i18n.json`.
- **Tests:** 390 px on a slow network in both languages (sign-in, start/finish, leave, photo, offline then sync), plus axe-core accessibility checks (WCAG 2.1 AA contrast, 48 px targets, labels).
- **Clean-up:** removed the old technician pages.

### Deployment notes
- New migration `supabase/migrations/20261216120000_ops_realtime.sql`. It is additive only.
- Deployed on 2026-12-16 to the production project:
  - the migration (`ops_realtime`);
  - `ops-sync` v5 and `ops-admin` v4, both with `verify_jwt` off as before.
- For other projects, follow `ops/README.md` → *Deploying real-time*.
