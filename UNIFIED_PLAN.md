# Unified Integrated Platform — Plan (Phase 1)

This plan merges **Aboyonis-TRS-Dashboard / `ops/ops.html`** ("OPS") and **Field-Time-Sheet / `index.html`** ("FTS") into one white-label, bilingual (Arabic RTL / English LTR) single-file web app. The app is PWA- and WebView2-compatible and deployed to GitHub Pages.

**Status:** waiting for your approval. No unified application code is written yet. Phase 1 also includes a deployment fix (§9), which is in this pull request.

---

## 1. Audit — what each project has today

### 1.1 OPS (`ops/ops.html`, this repo)

| Area | What exists |
|---|---|
| Architecture | Single file built from `ops/src/{core,ui,styles}.js/css`; pure core engine (`OpsCore`); 95 automated tests (unit, SQL, browser, two-device cloud) |
| White-label | Several company profiles: AR/EN name, tagline, logo (upload / URL / SVG / monogram), brand colours, editable lists; brand applied everywhere including print and exports |
| Roles | Management (admin / supervisor / viewer) and Technician; local PIN, or **Supabase accounts with server-side enforcement** |
| Management | Dashboard KPIs (active jobs, POB, AL/UL in/out, attendance, utilization, completion, NPT %, joints/hr, revenue, breakdowns); WBS board and schedule with conflict check; POB page; timesheet matrix (sticky ID/Name, popover editor, range fill, keyboard codes, period lock); Summary; People; WhatsApp hub (dispatch / reminder / alert); Import/Export (CSV with BOM, `.xls` SpreadsheetML, JSON snapshot, import preview); Sync |
| Technician | Job brief (crew, tap-to-call, equipment checklist, safety), daily check-in, history, WhatsApp report (status / NPT / request) |
| Data model | Entry `{c, cty, site, b:[…], note}`; jobs with WBS pattern, contract, site, sizes[], 6 statuses, crew roles, equipment, safety, revenue/hours/NPT/joints |
| Storage / sync | `localStorage`, BroadcastChannel live tabs, outbox; REST / webhook / Power Automate / SharePoint action batches; Supabase (cursor, snapshot, RLS) |
| Deploy | `.github/workflows/pages.yml` → Pages (verified live: `/` → `ops.html`, 247 KB) |

### 1.2 FTS (`MohamedAboyonis/Field-Time-Sheet`, single 192 KB `index.html`)

| Area | What exists |
|---|---|
| Architecture | One inline script, 97 functions, Tailwind / SheetJS 0.18.5 / html2pdf from CDNs, Cairo font; no tests; no build |
| Tabs | **Days** (entry form + dual-row matrix + entries table), **Summary**, **Operations** (job dispatch), **POB**, **Analytics** |
| Day codes | **One code per day**: `B`, `BF` (alias `XBF`), `P`, `F`, `AL`, `SL`, `AB` (alias `A`), `OFF`, `TR`, `UL`, `BFY`. Work codes: `P BF XBF B F BFY TR`. On-rig codes for POB: `B BF XBF BFY` |
| How the code is chosen | Base status + two ticks: **B** and **Food** → `B+Food = BF`, `P+B = B`, `P+Food = F`, otherwise the base status |
| Entry | `{empId, date, code, wbs, rig, size, revenue}` per day; date-**range** entry; WBS → rig lookup |
| Matrix | **Dual row** per employee: code row (click cycles `· B BF P F AL SL AB OFF`, or a "brush" sets a chosen code / clear) and **WBS row** (click to edit WBS); month picker; sticky ID / Name / Position |
| Employees | `id` (company ID, the key), name, phone, position, workSite (FIELD/WORKSHOP/OFFICE), contractType (DIRECT EMPLOYEE/CONSULTANT), **rotation** (11/1, 2/1), department (e.g. "TRS - Client B"), area (KSA), status |
| Rigs registry | `{name, client, wbs}`, e.g. `Rig A — Client A — 1001`, `Rig B — Client B — 1002`; "rig + client" display; client derived from the rig string |
| Operations | Open a job: WBS, rig, size, revenue, schedule (date/time), job code, crew tick-list, note and file attachments; **push to timesheet** for the crew; per-job **message thread with attachments**; open/close; **WhatsApp per crew member** |
| POB | Per employee on a date: **on rig** (rig + size) if the code is an on-rig code, otherwise **base**; counts on-rig / base / active WBS; Excel export |
| Summary | Per employee: P, BF, B, F, AL, SL, AB, work days, WBS list, **WhatsApp summary per employee** |
| Analytics | Jobs by size (jobs, crew units, revenue); jobs by client and revenue; **crew activity** with selectable codes; Excel export |
| Periods / filters | Global filter bar: company (department), work site, contract type, search (ID / name / position / WBS / size); presets **monthly, consultant 16→15, 1–15, 16–end, all time** |
| Excel | **Company workbook import**: employees sheet, jobs sheet, yearly timesheet sheets (8 meta columns + 12 months × 38 columns, a code row plus an optional WBS row, "latest year" scope). **Company-format export**, including monthly totals B / BF / F / SL / V. Month-jobs, POB and analytics exports |
| Print / PDF | Executive print sheet (KPI cards, open jobs, month jobs) and html2pdf export |
| Storage / sync | IndexedDB `FieldTimeTRS_Enterprise_DB` (employees, entries, opsJobs, rigsList) plus localStorage (config, UI); SharePoint / Power Automate **whole-state** GET import / POST export |
| Deploy | Branch-based Pages (live at `/Field-Time-Sheet/`); **`sw.js` is registered but missing (404)**; manifest icons are hot-linked from flaticon |

