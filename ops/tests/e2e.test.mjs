// End-to-end tests (Playwright + node:test) against the built single file ops/ops.html.
// Run: npm run test:ops   (builds ops/ops.html, then runs all ops tests; Chromium via Playwright)
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { OPS_HTML } from './load-core.mjs';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const OPS_DIR = path.dirname(OPS_HTML);
const PNG_1PX = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

let browser, server, base;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml' };

before(async () => {
  server = http.createServer((req, res) => {
    const p = path.join(OPS_DIR, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!p.startsWith(OPS_DIR) || !existsSync(p)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' });
    res.end(readFileSync(p));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}/ops.html`;
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.close(); });

async function open(ctxOpts = {}, url = base) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, acceptDownloads: true, ...ctxOpts });
  await ctx.addInitScript(() => { window.__opened = []; window.open = (u) => { window.__opened.push(String(u)); return null; }; });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/favicon|ERR_|net::/.test(m.text()) && errors.push(m.text()));
  await page.goto(url);
  return { ctx, page, errors };
}
async function loginMgmt(page, pin = '1234', user = 'u_admin') {
  await page.click('[data-testid=role-mgmt]');
  await page.selectOption('#login-user', user);
  await page.fill('#login-pin', pin);
  await page.click('[data-action=login-mgmt]');
  await page.waitForSelector('.app[data-view=mgmt]');
}
// technician app sign-in: language (first time) → find yourself → 4-digit PIN on the numpad
async function loginTech(page, empNo = 'E1003', pin = '0000', langPick = 'ar') {
  await page.click('[data-testid=role-tech]');
  if (await page.$('[data-testid=f-lang]')) await page.click(`[data-action=f-pick-lang][data-lang=${langPick}]`);
  if (await page.$('[data-testid=f-install]')) await page.click('[data-testid=f-install-ok]');
  await page.fill('#f-q', empNo);
  await page.click(`[data-f-emp=emp_${empNo}]`);
  if (await page.$('[data-testid=f-pin]')) for (const d of pin) await page.click(`.f-key[data-key="${d}"]`);
  await page.waitForSelector('.app[data-view=tech]');
}
const go = (page, hash) => page.evaluate((h) => { location.hash = h; }, hash).then(() => page.waitForTimeout(150));
const today = (page) => page.evaluate(() => OpsCore.D.today());
// The demo seed closes (locks) the previous pay period. Tests that write fixed or recent past dates lift that lock first,
// so they pass on any day of the month (e.g. on the 1st or 16th, when "yesterday" is in the closed period).
const unlockAll = (page) => page.evaluate(() => { for (const l of [...window.__ops.store.data().locks]) window.__ops.store.dispatch({ type: 'lock/remove', payload: { from: l.from, to: l.to } }, { role: 'mgmt', level: 'admin' }); });

describe('Seed & smoke', () => {
  test('opens with realistic seed data and no errors (http and file://)', async () => {
    const { ctx, page, errors } = await open();
    await loginMgmt(page);
    const active = Number(await page.textContent('[data-kpi=activeJobs] .kpi-value'));
    assert.ok(active >= 3, `active jobs ${active}`);
    assert.ok(Number(await page.textContent('[data-kpi=pob] .kpi-value')) > 0);
    await ctx.close();
    const f = await open({}, `file://${OPS_HTML}`);
    await f.page.waitForSelector('[data-testid=role-mgmt]');
    assert.deepEqual(f.errors, []);
    await f.ctx.close();
    assert.deepEqual(errors, []);
  });
});

describe('White-label branding (B1–B5)', () => {
  test('one profile change updates logo, name and colors everywhere incl. print & both views', async () => {
    const { ctx, page, errors } = await open();
    await loginMgmt(page);
    await go(page, '#/m/settings');
    await page.fill('#co-name-en', 'Delta Drilling Services');
    await page.fill('#co-name-ar', 'دلتا لخدمات الحفر');
    await page.fill('#co-primary', '#7A1F3D');
    await page.fill('#co-accent', '#14B8A6');
    await page.setInputFiles('#co-logo-file', { name: 'logo.png', mimeType: 'image/png', buffer: PNG_1PX });
    await page.waitForFunction(() => document.querySelector('#co-logo-preview')?.src.startsWith('data:image/png'));
    await page.click('[data-action=save-company]');
    await page.waitForTimeout(200);
    const slots = await page.$$eval('[data-brand=name]', (els) => els.map((e) => [e.closest('[data-slot]')?.dataset.slot, e.textContent.trim()]));
    const where = new Set(slots.map((s) => s[0]));
    for (const s of ['topbar', 'sidebar', 'print-header', 'print-footer']) assert.ok(where.has(s), `name slot ${s}`);
    for (const [slot, text] of slots) assert.ok(/دلتا لخدمات الحفر|Delta Drilling Services/.test(text), `${slot}: ${text}`);
    const logos = await page.$$eval('[data-brand=logo]', (els) => els.map((e) => e.getAttribute('src')));
    assert.ok(logos.length >= 4 && logos.every((s) => s.startsWith('data:image/png')), 'all logos updated');
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--brand-primary').trim().toUpperCase()), '#7A1F3D');
    assert.match(await page.title(), /دلتا|Delta/);
    assert.equal(await page.getAttribute('meta[name=theme-color]', 'content'), '#7A1F3D');
    // print: header/footer visible, nav hidden
    await go(page, '#/m/summary');
    await page.emulateMedia({ media: 'print' });
    assert.ok(await page.isVisible('.print-header [data-brand=logo]'));
    assert.match(await page.textContent('.print-header'), /دلتا|Delta/);
    assert.ok(await page.isVisible('.print-footer'));
    assert.equal(await page.isVisible('.sidebar'), false);
    assert.equal(await page.isVisible('.topbar'), false);
    await page.emulateMedia({ media: 'screen' });
    // technician view gets the same brand
    await page.click('[data-action=logout]');
    assert.match(await page.textContent('.role-brand'), /دلتا|Delta/);
    await loginTech(page);
    assert.match(await page.textContent('.field-top [data-brand=name]'), /دلتا|Delta/);
    assert.ok((await page.getAttribute('.field-top [data-brand=logo]', 'src')).startsWith('data:image/png'));
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  test('broken logo URL falls back to monogram; pasted SVG is sanitized; reset colors', async () => {
    const { ctx, page } = await open();
    await loginMgmt(page);
    await go(page, '#/m/settings');
    await page.fill('#co-logo-url', 'http://127.0.0.1:1/missing.png');
    await page.click('[data-action=logo-url]');
    await page.waitForFunction(() => document.querySelector('.topbar [data-brand=logo]').src.startsWith('data:image/svg'), null, { timeout: 8000 });
    await page.fill('#co-logo-svg', '<svg xmlns="http://www.w3.org/2000/svg" onload="window.__pwned=1"><script>window.__pwned=2</script><rect width="10" height="10"/></svg>');
    await page.click('[data-action=logo-svg]');
    await page.click('[data-action=save-company]');
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => window.__pwned), undefined);
    const src = await page.getAttribute('.topbar [data-brand=logo]', 'src');
    assert.ok(src.startsWith('data:image/svg') && !decodeURIComponent(src).includes('script'));
    await page.fill('#co-primary', '#FFFF99');
    await page.dispatchEvent('#co-primary', 'input');
    assert.ok(await page.isVisible('[data-testid=contrast-warning]'));
    await page.click('[data-action=reset-colors]');
    assert.equal((await page.inputValue('#co-primary')).toUpperCase(), '#334155');
    await ctx.close();
  });

  test('exports carry the company brand (CSV / XLS / JSON)', async () => {
    const { ctx, page } = await open();
    await loginMgmt(page);
    await go(page, '#/m/io');
    const grab = async (sel) => { const [d] = await Promise.all([page.waitForEvent('download'), page.click(sel)]); return { name: d.suggestedFilename(), text: readFileSync(await d.path(), 'utf8') }; };
    const xls = await grab('[data-export="summary:xls"]');
    assert.match(xls.name, /\.xls$/);
    assert.ok(xls.text.includes('Aboyonis TRS') && xls.text.includes('أبويونس'));
    const json = await grab('[data-export="snapshot:json"]');
    const snap = JSON.parse(json.text);
    assert.equal(snap.meta.company.name.en, 'Aboyonis TRS');
    assert.ok(snap.meta.company.logo);
    const csv = await grab('[data-export="employees:csv"]');
    assert.equal(csv.text.charCodeAt(0), 0xfeff);
    assert.ok(csv.text.includes('محمد أبويونس'));
    await ctx.close();
  });
});

