# Integrated Operations Management System — Implementation Plan

**Deliverable:** `ops/ops.html` is a single-file, white-label, bilingual (Arabic RTL / English LTR) operations system. It needs no build step and runs:

- in any modern browser,
- as an installable PWA (`ops/manifest.webmanifest` + `ops/sw.js`),
- inside a Windows desktop shell through **WebView2**.

**Status:** plan for approval. No application code is written yet.

---

## 0. Scope and relationship to the existing app

| | Existing `src/` app (TRS Field Ops) | New `ops/ops.html` (this plan) |
|---|---|---|
| Stack | React + TypeScript + Vite build | One HTML file, vanilla JS (ES2020), inline CSS and JS |
| Storage | IndexedDB | `localStorage` + JSON/Excel snapshot + optional sync endpoint |
| Focus | Rigs, jobs, workshop, HSE, equipment | Management vs. Technicians views, WBS, POB, timesheets with pay and allowance codes, sharing and sync |
| Deployment | Capacitor / PWA | Open the file, PWA, or WebView2 (no server needed) |

The two apps live side by side; nothing in `src/` changes. `ops.html` is built standalone so it can be:
- emailed,
- dropped on SharePoint,
- opened from a USB stick,
- embedded in WebView2 with no Node or npm on the target machine.

**Why one file:** the user asked for `ops.html`. WebView2 and SharePoint hosting are simplest with a single self-contained asset. It also avoids any build step in the deployment chain. The internal code is still split into clearly separated modules (section 3), so it stays testable and maintainable.

---

## 1. Skill 1 — Writing Plans (this document)

Workflow gates:

1. **Plan** (`IMPLEMENTATION_PLAN.md`) and **design system** (`DESIGN_SYSTEM.md`), then **approval**. ← we are here
2. **Tests first (TDD):** write the failing test suite from section 9.
3. **Core engine:** pure logic module (state, reducer, calculations, import/export) until the unit tests pass.
4. **UI shell:** branding, i18n and RTL, the two views, then the end-to-end tests.
5. **Polish:** print/PDF, Canva-grade report templates, accessibility pass, visual review screenshots.
6. **QA sign-off:** full suite green, manual checklist (section 10), commit, PR.

---

## 2. White-label branding architecture (`هوية أي شركة واللوجو`)

### 2.1 Company profile model

```js
CompanyProfile = {
  id: 'co_…',
  name: { en: 'Acme Energy Services', ar: 'أكمي لخدمات الطاقة' },
  tagline: { en: 'Tubular Running Services', ar: 'خدمات تنزيل الأنابيب' },
  logo: {
    kind: 'upload' | 'url' | 'svg' | 'monogram',
    src: 'data:image/png;base64,…' | 'https://…' | '<svg…>',   // svg is sanitized
  },
  colors: { primary: '#1F3A5F', accent: '#F59E0B' },   // reset → default slate/amber
  lists: {
    clients:        [{ id, code, name: {en, ar}, contracts: [{ id, code, name }] }],
    sites:          [{ id, code, name: {en, ar}, country: 'SA', kind: 'Rig'|'Yard'|'Office'|'Site' }],
    roles:          ['Office', 'Workshop', 'Field'],
    employmentTypes:['Direct', 'Consultant'],
    attendanceCodes:[…section 6.1…],
    bonusCodes:     […section 6.2…],
    sizes:          ['2 3/8"', '2 7/8"', '3 1/2"', … '30"'],
    periods:        { type: 'semi-monthly-16-15' | 'daily' | 'weekly' | 'monthly' | 'custom', weekStart: 0..6, customFrom, customTo },
  },
  homeCountry: 'SA',          // used to classify In-Country vs Outside-Country
  locale: { defaultLang: 'ar' | 'en', dateFormat: 'dd/MM/yyyy', weekendDays: [5, 6] },
}
```

