# Integrated Operations Management System — Design System

The visual rules for `ops.html`. The whole system is driven by CSS custom properties, so any company's brand drops in without touching component CSS.

**Status:** for approval, together with `IMPLEMENTATION_PLAN.md`.

**Contrast checks:**
- Every colour pair in this file was checked with the WCAG contrast formula. Ratios are noted next to each token.
- The attendance-code colours were also run through a colour-vision-deficiency palette validator. The results, and the design response to them, are in section 2.4.

---

## 1. Principles

1. **The brand is a layer, not the foundation.** The company's colours go on the accents: top bar band, primary buttons, active navigation, focus ring, logo plate, and report cover band. Surfaces and text always come from the neutral system, so *any* brand colour stays legible.
2. **Industrial calm.** The look is dense but quiet: neutral surfaces, one strong brand accent, status colours only where they carry meaning, and tabular numbers everywhere.
3. **Field-first.** The Technicians view is designed for gloves, sunlight and one hand. Management is designed for a 1366–1920 px desktop and a 10" tablet.
4. **Bidirectional by construction.** Only *logical* CSS properties are used (`margin-inline-start`, `inset-inline-end`, `border-inline-start`, `text-align: start`). Switching to RTL never needs a second stylesheet.
5. **Every screen is a report.** Printed and exported output carries the same logo, name, colours and rhythm as the screen (section 8).

---

## 2. Tokens

### 2.1 Brand tokens (set at runtime by `Brand.apply()`)

```css
:root {
  /* Raw brand input (defaults = slate / amber) */
  --brand-primary: #334155;          /* slate-700 */
  --brand-accent:  #F59E0B;          /* amber-500 */

  /* Derived by JS so any colour works */
  --brand-primary-ink: #FFFFFF;      /* text on primary: auto white/ink by luminance — 10.35:1 default */
  --brand-accent-ink:  #111827;      /* text on accent — 8.26:1 default */
  --brand-primary-soft: color-mix(in srgb, var(--brand-primary) 12%, var(--surface-card));
  --brand-accent-soft:  color-mix(in srgb, var(--brand-accent) 16%, var(--surface-card));
  --brand-primary-on-surface: var(--brand-primary); /* JS lightens in dark mode if < 3:1 vs surface */
  --focus-ring: var(--brand-accent);
}
```

**Derivation rules in `Brand.apply`:**

| Token | Rule |
|---|---|
| `*-ink` | `#FFFFFF` if contrast(white, colour) ≥ 4.5, else `#111827` |
| `--brand-primary-on-surface` | In dark theme, if primary vs `--surface-card` < 3:1, step lightness up in OKLCH until it reaches 3:1. Used for active nav text, links and chart bars |
| Warning | If either brand colour can't reach 3:1 against both surfaces even after stepping, Settings shows a ⚠️ "low contrast" chip. The UI still works because text never uses brand colours directly |

### 2.2 Neutral surfaces and text

| Token | Light | Dark | Use |
|---|---|---|---|
| `--surface-bg` | `#F3F5F8` | `#0E1116` | App background |
| `--surface-card` | `#FFFFFF` | `#161B22` | Cards, tables, sheets |
| `--surface-raised` | `#F8FAFC` | `#1E252E` | Sticky headers, popovers, hover rows |
| `--surface-sunken` | `#E9EDF2` | `#0A0D12` | Inputs on cards, matrix weekend columns |
| `--border` | `#D9DFE7` | `#2A3340` | Hairlines (1 px) |
| `--border-strong` | `#B8C2CF` | `#3A4656` | Input borders, sticky column divider |
| `--text-primary` | `#111827` (17.7:1 on card) | `#E6EBF1` (14.4:1) | Body, values |
| `--text-secondary` | `#3F4A5A` (9.0:1) | `#AAB4C0` (8.2:1) | Labels, table headers |
| `--text-muted` | `#5B6676` (5.3:1 on bg) | `#8C97A5` (6.4:1 on bg) | Hints, timestamps |

Theme switching:
- `[data-theme="light"|"dark"]` on `<html>` wins.
- With no explicit choice, `prefers-color-scheme` decides.
- Both scopes are declared so a manual toggle beats the OS setting either way.