describe('Roles & shared state (R1, S1, S2)', () => {
  test('technician cannot reach management routes', async () => {
    const { ctx, page } = await open();
    await loginTech(page);
    await go(page, '#/m/timesheet');
    assert.match(page.url(), /#\/t\//);
    assert.equal(await page.$('table.matrix'), null);
    await ctx.close();
  });

  test('viewer is read-only (no edit controls)', async () => {
    const { ctx, page } = await open();
    await loginMgmt(page, '3333', 'u_view');
    await go(page, '#/m/wbs');
    assert.equal(await page.$('[data-action=job-new]'), null);
    await go(page, '#/m/settings');
    assert.equal(await page.$('[data-action=save-company]'), null);
    await ctx.close();
  });

  test('technician presses Start on his job: the day shows in the management matrix (same tab)', async () => {
    const { ctx, page } = await open();
    await loginTech(page, 'E1001');
    const d = await today(page);
    await page.evaluate(([x]) => window.__ops.store.dispatch({ type: 'ts/set', payload: { emp: 'emp_E1001', date: x, entry: null } }, { role: 'mgmt', level: 'admin' }), [d]);
    await go(page, '#/t/job');
    await page.click('[data-testid=f-start]');
    await page.waitForSelector('[data-testid=f-done]');
    await go(page, '#/t/help');
    await page.click('[data-testid=f-logout]');
    await loginMgmt(page);
    await go(page, '#/m/timesheet');
    const cell = await page.textContent(`td[data-emp="emp_E1001"][data-date="${d}"]`);
    assert.match(cell.trim(), /^(P|BF|B|F)/, 'present (company code)');
    const en = await page.evaluate(([x]) => window.__ops.store.data().ts.emp_E1001[x], [d]);
    assert.match(en.start, /^\d\d:\d\d$/);
    assert.equal(en.wbs, 'CLA-C01-RIG101-001', 'the job is recorded with the day');
    await ctx.close();
  });

  test('two windows stay in sync live (BroadcastChannel / storage)', async () => {
    const { ctx, page: mgmt } = await open();
    await loginMgmt(mgmt);
    await go(mgmt, '#/m/timesheet');
    const tech = await ctx.newPage();
    await tech.goto(base);
    await loginTech(tech, 'E1004');
    await go(tech, '#/t/job');
    await tech.click('[data-testid=f-start]');
    const d = await today(mgmt);
    await mgmt.waitForFunction(([d]) => !!window.__ops.store.data().ts.emp_E1004?.[d]?.start, [d], { timeout: 5000 });
    await mgmt.waitForFunction(([d]) => /BF|P/.test(document.querySelector(`td[data-emp="emp_E1004"][data-date="${d}"]`)?.textContent || ''), [d], { timeout: 5000 });
    await ctx.close();
  });
});

describe('Timesheet grid, summary & import (M7, X1, X3)', () => {
  test('manager edits a cell, summary and technician history agree', async () => {
    const { ctx, page } = await open();
    await loginMgmt(page);
    await go(page, '#/m/timesheet');
    const d = await today(page);
    await page.click(`td[data-emp="emp_E1007"][data-date="${d}"]`);
    await page.click('.cell-editor [data-set-code=AL]');
    await page.click('.cell-editor [data-set-cty=OUT]');
    await page.click('.cell-editor [data-action=cell-save]');
    assert.match(await page.textContent(`td[data-emp="emp_E1007"][data-date="${d}"]`), /AL/);
    await page.fill('#ts-search', 'E1007');
    assert.equal(await page.$$eval('table.matrix tbody tr[data-emp]', (r) => r.length), 1);
    await go(page, '#/m/summary');
    await page.fill('#ts-search', 'E1007');
    const alOut = await page.textContent('tr[data-emp="emp_E1007"] [data-col="AL_OUT"]');
    const p = await page.textContent('tr[data-emp="emp_E1007"] [data-col="P"]');
    await page.click('[data-action=logout]');
    assert.ok(Number(alOut) >= 1 && Number(p) >= 0);
    await loginTech(page, 'E1007');
    await go(page, '#/t/days');
    assert.match(await page.getAttribute(`[data-day="${d}"]`, 'class'), /k-leave/);
    assert.match(await page.textContent(`[data-day="${d}"]`), /AL/);
    assert.ok(Number(await page.textContent('[data-testid=f-totals] [data-total=leave] b')) >= 1);
    await ctx.close();
  });

  test('sticky Name/ID columns stay on the reading-start side in RTL and LTR', async () => {
    const { ctx, page } = await open();
    await loginMgmt(page);
    await go(page, '#/m/timesheet');
    const side = () => page.evaluate(() => {
      const wrap = document.querySelector('.matrix-wrap').getBoundingClientRect();
      const c = document.querySelector('table.matrix tbody td.sticky-1').getBoundingClientRect();
      return { left: Math.abs(c.left - wrap.left) < 4, right: Math.abs(c.right - wrap.right) < 4 };
    });
    assert.equal(await page.getAttribute('html', 'dir'), 'rtl');
    await page.evaluate(() => { const w = document.querySelector('.matrix-wrap'); w.scrollLeft = -400; });
    assert.equal((await side()).right, true);
    await page.click('[data-action=toggle-lang]');
    assert.equal(await page.getAttribute('html', 'dir'), 'ltr');
    await page.evaluate(() => { document.querySelector('.matrix-wrap').scrollLeft = 400; });
    assert.equal((await side()).left, true);
    await ctx.close();
  });

  test('CSV timesheet import (Arabic headers, UTF-8 BOM) updates the grid', async () => {
    const { ctx, page } = await open();
    await loginMgmt(page);
    await go(page, '#/m/io');
    const d = await today(page);
    const csv = `﻿رقم الموظف,التاريخ,الرمز,الدولة,البدلات\r\nE1009,${d},UL,OUT,\r\n`;
    await page.setInputFiles('#import-file', { name: 'ts.csv', mimeType: 'text/csv', buffer: Buffer.from(csv, 'utf8') });
    await page.selectOption('#import-kind', 'timesheet');
    await page.click('[data-action=import-preview]');
    await page.waitForSelector('[data-testid=import-preview]');
    await page.click('[data-action=import-apply]');
    await go(page, '#/m/timesheet');
    assert.match(await page.textContent(`td[data-emp="emp_E1009"][data-date="${d}"]`), /UL/);
    await ctx.close();
  });
});

describe('Per-company code symbols (UI)', () => {
  test('renaming the bonus/food symbols in Settings changes the matrix, legend and CSV export', async () => {
    const { ctx, page, errors } = await open();
    await loginMgmt(page);
    await go(page, '#/m/settings');
    await page.fill('[data-bonusf="0:symbol"]', 'R');
    await page.fill('[data-bonusf="1:symbol"]', 'M');
    await page.fill('[data-combof="0:symbol"]', 'RM');
    await page.fill('[data-combof="1:symbol"]', 'R');
    await page.fill('[data-combof="2:symbol"]', 'M');
    await page.click('[data-action=save-company]');
    await page.waitForTimeout(200);
    await go(page, '#/m/timesheet');
    const d = await today(page);
    const cell = (await page.textContent(`td[data-emp="emp_E1001"][data-date="${d}"]`)).trim();
    assert.equal(cell, 'RM', 'P + bonus + food shows the company symbol');
    assert.match(await page.textContent('.legend'), /RM/);
    await go(page, '#/m/io');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-export="timesheet:csv"]')]);
    const csv = readFileSync(await dl.path(), 'utf8');
    assert.ok(csv.includes(',RM') && !csv.includes(',BF,'));
    assert.deepEqual(errors, []);
    await ctx.close();
  });
});

