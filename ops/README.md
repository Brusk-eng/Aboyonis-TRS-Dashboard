# Integrated Operations Management System — `ops/ops.html`

A white-label, bilingual (Arabic RTL / English LTR) operations system in **one HTML file**. Open it and it works: in a browser, as an installable PWA, or embedded in a Windows app through **WebView2**. It needs no server, no install and no build.

> Plan: [`IMPLEMENTATION_PLAN.md`](IMPLEMENTATION_PLAN.md) · Design: [`DESIGN_SYSTEM.md`](DESIGN_SYSTEM.md)

## Quick start

1. Open `ops/ops.html` (double-click, or serve the `ops/` folder over http(s) to get the PWA and offline cache).
2. Pick a workspace and sign in with a demo PIN:

| Workspace | User | PIN |
|---|---|---|
| Management · نسخة الإدارة | Admin (everything) | `1234` |
| | Supervisor (operations + timesheets + WhatsApp numbers, no branding or sync) | `2222` |
| | Viewer (read-only + export) | `3333` |
| Technicians · نسخة الفنيين | any employee (e.g. `E1001 · Employee 1`) | `0000` |

**Demo data.** The demo workspace ships with fictional data, generated relative to today's date:
- company *Aboyonis TRS*,
- clients **Client A / Client B / Client C** (codes `CLA`, `CLB`, `CLC`),
- **Rig 101 / 205 / 310** (WBS `1001` / `1002` / `1003`) and a **Main Base**,
- example allowance codes `B` (rig bonus), `F` (food) and the combination `BF` (both),
- 14 employees named *Employee 1 … 14* (Field / Workshop / Office, Direct / Consultant),
- 8 jobs with WBS codes,
- two 16th–15th cycles of timesheets including AL/UL in- and outside-country, SL, AB and allowances,
- a locked previous period,
- WhatsApp numbers.

**Start empty / clear sample data.** The first time it opens, the app saves the demo workspace in the browser. **Settings → Sample data → Start empty** (admin only, asks first) deletes everything saved in this browser — every company profile, employee, job and timesheet — and opens one empty company. Language, theme and the AI key stay; nothing in the cloud is touched. Sign in again as Admin with PIN `1234` and change the PINs.

**A new company starts empty.** Nothing company-specific is built in: a new profile (**Settings → Company profiles → New**) has no clients, contracts, sites, allowance codes or combinations. The dashboard and Jobs pages show a *Set up your company* guide until you add them. The generic attendance statuses (`P`, `AL`, `SL`, `OFF`, `AB`, `UL`) and the automatic move day (`MV`) are always there; their symbols can be renamed.

**Make it yours.** Go to **Settings → Company & brand**. Set the names in Arabic and English, the tagline, the logo (upload, URL or pasted SVG, with a monogram fallback) and the colours. Edit the lists, codes, periods and users there too, then press **Save**. **Settings → Company profiles** keeps several companies, each with its own data.

## Hosted on GitHub Pages

**Live app:** https://mohamedaboyonis.github.io/Aboyonis-TRS-Dashboard/ (forwards to `ops.html`, keeping connect links intact).

`.github/workflows/pages.yml` publishes on every merge to `main` that touches `ops/`, or manually from **Actions → Deploy ops.html to GitHub Pages → Run workflow**. Each run:
1. Checks that the committed `ops.html` matches its sources.
2. Runs the unit tests.
3. Publishes `ops.html`, `manifest.webmanifest`, `sw.js`, `icon.svg` and a forwarding `index.html`.

**One-time setup:** repository **Settings → Pages → Build and deployment → Source: GitHub Actions**.

Notes:
- The site is public: anyone with the address can open the app. With no cloud connection, each visitor's data stays in their own browser. Company data is shared only through the Supabase cloud, and that requires an invited account.
- All Pages sites of the account share the browser origin `mohamedaboyonis.github.io`. The app's storage keys are prefixed `ops:`.
- Over https the app installs as a PWA (Add to Home Screen / Install app) and works offline.

## What's inside