### 2.3 Status palette (state only, never used as series colours)

Always shown with an icon and a label, never colour alone.

| Token | Light fg / bg | Dark fg / bg | Icon |
|---|---|---|---|
| `--good` | `#0B6B3A` / `#E3F4EA` | `#5FD39B` / `#123524` | ✓ |
| `--warn` | `#8A5300` / `#FFF1D6` | `#F3C062` / `#3A2C10` | ⚠ |
| `--bad` | `#B3261E` / `#FDE7E5` | `#FF8A80` / `#3D1716` | ⛔ |
| `--info` | `#1857A4` / `#E3EEFB` | `#8AB8FF` / `#15294A` | ⓘ |
| `--sync-queued` | uses `--warn` | | ⏳ |
| `--sync-ok` | uses `--good` | | ☁ |

### 2.4 Attendance and bonus code chips

The codes are the most-read element in the system, so each one has a fixed look. Colour is the **third** cue. The code letters come first, and each code family has its own chip shape:

| Code | Family | Chip style | Light | Dark | Text contrast |
|---|---|---|---|---|---|
| `P` | Worked | **solid** fill | `#008300`, white text | `#0C8A0C`, white | 4.95 / 4.51 |
| `AL` | Paid leave | **soft** fill + 1.5 px border | `#F6C453` fill, ink text | `#C98500` border, `#3A2C10` fill, `#F3C062` text | 10.9 / ≥7 |
| `SL` | Paid leave | **soft** fill + 1.5 px border | `#F2A7C3` fill, ink text | `#D55181` border, tinted fill | 9.4 / ≥7 |
| `OFF` | Rotation | **neutral outline** | `#E5E7EB` fill, `#4B5563` text | `#2A3340` fill, `#AAB4C0` text | 6.1 / 8.2 |
| `AB` | Unpaid | **solid** + ✕ corner notch | `#C9302C`, white | `#E66767`, ink | 5.3 / ≥5 |
| `UL` | Unpaid | **dashed outline** | `#6250D6` text + dashed border | `#9085E9` | 5.8 / 5.5 |
| In / Out country | Modifier | small superscript tag `IN` / `OUT` + 🏠 / ✈ glyph on AL/UL chips | text tokens | | |
| Allowances (e.g. `B`, `F`) | Bonus | **pill dots** under the code chip (`•B •F`); in lists, a small rounded tag with brand-accent border | `--brand-accent` border, text tokens | | |

**Palette validator results** (stated honestly):
- Six codes in arbitrary neighbour order cannot all clear the colour-vision-deficiency (CVD) separation floor.
  - All-pairs result: light mode has a normal-vision floor failure (red ↔ magenta, ΔE 13.2), and AL/SL fills sit below 3:1 against the surface.
  - Dark mode has CVD failures (amber ↔ green).
- **Design response:**
  1. The code text is always visible.
  2. The families have distinct shapes (solid / soft / outline / dashed / notch).
  3. The legend is always present above the matrix.
  4. There is a "Print-safe" toggle that switches chips to monochrome with hatching (`P` solid, leave diagonal hatch, unpaid cross-hatch), which is also what `@media print` and `forced-colors` use.

  So the codes never rely on colour alone, which is the condition that makes this palette acceptable.

### 2.5 Charts (dashboard breakdowns)

- Single-series bars use `--brand-primary-on-surface`.
- Multi-series charts use the validated categorical order: blue `#2a78d6` / `#3987e5`, orange `#eb6834` / `#d95926`, aqua `#1baf7a` / `#199e70`, then group the rest as "Other" (only the first 3 slots validate all-pairs).
- Every chart:
  - has a title,
  - has a legend if it shows 2+ series,
  - shows direct value labels on bars,
  - has a hover/focus tooltip,
  - has a "Table" toggle.
- One axis only. Never dual-axis.

### 2.6 Space, radius, elevation, motion

