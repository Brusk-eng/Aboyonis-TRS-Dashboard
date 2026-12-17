// Daily alerts end to end on the stand-in cloud (real server code + stand-in Realtime):
// a technician's phone sends 5 kinds of events → an Operations supervisor on another device gets them live (bell,
// pop-up), opens the day page, filters, opens an alert and lands on the record; a member without the right sees none.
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
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const PC = { viewport: { width: 1366, height: 900 } };
let browser, web, base, sb, link;

const go = (page, hash) => page.evaluate((h) => { location.hash = h; }, hash).then(() => page.waitForTimeout(150));
const errorsOf = (page) => { const errs = []; page.on('pageerror', (e) => errs.push(e.message)); return errs; };
const live = (page) => page.waitForFunction(() => window.__ops.live?.status === 'live', null, { timeout: 10000 });
async function cloudLogin(page, email, password, lang) {
  await page.goto(link);
  await page.waitForSelector('[data-testid=cloud-login]');
  await page.fill('#cloud-email', email);
  await page.fill('#cloud-password', password);
  await page.click('[data-action=cloud-login]');
  if (lang) { await page.waitForSelector('[data-testid=f-lang]'); await page.click(`[data-action=f-pick-lang][data-lang=${lang}]`); if (await page.$('[data-testid=f-install]')) await page.click('[data-testid=f-install-ok]'); }
}