### 1.3 Conflicts that must be resolved, not just merged

1. **Code meaning (most important).** In FTS, `B`, `F` and `BF` *replace* `P` as the day's code. In OPS they are allowances added on top of `P`, and the OPS `XBF` label ("job performance field service") was my placeholder. FTS shows the real meaning: **`BF`/`XBF` = B + Food on the same day**.
2. **POB rule.** FTS: on rig only for on-rig codes, everyone else shows as the base. OPS: present (`P`) at a site, grouped Rig vs Base.
3. **IDs.** FTS keys employees by the company ID (`9964`); OPS has an internal `id` plus `empNo`.
4. **Jobs.** FTS: OPEN/CLOSED, one size, numeric client WBS, schedule date/time, message thread. OPS: 6 statuses, several sizes, generated WBS pattern, crew roles, equipment, NPT.
5. **Two "rig" concepts:** OPS sites and FTS rigs registry.
6. **Two sync styles:** FTS whole-state SharePoint; OPS action batches and Supabase.

---

## 2. Unified data model (schema v2, one store)

One `OpsCore` store, the same engine as today, extended. Every module reads and writes it, both views share it, and it stays live across tabs (BroadcastChannel) and devices (sync).

### 2.1 Day entry: base status + allowances (lossless both ways)

```js
entry = {
  c: 'P' | 'AL' | 'SL' | 'OFF' | 'AB' | 'UL' | 'TR' | <custom>,   // base status
  b: ['30', 'FA'],                 // allowances (30 = rig 30-allowance, FA = food)
  cty: 'IN' | 'OUT',               // AL / UL in- vs outside-country (OPS)
  site, wbs, rig, size, revenue,   // FTS job fields per day (rig resolved from WBS)
  note, at, by                     // audit
}
```

**Company day code**: one derived code, used everywhere a single code is shown (matrix code row, company Excel, FTS-style KPIs):

| Base + allowances | Company code |
|---|---|
| `P` + `B` + `F` | **BF** (alias XBF accepted on import) |
| `P` + `B` | **B** |
| `P` + `F` | **F** |
| `P` | **P** |
| anything else | the base status (`AL`, `SL`, `OFF`, `AB`/`A`, `UL`, `TR`, …) |

- Importing FTS codes gives the reverse mapping: `BF → P+[B,F]`, `B → P+[B]`, `F → P+[F]`, `A → AB`.
- `BFY` and any unknown code are kept as **custom codes** with configurable flags (worked / paid / on-rig), so nothing is lost. Its meaning is question 1.
- The technician check-in and the management editor both use FTS's simple controls: **base status + "30" tick + "Food" tick**. The resulting company code is previewed live, exactly like FTS today.
- **Migration of current OPS data:** OPS allowance `XBF` → `B` + `F`; `B` and `F` stay. The old OPS rule "XBF requires Field role" is dropped.