| Management (`#/m/…`) | Technicians (`#/t/…`) |
|---|---|
| **Dashboard:** active jobs, POB today (Rig · Base, In / Outside-Country), AL / UL In/Out, attendance, utilization, completion, NPT %, joints/hr, revenue; breakdowns by client, site, size, crew; POB trend | **My Job:** active WBS brief, sizes, dates, crew with tap-to-call, equipment checklist, safety callout |
| **WBS & Jobs:** status board, schedule strip by site with crew-conflict check, job editor with auto WBS code (`{CLIENT}-{CONTRACT}-{SITE}-{SEQ:000}`); Dispatch with message threads; **Fleet** tracker (target dates, overdue flags, rigs by size, job history); toolbox meetings (TBM) with printable sign-off | **Check-in:** one tap for `P` `AL` `SL` `OFF` `AB` `UL`, In/Out-Country + site, the company's own allowances (eligibility enforced), today and the last N days |
| **POB:** per day, per site, per group, leave split; **Excel export** (people on the day · by site · by day) | **History:** own calendar plus totals, the same maths as the management Summary |
| **Timesheet:** day-by-day grid with sticky ID and Name columns, filters, ID/name search, popover editor, Shift-click range fill, keyboard codes (P · L · S · O · B · U), **jump to day** (first · today · last), period lock | **Report:** WhatsApp to management (daily status · delay/NPT · support/equipment/leave request) |
| **Summary:** per-employee totals (codes, AL/UL In/Out, worked/paid/unpaid/blank, allowances, attendance %) plus POB by day | |
| **WhatsApp hub:** per-job crew number or group link; dispatch / reminder / safety-alert templates; editable preview; `wa.me` or copy | |
| **Import / Export:** employees · timesheet (matrix or long) · combined · summary · jobs as CSV (UTF-8 BOM) or Excel (`.xlsx` / `.xls`); the company timesheet workbook (one sheet per year, code + WBS rows); **jobs from an Excel / CSV sheet** (column mapping, preview, optional crew days); Field-Time-Sheet data (from this browser or its JSON); vacation schedule; service tickets (PDF / scan); JSON snapshot; import with preview; sync settings | |
| **Settings:** company profiles, branding, lists, codes, allowance rules, periods per employment type (Consultant = 16th–15th, Direct = monthly), users, management WhatsApp number | |

**Shared to both views:**
- AR/EN and dark/light toggles,
- print, and a **one-click PDF download** (📄), both with branded header and footer,
- a share button that copies a summary and opens WhatsApp,
- live updates between open windows (BroadcastChannel and `storage` events).

## Screenshots

| | English | العربية |
|---|---|---|
| Dashboard (crew status, fleet attention, daily report) | ![](docs/screenshots/dashboard-en.png) | ![](docs/screenshots/dashboard-ar.png) |
| Smart ops (alerts, crew planning, AI assistant) | ![](docs/screenshots/smart-en.png) | ![](docs/screenshots/smart-ar.png) |
| Smart ops on a phone | ![](docs/screenshots/phone-smart-en.png) | ![](docs/screenshots/phone-smart-ar.png) |
| Timesheet (code + WBS rows) | ![](docs/screenshots/timesheet-en.png) | ![](docs/screenshots/timesheet-ar.png) |
| WBS & Jobs | ![](docs/screenshots/wbs-en.png) | ![](docs/screenshots/wbs-ar.png) |
| Fleet tracker | ![](docs/screenshots/fleet-en.png) | ![](docs/screenshots/fleet-ar.png) |
| Import / Export | ![](docs/screenshots/io-en.png) | ![](docs/screenshots/io-ar.png) |
| Service ticket read from a PDF | ![](docs/screenshots/ticket-en.png) | ![](docs/screenshots/ticket-ar.png) |
| Phone | ![](docs/screenshots/phone-dashboard-en.png) | ![](docs/screenshots/phone-dashboard-ar.png) |

The data in the screenshots is the fictional demo seed.

## Smart ops

**Smart ops** (✨ in the menu, and the 🔔 bell in the top bar) brings together four helpers. The first three run entirely on the device, with no internet.

1. **Alerts**
   - **Rigs:** a rig whose target date is near or past. Set target dates in WBS → Fleet.
   - **Timesheets:** a person with timesheet days missing in the last 7 days. **Fill in** opens the range form for exactly those days.
   - **Rotation:** someone close to, or past, the end of their rotation. Rotation text like `28/28`, `21x7`, `4w/2w` or `2m/1m` is read as days on. Unclear values such as `2/1` use the company default.
