// Technician field app on a phone (390 px) over a slow network, in Arabic and English:
// sign in, start / finish the job, request leave, send a certificate photo, work offline then sync.
// Also: accessibility (axe-core, contrast, touch targets, labels).
// Run: npm run test:ops
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { OPS_HTML } from './load-core.mjs';
import { startMockSupabase } from './mock-supabase.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const AXE = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const OPS_DIR = path.dirname(OPS_HTML);
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true };
// a slow mobile link: 150 ms round trip, ~200 KB/s down, ~90 KB/s up
const SLOW = { offline: false, latency: 150, downloadThroughput: 200 * 1024, uploadThroughput: 90 * 1024 };
const TECHS = { ar: { emp: 'E1001', email: 'field-ar@example.test' }, en: { emp: 'E1004', email: 'field-en@example.test' } };
const PASSWORD = 'Field-12345';

let browser, web, base, sb, link;

const go = (page, hash) => page.evaluate((h) => { location.hash = h; }, hash).then(() => page.waitForTimeout(150));
const errorsOf = (page) => { const errs = []; page.on('pageerror', (e) => errs.push(e.message)); return errs; };
const outbox = (page) => page.evaluate(() => window.__ops.store.data().outbox.length);
const synced = (page) => page.waitForFunction(() => window.__ops.store.data().outbox.length === 0, null, { timeout: 20000 });

async function phone() {
  const ctx = await browser.newContext({ ...PHONE });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', SLOW);
  return { ctx, page, errors: errorsOf(page) };
}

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

  // office: connect the (fictional demo) company to the stand-in cloud and invite two technicians
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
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
  for (const t of Object.values(TECHS)) {
    await admin.fill('#inv-email', t.email);
    await admin.fill('#inv-password', PASSWORD);
    await admin.selectOption('#inv-role', 'tech');
    await admin.selectOption('#inv-emp', `emp_${t.emp}`);
    await admin.click('[data-action=cloud-invite]');
    await admin.waitForFunction((e) => document.querySelector('[data-testid=cloud-users]')?.textContent.includes(e), t.email);
  }
  link = await admin.inputValue('#connect-link');
  await ctx.close();
});
after(async () => { await browser?.close(); web?.close(); sb?.close(); });

