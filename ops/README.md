# Integrated Operations Management System — `ops/ops.html`

A white-label, bilingual (Arabic RTL / English LTR) operations system in **one HTML file**. Open it and it works: in a browser, as an installable PWA, or embedded in a Windows app through **WebView2**. It needs no server, no install and no build.

> Plan: [`IMPLEMENTATION_PLAN.md`](IMPLEMENTATION_PLAN.md) · Design: [`DESIGN_SYSTEM.md`](DESIGN_SYSTEM.md)

## Quick start

1. Open `ops/ops.html` (double-click, or serve the `ops/` folder over http(s) to get the PWA and offline cache).
2. Pick a workspace and sign in. Office: user name or employee number + password. Technicians: employee number only.

| Workspace | User | Password |
|---|---|---|
| Management · نسخة الإدارة | Admin (everything) | `1234` |
| | Supervisor (operations + timesheets + WhatsApp numbers, no branding or sync) | `2222` |
| | Viewer (read-only + export) | `3333` |
| | Department users (one section each): Operations `4441` · Workshop `4442` · HSE `4443` · Admin / HR `4444` · Finance `4445` | |
| Technicians · نسخة الفنيين | type the employee number (e.g. `E1001`) | none |

**Demo data.** The demo workspace ships with fictional data, generated relative to today's date:
- company *MoTTIS*,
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
| **Equipment:** asset register (asset no., type, serial, size, maker, location, status); certificates & inspections (COC, load test, NDT, calibration, inspection) with expiry and files; maintenance log and preventive schedule | **My month:** own calendar with code, rig and WBS per day, the jobs worked (WBS, rig, dates, days) and month totals |
| **Workshop:** prep per job (Requested → In prep → Ready → Dispatched → Returned), checklist, assigned people, equipment with fitness checks | |
| **HSE:** expired / expiring certificates, equipment out of service, toolbox talks on open jobs | |
| **Settings:** company profiles, branding, lists, codes, allowance rules, periods per employment type (Consultant = 16th–15th, Direct = monthly), users and their department, management WhatsApp number | |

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

## Departments, equipment & workshop, technician month (ERP stage 1)

**Departments.** Every management user (Settings → Users) and every cloud member (Settings → Cloud users → invite) belongs to one department and works only in its own section:

| Department | Pages | Can change |
|---|---|---|
| Operations | Dashboard, Smart ops, WBS & Jobs, POB, Timesheet, Summary, Analytics, WhatsApp, Import / Export | jobs, dispatch, fleet, crew status, TBM, timesheets, period locks, imports of jobs / days |
| Workshop | Equipment, Workshop, Smart ops (equipment alerts) | assets, certificates, maintenance, workshop preps, equipment imports |
| HSE | HSE, Equipment (read-only), Smart ops (certificate alerts) | certificates and inspections, toolbox talks |
| Admin / HR | People, Timesheet (read-only), Summary (read-only) | staff records, job skills, crew status, people imports |
| Finance | Summary, Analytics (read-only), Timesheet | period locks only |
| Management | everything | everything (as before) |

- The level still applies: a *viewer* reads only, a *supervisor* writes in their section, an *admin* does everything.
- Users and members saved before departments existed count as **Management**, so nothing changes for them.
- The rule is enforced three times, not only by hiding menus:
  1. the app's engine refuses the change (`OpsCore.canDo` inside `authorize`);
  2. the `ops-sync` server function refuses it (`sync-logic.js`, the same table — a test keeps both equal);
  3. on pull, each member receives only their section's collections. A technician receives only his own days, the jobs he is on, his own full record, and other staff reduced to name and number. Direct reads of the raw log and snapshots (RLS) are limited to admins and Management.