- **Multiple saved profiles.** `state.companies[]` holds several profiles and `state.activeCompanyId` selects one. A **profile switcher** in Settings changes the whole UI instantly. Each company keeps **its own data partition** (employees, jobs, timesheets) under its own key, so two companies never mix.
- **Logo input, three ways:**
  1. **Upload.** PNG, JPG or SVG goes through `FileReader`, then is downscaled on a canvas to at most 512 px and stored as a Data URL. SVG is kept as text after sanitizing.
  2. **Paste a URL.** The image is loaded with a timeout. If it fails, the monogram is used and a warning is shown. Note that an external URL may not print or work offline, so the UI offers *"Embed this logo"*, which fetches it into a Data URL when CORS allows.
  3. **Paste SVG markup.** It is sanitized: `<script>`, `on*=` attributes, `javascript:` URLs and `<foreignObject>` are stripped.
  4. **Monogram fallback.** The initials of the English name (or the first Arabic letters) are drawn on the primary colour as an SVG generated at runtime.
- **Colour safety.** Text colour on top of the brand colour is computed (white or near-black) by WCAG relative luminance. If the chosen primary or accent fails 3:1 against the surface, a contrast warning chip appears in Settings. Text tokens are never replaced by brand colours (section 2 of DESIGN_SYSTEM.md).

### 2.2 Universal brand propagation

One function owns all branding: `Brand.apply(profile)`. It does four things:

1. Sets CSS custom properties on `:root`: `--brand-primary`, `--brand-primary-ink`, `--brand-accent`, `--brand-accent-ink`, plus derived tints.
2. Re-renders every element marked `[data-brand="logo"]`, `[data-brand="name"]` and `[data-brand="tagline"]` from a single `brandMark()` renderer.
3. Updates `document.title`, `<meta name="theme-color">` and the favicon (a canvas-rendered icon).
4. Emits `brand:changed` so open report previews refresh.

Every place listed in the request uses those `data-brand` slots, so none can drift:
- top bar,
- sidebar header (both views),
- login and role header,
- summary cards,
- print header and footer,
- PDF and print export,
- the WhatsApp/clipboard summary header (text: company name),
- the Excel export title rows,
- the JSON snapshot metadata.

A test asserts that **every** slot updates after one profile change (section 9).

---

## 3. Application architecture (single file, modular)

```
ops.html
├─ <style>  design tokens → base → components → views → print
├─ <script id="ops-core">      pure logic, no DOM. Also loaded by Node tests.
│    I18N        dictionaries en/ar, t(key, vars), number/date formatters
│    Model       schema v1, factories, validators, migrations
│    Calc        timesheet math, POB, period ranges (16th–15th), KPIs
│    Store       state, reduce(state, action), persistence adapters, subscribe()
│    Sync        outbox queue, batch POST, retry/backoff, conflict merge
│    IO          CSV (UTF-8 BOM) / SpreadsheetML .xls / JSON snapshot; import parsers
│    Share       WhatsApp/clipboard text builders
├─ <script id="ops-ui">        DOM rendering, event delegation, router, views
└─ manifest + SW registration  (skipped automatically under file:// and WebView2 virtual host)
```

- **Source layout (as built).** Developers edit `ops/src/{shell.html, styles.css, core.js, ui.js}`. `npm run build:ops` inlines them into the single committed `ops/ops.html`. Deployment stays copy-one-file; the build step exists only for development.
- **Testability.** `ops-core` exposes `window.OpsCore` and also has a `module.exports` guard. The test runner extracts that script block from `ops.html` and runs it in Node, so the unit tests exercise the exact production code with no duplicated copy.
- **No framework.** A small `h()`/template-string renderer with keyed list updates, and event delegation on `[data-action]`. This keeps the file roughly 150–250 KB, opens instantly and has no CDN dependency at runtime.
- **External assets:** only Google Fonts (optional, section 3 of DESIGN_SYSTEM.md). If fonts are offline, system fallbacks apply and the layout does not change.
- **Routing.** Hash router: `#/m/dashboard`, `#/m/wbs`, `#/m/timesheet`, `#/m/summary`, `#/m/people`, `#/m/io`, `#/m/settings`, `#/t/home`, `#/t/checkin`, `#/t/brief`, `#/t/history`.

---

## 4. Dual versions inside one system

### 4.1 Role entry and permissions

The start screen is a branded role picker with two large cards: **Management / الإدارة** and **Technicians / الفنيون**.