for (const lang of ['ar', 'en']) {
  const T = TECHS[lang];
  describe(`Technician app at 390 px on a slow network (${lang})`, () => {
    test(`${lang}: sign-in with the employee number only, keep me signed in survives a reload`, async () => {
      const { ctx, page, errors } = await phone();
      await page.goto(base);
      await page.click('[data-testid=role-tech]');
      await page.waitForSelector('[data-testid=f-lang]');
      await page.click(`[data-action=f-pick-lang][data-lang=${lang}]`);
      if (await page.$('[data-testid=f-install]')) await page.click('[data-testid=f-install-ok]');
      assert.equal(await page.getAttribute('html', 'dir'), lang === 'ar' ? 'rtl' : 'ltr');
      assert.equal(await page.$('[data-f-emp]'), null, 'no public name list');
      await page.click('[data-testid=f-keep]');
      await page.fill('#f-empno', 'X0000');
      await page.click('[data-testid=f-login-go]');
      await page.waitForFunction(() => document.querySelector('[data-testid=f-login-err]')?.textContent.trim());
      assert.equal(await page.$('.app[data-view=tech]'), null, 'an unknown number does not sign in');
      await page.fill('#f-empno', ` ${T.emp.toLowerCase()} `);
      await page.press('#f-empno', 'Enter');
      await page.waitForSelector('.app[data-view=tech]');
      assert.equal(await page.$('[data-testid=f-tile-pay]'), null, 'no payslip in the technician app');
      for (const k of ['job', 'days', 'leave', 'certs']) assert.ok(await page.$(`[data-testid=f-tile-${k}]`), k);
      await page.reload();
      await page.waitForSelector('.app[data-view=tech]', { timeout: 20000 });
      assert.equal(await page.getAttribute('html', 'lang'), lang, 'language remembered');
      // one tap switches the language
      await page.click('.field-top [data-action=f-lang]');
      assert.equal(await page.getAttribute('html', 'lang'), lang === 'ar' ? 'en' : 'ar');
      assert.deepEqual(errors, []);
      await ctx.close();
    });

    test(`${lang}: start and finish the job, request leave, send a certificate photo, then offline → sync`, async () => {
      const { ctx, page, errors } = await phone();
      await page.goto(link);
      await page.waitForSelector('[data-testid=cloud-login]', { timeout: 20000 });
      await page.fill('#cloud-email', T.email);
      await page.fill('#cloud-password', PASSWORD);
      await page.click('[data-action=cloud-login]');
      await page.waitForSelector('[data-testid=f-lang]', { timeout: 20000 });
      await page.click(`[data-action=f-pick-lang][data-lang=${lang}]`);
      if (await page.$('[data-testid=f-install]')) await page.click('[data-testid=f-install-ok]');
      await page.waitForSelector('.app[data-view=tech]');
      const d = await page.evaluate(() => OpsCore.D.today());
      const before = (await sb.db.listActions('co_demo', 0, 5000)).length;

      // My job: Start → Done ✓ → Finish
      await page.click('[data-testid=f-tile-job]');
      await page.click('[data-testid=f-start]');
      await page.waitForSelector('[data-testid=f-done]');
      await page.click('[data-testid=f-done-ok]');
      await page.waitForSelector('[data-testid=f-finish]'); // back on My job after "Done ✓"
      assert.ok(await page.$('[data-testid=f-up-mine]'), 'the start shows in my last updates');
      await page.click('[data-testid=f-finish]');
      await page.click('[data-testid=f-done-ok]');
      await go(page, '#/t/home');
      await synced(page);
      const ts = (await sb.db.listActions('co_demo', 0, 5000)).filter((r) => r.type === 'ts/set' && r.payload.emp === `emp_${T.emp}` && r.payload.date === d);
      assert.ok(ts.some((r) => r.payload.entry?.start) && ts.some((r) => r.payload.entry?.end), 'start and finish reached the cloud');

      // Leave: type → from → to → send
      await page.click('[data-testid=f-tile-leave]');
      await page.click('[data-testid=f-leave-new]');
      await page.click('[data-testid=f-lv-Annual]');
      const [a, b] = await page.evaluate((x) => [OpsCore.D.add(x, 40), OpsCore.D.add(x, 42)], d);
      for (const x of [a, b]) {
        for (let i = 0; i < 3 && !(await page.$(`[data-action=f-lv-day][data-day="${x}"]`)); i++) await page.click('[data-action=f-lv-mon] >> nth=1');
        await page.click(`[data-action=f-lv-day][data-day="${x}"]`);
      }
      await page.click('[data-testid=f-lv-send]');
      await page.waitForSelector('[data-testid=f-done]');
      await page.click('[data-testid=f-done-ok]');
      await synced(page);
      assert.ok((await sb.db.listActions('co_demo', 0, 5000)).some((r) => r.type === 'leave/request' && r.payload.emp === `emp_${T.emp}` && r.payload.from === a && r.payload.to === b));

      // Certificate photo (a real image picked from the camera / gallery)
      const png = await page.screenshot({ clip: { x: 0, y: 0, width: 300, height: 200 } });
      await page.click('[data-testid=f-tile-certs]');
      await page.setInputFiles('[data-testid=f-certs] [data-f-photo] >> nth=0', { name: 'cert.png', mimeType: 'image/png', buffer: png });
      await page.waitForSelector('[data-testid=f-done]', { timeout: 15000 });
      await page.click('[data-testid=f-done-ok]');
      await synced(page);
      const sub = (await sb.db.listActions('co_demo', 0, 5000)).find((r) => r.type === 'ccert/submit' && r.payload.emp === `emp_${T.emp}`);
      assert.ok(sub && /^data:image\/jpeg;base64,/.test(sub.payload.photo), 'photo stored in the cloud');

      // Offline: the action is kept, the app says so in plain words, and it is sent when back online
      await ctx.setOffline(true);
      await page.evaluate(() => window.dispatchEvent(new Event('offline')));
      await page.click('[data-testid=f-tile-leave]');
      await page.click('[data-testid=f-leave-new]');
      await page.click('[data-testid=f-lv-Sick]');
      const c = await page.evaluate((x) => OpsCore.D.add(x, 60), d);
      for (let k = 0; k < 2; k++) {
        for (let i = 0; i < 4 && !(await page.$(`[data-action=f-lv-day][data-day="${c}"]`)); i++) await page.click('[data-action=f-lv-mon] >> nth=1');
        await page.click(`[data-action=f-lv-day][data-day="${c}"]`);
      }
      await page.click('[data-testid=f-lv-send]');
      await page.waitForSelector('[data-testid=f-done]');
      const later = lang === 'ar' ? 'لا يوجد إنترنت، سنرسل لاحقًا' : 'No internet. We will send it later.';
      assert.ok((await page.textContent('[data-testid=f-done]')).includes(later));
      assert.match(await page.getAttribute('[data-testid=f-saved]', 'class'), /warn/);
      assert.ok(await outbox(page) >= 1, 'kept on the phone');
      const mid = (await sb.db.listActions('co_demo', 0, 5000)).length;
      await ctx.setOffline(false);
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
      await synced(page);
      const all = await sb.db.listActions('co_demo', 0, 5000);
      assert.ok(all.length > mid && all.some((r) => r.type === 'leave/request' && r.payload.from === c && r.payload.type === 'Sick'), 'sent once back online');
      assert.ok(all.length - before >= 5);
      await page.click('[data-testid=f-done-ok]');
      await page.waitForSelector('[data-testid=f-saved].ok');
      assert.deepEqual(errors, []);
      await ctx.close();
    });
  });
}