### 2.2 Totals (one function used by Summary, technician History, exports and Excel)

- **Base counts:** `P, AL, SL, OFF, AB, UL, TR`, plus **company-code counts**: `P, BF, B, F, AL, SL, AB, OFF` (the FTS Summary columns).
- **Work days:** FTS `WORK_CODES` = worked base statuses (`P`, `TR`), plus worked custom codes such as `BFY` if that is confirmed (question 1).
- **Leave split:** AL/UL in- vs outside-country (OPS).
- **Allowance days:** 30-days and Food-days, with optional rates and caps (OPS).
- **Company export totals:** B / BF / F / SL / **V (= AL)** per month (FTS company format).
- **Attendance** = worked ÷ (worked + absent); blank days flagged (OPS).

### 2.3 POB (one rule)

- **On rig:** the employee is on rig on date D if the entry's site resolves to a Rig, or (FTS rule) the day carries the **B** allowance (B / BF) and its WBS resolves to a rig. The location shown is the rig, client and size.
- **Base:** worked but not on a rig.
- **On leave:** AL/UL in / out; also SL, OFF, AB.
- **No record:** blank.
- **Counts:** on rig, base, active WBS (FTS), in- vs outside-country, plus average and peak over the period (OPS).
- POB lists **every employee with a location**, like FTS.

### 2.4 Employees (merged fields, keyed by company ID)

The fields are:
- `empNo` (the company ID, unique; internal `id` = `emp_<empNo>`);
- `name {en, ar}`;
- `phone` (WhatsApp);
- `position`;
- `role` (Office / Workshop / Field = FTS workSite);
- `type` (Direct / Consultant = FTS contractType);
- `rotation` (e.g. 11/1);
- `department` (FTS company column, e.g. "TRS - Client B");
- `area`, `site`, `client`, `nationality`, `pin`, `active`.

Pay period follows the type: Consultant → 16th–15th, Direct → monthly (both projects agree).

### 2.5 Sites, rigs and clients (one registry)

OPS `sites` gain `client` and `wbs` (FTS rigs registry): `{code, name {en, ar}, kind: Rig | Base | Yard | Office, group: Rig | Base, country, client, wbs}`.
- **WBS → rig lookup** (FTS `resolveRigName`) uses this registry.
- The display name is "rig + client" (FTS).
- New rigs typed in the entry or job form are added automatically (FTS behaviour).

### 2.6 Jobs (one model)