```css
--space-1: 4px;  --space-2: 8px;  --space-3: 12px; --space-4: 16px;
--space-5: 20px; --space-6: 24px; --space-8: 32px; --space-10: 40px;
--radius-sm: 6px;  --radius-md: 10px; --radius-lg: 14px; --radius-pill: 999px;
--shadow-1: 0 1px 2px rgb(16 24 40 / .06), 0 1px 3px rgb(16 24 40 / .08);
--shadow-2: 0 8px 24px rgb(16 24 40 / .14);
--shadow-pop: 0 20px 48px rgb(0 0 0 / .28);
--ease-out: cubic-bezier(.2, .8, .2, 1);
--dur-1: 120ms; --dur-2: 200ms; --dur-3: 320ms;
```

- An 8-pt rhythm, with 4 px used for tight inner spacing.
- Card padding: 16 px on mobile, 20 px on desktop.
- Grid gutters: 16 px on mobile, 24 px on desktop.
- `prefers-reduced-motion: reduce` sets all durations to 0 ms and disables the press-scale effect.

---

## 3. Typography

| Role | Arabic (`:lang(ar)`) | Latin | Fallback stack |
|---|---|---|---|
| UI / body | **Cairo** (400/600/700) | **Inter** (400/500/600/700) | `system-ui, "Segoe UI", "Noto Sans Arabic", Tahoma, sans-serif` |
| Arabic long text / reports | **IBM Plex Sans Arabic** (400/600) | Inter | same |
| Numbers, IDs, codes, WBS | **JetBrains Mono** (500) with `font-variant-numeric: tabular-nums` | | `ui-monospace, "Cascadia Mono", Consolas, monospace` |

**Font loading:**
- One Google Fonts request with `display=swap`, preconnected.
- If offline (WebView2 kiosk), the fallback stacks keep layout widths close.
- Numbers always use tabular figures so matrix columns don't jitter.

**Type scale** (rem at a 16 px root; the Arabic line height is +0.1):

| Token | Size / line | Weight | Use |
|---|---|---|---|
| `--fs-display` | 2.0 / 1.15 | 700 | Report cover title, KPI hero |
| `--fs-h1` | 1.5 / 1.25 | 700 | Page title |
| `--fs-h2` | 1.125 / 1.3 | 600 | Card title |
| `--fs-body` | 0.9375 / 1.5 | 400 | Body (15 px) |
| `--fs-small` | 0.8125 / 1.4 | 500 | Labels, table cells in dense mode |
| `--fs-micro` | 0.6875 / 1.2 | 600, caps 0.04em (Latin only) | Matrix day headers, badges |
| `--fs-kpi` | 1.75 / 1.1 | 700 mono | KPI values |

- Arabic never gets `text-transform` or `letter-spacing`. Caps styling is wrapped in `:lang(en)`.
- Mixed content (an English WBS code inside an Arabic sentence) is wrapped in `<bdi>`, so the order never scrambles.

---

## 4. RTL / LTR

- The toggle sets `<html lang dir>` at the same moment, re-renders the strings, and saves the choice. It is instant, with no reload.
- Logical properties are used everywhere. Directional icons (back arrows, chevrons) use `transform: scaleX(-1)` under `[dir=rtl]`. Icons that must not flip (play ▶, clocks, logos) are marked `.no-flip`.
- **Sticky columns:** `position: sticky; inset-inline-start: 0` keeps Name/ID on the reading-start side. That is the left in English and the right in Arabic. A test covers this.
- Digits use Latin digits by default in both languages, so numbers line up in tables and exports stay machine-readable. Settings has an "Arabic-Indic digits for display" option (exports always use Latin).
- Dates use `Intl.DateTimeFormat` with `ar-SA-u-ca-gregory` or `en-GB`. The Gregorian calendar is forced so pay periods line up.

---

## 5. Layout and responsive rules

| Breakpoint | Management | Technicians |
|---|---|---|
| ≥ 1280 px | Sidebar 248 px + content up to 1440 px; KPI grid 4–6 columns | Centered 560 px column (looks like a phone on desktop) |
| 900–1279 px | Collapsible sidebar (icons, 72 px); KPI grid 3 columns | Same |
| 600–899 px (tablet) | Top bar + drawer; KPI grid 2 columns; matrix scrolls horizontally with sticky columns | 2-column check-in grid |
| < 600 px (phone) | Top bar + bottom tab bar (5 items); cards stack; tables become card lists except the matrix | Bottom tab bar; code buttons in a 3×2 grid at 72 px high |