before(async () => {
  web = http.createServer((req, res) => {
    const p = path.join(OPS_DIR, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!p.startsWith(OPS_DIR) || !existsSync(p)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': p.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/octet-stream' });
    res.end(readFileSync(p));
  });
  await new Promise((r) => web.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${web.address().port}/ops.html`;
  sb = await startMockSupabase();
  browser = await chromium.launch();
  const ctx = await browser.newContext(PC);
  const admin = await ctx.newPage();
  await admin.goto(base);
  await admin.click('[data-testid=role-mgmt]');
  await admin.fill('#login-id', 'Admin'); await admin.fill('#login-pass', '1234');
  await admin.click('[data-action=login-mgmt]');
  // E1001 works for Operations and has no approver in Finance: the Finance supervisor must receive nothing
  await admin.evaluate(() => { const s = window.__ops.store, e = s.data().employees.find((x) => x.id === 'emp_E1001'); s.dispatch({ type: 'emp/save', payload: { ...e, team: 'operations', approver: '', approver2: '' } }, { role: 'mgmt', level: 'admin' }); });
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
  await admin.fill('#inv-email', 'tech@example.test');
  await admin.fill('#inv-password', 'Field-12345');
  await admin.selectOption('#inv-role', 'tech');
  await admin.selectOption('#inv-emp', 'emp_E1001');
  await admin.click('[data-action=cloud-invite]');
  await admin.waitForFunction(() => document.querySelector('[data-testid=cloud-users]')?.textContent.includes('tech@example.test'));
  for (const [email, dept] of [['ops-sup@example.test', 'ops'], ['fin-sup@example.test', 'finance'], ['ws-sup@example.test', 'workshop']]) {
    const u = sb.db.addUser(email, 'Super-12345');
    await sb.db.upsertMember({ company_id: 'co_demo', user_id: u.id, role: 'supervisor', dept, emp_id: null, display_name: email });
  }
  link = await admin.inputValue('#connect-link');
  await ctx.close();
});
after(async () => { await browser?.close(); web?.close(); sb?.close(); });

/** The technician's phone sends events through its own app store, then syncs (the same path as its buttons). */
const send = (phone, list) => phone.evaluate(async (items) => {
  const s = window.__ops.store, me = s.data().employees.find((e) => e.id === 'emp_E1001');
  const job = s.data().jobs.find((j) => (j.crew || []).some((c) => c.emp === me.id)) || s.data().jobs[0];
  const today = OpsCore.D.today();
  for (const [type, p] of items) {
    const payload = type === 'jobu/save' ? { id: OpsCore.uid('ju'), jobId: job?.id || 'job_x', wbs: job?.wbs || '', site: job?.site || '', emp: me.id, date: today, at: new Date().toISOString(), ...p } : { emp: me.id, ...p };
    if (type === 'tday/set') { const g = s.get(); payload.date = OpsCore.D.add(OpsCore.periodForEmployee(g.companies[g.activeId], me, today).to, 1); } // his next period is open
    const r = s.dispatch({ type, payload }, { role: 'tech', empId: me.id, name: me.empNo });
    if (!r.ok) throw new Error(`${type}: ${r.error}`);
  }
  return window.__ops.sync.flush({ force: true, online: true });
}, list);

test('technician sends 5 kinds of events → the supervisor gets them live, filters the day, opens one and lands on the record; no right, no alerts', async () => {
  const office = await (await browser.newContext(PC)).newPage();
  const phone = await (await browser.newContext(PHONE)).newPage();
  const oErr = errorsOf(office), pErr = errorsOf(phone);
  await cloudLogin(office, 'ops-sup@example.test', 'Super-12345');
  await office.waitForSelector('.app[data-view=mgmt]');
  await live(office);
  await office.waitForFunction(() => window.__ops.store.data().alerts !== undefined || true);
  await cloudLogin(phone, 'tech@example.test', 'Field-12345', 'en');
  await phone.waitForSelector('.app[data-view=tech]');

  const bell = () => office.evaluate(() => Number(document.querySelector('[data-testid=alert-bell] .bell-n')?.textContent || 0));
  const n0 = await bell();
  const t0 = Date.now();
  const r = await send(phone, [
    ['jobu/save', { kind: 'start' }],
    ['jobu/save', { kind: 'progress', phase: 'running', joints: 24, note: 'half way down' }],
    ['jobu/save', { kind: 'delay', reason: 'weather', minutes: 90 }],
    ['jobu/save', { kind: 'hse', type: 'nearMiss', note: 'dropped wrench' }],
    ['jobu/save', { kind: 'help', need: 'tool', item: 'tongs' }],
    ['tday/set', { c: 'P', note: 'stayed late' }],
    ['leave/request', { id: 'lv_alert_1', type: 'Annual', from: '2027-02-01', to: '2027-02-03', note: 'family visit' }],
  ]);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(r.rejected, []);
  // live: the bell counts them and a pop-up shows (no reload)
  await office.waitForFunction((n) => Number(document.querySelector('[data-testid=alert-bell] .bell-n')?.textContent || 0) >= n + 7, n0, { timeout: 5000 });
  console.log(`# phone → supervisor bell: ${Date.now() - t0} ms`);
  await office.waitForFunction(() => /🦺|🔔/.test(document.querySelector('#toasts')?.textContent || ''), null, { timeout: 3000 });
  assert.equal(await office.evaluate(() => performance.getEntriesByType('navigation').length), 1, 'no page reload');

  // the day page: counts at the top, safety stands out, chronological
  await go(office, '#/m/notif');
  await office.waitForSelector('[data-testid=nf-item]');
  const types = await office.$$eval('[data-testid=nf-item]', (l) => l.map((x) => x.dataset.type));
  assert.deepEqual(types, ['start', 'progress', 'delay', 'safety', 'help', 'timesheet', 'leave']);
  assert.equal(Number(await office.textContent('[data-testid=nf-k-total] .kpi-value')), 7);
  assert.equal(Number(await office.textContent('[data-testid=nf-k-safety] .kpi-value')), 1);
  assert.equal(Number(await office.textContent('[data-testid=nf-k-delay] .kpi-value')), 1);
  assert.equal(Number(await office.textContent('[data-testid=nf-k-decide] .kpi-value')), 2, 'the help request and the leave request need a decision');
  assert.equal(await office.getAttribute('[data-testid=nf-item][data-type=safety]', 'data-prio'), 'high');
  assert.match(await office.textContent('[data-testid=nf-item][data-type=progress]'), /half way down/);

  // filters: safety only → one; by technician grouping; back to all
  await office.selectOption('[data-testid=nf-f-type]', 'safety');
  assert.equal(await office.locator('[data-testid=nf-item]').count(), 1);
  await office.selectOption('[data-testid=nf-f-type]', '');
  await office.check('[data-testid=nf-f-decide]');
  assert.deepEqual(await office.$$eval('[data-testid=nf-item]', (l) => l.map((x) => x.dataset.type)), ['help', 'leave']);
  await office.uncheck('[data-testid=nf-f-decide]');
  await office.click('[data-testid=nf-g-emp]');
  assert.equal(await office.locator('[data-testid=nf-group]').count(), 1);
  await office.click('[data-testid=nf-g-time]');

  // open the delay → WBS & Jobs with the job open and highlighted, then back to the alerts
  await office.click('[data-testid=nf-item][data-type=delay] [data-testid=nf-open]');
  await office.waitForFunction(() => location.hash === '#/m/wbs');
  await office.waitForSelector('#modal-root .modal.nf-hl');
  await office.waitForSelector('[data-testid=nf-back]');
  await office.click('[data-testid=nf-back]');
  await office.waitForFunction(() => location.hash === '#/m/notif');
  assert.equal(await office.getAttribute('[data-testid=nf-item][data-type=delay]', 'data-state'), 'read', 'opened = read');

  // open the timesheet day → the technician's period in Approvals with that day highlighted
  await office.click('[data-testid=nf-item][data-type=timesheet] [data-testid=nf-open]');
  await office.waitForFunction(() => location.hash === '#/m/approvals');
  await office.waitForSelector('tr.nf-hl[data-day]');
  await office.click('[data-testid=nf-back]');
  await office.waitForSelector('[data-testid=nf-item]');

  // handled + mark all read, kept on the server for this account
  await office.click('[data-testid=nf-item][data-type=help] [data-testid=nf-handled]');
  await office.click('[data-testid=nf-read-all]');
  await office.waitForFunction(() => ![...document.querySelectorAll('[data-testid=nf-item]')].some((x) => x.dataset.state === 'new'));
  await office.waitForTimeout(300);
  const states = sb.db.alertRows('co_demo').length;
  assert.equal(states, 7);
  assert.equal(await bell(), 0);

  // CSV of the day
  const [dl] = await Promise.all([office.waitForEvent('download'), office.click('[data-testid=nf-csv]')]);
  const csv = readFileSync(await dl.path(), 'utf8');
  assert.match(csv, /dropped wrench|Near miss|شبه حادثة/);

  // no right: Finance (not his approver) and the Workshop (not his team) receive nothing — on screen and from the server
  for (const email of ['fin-sup@example.test', 'ws-sup@example.test']) {
    const other = await (await browser.newContext(PC)).newPage();
    const xErr = errorsOf(other);
    await cloudLogin(other, email, 'Super-12345');
    await other.waitForSelector('.app[data-view=mgmt]');
    await go(other, '#/m/notif');
    await other.waitForSelector('[data-testid=nf-empty]');
    assert.equal(await other.locator('[data-testid=nf-item]').count(), 0, email);
    const fromServer = await other.evaluate(async ([url, key]) => {
      const tok = JSON.parse(localStorage.getItem('ops:auth') || '{}').access_token;
      const res = await fetch(`${url}/functions/v1/ops-sync`, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: key, Authorization: `Bearer ${tok}` }, body: JSON.stringify({ companyId: 'co_demo', kind: 'alerts', day: OpsCore.D.today() }) });
      return { status: res.status, n: ((await res.json()).alerts || []).length };
    }, [sb.url, sb.anonKey]);
    assert.deepEqual(fromServer, { status: 200, n: 0 }, `${email}: the server returns none`);
    assert.deepEqual(xErr, []);
    await other.context().close();
  }
  assert.deepEqual([...oErr, ...pErr], []);
  await office.context().close(); await phone.context().close();
});