| Capability | Management | Technician |
|---|---|---|
| See all employees, all sites | ✅ | ❌ (own record, own crew list) |
| Create/edit WBS jobs, assignments | ✅ | ❌ |
| Edit any timesheet cell, lock periods | ✅ | ❌ |
| Daily check-in for self | ✅ (on behalf of anyone) | ✅ own, today and the previous 2 days (configurable) |
| Edit a check-in after the period is locked | ❌ (unlock first) | ❌ |
| Branding, lists, sync settings | ✅ (`admin` sub-role) | ❌ |
| Import/export employees and timesheets | ✅ | Export own summary only |
| Share (WhatsApp/copy/print) | ✅ | ✅ (own data) |

- **Management sub-roles:** `admin` (everything), `supervisor` (operations and timesheets, no branding or sync), `viewer` (read-only plus export).
- **Management entry:** a PIN per management user. **Technician entry:** pick your name or employee ID from a searchable list, plus an optional 4-digit PIN set by management.
- ⚠️ **Honest boundary.** In a file that runs in the browser, role separation is a *workflow* guard, not a security boundary. Anyone with the file and DevTools can read `localStorage`. Real enforcement comes from the sync endpoint (section 5.4), which must check the role on every batch. The UI shows this note in the Sync settings.

### 4.2 Management version (`نسخة الإدارة`)

1. **Dashboard / KPIs**
   - Cards:
     - active jobs,
     - POB today (total and per site),
     - **AL and UL split into In-Country and Outside-Country**,
     - attendance rate,
     - utilization,
     - completion,
     - NPT hours and NPT %.
   - Breakdowns by client, by site or rig, by size, and by crew. These use sorted bar lists, the single-hue rule from DESIGN_SYSTEM.md, and a table view for each chart.
   - Period selector: today, the current pay period (default 16th–15th), month, or custom.
2. **WBS and job scheduling board**
   - Jobs follow the hierarchy **Client → Contract → Site/Rig → Job → Task**.
   - The WBS code is generated from a configurable pattern, default `{CLIENT}-{CONTRACT}-{SITE}-{SEQ:000}`. It can be edited and must be unique.
   - Each job holds: sizes (one or more), planned and actual start and end, status (`Planned`, `Mobilizing`, `In Progress`, `Standby`, `Completed`, `Cancelled`), crew assignment (employee + role + dates), equipment and resources checklist, notes, safety notes, revenue, hours, joints, and NPT hours and category.
   - Two views:
     - **Board view:** columns by status, with drag or "move to" for keyboard and touch.
     - **Schedule view:** a Gantt-style strip by site per day across the period. Assignment conflicts (one person on two sites on the same day) are flagged.
3. **Timesheet and attendance matrix**
   - Rows are employees. The **Name and Employee ID columns are sticky** (they stick to the inline-start side, so on the right in RTL). Columns are the days of the selected period, and the **header row is sticky**.
   - Each cell holds: attendance code + location (In-Country / Outside-Country / site) + bonus codes, shown as a code chip plus small allowance dots.
   - Editing:
     - click or tap opens a popover;
     - keyboard: arrows to move, type `P`, `A`… to set, `Del` to clear;
     - multi-select a range, then "fill" for bulk fill.
   - Filters: role, employment type, site, client/contract, period, and a text search.
   - **Lock period** freezes edits and stamps who locked it and when.
   - **Summary tab:** per-employee totals (section 6.3) and per-site POB by day, with totals rows.
4. **People.** Employee register with fields:
   - ID, name (en/ar),
   - role, employment type, home site, client/contract,
   - nationality, mobile, PIN,
   - active flag.
5. **Import / Export and Sync** (section 7 and section 5.4).
6. **Settings:** company profiles and branding, lists, period rules, management users, sync endpoint.

### 4.3 Technicians version (`نسخة الفنيين`)

Field-first, built for phones and tablets:
- 56 px touch targets,
- a bottom tab bar (Home, Check-in, Brief, History),
- the company logo always visible in the header,
- AR/EN and dark/light toggles in the header.

1. **Home / active assignment card**
   - Shows: WBS/job code, site or rig, client, sizes and specs, dates, crew list with roles and tap-to-call, and the equipment checklist (tickable, saved locally).
   - Operational and safety notes are shown in a highlighted callout.