OPS job, plus FTS fields:
- `schedule` (date/time);
- `jobCode` (the day code pushed to the crew's timesheet);
- **`thread`** of messages `{text, at, by, attachments[]}`;
- a **client WBS number** (FTS numbers such as `1002`, alongside or instead of the generated pattern).

Statuses: OPS 6 states; FTS **OPEN = Planned / Mobilizing / In Progress / Standby**, **CLOSED = Completed / Cancelled**. "Open jobs" KPI = not Completed or Cancelled. **Push to timesheet** (FTS) writes entries for the ticked crew on the job date.

### 2.7 Storage

**Records**
- Records stay in `localStorage` (synchronous, live across tabs): one key per company, as today.
- A full year for 50 people is about 18,000 day entries, roughly 1–2 MB, which fits.
- The storage-usage meter stays in Settings.

**Attachments (job threads, certificates)**
- These go to **IndexedDB** (blobs), referenced by ID, because base64 attachments would exhaust localStorage (FTS stores them inline today).

**Migrating existing FTS data**
- Field-Time-Sheet is on the **same browser origin** as the unified app (`mohamedaboyonis.github.io`).
- So the unified app can read FTS's IndexedDB **on the same device** and offer **"Import from FieldTime on this browser"**: one click, with a preview.

**Exchange formats**
- **JSON snapshot:** brand plus all data, carried forward as today.
- **FTS whole-state JSON** `{year, employees, entries, opsJobs, rigsList}`: import and export, for compatibility with existing SharePoint flows.

### 2.8 Sync (both styles, one settings page)

| Target | Behaviour |
|---|---|
| **Supabase (recommended)** | As built: accounts, server-enforced roles, cursor, snapshot |
| REST / webhook / Power Automate (action batches) | As built |
| **SharePoint / Power Automate full-state (FTS-compatible)** | "Push all" (POST) and "Pull all" (GET) in the FTS payload shape, so existing flows keep working |

---

## 3. White-label (one company profile)

- Everything hard-coded in FTS moves into the profile and lists, with nothing company-specific left in code:
  - client, rig and place names from one company's data;
  - pipe sizes (FTS list merged with the OPS `2 3/8"`–`30"` list);
  - the brand colour `#0284c7`;
  - the default rotation;
  - the department.
- The profile carries the logo, name, colours, sites/rigs, clients, roles, codes and allowances, periods, WhatsApp numbers and sync settings.
- Brand propagation as today: top bar, sidebar, role screen, summaries, print header/footer, executive print sheet, every Excel/CSV/JSON export, and WhatsApp texts.

---

## 4. Unified navigation (no duplicates)

### 4.1 Management (`#/m/…`)

| Menu | Contents (source) |
|---|---|
| **Dashboard** | OPS KPI cards + FTS KPI strip (employees, P, BF, B, AL, SL, AB, open jobs) + charts + **Executive print** (FTS) |
| **Operations** | Tabs: **Jobs board** (OPS board / schedule, statuses), **Dispatch** (FTS open-job form with crew ticks, schedule, attachments, push-to-timesheet; job cards with thread and per-crew WhatsApp), **Rigs & WBS** (FTS registry) |
| **Timesheet** | **Dual-row matrix** (code row + WBS row, FTS) with sticky ID / Name / Position, **brush** (cycle / set code / clear, default WBS) and the OPS popover editor (status + B + Food + In/Out + site + note); **range entry form** (FTS: employee, from→to, WBS, rig, size, revenue); period lock (OPS); entries list |
| **Summary** | One table: company codes (P, BF, B, F, AL, SL, AB) + AL/UL in/out + worked / paid / unpaid / blank + attendance + WBS list + **WhatsApp per employee**; POB-by-day below |
| **POB** | Merged rule (§2.3): per-employee location table + counts + period trend; Excel export |
| **Analytics** | FTS by size / by client & revenue / **crew activity with selectable codes** + OPS breakdowns (site, crew, NPT) |
| **People** | Merged employee form (§2.4), search, import |
| **WhatsApp** | OPS hub (job dispatch / reminder / alert templates, per-job numbers) + FTS per-crew and per-employee messages |
| **Data** | Import (company Excel workbook, FTS-on-this-browser, CSV / XLS / JSON with preview) · Export (company-format Excel, CSV / XLS / JSON, month jobs, POB, analytics) · **Sync** (§2.8) |
| **Settings** | Company profiles and brand, lists (clients, sites/rigs, roles, types, sizes, codes, allowances, periods), users, cloud users |

**One global filter bar** is shared by Timesheet, Summary, POB, Analytics and Data. It holds:
- the period preset: monthly / consultant 16→15 / 1–15 / 16–end / weekly / custom / all time;
- the month picker;
- department, work site (role), contract type, site/rig and client;
- search by ID, name, position, WBS or size.

### 4.2 Technician (`#/t/…`)

| Menu | Contents |
|---|---|
| **My job** | Active job brief (OPS) + latest job-thread messages and attachments (FTS) |
| **Check-in** | Base status + **B** + **Food** ticks → live company-code preview (FTS logic); In/Out country; site/rig; **WBS** (pre-filled from the job); size |
| **History** | Calendar + totals (company codes + base + allowances) |
| **Report** | WhatsApp to management (OPS templates) |

---

## 5. Two-way WhatsApp hub (unchanged contract, more sources)

- **Management → crew:**
  - per-job number or group link with templates (OPS);
  - FTS per-crew "job brief" message (name, ID, WBS, rig, size, schedule, last thread note, attachment names);
  - FTS per-employee period summary from the Summary page.
- **Technician → management:** status / delay-NPT / request (OPS). The status message now shows the **company code** (e.g. `BF = P + B + Food`) and the WBS.

---

## 6. Excel (company workbook)

- **Import** follows FTS rules:
  - employees sheet (ID / name / phone / position / location / type / rotation);
  - jobs sheet (WBS / rig / client / size / revenue);
  - yearly timesheet sheets: 8 meta columns, then per month 31 day columns + 7 summary columns, a code row and an optional WBS row underneath;
  - "latest year only" or "all sheets".

  Everything goes through the new **preview → apply** step (OPS), so nothing is overwritten blindly.
- **Export** writes the **company format** exactly as FTS does, plus all OPS exports.
- **Library:** real `.xlsx` needs SheetJS. The proposal is to **load SheetJS 0.18.5 from cdnjs only when a `.xlsx` import or export is used**, which also enables true `.xlsx` export. Offline, CSV / `.xls` (SpreadsheetML) / JSON keep working with no dependency. Tailwind and html2pdf are dropped: the design system already covers styling, and PDF goes through the branded print → "Save as PDF" (FTS's executive sheet is ported as a print template). See question 2.

---

## 7. Build approach

- The unified app **evolves `ops/`**, keeping the engine, tests, cloud backend and design system, and ports FTS features into it module by module.
- It stays **one deployable file** (`ops/ops.html`, served at the Pages root).
- **New core modules:** `codes` (company-code mapping), `fts-import` (IndexedDB reader + whole-state JSON + company Excel), `jobs-thread`, `rigs`, `filters`.
- **UI:** the new Operations and Analytics pages and the dual-row matrix.
- **Schema v1 → v2 migration** runs automatically on load and on snapshot import:
  - OPS allowance XBF → B + F;
  - employees gain rotation / department / area;
  - sites gain client / wbs;
  - jobs gain schedule / jobCode / thread.
- The Supabase backend needs **no schema change**: actions and snapshot are JSON. Server rules gain the new action types (`job/thread`, `rig/save`).

---

## 8. Test plan (written first in Phase 2)

| ID | What it proves |
|---|---|
| C1 | Company-code mapping both ways (P+B+F ⇄ BF, XBF/A aliases, custom codes such as BFY kept) |
| C2 | Totals: FTS Summary columns, work days, V (= AL) export totals, OPS leave split and attendance, on the same fixture |
| C3 | Unified POB: on rig by site or bonus code + WBS→rig; base; leave; FTS counts (on rig / base / active WBS) |
| C4 | Periods: monthly, consultant 16→15, 1–15, 16–end, all time (FTS presets) plus the existing OPS cases |
| M1 | Migration: an OPS v1 snapshot and seed import into v2 without loss; an FTS whole-state JSON imports with correct code mapping |
| X1 | Company Excel: an FTS-format workbook fixture (dual rows, 38-column months) imports; export round-trips; totals columns match |
| X2 | "Import from FieldTime on this browser": an IndexedDB fixture with FTS's DB name and stores → preview → apply |
| J1 | Dispatch: open a job with crew → push-to-timesheet entries; the thread with an attachment is stored in IndexedDB; open/close maps to statuses |
| S1 | **Shared state across features:** a technician check-in with B + Food shows **BF** in the dual-row matrix, increases the FTS KPI strip and on-rig POB, and appears in Summary, Analytics crew activity and the company Excel export, all from one action |
| S2 | Two windows stay live; Supabase two-device flow still passes with the new action types |
| W1 | WhatsApp: FTS crew brief and employee summary texts plus the OPS templates (company name first, codes, WBS) |
| U1 | RTL/LTR, dark/light, phone layout (no horizontal scroll) on all new pages; print sheet branded |
| D1 | Deployment: workflow build check, unit tests, assembled site, post-deploy smoke test (§9) |

All existing 95 tests keep passing; those affected by the code-meaning change are updated alongside it.

---

## 9. GitHub Pages deployment — verified state and fix (done in this PR)

**Verified live today**

| Address | Result |
|---|---|
| `https://mohamedaboyonis.github.io/Aboyonis-TRS-Dashboard/` | 200, forwards to `ops.html` |
| `…/ops.html` | 200, 247 KB, the current build |
| `…/sw.js` | 200 |
| `https://mohamedaboyonis.github.io/Field-Time-Sheet/` | 200, FTS app |
| FTS `sw.js` | **404** |

**Problems found**
1. **Two publishers on this repo.** When Pages was enabled on 1 Dec (19:44), it was set to **"Deploy from a branch"**. GitHub's Jekyll branch build (`pages build and deployment`) ran and published the repo root (README pages). Then the `ops.html` workflow re-run deployed 18 s later and won. While both are active, **every merge races two deployments**, and the site can flip to the README.
2. The `ops.html` workflow's first run failed only because Pages wasn't enabled yet (fixed by enabling it; the re-run passed).
3. Node 20 deprecation warnings: these are warnings only, and GitHub already runs those actions on Node 24.

**Fixes in this PR (`.github/workflows/pages.yml`)**
- **Guard:** before building, the workflow reads the Pages settings (`gh api repos/<repo>/pages`). If the source isn't **GitHub Actions**, it fails with a clear message saying exactly which setting to change. A misconfiguration can no longer pass silently.
- **Post-deploy smoke test:** after deploying, the workflow fetches the live `ops.html` and `/`, retrying for up to about 2 minutes. It checks that the new build is what's served by matching the commit SHA, which is embedded into the published file. The run is green only if the live site really is the new build.
- **Your one action:** **Settings → Pages → Build and deployment → Source: GitHub Actions.** It currently appears to be "Deploy from a branch". The guard will confirm either way on the next run.

**Field-Time-Sheet site (after the unified app ships):** see question 3. The recommendation is to replace it with a small page that sends users to the unified app and offers the same-browser data import. Until then, I can fix its missing `sw.js` (and local icons) on request.

---

## 10. Questions before Phase 2

1. **Codes:**
   - Is `BF`/`XBF` = B + Food on the same day? (FTS logic says so.)
   - What is **`BFY`**, and does it count as worked / on-rig?
   - Is **`TR`** training (worked, not on rig)?
   - Is "**V**" in the company-export totals the same as AL?
2. **Excel:** OK to load SheetJS from cdnjs only when a `.xlsx` is imported or exported (needs internet at that moment)? The alternative is bundling it into the file, adding about 900 KB.
3. **Field-Time-Sheet repo/site:** after launch, replace it with a redirect plus "import my data" page (recommended), or keep both apps running?
4. **Name of the unified app** (white-label default title): keep "Operations Management", or e.g. "TRS Field Ops"?
5. Confirm the **employee company ID is unique** and can be the primary key, as in FTS.

---

## 11. Addendum (2 Dec) — third source: **TRS Company Dashboard** (uploaded `TRS-Company-Dashboard_1.html`, 392 KB)

### 11.1 Audit ("CD")

| Group | Pages / features |
|---|---|
| **Company** | **Overview:** fleet KPIs, attention list (overdue / due soon / not reported), current vs next size mix, 6-month crew-days chart. **Rig Fleet:** per well/rig: field area (the company's own area names), activity, current size, started, next size, target date, days to target, flag `OVERDUE / DUE SOON / ON TRACK / WORKING / N/A`, timing `STARTING TODAY / WORKING TODAY / REQUESTED / NOT REPORTED`, crew on it. **Sizes:** rigs by size. **Job History:** durations and KPIs. **Reference:** directory |
| **Crew** | **Crew Dashboard:** status counts Ready / On Rig / Workshop / Vacation, manual override. **Sign In / Out:** attendance via a generated technician sign-in page + code. **Rig Job Log:** WBS, rig, client, size, start→end, days, crew, plus a **TBM / toolbox-meeting** form per job with templates and print. **Service Tickets:** PDF parse via pdf.js + OCR via tesseract, loaded on demand. **Rig Timesheet:** days per job assignment per technician per month. **Workshop Log** and **Workshop Timesheet**. **Move Days:** a crew member on **2+ WBS on the same day** earns a move bonus. **Workforce:** statuses + vacation schedule read from an Excel file |
| Reports / sync | Daily report (text / HTML / print / WhatsApp); Google Apps Script relay (publish / pull, viewer links); Power Automate flows; live-linked local Excel via the File System Access API |
| Notes | Client-side gate passcode (`0000`), which is not security. It contains **real technician names and a personal SharePoint link**: these are **not** copied into the repo or the public site. Seed data stays fictional; real data arrives by import |

### 11.2 Configurable symbols per company (requested 2 Dec): **built in this PR**

Companies use different symbols for the same things (one company's `B` / `F` / `BF`, another company's `R` / `M` / `RM`, `V` vs `AL`…). So the scheme is now **data, not code**:

- **Stored keys never change:** statuses `P AL SL OFF AB UL` (and custom), allowances **`BONUS`** and **`FOOD`** (more can be added).
- **Each company sets** (Settings → **Codes & symbols**):
  - a symbol per status (e.g. AL → `V`);
  - a symbol per allowance (BONUS → `B`, FOOD → `F`);
  - **combinations**, i.e. status + allowances → one day code (P+BONUS+FOOD → `BF`, P+BONUS → `B`, P+FOOD → `F`);
  - **import aliases** (`XBF = BF`, `A = AB`, `V = AL`).
- Renaming a symbol changes only **display and export** (matrix, legend, Summary/History columns, CSV/Excel, WhatsApp); past records are untouched.
- Duplicate or empty symbols block saving with a clear message.
- **Migration v1 → v2** runs automatically: each company keeps the allowance codes it saved (as its own allowances, same symbols and rates); saved entries are not rewritten.
- **Answers question 1 of §10:** combinations such as BF = B + Food are set per company; none is built in (see 11.5).

### 11.3 Where CD features land in the unified navigation

| CD feature | Unified location |
|---|---|
| Overview, Rig Fleet (flags, timing, target dates), Sizes, Job History, Reference | **Operations → Fleet** (new tab next to Jobs board / Dispatch / Rigs & WBS); Dashboard gets the attention list + size mix |
| Rig Job Log + TBM | Jobs (OPS) gains a **TBM / toolbox-meeting** section per job with printable templates |
| Rig Timesheet (days per assignment) and **Move Days bonus** | Derived from the daily timesheet: days per job/WBS per person, and **Move Day = 2+ WBS on one day**, as a third configurable allowance (`MOVE`, own symbol and rate) |
| Crew Dashboard statuses (Ready / On Rig / Workshop / Vacation) | **People** status column + Dashboard counts, derived from today's entries with manual override |
| Workshop Log / Timesheet | Jobs with site kind *Workshop* + the same timesheet |
| Sign In / Out page | Technician **Check-in** (already a separate view with its own sign-in) |
| Service Tickets (PDF / OCR) | **Data → Import → Service ticket**, with pdf.js / tesseract loaded only when used |
| Vacation file, local-Excel live link, Google Sheets relay | Data → Import / Sync: vacation import → AL entries; the relay is replaced by the Supabase cloud (already built), with a whole-state JSON push/pull for existing flows |
| Daily report | **Executive / daily report** (print, copy, WhatsApp) on the Dashboard |

### 11.4 Delivery in increments (each with tests and its own pull request)

1. ✅ **Per-company code scheme** (PR #7): core, migration, Settings editor, matrix / legend / check-in / summary / history / exports / WhatsApp, 102 tests passing.
2. ✅ **FTS core** (step-2 PR, 116 tests passing):
   - dual-row matrix (code + WBS) with brush;
   - range entry form;
   - period presets and the global filter bar;
   - rigs registry with WBS → rig;
   - Dispatch with message threads (IndexedDB attachments) and push-to-timesheet;
   - Analytics (by size / client / crew activity).
3. ✅ **Import / export** (step-3 PR, 128 tests passing):
   - company Excel workbook (dual rows, 38-column months, totals by the company's symbols), export and import;
   - real `.xlsx` for every export; reading `.xlsx` files from Excel;
   - "Import from Field-Time-Sheet on this browser" (reads its IndexedDB, never creates or changes it);
   - FTS whole-state JSON, import and export.
   - **Change from the plan:** instead of loading SheetJS, a small built-in `.xlsx` reader/writer is used. The free SheetJS build on npm/CDNs (0.18.5) has unfixed security advisories for reading crafted files (prototype pollution, ReDoS); fixed builds are only on SheetJS's own CDN. Built in = no outside code, works offline, same "nothing loaded unless you use Excel" behaviour. Old binary `.xls` (Excel 97-2003) is not read: save as `.xlsx`.
4. ✅ **CD fleet & crew** (step-4 PR, 142 tests passing):
   - Fleet tracker (WBS → Fleet): field area, activity, current/next size, started, target date, flag (overdue / due soon / on track / working / n/a), timing (starting today / working today / requested / not reported), crew today; Rigs by size; Job history with KPIs. Dashboard: fleet attention list and size mix;
   - crew statuses (Ready / On rig / Workshop / Vacation / Sick) from today's timesheet, with a manual override (People) and Dashboard counts;
   - Move Days: a worked day with 2+ WBS (e.g. `1001, 1002`, or a second dispatch the same day) counts the `MOVE` allowance automatically (own symbol `MV` and rate in Settings);
   - TBM / toolbox meetings per job with 5 editable templates, attendees and a printable sign-off sheet;
   - daily / executive report (copy, print, WhatsApp to management);
   - vacation schedule import (Employee ID, From, To, Type, Country; Excel dates understood).
5. ✅ **Service tickets and polish** (step-5 PR, 149 tests passing):
   - Import / Export → Service ticket: read a PDF's text (pdf.js) or a scan / photo (OCR, tesseract.js, English + Arabic);
   - fields filled: ticket no., date (several formats, Arabic digits), WBS → rig and client, sizes, crew by employee ID, joints, hours, amount. Found fields are marked, and all can be edited;
   - save: adds to the planned job with the same WBS, or creates a Completed job. The ticket file goes to the job thread, and the crew's days go to the timesheet with a chosen code (move days merge the WBS);
   - libraries load on demand from a pinned CDN version and run only if their SHA-384 matches, so nothing is added to the file and nothing loads unless a ticket is read;
   - polish: styled crew pick lists (Dispatch, TBM, tickets), a timing-safe sync test, screenshots in both languages (`ops/docs/screenshots/`), a README guide, and a no-horizontal-scroll check on phone and desktop.
6. ✅ **Smart ops** (step-6 PR, 160 tests passing). Step 5 was merged first, so this PR is based on `main`.
   - **Alerts:** rigs due or overdue, missing timesheet days with one-tap fill, and crew near or past the end of their rotation. They appear in a 🔔 count in the top bar, on the Dashboard and on the Smart ops page.
   - **Crew planning:** ready field crew ranked per waiting rig. The order is longest rest first, then a fair share of field days, then rig and size experience, and positions are spread across the crew. Each person's reasons are shown. Booked or sick people are left out. "Dispatch this crew" and "Suggest crew" fill the Dispatch form.
   - **Smart fill-in:** the WBS list in the timesheet editor and the range form is ranked per person and day, from open jobs, yesterday, their own history, jobs and tickets. On an empty day a chip offers the usual code, WBS and rig.
   - **AI assistant:** writes the daily report and answers questions. It is off until the user adds their own Anthropic API key. The key is kept on the device only: it is not synced or exported. Requests go straight to api.anthropic.com. The context sent is built locally and shown to the user first, with an option to hide names. With no key nothing is sent, and a test checks this.
   - **Smart rules** in Settings set the thresholds.

### 11.5 Fully general app (no company built in)

- A new company starts with **no clients, contracts, sites, allowance codes or combinations**. The Dashboard and Jobs pages show a *Set up your company* guide; *New job* points to Settings until a client and a site exist. Settings → Codes & symbols has **Add allowance** (and delete).
- Kept built in, because they are generic: the statuses `P AL SL OFF AB UL` (symbols renamable), the automatic move day `MV`, the import aliases `A = AB` and `V = AL`, roles, pipe sizes, TBM templates, period types.
- Demo data and tests use fictional names only (*Client A/B/C*, *Employee 1…14*, WBS `1001–1003`, codes `B` / `F` / `BF`).
- Data already saved on a device or in the cloud is not changed: `migrate()` only fills missing fields and never replaces a company's lists or rewrites entries.

The remaining §10 questions (2–5) still apply; the defaults in this plan are used unless you say otherwise.