test('one device, no cloud: a technician tab sends an event → the office tab shows it at once; the technician app has no alerts page', async () => {
  const ctx = await browser.newContext(PC);
  const office = await ctx.newPage();
  const errs = errorsOf(office);
  await office.goto(base);
  await office.click('[data-testid=role-mgmt]');
  await office.fill('#login-id', 'Admin'); await office.fill('#login-pass', '1234');
  await office.click('[data-action=login-mgmt]');
  await office.waitForSelector('.app[data-view=mgmt]');
  await go(office, '#/m/notif');
  const n0 = await office.locator('[data-testid=nf-item]').count();
  const tech = await ctx.newPage();
  await tech.goto(base);
  await tech.waitForFunction(() => !!window.__ops);
  await tech.evaluate(() => { const s = window.__ops.store, me = s.data().employees.find((e) => e.id === 'emp_E1003'); const r = s.dispatch({ type: 'jobu/save', payload: { id: OpsCore.uid('ju'), jobId: s.data().jobs[0].id, wbs: s.data().jobs[0].wbs, site: s.data().jobs[0].site || '', emp: me.id, date: OpsCore.D.today(), at: new Date().toISOString(), kind: 'hse', type: 'incident', note: 'hand injury' } }, { role: 'tech', empId: me.id, name: me.empNo }); if (!r.ok) throw new Error(r.error); });
  await office.waitForFunction((n) => document.querySelectorAll('[data-testid=nf-item]').length > n, n0, { timeout: 3000 });
  assert.equal(await office.getAttribute('[data-testid=nf-item][data-type=safety]', 'data-prio'), 'high');
  await office.waitForFunction(() => /🦺/.test(document.querySelector('#toasts')?.textContent || ''));
  // an office action (closing the update) raises no alert
  const before = await office.evaluate(() => window.__ops.store.data().alerts.length);
  await office.evaluate(() => { const s = window.__ops.store, u = s.data().jobUpdates.find((x) => x.note === 'hand injury'); s.dispatch({ type: 'jobu/save', payload: { ...u, status: 'Done' } }, { role: 'mgmt', level: 'admin', name: 'Admin' }); });
  assert.equal(await office.evaluate(() => window.__ops.store.data().alerts.length), before);
  // a snapshot (backup / cloud upload) never carries this device's alerts
  assert.equal(await office.evaluate(() => { const g = window.__ops.store.get(); return 'alerts' in OpsCore.snapshot(g, g.activeId).data; }), false);
  assert.deepEqual(errs, []);
  await ctx.close();
});
