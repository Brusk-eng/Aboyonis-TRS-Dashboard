// Sign-in, in English and Arabic: one company QR for everyone; technicians type their employee number only;
// office staff get a temporary password on the invitation sheet (QR, CSV, WhatsApp), choose their own at the first
// sign-in, and 5 wrong passwords lock the account. Passwords are never kept or shown in clear afterwards.
// Run: npm run test:ops
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { OPS_HTML } from './load-core.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const OPS_DIR = path.dirname(OPS_HTML);
let browser, server, base;

before(async () => {
  server = http.createServer((req, res) => {
    const p = path.join(OPS_DIR, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!p.startsWith(OPS_DIR) || !existsSync(p)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': p.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/octet-stream' });
    res.end(readFileSync(p));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}/ops.html`;
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.close(); });

const go = (page, hash) => page.evaluate((h) => { location.hash = h; }, hash).then(() => page.waitForTimeout(150));
async function open() {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, acceptDownloads: true });
  await ctx.addInitScript(() => { window.__opened = []; window.open = (u) => { window.__opened.push(String(u)); return null; }; });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  await page.goto(base);
  return { ctx, page, errors };
}
async function officeLogin(page, id, password) {
  if (!(await page.$('#login-id'))) await page.click('[data-testid=role-mgmt]');
  await page.fill('#login-id', id);
  await page.fill('#login-pass', password);
  await page.click('[data-action=login-mgmt]');
}
async function loginAdmin(page, lg) {
  await page.evaluate((l) => window.__ops.store.dispatch({ type: 'prefs/set', payload: { lang: l, langChosen: true } }), lg);
  await officeLogin(page, 'Admin', '1234');
  await page.waitForSelector('.app[data-view=mgmt]');
}
async function logout(page) {
  if (await page.$('.app[data-view=tech]')) { await go(page, '#/t/help'); await page.click('[data-testid=f-logout]'); } else await page.evaluate(() => document.querySelector('[data-action=logout]')?.click());
  await page.waitForSelector('[data-testid=role-tech]');
}
async function createAccounts(page, empNos) {
  await go(page, '#/m/people');
  await page.click('[data-testid=acc-open]');
  await page.waitForSelector('[data-testid=acc-modal]');
  await page.click('[data-action=acc-all][data-v=none]');
  for (const n of empNos) await page.check(`[data-acc=emp_${n}]`);
  await page.click('[data-testid=acc-create]');
  await page.waitForSelector('[data-testid=inv-sheet]');
  return page.$$eval('.inv-card', (cards) => Object.fromEntries(cards.map((c) => [c.dataset.inv, c.querySelector('.inv-pin').dataset.pin])));
}

for (const lg of ['en', 'ar']) {
  describe(`Sign-in: one company QR, technicians by number, office by number + own password (${lg})`, () => {
    test('company QR page: one QR for everyone, both languages, copy and WhatsApp; accounts list only office staff', async () => {
      const { ctx, page, errors } = await open();
      await loginAdmin(page, lg);
      await go(page, '#/m/people');
      await page.click('[data-testid=qr-open]');
      await page.waitForSelector('[data-testid=qr-poster] svg.qr');
      const txt = await page.textContent('[data-testid=qr-poster]');
      assert.ok(txt.includes('اكتب رقمك الوظيفي') && txt.includes('Type your employee number'), 'both languages on the poster');
      assert.match(await page.textContent('[data-testid=qr-link]'), /#\/field$/);
      assert.match(await page.getAttribute('[data-testid=qr-wa]', 'href'), /^https:\/\/wa\.me\/\?text=/);
      assert.ok(await page.$('[data-testid=qr-priv]'));
      await go(page, '#/m/people');
      await page.click('[data-testid=acc-open]');
      await page.waitForSelector('[data-testid=acc-modal]');
      const rows = await page.$$eval('[data-acc-row]', (r) => r.map((x) => x.dataset.accRow));
      assert.deepEqual(rows, ['emp_E1013', 'emp_E1014'], 'technicians need no account');
      assert.ok(await page.$('[data-testid=acc-tech-note]'));
      await page.click('[data-action=modal-close] >> nth=0');
      // a technician's form says the number is enough; no reset button for him
      await page.click('[data-action=emp-open][data-id=emp_E1002]');
      await page.waitForSelector('[data-testid=emp-pin-tech]');
      assert.equal(await page.$('[data-testid=pin-reset]'), null);
      assert.deepEqual(errors, []);
      await ctx.close();
    });

    test('office account → invitation sheet (QR, CSV, WhatsApp), shown once, stored only hashed; first sign-in asks for his own password', async () => {
      const { ctx, page, errors } = await open();
      await loginAdmin(page, lg);
      const pins = await createAccounts(page, ['E1013', 'E1014']);
      assert.equal(Object.keys(pins).length, 2);
      assert.notEqual(pins.emp_E1013, pins.emp_E1014);
      assert.ok(await page.$('.inv-card svg.qr'));
      assert.ok((await page.textContent('.inv-card')).includes('Employee no.') && (await page.textContent('.inv-card')).includes('الرقم الوظيفي'));
      const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=inv-csv]')]);
      const csv = readFileSync(await dl.path(), 'utf8');
      assert.ok(csv.includes(pins.emp_E1013) && csv.includes('E1013'));
      const stored = await page.evaluate(() => Object.keys(localStorage).map((k) => localStorage.getItem(k)).join('\n'));
      assert.ok(!stored.includes(`"${pins.emp_E1013}"`), 'no clear temporary password saved');
      const u = await page.evaluate(() => window.__ops.store.co().users.find((x) => x.emp === 'emp_E1013'));
      assert.ok(u.pinHash.startsWith('p1$') && u.pinMust === true && u.pin === undefined);
      await page.click('[data-testid=inv-close]');
      await go(page, '#/m/invite');
      await page.waitForSelector('[data-testid=inv-gone]');
      await logout(page);
      // office sign-in: employee number (any case, Arabic digits) + temporary password → choose own password
      await officeLogin(page, 'e١٠١٣', 'wrong-one');
      await page.waitForTimeout(150);
      assert.equal(await page.$('.app[data-view=mgmt]'), null, 'wrong password');
      await officeLogin(page, 'e١٠١٣', pins.emp_E1013);
      await page.waitForSelector('[data-testid=newpin]');
      for (const weak of ['12345', '123456', 'E1013']) {
        await page.fill('#np-1', weak); await page.fill('#np-2', weak);
        await page.click('[data-action=np-save]');
        await page.waitForSelector('[data-testid=newpin] .badge.bad');
      }
      await page.fill('#np-1', 'Rig-Ready 77'); await page.fill('#np-2', 'Rig-Ready 76');
      await page.click('[data-action=np-save]');
      await page.waitForSelector('[data-testid=newpin] .badge.bad');
      await page.fill('#np-1', 'Rig-Ready 77'); await page.fill('#np-2', 'Rig-Ready 77');
      await page.click('[data-action=np-save]');
      await page.waitForSelector('.app[data-view=mgmt]');
      await logout(page);
      await officeLogin(page, 'E1013', pins.emp_E1013);
      await page.waitForTimeout(150);
      assert.equal(await page.$('.app[data-view=mgmt]'), null, 'the temporary password stops working');
      await officeLogin(page, 'E1013', 'Rig-Ready 77');
      await page.waitForSelector('.app[data-view=mgmt]');
      // the same number cannot open the technician app (office account)
      await logout(page);
      await page.click('[data-testid=role-tech]');
      if (await page.$('[data-testid=f-lang]')) await page.click(`[data-action=f-pick-lang][data-lang=${lg}]`);
      if (await page.$('[data-testid=f-install]')) await page.click('[data-testid=f-install-ok]');
      await page.fill('#f-empno', 'E1013');
      await page.click('[data-testid=f-login-go]');
      await page.waitForFunction(() => document.querySelector('[data-testid=f-login-err]')?.textContent.trim());
      assert.equal(await page.$('.app[data-view=tech]'), null);
      assert.deepEqual(errors, []);
      await ctx.close();
    });
  });
}

describe('Office users (settings)', () => {
  test('the users table never shows a password; a new temporary one is shown once and must be changed at the first sign-in', async () => {
    const { ctx, page, errors } = await open();
    await loginAdmin(page, 'en');
    await go(page, '#/m/settings');
    const html = await page.content();
    assert.ok(!/data-userf="\d+:pin"/.test(html), 'no PIN field in the users table');
    await page.click('[data-testid=user-pin-1]');
    const pin = await page.$eval('[data-testid=pin-once] [data-pin]', (x) => x.dataset.pin);
    await page.click('#main [data-action=save-company]');
    await page.waitForTimeout(200);
    const u = await page.evaluate(() => window.__ops.store.co().users[1]);
    assert.ok(u.pinHash?.startsWith('p1$') && u.pin === undefined && u.pinMust === true);
    await logout(page);
    await officeLogin(page, u.name, pin);
    await page.waitForSelector('[data-testid=newpin]');
    await page.fill('#np-1', '111111'); await page.fill('#np-2', '111111');
    await page.click('[data-action=np-save]');
    await page.waitForSelector('[data-testid=newpin] .badge.bad');
    await page.fill('#np-1', 'Well-Head 2026'); await page.fill('#np-2', 'Well-Head 2026');
    await page.click('[data-action=np-save]');
    await page.waitForSelector('.app[data-view=mgmt]');
    assert.deepEqual(errors, []);
    await ctx.close();
  });
});

describe('Cloud sign-in through the server (one company link)', () => {
  test('a phone opens the company link and types the employee number; office staff use number + own password; 5 wrong passwords lock', async () => {
    const { startMockSupabase } = await import('./mock-supabase.mjs');
    const sb = await startMockSupabase();
    try {
      const { ctx, page, errors } = await open();
      await loginAdmin(page, 'en');
      await go(page, '#/m/io');
      await page.selectOption('#sync-target', 'supabase');
      await page.fill('#sync-url', sb.url);
      await page.fill('#sync-anon', sb.anonKey);
      await page.fill('#cloud-email', 'office@example.test');
      await page.fill('#cloud-password', 'Office-Passw0rd');
      await page.click('[data-action=cloud-signup]');
      await page.waitForSelector('[data-action=cloud-reload]');
      // the company QR: the link carries the company's join key
      await go(page, '#/m/qr');
      await page.waitForSelector('[data-testid=qr-poster] svg.qr', { timeout: 20000 });
      const link = await page.$eval('[data-testid=qr-copy]', (x) => x.dataset.text);
      assert.match(link, /#connect=/);
      const temp = (await createAccounts(page, ['E1013'])).emp_E1013;
      await page.click('[data-testid=inv-close]');
      assert.ok(!(await sb.db.listPins('co_demo')).some((r) => JSON.stringify(r).includes(`"${temp}"`)));
      // the phone: a fresh device opens the company link, picks a language, types the number
      const p = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
      const phone = await p.newPage();
      const perr = []; phone.on('pageerror', (e) => perr.push(e.message));
      await phone.goto(link);
      await phone.waitForSelector('[data-testid=f-lang]');
      await phone.click('[data-action=f-pick-lang][data-lang=ar]');
      if (await phone.$('[data-testid=f-install]')) await phone.click('[data-testid=f-install-ok]');
      assert.equal(await phone.$('[data-f-emp]'), null, 'no name list on the phone');
      await phone.fill('#f-empno', 'E9999');
      await phone.click('[data-testid=f-login-go]');
      await phone.waitForFunction(() => /لا يوجد/.test(document.querySelector('[data-testid=f-login-err]')?.textContent || ''), null, { timeout: 20000 });
      await phone.fill('#f-empno', 'E1013');
      await phone.click('[data-testid=f-login-go]');
      await phone.waitForFunction(() => /حساب مكتب/.test(document.querySelector('[data-testid=f-login-err]')?.textContent || ''), null, { timeout: 20000 });
      await phone.fill('#f-empno', '  e١٠٠١ ');
      await phone.click('[data-testid=f-login-go]');
      await phone.waitForSelector('.app[data-view=tech]', { timeout: 20000 });
      assert.equal(await phone.$('[data-testid=f-tile-pay]'), null);
      // office staff on the same phone: Office → employee number + temporary password → own password
      await go(phone, '#/t/help'); await phone.click('[data-testid=f-logout]');
      await phone.waitForSelector('[data-testid=f-office]', { timeout: 20000 });
      await phone.click('[data-testid=f-office]');
      await phone.waitForSelector('[data-testid=cloud-login]');
      await phone.fill('#cloud-email', 'E1013');
      await phone.fill('#cloud-password', temp);
      await phone.click('[data-action=cloud-login]');
      await phone.waitForSelector('[data-testid=cloud-newpw]', { timeout: 20000 });
      await phone.fill('#np-1', 'Rig-Ready 77'); await phone.fill('#np-2', 'Rig-Ready 77');
      await phone.click('[data-action=cloud-np-save]');
      await phone.waitForSelector('.app[data-view=mgmt]', { timeout: 20000 });
      assert.equal(sb.db.pinRow('co_demo', 'emp_E1013').must_change, false);
      // 5 wrong passwords lock the office account on the server
      await phone.evaluate(() => document.querySelector('[data-action=logout]')?.click());
      for (let i = 0; i < 5; i++) {
        if (!(await phone.$('[data-testid=cloud-login]'))) await phone.click('[data-testid=f-office]');
        await phone.waitForSelector('[data-testid=cloud-login]');
        await phone.fill('#cloud-email', 'E1013'); await phone.fill('#cloud-password', `wrong-${i}-pass`);
        await phone.click('[data-action=cloud-login]');
        await phone.waitForSelector('[data-testid=cloud-login] .lock-banner', { timeout: 20000 });
      }
      assert.match(await phone.textContent('[data-testid=cloud-login] .lock-banner'), /5/);
      assert.equal(sb.db.pinRow('co_demo', 'emp_E1013').fails, 5);
      assert.deepEqual(perr, []);
      assert.deepEqual(errors, []);
      await p.close(); await ctx.close();
    } finally { sb.close(); }
  });
});
