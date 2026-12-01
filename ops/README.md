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
| Technicians · نسخة الفنيين | any employee (e.g. `E1001 · Khalid Al-Qahtani`) | `0000` |

**Seed data.** The app ships with realistic demo data, generated relative to today's date:
- company *Aboyonis TRS*,
- clients **NESR / SAPESCO / GID**,
- **Rig 101 / 205 / 310** and **Dammam Base**,
- 14 employees (Field / Workshop / Office, Direct / Consultant),
- 8 jobs with WBS codes,
- two 16th–15th cycles of timesheets including AL/UL in- and outside-country, SL, AB and allowances,
- a locked previous period,
- WhatsApp numbers.

**Make it yours.** Go to **Settings → Company & brand**. Set the names in Arabic and English, the tagline, the logo (upload, URL or pasted SVG, with a monogram fallback) and the colours. Edit the lists, codes, periods and users there too, then press **Save**. **Settings → Company profiles** keeps several companies, each with its own data.

## What's inside

| Management (`#/m/…`) | Technicians (`#/t/…`) |
|---|---|
| **Dashboard:** active jobs, POB today (Rig · Dammam, In / Outside-Country), AL / UL In/Out, attendance, utilization, completion, NPT %, joints/hr, revenue; breakdowns by client, site, size, crew; POB trend | **My Job:** active WBS brief, sizes, dates, crew with tap-to-call, equipment checklist, safety callout |
| **WBS & Jobs:** status board, schedule strip by site with crew-conflict check, job editor with auto WBS code (`{CLIENT}-{CONTRACT}-{SITE}-{SEQ:000}`) | **Check-in:** one tap for `P` `AL` `SL` `OFF` `AB` `UL`, In/Out-Country + site, allowances `JPFS` `30` `FA` (eligibility enforced), today and the last N days |
| **POB:** per day, per site, per group, leave split | **History:** own calendar plus totals, the same maths as the management Summary |
| **Timesheet:** day-by-day grid with sticky ID and Name columns, filters, ID/name search, popover editor, Shift-click range fill, keyboard codes (P · L · S · O · B · U), period lock | **Report:** WhatsApp to management (daily status · delay/NPT · support/equipment/leave request) |
| **Summary:** per-employee totals (codes, AL/UL In/Out, worked/paid/unpaid/blank, allowances, attendance %) plus POB by day | |
| **WhatsApp hub:** per-job crew number or group link; dispatch / reminder / safety-alert templates; editable preview; `wa.me` or copy | |
| **Import / Export:** employees · timesheet (matrix or long) · combined · summary · jobs as CSV (UTF-8 BOM) or Excel `.xls`; JSON snapshot; import with preview; sync settings | |
| **Settings:** company profiles, branding, lists, codes, allowance rules, periods per employment type (Consultant = 16th–15th, Direct = monthly), users, management WhatsApp number | |

**Shared to both views:**
- AR/EN and dark/light toggles,
- print/PDF with branded header and footer,
- a share button that copies a summary and opens WhatsApp,
- live updates between open windows (BroadcastChannel and `storage` events).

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

**Allowances** are counted only on eligible days:
- `JPFS`: `P` + Field role.
- `30`: `P`.
- `FA`: `P` at a site of kind Rig.

Ineligible allowance flags are reported, not counted. The rate and the maximum per period are optional.

**Attendance rate** = worked ÷ (worked + absent). Leave, OFF and blank days are excluded; blank days are flagged separately.

**Pay periods:**
- 16th–15th crosses month and year boundaries, including February in leap years.
- 1–15 / 16–end.
- Monthly, weekly or daily.
- Custom.

## Sync (`/api/sync`, webhook, Power Automate, SharePoint)

**Settings → Import/Export → Sync** (admin only). When sync is enabled:
- Each change is queued in an outbox.
- The queue is sent every 30 s, after an edit, when you press *Sync now*, or when the device comes back online.
- Failed sends retry with backoff from 5 s up to 5 min.

The request body:

```json
POST <url>   Authorization: Bearer <token>
{ "app": "ops", "schema": 1, "target": "rest|webhook|powerautomate|sharepoint",
  "companyId": "co_demo", "company": "Aboyonis TRS", "deviceId": "dev_…", "since": "<lastSync>", "sentAt": "…",
  "actions": [ { "id": "act_…", "type": "ts/set", "payload": { "emp": "emp_E1001", "date": "2026-12-01", "entry": { "c": "P", "site": "st_rig101", "b": ["JPFS","FA"] } }, "at": "…", "by": "…", "deviceId": "…" } ] }
```

The reply is `{ "actions": [...], "serverTime": "…" }`. Actions from other devices are merged last-writer-wins, and locked periods always win. Action types:

```
emp/save  emp/delete  job/save  job/delete  ts/set  ts/bulk  lock/add  lock/remove  import/apply  company/save
```

**SharePoint.** Use a Power Automate flow: *When an HTTP request is received* → *Apply to each* `actions` → *Create or update item* in a SharePoint list keyed on `emp + date`, or on job `id`. Respond with `{ "actions": [] }`, or with the rows changed since `since` so devices pull each other's edits.

> ⚠️ Without an endpoint, data is shared **on this device** and through snapshot files. The management/technician split is a workflow guard in the browser, not a security boundary: real enforcement belongs on the server that receives the sync batches. The bearer token is never put into exports or snapshots.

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
npm run test:ops     # build + 52 unit tests (core maths, IO, WhatsApp, store, sync) + 16 browser tests (Playwright/Chromium)
```

The unit tests load the exact `<script id="ops-core">` block from the built `ops.html`, so they test the shipped code. The browser tests need Playwright with Chromium (`npm i -D playwright && npx playwright install chromium` if it isn't already installed).

| File | Purpose |
|---|---|
| `ops.html` | The app (built, self-contained) |
| `src/core.js` | Pure logic: i18n, model, periods, timesheet / POB / KPI maths, auth, store, sync, CSV / XLS / JSON IO, WhatsApp templates, branding, seed |
| `src/ui.js` | Views, routing, events |
| `src/styles.css` | Design tokens and components (DESIGN_SYSTEM.md) |
| `manifest.webmanifest`, `sw.js`, `icon.svg` | PWA (used over http/https only) |
| `tests/` | `core.test.mjs`, `e2e.test.mjs` |
