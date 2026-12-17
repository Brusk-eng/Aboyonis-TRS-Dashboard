// Cloud sync end to end: admin device → stand-in Supabase (real handler code) → technician phone and back.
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
const { chromium, devices } = require('playwright');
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

test('admin connects the company, invites a technician; phone signs in, check-in syncs both ways; server refuses forbidden edits', async () => {
  // ---------- admin device: local PIN → connect to cloud (creates admin account, company, uploads snapshot)
  const adminCtx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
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
  await admin.fill('#cloud-email', 'boss@example.test');
  await admin.fill('#cloud-password', 'Boss-Passw0rd');
  await admin.click('[data-action=cloud-signup]');
  await admin.waitForSelector('[data-action=cloud-reload]');
  assert.ok(sb.db.company('co_demo'), 'company created in cloud');
  const snap = await sb.db.getSnapshot('co_demo');
  assert.equal(snap.snapshot.data.employees.length, 14, 'snapshot uploaded');
  assert.equal(JSON.stringify(snap.snapshot).includes('Boss-Passw0rd'), false);

  // invite technician E1003 and rename the company (synced action)
  await go(admin, '#/m/settings');
  await admin.waitForSelector('[data-testid=cloud-users] td');
  await admin.fill('#inv-email', 'tech2@example.test');
  await admin.fill('#inv-password', 'Tech-12345');
  await admin.selectOption('#inv-role', 'tech');
  await admin.selectOption('#inv-emp', 'emp_E1001');
  await admin.click('[data-action=cloud-invite]');
  await admin.waitForFunction(() => document.querySelector('[data-testid=cloud-users]')?.textContent.includes('tech2@example.test'));
  await admin.fill('#co-name-en', 'Cloud Co');
  await admin.fill('#co-name-ar', 'شركة السحابة');
  await admin.click('[data-action=save-company]');
  const link = await admin.inputValue('#connect-link');
  assert.match(link, /#connect=/);
  await go(admin, '#/m/io');
  await admin.click('[data-action=sync-now]');
  await admin.waitForFunction(() => window.__ops.store.data().outbox.length === 0);
  assert.equal(sb.db.company('co_demo').name.en, 'Cloud Co');

  // ---------- technician phone: connect link → cloud sign-in → pulls snapshot + later actions
  const phoneCtx = await browser.newContext({ ...devices['iPhone 13'] });
  const phone = await phoneCtx.newPage();
  const phoneErrors = errorsOf(phone);
  await phone.goto(link);
  await phone.waitForSelector('[data-testid=cloud-login]');
  assert.equal(await phone.$('[data-testid=role-mgmt]'), null, 'no PIN login on cloud devices');
  await phone.fill('#cloud-email', 'tech2@example.test');
  await phone.fill('#cloud-password', 'wrong-password');
  await phone.click('[data-action=cloud-login]');
  await phone.waitForSelector('[role=alert]');
  await phone.fill('#cloud-password', 'Tech-12345');
  await phone.click('[data-action=cloud-login]');
  await phone.waitForSelector('[data-testid=f-lang]');
  await phone.click('[data-action=f-pick-lang][data-lang=en]');
  if (await phone.$('[data-testid=f-install]')) await phone.click('[data-testid=f-install-ok]');
  await phone.waitForSelector('.app[data-view=tech]');
  assert.match(await phone.textContent('.field-top [data-brand=name]'), /شركة السحابة|Cloud Co/);
  assert.equal(await phone.$('[data-testid=f-tile-pay]'), null);

  const today = await phone.evaluate(() => OpsCore.D.today());
  await phone.evaluate(([d]) => window.__ops.store.dispatch({ type: 'ts/set', payload: { emp: 'emp_E1001', date: d, entry: null } }, { role: 'mgmt', level: 'admin' }), [today]).catch(() => {});
  await go(phone, '#/t/job');
  await phone.click('[data-testid=f-start]');
  await phone.waitForSelector('[data-testid=f-done]');
  await phone.waitForFunction(() => window.__ops.store.data().outbox.length === 0, null, { timeout: 8000 });
  const rows = await sb.db.listActions('co_demo', 0, 1000);
  assert.ok(rows.some((r) => r.type === 'ts/set' && r.payload.emp === 'emp_E1001' && r.payload.entry?.c === 'P' && /^\d\d:\d\d$/.test(r.payload.entry.start)), 'Start stored in cloud');

  // a tampered client (bypassing the UI) cannot edit someone else's timesheet: the server refuses it
  const tampered = await phone.evaluate(async (d) => {
    window.__ops.store.dispatch({ type: 'ts/set', payload: { emp: 'emp_E1002', date: d, entry: { c: 'AB' } } });
    return window.__ops.sync.flush({ force: true });
  }, today);
  assert.equal(tampered.ok, true);
  assert.deepEqual(tampered.rejected.map((r) => r.reason), ['forbidden']);
  assert.equal((await sb.db.listActions('co_demo', 0, 1000)).some((r) => r.payload.emp === 'emp_E1002' && r.payload.entry?.c === 'AB'), false);

  // ---------- back on the admin device: pull shows the technician's check-in
  await admin.click('[data-action=sync-now]');
  await go(admin, '#/m/timesheet');
  await admin.waitForFunction(([d]) => !!window.__ops.store.data().ts.emp_E1001?.[d]?.start, [today], { timeout: 5000 });
  assert.doesNotMatch(await admin.textContent(`td[data-emp="emp_E1002"][data-date="${today}"]`), /AB/);

  // sign-out keeps the device in cloud mode; the session needs the server account again
  await phone.click('[data-testid=f-done-ok]');
  await go(phone, '#/t/help');
  await phone.click('[data-testid=f-logout]');
  await phone.waitForSelector('[data-testid=cloud-login]');
  assert.deepEqual(adminErrors, []);
  assert.deepEqual(phoneErrors, []);
  await adminCtx.close();
  await phoneCtx.close();
});
