// Sign-in accounts on one office computer (local mode), in English and Arabic:
// bulk accounts → invitation sheet (QR, CSV, WhatsApp) → the technician's first sign-in asks for his own PIN →
// 5 wrong PINs lock the phone → the admin gives a new PIN. PINs are never kept or shown in clear afterwards.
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
async function loginAdmin(page, lg) {
  await page.evaluate((l) => window.__ops.store.dispatch({ type: 'prefs/set', payload: { lang: l, langChosen: true } }), lg);
  await page.click('[data-testid=role-mgmt]');
  await page.selectOption('#login-user', 'u_admin');
  await page.fill('#login-pin', '1234');
  await page.click('[data-action=login-mgmt]');
  await page.waitForSelector('.app[data-view=mgmt]');
}
const keys = async (page, digits) => { for (const d of digits) await page.click(`.f-key[data-key="${d}"]`); };
async function techPick(page, empNo) {
  await page.click('[data-testid=role-tech]');
  if (await page.$('[data-testid=f-install]')) await page.click('[data-testid=f-install-ok]');
  await page.fill('#f-q', empNo);
  await page.click(`[data-f-emp=emp_${empNo}]`);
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
  describe(`Accounts and PINs (${lg})`, () => {
    test('bulk accounts → invitation sheet (QR, CSV, WhatsApp), shown once; PINs stored only hashed', async () => {
      const { ctx, page, errors } = await open();
      await loginAdmin(page, lg);
      const pins = await createAccounts(page, ['E1002', 'E1003', 'E1005']);
      assert.equal(Object.keys(pins).length, 3);
      const weak = await page.evaluate((list) => list.map((p) => OpsCore.pinWeak(p)), Object.values(pins));
      assert.deepEqual(weak, [false, false, false]);
      assert.equal(new Set(Object.values(pins)).size, 3, 'PINs are unique');
      assert.ok(await page.$('.inv-card svg.qr'), 'QR code on each card');
      assert.equal(await page.getAttribute('html', 'lang'), lg);
      // both languages on every card
      assert.ok((await page.textContent('.inv-card')).includes('الرقم الوظيفي') && (await page.textContent('.inv-card')).includes('Employee no.'));
      // CSV
      const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=inv-csv]')]);
      const csv = readFileSync(await dl.path(), 'utf8');
      for (const p of Object.values(pins)) assert.ok(csv.includes(p));
      assert.ok(csv.includes('E1002') && csv.includes('https://wa.me/'));
      // WhatsApp, one by one
      const wa = await page.getAttribute('[data-testid=inv-wa-all]', 'href');
      assert.match(wa, /^https:\/\/wa\.me\/\d+\?text=/);
      assert.ok(decodeURIComponent(wa).includes(pins.emp_E1002));
      // stored hashed: no clear PIN anywhere on this computer
      const stored = await page.evaluate(() => Object.keys(localStorage).map((k) => localStorage.getItem(k)).join('\n'));
      assert.ok(!/"pin":"\d/.test(stored), 'no clear PIN saved');
      const rec = await page.evaluate(() => window.__ops.store.data().employees.find((e) => e.id === 'emp_E1002'));
      assert.ok(rec.pinHash.startsWith('p1$') && rec.pinMust === true && rec.pin === undefined);
      // closing the sheet: the PINs are gone for good
      await page.click('[data-testid=inv-close]');
      await go(page, '#/m/invite');
      await page.waitForSelector('[data-testid=inv-gone]');
      assert.ok(!(await page.textContent('#main')).includes(pins.emp_E1002));
      // the employee form shows the state, never the PIN
      await go(page, '#/m/people');
      await page.click('[data-action=emp-open][data-id=emp_E1002]');
      await page.waitForSelector('[data-testid=emp-pin] .badge.good');
      assert.ok(!(await page.$('[data-testid=emp-pin] input')));
      assert.deepEqual(errors, []);
      await ctx.close();
    });

    test('first sign-in asks for his own PIN (no weak PINs, typed twice); then the new PIN works', async () => {
      const { ctx, page, errors } = await open();
      await loginAdmin(page, lg);
      const pins = await createAccounts(page, ['E1003']);
      await page.click('[data-testid=inv-close]');
      await logout(page);
      await techPick(page, 'E1003');
      await page.waitForSelector('[data-testid=f-pin]');
      await keys(page, pins.emp_E1003);
      await page.waitForSelector('[data-testid=f-newpin]');
      await keys(page, '1234');
      await page.waitForSelector('[data-testid=f-newpin] .f-error');
      await keys(page, '4827');
      await keys(page, '4828'); // not the same
      await page.waitForSelector('[data-testid=f-newpin] .f-error');
      await keys(page, '4827');
      await keys(page, '4827');
      await page.waitForSelector('.app[data-view=tech]');
      const rec = await page.evaluate(() => window.__ops.store.data().employees.find((e) => e.id === 'emp_E1003'));
      assert.equal(rec.pinMust, false);
      assert.ok(await page.evaluate(() => OpsCore.pinCheck(window.__ops.store.data().employees.find((e) => e.id === 'emp_E1003'), '4827')));
      await logout(page);
      await techPick(page, 'E1003');
      await keys(page, '4827');
      await page.waitForSelector('.app[data-view=tech]');
      assert.deepEqual(errors, []);
      await ctx.close();
    });

    test('5 wrong PINs lock the phone; the admin gives a new PIN and the person signs in again', async () => {
      const { ctx, page, errors } = await open();
      await loginAdmin(page, lg);
      const pins = await createAccounts(page, ['E1005']);
      await page.click('[data-testid=inv-close]');
      await logout(page);
      await techPick(page, 'E1005');
      const wrong = pins.emp_E1005 === '9481' ? '9482' : '9481';
      for (let i = 0; i < 5; i++) await keys(page, wrong);
      await page.waitForSelector('[data-testid=f-locked]');
      await keys(page, pins.emp_E1005).catch(() => {}); // no keypad while locked
      assert.ok(await page.$('[data-testid=f-locked]'));
      await page.click('[data-action=f-login-back]');
      await page.click('[data-action=f-office]');
      await loginAdmin(page, lg);
      await go(page, '#/m/people');
      await page.fill('#main input[type=search]', 'E1005').catch(() => {});
      await page.click('[data-action=emp-open][data-id=emp_E1005]');
      await page.waitForSelector('[data-testid=emp-pin]');
      assert.ok(!(await page.$('[data-testid=emp-pin] input')), 'no PIN input on the employee form');
      await page.click('[data-testid=pin-reset]');
      await page.waitForSelector('[data-testid=inv-sheet]');
      const fresh = await page.$eval('.inv-pin', (x) => x.dataset.pin);
      assert.notEqual(fresh, pins.emp_E1005);
      await page.click('[data-testid=inv-close]');
      await logout(page);
      await techPick(page, 'E1005');
      await page.waitForSelector('[data-testid=f-pin]');
      await keys(page, fresh);
      await page.waitForSelector('[data-testid=f-newpin]');
      assert.deepEqual(errors, []);
      await ctx.close();
    });
  });
}