**Equipment & workshop.**
- An asset's certificate of each kind is the newest one; a renewal replaces the older one.
- The preventive due date is the last preventive job plus the asset's interval, unless the latest record sets a next-due date.
- Assigning equipment to a workshop prep is **blocked** when the item is quarantined, in maintenance or retired, or a certificate has expired by the job's start. It **warns** when a certificate expires before the job ends or within 30 days, maintenance falls due, or the item is already on another open prep.
- Moving a prep to *Ready* or *Dispatched* checks every item again.
- *Dispatched* puts the items *On job*; *Returned* frees them.
- Smart ops adds certificate-expiry and maintenance-due alerts.
- Certificate and maintenance files stay on the device, like dispatch attachments.

**Technician month.** Each technician's *My month* page shows the month's days (code, rig, WBS), the jobs he worked (grouped by job, with WBS, rig, first and last day, days) and the month totals. Check-in has a WBS field with his jobs suggested. He sees and changes only his own data, within the edit window set in Settings.

## People import with job skills, equipment import

**Job skills (assessment).** Each person can carry one or more job skills, each with a level — *Trainee*, *Competent* or *Expert* (or *not assessed*) — and an optional note.
- The skill list is the company's own (Settings → Lists → *Job skills*). A new company starts with an empty list.
- Skills show in **People** (a column, plus a skill filter that puts the best levels first) and in the **employee card**, where they can be edited.
- **Crew planning** ranks people who have the skills the rig needs. Set them in the rig record (WBS → Fleet → rig → *Skills needed*). The suggestion first covers each needed skill with the best person who has it, then fills the rest as before. The reason shows, for example, "Stabber: Expert".
- **Dispatch** has the same *Skills needed* boxes. They list matching people first, show their levels, and feed ✨ Suggest.

**People import** (People → 📥 *Import people*; Admin and HR).
- Excel (.xlsx, or the XML .xls that Excel saves as "XML Spreadsheet") or CSV.
- Only a name is needed:
  - A sheet with just a column of names works, even without a header.
  - Rows without an employee ID match an existing person by name. If there is no match, they get a new ID in the company's own style (prefix + next number, e.g. `E1015`; `E0001` for a first list). New IDs are marked *new ID* in the preview.
- Skills come from *Skill / Level / Note* columns (also *Skill 2 / Level 2 …*) or from one *Skills* column, e.g. `Tong operator: Expert (nights); Helper: Trainee`.
- Levels can be written in English, in Arabic (متدرب / كفء / خبير) or as 1 / 2 / 3.
- Imported skills are added to a person's existing skills. The same skill gets the new level.
- Unknown roles, types or levels are warnings, not rejections.
- New skill names are added to the company list when an admin imports. Otherwise they stay on each person.

**Equipment import** (Equipment → 📥 *Import equipment*; Admin and Workshop). Columns are matched by header, Arabic or English:
- asset no., name, type, serial, size, maker, model, location, status;
- certificate type / number / issue date / expiry date / issuer;
- PM interval and notes.

How the rows are applied:
- A row updates the asset with the same asset no., or else the one with the same serial. A new asset needs an asset no.
- Several rows of one asset are merged, e.g. one row per certificate.
- A certificate updates the one with the same asset + type + number; otherwise it is added.
- Statuses and certificate types accept common words in both languages.

Both imports show a preview before anything is saved:
- the column matching, which can be changed;
- new / updated / rejected rows, and warnings.

Each import also offers an **empty template** (.xlsx, with a *Lists* sheet of the allowed values). Binary Excel 97-2003 `.xls` files must be saved as `.xlsx` first.

**Sync and rules.**
- People go through the existing `import/apply` action, which the server limits to the people part for HR.
- Equipment goes through a new `eq/import` action (Workshop and Management, in `WS_ACTIONS`). The server checks it like the other workshop actions and sends it only to members who read assets.
- Skills are part of the person record. Technicians see only the name and number of other staff.

## Crew certificates and leave (ERP stage 2)

A new page, **Certificates & leave** (🪪), next to People.