2. **Fast daily check-in**
   - One tap on a big code button: `P`, `AL`, `SL`, `OFF`, `AB` (and `UL` if enabled).
   - A segmented control for location: `In-Country` / `Outside-Country` / pick a site. It defaults to the assignment's site.
   - Toggle chips for bonus codes `JPFS`, `30`, `FA`. Only the codes allowed for the chosen attendance code and the employee's eligibility are enabled (section 6.2).
   - **Instant save** to the local store and the sync queue, with a visible state: ✓ Saved · ⏳ Queued · ☁️ Synced · ⚠️ Failed (retry).
3. **History:** own calendar for the current period with totals, matching the Summary tab maths exactly (same `Calc` functions).
4. **Instant field sharing:** one tap on **WhatsApp** (`https://wa.me/?text=` via `encodeURIComponent`) or **Copy**. The text template:
   ```
   🏢 {Company name}
   👷 {Name} ({ID}) — {Role}
   📍 {Site} · {In/Out country}
   🗓 {Date}: {Code} {Bonus codes}
   🔧 Job {WBS} · {Client} · {Sizes}
   📊 Period {from}–{to}: P {n} · AL {n} · SL {n} · OFF {n} · AB {n}
   ```
   The template is bilingual and follows the active language. Arabic text is RTL-safe: Unicode isolate marks (U+2068/U+2069) wrap IDs and numbers.

---

## 5. Shared state, sharing and sync (`المشاركة والمزامنة`)

### 5.1 Store

- **One store**, shared by both views: `Store.dispatch(action)` calls the pure `reduce(state, action)`, then persists, then notifies subscribers.
- **Actions are serializable**: `{ id, type, payload, at, by, deviceId }`. Every mutation goes through an action. This gives an audit log (the last 1,000 entries) and a sync outbox for free.
- **Records** carry `id`, `updatedAt` and `updatedBy`. Deletes are tombstones (`deleted: true`), so sync can propagate them.

### 5.2 Persistence

- Key `ops:v1:global` holds the profiles list, the active profile and UI prefs. Key `ops:v1:co:{companyId}` holds that company's data.
- **Size guard:** logos are capped at about 200 KB after downscaling. Usage is shown in Settings, and `QuotaExceededError` gets a clear message plus an "export snapshot" prompt. `localStorage` is about 5 MB in browsers; under WebView2 it is the same Chromium limit.
- **Schema version** with a `migrate(vN → vN+1)` chain, so old snapshots always import.

### 5.3 Live updates between views and tabs

- **Same device, several tabs or windows:** the `storage` event plus `BroadcastChannel('ops')` mean a technician check-in in one tab appears in the Management matrix in another within about 100 ms.
- **Same tab:** switching role re-renders from the same store instantly.

### 5.4 Cross-device sync (optional)

Settings → Sync offers these targets:
- **Generic REST** `/api/sync`: `POST { companyId, deviceId, since, actions[] }` → `{ actions[], serverTime }`.
- **Webhook / Power Automate HTTP trigger:** POST the same batch. SharePoint List upsert is handled on the Power Automate side, and the plan ships a sample flow description in the README.
- **Auth:** a bearer token kept in `localStorage` (shown masked). It never goes into exports or snapshots.

How the queue works:
- **Outbox queue:** batches of up to 200 actions, sent every 30 s or on demand. Retries back off exponentially (5 s → 5 min). Sending pauses while `navigator.onLine` is false.
- **Conflict rule:** last-writer-wins per record by `updatedAt`, with a server timestamp when one is available. **Locked periods win over everything**: a late edit into a locked period is rejected and shown in a "conflicts" list for management to resolve.

⚠️ **Honest boundary.** Without an endpoint, "shared live state" means *the same device* (and any device you move a snapshot to). Truly live sync across phones needs the endpoint. The UI says this plainly instead of implying cloud sync that isn't configured.

### 5.4.1 As built: Supabase target

The `supabase` sync target is implemented. It uses:
- Supabase Auth accounts per user;
- the Edge Functions `ops-sync` and `ops-admin`;
- an append-only `ops_actions` log with a server cursor (`seq`, with inserts serialised per company);
- a snapshot for new devices;
- server-side role and lock checks (`supabase/functions/_shared/sync-logic.js`).

Setup and deployment are described in `ops/README.md`.

### 5.5 Sharing tools

