// Real-time in the browser (PART A): three windows — admin, operations supervisor, finance office — on the real app in
// cloud mode against the stand-in Supabase (Edge Function handler + Realtime server). A change shows up in the other
// windows within 1 s without pressing sync; the operations supervisor never receives payroll, pay or bank data.
// Run: npm run test:ops
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { OPS_HTML } from './load-core.mjs';
import { startMockSupabase } from './mock-supabase.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const OPS_DIR = path.dirname(OPS_HTML);
let browser, web, base, sb;

before(async () => {
  web = http.createServer((req, res) => {
    const p = path.join(OPS_DIR, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!p.startsWith(OPS_DIR) || !existsSync(p)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': p.endsWith('.html') ? 'text/html; charset=utf-8' : p.endsWith('.js') ? 'text/javascript' : 'application/octet-stream' });
    res.end(readFileSync(p));
  });
  await new Promise((r) => web.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${web.address().port}/ops.html`;
  sb = await startMockSupabase();
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); web?.close(); sb?.close(); });

const go = (page, hash) => page.evaluate((h) => { location.hash = h; }, hash).then(() => page.waitForTimeout(150));
const errorsOf = (page) => { const errs = []; page.on('pageerror', (e) => errs.push(e.message)); return errs; };
const live = (page) => page.waitForFunction(() => window.__ops.live?.status === 'live', null, { timeout: 8000 }).catch(async (e) => { console.log('LIVE?', await page.evaluate(() => JSON.stringify({ s: window.__ops.live.status, m: window.__ops.live.mode, r: window.__ops.live.rooms, sync: window.__ops.store.data().settings.sync }))); throw e; });

async function signIn(link, email, password) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const page = await ctx.newPage();
  const errors = errorsOf(page);
  await page.goto(link);
  await page.waitForSelector('[data-testid=cloud-login]');
  await page.fill('#cloud-email', email);
  await page.fill('#cloud-password', password);
  await page.click('[data-action=cloud-login]');
  await page.waitForSelector('.app[data-view=mgmt]');
  return { ctx, page, errors };
}

test('three windows: a change appears within 1 s; online now, feed and toast; the lower-permission window never gets pay data', async () => {
  // admin connects the demo company to the cloud
  const adminCtx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  await adminCtx.addInitScript(() => { window.open = () => null; });
  const admin = await adminCtx.newPage();
  const adminErrors = errorsOf(admin);
  await admin.goto(base);
  await admin.click('[data-testid=role-mgmt]');
  await admin.fill('#login-id', 'Admin'); await admin.fill('#login-pass', '1234');
  await admin.click('[data-action=login-mgmt]');
  await go(admin, '#/m/io');
  await admin.selectOption('#sync-target', 'supabase');
  await admin.fill('#sync-url', sb.url);
  await admin.fill('#sync-anon', sb.anonKey);
  await admin.fill('#cloud-email', 'boss.rt@example.test');
  await admin.fill('#cloud-password', 'Boss-Passw0rd');
  await admin.click('[data-action=cloud-signup]');
  await admin.waitForSelector('[data-action=cloud-reload]');
  const link = `${base}#connect=${Buffer.from(JSON.stringify({ u: sb.url, k: sb.anonKey })).toString('base64')}`;
  for (const [email, role, dept] of [['ops.rt@example.test', 'supervisor', 'ops'], ['fin.rt@example.test', 'viewer', 'finance']]) {
    const u = sb.db.addUser(email, 'Passw0rd-123');
    await sb.db.upsertMember({ company_id: 'co_demo', user_id: u.id, role, dept, emp_id: null, display_name: email });
  }
  const sup = await signIn(link, 'ops.rt@example.test', 'Passw0rd-123');
  const fin = await signIn(link, 'fin.rt@example.test', 'Passw0rd-123');
  await Promise.all([live(admin), live(sup.page), live(fin.page)]);

  // online now: each window sees the other two
  await admin.waitForFunction(() => document.querySelector('[data-testid=live-count]')?.textContent === '2', null, { timeout: 5000 });
  await admin.click('[data-testid=live-btn]');
  assert.equal((await admin.$$('[data-testid=live-person]')).length, 3);
  assert.equal(await sup.page.textContent('[data-testid=live-count]'), '2');

  // the admin moves a job to Standby on the board → the supervisor's screen updates within 1 s, with a toast
  await go(admin, '#/m/wbs');
  const jid = await admin.evaluate(() => window.__ops.store.data().jobs.find((j) => j.status !== 'Standby').id);
  await go(sup.page, '#/m/wbs');
  const t0 = Date.now();
  await admin.selectOption(`select[data-move="${jid}"]`, 'Standby');
  await sup.page.waitForFunction((id) => window.__ops.store.data().jobs.find((j) => j.id === id)?.status === 'Standby', jid, { timeout: 1000 });
  const ms = Date.now() - t0;
  console.log(`# realtime 3 windows: change visible in the supervisor window after ${ms} ms`);
  assert.ok(ms < 1000, `appeared after ${ms} ms`);
  await sup.page.waitForFunction(() => /⏳/.test(document.querySelector('#toasts')?.textContent || ''), null, { timeout: 2000 });
  await fin.page.waitForFunction((id) => window.__ops.store.data().jobs.find((j) => j.id === id)?.status === 'Standby', jid, { timeout: 1000 });

  // payroll and pay fields: finance and admin may read them, the operations supervisor may not — not even as a signal
  await admin.evaluate(async () => {
    const s = window.__ops.store, actor = { role: 'mgmt', level: 'admin', name: 'Boss' };
    const e = s.data().employees[0];
    s.dispatch({ type: 'emp/save', payload: { ...e, salary: 91919, bank: 'Fictional Test Bank', iban: 'EG000000000000000000077777' } }, actor);
    s.dispatch({ type: 'payroll/save', payload: { id: 'pr_rt', from: '2026-12-01', to: '2026-12-15', lines: [] } }, actor);
    await window.__ops.sync.flush({ force: true });
  });
  await fin.page.waitForFunction(() => (window.__ops.store.data().payroll || []).some((r) => r.id === 'pr_rt'), null, { timeout: 2000 });
  await sup.page.waitForTimeout(600);
  const supState = await sup.page.evaluate(() => JSON.stringify(window.__ops.store.data()));
  assert.ok(!supState.includes('pr_rt') && !supState.includes('91919') && !supState.includes('EG000000000000000000077777'), 'operations holds no payroll or pay data');
  const supWire = JSON.stringify(await sb.realtime.receivedBy('ops.rt@example.test'));
  assert.ok(!supWire.includes('payroll/save'), 'no payroll signal for operations');
  assert.ok(supWire.includes('job/save'), 'but it does get the job signal');
  const anyWire = JSON.stringify([...sb.realtime.sockets].map((s) => s.received));
  for (const secret of ['91919', 'Fictional Test Bank', 'EG000000000000000000077777']) assert.ok(!anyWire.includes(secret), `leaked ${secret}`);

  // activity feed in the finance window lists the job change, filterable to important events
  await fin.page.click('[data-testid=live-btn]');
  await fin.page.selectOption('[data-testid=live-filter]', 'important');
  assert.match(await fin.page.textContent('[data-testid=live-panel]'), /⏳/);

  // follow-me: the supervisor shares, finance follows to the timesheet, then stops
  await sup.page.click('[data-testid=live-btn]');
  await sup.page.check('[data-testid=live-share]');
  await fin.page.waitForSelector('[data-testid=live-follow]', { timeout: 3000 });
  await fin.page.click('[data-testid=live-follow]');
  await go(sup.page, '#/m/timesheet');
  await fin.page.waitForFunction(() => location.hash === '#/m/timesheet', null, { timeout: 2000 });
  await fin.page.click('[data-testid=follow-stop]');
  await go(sup.page, '#/m/dashboard');
  await fin.page.waitForTimeout(400);
  assert.equal(await fin.page.evaluate(() => location.hash), '#/m/timesheet', 'stopped following');

  assert.deepEqual(adminErrors, []);
  assert.deepEqual(sup.errors, []);
  assert.deepEqual(fin.errors, []);
  await Promise.all([adminCtx.close(), sup.ctx.close(), fin.ctx.close()]);
});