**Crew certificates**
- Each person has a list of certificates: type, number, issue date, expiry date, issuer, and an optional file or photo.
- Certificate types are a list each company keeps in **Settings → Lists**. A new company starts with none.
- Alerts appear on the dashboard, in Smart ops and on the page. A certificate is flagged 60, 30 and 7 days before it expires, and again once it has expired. Only the latest certificate of each type counts.
- **Excel import** (`.xlsx` / `.csv`, English or Arabic headers) works like the people import, with a template and a preview. Each row finds its person by employee number, or by name when only one person has that name. Importing the same person, type and number again updates the certificate instead of adding a copy.
- Dispatch warns when a crew member's certificate is expired on the first day of the job, or expires before it ends. Crew suggestions rank that person lower.

**Leave**
- A leave request has a type, from and to dates, and a note. It can be approved, rejected or cancelled, and the app records who decided and when.
- Leave types (name, timesheet code, and whether it counts against the balance) and the yearly entitlement are set in Settings. The entitlement can also be set per person on the employee card.
- Each person has a leave balance per year: entitlement, days taken, days pending and days remaining.
- Approved leave shows up in:
  - crew status (on vacation, or sick for sick leave);
  - POB, as "on leave";
  - the timesheet, as a marker on empty days;
  - Dispatch, as a 🌴 badge and a confirmation before dispatching.
- A clash between leave and an open job the person is crewed on raises an alert.

**Who sees what**

| Section | Certificates | Leave |
|---|---|---|
| HR | add, edit, delete, import | request, edit, approve / reject, delete |
| HSE | add, edit, import | — |
| Operations | type, expiry and status only | who is away and when (no notes, no balance) |
| Technician | own, in My month | own, in My month, and can send a request for himself (always pending) |
| Management / admin | everything | everything |

The server applies the same rules in `supabase/functions/_shared/sync-logic.js` (`DEPT_WRITE`, `DEPT_READ`, `DEPT_LIMITED`, `viewAction`, `viewSnapshot`). **No new SQL is needed**: certificates and leave are stored in the company snapshot and the action log like every other collection. After merging, the `ops-sync` function needs to be redeployed with the new `sync-logic.js`.

## Clients & contracts, finance & invoicing, payroll (ERP stage 3)

Three new pages after **Certificates & leave**: **Clients & contracts** (🤝), **Finance** (💰) and **Payroll** (💵). The demo company comes with fictional data for all three, and each has an Excel template and import for real data.

**Clients & contracts (CRM)**
- Tabs: clients, contracts, contacts and activities. The client list itself stays in **Settings → Lists**.
- A contract has a client, number, name, start and end dates, value, currency, payment terms and status (draft, active, closed).
- Each contract has a **rate card**. Each line has an item, a unit (per job, day, person-day, joint, hour, or lump sum), an optional casing size and a price.
- Alerts: a contract ending within 60 / 30 days, an expired contract, and 90% / 100% of the contract value used.
- Contacts hold name, role, phone and e-mail.
- Activities are calls, meetings, e-mails, visits and quotations. Each can have a follow-up date, and a follow-up that is due raises an alert.
- **Excel import:**
  - Contracts: one row per rate line. Rows with the same client and contract number make one contract.
  - Contacts: one row per person.
  - Clients the company does not have yet are listed in the preview; an admin's import adds them.

**Finance & invoicing**
- **To invoice:** completed jobs that are not on an invoice yet, with an estimate from the contract rates. Tick the jobs of one client and press *Create invoice*.
- **Invoice lines** come from the rate card, by job size, days, crew and joints. When the job has no contract, the line uses the job's revenue.
- **Draft invoices** can be edited. **Issuing** fixes the lines and amounts; to change them, cancel the invoice and make a new one.
- Numbers run per year: `INV-2026-0001`, and so on. The prefix and the default VAT % are set in **Settings → Finance & payroll**.
- **Payments:** part or full payments can be recorded. An invoice is *part paid*, *paid* or *overdue* after its due date. A payment larger than the balance is refused.
- Each invoice downloads as a printable page (print it, or save it as PDF).
- **Receivables aging** per client: not due, 1–30, 31–60, 61–90 and 90+ days. An overdue invoice raises an alert, and so does a completed job that is still not invoiced after the number of days set in Settings.
- **Job profit:** revenue (invoiced, or the rate-card estimate) minus crew cost. Crew cost is each person's day rate, or (salary + fixed allowance) ÷ days per month, times the days on the job.
- **Exports:** an Excel workbook with the invoices and the aging.
- **Opening balances:** invoices from before this system can be imported. Each becomes an issued invoice, and the paid part is recorded as a payment.

