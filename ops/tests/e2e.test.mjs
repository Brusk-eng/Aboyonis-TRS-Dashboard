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
async function loginTech(page, empNo = 'E1003', pin = '0000') {
  await page.click('[data-testid=role-tech]');
  await page.selectOption('#login-emp', `emp_${empNo}`);
  await page.fill('#login-tech-pin', pin);
  await page.click('[data-action=login-tech]');
  await page.waitForSelector('.app[data-view=tech]');
}
const go = (page, hash) => page.evaluate((h) => { location.hash = h; }, hash).then(() => page.waitForTimeout(150));
const today = (page) => page.evaluate(() => OpsCore.D.today());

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
    assert.match(await page.textContent('.topbar [data-brand=name]'), /دلتا|Delta/);
    assert.ok((await page.getAttribute('.topbar [data-brand=logo]', 'src')).startsWith('data:image/png'));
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

  test('technician check-in appears in the management matrix and POB (same tab)', async () => {
    const { ctx, page } = await open();
    await loginTech(page, 'E1003');
    const pobBefore = await page.evaluate(() => { const s = OpsCore; const st = JSON.parse(localStorage.getItem(s.KEY_GLOBAL)); return st.activeId; });
    assert.ok(pobBefore);
    await go(page, '#/t/checkin');
    await page.click('[data-code=P]');
    await page.click('[data-bonus=BONUS]');
    await page.click('[data-bonus=FOOD]');
    assert.equal((await page.textContent('[data-testid=code-preview]')).trim(), 'JBFS');
    await page.click('[data-action=checkin-save]');
    await page.waitForSelector('.toast');
    await page.click('[data-action=logout]');
    await loginMgmt(page);
    await go(page, '#/m/timesheet');
    const d = await today(page);
    const cell = await page.textContent(`td[data-emp="emp_E1003"][data-date="${d}"]`);
    assert.equal(cell.trim(), 'JBFS', 'P + bonus + food shows as the company code');
    await ctx.close();
  });

  test('two windows stay in sync live (BroadcastChannel / storage)', async () => {
    const { ctx, page: mgmt } = await open();
    await loginMgmt(mgmt);
    await go(mgmt, '#/m/timesheet');
    const tech = await ctx.newPage();
    await tech.goto(base);
    await loginTech(tech, 'E1008');
    await go(tech, '#/t/checkin');
    await tech.click('[data-code=SL]');
    await tech.click('[data-action=checkin-save]');
    const d = await today(mgmt);
    await mgmt.waitForFunction(([d]) => /SL/.test(document.querySelector(`td[data-emp="emp_E1008"][data-date="${d}"]`)?.textContent || ''), [d], { timeout: 5000 });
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
    assert.equal(await page.$$eval('table.matrix tbody tr', (r) => r.length), 1);
    await go(page, '#/m/summary');
    await page.fill('#ts-search', 'E1007');
    const alOut = await page.textContent('tr[data-emp="emp_E1007"] [data-col="AL_OUT"]');
    const p = await page.textContent('tr[data-emp="emp_E1007"] [data-col="P"]');
    await page.click('[data-action=logout]');
    await loginTech(page, 'E1007');
    await go(page, '#/t/history');
    assert.equal(await page.textContent('[data-total="AL_OUT"]'), alOut);
    assert.equal(await page.textContent('[data-total="P"]'), p);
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
    await page.fill('[data-bonusf="0:symbol"]', 'B');
    await page.fill('[data-bonusf="1:symbol"]', 'F');
    await page.fill('[data-combof="0:symbol"]', 'BF');
    await page.fill('[data-combof="1:symbol"]', 'B');
    await page.fill('[data-combof="2:symbol"]', 'F');
    await page.click('[data-action=save-company]');
    await page.waitForTimeout(200);
    await go(page, '#/m/timesheet');
    const d = await today(page);
    const cell = (await page.textContent(`td[data-emp="emp_E1001"][data-date="${d}"]`)).trim();
    assert.equal(cell, 'BF', 'P + bonus + food shows the company symbol');
    assert.match(await page.textContent('.legend'), /BF/);
    await go(page, '#/m/io');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-export="timesheet:csv"]')]);
    const csv = readFileSync(await dl.path(), 'utf8');
    assert.ok(csv.includes(',BF') && !csv.includes('JBFS'));
    assert.deepEqual(errors, []);
    await ctx.close();
  });
});

describe('Two-way WhatsApp hub', () => {
  test('management → crew dispatch opens wa.me with the job brief', async () => {
    const { ctx, page } = await open();
    await loginMgmt(page);
    await go(page, '#/m/whatsapp');
    await page.selectOption('#wa-job', 'job_NESR-C01-RIG101-001');
    await page.selectOption('#wa-template', 'dispatch');
    const text = await page.inputValue('#wa-text');
    assert.ok(text.includes('NESR-C01-RIG101-001'), 'WBS in message');
    assert.ok(text.split('\n')[0].includes('أبويونس'), 'company name on first line');
    assert.ok(text.includes('خالد القحطاني'), 'crew listed');
    await page.fill('#wa-text', `${text}\nExtra line`);
    await page.click('[data-action=wa-send]');
    const opened = await page.evaluate(() => window.__opened);
    assert.equal(opened.length, 1);
    assert.match(opened[0], /^https:\/\/wa\.me\/966500000001\?text=/);
    assert.ok(decodeURIComponent(opened[0]).includes('Extra line'));
    await ctx.close();
  });

  test('technician → management status report includes ID, WBS and codes', async () => {
    const { ctx, page } = await open();
    await loginTech(page, 'E1001');
    await go(page, '#/t/report');
    await page.selectOption('#wa-template', 'status');
    const text = await page.inputValue('#wa-text');
    for (const s of ['E1001', 'NESR-C01-RIG101-001', 'JBFS']) assert.ok(text.includes(s), s);
    await page.click('[data-action=wa-send]');
    const opened = await page.evaluate(() => window.__opened);
    assert.match(opened[0], /^https:\/\/wa\.me\/966500000000\?text=/);
    await ctx.close();
  });
});

describe('Responsive, i18n & print (U1, U3, U4)', () => {
  test('phone layout: no horizontal scroll, large touch targets in the technician view', async () => {
    const { ctx, page, errors } = await open({ ...devices['iPhone 13'] });
    await loginTech(page);
    await go(page, '#/t/checkin');
    const ow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(ow <= 0, `overflow ${ow}`);
    const h = await page.$eval('[data-code=P]', (b) => b.getBoundingClientRect().height);
    assert.ok(h >= 56, `button height ${h}`);
    await page.click('[data-action=logout]');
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