describe('Office users', () => {
  test('the users table never shows a PIN; a new PIN is shown once and must be changed at the first sign-in', async () => {
    const { ctx, page, errors } = await open();
    await loginAdmin(page, 'en');
    await go(page, '#/m/settings');
    const html = await page.content();
    assert.ok(!/data-userf="\d+:pin"/.test(html), 'no PIN field in the users table');
    await page.click('[data-testid=user-pin-1]');
    const pin = await page.$eval('[data-testid=pin-once] [data-pin]', (x) => x.dataset.pin);
    assert.equal(await page.evaluate((p) => OpsCore.pinWeak(p), pin), false);
    await page.click('#main [data-action=save-company]');
    await page.waitForTimeout(200);
    const u = await page.evaluate(() => window.__ops.store.co().users[1]);
    assert.ok(u.pinHash?.startsWith('p1$') && u.pin === undefined && u.pinMust === true);
    await logout(page);
    await page.click('[data-testid=role-mgmt]');
    await page.selectOption('#login-user', u.id);
    await page.fill('#login-pin', pin);
    await page.click('[data-action=login-mgmt]');
    await page.waitForSelector('[data-testid=newpin]');
    await page.fill('#np-1', '1111'); await page.fill('#np-2', '1111');
    await page.click('[data-action=np-save]');
    await page.waitForSelector('[data-testid=newpin] .badge.bad');
    await page.fill('#np-1', '5938'); await page.fill('#np-2', '5938');
    await page.click('[data-action=np-save]');
    await page.waitForSelector('.app[data-view=mgmt]');
    assert.deepEqual(errors, []);
    await ctx.close();
  });
});

