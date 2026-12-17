# Changelog

## Unreleased: daily alerts

- **New page 🔔 Daily alerts** (التنبيهات اليومية) for every office section, with an unread count on the menu and the bell. It lists, day by day, every event the technicians sent: start, progress, delay, safety, "I need something", finish, timesheet days and periods, leave requests and certificate photos.
  - Counts at the top, grouping (time, job / rig, type, technician), filters, Mark all read, Handled per alert.
  - **Open** lands on the exact record (job, timesheet day, leave, certificate) with a highlight and a Back to alerts button.
  - CSV and PDF of the day; any day of the last 90 days can be opened.
  - Pop-up and optional sound when a new alert arrives, with no reload. Per-user choice of the alert types received.
- **Server routing and storage:** `ops-sync` makes the alerts from accepted technician actions and decides who receives each one: the approver, the backup approver, the team's department (workshop technicians: Workshop and Operations), HSE for safety, HR for leave and certificates, and admins / management. New request kinds are `alerts` (one day or a range of up to 31 days) and `alert-state` (read / handled). Realtime carries only a pointer.
- **Migration `20261218120000_ops_alerts.sql`** (additive, RLS): `ops_alerts`, `ops_alert_states`, `ops_alert_set_states`, `ops_alert_prune`. Retention is 90 days.
- **Tests:** `ops/tests/alerts.test.mjs` covers the rules, routing, states and signals, and that the app and server rules match. `ops/tests/alerts-e2e.test.mjs` runs a technician phone that sends 5+ kinds of events and a supervisor on another device who gets them live, filters, opens one and lands on it. It also checks that Finance and the Workshop (no right) receive none, on screen and from the server, and runs the same flow on one device without the cloud.

## Unreleased: four-role tests, privacy fix, release notes

- **New test file `ops/tests/roles-e2e.test.mjs`** runs four roles in Arabic and English on the stand-in cloud, which uses the real server code:
  - a technician on a phone;
  - an Operations supervisor, a Workshop manager and an admin on desktop.

  It checks what each role sees. It also checks that progress from the phone reaches Operations within 1 s, and what a modified phone app could get from `ops-sync`:
  - no one else's data;
  - no pay fields;
  - no approving;
  - no change to a closed period.
- **Privacy fix:** the company's finance settings (its bank account and IBAN printed on invoices, VAT and salary month days) used to reach every member. They now reach only finance, HR, management and admins; technicians, Operations and the Workshop no longer receive them.
- **Arabic role label:** the role in the sidebar footer (admin, supervisor, view only) is now translated.
- **Docs:** `docs/release-notes.md` covers what changed in S1–S6, maps each scenario to its test, adds migration notes and links the screenshots in both languages (`docs/screenshots/s6/`).

## Unreleased: My job (technician)

- **Start of work / Finished** buttons: they save the day's start and end times, and each also shows as a field update in the live feed, the dashboard, the job card and the morning report.
- **Progress:**
  - Pick the phase: rig up, picking up, running, cementing, rig down or other work.
  - Joints are optional (+ / − and ±10, or "No joints").
  - An optional note can be typed or spoken with 🎤; dictation uses the phone's speech recognition where available.
  - An optional photo. Several updates a day are allowed.
- **Delay:** reason, duration and an optional note.
- **I need something:** a tool, a spare part (new: dies, seals, couplings, hoses) or a person.
- **Safety:** as before; it opens an HSE report with the photo.
- **The phone:** shows "Done ✓" after each update, then returns to My job and its last 3 updates. Everything works offline and syncs later.
- **The office:** phase, joints and note in the field updates; progress photos on the board and the job card; live toasts for work started, finished and progress; the morning report shows the latest phase per job plus start and finish lines.
- **Server:** same checks as the app (`jobu/save` kinds `start` / `finish`, `phase`, optional `joints`, `note` ≤ 300, progress `photo`). Progress photos reach job readers; safety photos still go only to HSE. There is no database migration.

## Unreleased: one company QR, simple sign-in

