// Technician phone + office together on the stand-in cloud (real server code + stand-in Realtime):
// certificates both ways and job updates (progress, delay, safety, help) — live, in Arabic and English.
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
  if (lang) { await page.waitForSelector('[data-testid=f-lang]'); await page.click(`[data-action=f-pick-lang][data-lang=${lang}]`); }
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
  await admin.fill('#login-pin', '1234');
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
  for (const [email, emp] of [['tech-ar@example.test', 'emp_E1001'], ['tech-en@example.test', 'emp_E1004']]) {
    await admin.fill('#inv-email', email);
    await admin.fill('#inv-password', 'Field-12345');
    await admin.selectOption('#inv-role', 'tech');
    await admin.selectOption('#inv-emp', emp);
    await admin.click('[data-action=cloud-invite]');
    await admin.waitForFunction((e) => document.querySelector('[data-testid=cloud-users]')?.textContent.includes(e), email);
  }
  link = await admin.inputValue('#connect-link');
  await ctx.close();
});
after(async () => { await browser?.close(); web?.close(); sb?.close(); });

test('certificates: office adds one → technician sees it within 1 s; technician adds one → office sees it', async () => {
  const office = await (await browser.newContext(PC)).newPage();
  const phone = await (await browser.newContext(PHONE)).newPage();
  const oErr = errorsOf(office), pErr = errorsOf(phone);
  await cloudLogin(office, 'office@example.test', 'Office-Passw0rd');
  await office.waitForSelector('.app[data-view=mgmt]');
  await cloudLogin(phone, 'tech-ar@example.test', 'Field-12345', 'ar');
  await phone.waitForSelector('.app[data-view=tech]');
  await go(phone, '#/t/certs');
  const before = await phone.$$eval('[data-testid=f-certs] [data-cert]', (l) => l.length);

  // office: Crew → Certificates → Add certificate for E1001
  await go(office, '#/m/crew');
  await office.click('[data-action=crew-tab][data-v=certs]');
  await office.click('[data-action=cc-new]');
  await office.selectOption('#cc-emp', 'emp_E1001');
  await office.fill('#cc-kind', 'Rigging level 2');
  await office.fill('#cc-expires', await office.evaluate(() => OpsCore.D.add(OpsCore.D.today(), 200)));
  const t0 = Date.now();
  await office.click('[data-testid=cc-save]');
  await phone.waitForFunction(() => /Rigging level 2/.test(document.querySelector('[data-testid=f-certs]')?.textContent || ''), null, { timeout: 5000 });
  const ms = Date.now() - t0;
  console.log(`# office → technician certificate: ${ms} ms`);
  assert.equal(await phone.$$eval('[data-testid=f-certs] [data-cert]', (l) => l.length), before + 1);
  assert.ok(ms < 1000, `shown after ${ms} ms`);

  // technician: + Add certificate → type → photo → office sees it
  await phone.click('[data-testid=f-cert-new]');
  await phone.click('[data-action=f-cert-kind] >> nth=0');
  const kind = await phone.textContent('.f-h2');
  const png = await phone.screenshot({ clip: { x: 0, y: 0, width: 200, height: 120 } });
  await phone.setInputFiles('[data-f-photo]', { name: 'c.png', mimeType: 'image/png', buffer: png });
  await phone.waitForSelector('[data-testid=f-done]');
  const t1 = Date.now();
  await office.waitForFunction(() => (window.__ops.store.data().crewCerts || []).some((c) => c.emp === 'emp_E1001' && c.submitted?.photo && !c.submitted.checked), null, { timeout: 5000 });
  console.log(`# technician → office certificate: ${Date.now() - t1} ms`);
  await go(office, '#/m/dashboard'); await go(office, '#/m/crew');
  await office.click('[data-action=crew-tab][data-v=certs]');
  await office.waitForSelector('[data-testid=cc-photo-new]');
  assert.ok(kind);
  assert.deepEqual([...oErr, ...pErr], []);
  await office.context().close(); await phone.context().close();
});