describe('Step 2 — Field-Time-Sheet features (UI)', () => {
  const cellText = (page, emp, d) => page.textContent(`td[data-emp="${emp}"][data-date="${d}"]`).then((t) => t.trim());
  test('dual-row matrix: WBS row editing, brush (set / cycle / clear)', async () => {
    const { ctx, page, errors } = await open();
    await loginMgmt(page);
    await go(page, '#/m/timesheet');
    const d = await today(page);
    // WBS row: opens the editor on the WBS field; WBS fills the rig from the registry
    await page.click(`td[data-wbs-emp="emp_E1007"][data-wbs-date="${d}"]`);
    await page.click('.cell-editor [data-set-code=P]');
    await page.fill('#ed-wbs', '1003');
    await page.click('.cell-editor [data-action=cell-save]');
    assert.equal((await page.textContent(`td[data-wbs-emp="emp_E1007"][data-wbs-date="${d}"]`)).trim(), '1003');
    assert.equal(await page.evaluate(([d]) => window.__ops.store.data().ts.emp_E1007[d].site, [d]), 'st_rig310');
    // brush: set a code directly, then cycle, then clear
    await page.selectOption('#ts-brush', 'AL');
    await page.click(`td[data-emp="emp_E1008"][data-date="${d}"]`);
    assert.match(await cellText(page, 'emp_E1008', d), /^AL/);
    assert.equal(await page.$('.cell-editor'), null, 'brush does not open the editor');
    await page.selectOption('#ts-brush', 'clear');
    await page.click(`td[data-emp="emp_E1008"][data-date="${d}"]`);
    assert.equal(await cellText(page, 'emp_E1008', d), '');
    await page.selectOption('#ts-brush', 'cycle');
    await page.click(`td[data-emp="emp_E1008"][data-date="${d}"]`);
    assert.equal(await cellText(page, 'emp_E1008', d), 'P', 'blank → first company code');
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  test('date-range form saves every day with code, WBS (→ rig), size and revenue; all-time period and WBS search', async () => {
    const { ctx, page } = await open();
    await loginMgmt(page);
    await go(page, '#/m/timesheet');
    const d = await today(page);
    const d1 = await page.evaluate(([d]) => OpsCore.D.add(d, 1), [d]);
    await page.selectOption('#rng-emp', 'emp_E1012');
    await page.fill('#rng-from', d);
    await page.fill('#rng-to', d1);
    await page.selectOption('#rng-code', 'BF');
    await page.fill('#rng-wbs', '1001');
    await page.selectOption('#rng-size', '9 5/8"');
    await page.fill('#rng-rev', '1500');
    await page.click('[data-action=range-save]');
    await page.waitForSelector('.toast');
    const saved = await page.evaluate(([d, d1]) => { const r = window.__ops.store.data().ts.emp_E1012; return [r[d], r[d1]]; }, [d, d1]);
    for (const e of saved) assert.deepEqual([e.c, e.b, e.wbs, e.site, e.size, e.revenue], ['P', ['BONUS', 'FOOD'], '1001', 'st_rig101', '9 5/8"', 1500]);
    assert.equal(await cellText(page, 'emp_E1012', d), 'BF');
    await page.selectOption('#ts-type', 'all');
    await page.fill('#ts-search', '1001');
    const rows = await page.$$eval('table.matrix tbody tr[data-emp]', (r) => r.map((x) => x.dataset.emp));
    assert.ok(rows.includes('emp_E1012') && !rows.includes('emp_E1010'), rows.join(','));
    await ctx.close();
  });

  test('dispatch: open a job for crew, push to timesheet, thread message with attachment (kept after reload), WhatsApp per crew', async () => {
    const { ctx, page, errors } = await open();
    await loginMgmt(page);
    await go(page, '#/m/wbs');
    await page.click('[data-action=wbs-view][data-v=dispatch]');
    const d = await today(page);
    await page.fill('#dp-wbs', '1002');
    await page.selectOption('#dp-size', '7"');
    await page.fill('#dp-schedule', `${d}T06:00`);
    await page.selectOption('#dp-code', 'B');
    await page.check('input[data-dp-crew="emp_E1007"]');
    await page.check('input[data-dp-crew="emp_E1009"]');
    await page.fill('#dp-note', 'Pre-job meeting 05:30');
    await page.click('[data-action=dispatch-open]');
    const card = await page.waitForSelector('.dispatch-card');
    const jobId = await card.getAttribute('data-job');
    assert.match(await card.textContent(), /1002/);
    assert.match(await card.textContent(), /Pre-job meeting/);
    await page.setInputFiles(`input[data-thread-files="${jobId}"]`, { name: 'permit.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 test') });
    await page.fill(`textarea[data-thread="${jobId}"]`, 'Permit attached');
    await page.click(`[data-action=thread-send][data-id="${jobId}"]`);
    await page.waitForFunction(() => document.querySelector('.dispatch-card')?.textContent.includes('permit.pdf'));
    await page.reload();
    await page.waitForSelector('.dispatch-card');
    await page.click('.dispatch-card [data-file]');
    await page.waitForFunction(() => window.__opened.some((u) => u.startsWith('blob:')));
    await page.click(`[data-action=dp-wa][data-emp="emp_E1007"]`);
    const wa = await page.evaluate(() => window.__opened.find((u) => u.includes('wa.me')));
    assert.ok(wa && decodeURIComponent(wa).includes('1002') && decodeURIComponent(wa).includes('E1007'));
    await go(page, '#/m/timesheet');
    assert.equal(await cellText(page, 'emp_E1007', d), 'B');
    assert.equal((await page.textContent(`td[data-wbs-emp="emp_E1009"][data-wbs-date="${d}"]`)).trim(), '1002');
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  test('rigs & WBS registry edits flow into WBS lookup; analytics by size / client / crew activity', async () => {
    const { ctx, page } = await open();
    await loginMgmt(page);
    await go(page, '#/m/wbs');
    await page.click('[data-action=wbs-view][data-v=rigs]');
    const i = await page.$$eval('input[data-rigf$=":wbs"]', (els) => els.findIndex((e) => e.closest('tr').querySelector('input[data-rigf$=":code"]').value === 'RIG205'));
    await page.fill(`input[data-rigf="${i}:wbs"]`, '1002, 4400');
    await page.click('[data-action=rigs-save]');
    await page.waitForTimeout(150);
    assert.equal(await page.evaluate(() => OpsCore.siteByWbs(window.__ops.store.co(), '4400')?.code), 'RIG205');
    await go(page, '#/m/analytics');
    assert.ok((await page.$$('[data-testid=an-size] tbody tr')).length >= 1);
    assert.ok((await page.$$('[data-testid=an-client] tbody tr')).length >= 1);
    const sel = await page.textContent('[data-testid=an-crew] tbody tr[data-emp="emp_E1001"] [data-col=selected]');
    await page.click('[data-action=an-code][data-code="P"]');
    const sel2 = await page.textContent('[data-testid=an-crew] tbody tr[data-emp="emp_E1010"] [data-col=selected]');
    assert.ok(Number(sel) > 0 && Number(sel2) >= 0);
    await ctx.close();
  });
});

describe('Step 3 — Excel workbook and Field-Time-Sheet import (UI)', () => {
  const C = (() => { const m = {}; new Function('window', 'module', readFileSync(OPS_HTML, 'utf8').match(/<script id="ops-core">([\s\S]*?)<\/script>/)[1] + '\nmodule.exports = OpsCore;')({}, m); return m.exports; })();
  test('exports the company timesheet workbook and summary as real .xlsx files', async () => {
    const { ctx, page, errors } = await open();
    await loginMgmt(page);
    await go(page, '#/m/io');
    const y = Number((await today(page)).slice(0, 4));
    await page.fill('#wb-year', String(y));
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-export="workbook:xlsx"]')]);
    assert.match(dl.suggestedFilename(), new RegExp(`_${y}_TimeSheet\\.xlsx$`));
    const [sheet] = await C.Xlsx.read(readFileSync(await dl.path()));
    assert.match(sheet.name, /TimeSheet/);
    assert.equal(sheet.rows[0][0], y);
    assert.equal(sheet.rows[2][0], 'ID Number');
    assert.equal(sheet.rows[3][0], 'E1001');
    assert.equal(sheet.rows[4][0], 'E1001', 'second row per employee carries the WBS');
    assert.ok(sheet.rows[3].slice(8).some((v) => v === 'BF' || v === 'B'), 'company codes in the day cells');
    const [dl2] = await Promise.all([page.waitForEvent('download'), page.click('[data-export="summary:xlsx"]')]);
    const sum = await C.Xlsx.read(readFileSync(await dl2.path()));
    assert.ok(sum.length >= 2 && sum[0].rows[2].includes('BF'));
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  test('imports a company workbook made in Excel (new employees, aliases, WBS → rig)', async () => {
    const { ctx, page } = await open();
    await loginMgmt(page);
    // the file spells P + bonus + food as XBF on one day: this company lists it as an alias
    await page.evaluate(() => { const s = window.__ops.store; const st = s.get(); const co = JSON.parse(JSON.stringify(st.companies[st.activeId])); co.lists.aliases.XBF = 'BF'; s.dispatch({ type: 'company/save', payload: co }, { role: 'mgmt', level: 'admin' }); });
    await go(page, '#/m/io');
    await page.selectOption('#import-kind', 'workbook');
    await page.setInputFiles('#import-file', path.join(path.dirname(new URL(import.meta.url).pathname), 'fixtures', 'company-timesheet.xlsx'));
    await page.click('[data-action=import-preview]');
    const pv = await page.waitForSelector('[data-testid=import-preview]');
    assert.match(await pv.textContent(), /TimeSheet/);
    await page.click('[data-action=import-apply]');
    const r = await page.evaluate(() => { const d = window.__ops.store.data(); const e = d.employees.find((x) => x.empNo === 'T200'); return { pos: e?.position, jan2: d.ts[e?.id]?.['2026-01-02'], jan1: d.ts[e?.id]?.['2026-01-01'] }; });
    assert.equal(r.pos, 'TONG Operator');
    assert.deepEqual(r.jan2.b, ['BONUS', 'FOOD']);
    assert.equal(r.jan1.wbs, '1001');
    await ctx.close();
  });

  test('imports the old Field-Time-Sheet data from this browser without creating its database when absent', async () => {
    const { ctx, page, errors } = await open();
    await loginMgmt(page);
    await go(page, '#/m/io');
    await page.click('[data-action=fts-local]');
    await page.waitForSelector('[data-testid=import-preview]');
    assert.equal(await page.evaluate(async () => (await indexedDB.databases()).some((d) => d.name === 'FieldTimeTRS_Enterprise_DB')), false);
    await page.evaluate(() => new Promise((res, rej) => {
      const r = indexedDB.open('FieldTimeTRS_Enterprise_DB', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('app_state');
      r.onsuccess = () => {
        const tx = r.result.transaction('app_state', 'readwrite'), os = tx.objectStore('app_state');
        os.put([{ id: '9100', name: 'Demo Tech', phone: '966512345678', position: 'Stabber', workSite: 'FIELD', contractType: 'CONSULTANT', rotation: '2/1' }], 'employees');
        os.put([{ id: 'x', empId: '9100', date: '2026-01-04', code: 'BF', wbs: '7777', size: '7', rig: 'HP-999 NEWCO' }], 'entries');
        os.put([{ id: 'JOB_1', wbs: '7777', client: 'NEWCO', size: '7', schedule: '2026-01-04 06:00', jobCode: 'B', crewIds: ['9100'], status: 'OPEN', messages: [{ text: 'Go', attachments: [] }] }], 'opsJobs');
        os.put([{ id: 'r9', name: 'HP-999', client: 'NEWCO', wbs: '7777' }], 'rigsList');
        tx.oncomplete = () => { r.result.close(); res(); }; tx.onerror = () => rej(tx.error);
      };
    }));
    await page.click('[data-action=fts-local]');
    await page.waitForSelector('[data-action=import-apply]:not([disabled])');
    await page.click('[data-action=import-apply]');
    await page.waitForTimeout(150);
    const r = await page.evaluate(() => {
      const d = window.__ops.store.data(), c = window.__ops.store.co(), e = d.employees.find((x) => x.empNo === '9100');
      return { type: e?.type, mobile: e?.mobile, entry: d.ts[e?.id]?.['2026-01-04'], site: OpsCore.siteByWbs(c, '7777')?.code, job: d.jobs.find((j) => j.wbs === '7777')?.thread?.[0]?.text };
    });
    assert.deepEqual([r.type, r.mobile, r.entry.b, r.site, r.job], ['Consultant', '966512345678', ['BONUS', 'FOOD'], 'HP-999', 'Go']);
    assert.deepEqual(errors, []);
    await ctx.close();
  });
});

describe('Step 4 — fleet, crew status, move days, TBM, daily report, vacation import (UI)', () => {
  test('fleet tracker: update a rig → overdue flag, dashboard attention list; sizes table', async () => {
    const { ctx, page, errors } = await open();
    await loginMgmt(page);
    await go(page, '#/m/wbs');
    await page.click('[data-action=wbs-view][data-v=fleet]');
    const d = await today(page);
    const past = await page.evaluate(([d]) => OpsCore.D.add(d, -2), [d]);
    await page.click('tr[data-fleet-site="st_rig101"] [data-action=fleet-edit]');
    await page.fill('#fl-area', 'North');
    await page.selectOption('#fl-size', '9 5/8"');
    await page.selectOption('#fl-nextSize', '7"');
    await page.fill('#fl-target', past);
    await page.click('[data-action=fleet-save]');
    assert.equal(await page.getAttribute('tr[data-fleet-site="st_rig101"] [data-flag]', 'data-flag'), 'OVERDUE');
    assert.match(await page.textContent('tr[data-fleet-site="st_rig101"]'), /North/);
    assert.ok((await page.$$('[data-testid=fleet-sizes] tbody tr')).length >= 2);
    await go(page, '#/m/dashboard');
    assert.match(await page.textContent('[data-testid=fleet-attention]'), /101/);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  test('crew status: automatic from today, manual override on People shows on the dashboard counts', async () => {
    const { ctx, page, errors } = await open();
    await loginMgmt(page);
    await go(page, '#/m/dashboard');
    const before = Number(await page.textContent('[data-testid=crew-counts] [data-cs=SICK] b'));
    await go(page, '#/m/people');
    await page.selectOption('select[data-crew-status="emp_E1003"]', 'SICK');
    await page.waitForTimeout(100);
    assert.match(await page.textContent('[data-cs-of="emp_E1003"]'), /✎/);
    assert.equal(await page.$('.modal'), null, 'changing status does not open the employee form');
    await go(page, '#/m/dashboard');
    assert.equal(Number(await page.textContent('[data-testid=crew-counts] [data-cs=SICK] b')), before + 1);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  test('move day: two WBS in one day mark the WBS cell and count the MOVE allowance', async () => {
    const { ctx, page } = await open();
    await loginMgmt(page);
    await go(page, '#/m/timesheet');
    const d = await today(page);
    await page.click(`td[data-wbs-emp="emp_E1007"][data-wbs-date="${d}"]`);
    await page.click('.cell-editor [data-set-code=P]');
    await page.fill('#ed-wbs', '1001, 1002');
    await page.click('.cell-editor [data-action=cell-save]');
    assert.ok(await page.$(`td.move[data-wbs-emp="emp_E1007"][data-wbs-date="${d}"]`));
    const n = await page.evaluate(([d]) => OpsCore.totals(window.__ops.store.co(), window.__ops.store.data(), 'emp_E1007', [d]).bonus.MOVE, [d]);
    assert.equal(n, 1);
    await ctx.close();
  });

  test('toolbox meeting: template fills the form, attendees default to the crew, saved on the job, printable', async () => {
    const { ctx, page, errors } = await open();
    await loginMgmt(page);
    await go(page, '#/m/wbs');
    await page.click('[data-action=wbs-view][data-v=board]');
    await page.click('.job-card[data-id="job_CLA-C01-RIG101-001"]');
    await page.click('.modal [data-action=tbm-new]');
    await page.selectOption('#tbm-template', 'tbm_lift');
    assert.ok((await page.inputValue('#tbm-topic')).length > 3);
    const crew = await page.$$eval('input[data-tbm-att]:checked', (x) => x.length);
    assert.ok(crew >= 1);
    await page.click('[data-action=tbm-save]');
    const tbm = await page.evaluate(() => window.__ops.store.data().jobs.find((j) => j.id === 'job_CLA-C01-RIG101-001').tbm);
    assert.equal(tbm.length, 1);
    assert.equal(tbm[0].attendees.length, crew);
    await page.click('.job-card[data-id="job_CLA-C01-RIG101-001"]');
    await page.click('.modal [data-action=tbm-new]');
    await page.click(`[data-action=tbm-print][data-tbm="${tbm[0].id}"]`);
    assert.ok(await page.evaluate(() => window.__opened.some((u) => u.startsWith('blob:'))));
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  test('daily report: text with fleet and crew, sent to the management WhatsApp', async () => {
    const { ctx, page } = await open();
    await loginMgmt(page);
    await go(page, '#/m/dashboard');
    await page.click('[data-action=report-open]');
    const txt = await page.inputValue('#report-text');
    assert.ok(txt.split('\n')[0].includes('أبويونس'));
    assert.match(txt, /التقرير اليومي/);
    await page.click('[data-action=report-wa]');
    const wa = await page.evaluate(() => window.__opened.find((u) => u.includes('wa.me')));
    assert.match(wa, /^https:\/\/wa\.me\/966500000000\?text=/);
    await ctx.close();
  });

  test('vacation schedule import (CSV) fills leave days', async () => {
    const { ctx, page } = await open();
    await loginMgmt(page);
    await go(page, '#/m/io');
    await page.selectOption('#import-kind', 'vacation');
    await page.setInputFiles('#import-file', { name: 'vacation.csv', mimeType: 'text/csv', buffer: Buffer.from('Employee ID,From,To,Type\r\nE1010,2027-01-03,2027-01-05,V\r\n', 'utf8') });
    await page.click('[data-action=import-preview]');
    await page.waitForSelector('[data-action=import-apply]:not([disabled])');
    await page.click('[data-action=import-apply]');
    const r = await page.evaluate(() => Object.entries(window.__ops.store.data().ts.emp_E1010).filter(([d]) => d >= '2027-01-03' && d <= '2027-01-05').map(([, e]) => e.c));
    assert.deepEqual(r, ['AL', 'AL', 'AL']);
    await ctx.close();
  });
});

// ---------------- Step 5: service tickets. The CDN is never reached in tests: requests are answered from node_modules
// (the same pinned versions), so the SHA-384 check runs against the real published files.
const NM = path.resolve(OPS_DIR, '..', 'node_modules');
async function routeCdn(ctx, { tamper = false } = {}) {
  const hits = [];
  await ctx.route('https://cdn.jsdelivr.net/npm/**', async (route) => {
    const u = new URL(route.request().url());
    const parts = u.pathname.replace(/^\/npm\//, '').split('/');
    const n = parts[0].startsWith('@') ? 2 : 1;
    parts[n - 1] = parts[n - 1].replace(/@[^@/]+$/, ''); // strip "@version" from the package segment
    const file = path.join(NM, ...parts);
    hits.push(u.pathname);
    if (!file.startsWith(NM) || !existsSync(file)) return route.fulfill({ status: 404, body: '' });
    let body = readFileSync(file);
    if (tamper && /pdf\.min\.mjs$/.test(file)) body = Buffer.concat([body, Buffer.from('\n;globalThis.__tampered=1;')]);
    const type = /\.m?js$/.test(file) ? 'text/javascript' : 'application/octet-stream';
    return route.fulfill({ status: 200, body, headers: { 'Content-Type': type, 'Access-Control-Allow-Origin': '*' } });
  });
  return hits;
}
// a minimal, valid one-page PDF with real text (Helvetica), one Tj per line
function makePdf(lines) {
  const esc = (s) => s.replace(/[\\()]/g, (m) => `\\${m}`);
  const stream = `BT /F1 12 Tf 14 TL 50 780 Td ${lines.map((l) => `(${esc(l)}) Tj T*`).join(' ')} ET`;
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  ];
  let out = '%PDF-1.4\n';
  const offs = objs.map((o, i) => { const at = Buffer.byteLength(out); out += `${i + 1} 0 obj\n${o}\nendobj\n`; return at; });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
const TICKET_LINES = ['TUBULAR SERVICES - SERVICE TICKET', 'Ticket No: ST-2026-0901', 'Date: 08/12/2026', 'Client: CLB   Rig: RIG 205   WBS: 2399',
  'Casing run 9 5/8" casing', 'Crew: E1007, E1009', 'Joints run: 96', 'Total hours: 12', 'Grand Total (SAR): 31,500.00'];

describe('Step 5 — service tickets (UI)', () => {
  test('PDF ticket: libraries load only on use and pass the SHA-384 check; fields filled; save → job, thread file and timesheet', async () => {
    const { ctx, page, errors } = await open();
    const hits = await routeCdn(ctx);
    await loginMgmt(page);
    await unlockAll(page);
    await go(page, '#/m/io');
    assert.equal(hits.length, 0, 'nothing downloaded before a ticket is read');
    await page.setInputFiles('#ticket-file', { name: 'ticket-0901.pdf', mimeType: 'application/pdf', buffer: makePdf(TICKET_LINES) });
    await page.click('[data-action=ticket-read]');
    await page.waitForSelector('#tk-no', { timeout: 30000 });
    assert.ok(hits.some((h) => /pdf\.min\.mjs$/.test(h)) && hits.some((h) => /pdf\.worker\.min\.mjs$/.test(h)));
    assert.ok(!hits.some((h) => /tesseract/.test(h)), 'OCR not loaded for a text PDF');
    assert.equal(await page.inputValue('#tk-no'), 'ST-2026-0901');
    assert.equal(await page.inputValue('#tk-date'), '2026-12-08');
    assert.equal(await page.inputValue('#tk-wbs'), '2399');
    assert.equal(await page.inputValue('#tk-site'), 'st_rig205');
    assert.equal(await page.inputValue('#tk-client'), 'CLB');
    assert.equal(await page.inputValue('#tk-joints'), '96');
    assert.equal(await page.inputValue('#tk-amount'), '31500');
    assert.equal(await page.getAttribute('[data-action=tk-size][data-size=\'9 5/8"\']', 'aria-pressed'), 'true');
    assert.ok(await page.isChecked('[data-tk-crew=emp_E1007]'));
    assert.ok(await page.isChecked('[data-tk-crew=emp_E1009]'));
    assert.match(await page.textContent('#ticket-status'), /✓/);
    // the user can correct a value before saving
    await page.fill('#tk-joints', '97');
    await page.click('[data-action=ticket-save]');
    await page.waitForFunction(() => !document.querySelector('#tk-no'));
    const r = await page.evaluate(() => {
      const d = window.__ops.store.data();
      const j = d.jobs.find((x) => x.wbs === '2399');
      return j && { status: j.status, site: j.site, joints: j.joints, revenue: j.revenue, ticket: j.tickets?.[0], files: (j.thread || []).flatMap((m) => m.files || []).map((f) => f.name),
        ts: ['emp_E1007', 'emp_E1009'].map((e) => d.ts[e]?.['2026-12-08']) };
    });
    assert.ok(r, 'job created');
    assert.deepEqual([r.status, r.site, r.joints, r.revenue], ['Completed', 'st_rig205', 97, 31500]);
    assert.equal(r.ticket.no, 'ST-2026-0901');
    assert.deepEqual(r.files, ['ticket-0901.pdf']);
    for (const e of r.ts) assert.match(String(e?.wbs), /2399/);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  test('a library that does not match its fingerprint is refused and never runs', async () => {
    const { ctx, page } = await open();
    await routeCdn(ctx, { tamper: true });
    await loginMgmt(page);
    await go(page, '#/m/io');
    await page.setInputFiles('#ticket-file', { name: 't.pdf', mimeType: 'application/pdf', buffer: makePdf(TICKET_LINES) });
    await page.click('[data-action=ticket-read]');
    await page.waitForFunction(() => /⛔/.test(document.querySelector('#ticket-status')?.textContent || ''));
    const expected = await page.evaluate(() => [OpsCore.I18N.en['tk.libBad'], OpsCore.I18N.ar['tk.libBad']]);
    const status = await page.textContent('#ticket-status');
    assert.ok(expected.some((x) => status.includes(x)), status);
    assert.equal(await page.evaluate(() => globalThis.__tampered), undefined, 'tampered code did not execute');
    assert.equal(await page.$('#tk-no'), null);
    await ctx.close();
  });

  test('scanned ticket (image) is read with OCR', { timeout: 180000 }, async () => {
    const shot = await (async () => {
      const p = await browser.newPage({ viewport: { width: 900, height: 420 } });
      await p.setContent(`<body style="margin:30px;background:#fff;color:#000;font:28px/1.45 Arial,sans-serif">${TICKET_LINES.slice(1, 7).map((l) => `<div>${l.replace(/"/g, '&quot;')}</div>`).join('')}</body>`);
      const b = await p.screenshot({ type: 'png' }); await p.close(); return b;
    })();
    const { ctx, page } = await open();
    const hits = await routeCdn(ctx);
    await loginMgmt(page);
    await go(page, '#/m/io');
    await page.setInputFiles('#ticket-file', { name: 'scan.png', mimeType: 'image/png', buffer: shot });
    await page.click('[data-action=ticket-ocr]');
    await page.waitForSelector('#tk-no', { timeout: 170000 });
    assert.ok(hits.some((h) => /tesseract-core-simd-lstm\.wasm\.js$/.test(h)) && hits.some((h) => /eng\.traineddata/.test(h)));
    assert.equal(await page.inputValue('#tk-wbs'), '2399');
    assert.equal(await page.inputValue('#tk-date'), '2026-12-08');
    assert.match(await page.inputValue('#tk-no'), /ST-2026-0901/);
    await ctx.close();
  });
});

describe('Step 6 — smart ops (UI)', () => {
  test('alerts: bell count, Smart ops list, "Fill in" opens the range form for the missing days', async () => {
    const { ctx, page, errors } = await open();
    await loginMgmt(page);
    await unlockAll(page);
    const t = await today(page);
    const [d1, d2] = await page.evaluate((t) => [OpsCore.D.add(t, -2), OpsCore.D.add(t, -1)], t);
    await page.evaluate(([a, b]) => { for (const date of [a, b]) window.__ops.store.dispatch({ type: 'ts/set', payload: { emp: 'emp_E1003', date, entry: null } }, { role: 'mgmt', level: 'admin' }); }, [d1, d2]);
    await go(page, '#/m/smart');
    assert.ok(Number(await page.textContent('[data-testid=alert-bell] .bell-n')) >= 2);
    const row = page.locator('[data-alert="missing:emp_E1003"]');
    assert.match(await row.textContent(), /E1003/);
    await row.locator('[data-action=alert-fill]').click();
    await page.waitForSelector('[data-testid=range-form][open]');
    assert.equal(await page.inputValue('#rng-emp'), 'emp_E1003');
    assert.equal(await page.inputValue('#rng-from'), d1);
    assert.equal(await page.inputValue('#rng-to'), d2);
    assert.ok(await page.isVisible('[data-testid=range-form] [data-testid=fill-chip]'), 'suggested WBS and code for that person');
    await page.click('[data-testid=range-form] [data-action=rng-suggest]');
    assert.notEqual(await page.inputValue('#rng-wbs'), '');
    await page.click('[data-action=range-save]');
    await go(page, '#/m/smart');
    assert.equal(await page.$('[data-alert="missing:emp_E1003"]'), null, 'alert gone once filled');
    await go(page, '#/m/dashboard');
    assert.ok(await page.isVisible('[data-testid=alerts]'));
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  test('crew planning: suggestions with reasons → "Dispatch this crew" fills Dispatch; Suggest crew in the form', async () => {
    const { ctx, page, errors } = await open();
    await loginMgmt(page);
    await go(page, '#/m/smart');
    const plan = page.locator('[data-plan-site="st_rig205"]');
    assert.match(await plan.textContent(), /rested|راحة/);
    const picks = await plan.locator('[data-action=plan-dispatch]').getAttribute('data-crew');
    assert.equal(picks.split(',').length, 3);
    assert.match(await page.textContent('[data-plan-site="st_rig310"]'), /CLC-C03-RIG310-001/, 'rig already crewed shows its dispatch');
    await plan.locator('[data-action=plan-dispatch]').click();
    await page.waitForSelector('#dp-wbs');
    assert.equal(await page.inputValue('#dp-site'), 'st_rig205');
    for (const id of picks.split(',')) assert.ok(await page.isChecked(`[data-dp-crew="${id}"]`));
    // the form's own button: clear the crew, pick a date, suggest
    for (const id of picks.split(',')) await page.uncheck(`[data-dp-crew="${id}"]`);
    await page.click('[data-action=dp-suggest]');
    assert.ok((await page.$$('[data-dp-crew]:checked')).length >= 3);
    assert.match(await page.textContent('[data-testid=dp-why]'), /E\d{4}/);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  test('smart fill-in in the timesheet editor: suggested code + WBS for an empty day, one tap to use', async () => {
    const { ctx, page, errors } = await open();
    await loginMgmt(page);
    const t = await today(page);
    await page.evaluate((t) => window.__ops.store.dispatch({ type: 'ts/set', payload: { emp: 'emp_E1001', date: t, entry: null } }, { role: 'mgmt', level: 'admin' }), t);
    await go(page, '#/m/timesheet');
    await page.click(`td[data-emp="emp_E1001"][data-date="${t}"]`);
    await page.waitForSelector('.cell-editor [data-testid=fill-chip]');
    const opts = await page.$$eval('#wbs-list option', (o) => o.map((x) => x.value));
    assert.equal(opts[0], '1001', 'the open job E1001 is dispatched to comes first');
    await page.click('[data-action=ed-suggest]');
    assert.equal(await page.inputValue('#ed-wbs'), '1001');
    await page.click('[data-action=cell-save]');
    const en = await page.evaluate((t) => window.__ops.store.data().ts.emp_E1001[t], t);
    assert.deepEqual([en.c, en.wbs, en.site], ['P', '1001', 'st_rig101']);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  test('AI assistant: off and silent without a key; with a key it sends only to api.anthropic.com, key stays on the device', async () => {
    const { ctx, page, errors } = await open();
    const calls = [];
    await ctx.route('https://api.anthropic.com/**', async (route) => {
      const r = route.request();
      calls.push({ url: r.url(), headers: r.headers(), body: JSON.parse(r.postData() || '{}') });
      return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' },
        body: JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: 'Rig 310 is due in 2 days. Crew is ready.' }] }) });
    });
    const outside = [];
    ctx.on('request', (r) => { if (/anthropic/.test(r.url())) outside.push(r.url()); });
    await loginMgmt(page);
    for (const h of ['#/m/dashboard', '#/m/smart', '#/m/wbs', '#/m/timesheet', '#/m/settings']) await go(page, h);
    await go(page, '#/m/smart');
    assert.match(await page.textContent('[data-testid=ai-panel]'), /off|متوقف/i);
    assert.equal(await page.$('[data-action=ai-report]'), null);
    assert.equal(outside.length, 0, 'nothing sent before a key is added');
    // a wrong key is refused
    await go(page, '#/m/settings');
    await page.fill('#ai-key', 'not-a-key');
    await page.click('[data-action=ai-save]');
    assert.equal(await page.$('[data-action=ai-remove]'), null);
    await page.fill('#ai-key', 'sk-ant-test-0123456789abcdef');
    await page.click('[data-action=ai-save]');
    await page.waitForSelector('[data-action=ai-remove]');
    assert.ok(!(await page.textContent('[data-testid=ai-settings]')).includes('0123456789abcdef'.slice(0, 8)), 'key not shown again');
    // the key never enters the shared store, snapshot or sync
    const leak = await page.evaluate(() => Object.keys(localStorage).filter((k) => k !== 'ops:ai' && String(localStorage.getItem(k)).includes('sk-ant-test')));
    assert.deepEqual(leak, []);
    assert.ok(!(await page.evaluate(() => JSON.stringify(OpsCore.snapshot(window.__ops.store.get(), window.__ops.store.get().activeId, {})))).includes('sk-ant'));
    await go(page, '#/m/smart');
    await page.click('[data-action=ai-report]');
    await page.waitForSelector('[data-testid=ai-answer]');
    assert.match(await page.textContent('[data-testid=ai-answer]'), /Rig 310 is due/);
    assert.equal(calls.length, 1);
    const c0 = calls[0];
    assert.equal(c0.url, 'https://api.anthropic.com/v1/messages');
    assert.equal(c0.headers['x-api-key'], 'sk-ant-test-0123456789abcdef');
    assert.equal(c0.headers['anthropic-dangerous-direct-browser-access'], 'true');
    assert.ok(c0.headers['anthropic-version']);
    assert.equal(c0.body.model, 'claude-opus-5-5');
    assert.ok(c0.body.messages[0].content.includes('Employee 1'), 'names sent when not hidden');
    // hide names → the next request carries none
    await go(page, '#/m/settings');
    await page.check('#ai-anon');
    await go(page, '#/m/smart');
    assert.ok(!(await page.textContent('[data-testid=ai-context]')).includes('Employee 1'));
    await page.fill('#ai-q', 'Which rigs need a crew?');
    await page.click('[data-action=ai-ask]');
    await page.waitForFunction(() => document.querySelector('[data-testid=ai-answer]'));
    assert.equal(calls.length, 2);
    const names = await page.evaluate(() => window.__ops.store.data().employees.flatMap((e) => [e.name.en, e.name.ar, e.empNo]));
    assert.deepEqual(names.filter((n) => calls[1].body.messages[0].content.includes(n)), []);
    assert.ok(calls[1].body.messages[0].content.endsWith('Which rigs need a crew?'));
    // remove the key → off again, nothing more sent
    await go(page, '#/m/settings');
    await page.click('[data-action=ai-remove]');
    await go(page, '#/m/smart');
    assert.equal(await page.$('[data-action=ai-report]'), null);
    assert.equal(await page.evaluate(() => localStorage.getItem('ops:ai')), null);
    assert.equal(calls.length, 2);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  test('AI assistant: API errors are shown, not thrown', async () => {
    const { ctx, page, errors } = await open();
    await ctx.route('https://api.anthropic.com/**', (route) => route.fulfill({ status: 401, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }) }));
    await page.evaluate(() => localStorage.setItem('ops:ai', JSON.stringify({ key: 'sk-ant-test-0123456789abcdef', model: 'claude-opus-5-5' })));
    await loginMgmt(page);
    await go(page, '#/m/smart');
    await page.click('[data-action=ai-report]');
    await page.waitForFunction(() => /invalid x-api-key/.test(document.querySelector('#ai-status')?.textContent || ''));
    assert.deepEqual(errors.filter((e) => !/status of 401/.test(e)), [], 'only the browser\'s own 401 resource notice');
    await ctx.close();
  });
});

describe('Empty company setup (UI)', () => {
  test('a new company starts with no clients, sites or codes, guides the admin, and takes its own allowance', async () => {
    const { ctx, page, errors } = await open();
    await loginMgmt(page);
    await go(page, '#/m/settings');
    await page.click('[data-action=co-new]');
    await page.waitForTimeout(200);
    const lists = () => page.evaluate(() => { const st = window.__ops.store.get(); return st.companies[st.activeId].lists; });
    const L0 = await lists();
    assert.deepEqual([L0.clients.length, L0.sites.length, L0.combos.length, L0.bonusCodes.map((b) => b.code)], [0, 0, 0, ['MOVE']]);
    await go(page, '#/m/dashboard');
    await page.waitForSelector('[data-testid=setup-card]');
    assert.equal(await page.locator('[data-testid=setup-card] li').count(), 3);
    await go(page, '#/m/wbs');
    await page.waitForSelector('[data-testid=setup-card]');
    await page.click('[data-action=job-new]');
    await page.waitForFunction(() => location.hash === '#/m/settings');
    await page.click('[data-testid=allow-add]');
    await page.fill('[data-bonusf="0:symbol"]', 'X');
    await page.fill('[data-bonusf="0:name.en"]', 'Site allowance');
    await page.click('[data-action=save-company]');
    await page.waitForTimeout(200);
    const L1 = await lists();
    assert.deepEqual(L1.bonusCodes.map((b) => [b.code, b.symbol]), [['A1', 'X'], ['MOVE', 'MV']]);
    assert.deepEqual(errors, []);
    await ctx.close();
  });
});

describe('Start empty (UI)', () => {
  test('Settings → Start empty asks first, then clears all sample data in this browser, also after a reload', async () => {
    const { ctx, page, errors } = await open();
    await loginMgmt(page);
    await go(page, '#/m/settings');
    page.once('dialog', (d) => d.dismiss());
    await page.click('[data-testid=start-empty]');
    await page.waitForTimeout(150);
    assert.equal(await page.evaluate(() => window.__ops.store.data().employees.length), 14, 'cancel keeps the data');
    page.once('dialog', (d) => d.accept());
    await page.click('[data-testid=start-empty]');
    await page.waitForSelector('[data-testid=role-mgmt]');
    const check = () => page.evaluate(() => { const st = window.__ops.store.get(); const d = st.data[st.activeId]; const co = st.companies[st.activeId]; return [Object.keys(st.companies).length, co.id === 'co_demo', co.lists.clients.length, co.lists.sites.length, d.employees.length, d.jobs.length, Object.keys(d.ts).length, Object.keys(localStorage).filter((k) => k.includes('co_demo')).length]; });
    assert.deepEqual(await check(), [1, false, 0, 0, 0, 0, 0, 0]);
    await page.reload();
    assert.deepEqual(await check(), [1, false, 0, 0, 0, 0, 0, 0], 'still empty after a reload');
    await loginMgmt(page);
    await page.waitForSelector('[data-testid=setup-card]');
    assert.deepEqual(errors, []);
    await ctx.close();
  });
});

describe('Two-way WhatsApp hub', () => {
  test('management → crew dispatch opens wa.me with the job brief', async () => {
    const { ctx, page } = await open();
    await loginMgmt(page);
    await go(page, '#/m/whatsapp');
    await page.selectOption('#wa-job', 'job_CLA-C01-RIG101-001');
    await page.selectOption('#wa-template', 'dispatch');
    const text = await page.inputValue('#wa-text');
    assert.ok(text.includes('CLA-C01-RIG101-001'), 'WBS in message');
    assert.ok(text.split('\n')[0].includes('أبويونس'), 'company name on first line');
    assert.ok(text.includes('الموظف 1'), 'crew listed');
    await page.fill('#wa-text', `${text}\nExtra line`);
    await page.click('[data-action=wa-send]');
    const opened = await page.evaluate(() => window.__opened);
    assert.equal(opened.length, 1);
    assert.match(opened[0], /^https:\/\/wa\.me\/966500000001\?text=/);
    assert.ok(decodeURIComponent(opened[0]).includes('Extra line'));
    await ctx.close();
  });

  test('technician help: call and WhatsApp the office with one tap', async () => {
    const { ctx, page } = await open();
    await loginTech(page, 'E1001');
    await page.click('[data-testid=f-help]');
    assert.equal(await page.getAttribute('[data-testid=f-call]', 'href'), 'tel:+966500000000');
    assert.equal(await page.getAttribute('[data-testid=f-wa]', 'href'), 'https://wa.me/966500000000');
    await ctx.close();
  });
});

describe('Responsive, i18n & print (U1, U3, U4)', () => {
  test('phone layout: no horizontal scroll, large touch targets in the technician view', async () => {
    const { ctx, page, errors } = await open({ ...devices['iPhone 13'] });
    await loginTech(page);
    const ow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(ow <= 0, `overflow ${ow}`);
    const h = await page.$eval('[data-testid=f-tile-job]', (b) => b.getBoundingClientRect().height);
    assert.ok(h >= 56, `button height ${h}`);
    await go(page, '#/t/help');
    await page.click('[data-testid=f-logout]');
    await loginMgmt(page);
    for (const r of ['#/m/dashboard', '#/m/wbs', '#/m/timesheet', '#/m/whatsapp', '#/m/settings']) {
      await go(page, r);
      const o = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(o <= 0, `${r} overflow ${o}`);
    }
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  test('language toggle switches every visible label and direction; theme toggles', async () => {
    const { ctx, page } = await open();
    await loginMgmt(page);
    const navAr = await page.textContent('.sidebar nav');
    await page.click('[data-action=toggle-lang]');
    const navEn = await page.textContent('.sidebar nav');
    assert.notEqual(navAr, navEn);
    assert.match(navEn, /Dashboard/);
    assert.equal(await page.getAttribute('html', 'lang'), 'en');
    await page.click('[data-action=toggle-theme]');
    assert.equal(await page.getAttribute('html', 'data-theme'), 'dark');
    await ctx.close();
  });
});

describe('PWA (P1)', () => {
  test('manifest and service worker are served and registered over http', async () => {
    const { ctx, page } = await open();
    const href = await page.getAttribute('link[rel=manifest]', 'href');
    assert.ok(href);
    const ok = await page.evaluate(async () => { const r = await navigator.serviceWorker?.getRegistration?.(); return !!r || !!(await navigator.serviceWorker.ready.then(() => true)); });
    assert.equal(ok, true);
    await ctx.close();
  });
});

// ---------------- Step 7: the old timesheet site's last features, done better
describe('Step 7 — jobs import, POB Excel, jump to day, one-click PDF (UI)', () => {
  const C = (() => { const m = {}; new Function('window', 'module', readFileSync(OPS_HTML, 'utf8').match(/<script id="ops-core">([\s\S]*?)<\/script>/)[1] + '\nmodule.exports = OpsCore;')({}, m); return m.exports; })();

  test('jobs from a CSV: columns matched by header, mapping can be changed, preview, apply with crew days', async () => {
    const { ctx, page, errors } = await open();
    await loginMgmt(page);
    await go(page, '#/m/io');
    await page.selectOption('#import-kind', 'jobs');
    // the template downloads with the expected headers
    const [tpl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=jobs-template]')]);
    const [tsheet] = await C.Xlsx.read(readFileSync(await tpl.path()));
    assert.deepEqual(tsheet.rows[0].slice(0, 3), ['WBS', 'Site', 'Client']);
    const csv = 'Job No,Rig Name,Customer,Casing Size,Status,Start Date,End Date,Technicians,Amount\r\n'
      + '7001,RIG205,CLB,9 5/8,open,2027-03-01,2027-03-02,E1007; Employee 8,"15,000"\r\n'
      + '7001,,,7,,,,E1009,\r\n';
    await page.setInputFiles('#import-file', { name: 'jobs.csv', mimeType: 'text/csv', buffer: Buffer.from(csv, 'utf8') });
    await page.click('[data-action=import-preview]');
    await page.waitForSelector('[data-testid=jobs-preview]');
    assert.equal(await page.inputValue('[data-testid=jm-wbs]'), '0');
    assert.equal(await page.inputValue('[data-testid=jm-crew]'), '7');
    assert.match(await page.textContent('[data-testid=jobs-preview-table]'), /205/);
    // turn the site column off → the preview follows
    await page.selectOption('[data-testid=jm-site]', '');
    await page.waitForTimeout(100);
    assert.equal(await page.inputValue('[data-testid=jm-site]'), '');
    await page.selectOption('[data-testid=jm-site]', '1');
    await page.check('#jobs-ts');
    await page.waitForTimeout(100);
    assert.match(await page.textContent('[data-testid=jobs-preview]'), /6/); // 3 crew × 2 days
    await page.click('[data-action=import-apply]');
    await page.waitForTimeout(150);
    const r = await page.evaluate(() => {
      const d = window.__ops.store.data(), j = d.jobs.find((x) => x.wbs === '7001');
      return { n: d.jobs.filter((x) => x.wbs === '7001').length, site: j?.site, client: j?.client, sizes: j?.sizes, status: j?.status, revenue: j?.revenue, crew: (j?.crew || []).map((c) => c.emp), day: d.ts.emp_E1009?.['2027-03-02']?.c };
    });
    assert.deepEqual(r, { n: 1, site: 'st_rig205', client: 'CLB', sizes: ['9 5/8"', '7"'], status: 'In Progress', revenue: 15000, crew: ['emp_E1007', 'emp_E1008', 'emp_E1009'], day: 'P' });
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  test('POB Excel: three sheets whose totals match the POB page', async () => {
    const { ctx, page, errors } = await open();
    await loginMgmt(page);
    await go(page, '#/m/pob');
    const d = await today(page);
    const total = await page.evaluate((x) => OpsCore.pob(window.__ops.store.co(), window.__ops.store.data(), x).total, d);
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=pob-xlsx]')]);
    assert.match(dl.suggestedFilename(), new RegExp(`_POB_${d}\\.xlsx$`));
    const sheets = await C.Xlsx.read(readFileSync(await dl.path()));
    assert.deepEqual(sheets.map((s) => s.name), [`POB ${d}`, 'By site', 'By day']);
    const people = sheets[0].rows.slice(3);
    assert.equal(people.filter((r) => r[5] === 'Yes').length, total);
    const bySite = sheets[1].rows;
    assert.equal(Number(bySite[bySite.length - 1][3]), total);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  test('jump to day: the chosen day lands right after the sticky ID / name columns (English and Arabic)', async () => {
    const { ctx, page, errors } = await open({ viewport: { width: 1000, height: 800 } });
    await loginMgmt(page);
    await go(page, '#/m/timesheet');
    await page.selectOption('#ts-type', 'monthly');
    await page.waitForSelector('[data-testid=jumpbar]');
    const check = async () => page.evaluate(() => {
      const mw = document.querySelector('.matrix-wrap'), box = mw.getBoundingClientRect();
      const s1 = mw.querySelector('thead th.sticky-1').getBoundingClientRect(), s2 = mw.querySelector('thead th.sticky-2').getBoundingClientRect();
      const val = document.querySelector('#ts-jump').value, th = mw.querySelector(`thead th[data-day="${val}"]`).getBoundingClientRect();
      const rtl = getComputedStyle(mw).direction === 'rtl';
      const edge = rtl ? Math.min(s1.left, s2.left) : Math.max(s1.right, s2.right);
      return { val, visible: th.left >= box.left - 1 && th.right <= box.right + 1, gap: Math.round(rtl ? edge - th.right : th.left - edge), flashed: !!mw.querySelector('.jumped') };
    });
    const last = await page.evaluate(() => [...document.querySelectorAll('#ts-jump option')].pop().value);
    await page.selectOption('#ts-jump', last);
    let r = await check();
    assert.equal(r.val, last);
    assert.ok(r.visible, 'the day is in view');
    assert.ok(r.flashed, 'the column is highlighted');
    await page.click('[data-action=ts-jump-edge][data-edge=first]');
    r = await check();
    assert.ok(r.visible && Math.abs(r.gap) <= 2, `first day sits right after the sticky columns (gap ${r.gap})`);
    // Arabic (right-to-left)
    await page.evaluate(() => document.querySelector('.topbar [data-action=toggle-lang]').click());
    await page.waitForTimeout(150);
    const mid = await page.evaluate(() => document.querySelectorAll('#ts-jump option')[10].value);
    await page.selectOption('#ts-jump', mid);
    r = await check();
    assert.ok(r.visible && Math.abs(r.gap) <= 2, `RTL: day sits right after the sticky columns (gap ${r.gap})`);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  test('one-click PDF: library loads on use (SHA-384 checked), a real PDF downloads; offline falls back to Print', async () => {
    const { ctx, page, errors } = await open();
    const hits = await routeCdn(ctx);
    await loginMgmt(page);
    await go(page, '#/m/timesheet');
    assert.equal(hits.length, 0, 'nothing is downloaded before PDF is pressed');
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.click('.page-head [data-action=pdf]')]);
    assert.match(dl.suggestedFilename(), /_timesheet_\d{4}-\d{2}-\d{2}\.pdf$/);
    const pdf = readFileSync(await dl.path());
    assert.equal(pdf.subarray(0, 5).toString('latin1'), '%PDF-');
    assert.ok(pdf.length > 20000, 'the page image is in the PDF');
    assert.ok(hits.some((h) => h.includes('html2pdf.js@0.14.0/dist/html2pdf.bundle.min.js')));
    assert.equal(await page.locator('.pdf-holder, .pdf-sheet').count(), 0, 'the off-screen copy is removed');
    assert.deepEqual(errors, []);
    await ctx.close();
    // no internet (library cannot load) → message, then Print
    const o = await open();
    await o.ctx.route('https://cdn.jsdelivr.net/npm/**', (route) => route.fulfill({ status: 503, body: '' }));
    await o.page.addInitScript(() => {});
    await loginMgmt(o.page);
    await o.page.evaluate(() => { window.__printed = 0; window.print = () => { window.__printed++; }; });
    await go(o.page, '#/m/pob');
    await o.page.click('.page-head [data-action=pdf]');
    await o.page.waitForFunction(() => window.__printed === 1, null, { timeout: 5000 });
    assert.match(await o.page.textContent('.toasts'), /PDF/);
    await o.ctx.close();
  });
});

// ---------------- ERP stage 1: department sections, equipment & workshop, technician month
describe('ERP stage 1 — departments, equipment & workshop, technician month (UI)', () => {
  const navPages = (page) => page.$$eval('.sidebar nav a', (as) => as.map((a) => a.getAttribute('href').replace('#/m/', '')));
  test('a workshop user sees only the workshop section; other pages redirect; register, certificate, prep with blocking', async () => {
    const { ctx, page, errors } = await open();
    await loginMgmt(page, '4442', 'u_ws');
    assert.deepEqual(await navPages(page), ['smart', 'approvals', 'equipment', 'workshop', 'settings']);
    assert.match(page.url(), /#\/m\/smart$/);
    await go(page, '#/m/timesheet');
    assert.match(page.url(), /#\/m\/smart$/, 'timesheet is not in the workshop section');
    assert.ok(await page.$('[data-testid=dept-badge]'));
    // Smart ops shows only equipment alerts, no crew planning
    const kinds = await page.$$eval('[data-alert]', (li) => [...new Set(li.map((x) => x.dataset.kind))]);
    assert.deepEqual(kinds.sort(), ['cert', 'maint']);
    assert.equal(await page.$('[data-testid=crew-plan]'), null);
    // asset register
    await go(page, '#/m/equipment');
    assert.ok(await page.$('[data-asset="PT-001"]'));
    await page.click('[data-testid=eq-new]');
    await page.fill('#as-assetNo', 'PT-001');
    await page.click('[data-testid=eq-save]');
    await page.waitForTimeout(100);
    assert.ok(await page.$('[data-testid=asset-modal]'), 'duplicate asset no. refused');
    await page.fill('#as-assetNo', 'TT-900');
    await page.fill('#as-type', 'Torque tool');
    await page.click('[data-testid=eq-save]');
    await page.waitForSelector('[data-asset="TT-900"]');
    // certificate with a file
    await page.click('[data-asset="TT-900"]');
    await page.click('[data-testid=cert-new]');
    await page.selectOption('#cert-kind', 'Load test');
    await page.fill('#cert-expires', '2030-01-01');
    await page.setInputFiles('#cert-files', { name: 'load-test.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 test') });
    await page.click('[data-testid=cert-save]');
    await page.waitForSelector('[data-testid=asset-certs]');
    assert.match(await page.textContent('[data-testid=asset-certs]'), /load-test\.pdf/);
    await page.click('[data-action=modal-close]');
    // workshop prep: quarantined item is blocked, a fit one is added
    await go(page, '#/m/workshop');
    assert.ok(await page.$('[data-testid=prep-board]'));
    await page.click('[data-testid=prep-new]');
    await page.selectOption('#prep-asset-add', 'ast_EL-001');
    await page.click('[data-testid=prep-asset-add]');
    await page.waitForTimeout(100);
    assert.match(await page.textContent('#toasts, .toasts, body'), /EL-001/);
    assert.equal(await page.$('[data-prep-asset="EL-001"]'), null, 'quarantined elevator not added');
    const tt = await page.$eval('#prep-asset-add', (sel) => [...sel.options].find((o) => o.textContent.startsWith('TT-900')).value);
    await page.selectOption('#prep-asset-add', tt);
    await page.click('[data-testid=prep-asset-add]');
    await page.waitForSelector('[data-prep-asset="TT-900"]');
    await page.click('[data-testid=prep-save]');
    await page.waitForTimeout(150);
    assert.equal(await page.evaluate(() => window.__ops.store.data().preps.length), 3);
    assert.equal(await page.evaluate(() => window.__ops.store.data().outbox.filter((a) => /^(eq|cert|prep)\//.test(a.type)).length), 3, 'queued for sync');
    assert.deepEqual(errors, []);
    await ctx.close();
  });
  test('HSE sees the compliance board and equipment read-only; operations has no equipment pages', async () => {
    const { ctx, page, errors } = await open();
    await loginMgmt(page, '4443', 'u_hse');
    assert.deepEqual(await navPages(page), ['smart', 'crew', 'equipment', 'hse', 'settings']);
    await go(page, '#/m/hse');
    assert.match(await page.textContent('[data-testid=hse-certs]'), /PT-002/);
    assert.ok(await page.$('[data-action=cert-renew]'), 'HSE may record a renewed certificate');
    await go(page, '#/m/equipment');
    assert.equal(await page.$('[data-testid=eq-new]'), null, 'equipment is read-only for HSE');
    await page.click('[data-action=logout]');
    await loginMgmt(page, '4441', 'u_ops');
    const pages = await navPages(page);
    assert.ok(pages.includes('timesheet') && !pages.includes('equipment') && !pages.includes('people'));
    assert.deepEqual(errors, []);
    await ctx.close();
  });
  test('admin sets each user\'s department in Settings; existing users default to Management', async () => {
    const { ctx, page, errors } = await open();
    await loginMgmt(page);
    assert.ok((await navPages(page)).includes('equipment'));
    await go(page, '#/m/settings');
    assert.equal(await page.inputValue('[data-userf="1:dept"]'), 'mgmt');
    await page.selectOption('[data-userf="1:dept"]', 'finance');
    await page.click('[data-action=save-company]');
    await page.waitForTimeout(100);
    await page.click('[data-action=logout]');
    await loginMgmt(page, '2222', 'u_sup');
    assert.deepEqual(await navPages(page), ['timesheet', 'approvals', 'summary', 'analytics', 'clients', 'finance', 'payroll', 'settings']);
    assert.ok(await page.$('[data-action=ts-lock], [data-action=ts-unlock]'), 'finance closes periods');
    await page.click('table.matrix td.cell');
    await page.waitForTimeout(100);
    assert.equal(await page.$('.cell-editor'), null, 'finance cannot edit day entries');
    assert.deepEqual(errors, []);
    await ctx.close();
  });
  test('technician: My job (WBS, rig, dates), Start then Finish; My days shows the day and totals; a later job cannot be started yet', async () => {
    const { ctx, page, errors } = await open();
    await loginTech(page, 'E1001');
    const t = await today(page);
    await page.evaluate(([x]) => window.__ops.store.dispatch({ type: 'ts/set', payload: { emp: 'emp_E1001', date: x, entry: null } }, { role: 'mgmt', level: 'admin' }), [t]);
    await page.click('[data-testid=f-tile-job]');
    assert.equal(await page.getAttribute('[data-testid=f-job]', 'data-wbs'), 'CLA-C01-RIG101-001');
    assert.match(await page.textContent('[data-testid=f-job]'), /101/);
    await page.click('[data-testid=f-start]');
    await page.waitForSelector('[data-testid=f-done]');
    await page.click('[data-testid=f-done-ok]');
    await go(page, '#/t/job');
    await page.waitForSelector('[data-testid=f-started]');
    await page.click('[data-testid=f-finish]');
    await page.click('[data-testid=f-done-ok]');
    await go(page, '#/t/job');
    await page.waitForSelector('[data-testid=f-day-done]');
    await go(page, '#/t/days');
    assert.match(await page.getAttribute(`[data-day="${t}"]`, 'aria-label'), /CLA-C01-RIG101-001/);
    assert.match(await page.getAttribute(`[data-day="${t}"]`, 'class'), /k-work/);
    assert.ok(Number(await page.textContent('[data-testid=f-totals] [data-total=work] b')) >= 1);
    await page.click('[data-action=f-days] >> nth=0');
    assert.notEqual(await page.textContent('[data-testid=f-month]'), '');
    await go(page, '#/t/help');
    await page.click('[data-testid=f-logout]');
    await loginTech(page, 'E1003');
    await go(page, '#/t/job');
    assert.ok(await page.$('[data-testid=f-job-starts]'), 'next job shown with its start day');
    assert.equal(await page.$('[data-testid=f-start]'), null, 'no Start before the job begins');
    assert.deepEqual(errors, []);
    await ctx.close();
  });
});

// ---------------- People import with skills (HR / admin), equipment import (workshop / admin)
describe('People import with skills, equipment import (UI)', () => {
  const csv = (name, text) => ({ name, mimeType: 'text/csv', buffer: Buffer.from(text, 'utf8') });
  test('HR imports a names-only list (new IDs shown), sees skills in People and edits them in the employee card', async () => {
    const { ctx, page, errors } = await open();
    await loginMgmt(page, '4444', 'u_hr');
    await go(page, '#/m/people');
    await page.click('[data-action=imp-open][data-what=people]');
    await page.waitForSelector('[data-testid=import-modal]');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-action=imp-template]')]);
    assert.match(dl.suggestedFilename(), /people_template\.xlsx$/);
    await page.setInputFiles('#imp-file', csv('names.csv', 'Imported Alpha\nImported Beta\n'));
    await page.waitForSelector('[data-testid=imp-table]');
    assert.equal(await page.$$eval('[data-gen]', (x) => x.length), 2, 'both rows get a new ID');
    const ids = await page.$$eval('[data-imp-row] td:first-child', (td) => td.map((x) => x.textContent.trim().split(/\s/)[0]));
    assert.ok(ids.every((x) => /^E\d+$/.test(x)), ids.join());
    await page.setInputFiles('#imp-file', csv('skills.csv', 'Name,Skill,Level,Note\nImported Gamma,Stabber,Expert,good hands\nImported Delta,Tong operator,متدرب,\n'));
    await page.waitForFunction(() => document.querySelectorAll('[data-imp-row]').length === 2 && /Gamma/.test(document.querySelector('[data-testid=imp-table]').textContent));
    assert.match(await page.textContent('[data-testid=imp-table]'), /Stabber · (Expert|خبير)/);
    await page.click('[data-action=imp-apply]');
    await page.waitForSelector('[data-testid=import-modal]', { state: 'detached' });
    const row = page.locator('tbody tr', { hasText: 'Imported Gamma' });
    assert.match(await row.textContent(), /Stabber · (Expert|خبير)/);
    // filter by skill
    await page.selectOption('#people-skill', 'Stabber');
    assert.ok(await page.locator('tbody tr', { hasText: 'Imported Gamma' }).count());
    assert.equal(await page.locator('tbody tr', { hasText: 'Imported Delta' }).count(), 0);
    // employee card: skills editor
    await row.click();
    await page.waitForSelector('[data-testid=emp-skills]');
    await page.click('[data-action=sk-add]');
    await page.fill('[data-m="skills.1.skill"]', 'Helper');
    await page.selectOption('[data-m="skills.1.level"]', 'Competent');
    await page.click('[data-action=emp-save]');
    await page.waitForTimeout(150);
    const saved = await page.evaluate(() => { const st = window.__ops.store.get(); return st.data[st.activeId].employees.find((e) => e.name.en === 'Imported Gamma')?.skills; });
    assert.deepEqual(saved?.map((x) => `${x.skill}:${x.level}`), ['Stabber:Expert', 'Helper:Competent']);
    assert.deepEqual(errors, []);
    await ctx.close();
  });
  test('workshop imports an equipment sheet with Arabic headers; certificates appear; ops has no import', async () => {
    const { ctx, page, errors } = await open();
    await loginMgmt(page, '4442', 'u_ws');
    await go(page, '#/m/equipment');
    await page.click('[data-testid=eq-import]');
    await page.setInputFiles('#imp-file', csv('eq.csv', 'رقم الأصل,الاسم,النوع,الرقم التسلسلي,الحالة,نوع الشهادة,رقم الشهادة,تاريخ الانتهاء\nIMP-1,Imported tong,Power tong,SN-IMP-1,متاح,COC,C-IMP,2030-05-01\nPT-001,,,,صيانة,,,\n,,,,,,,\n'));
    await page.waitForSelector('[data-testid=imp-table]');
    const counts = await page.textContent('[data-testid=imp-counts]');
    assert.match(counts, /1[\s\S]*1/);
    assert.ok(await page.$('[data-imp-asset="IMP-1"]'));
    await page.click('[data-action=imp-apply]');
    await page.waitForSelector('[data-asset="IMP-1"]');
    assert.match(await page.textContent('[data-asset="IMP-1"]'), /Imported tong/);
    assert.match(await page.textContent('[data-asset="PT-001"]'), /maintenance|صيانة/i);
    await page.click('[data-action=eq-tab][data-v=certs]');
    assert.match(await page.textContent('[data-testid=cert-table]'), /C-IMP/);
    assert.deepEqual(errors, []);
    await ctx.close();
    const o = await open();
    await loginMgmt(o.page, '4441', 'u_ops');
    await go(o.page, '#/m/people');
    assert.equal(await o.page.$('[data-action=imp-open]'), null, 'ops cannot import people');
    await o.ctx.close();
  });
  test('admin keeps the skill list in Settings; Dispatch ranks people with the needed skill; rig records needed skills', async () => {
    const { ctx, page, errors } = await open();
    await loginMgmt(page);
    await go(page, '#/m/settings');
    assert.match(await page.inputValue('#set-skills'), /Tong operator/);
    await go(page, '#/m/wbs');
    await page.evaluate(() => { const b = document.querySelector('[data-action=wbs-view][data-v=dispatch], [data-v=dispatch]'); b?.click(); });
    await page.waitForSelector('[data-testid=dp-skills]');
    await page.check('[data-dp-skill="Supervisor"]');
    await page.waitForTimeout(100);
    const first = await page.$eval('[data-dp-crew]', (x) => x.closest('label').textContent);
    assert.match(first, /Supervisor/, 'people with the skill are listed first');
    assert.deepEqual(errors, []);
    await ctx.close();
  });
});

describe('ERP stage 2 — crew certificates and leave (UI)', () => {
  const csv = (name, text) => ({ name, mimeType: 'text/csv', buffer: Buffer.from(text, 'utf8') });
  const st = (page, fn) => page.evaluate(`(() => { const st = window.__ops.store.get(); const d = st.data[st.activeId]; return (${fn})(d); })()`);
  test('HR approves a pending leave, adds one, imports crew certificates; alerts show on the crew page', async () => {
    const { ctx, page, errors } = await open();
    await loginMgmt(page, '4444', 'u_hr');
    await go(page, '#/m/crew');
    assert.ok(await page.$('[data-testid=leave-table]'));
    assert.match(await page.textContent('#main, main, body'), /H2S awareness/, 'certificate alerts on the crew page');
    await page.click('[data-leave="lv_2"] [data-action=lv-decide][data-v=Approved]');
    await page.waitForTimeout(100);
    assert.equal(await st(page, (d) => d.leaves.find((l) => l.id === 'lv_2').status), 'Approved');
    assert.ok(await st(page, (d) => d.leaves.find((l) => l.id === 'lv_2').decidedBy));
    // new leave for a person
    await page.click('[data-testid=lv-new]');
    await page.waitForSelector('[data-testid=leave-modal]');
    await page.selectOption('#lv-emp', 'emp_E1004');
    const d = await today(page);
    const later = await page.evaluate((x) => OpsCore.D.add(x, 40), d);
    await page.fill('#lv-from', later); await page.fill('#lv-to', later);
    await page.click('[data-testid=lv-save]');
    await page.waitForSelector('[data-testid=leave-modal]', { state: 'detached' });
    assert.ok(await st(page, (d) => d.leaves.some((l) => l.emp === 'emp_E1004')));
    // import crew certificates (Arabic headers), one by employee no. and one by name
    await page.click('[data-action=crew-tab][data-v=certs]');
    await page.click('[data-testid=cc-import]');
    await page.setInputFiles('#imp-file', csv('cc.csv', 'رقم الموظف,الاسم,نوع الشهادة,رقم الشهادة,تاريخ الانتهاء\nE1003,,Rigging,RG-1,2030-01-01\n,Nobody Here,Rigging,RG-2,2030-01-01\n'));
    await page.waitForSelector('[data-testid=imp-table]');
    await page.click('[data-action=imp-apply]');
    await page.waitForSelector('[data-testid=import-modal]', { state: 'detached' });
    assert.ok(await st(page, (d) => d.crewCerts.some((c) => c.number === 'RG-1' && c.emp === 'emp_E1003')));
    assert.match(await page.textContent('[data-testid=ccert-table]'), /RG-1/);
    assert.deepEqual(errors, []);
    await ctx.close();
  });
  test('HSE sees certificates only (no leave) and adds one; ops sees status without the details', async () => {
    const { ctx, page, errors } = await open();
    await loginMgmt(page, '4443', 'u_hse');
    await go(page, '#/m/crew');
    assert.equal(await page.$('[data-action=crew-tab][data-v=leave]'), null);
    assert.ok(await page.$('[data-testid=ccert-table]'));
    await page.click('[data-testid=cc-new]');
    await page.waitForSelector('[data-testid=ccert-modal]');
    await page.selectOption('#cc-emp', 'emp_E1002');
    await page.fill('[data-m=kind]', 'Working at height');
    await page.fill('[data-m=number]', 'WAH-9');
    await page.fill('[data-m=expires]', '2031-01-01');
    await page.click('[data-testid=cc-save]');
    await page.waitForSelector('[data-testid=ccert-modal]', { state: 'detached' });
    assert.match(await page.textContent('[data-testid=ccert-table]'), /WAH-9/);
    await page.click('[data-action=logout]');
    await loginMgmt(page, '4441', 'u_ops');
    await go(page, '#/m/crew');
    await page.click('[data-action=crew-tab][data-v=leave]');
    const leave = await page.textContent('[data-testid=leave-table]');
    assert.doesNotMatch(leave, /Family visit/, 'ops does not see the note');
    assert.equal(await page.$('[data-action=lv-decide]'), null);
    assert.equal(await page.$('[data-testid=lv-new]'), null);
    assert.equal(await page.$('[data-action=crew-tab][data-v=balance]'), null);
    await page.click('[data-action=crew-tab][data-v=certs]');
    const certs = await page.textContent('[data-testid=ccert-table]');
    assert.match(certs, /H2S awareness/);
    assert.doesNotMatch(certs, /H2S-1005|Training centre/, 'no numbers or issuers for ops');
    assert.equal(await page.$('[data-testid=cc-new]'), null);
    assert.deepEqual(errors, []);
    await ctx.close();
  });
  test('a technician sees his certificates (expired one flagged on Home) and requests leave in 3 steps', async () => {
    const { ctx, page, errors } = await open();
    await loginTech(page, 'E1005');
    assert.match(await page.textContent('[data-testid=f-alerts]'), /H2S/);
    await page.click('[data-testid=f-tile-certs]');
    assert.match(await page.textContent('[data-testid=f-certs]'), /H2S/);
    assert.ok((await page.$$('[data-testid=f-certs] .f-pill.bad')).length >= 1, 'expired shown in red with text');
    await go(page, '#/t/leave');
    await page.click('[data-testid=f-leave-new]');
    await page.click('[data-testid=f-lv-Annual]');
    const t = await today(page);
    const a = await page.evaluate((x) => OpsCore.D.add(x, 3), t), b = await page.evaluate((x) => OpsCore.D.add(x, 5), t);
    for (const x of [a, b]) {
      if (!(await page.$(`[data-action=f-lv-day][data-day="${x}"]`))) await page.click('[data-action=f-lv-mon] >> nth=1');
      await page.click(`[data-action=f-lv-day][data-day="${x}"]`);
    }
    assert.match(await page.textContent('[data-testid=f-lv-review]'), /3/);
    await page.click('[data-testid=f-lv-send]');
    await page.waitForSelector('[data-testid=f-done]');
    const mine = await st(page, (d) => d.leaves.filter((l) => l.emp === 'emp_E1005').map((l) => [l.status, l.from, l.to, l.type]));
    assert.deepEqual(mine, [['Pending', a, b, 'Annual']]);
    await page.click('[data-testid=f-done-ok]');
    await go(page, '#/t/leave');
    assert.ok(await page.$('[data-testid=f-leave-list] .f-pill.warn'), 'shown as waiting');
    assert.deepEqual(errors, []);
    await ctx.close();
  });
  test('dispatch warns about leave and expired certificates; the timesheet shows approved leave', async () => {
    const { ctx, page, errors } = await open();
    await loginMgmt(page);
    await go(page, '#/m/wbs');
    await page.click('[data-action=wbs-view][data-v=dispatch]');
    const d = await today(page);
    const day = await page.evaluate((x) => OpsCore.D.add(x, 12), d);
    await page.fill('#dp-schedule', `${day}T06:00`);
    await page.fill('#dp-end', await page.evaluate((x) => OpsCore.D.add(x, 2), day));
    await page.waitForSelector('[data-dp-issue="emp_E1008"]');
    assert.ok(await page.$('[data-dp-issue="emp_E1005"]'), 'expired certificate flagged');
    await page.fill('#dp-wbs', '1002');
    await page.check('input[data-dp-crew="emp_E1008"]');
    await page.waitForSelector('[data-testid=dp-issues]');
    let asked = '';
    page.once('dialog', (dl) => { asked = dl.message(); dl.dismiss(); });
    await page.click('[data-action=dispatch-open]');
    await page.waitForTimeout(100);
    assert.ok(asked, 'asks before dispatching someone on leave');
    assert.equal(await st(page, (d) => d.jobs.some((j) => j.wbs === '1002' && (j.crew || []).some((c) => (c.emp || c) === 'emp_E1008'))), false, 'not dispatched after No');
    await go(page, '#/m/timesheet');
    await page.fill('#ts-anchor', day); // a period that holds the seeded approved leave (today +10 … +20)
    await page.waitForTimeout(150);
    assert.ok(await page.$('[data-leave-day]'), 'approved leave days are marked in the grid');
    await go(page, '#/m/pob');
    await page.fill('#pob-date', day);
    await page.waitForTimeout(150);
    assert.match(await page.textContent('[data-testid=pob-leave]'), /E1008|8/);
    assert.deepEqual(errors, []);
    await ctx.close();
  });
});

describe('ERP stage 3 — clients & contracts, finance & invoicing, payroll (UI)', () => {
  const data = (page) => page.evaluate(() => window.__ops.store.data());
  const navPages = (page) => page.$$eval('.sidebar nav a', (as) => as.map((a) => a.getAttribute('href').replace('#/m/', '')));
  test('finance: invoice a completed job from its contract rates, issue, record payments, aging, export', async () => {
    const { ctx, page, errors } = await open();
    page.on('dialog', (d) => d.accept());
    await loginMgmt(page, '4445', 'u_fin');
    assert.deepEqual((await navPages(page)).filter((p) => ['clients', 'finance', 'payroll'].includes(p)), ['clients', 'finance', 'payroll']);
    await go(page, '#/m/finance');
    assert.match(await page.textContent('[data-testid=kpi-overdue]'), /\d/);
    const row = page.locator('[data-uninv]').first();
    const jobId = await row.getAttribute('data-uninv');
    await row.locator('[data-fin-job]').check();
    await page.click('[data-testid=fin-invoice]');
    await page.waitForSelector('[data-testid=invoice-modal]');
    assert.ok((await page.$$('[data-testid=lines-table] [data-line]')).length >= 1, 'lines from the rate card');
    assert.match(await page.textContent('[data-testid=inv-total]'), /[1-9]/);
    await page.click('[data-testid=inv-issue]');
    await page.waitForSelector('[data-testid=inv-pay]');
    const inv = (await data(page)).invoices.find((i) => (i.jobs || []).includes(jobId));
    assert.equal(inv.status, 'Issued'); assert.equal(inv.taxRate, 15);
    await page.fill('#inv-pay-amount', '1000');
    await page.click('[data-testid=inv-pay]');
    await page.waitForSelector('[data-testid=invoice-modal] [data-inv-state=partial]');
    await page.click('[data-testid=inv-pay]'); // the rest (prefilled with the balance)
    await page.waitForSelector('[data-testid=invoice-modal] [data-inv-state=paid]');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=inv-download]')]);
    assert.match(dl.suggestedFilename(), /INV-\d{4}-\d{4}\.html$/);
    await page.click('[data-action=modal-close] >> nth=0');
    assert.equal(await page.$(`[data-uninv="${jobId}"]`), null, 'invoiced job leaves the list');
    await page.click('[data-action=fin-tab][data-v=aging]');
    assert.ok(await page.isVisible('[data-testid=aging-table]'));
    await page.click('[data-action=fin-tab][data-v=profit]');
    assert.ok(await page.isVisible('[data-testid=profit-table]'));
    await page.click('[data-action=fin-tab][data-v=invoices]');
    const [x] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=fin-export]')]);
    assert.match(x.suggestedFilename(), /_invoices_.*\.xlsx$/);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  test('clients & CRM: a contract with a rate card, a contact and a follow-up; operations see contract dates only', async () => {
    const { ctx, page, errors } = await open();
    await loginMgmt(page);
    await go(page, '#/m/clients');
    assert.ok(await page.isVisible('[data-testid=clients-table]'));
    await page.click('[data-action=cl-tab][data-v=contracts]');
    await page.click('[data-testid=ct-new]');
    await page.fill('#ct-code', 'E2E-CTR');
    await page.fill('#ct-value', '50000');
    await page.click('[data-testid=ct-rate-add]');
    await page.fill('[data-rate="1"] [data-m="rates.1.item"]', 'Standby');
    await page.selectOption('[data-rate="1"] [data-m="rates.1.unit"]', 'day');
    await page.fill('[data-rate="1"] [data-m="rates.1.price"]', '2500');
    await page.click('[data-testid=ct-save]');
    const k = (await data(page)).contracts.find((c) => c.code === 'E2E-CTR');
    assert.ok(k && k.value === 50000 && k.rates.some((r) => r.unit === 'day' && r.price === 2500));
    await page.click('[data-action=cl-tab][data-v=contacts]');
    await page.click('[data-testid=ctc-new]');
    await page.fill('#ctc-name', 'E2E Contact');
    await page.click('[data-testid=ctc-save]');
    assert.ok((await data(page)).contacts.some((c) => c.name === 'E2E Contact'));
    await page.click('[data-action=cl-tab][data-v=activities]');
    await page.click('[data-testid=act-new]');
    await page.fill('#act-subject', 'E2E follow-up');
    await page.click('[data-testid=act-save]');
    const a = (await data(page)).activities.find((y) => y.subject === 'E2E follow-up');
    await page.click(`[data-act-done="${a.id}"]`); // the row re-renders on change, so click (not check)
    await page.waitForTimeout(100);
    assert.equal((await data(page)).activities.find((y) => y.id === a.id).done, true);
    await page.click('[data-action=logout]');
    await loginMgmt(page, '4441', 'u_ops');
    const nav = await navPages(page);
    assert.ok(nav.includes('clients') && !nav.includes('finance') && !nav.includes('payroll'));
    await go(page, '#/m/clients');
    await page.click('[data-action=cl-tab][data-v=contracts]');
    assert.ok(await page.isVisible('[data-testid=contracts-table]'));
    assert.ok(!(await page.textContent('[data-testid=contracts-table]')).includes('900,000'), 'no contract values for operations');
    assert.equal(await page.$('[data-testid=ct-new]'), null, 'operations do not add contracts');
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  test('payroll: HR prepares from the timesheet, finance approves and pays, exports and bank file; the technician sees his payslip', async () => {
    const { ctx, page, errors } = await open();
    page.on('dialog', (d) => d.accept());
    await loginMgmt(page, '4444', 'u_hr');
    await go(page, '#/m/payroll');
    const t = await today(page);
    const from = await page.evaluate((x) => OpsCore.D.add(x, -5), t);
    await page.fill('#pr-from', from);
    await page.fill('#pr-to', t);
    await page.click('[data-testid=pr-prepare]');
    await page.waitForSelector('[data-testid=pr-detail] [data-pr-state=Draft]');
    assert.ok((await page.$$('[data-testid=payroll-table] [data-pay-line]')).length >= 5);
    assert.equal(await page.$('[data-testid=pr-approve]'), null, 'HR does not approve its own payroll');
    const run = (await data(page)).payroll.find((r) => r.from === from);
    await page.fill('[data-pl="0.overtime"]', '250');
    await page.press('[data-pl="0.overtime"]', 'Tab');
    await page.waitForTimeout(150);
    assert.equal((await data(page)).payroll.find((r) => r.id === run.id).lines[0].overtime, 250);
    await page.click('[data-action=logout]');
    await loginMgmt(page, '4445', 'u_fin');
    await go(page, '#/m/payroll');
    await page.click(`[data-action=pr-pick][data-v="${run.id}"]`);
    await page.click('[data-testid=pr-approve]');
    await page.click('[data-testid=pr-paid]');
    await page.waitForSelector('[data-testid=pr-detail] [data-pr-state=Paid]');
    const [x] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=pr-export]')]);
    assert.match(x.suggestedFilename(), /_payroll_.*\.xlsx$/);
    const [b] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=pr-bank]')]);
    assert.match(b.suggestedFilename(), /_bank_transfer_.*\.xlsx$/);
    await page.click('[data-action=logout]');
    await loginTech(page);
    assert.equal(await page.$('[data-testid=f-tile-pay]'), null, 'no payslip button until the company turns it on');
    await page.evaluate(() => { const s = window.__ops.store; s.dispatch({ type: 'company/save', payload: { ...s.co(), fieldApp: { payslip: true } } }, { role: 'mgmt', level: 'admin' }); });
    await go(page, '#/t/home');
    await page.click('[data-testid=f-tile-pay]');
    await page.waitForSelector('[data-testid=f-pay]');
    assert.ok((await page.$$('[data-testid=f-pay] [data-action=pr-slip]')).length >= 1);
    const [s] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=f-pay] [data-action=pr-slip] >> nth=0')]);
    assert.match(s.suggestedFilename(), /_payslip_E1003_/);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  test('imports: pay data from a CSV with Arabic headers; a template downloads; settings set the invoice VAT', async () => {
    const { ctx, page, errors } = await open();
    await loginMgmt(page);
    await go(page, '#/m/payroll');
    await page.click('[data-testid=pay-import]');
    await page.waitForSelector('[data-testid=import-modal][data-what=pay]');
    const [tpl] = await Promise.all([page.waitForEvent('download'), page.click('[data-action=imp-template]')]);
    assert.match(tpl.suggestedFilename(), /pay_data_template\.xlsx$/);
    await page.setInputFiles('#imp-file', { name: 'pay.csv', mimeType: 'text/csv', buffer: Buffer.from('رقم الموظف,الراتب الأساسي,الآيبان\nE1001,7777,SA00 1111\nE9999,1,\n', 'utf8') });
    await page.waitForSelector('[data-testid=imp-counts]');
    await page.click('[data-action=imp-apply]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=import-modal]'));
    const e = (await data(page)).employees.find((y) => y.empNo === 'E1001');
    assert.deepEqual([e.salary, e.iban], [7777, 'SA001111']);
    await go(page, '#/m/settings');
    assert.ok(await page.isVisible('[data-testid=set-finance]'));
    await page.fill('#set-tax', '5');
    await page.press('#set-tax', 'Tab');
    await page.click('[data-action=save-company]');
    await page.waitForTimeout(100);
    assert.equal(await page.evaluate(() => window.__ops.store.co().finance.taxRate), 5);
    await go(page, '#/m/people');
    await page.click('[data-action=emp-open] >> nth=0');
    assert.ok(await page.isVisible('[data-testid=emp-pay]'), 'admins see the pay fields');
    assert.deepEqual(errors, []);
    await ctx.close();
  });
});