2. **Crew planning.** For every rig waiting for a crew (a target date or next size in Fleet), the app ranks the *ready* field crew:
   - longest rest first;
   - then a fair share of field days over the last 60 days;
   - then days already worked on that rig and that size.

   Each name shows its reasons. A rig that already has a dispatched crew shows that crew instead. **Dispatch this crew** fills the Dispatch form. In the Dispatch form itself, **Suggest crew** does the same for any rig and date.
3. **Smart fill-in.** In the timesheet editor and the range form, the WBS list is ranked for that person and day:
   1. the open job they are dispatched to;
   2. yesterday's WBS;
   3. their own history;
   4. other crews' WBS, and WBS numbers from jobs and service tickets.

   On an empty day a ✨ chip offers the usual code, WBS and rig. **Use** fills all three.
4. **AI assistant.** Writes the daily report and answers questions in plain words, in Arabic or English. **It is off until you add your own Anthropic API key**, in Settings → AI assistant. Until then nothing is sent anywhere, and the tests check this. Once a key is added:
   - the key stays only in this browser: it is not synced, exported or shown again, and **Remove key** deletes it;
   - each request goes straight from the device to `api.anthropic.com` and is billed to your Anthropic account. The default model is `claude-opus-5-5` and can be changed;
   - only the summary shown under **What is sent** is sent. It is built on the device: the daily report, alerts, KPIs, today's crew, recent jobs and crew suggestions;
   - **Hide names and IDs** replaces people with `Crew-01`, `Crew-02`, and so on.

The thresholds can be changed in Settings → Smart rules: due-soon days, look-back days, the default rotation, the rotation warning, minimum rest and the fairness window.

## Jobs import, POB Excel, jump to day, one-click PDF

- **Jobs from a sheet** (Import / Export → Import → *Jobs / WBS*, Admin and Supervisor). Pick an Excel (`.xlsx`) or CSV file and press *Preview*.
  - **Columns are matched by their headers**: English, Arabic, the old Field-Time-Sheet's names and this app's own jobs export. Each field has a drop-down to change or switch off its column, and the preview updates at once. The header row may sit below a title.
  - **Rows with the same WBS become one job.** A WBS that already exists **updates** that job: crew and sizes are added, not replaced.
  - **Crew** can be employee IDs, names, or `Name (ID)`.
  - **Dates** can be Excel dates, `dd/mm/yyyy` or `yyyy-mm-dd`. Statuses like *open*, *closed* or *done* are understood.
  - **Unknown sites and clients** are added when an Admin imports. For a Supervisor they are listed as warnings.
  - **Problems** (unknown crew, bad dates, non-numbers) are listed by row before anything is saved.
  - *Also add crew days to the timesheet* fills **only blank days** from start to end with the chosen code. Days already filled and locked periods are kept.
  - *Jobs template (.xlsx)* gives a ready sheet with the headers.
- **POB Excel** (POB → ⬇ Excel): three sheets.
  1. Everyone on the chosen day, with code, POB yes/no, WBS, site, group, country, In/Out and size.
  2. POB by site, with crew names.
  3. POB per day over the current period.
- **Jump to day** (Timesheet): pick a day, or press ⏮ / Today / ⏭. The grid scrolls so that day's column sits right after the sticky ID and name columns, in English and Arabic, and the column flashes. *Today* moves to the period that holds today.
- **One-click PDF** (📄 in the top bar and next to Print):
  - downloads the page as a PDF file, with the branded header, page numbers and light colours even in dark mode;
  - wide grids get a wider page, so nothing is cut off, and print scaled down onto A4;
  - the PDF maker (html2pdf.js 0.14.0) downloads from cdn.jsdelivr.net only the first time 📄 is pressed. It runs only if it matches its SHA-384 fingerprint;
  - without internet, the app says so and opens Print instead.

## Service tickets (PDF / scan)

**Import / Export → Service ticket** (Admin and Supervisor):

1. Choose the ticket file: a PDF, or a photo or scan of it.
2. Press **Read PDF text** for a PDF made by a computer. Press **Read a scan (OCR)** for a scan or photo; it also accepts a scanned PDF and reads up to 4 pages.
3. The app fills ticket no., date, WBS, rig, client, sizes, crew (by employee ID), joints, hours and amount. Fields it found are marked ✓. Check and correct them.
4. Press **Save ticket to job**:
   - If the ticket's WBS matches a planned job, the ticket is added to that job.
   - If not, a new *Completed* job is created.
   - The file is attached to the job's message thread.
   - If you leave **Add crew days to the timesheet with code** ticked, each crew member gets the chosen code on that date.