These are available in both views:
- **WhatsApp**
- **Copy summary**
- **Print / PDF:** browser print with print CSS; in WebView2, `window.print()` opens the system dialog, including "Save as PDF".
- **Snapshot export/import:** a JSON file with metadata `{ app: 'ops', schema: 1, company: {name, logo}, exportedAt, exportedBy }`. Import offers **Replace** or **Merge** (merge uses the same conflict rule as sync).

---

## 6. WBS, POB and timesheet specification (the maths)

### 6.1 Attendance codes (one per employee per day)

| Code | Meaning (EN / AR) | Worked day? | Paid? | Counts in POB? | Location relevant? |
|---|---|---|---|---|---|
| `P` | Present / حاضر | ✅ | ✅ | ✅ at its site | site |
| `AL` | Annual leave / إجازة سنوية | ❌ | ✅ | ❌ | **In-Country / Outside-Country** |
| `SL` | Sick leave / إجازة مرضية | ❌ | ✅ | ❌ | — |
| `OFF` | Day off / راحة | ❌ | ✅ (rotation) | ❌ | — |
| `AB` | Absent / غياب | ❌ | ❌ | ❌ | — |
| `UL` | Unpaid leave / إجازة بدون راتب | ❌ | ❌ | ❌ | **In-Country / Outside-Country** |

`UL` is in the list because the request names *AL/UL in-country vs outside-country tracking*. Codes are configurable: label, colour token, and the flags `worked`, `paid`, `pob` and `trackCountry`. The defaults are the table above.

### 6.2 Bonus / allowance codes (zero or more per day)

| Code | Default label (editable) | Default eligibility |
|---|---|---|
| `JPFS` | Job performance / field service bonus | requires `P`; role = Field |
| `30` | "30" allowance | requires `P` |
| `FA` | Field allowance | requires `P`; site kind = Rig/Site |

Each bonus code is configurable:
- `{ code, label{en,ar}, requires: ['P'], roles: [...], unit: 'day', rate, currency, maxPerPeriod? }`
- Totals are **counts of days** and optionally **amount = days × rate**.

> ❓ I don't know your exact business meaning of `JPFS`, `30` and `FA`. The labels and rules above are placeholders and fully editable. See question 3 at the end.

### 6.3 Period totals (per employee, for the selected period)

```
days[c]            = count of days with attendance code c            (c ∈ P, AL, SL, OFF, AB, UL)
worked             = Σ days[c] for c.worked                          (= P)
paidDays           = Σ days[c] for c.paid                            (P + AL + SL + OFF)
unpaidDays         = Σ days[c] for !c.paid                           (AB + UL)
recorded           = Σ days[c]
blank              = periodDays − recorded                           (flagged; never counted as AB silently)
AL_in, AL_out      = AL days split by location country == homeCountry
UL_in, UL_out      = same for UL
bonus[b]           = count of days carrying bonus b (only if eligible on that day; ineligible flags → validation error, not counted)
bonusAmount[b]     = bonus[b] × rate[b]  (capped by maxPerPeriod)
attendanceRate     = worked / (worked + AB)                      (leave, OFF and blank days excluded; ÷0 → null, shown "—")
```

### 6.4 POB (persons on board)

```
POB(site, date)      = #employees with code P (pob-flag) at site on date
POB(date)            = Σ_site POB(site, date)
POB_inCountry(date)  = POB counted at sites where site.country == homeCountry
Leave_in/out(date)   = #employees on AL / UL by country flag
Period POB (avg/peak)= mean and max of POB(date) over the period
```

### 6.5 Pay periods

| Type | Rule |
|---|---|
| `daily` | the day itself |
| `weekly` | 7 days from `weekStart` (default Sunday for KSA) |
| `semi-monthly-16-15` | **16th of month M to 15th of month M+1**, inclusive. It crosses month and year boundaries; Feb and leap years are handled by real date maths |
| `semi-monthly-1-15` | 1–15 and 16–end of month |
| `monthly` | 1st to the last day |
| `custom` | any from/to |

Dates are stored as `YYYY-MM-DD` strings and calculated in UTC, so there are no daylight-saving or time-zone off-by-one errors.

### 6.6 KPIs

- **Utilization:** `P-days on jobs / P-days` (P-days on jobs are P-days assigned to an active job).
- **Completion:** `completed jobs / (completed + in progress)`.
- **NPT %:** `NPT hrs / job hrs`.
- **Joints/hr:** `joints / (job hrs − NPT hrs)`.

