// Four roles on the stand-in cloud (real server code), in Arabic and English:
// technician on a phone (company link + employee number), Operations supervisor, Workshop manager and admin on desktop.
// Each sees only its part; a technician's phone cannot read others, holds no financial data, cannot approve and
// cannot change a closed period — checked in the browser and against the real ops-sync function.
// Set SHOTS=1 to also save screenshots of each role to docs/screenshots/s6/.
// Run: npm run test:ops
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { OPS_HTML } from './load-core.mjs';
import { startMockSupabase } from './mock-supabase.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const OPS_DIR = path.dirname(OPS_HTML);
const SHOT_DIR = path.join(OPS_DIR, '..', 'docs', 'screenshots', 's6');
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const PC = { viewport: { width: 1366, height: 900 } };
let browser, web, sb, link, companyLink;

const go = (page, hash) => page.evaluate((h) => { location.hash = h; }, hash).then(() => page.waitForTimeout(150));
const errorsOf = (page) => { const errs = []; page.on('pageerror', (e) => errs.push(e.message)); return errs; };
const live = (page) => page.waitForFunction(() => window.__ops.live?.status === 'live', null, { timeout: 10000 });
const navPages = (page) => page.$$eval('.sidebar nav a', (as) => as.map((a) => a.getAttribute('href').replace('#/m/', '')));
const setOfficeLang = async (page, lang) => { if ((await page.getAttribute('html', 'lang')) !== lang) { await page.click('[data-action=toggle-lang] >> nth=0'); await page.waitForFunction((l) => document.documentElement.lang === l, lang); } };
const shot = async (page, name) => { if (!process.env.SHOTS) return; mkdirSync(SHOT_DIR, { recursive: true }); await page.waitForTimeout(300); await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) }); };
const PAY = /"(salary|dayRate|fixedAllow|bank|iban)"\s*:/;

async function cloudLogin(page, email, password, lang) {
  await page.goto(link);
  await page.waitForSelector('[data-testid=cloud-login]');
  await page.fill('#cloud-email', email);
  await page.fill('#cloud-password', password);
  await page.click('[data-action=cloud-login]');
  await page.waitForSelector('.app[data-view=mgmt]', { timeout: 20000 });
  await setOfficeLang(page, lang);
}
// the technician's phone talks to ops-sync directly with its own session: what would a modified app get away with?
const rawSync = (page, actions, since = null) => page.evaluate(async ([acts, s]) => {
  const st = window.__ops.store.get(), cid = st.activeId, cfg = st.prefs.cloud;
  const tok = JSON.parse(localStorage.getItem('ops:auth')).access_token;
  const r = await fetch(`${cfg.url.replace(/\/+$/, '')}/functions/v1/ops-sync`, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: cfg.anonKey, Authorization: `Bearer ${tok}` }, body: JSON.stringify({ companyId: cid, deviceId: 'probe', since: s, actions: acts }) });
  return { status: r.status, body: await r.json() };
}, [actions, since]);