- **One QR for everyone:** People → **Company QR**. It's a printable poster in Arabic and English with copy and WhatsApp buttons. On a cloud company the link carries the company's join key (new `ops-admin` action `join-key`, admin only).
- **Technicians:** they type their employee number only. Arabic digits, spaces and letter case are ignored. There is no PIN and no public name list. On a cloud company the server makes the technician account on the first sign-in (`emp-login`). An office account is never opened by the number alone.
- **Office staff:** they sign in with their employee number and their own password.
  - The admin gives a temporary password on the invitation sheet.
  - The person chooses their own password at the first sign-in: at least 6 characters, not 123456 and not the employee number.
  - 5 wrong passwords lock the account.
  - Local users can still use their user name.
- **Privacy:** payslips are no longer shown in the technician app, and the server sends no payroll to technicians. The Settings switch for this is removed.
- **Server:** the public `pin-roster` action is removed. `pin-login` now takes the employee number and password. `pin-change` takes the new password. There is no database migration.

## Unreleased: period timesheet

- Two layers per day, the technician's record and the office record (the official one).
- Technicians send their month from the phone. The office reviews it, approves or returns it with a reason, and approval locks the person's period.
- A dashboard widget and live notifications in both directions. The old per-day requests move into the new record.

## Unreleased: day-change approvals and teams

- **Technician app:** My days → **Change a day** (inside the edit window, outside closed periods) sends a request; the day changes only after approval. Waiting requests show ⏳; decisions appear on Home with the reason. Start / Finish of today stay direct.
- **Office:** new **Day approvals** page (approve, or reject with a reason), alerts, live toasts and a morning-report line. Employees get **Team** and **Direct approver** fields; office users and cloud members can be linked to an employee so they can act as someone's approver.
- **Server (`ops-sync`):** new actions `tsreq/save` and `tsreq/decide` (collection `tsRequests`). The server keeps a team directory in `ops_companies.settings.teams` (employee id → team, approver; no names or pay) and working-day codes, refreshed from snapshots and people changes. It refuses direct day changes from phones except Start / Finish of today, decides who may approve (admin, management, direct approver, team supervisor), filters requests and people by team (Operations: all technicians; Workshop: its team), and refuses requests and approvals in a closed period. No database migration.
- **Tests:** server rules and the edge-function handler; Playwright with a phone, an Operations supervisor and a Workshop supervisor together on the stand-in cloud in Arabic and English (request → supervisor about 0.3 s, decision → phone about 0.3 s); accessibility of the new phone screens.

## Unreleased: field job updates and certificate sync fix

### Job updates from the technician app
- **My job** now has 4 big buttons on a job that runs today: **Today's progress** (joints, − / +), **Delay** (reason + length), **Safety** (incident / near miss / observation + optional photo) and **I need a tool or person**. One step per screen, then **Done ✓**.
- New synced action `jobu/save` (collection `jobUpdates`): linked to the job, WBS, rig, technician and time. Works offline and syncs later.
- Safety updates open an **HSE report** (`hseReports`, action `hsr/save`) with the photo, reviewed on the HSE page (**Reviewed ✓**).
- Office: **Today from the field** card on the dashboard (help requests get **Mark done**), updates on the dispatch job card and in the WBS window, live toasts and activity feed (⏳ delay, 🦺 safety, 🙋 help), and a 📲 section in the morning report (progress per job, delays per reason, safety and help items).
- Server rules: a technician may only send updates for himself and cannot close them; operations and workshop may close help requests; only HSE and management review safety reports; the workshop never receives safety photos; finance and HR receive no field updates.

### Certificates did not reach the technician's phone
- **Root cause:** the office PC and the phones were in local mode (no cloud members or actions in the cloud database), so each device kept its own data. The office dashboard now shows a **not connected** card with **Connect to cloud**, and the phone shows a note on **Help** and on an empty certificates screen.
- Merge import now keeps crew certificates, leave, contracts, contacts, activities, invoices, payroll and field updates (they were dropped).
- Two certificates of the same type: a renewal with no expiry date now wins over the older dated one, and an unchecked phone photo never hides a real certificate. The office certificates list also shows phone photos waiting to be checked.
- A technician's phone no longer receives salary, bank, IBAN or job revenue, not even his own (his payslip, when enabled, is unchanged).
- Tests: Playwright with the office and a phone together on the stand-in cloud: office → phone certificate in about 0.3 s, phone → office in about 0.3 s; each job update reaches the supervisor board in about 0.3 s, in Arabic and English.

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