describe('Technician app accessibility', () => {
  const ROUTES = ['#/t/home', '#/t/job', '#/t/days', '#/t/leave', '#/t/certs', '#/t/help'];
  for (const lang of ['ar', 'en']) {
    test(`${lang}: no axe violations (WCAG 2 AA incl. 4.5:1 contrast), targets ≥ 48 px, labelled controls`, async () => {
      const ctx = await browser.newContext({ ...PHONE });
      const page = await ctx.newPage();
      await page.goto(base);
      await page.click('[data-testid=role-tech]');
      await page.click(`[data-action=f-pick-lang][data-lang=${lang}]`);
      const screens = [];
      const check = async (name) => {
        await page.addScriptTag({ content: AXE }).catch(() => {});
        const res = await page.evaluate(async () => {
          // eslint-disable-next-line no-undef
          const r = await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] }, resultTypes: ['violations'] });
          return r.violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
        });
        const small = await page.evaluate(() => [...document.querySelectorAll('.field-app button, .field-app a[href], .field-app label.f-btn, .field-app input:not(.sr)')]
          .filter((el) => el.offsetParent && !el.closest('.f-day'))
          .map((el) => { const r = el.getBoundingClientRect(); return { t: el.dataset.testid || el.dataset.action || el.textContent.trim().slice(0, 20), w: r.width, h: r.height }; })
          .filter((r) => r.w < 48 || r.h < 48));
        const unlabelled = await page.evaluate(() => [...document.querySelectorAll('.field-app button, .field-app a[href], .field-app input')]
          .filter((el) => !(el.getAttribute('aria-label') || el.textContent.trim() || el.labels?.length || el.getAttribute('title')))
          .map((el) => el.outerHTML.slice(0, 80)));
        screens.push({ name, res, small, unlabelled });
      };
      await page.waitForSelector('[data-testid=f-install]');
      await check('install help');
      await page.click('[data-testid=f-install-ok]');
      await check('lang/login');
      await page.fill('#f-empno', 'E9999');
      await page.click('[data-testid=f-login-go]');
      await check('login: unknown number');
      await page.fill('#f-empno', 'E1005');
      await page.click('[data-testid=f-login-go]');
      await page.waitForSelector('.app[data-view=tech]');
      for (const r of ROUTES) { await go(page, r); await check(r); }
      await go(page, '#/t/leave');
      await page.click('[data-testid=f-leave-new]');
      await check('leave step 1');
      // job updates: the four buttons and each one-step screen (E1005 works today in the demo data)
      await go(page, '#/t/job');
      assert.ok(await page.$('[data-testid=f-up-progress]'), 'update buttons on an active job');
      await check('job + updates');
      for (const [k, ...picks] of [['progress'], ['delay', 'f-up-reason-rig'], ['hse', 'f-up-type-observation'], ['help', 'f-up-need-person']]) {
        await page.click(`[data-testid=f-up-${k}]`);
        await check(`update ${k}`);
        for (const p of picks) { await page.click(`[data-testid=${p}]`); await check(`update ${k} → ${p}`); }
        await page.click('[data-testid=f-up-cancel]');
      }
      // my days: the period calendar, one day (five big buttons + note), the period card
      await go(page, '#/t/days');
      const td = await page.evaluate(() => OpsCore.D.today());
      await page.click(`[data-testid=f-day-${td}]`);
      await check('my day: five buttons + note');
      await page.click('[data-testid=f-tr-cancel]');
      assert.ok(await page.$('[data-testid=f-per-send]'), 'send my month');
      await check('my days: period');
      const bad = screens.filter((s) => s.res.length || s.small.length || s.unlabelled.length);
      assert.deepEqual(bad, []);
      await ctx.close();
    });
  }
});