const setOfficeLang = async (page, lang) => { if ((await page.getAttribute('html', 'lang')) !== lang) { await page.click('.topbar [data-action=toggle-lang], [data-action=toggle-lang] >> nth=0'); await page.waitForFunction((l) => document.documentElement.lang === l, lang); } };
const storeHas = (page, fn, arg, timeout = 1000) => page.waitForFunction(fn, arg, { timeout });
const FIELD_TEXT = {
  ar: { done: 'تم', joints: /وصلة/, field: 'تحديثات الموقع', helpDone: 'تم ✓', offline: /دون|اتصال|لاحق/ },
  en: { done: 'Done', joints: /joints/, field: 'Field updates', helpDone: 'Done ✓', offline: /later|offline|online/i },
};

for (const [lang, email, emp] of [['ar', 'tech-ar@example.test', 'emp_E1001'], ['en', 'tech-en@example.test', 'emp_E1004']]) {
  test(`${lang}: job updates from the phone (progress, delay, safety + photo, help) reach the supervisor board live, the job card, HSE and the morning report`, async () => {
    const L = FIELD_TEXT[lang];
    const office = await (await browser.newContext(PC)).newPage();
    const phoneCtx = await browser.newContext(PHONE);
    const phone = await phoneCtx.newPage();
    const oErr = errorsOf(office), pErr = errorsOf(phone);
    await cloudLogin(office, 'office@example.test', 'Office-Passw0rd');
    await office.waitForSelector('.app[data-view=mgmt]');
    await setOfficeLang(office, lang);
    await live(office);
    await cloudLogin(phone, email, 'Field-12345', lang);
    await phone.waitForSelector('.app[data-view=tech]');
    await go(office, '#/m/dashboard');
    await office.waitForSelector('[data-testid=field-updates]');
    const ups = () => office.evaluate((e) => (window.__ops.store.data().jobUpdates || []).filter((u) => u.emp === e), emp);
    const n0 = (await ups()).length;
    const timed = async (label, fn) => { const t = Date.now(); await fn(); const ms = Date.now() - t; console.log(`# ${lang} ${label}: ${ms} ms`); assert.ok(ms < 1000, `${label} after ${ms} ms`); };

    // (a) today's progress: + + + → Send → "Done ✓"
    await go(phone, '#/t/job');
    await phone.click('[data-testid=f-up-progress]');
    const start = Number(await phone.textContent('[data-testid=f-up-value]'));
    for (let i = 0; i < 3; i++) await phone.click('[data-testid=f-up-plus]');
    await phone.click('[data-testid=f-up-minus]');
    assert.equal(Number(await phone.textContent('[data-testid=f-up-value]')), start + 2);
    await phone.click('[data-testid=f-up-send]');
    await phone.waitForSelector('[data-testid=f-done]');
    assert.match(await phone.textContent('[data-testid=f-done]'), new RegExp(L.done));
    await timed('progress → board', () => storeHas(office, ([e, n]) => (window.__ops.store.data().jobUpdates || []).filter((u) => u.emp === e).length > n, [emp, n0]));
    await office.waitForFunction((re) => new RegExp(re).test(document.querySelector('[data-testid=field-updates]')?.textContent || ''), L.joints.source);
    await phone.click('[data-testid=f-done-ok]');

    // (b) delay: reason → duration (+15 min) → Send
    await go(phone, '#/t/job');
    await phone.click('[data-testid=f-up-delay]');
    await phone.click('[data-testid=f-up-reason-weather]');
    await phone.click('[data-testid=f-up-plus]');
    await phone.click('[data-testid=f-up-send]');
    await phone.waitForSelector('[data-testid=f-done]');
    await timed('delay → board', () => storeHas(office, (e) => (window.__ops.store.data().jobUpdates || []).some((u) => u.emp === e && u.kind === 'delay' && u.reason === 'weather' && u.minutes === 75), emp));
    await office.waitForFunction(() => /⏳/.test(document.querySelector('#toasts')?.textContent || ''), null, { timeout: 2000 });
    await phone.click('[data-testid=f-done-ok]');

    // (c) safety: near miss + photo → an HSE report is created for review
    await go(phone, '#/t/job');
    await phone.click('[data-testid=f-up-hse]');
    await phone.click('[data-testid=f-up-type-nearMiss]');
    const png = await phone.screenshot({ clip: { x: 0, y: 0, width: 160, height: 120 } });
    await phone.setInputFiles('[data-f-hse]', { name: 'h.png', mimeType: 'image/png', buffer: png });
    await phone.waitForSelector('[data-testid=f-done]');
    await timed('safety → HSE report', () => storeHas(office, (e) => (window.__ops.store.data().hseReports || []).some((r) => r.emp === e && r.type === 'nearMiss' && r.photo && r.status === 'Open'), emp));
    await phone.click('[data-testid=f-done-ok]');
    await go(office, '#/m/hse');
    await office.waitForSelector('[data-testid=hse-reports] [data-testid=hsr-photo]');
    await office.click('[data-testid=hse-reports] [data-testid=hsr-review] >> nth=0');
    await storeHas(office, (e) => (window.__ops.store.data().hseReports || []).some((r) => r.emp === e && r.status === 'Reviewed'), emp, 3000);

    // (d) I need a tool → tongs → the office marks it done → the phone shows "Done ✓"
    await go(office, '#/m/dashboard');
    await go(phone, '#/t/job');
    await phone.click('[data-testid=f-up-help]');
    await phone.click('[data-testid=f-up-need-tool]');
    await phone.click('[data-testid=f-up-item-tongs]');
    await phone.waitForSelector('[data-testid=f-done]');
    await timed('help → board', () => office.waitForSelector('[data-testid=field-updates] [data-kind=help] [data-testid=fu-done]', { timeout: 1000 }));
    await office.click('[data-testid=field-updates] [data-kind=help] [data-testid=fu-done]');
    await phone.click('[data-testid=f-done-ok]');
    await go(phone, '#/t/job');
    await phone.waitForFunction((t) => (document.querySelector('[data-testid=f-up-mine]')?.textContent || '').includes(t), L.helpDone, { timeout: 3000 });

    // live feed, job card and morning report
    await office.click('[data-testid=live-btn]');
    const feed = await office.textContent('[data-testid=live-panel]');
    assert.match(feed, /🙋/); assert.match(feed, /⏳/);
    await office.click('[data-testid=live-btn]');
    const jobId = (await ups())[0].jobId;
    await office.evaluate((id) => { const b = document.createElement('button'); b.dataset.action = 'job-open'; b.dataset.id = id; document.body.append(b); b.click(); b.remove(); }, jobId);
    await office.waitForSelector('.modal [data-testid=job-updates]');
    assert.equal(await office.$$eval('.modal [data-testid=job-updates] [data-fu]', (l) => l.length) >= 4, true);
    await office.click('.modal [data-action=modal-close]');
    await office.click('[data-action=report-open]');
    const rep = await office.inputValue('#report-text');
    assert.ok(rep.includes(L.field), 'morning report has the field section');
    for (const ico of ['📈', '⏳', '🦺', '🙋']) assert.ok(rep.includes(ico), `report has ${ico}`);
    await office.click('.modal [data-action=modal-close]');

    // offline: saved on the phone, sent when back online
    await phoneCtx.setOffline(true);
    await go(phone, '#/t/job');
    await phone.click('[data-testid=f-up-progress]');
    await phone.click('[data-testid=f-up-plus]');
    await phone.click('[data-testid=f-up-send]');
    await phone.waitForSelector('[data-testid=f-done]');
    const offCount = (await ups()).length;
    await phone.waitForTimeout(800);
    assert.equal((await ups()).length, offCount, 'nothing reaches the office while offline');
    await phoneCtx.setOffline(false);
    await phone.evaluate(() => window.dispatchEvent(new Event('online')));
    await storeHas(office, ([e, n]) => (window.__ops.store.data().jobUpdates || []).filter((u) => u.emp === e).length > n, [emp, offCount], 10000);

    // no money on the phone: no payroll, invoices, salaries, bank details or job revenue
    const phoneData = await phone.evaluate(() => window.__ops.store.data());
    assert.ok(!(phoneData.invoices || []).length && !(phoneData.contracts || []).length, 'no invoices or contracts');
    assert.ok((phoneData.payroll || []).every((r) => r.lines.every((l) => l.emp === emp)), 'at most his own payslip line');
    const json = JSON.stringify(phoneData);
    for (const k of ['"salary"', '"iban"', '"bank"', '"revenue"']) assert.ok(!json.includes(k), `phone holds ${k}`);
    assert.ok(!(phoneData.jobUpdates || []).some((u) => u.emp !== emp), 'only own updates on the phone');
    assert.deepEqual([...oErr, ...pErr], []);
    await office.context().close(); await phoneCtx.close();
  });
}