**Payroll & allowances**
- Pay data sits on the employee card: monthly salary or day rate, fixed monthly allowance, bank and IBAN. It can also be imported from Excel (matched by employee number, or by a unique name).
- **Prepare payroll** for any dates, from the timesheet:
  - Day-rate staff are paid for their paid days.
  - Monthly staff get their salary for the period, less unpaid days (salary ÷ days per month).
  - Field allowances come from the timesheet allowance codes and their rates in Settings.
  - Overtime and other deductions can be typed on each draft line.
- **Steps:** HR prepares the run (draft). Finance approves it, and then marks it paid. A paid run cannot be changed, and two runs cannot cover the same dates.
- **Exports:** the payroll as Excel, a bank-transfer file (employee, bank, IBAN, net pay), and a payslip per person as a printable page.
- Technicians see their own payslips of approved and paid runs in **My month**.

**Who sees what**

| Section | Clients, contacts, activities | Contracts | Invoices | Payroll and pay data |
|---|---|---|---|---|
| Finance | add, edit, import | add, edit, import | everything | approve, pay, export; edit pay data |
| HR | — | — | — | prepare, edit drafts, import pay data |
| Operations | add, edit, import | client, number, dates and status only (no values or prices) | — | — (pay fields are removed from employee records) |
| Workshop / HSE | — | — | — | — (pay fields are removed) |
| Technician | — | — | — | own payslips and own pay data only |
| Management / admin | everything | everything | everything | everything |

The server applies the same rules in `supabase/functions/_shared/sync-logic.js` (`FIN_ACTIONS`, `CRM_ACTIONS`, `PAY_FIELDS`, `DEPT_WRITE`, `DEPT_READ`, `DEPT_LIMITED`, `viewAction`, `viewSnapshot`). **No new SQL is needed**: the new collections are stored in the company snapshot and the action log like every other collection. After merging, the `ops-sync` function needs to be redeployed with the new `sync-logic.js`.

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
| Database | `supabase/migrations/*_ops_cloud_sync.sql`, `*_ops_departments.sql` |
| Edge Functions | `supabase/functions/ops-sync` (push/pull) and `ops-admin` (me / bootstrap / invite / members / remove) |
| Shared server rules | `supabase/functions/_shared/` (the same files run on Supabase and in the tests) |

**Database tables**

| Table | Holds |
|---|---|
| `ops_companies` | One row per company |
| `ops_members` | Who has access, their role (`admin` / `supervisor` / `viewer` / `tech`), department (`ops` / `workshop` / `hse` / `hr` / `finance` / `mgmt`) and, for technicians, employee ID |
| `ops_actions` | Append-only change log |
| `ops_snapshots` | Latest full company snapshot |
| `ops_locks` | Locked periods |

**How it is protected**
- RLS lets members read only their own company; the raw change log and snapshots only for admins and Management.
- Each member pulls only their department's part (see *Departments* above).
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

**Updating an existing cloud backend for departments.** Run the same deploy command again. It applies the new `*_ops_departments.sql` migration, which only adds the `dept` column (existing members get `mgmt`, so their access is unchanged) and narrows who may read the raw log directly. It deletes nothing. Then redeploy the functions (the same command does both). Until the functions are redeployed, everyone keeps the access they have today.

**How a cloud device works**
- **Sign-in:** a cloud-connected device shows only the account sign-in; local PINs are no longer accepted there.
- **Syncing:** changes go up within about 2 s. The device also syncs every 30 s and when it comes back online, and pulls other people's changes using a server cursor.
- **First pull:** a new device's first sync downloads the snapshot plus every change made since.
- **Recovery:** **Re-download from cloud** rebuilds the local copy from the server.