These match the existing Excel dashboard formulas.

---

## 7. Import / Export

| What | Formats | Notes |
|---|---|---|
| Employees | CSV, Excel (.xls), JSON | Separate file or combined |
| Timesheets | CSV (long: one row per employee per day), **matrix CSV/Excel** (one row per employee, one column per day), JSON | Matrix cell = `P`, `AL@OUT`, `P+JPFS+FA`, etc. |
| Summary | CSV / Excel / print | Same numbers as on screen |
| Jobs/WBS | CSV / Excel / JSON | |
| Snapshot | JSON | Everything for one company, including the logo |

- **UTF-8 BOM** (`﻿`) is prepended to every CSV, so Excel on Windows shows Arabic correctly. The separator is `,` and the line ending is `\r\n`. Quoting follows RFC 4180.
- **Formula-injection guard:** a cell starting with `=`, `+`, `-` or `@` is prefixed with `'` on export (CSV injection protection).
- **Excel without a library:** the export is **SpreadsheetML 2003 XML (.xls)**. It opens natively in Excel, keeps UTF-8 Arabic, and allows a branded title row, column widths, frozen panes, and a text format for IDs. A true `.xlsx` would need SheetJS (about 900 KB) inlined. I recommend skipping that unless you need it (question 2).
- **Import:**
  - CSV with or without a BOM, `,` or `;` separators, Arabic headers accepted (header aliases dictionary: `الاسم`, `رقم الموظف`, …), and the matrix or long layout detected automatically;
  - JSON snapshot;
  - `.xls` SpreadsheetML (re-importing our own export).
- Import has a **preview and validation step**. It lists rows that will be added, updated or rejected (unknown code, bad date, duplicate ID) before anything is written.

---

## 8. Five skills mapped to deliverables

| Skill | Where it shows up |
|---|---|
| 1. Writing Plans | This file; gates in section 1; each feature has an acceptance test ID |
| 2. UI/UX Pro | `DESIGN_SYSTEM.md`: tokens, type, RTL, contrast, component specs |
| 3. Frontend Design | Responsive layouts, sticky grid, micro-interactions, print/PDF/Excel |
| 4. Canva Design | Report templates, cover band, KPI card rhythm, badge system, branded print header/footer |
| 5. TDD | Section 9 suite written **before** features; red → green → refactor; CI command `npm run test:ops` |

---

## 9. Test plan (written first)

**Runner:**
- `node:test` for unit tests, running the core extracted from `ops.html`.
- **Playwright** (pre-installed Chromium) for end-to-end tests against `file://…/ops.html` and an `http://` origin (PWA path).
- Command: `npm run test:ops`.