describe('Cloud PIN accounts (phone sign-in through the server)', () => {
  test('admin creates accounts → the phone opens the invitation link, finds his name, signs in with the PIN, chooses his own; 5 wrong PINs lock him', async () => {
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
      const pins = await createAccounts(page, ['E1001', 'E1004']);
      const link = await page.$eval('.inv-link', (x) => x.textContent);
      assert.ok(!(await sb.db.listPins('co_demo').catch(() => [])).some((r) => JSON.stringify(r).includes(`"${pins.emp_E1001}"`)));
      const full = await page.evaluate(() => window.__ops.store.get().prefs.cloud);
      assert.match(full.joins[await page.evaluate(() => window.__ops.store.get().activeId)], /^[0-9a-f]{32}$/);
      const linkFull = await page.evaluate(() => document.querySelector('.inv-card') && decodeURIComponent((document.querySelector('[data-testid=inv-wa]')?.href || '')).match(/https?:\/\/\S+#connect=\S+/)?.[0]);
      assert.ok(linkFull && link.startsWith(linkFull.slice(0, 20)));
      // the phone: a fresh device opens the link
      const p = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
      const phone = await p.newPage();
      const perr = []; phone.on('pageerror', (e) => perr.push(e.message));
      await phone.goto(linkFull);
      await phone.waitForSelector('[data-testid=f-lang]');
      await phone.click('[data-action=f-pick-lang][data-lang=ar]');
      if (await phone.$('[data-testid=f-install]')) await phone.click('[data-testid=f-install-ok]');
      await phone.waitForSelector('[data-f-emp=emp_E1001]');
      assert.ok(!(await phone.$('[data-f-emp=emp_E1002]')), 'only people with an account are listed');
      await phone.fill('#f-q', 'E1001');
      await phone.click('[data-f-emp=emp_E1001]');
      await keys(phone, pins.emp_E1001);
      await phone.waitForSelector('[data-testid=f-newpin]');
      await keys(phone, '0000');
      await phone.waitForSelector('[data-testid=f-newpin] .f-error');
      await keys(phone, '5938'); await keys(phone, '5938');
      await phone.waitForSelector('.app[data-view=tech]', { timeout: 20000 });
      assert.equal(sb.db.pinRow('co_demo', 'emp_E1001').must_change, false);
      // E1004 on the same phone after signing out: 5 wrong PINs lock him on the server
      await go(phone, '#/t/help'); await phone.click('[data-testid=f-logout]');
      await phone.waitForSelector('[data-f-emp=emp_E1004]');
      await phone.click('[data-f-emp=emp_E1004]');
      const wrong = pins.emp_E1004 === '9481' ? '9482' : '9481';
      for (let i = 0; i < 5; i++) { await keys(phone, wrong); await phone.waitForFunction(() => !document.querySelector('.f-sub[role=status]')?.textContent.includes('⏳')); }
      await phone.waitForSelector('[data-testid=f-locked]');
      assert.equal(sb.db.pinRow('co_demo', 'emp_E1004').fails, 5);
      assert.deepEqual(perr, []);
      assert.deepEqual(errors, []);
      await p.close(); await ctx.close();
    } finally { sb.close(); }
  });
});