test('sign-in by employee number: Arabic digits, case and spaces; unknown and office numbers refused; no name list', async () => {
  const ctx = await browser.newContext({ ...PHONE });
  const page = await ctx.newPage();
  const errors = errorsOf(page);
  await page.goto(base);
  // E1006 gets an office sign-in (fictional): the number alone must not open it
  await page.evaluate(() => {
    const s = window.__ops.store, c = structuredClone(s.get().companies[s.get().activeId]);
    c.users.push({ id: 'u_off', name: 'Office Test', level: 'viewer', dept: 'ops', emp: 'emp_E1006', pinHash: OpsCore.pinHash('Rig-Ready 77') });
    s.dispatch({ type: 'company/save', payload: c }, { role: 'mgmt', level: 'admin', name: 't' });
  });
  await page.click('[data-testid=role-tech]');
  await page.click('[data-action=f-pick-lang][data-lang=ar]');
  await page.click('[data-testid=f-install-ok]');
  assert.equal(await page.$('[data-f-emp]'), null, 'nobody can browse the names');
  const tryNo = async (no) => { await page.fill('#f-empno', no); await page.click('[data-testid=f-login-go]'); await page.waitForTimeout(80); return (await page.textContent('[data-testid=f-login-err]')).trim(); };
  assert.match(await tryNo(''), /اكتب رقمك الوظيفي أولًا/);
  assert.match(await tryNo('E9999'), /لا يوجد أحد بهذا الرقم/);
  assert.match(await tryNo('E1006'), /حساب مكتب/);
  await page.fill('#f-empno', ' e ١٠٠٢ ');
  await page.click('[data-testid=f-login-go]');
  await page.waitForSelector('.app[data-view=tech]');
  const first = await page.evaluate(() => String(window.__ops.store.data().employees.find((e) => e.id === 'emp_E1002').name.ar).split(/\s+/)[0]);
  assert.ok((await page.textContent('.f-h1')).includes(first), 'signed in as E1002');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('office sees the certificate photo a technician sent and marks it checked', async () => {
  const ctx = await browser.newContext({ ...PHONE });
  const page = await ctx.newPage();
  const errors = errorsOf(page);
  await page.goto(base);
  await page.click('[data-testid=role-tech]');
  await page.click('[data-action=f-pick-lang][data-lang=en]');
  if (await page.$('[data-testid=f-install]')) await page.click('[data-testid=f-install-ok]');
  await page.fill('#f-empno', 'E1005');
  await page.click('[data-testid=f-login-go]');
  await page.waitForSelector('.app[data-view=tech]');
  await go(page, '#/t/certs');
  const id = await page.getAttribute('[data-testid=f-certs] [data-f-photo] >> nth=0', 'data-f-photo');
  const png = await page.screenshot({ clip: { x: 0, y: 0, width: 200, height: 120 } });
  await page.setInputFiles('[data-testid=f-certs] [data-f-photo] >> nth=0', { name: 'c.png', mimeType: 'image/png', buffer: png });
  await page.waitForSelector('[data-testid=f-done]');
  await page.click('[data-testid=f-done-ok]');
  await go(page, '#/t/help');
  await page.click('[data-testid=f-logout]');
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.click('[data-action=f-office]').catch(() => {});
  await page.click('[data-testid=role-mgmt]');
  await page.fill('#login-id', 'Admin'); await page.fill('#login-pass', '1234');
  await page.click('[data-action=login-mgmt]');
  await page.waitForSelector('.app[data-view=mgmt]');
  await go(page, '#/m/crew');
  await page.click('[data-action=crew-tab][data-v=certs]');
  await page.waitForSelector(`[data-ccert="${id}"] [data-testid=cc-photo-new]`);
  await page.click(`[data-ccert="${id}"] [data-testid=cc-photo-new]`);
  await page.waitForSelector('[data-testid=ccert-modal] [data-testid=cc-photo] img');
  await page.click('[data-testid=cc-photo-ok]');
  await page.click('[data-testid=cc-save]');
  await page.waitForSelector('[data-testid=ccert-modal]', { state: 'detached' });
  assert.equal(await page.$(`[data-ccert="${id}"] [data-testid=cc-photo-new]`), null);
  const x = await page.evaluate((i) => window.__ops.store.data().crewCerts.find((c) => c.id === i), id);
  assert.ok(x.submitted.checked && x.submitted.photo.startsWith('data:image/jpeg'));
  assert.deepEqual(errors, []);
  await ctx.close();
});