| ID | Area | Assertions |
|---|---|---|
| **B1** | Branding | Setting a name, logo (Data URL) and colours updates **every** `[data-brand]` slot in the Management top bar, sidebar, Technician header, role picker, summary cards and the print header/footer (checked with `page.emulateMedia({media:'print'})`), plus `document.title` and the theme colour |
| B2 | Branding | URL logo failure → monogram fallback; malicious SVG (`<script>`, `onload`) is sanitized |
| B3 | Branding | Switching profile A → B swaps branding **and** data partition; A's employees are not visible in B |
| B4 | Branding | Reset colours restores the default slate/amber; a contrast warning appears for a low-contrast primary |
| B5 | Branding | Exported CSV/XLS/JSON carry the company name in their title or metadata; the WhatsApp text starts with the company name |
| **R1** | Roles | A technician cannot reach `#/m/*` routes (redirect) and sees only their own record and crew |
| R2 | Roles | A technician cannot edit a locked period or dates beyond the allowed window; a manager can edit, then lock, after which edits are rejected |
| R3 | Roles | A `viewer` sub-role has no edit controls; `supervisor` has no Branding/Sync tabs |
| **S1** | Shared state | Technician check-in → Management matrix cell and POB card update in the same tab without a reload |
| S2 | Shared state | Two browser pages (same origin): a check-in on page 1 appears on page 2 via BroadcastChannel/storage |
| S3 | Sync | Outbox batches actions; a mocked `/api/sync` gets the correct payload; offline → queued → online → flushed; a 500 response → backoff; a locked-period conflict is surfaced |
| S4 | Snapshot | Export → reset → import gives a deep-equal state; Merge keeps the newer `updatedAt` |
| **M1** | Math | Period totals for a fixture month: `P, AL, SL, OFF, AB, UL`, worked, paid, unpaid, blank, attendanceRate |
| M2 | Math | AL/UL in-country vs outside-country split |
| M3 | Math | Bonus counts `JPFS`, `30`, `FA` with eligibility (bonus on an `AL` day → validation error, not counted), rates, caps |
| M4 | Math | POB per site per day, In-Country POB, average and peak |
| M5 | Math | Period ranges: 16→15 across Dec→Jan and Jan→Feb (leap and non-leap), weekly with weekStart, monthly, custom |
| M6 | Math | KPIs equal the Excel dashboard formulas on the imported sample |
| M7 | Math | Summary tab numbers == Technician history numbers == exported CSV numbers (single source of truth) |
| **X1** | Export | CSV starts with a BOM, Arabic round-trips byte-exactly, quoting/newlines/commas inside fields, formula-injection prefix |
| X2 | Export | SpreadsheetML is well-formed XML (parsed with DOMParser), has a branded title row, and IDs are typed as text |
| X3 | Import | Arabic headers, `;` separator, matrix and long layouts, validation preview rejects bad rows |
| X4 | Export | JSON snapshot schema/migration: a v1 fixture imports after future schema bumps |
| **U1** | i18n | AR ↔ EN toggle flips `dir`, all visible strings change (no missing keys: dictionary parity test), and sticky columns stick on the correct side in RTL |
| U2 | a11y | Axe-style checks: labels on inputs, focus visible, contrast of tokens ≥ 4.5:1 for text in both themes |
| U3 | Responsive | 375 px phone: no horizontal page scroll, touch targets ≥ 44 px (56 px in the Technician view) |
| U4 | Print | Print media: navigation hidden, branded header/footer present, matrix fits landscape with repeated header rows |
| P1 | PWA | Manifest valid, the service worker caches `ops.html`, and the app opens offline over `http://` |

---

## 10. QA checklist (manual, before sign-off)

- [ ] WebView2: open `ops.html` through a `SetVirtualHostNameToFolderMapping` host. Check that `localStorage` persists between launches, print works, and file download works.
- [ ] Excel (Windows): the CSV and .xls exports open with correct Arabic, frozen header, and IDs not converted to numbers.
- [ ] WhatsApp share on Android, iOS and desktop.
- [ ] Phone in a glove and in sunlight: check-in reachable in 2 taps, light theme legible.
- [ ] Print the Summary tab and a 31-day matrix to PDF (A4 landscape) and check pagination.

## 11. Risks and decisions

| Risk | Mitigation |
|---|---|
| `localStorage` ~5 MB cap | Logo downscaling, usage meter, archive old periods to a snapshot. If needed later, move to an IndexedDB adapter behind the same Store API |
| Client-side roles are not security | Stated in the UI; the endpoint enforces roles |
| External logo URL CORS / offline | "Embed" converts it to a Data URL; monogram fallback |
| Fonts offline (WebView2 without internet) | System font stacks keep the same metrics class; optionally inline subsetted WOFF2 (adds about 150 KB) |
| Real .xlsx needed | Optional inlined SheetJS (question 2) |

## 12. Questions before I write code

1. **Placement.** Is `ops/ops.html` next to the existing React app OK, or should it **replace** the React app as the main product?
2. **Excel format.** Is SpreadsheetML `.xls` (no dependency, opens in Excel) fine, or do you need true `.xlsx`, which adds about 900 KB to the file?
3. **Bonus codes.** What exactly are `JPFS`, `30` and `FA`, and the eligibility rules? For example: does `FA` require `P` at a rig? Is `30` a rate or a 30-day rotation marker? Is there a daily amount and currency?
4. **UL.** Should `UL` (unpaid leave) be a full attendance code as planned? And is "In-Country / Outside-Country" decided by the site's country versus the company's home country, or chosen manually each day? I planned both: it defaults from the site and can be overridden.
5. **Sync target.** Is there a real endpoint already (SharePoint List via Power Automate, or a custom `/api/sync`)? If so, I'll shape the payload to it; otherwise I'll ship the generic contract plus a mock for tests.
6. **Default language.** Arabic or English on first launch?