- No horizontal *page* scroll at any width. Only the matrix and wide tables scroll inside their own container, which has edge-fade shadows to signal more content.
- Touch targets: at least 44 px in Management, 56 px in Technicians (check-in buttons 72 px).
- Safe-area insets are respected (`env(safe-area-inset-*)`) for the PWA on notched phones.

---

## 6. Components

**App shell**
- Top bar (56 px), set in `--surface-card` with a 3 px `--brand-primary` band on top. It shows: logo plate (32 px), company name, role badge (Management / Technician), and a sync-status pill. It also holds the AR/EN, theme, and Share menu controls.
- Sidebar (Management):
  - starts with a brand header: a 40 px logo plus the name and tagline;
  - navigation items 40 px high;
  - the active item gets a `--brand-primary-soft` fill and a 3 px `border-inline-start` in `--brand-primary`.

**Logo plate.** The logo sits on a small rounded plate in `--surface-card` with a 1 px border, so a white or transparent logo never disappears on either theme. The monogram fallback is the company initials, set in Inter or Cairo 700 on `--brand-primary`.

**Buttons** (all at least 40 px high, 10 px radius):

| Variant | Look |
|---|---|
| Primary | `--brand-primary` background + `--brand-primary-ink` text |
| Accent | used for the single most important field action (Check-in) |
| Secondary | outline |
| Ghost | no border |
| Danger | text and border in `--bad` |

States:
- hover: background raised by about 6% lightness,
- `:active`: `transform: scale(.98)` for 120 ms (the tactile press),
- focus: a 2 px `--focus-ring` with a 2 px offset,
- loading: an inline spinner with the label kept.

**KPI card ("Canva" card):**
- `--surface-card`, `--radius-lg`, `--shadow-1`, 20 px padding.
- Contents: micro-caps label, mono value in `--fs-kpi`, a hint line, and an optional delta chip (▲ ▼ with `--good` / `--bad` + text).
- A 4 px brand-accent tick sits at the inline-start of the label.

**Badge / chip:**
- 22 px high, pill-shaped, `--fs-micro` text.
- Variants: neutral, status, code (section 2.4), and bonus pill.

**Matrix (timesheet grid):**
- Cells are 34 px wide and 36 px high (40 px on touch devices).
- The header and the first two columns (Name, ID) are sticky. The ID column has a `--border-strong` divider and a soft shadow while scrolled.
- Weekends use `--surface-sunken`. Today gets a 2 px `--brand-accent` column outline.
- Locked periods: a 🔒 banner, and cells at 60% opacity with a not-allowed cursor.
- Selected range: `--brand-primary-soft` fill and a 1.5 px `--brand-primary` outline.
- Edit popover: a code button grid, a location segmented control, bonus toggles, a note field and a Save button. Keyboard shortcuts are shown inline.

**Check-in (Technicians):**
- A 3×2 grid of code buttons, each 72 px high, showing the code (24 px mono, bold) and the label beneath.
- The selected button gets a solid style plus a ✓ badge.
- A save tick animates for 200 ms, and a toast confirms "Saved · queued for sync".

**Assignment brief card:**
- A cover band in `--brand-primary` with the WBS code in mono, `--brand-primary-ink` text.
- Below it, a definition list (site, client, sizes, dates), crew avatars with tap-to-call, and an equipment checklist.
- A safety callout: `--warn` background with ⚠ and the safety notes.

**Toast:** appears at the bottom-center on mobile and the bottom inline-end on desktop. It stays for 3 s; errors stay until dismissed.

**Empty states:** an illustration-free line icon (inline SVG), one sentence, and a primary action.

**Forms:** labels always visible above the field (no floating labels), an error message under the field with ⛔, and required fields marked with `*` plus an `aria-required` attribute.

---

## 7. Micro-interactions