The `ops.html` file must be served over http(s) for the connect link to work on phones. The GitHub Pages site above works, as do SharePoint, any web server or a WebView2 virtual host. Generate the connect link while using the hosted address, so phones receive the https link.

## Real-time updates for the office (Supabase Realtime)

When the device is connected to Supabase, the app joins Realtime channels. It uses Broadcast for change signals and Presence for **Online now**.

**What travels on the channel**
- Only a signal: `{module, id, action, by, at}`.
- Never a record, salary, bank detail or IBAN.
- When a signal arrives, the device pulls the changed records through `ops-sync`, which applies that user's own permissions.

**Rooms**

| Room | Who joins |
|---|---|
| `ops:<company>:all` | Admin, Management |
| `ops:<company>:dept:<dept>` | Each department |
| `ops:<company>:emp:<id>` | One technician (their own changes only) |
| `ops:<company>:office` | Office presence and follow-me |

The same rule is enforced twice: in the app, and by the RLS policy `ops_rt_can` on `realtime.messages`.

**Features**
- **Online now** list.
- Activity feed with role filters.
- Toasts for HSE incidents, crew changes, job delays, expiring certificates and leave decisions.
- **Follow me:** others see the page you are on.
- A warning when someone else saved the record you are editing.
- An offline badge with a queue that syncs when the device is back online.
- If the channel drops, the app falls back to polling every 10 s.
- Two windows on the same PC sync through `BroadcastChannel`.

### Deploying real-time (needs your OK; changes are additive only)

1. Apply `supabase/migrations/20261216120000_ops_realtime.sql`.
   - It adds the function `ops_rt_can` and two policies on `realtime.messages`.
   - It changes or deletes no company data.
2. Redeploy `ops-sync` and `ops-admin` with `--no-verify-jwt`. They now send the signal after each accepted save and return the user's rooms.
3. Nothing else needs turning on, because Broadcast and Presence don't use database replication. Optionally, in **Realtime → Settings**, turn off public channel access so that only private, RLS-checked channels work. The app only uses private channels.

Until you deploy, everything keeps working as before. Devices simply use the normal 30 s sync.

## Daily alerts (التنبيهات اليومية)

Every technician event becomes one alert for the people who answer for that technician.

**Events**
- start of work, progress (with note and photo flag), delay, safety, "I need something", work finished;
- a day of his timesheet changed, his period sent;
- a leave request;
- a certificate photo sent.

**Who receives an alert.** The server checks this on every read in `ops-sync`, not only the app:
- admins and management;
- the technician's direct approver and backup approver (`approver` / `approver2`), in any department;
- the department of his team: Operations for field technicians; the Workshop **and** Operations for workshop technicians;
- HSE for safety alerts; HR for leave requests and certificates.

Technicians receive no alerts. Nobody else receives them.

**What an alert holds:** type, priority (safety = high; delay and requests = medium), technician, job / WBS / rig, time sent, a short summary, a link to the record, and the reader's own state (new / read / handled). It never holds a photo or pay data.

**The page** (menu → 🔔 Daily alerts; the bell shows unread alerts of the last 7 days)
- Opens on today. Previous / next day, a date picker, Today and Yesterday.
- Counts at the top: all, progress, delays, safety, need a decision, unread. Each count is also a quick filter.
- Group by time, job / rig, type or technician. Filters: type, priority, rig, technician, unread only, needs a decision.
- Chronological order; safety and delays stand out in colour.
- **Mark all read**, and **Handled** on each alert.
- **Open** goes to the exact record and highlights it: the job in WBS & Jobs, the technician's day in Approvals, the leave request, or the certificate. A **Back to alerts** button stays on screen.
- Export the day as **CSV** or **PDF**.
- **My alert settings:** which types I receive, pop-up on/off, sound on/off. They are saved per user on this device.

**Live.** A new alert sends only a pointer `{module: 'alerts', id, day, prio}` to the Realtime rooms of the people who receive it. The device then asks `ops-sync` (`kind: 'alerts'`) for the day, so the bell, a short pop-up and the optional sound update without a reload. Without Realtime, the normal 30 s sync brings them.