before(async () => {
  web = http.createServer((req, res) => {
    const p = path.join(OPS_DIR, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!p.startsWith(OPS_DIR) || !existsSync(p)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': p.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/octet-stream' });
    res.end(readFileSync(p));
  });
  await new Promise((r) => web.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${web.address().port}/ops.html`;
  sb = await startMockSupabase();
  browser = await chromium.launch();
  const ctx = await browser.newContext(PC);
  const admin = await ctx.newPage();
  await admin.goto(base);
  await admin.click('[data-testid=role-mgmt]');
  await admin.fill('#login-id', 'Admin'); await admin.fill('#login-pass', '1234');
  await admin.click('[data-action=login-mgmt]');
  await go(admin, '#/m/io');
  await admin.selectOption('#sync-target', 'supabase');
  await admin.fill('#sync-url', sb.url);
  await admin.fill('#sync-anon', sb.anonKey);
  await admin.fill('#cloud-email', 'office@example.test');
  await admin.fill('#cloud-password', 'Office-Passw0rd');
  await admin.click('[data-action=cloud-signup]');
  await admin.waitForSelector('[data-action=cloud-reload]');
  await go(admin, '#/m/settings');
  await admin.waitForSelector('[data-testid=cloud-users] td');
  link = await admin.inputValue('#connect-link');
  await go(admin, '#/m/qr');
  await admin.waitForSelector('[data-testid=qr-poster] svg.qr', { timeout: 20000 });
  companyLink = await admin.$eval('[data-testid=qr-copy]', (x) => x.dataset.text);
  for (const [email, dept] of [['ops-sup@example.test', 'ops'], ['ws-mgr@example.test', 'workshop']]) {
    const u = sb.db.addUser(email, 'Super-12345');
    await sb.db.upsertMember({ company_id: 'co_demo', user_id: u.id, role: 'supervisor', dept, emp_id: null, display_name: email });
  }
  await ctx.close();
});
after(async () => { await browser?.close(); web?.close(); sb?.close(); });

for (const [lang, empNo] of [['ar', 'E1001'], ['en', 'E1004']]) {
  test(`${lang}: four roles — admin, Operations supervisor, Workshop manager (desktop) and a technician (phone) each see only their part; progress reaches Operations within 1 s`, async () => {
    const dir = lang === 'ar' ? 'rtl' : 'ltr';
    const admin = await (await browser.newContext(PC)).newPage();
    const ops = await (await browser.newContext(PC)).newPage();
    const ws = await (await browser.newContext(PC)).newPage();
    const phone = await (await browser.newContext(PHONE)).newPage();
    const errs = [admin, ops, ws, phone].map(errorsOf);

    // admin: the whole company, money included
    await cloudLogin(admin, 'office@example.test', 'Office-Passw0rd', lang);
    assert.equal(await admin.getAttribute('html', 'dir'), dir);
    const aNav = await navPages(admin);
    for (const p of ['dashboard', 'people', 'approvals', 'payroll', 'finance', 'settings']) assert.ok(aNav.includes(p), `admin sees ${p}`);
    await go(admin, '#/m/people');
    await admin.waitForSelector('[data-testid=qr-open]');
    await shot(admin, `${lang}-admin-people`);

    // Operations supervisor: field work and approvals, no money
    await cloudLogin(ops, 'ops-sup@example.test', 'Super-12345', lang);
    await live(ops);
    const oNav = await navPages(ops);
    assert.ok(oNav.includes('dashboard') && oNav.includes('approvals'), 'Operations sees the board and approvals');

    for (const p of ['payroll', 'finance', 'people', 'equipment']) assert.ok(!oNav.includes(p), `Operations does not see ${p}`);
    const oData = await ops.evaluate(() => window.__ops.store.data());
    assert.ok(!PAY.test(JSON.stringify(oData.employees)), 'no pay fields at Operations');
    assert.deepEqual([oData.payroll || [], oData.invoices || []], [[], []], 'no payroll or invoices at Operations');

    // Workshop manager: equipment and his own team, no field timesheets and no money
    await cloudLogin(ws, 'ws-mgr@example.test', 'Super-12345', lang);
    const wNav = await navPages(ws);
    for (const p of ['payroll', 'finance', 'people', 'timesheet', 'dashboard']) assert.ok(!wNav.includes(p), `Workshop does not see ${p}`);
    const wData = await ws.evaluate(() => window.__ops.store.data());
    assert.ok(!PAY.test(JSON.stringify(wData.employees)), 'no pay fields at the Workshop');
    assert.ok(!wData.ts?.emp_E1001 && !wData.techTs?.emp_E1001, 'no field technician days at the Workshop');
    await shot(ws, `${lang}-workshop`);

    // technician: one company link for everyone, then only his employee number
    await phone.goto(companyLink);
    await phone.waitForSelector('[data-testid=f-lang]');
    await phone.click(`[data-action=f-pick-lang][data-lang=${lang}]`);
    if (await phone.$('[data-testid=f-install]')) await phone.click('[data-testid=f-install-ok]');
    await shot(phone, `${lang}-phone-signin`);
    await phone.fill('#f-empno', empNo);
    await phone.click('[data-testid=f-login-go]');
    await phone.waitForSelector('.app[data-view=tech]', { timeout: 20000 });
    await live(phone);
    assert.equal(await phone.getAttribute('html', 'dir'), dir);
    assert.equal(await phone.$('[data-testid=f-tile-pay]'), null, 'no payslip tile');
    await shot(phone, `${lang}-phone-home`);

    // progress from the phone → the Operations board within 1 s
    await go(ops, '#/m/dashboard');
    const emp = `emp_${empNo}`;
    const n0 = await ops.evaluate((e) => (window.__ops.store.data().jobUpdates || []).filter((u) => u.emp === e).length, emp);
    await go(phone, '#/t/job');
    await phone.click('[data-testid=f-up-progress]');
    await phone.click('[data-testid=f-up-phase-running]');
    await phone.fill('[data-testid=f-up-note]', 'roles test: steady');
    await shot(phone, `${lang}-phone-progress`);
    await phone.click('[data-testid=f-up-send]');
    const t0 = Date.now();
    await ops.waitForFunction(([e, n]) => (window.__ops.store.data().jobUpdates || []).filter((u) => u.emp === e).length > n, [emp, n0], { timeout: 1000 });
    const ms = Date.now() - t0;
    console.log(`# ${lang} progress → Operations: ${ms} ms`);
    assert.ok(ms < 1000, `shown after ${ms} ms`);
    await ops.waitForFunction(() => /roles test: steady/.test(document.querySelector('[data-testid=field-updates]')?.textContent || ''));
    await shot(ops, `${lang}-ops-dashboard`);
    await phone.waitForSelector('[data-testid=f-done]');
    await phone.click('[data-testid=f-done-ok]');
    await phone.waitForSelector('[data-testid=f-up-mine]');
    await shot(phone, `${lang}-phone-job`);

    // ---- security: what the phone holds
    const mine = await phone.evaluate(() => window.__ops.store.data());
    assert.deepEqual(Object.keys(mine.ts || {}).filter((k) => k !== emp), [], 'only his own official days');
    assert.deepEqual(Object.keys(mine.techTs || {}).filter((k) => k !== emp), [], 'only his own record');
    assert.ok((mine.tsPeriods || []).every((r) => r.emp === emp), 'only his own periods');
    assert.ok((mine.jobUpdates || []).every((u) => u.emp === emp), 'only his own updates');
    assert.ok(!PAY.test(JSON.stringify(mine)), 'no salary, day rate, allowance, bank or IBAN anywhere on the phone');
    assert.deepEqual([mine.payroll || [], mine.invoices || []], [[], []], 'no payroll or invoices');
    for (const h of ['#/m/payroll', '#/m/approvals', '#/m/people']) { await go(phone, h); assert.ok(await phone.$('.app[data-view=tech]'), `${h} stays in the technician app`); }

    // ---- security: what the server lets a modified app do
    const snap = await rawSync(phone, []);
    assert.equal(snap.status, 200);
    const all = JSON.stringify(snap.body);
    assert.ok(!PAY.test(all), 'the server sends no pay fields to a technician');
    const sd = snap.body.snapshot?.data || {};
    assert.deepEqual(Object.keys(sd.ts || {}).filter((k) => k !== emp), [], 'the server sends only his own days');
    assert.deepEqual(sd.payroll || [], []);
    const per = await phone.evaluate((e) => { const s = window.__ops.store, x = s.data().employees.find((y) => y.id === e), g = s.get(); return OpsCore.periodForEmployee(g.companies[g.activeId], x, OpsCore.D.today()); }, emp);
    const closedDay = await phone.evaluate((f) => OpsCore.D.add(f, -1), per.from); // the previous pay period is closed
    const id = (k) => `probe-${lang}-${k}`;
    const r = await rawSync(phone, [
      { id: id('other'), type: 'ts/set', payload: { emp: 'emp_E1002', date: closedDay, entry: { c: 'AB' } } },
      { id: id('approve'), type: 'tper/decide', payload: { id: `${emp}:${per.from}`, emp, from: per.from, to: per.to, decision: 'approve', days: [] } },
      { id: id('pay'), type: 'payroll/status', payload: { id: 'x', status: 'Paid' } },
      { id: id('closed'), type: 'tday/set', payload: { emp, date: closedDay, c: 'P' } },
    ], snap.body.cursor);
    assert.equal(r.status, 200);
    const why = Object.fromEntries(r.body.rejected.map((x) => [x.id, x.reason]));
    assert.deepEqual(r.body.accepted, [], 'nothing accepted');
    assert.equal(why[id('other')], 'forbidden', 'cannot write another person');
    assert.equal(why[id('approve')], 'forbidden', 'cannot approve');
    assert.ok(why[id('pay')], 'cannot touch payroll');
    assert.equal(why[id('closed')], 'locked', 'cannot change a closed period');
    // the app itself refuses too, before anything is sent
    const local = await phone.evaluate(([e, d]) => window.__ops.store.dispatch({ type: 'tday/set', payload: { emp: 'emp_E1002', date: d, c: 'P' } }).error, [emp, closedDay]);
    assert.ok(local, 'the phone refuses another person\'s day');

    assert.deepEqual(errs.flat(), []);
    for (const p of [admin, ops, ws, phone]) await p.context().close();
  });
}