Text and OCR readers (pdf.js 6.5.438, tesseract.js 7.0.0) are not in the file. They download from cdn.jsdelivr.net only the first time you read a ticket. Each file is checked against its SHA-384 fingerprint before it runs; if it does not match, it is refused. OCR also downloads the language data (English, plus Arabic when the app is in Arabic). Nothing else in the app needs the internet, and the ticket itself never leaves the device.

## Key rules (the maths)

**Attendance codes**

| Code | Worked | Paid | Counts in POB | In/Out-Country |
|---|---|---|---|---|
| `P` | ✓ | ✓ | ✓ (at its site) | — |
| `AL` | — | ✓ | — | ✓ |
| `SL` | — | ✓ | — | — |
| `OFF` | — | ✓ | — | — |
| `AB` | — | — | — | — |
| `UL` | — | — | — | ✓ |

All flags can be edited in Settings.

**In/Out-Country** comes from the explicit choice on the day; if none was made, it is taken from the site's country versus the company's home country.

**Allowances** are your own: in **Settings → Codes & symbols** press *Add allowance*, give it a symbol and a name, and say when it applies (required status, roles, site kinds). Then add **combinations** — a status plus allowances shown as one day code (for example `P` + bonus + food → `BF`) — and import **aliases** for other spellings. Allowances are counted only on eligible days; for example, a rig bonus limited to site kind `Rig` is not counted at a base.

Ineligible allowance flags are reported, not counted. The rate and the maximum per period are optional.

**Attendance rate** = worked ÷ (worked + absent). Leave, OFF and blank days are excluded; blank days are flagged separately.

**Pay periods:**
- 16th–15th crosses month and year boundaries, including February in leap years.
- 1–15 / 16–end.
- Monthly, weekly or daily.
- Custom.

## Cloud sync with Supabase (real user accounts)

**What runs where**

| Part | Location |
|---|---|
| Database | `supabase/migrations/*_ops_cloud_sync.sql` |
| Edge Functions | `supabase/functions/ops-sync` (push/pull) and `ops-admin` (me / bootstrap / invite / members / remove) |
| Shared server rules | `supabase/functions/_shared/` (the same files run on Supabase and in the tests) |

**Database tables**

| Table | Holds |
|---|---|
| `ops_companies` | One row per company |
| `ops_members` | Who has access and their role: `admin` / `supervisor` / `viewer` / `tech` + employee ID |
| `ops_actions` | Append-only change log |
| `ops_snapshots` | Latest full company snapshot |
| `ops_locks` | Locked periods |

**How it is protected**
- RLS lets members read only their own company.
- Browsers can never write directly; every change goes through the functions.
- The server checks every change:
  - a technician may only edit **their own** timesheet, and only today and the last N days;
  - a viewer can't write;
  - a supervisor can't rebrand;
  - locked periods are refused for everyone.

  Refused changes are reported back to the device.

### Go live (once)

1. Create a Supabase project (free tier is fine) and a personal access token (Dashboard → Account → Access Tokens).
2. Deploy:
   ```bash
   SUPABASE_ACCESS_TOKEN=sbp_… npm run deploy:supabase -- <project-ref> --autoconfirm
   ```
   This applies the SQL, deploys both functions and prints the **project URL** and **public anon key**. `--autoconfirm` turns off e-mail confirmation so the first admin can sign up from inside the app. Without it, create the admin user in the dashboard first.
3. On the admin's device:
   1. Open `ops.html` and sign in with the local admin PIN.
   2. Go to **Import / Export → Sync** and set the target to **Supabase**.
   3. Paste the URL and anon key, enter your e-mail and a password.
   4. Click **Create admin account & connect**, or **Sign in & connect company** if the user already exists.

   This creates the company in the cloud and uploads this device's data as the first snapshot.
4. In **Settings → Cloud users & roles**, invite each person with an e-mail, a temporary password and a role. A technician is linked to their employee ID.
5. Share the **device connect link** (copy, or WhatsApp) with every phone and PC. It fills in the URL and key. Then each person signs in with their own account.

**How a cloud device works**
- **Sign-in:** a cloud-connected device shows only the account sign-in; local PINs are no longer accepted there.
- **Syncing:** changes go up within about 2 s. The device also syncs every 30 s and when it comes back online, and pulls other people's changes using a server cursor.
- **First pull:** a new device's first sync downloads the snapshot plus every change made since.
- **Recovery:** **Re-download from cloud** rebuilds the local copy from the server.