**Storage and retention.** Alerts are stored per day in `ops_alerts`, and each person's read / handled state in `ops_alert_states` (migration `20261218120000_ops_alerts.sql`, additive, with RLS). They are kept for **90 days**: `ops-sync` deletes older ones from time to time, and `select public.ops_alert_prune(90);` does it for every company (for example from a nightly pg_cron job). On one device without the cloud, the app makes the alerts itself from the technician app's actions and keeps them 90 days on that device. A device's alerts never go into a backup or snapshot.

### Deploying daily alerts (needs your OK; additive only)
1. Apply `supabase/migrations/20261218120000_ops_alerts.sql`. It adds two tables, two functions and RLS policies, and changes no existing table or row.
2. Redeploy `ops-sync` (with `--no-verify-jwt`). Until then the page shows only what this device made itself.

## Technician app

Technicians get a separate, very simple bilingual phone app: four big buttons, one step per screen, a PIN keypad, offline saving and their own certificates, days and leave. It is described in [`docs/field-app/README.md`](../docs/field-app/README.md), which has Arabic and English screenshots and the list of what a technician intentionally cannot do.

On a job that runs today, **My job** also has four update buttons: progress, delay, safety (with an optional photo, which opens an HSE report for review) and "I need a tool or person". Updates are stored as `jobUpdates` (`jobu/save`) and `hseReports` (`hsr/save`), reach the office live, and appear on the dashboard, the job card, the HSE page and in the morning report. Phones and the office only share data when the company is connected to the cloud and each technician is invited; the dashboard warns when this PC is not connected.

## Other sync targets (`/api/sync`, webhook, Power Automate, SharePoint)

**Settings → Import/Export → Sync** (admin only). When sync is enabled:
- Each change is queued in an outbox.
- The queue is sent every 30 s, after an edit, when you press *Sync now*, or when the device comes back online.
- Failed sends retry with backoff from 5 s up to 5 min.

The request body:

```json
POST <url>   Authorization: Bearer <token>
{ "app": "ops", "schema": 1, "target": "rest|webhook|powerautomate|sharepoint",
  "companyId": "co_demo", "company": "MoTTIS", "deviceId": "dev_…", "since": "<lastSync>", "sentAt": "…",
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
npm run test:ops     # build + 280+ tests: core maths/IO/store/sync, server rules + Edge Function handlers,
                     # SQL migrations on real Postgres (PGlite), browser tests, two-device cloud sync,
                     # real-time (3 windows, permissions, 50 users) and the technician app at 390 px (AR + EN, axe)
```

The unit tests load the exact `<script id="ops-core">` block from the built `ops.html`, so they test the shipped code. The browser tests need Playwright with Chromium (`npm i -D playwright && npx playwright install chromium` if it isn't already installed).

| File | Purpose |
|---|---|
| `ops.html` | The app (built, self-contained) |
| `src/core.js` | Pure logic: i18n, model, periods, timesheet / POB / KPI maths, auth, store, sync, CSV / XLS / JSON IO, WhatsApp templates, branding, seed |
| `src/ui.js` | Views, routing, events |
| `src/styles.css` | Design tokens and components (DESIGN_SYSTEM.md) |
| `manifest.webmanifest`, `sw.js`, `icon.svg` | PWA (used over http/https only) |
| `src/field.js`, `src/field-i18n.json` | Technician app and its single translations file (inlined by the build) |
| `tests/` | `core.test.mjs`, `cloud.test.mjs` (server rules + functions), `sql.test.mjs` (migrations on PGlite), `e2e.test.mjs`, `cloud-e2e.test.mjs` (admin PC + technician phone through a local stand-in for Supabase), `realtime.test.mjs` / `realtime-e2e.test.mjs` (stand-in Realtime server), `field-e2e.test.mjs` (technician app) |
| `../supabase/` | Cloud backend: migration, Edge Functions, `config.toml`; deploy with `npm run deploy:supabase` |