| Interaction | Effect | Duration |
|---|---|---|
| Button press | scale .98 | 120 ms |
| Card hover (pointer only) | lift by `--shadow-2`, translateY(-1px) | 200 ms |
| Check-in save | ✓ draws in (stroke-dashoffset) + light haptic `navigator.vibrate(15)` where available | 200 ms |
| Sync pill | ⏳ gentle pulse while queued → ☁ crossfade on success | 320 ms |
| Matrix cell set | background flash with the code colour at 20% → settle | 320 ms |
| Language / theme switch | 150 ms crossfade of `body` opacity (skipped under reduced motion) | 150 ms |
| Route change | content fades and rises 4 px | 200 ms |

---

## 8. Reports, print, PDF and export ("Canva-grade")

### 8.1 Report template (used for Print/PDF of the Dashboard, Summary, Matrix and Job brief)

```
┌─────────────────────────────────────────────────────────────┐
│ ▓▓▓ brand-primary cover band (12 mm)                         │
│ [LOGO]  Company Name (EN) · اسم الشركة (AR)                  │
│         Report title · Period 16 Nov 2026 – 15 Dec 2026      │
│         Filters: Site=RIG-03 · Client=… · Generated by/at     │
├─────────────────────────────────────────────────────────────┤
│ KPI strip: 4–6 cards, same visual as on screen               │
│ Content (table / matrix / charts)                            │
├─────────────────────────────────────────────────────────────┤
│ footer: logo mini · company · "Page X of Y" · confidential   │
└─────────────────────────────────────────────────────────────┘
```

### 8.2 `@media print` rules

- `@page { size: A4 landscape; margin: 12mm 10mm 14mm; }`. The matrix and summary use landscape, the job brief uses portrait (selected through a named page).
- Hidden in print: navigation, toolbar, buttons, toasts and the sync pill (`.no-print`). A print-only header and footer (`.print-only`) use the same `[data-brand]` slots, so the logo and name are always the current company's.
- `print-color-adjust: exact` keeps the cover band and chips. Print always uses the **light** tokens and the **print-safe chip patterns** (section 2.4).
- Tables:
  - `thead { display: table-header-group }` repeats the headers on every page,
  - `tr { break-inside: avoid }`,
  - sticky positioning is removed,
  - a 31-day matrix fits A4 landscape at 7.5 pt mono with the Name/ID columns at 38 mm.
- Page numbering: native "Page X of Y" in the browser print footer is not reliable. The report shows a generated "Printed at …" line instead, and WebView2 users get Chromium's own header/footer option.

### 8.3 Exports carry the brand too

| Export | Branding |
|---|---|
| Excel (.xls SpreadsheetML) | Row 1: company name (bold, brand-primary fill, ink text); row 2: report title + period; row 3: blank; then a header row (bold, sunken fill, frozen pane), ID columns typed as text, code cells shaded with chip colours. Logos can't be embedded without .xlsx, so the name and colour carry the brand |
| CSV | Optional preamble lines `# Company: …`, `# Period: …` (toggle; off by default for clean machine import). UTF-8 BOM always |
| JSON snapshot | `meta.company { name, colors, logo }` |
| WhatsApp / clipboard text | First line `🏢 Company name`, then compact lines (plan section 4.3) |

---

## 9. Accessibility

- Text contrast is ≥ 4.5:1 for every text token in both themes (ratios above). Large text and UI parts are ≥ 3:1.
- Focus is always visible (`:focus-visible` ring). Logical tab order. The matrix supports arrow keys with `aria-rowindex`/`aria-colindex` and `role="grid"`.
- Every icon button has an `aria-label` in the active language. Live regions announce "Saved", "Synced" and import results.
- `forced-colors: active` switches chips to system colours with the pattern fallbacks.
- Hit targets follow section 5. The layout survives 200% zoom without overlap.

---

## 10. Design QA checklist

- [ ] Brand swap with 4 test brands (default slate/amber, very light yellow, very dark navy, saturated red): legible text everywhere, logo plate visible in both themes.
- [ ] Arabic and English screenshots of every view at 375 / 768 / 1366 / 1920 px.
- [ ] Print preview for the Summary, the 31-day matrix and the job brief in both languages.
- [ ] Excel open test: Arabic text, frozen header, IDs kept as text, title row branded.
- [ ] Reduced motion, forced colours, 200% zoom.