The `ops.html` file must be served over http(s) for the connect link to work on phones. The GitHub Pages site above works, as do SharePoint, any web server or a WebView2 virtual host. Generate the connect link while using the hosted address, so phones receive the https link.

## Other sync targets (`/api/sync`, webhook, Power Automate, SharePoint)

**Settings → Import/Export → Sync** (admin only). When sync is enabled:
- Each change is queued in an outbox.
- The queue is sent every 30 s, after an edit, when you press *Sync now*, or when the device comes back online.
- Failed sends retry with backoff from 5 s up to 5 min.

The request body:

```json
POST <url>   Authorization: Bearer <token>
{ "app": "ops", "schema": 1, "target": "rest|webhook|powerautomate|sharepoint",
  "companyId": "co_demo", "company": "Aboyonis TRS", "deviceId": "dev_…", "since": "<lastSync>", "sentAt": "…",
  "actions": [ { "id": "act_…", "type": "ts/set", "payload": { "emp": "emp_E1001", "date": "2026-12-01", "entry": { "c": "P", "site": "st_rig101", "b": ["BONUS","FOOD"] } }, "at": "…", "by": "…", "deviceId": "…" } ] }
```

The reply is `{ "actions": [...], "serverTime": "…" }`. Actions from other devices are merged last-writer-wins, and locked periods always win. Action types:

```
emp/save  emp/delete  job/save  job/delete  ts/set  ts/bulk  lock/add  lock/remove  import/apply  company/save
```

**SharePoint.** Use a Power Automate flow: *When an HTTP request is received* → *Apply to each* `actions` → *Create or update item* in a SharePoint list keyed on `emp + date`, or on job `id`. Respond with `{ "actions": [] }`, or with the rows changed since `since` so devices pull each other's edits.

> ⚠️ Without a sync target, data is shared **on this device** and through snapshot files, and the local PIN split is only a workflow guard. With the Supabase target, roles are enforced by the server. For the generic targets, the receiving server must enforce them itself. Tokens and passwords are never put into exports or snapshots.

## WebView2 host (Windows desktop / Microsoft Store)

- Map the folder to a virtual host so `localStorage`, the service worker and downloads behave like a website:
  `webView.CoreWebView2.SetVirtualHostNameToFolderMapping("ops.local", @"C:\App\ops", CoreWebView2HostResourceAccessKind.Allow);`
  then navigate to `https://ops.local/ops.html`.
- `window.print()` opens the system print dialog, which includes *Save as PDF*.
- `window.open('https://wa.me/…')` reaches the host's `NewWindowRequested` event. Open it with the default browser or the WhatsApp Desktop app.
- `window.__ops.store` exposes the store for host-side integration, such as a native file picker for snapshots.

## Develop & test

The file is generated, but it is committed so it can be deployed by simply copying it.

```bash
# edit ops/src/{shell.html, styles.css, core.js, ui.js}, then:
npm run build:ops    # inlines the sources → ops/ops.html
npm run test:ops     # build + 95 tests: core maths/IO/WhatsApp/store/sync, server rules + Edge Function handlers,
                     # SQL migration on real Postgres (PGlite), browser tests, and a two-device cloud sync test
```

The unit tests load the exact `<script id="ops-core">` block from the built `ops.html`, so they test the shipped code. The browser tests need Playwright with Chromium (`npm i -D playwright && npx playwright install chromium` if it isn't already installed).

| File | Purpose |
|---|---|
| `ops.html` | The app (built, self-contained) |
| `src/core.js` | Pure logic: i18n, model, periods, timesheet / POB / KPI maths, auth, store, sync, CSV / XLS / JSON IO, WhatsApp templates, branding, seed |
| `src/ui.js` | Views, routing, events |
| `src/styles.css` | Design tokens and components (DESIGN_SYSTEM.md) |
| `manifest.webmanifest`, `sw.js`, `icon.svg` | PWA (used over http/https only) |
| `tests/` | `core.test.mjs`, `cloud.test.mjs` (server rules + functions), `sql.test.mjs` (migration on PGlite), `e2e.test.mjs`, `cloud-e2e.test.mjs` (admin PC + technician phone through a local stand-in for Supabase) |
| `../supabase/` | Cloud backend: migration, Edge Functions, `config.toml`; deploy with `npm run deploy:supabase` |
