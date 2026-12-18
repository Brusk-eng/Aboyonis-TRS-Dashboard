// Unit tests for the ops-core engine (TDD: written before the implementation).
// Run: npm run test:ops
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadCore, memoryStorage } from './load-core.mjs';

const C = loadCore();
const NOW = new Date('2026-12-01T09:00:00Z');

// A neutral test company: fictional clients, sites and codes (the same lists as the demo seed).
// A real new company starts empty (see "A new company starts empty").
function testCompany(over = {}) {
  const co = C.defaultCompany(over);
  const demo = C.seed(NOW).companies.co_demo.lists;
  for (const k of ['clients', 'sites', 'bonusCodes', 'combos']) co.lists[k] = C.clone(demo[k]);
  co.lists.aliases = { ...co.lists.aliases, XBF: 'BF' }; // a company's own alternative spelling
  return co;
}

// ---------- fixture ----------
function fixture() {
  const company = testCompany({ name: { en: 'Test Company', ar: 'شركة الاختبار' } });
  const rig = company.lists.sites.find((s) => s.kind === 'Rig');
  const base = company.lists.sites.find((s) => s.code === 'BASE');
  const data = C.emptyData();
  data.employees = [
    { id: 'e1', empNo: 'E100', name: { en: 'Tech One', ar: 'فني 1' }, role: 'Field', type: 'Consultant', site: rig.id, client: 'CLA', active: true },
    { id: 'e2', empNo: 'E101', name: { en: 'Tech Two', ar: 'فني 2' }, role: 'Field', type: 'Direct', site: rig.id, client: 'CLA', active: true },
    { id: 'e3', empNo: 'E102', name: { en: 'Tech Three', ar: 'فني 3' }, role: 'Workshop', type: 'Direct', site: base.id, active: true },
    { id: 'e4', empNo: 'E103', name: { en: 'Tech Four', ar: 'فني 4' }, role: 'Field', type: 'Direct', site: rig.id, active: true },
    { id: 'e5', empNo: 'E104', name: { en: 'Clerk One', ar: 'موظف مكتب 1' }, role: 'Office', type: 'Direct', site: base.id, active: true },
  ];
  const set = (emp, date, entry) => { (data.ts[emp] ??= {})[date] = { at: '2026-12-01T00:00:00Z', ...entry }; };
  const range = (from, n) => Array.from({ length: n }, (_, i) => C.D.add(from, i));
  range('2026-11-16', 10).forEach((d, i) =>
    set('e1', d, { c: 'P', site: rig.id, b: i < 2 ? ['BONUS', 'FOOD'] : i < 5 ? ['FOOD'] : i < 8 ? ['BONUS'] : [] })); // 2×BF, 3×F, 3×B, 2×P
  range('2026-11-26', 3).forEach((d) => set('e1', d, { c: 'AL', cty: 'OUT' }));
  set('e1', '2026-11-29', { c: 'AL', cty: 'IN' });
  set('e1', '2026-11-30', { c: 'UL', cty: 'OUT' });
  set('e1', '2026-12-01', { c: 'UL', cty: 'IN' });
  set('e1', '2026-12-02', { c: 'SL' });
  set('e1', '2026-12-03', { c: 'OFF' });
  set('e1', '2026-12-04', { c: 'OFF' });
  set('e1', '2026-12-05', { c: 'AB' });
  set('e1', '2026-12-06', { c: 'AL', b: ['BONUS'] }); // bonus on a leave day = invalid, AL defaults In-Country
  // POB on 2026-11-20: e1 + e2 on rig, e3 at the base, e4 AL abroad, e5 UL in country
  set('e2', '2026-11-20', { c: 'P', site: rig.id });
  set('e3', '2026-11-20', { c: 'P', site: base.id, b: ['BONUS'] }); // rig bonus not eligible at the base (not a rig)
  set('e4', '2026-11-20', { c: 'AL', cty: 'OUT' });
  set('e5', '2026-11-20', { c: 'UL', cty: 'IN' });
  return { company, data, rig, base };
}

describe('Periods (M5)', () => {
  const r = (type, anchor, opts) => { const p = C.period(type, anchor, opts); return [p.from, p.to, p.days.length]; };
  test('16th–15th inside the year', () => assert.deepEqual(r('semi-monthly-16-15', '2026-12-01'), ['2026-11-16', '2026-12-15', 30]));
  test('16th–15th across Dec → Jan', () => assert.deepEqual(r('semi-monthly-16-15', '2026-12-20'), ['2026-12-16', '2027-01-15', 31]));
  test('16th–15th leap February', () => assert.deepEqual(r('semi-monthly-16-15', '2028-02-20'), ['2028-02-16', '2028-03-15', 29]));
  test('16th–15th non-leap February', () => assert.deepEqual(r('semi-monthly-16-15', '2027-02-20'), ['2027-02-16', '2027-03-15', 28]));
  test('anchor on the 15th belongs to the earlier cycle', () => assert.deepEqual(r('semi-monthly-16-15', '2027-01-15'), ['2026-12-16', '2027-01-15', 31]));
  test('monthly leap', () => assert.deepEqual(r('monthly', '2028-02-10'), ['2028-02-01', '2028-02-29', 29]));
  test('weekly from Sunday', () => assert.deepEqual(r('weekly', '2026-12-02', { weekStart: 0 }), ['2026-11-29', '2026-12-05', 7]));
  test('1–15 / 16–end', () => assert.deepEqual(r('semi-monthly-1-15', '2026-12-20'), ['2026-12-16', '2026-12-31', 16]));
  test('daily', () => assert.deepEqual(r('daily', '2026-12-01'), ['2026-12-01', '2026-12-01', 1]));
  test('custom', () => assert.deepEqual(r('custom', '2026-12-01', { from: '2026-12-03', to: '2026-12-09' }), ['2026-12-03', '2026-12-09', 7]));
  test('consultants default to 16th–15th, direct staff to monthly', () => {
    const { company, data } = fixture();
    assert.equal(C.periodForEmployee(company, data.employees[0], '2026-12-01').from, '2026-11-16');
    assert.equal(C.periodForEmployee(company, data.employees[1], '2026-12-01').from, '2026-12-01');
  });
});

describe('Timesheet totals (M1–M3)', () => {
  const { company, data } = fixture();
  const days = C.period('semi-monthly-16-15', '2026-12-01').days;
  const t = C.totals(company, data, 'e1', days);
  test('attendance code counts', () => assert.deepEqual(t.days, { P: 10, AL: 5, SL: 1, OFF: 2, AB: 1, UL: 2 }));
  test('worked / paid / unpaid / recorded / blank', () => {
    assert.equal(t.worked, 10);
    assert.equal(t.paid, 18);
    assert.equal(t.unpaid, 3);
    assert.equal(t.recorded, 21);
    assert.equal(t.blank, 9);
  });
  test('AL and UL in-country vs outside-country', () => {
    assert.deepEqual(t.country, { AL: { IN: 2, OUT: 3 }, UL: { IN: 1, OUT: 1 } });
  });
  test('bonus counts with eligibility (bonus on a leave day is rejected)', () => {
    assert.deepEqual(t.bonus, { BONUS: 5, FOOD: 5, MOVE: 0 });
    assert.equal(t.bonusInvalid.length, 1);
    assert.equal(t.bonusInvalid[0].date, '2026-12-06');
  });
  test('bonus amounts use rate and cap', () => {
    const co = structuredClone(company);
    co.lists.bonusCodes.find((b) => b.code === 'FOOD').rate = 50;
    co.lists.bonusCodes.find((b) => b.code === 'FOOD').maxPerPeriod = 3;
    const t2 = C.totals(co, data, 'e1', days);
    assert.equal(t2.bonusAmount.FOOD, 150);
  });
  test('attendance rate = worked ÷ (worked + absent); leave, OFF and blanks excluded', () => assert.equal(t.attendanceRate, 10 / 11));
  test('company codes per day (FTS columns): BF / F / B / P', () => {
    assert.deepEqual(t.symbols, { BF: 2, F: 3, B: 3, P: 2, AL: 5, UL: 2, SL: 1, OFF: 2, AB: 1 });
  });
  test('rig bonus at a non-rig site is not eligible', () => {
    const t3 = C.totals(company, data, 'e3', ['2026-11-20']);
    assert.equal(t3.bonus.BONUS, 0);
    assert.equal(t3.bonusInvalid.length, 1);
  });
});

describe('POB (M4)', () => {
  const { company, data, rig, base } = fixture();
  const p = C.pob(company, data, '2026-11-20');
  test('total and Rig vs Base', () => {
    assert.equal(p.total, 3);
    assert.equal(p.groups.Rig, 2);
    assert.equal(p.groups.Base, 1);
    assert.equal(p.bySite[rig.id], 2);
    assert.equal(p.bySite[base.id], 1);
  });
  test('in-country POB and leave split', () => {
    assert.equal(p.inCountry, 3);
    assert.deepEqual(p.leave, { AL: { IN: 0, OUT: 1 }, UL: { IN: 1, OUT: 0 } });
  });
  test('period average and peak', () => {
    const r = C.pobRange(company, data, ['2026-11-19', '2026-11-20']);
    assert.equal(r.peak, 3);
    assert.equal(r.peakDate, '2026-11-20');
    assert.equal(r.avg, 2);
  });
});

describe('KPIs & WBS (M6)', () => {
  test('WBS code from pattern', () => {
    assert.equal(C.wbsCode('{CLIENT}-{CONTRACT}-{SITE}-{SEQ:000}', { client: 'CLA', contract: 'C01', site: 'RIG101', seq: 7 }), 'CLA-C01-RIG101-007');
  });
  test('KPIs match the Excel dashboard formulas', () => {
    const { company, data } = fixture();
    data.jobs = [
      { id: 'j1', wbs: 'A', client: 'CLA', site: 'x', sizes: ['7"'], status: 'Completed', start: '2026-11-17', revenue: 100, hours: 10, npt: 1, joints: 100, crew: [] },
      { id: 'j2', wbs: 'B', client: 'CLC', site: 'x', sizes: ['9 5/8"'], status: 'Completed', start: '2026-11-18', revenue: 300, hours: 20, npt: 2, joints: 200, crew: [] },
      { id: 'j3', wbs: 'C', client: 'CLC', site: 'x', sizes: ['7"'], status: 'In Progress', start: '2026-11-25', crew: [] },
    ];
    const k = C.kpis(company, data, C.period('semi-monthly-16-15', '2026-12-01').days);
    assert.equal(k.activeJobs, 1);
    assert.equal(k.revenue, 400);
    assert.ok(Math.abs(k.completion - 2 / 3) < 1e-9);
    assert.ok(Math.abs(k.nptPct - 0.1) < 1e-9);
    assert.ok(Math.abs(k.jph - 300 / 27) < 1e-9);
    assert.deepEqual(k.byClient.map((x) => [x.label, x.value]), [['CLC', 300], ['CLA', 100]]);
    assert.deepEqual(k.bySize.find((x) => x.label === '7"').value, 2);
  });
});

describe('Cell codec & CSV (X1, X3)', () => {
  test('encode/decode cell tokens with the company code scheme', () => {
    const co = testCompany();
    assert.equal(C.encodeCell({ c: 'AL', cty: 'OUT' }, co), 'AL@OUT');
    assert.equal(C.encodeCell({ c: 'P', b: ['BONUS', 'FOOD'] }, co), 'BF');
    assert.equal(C.encodeCell({ c: 'P', b: ['FOOD'] }, co), 'F');
    assert.equal(C.encodeCell({ c: 'P', b: ['BONUS'] }, co), 'B');
    assert.equal(C.encodeCell({ c: 'P', b: [] }, co), 'P');
    assert.deepEqual(C.decodeCell('BF', co), { c: 'P', b: ['BONUS', 'FOOD'] });
    assert.deepEqual(C.decodeCell('xbf', co), { c: 'P', b: ['BONUS', 'FOOD'] }, 'alias');
    assert.deepEqual(C.decodeCell('B', co), { c: 'P', b: ['BONUS'] });
    assert.deepEqual(C.decodeCell('A', co), { c: 'AB', b: [] }, 'alias A → AB');
    assert.deepEqual(C.decodeCell('V', co), { c: 'AL', b: [] }, 'alias V → AL');
    assert.deepEqual(C.decodeCell('P+B+F', co), { c: 'P', b: ['BONUS', 'FOOD'] }, 'status + allowance symbols');
    assert.deepEqual(C.decodeCell('ul@in', co), { c: 'UL', cty: 'IN', b: [] });
    assert.equal(C.decodeCell('', co), null);
  });
  test('CSV has UTF-8 BOM, RFC 4180 quoting and formula-injection guard', () => {
    const s = C.csv([['الاسم', 'ID'], ['محمد, علي', '=1+1'], ['line\nbreak', 'say "hi"']]);
    assert.equal(s.charCodeAt(0), 0xfeff);
    assert.ok(s.includes('"محمد, علي"'));
    assert.ok(s.includes("'=1+1"));
    assert.ok(s.includes('"say ""hi"""'));
    assert.ok(s.includes('\r\n'));
  });
  test('CSV parse round-trips Arabic, strips BOM, detects ;', () => {
    const rows = [['الاسم', 'رقم'], ['عمر "الكبير"', '0012'], ['a,b', '']];
    assert.deepEqual(C.parseCsv(C.csv(rows)), rows);
    assert.deepEqual(C.parseCsv('﻿a;b\r\n1;2\r\n'), [['a', 'b'], ['1', '2']]);
  });
});

describe('Import / export (X2–X4)', () => {
  test('employee import accepts Arabic headers and previews rejects', () => {
    const { company, data } = fixture();
    const pv = C.importEmployees(company, data, [
      ['رقم الموظف', 'الاسم', 'الدور', 'نوع التوظيف'],
      ['E900', 'سالم علي', 'Field', 'Consultant'],
      ['E100', 'Omar H.', 'Field', 'Consultant'],
      ['', 'بدون رقم', 'Field', 'Direct'],
    ]);
    assert.equal(pv.add.length, 1);
    assert.equal(pv.update.length, 1);
    assert.equal(pv.reject.length, 1);
    assert.equal(pv.add[0].name.ar, 'سالم علي');
  });
  test('timesheet matrix import with validation', () => {
    const { company, data } = fixture();
    const pv = C.importTimesheet(company, data, [
      ['Employee ID', 'Name', '2026-12-10', '2026-12-11', '2026-12-12'],
      ['E101', 'Ali', 'P+XBF', 'AL@OUT', 'ZZ'],
      ['E999', 'Ghost', 'P', '', ''],
    ]);
    assert.equal(pv.entries.length, 2);
    assert.deepEqual(pv.entries[1], { emp: 'e2', date: '2026-12-11', entry: { c: 'AL', cty: 'OUT', b: [] } });
    assert.equal(pv.errors.length, 2);
  });
  test('timesheet long import (one row per day)', () => {
    const { company, data } = fixture();
    const pv = C.importTimesheet(company, data, [
      ['رقم الموظف', 'التاريخ', 'الرمز', 'الدولة', 'البدلات'],
      ['E102', '2026-12-10', 'P', '', 'F'],
    ]);
    assert.deepEqual(pv.entries[0], { emp: 'e3', date: '2026-12-10', entry: { c: 'P', b: ['FOOD'] } });
  });
  test('timesheet export → import round-trip (matrix)', () => {
    const { company, data } = fixture();
    const days = C.period('semi-monthly-16-15', '2026-12-01').days;
    const rows = C.timesheetMatrix(company, data, days, 'en');
    const pv = C.importTimesheet(company, C.emptyDataWith(data.employees), C.parseCsv(C.csv(rows)));
    const e1 = pv.entries.filter((x) => x.emp === 'e1');
    assert.equal(e1.length, 21);
    assert.deepEqual(e1.find((x) => x.date === '2026-11-26').entry, { c: 'AL', cty: 'OUT', b: [] });
  });
  test('SpreadsheetML: well-formed, branded title row, IDs as text, Arabic kept, parse round-trip', () => {
    const { company } = fixture();
    const xml = C.xls({ company, lang: 'ar', sheets: [{ name: 'الموظفين', title: 'تقرير', header: ['ID', 'الاسم'], rows: [['0012', 'عمر & "علي"']] }] });
    assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
    assert.ok(xml.includes('<Workbook'));
    assert.ok(xml.includes('شركة الاختبار'));
    assert.ok(xml.includes('<Data ss:Type="String">0012</Data>'));
    assert.ok(xml.includes('عمر &amp; &quot;علي&quot;'));
    const sheets = C.parseXls(xml);
    assert.deepEqual(sheets[0].rows.slice(-2), [['ID', 'الاسم'], ['0012', 'عمر & "علي"']]);
  });
  test('JSON snapshot carries brand metadata and round-trips (replace & merge)', () => {
    const { company, data } = fixture();
    const state = C.initialState(company, data);
    const snap = C.snapshot(state, company.id, { by: 'tester', at: '2026-12-01T00:00:00Z' });
    assert.equal(snap.app, 'ops');
    assert.equal(snap.meta.company.name.en, 'Test Company');
    const text = JSON.stringify(snap);
    const fresh = C.initialState(C.defaultCompany(), C.emptyData()); // empty company
    const replaced = C.importSnapshot(fresh, JSON.parse(text), 'replace');
    assert.deepEqual(replaced.data[company.id].ts, data.ts);
    assert.equal(replaced.activeId, company.id);
    // merge keeps the newer entry
    const newer = structuredClone(snap);
    newer.data.ts.e1['2026-11-16'] = { c: 'SL', at: '2026-12-02T00:00:00Z' };
    const older = structuredClone(snap);
    older.data.ts.e1['2026-11-17'] = { c: 'AB', at: '2025-01-01T00:00:00Z' };
    let s2 = C.importSnapshot(state, newer, 'merge');
    s2 = C.importSnapshot(s2, older, 'merge');
    assert.equal(s2.data[company.id].ts.e1['2026-11-16'].c, 'SL');
    assert.equal(s2.data[company.id].ts.e1['2026-11-17'].c, 'P');
  });
});

describe('WhatsApp hub (two-way)', () => {
  const { company, data, rig } = fixture();
  const job = { id: 'j1', wbs: 'CLA-C01-RIG101-007', client: 'CLA', site: rig.id, sizes: ['9 5/8"', '7"'], status: 'In Progress', start: '2026-11-20', crew: [{ emp: 'e1', role: 'Supervisor' }, { emp: 'e2', role: 'Operator' }], notes: 'Pre-job safety meeting 06:00' };
  data.jobs = [job];
  test('phone normalization and wa.me link', () => {
    assert.equal(C.WA.phone('+966 50-123 4567'), '966501234567');
    assert.equal(C.WA.phone('00966501234567'), '966501234567');
    const l = C.WA.link('+966 50 123 4567', 'مرحبا');
    assert.equal(l.url, 'https://wa.me/966501234567?text=%D9%85%D8%B1%D8%AD%D8%A8%D8%A7');
    assert.equal(l.copyFirst, false);
  });
  test('group links open the group and require copy-paste', () => {
    const l = C.WA.link('https://chat.whatsapp.com/AbC123', 'x');
    assert.equal(l.url, 'https://chat.whatsapp.com/AbC123');
    assert.equal(l.copyFirst, true);
  });
  test('management → crew dispatch template', () => {
    const msg = C.WA.mgmt.dispatch({ company, data, job, lang: 'en', date: '2026-12-01' });
    const lines = msg.split('\n');
    assert.ok(lines[0].includes('Test Company'));
    for (const s of ['CLA-C01-RIG101-007', 'CLA', '9 5/8"', 'Tech One', 'Tech Two', 'Pre-job safety meeting']) assert.ok(msg.includes(s), s);
  });
  test('management → crew timesheet reminder lists missing check-ins', () => {
    const msg = C.WA.mgmt.reminder({ company, data, job, lang: 'en', date: '2026-12-07' });
    assert.ok(msg.includes('Tech One') && msg.includes('Tech Two'));
  });
  test('management → crew safety alert in Arabic', () => {
    const msg = C.WA.mgmt.alert({ company, data, job, lang: 'ar', date: '2026-12-01', text: 'رياح قوية' });
    assert.ok(msg.startsWith('🏢') && msg.includes('شركة الاختبار') && msg.includes('رياح قوية'));
  });
  test('technician → management status includes name, ID, date, WBS, site, status and bonus codes', () => {
    const msg = C.WA.tech.status({ company, data, emp: data.employees[0], job, date: '2026-11-16', lang: 'en' });
    for (const s of ['Test Company', 'Tech One', 'E100', '2026-11-16', 'CLA-C01-RIG101-007', rig.name.en, 'BF']) assert.ok(msg.includes(s), s);
  });
  test('technician → management delay/NPT report and request', () => {
    const d = C.WA.tech.issue({ company, data, emp: data.employees[0], job, date: '2026-12-01', lang: 'ar', hours: 2.5, reason: 'عطل في الرافعة' });
    assert.ok(d.includes('2.5') && d.includes('عطل في الرافعة') && d.includes('E100'));
    const r = C.WA.tech.request({ company, data, emp: data.employees[0], job, date: '2026-12-01', lang: 'en', kind: 'Equipment', details: 'Spare tong dies 7"' });
    assert.ok(r.includes('Equipment') && r.includes('Spare tong dies 7"'));
  });
});

describe('Branding helpers (B2, B4)', () => {
  test('ink colour follows luminance', () => {
    assert.equal(C.Brand.ink('#334155'), '#FFFFFF');
    assert.equal(C.Brand.ink('#F59E0B'), '#111827');
    assert.ok(Math.abs(C.Brand.contrast('#000000', '#FFFFFF') - 21) < 0.01);
  });
  test('monogram fallback', () => {
    const svg = C.Brand.monogram('Test Company Services', '#123456');
    assert.ok(svg.startsWith('<svg') && svg.includes('>TC<') && svg.includes('#123456'));
    assert.ok(C.Brand.monogram('شركة الاختبار', '#123456').includes('>شا<'));
  });
  test('SVG sanitizer strips scripts and handlers', () => {
    const s = C.Brand.sanitizeSvg('<svg onload="alert(1)"><script>alert(2)</script><a href="javascript:x"><rect onclick="y"/></a><foreignObject>z</foreignObject></svg>');
    assert.ok(!/script|onload|onclick|javascript:|foreignObject/i.test(s));
    assert.ok(s.startsWith('<svg'));
  });
  test('low-contrast brand colours are flagged', () => {
    assert.equal(C.Brand.check({ primary: '#334155', accent: '#F59E0B' }).ok, true);
    assert.equal(C.Brand.check({ primary: '#FFFF99', accent: '#F59E0B' }).ok, false);
  });
});

describe('Store, roles & sync (R1–R3, S1–S4)', () => {
  const mk = (storage) => C.createStore({ storage, deviceId: 'dev-1', now: () => NOW, initial: () => C.seed(NOW) });
  test('seed is realistic and immediately usable', () => {
    const s = C.seed(NOW);
    const co = s.companies[s.activeId];
    const d = s.data[s.activeId];
    for (const c of ['CLA', 'CLB', 'CLC']) assert.ok(co.lists.clients.some((x) => x.code === c), c);
    assert.ok(co.lists.sites.some((x) => x.code === 'BASE'));
    assert.ok(co.lists.sizes.includes('2 3/8"') && co.lists.sizes.includes('30"'));
    assert.deepEqual(co.lists.attendanceCodes.map((x) => x.code), ['P', 'AL', 'SL', 'OFF', 'AB', 'UL']);
    assert.deepEqual(co.lists.bonusCodes.map((x) => [x.code, x.symbol]), [['BONUS', 'B'], ['FOOD', 'F'], ['MOVE', 'MV']]);
    assert.ok(co.lists.combos.some((x) => x.symbol === 'BF'));
    assert.ok(d.employees.length >= 12);
    assert.ok(d.employees.some((e) => e.type === 'Consultant') && d.employees.some((e) => e.type === 'Direct'));
    assert.ok(d.jobs.length >= 6);
    assert.ok(C.pob(co, d, '2026-12-01').total > 0);
    assert.ok(Object.keys(d.ts).length >= 10);
  });
  test('two stores on the same storage share state (management ↔ technician)', () => {
    const storage = memoryStorage();
    const mgmt = mk(storage);
    const tech = mk(storage);
    const id = mgmt.get().activeId;
    const emp = mgmt.get().data[id].employees.find((e) => e.role === 'Field' && !mgmt.get().data[id].techTs?.[e.id]);
    const r = tech.dispatch({ type: 'tday/set', payload: { emp: emp.id, date: '2026-12-01', c: 'SL' } }, { role: 'tech', empId: emp.id });
    assert.equal(r.ok, true);
    mgmt.reload();
    assert.equal(mgmt.get().data[id].techTs[emp.id]['2026-12-01'].c, 'SL');
    const per = C.periodForEmployee(mgmt.get().companies[id], emp, '2026-12-01');
    assert.equal(mgmt.dispatch({ type: 'tper/decide', payload: { id: C.tperId(emp.id, per.from), emp: emp.id, from: per.from, to: per.to, decision: 'approve', days: [{ date: '2026-12-01', c: 'SL' }] } }, { role: 'mgmt', level: 'admin', name: 'Boss' }).ok, true);
    assert.equal(mgmt.get().data[id].ts[emp.id]['2026-12-01'].c, 'SL');
    assert.ok(mgmt.get().data[id].outbox.length >= 1);
  });
  test('role guard: technicians only edit their own recent days; viewers are read-only; supervisors cannot rebrand', () => {
    const store = mk(memoryStorage());
    const id = store.get().activeId;
    const [a, b] = store.get().data[id].employees;
    const tech = { role: 'tech', empId: a.id };
    assert.equal(store.dispatch({ type: 'ts/set', payload: { emp: b.id, date: '2026-12-01', entry: { c: 'P' } } }, tech).error, 'forbidden');
    assert.equal(store.dispatch({ type: 'ts/set', payload: { emp: a.id, date: '2026-11-20', entry: { c: 'P' } } }, tech).error, 'window');
    assert.equal(store.dispatch({ type: 'ts/set', payload: { emp: a.id, date: '2026-11-29', entry: { c: 'P' } } }, tech).error, 'window', 'past days only through a request');
    assert.equal(store.dispatch({ type: 'ts/set', payload: { emp: a.id, date: '2026-12-01', entry: { c: 'SL' } } }, tech).error, 'needs-approval');
    assert.equal(store.dispatch({ type: 'ts/set', payload: { emp: a.id, date: '2026-12-01', entry: { c: 'P', start: '07:00' } } }, tech).ok, true, 'Start of today');
    assert.equal(store.dispatch({ type: 'tsreq/save', payload: { id: 'q1', emp: a.id, date: '2026-11-29', old: null, entry: { c: 'P' } } }, tech).ok, true);
    assert.equal(store.dispatch({ type: 'tsreq/save', payload: { id: 'q2', emp: a.id, date: '2026-11-20', old: null, entry: { c: 'P' } } }, tech).error, 'window');
    assert.equal(store.get().data[id].techTs[a.id]['2026-11-29'].c, 'P', 'a request from an older phone becomes his own record');
    assert.equal(store.dispatch({ type: 'job/save', payload: { id: 'x', wbs: 'X' } }, tech).error, 'forbidden');
    assert.equal(store.dispatch({ type: 'emp/save', payload: a }, { role: 'mgmt', level: 'viewer' }).error, 'forbidden');
    assert.equal(store.dispatch({ type: 'company/save', payload: store.get().companies[id] }, { role: 'mgmt', level: 'supervisor' }).error, 'forbidden');
    assert.equal(store.dispatch({ type: 'job/save', payload: { id: 'x', wbs: 'X', crew: [], sizes: [] } }, { role: 'mgmt', level: 'supervisor' }).ok, true);
  });
  test('locked period rejects edits until unlocked', () => {
    const store = mk(memoryStorage());
    const id = store.get().activeId;
    const e = store.get().data[id].employees[0];
    const admin = { role: 'mgmt', level: 'admin' };
    store.dispatch({ type: 'lock/add', payload: { from: '2026-11-16', to: '2026-11-30' } }, admin);
    assert.equal(store.dispatch({ type: 'ts/set', payload: { emp: e.id, date: '2026-11-20', entry: { c: 'AB' } } }, admin).error, 'locked');
    store.dispatch({ type: 'lock/remove', payload: { from: '2026-11-16', to: '2026-11-30' } }, admin);
    assert.equal(store.dispatch({ type: 'ts/set', payload: { emp: e.id, date: '2026-11-20', entry: { c: 'AB' } } }, admin).ok, true);
  });
  test('company profiles keep separate data partitions (B3)', () => {
    const store = mk(memoryStorage());
    const admin = { role: 'mgmt', level: 'admin' };
    const a = store.get().activeId;
    const nEmp = store.get().data[a].employees.length;
    const b = testCompany({ name: { en: 'Beta Co', ar: 'بيتا' } });
    store.dispatch({ type: 'company/save', payload: b }, admin);
    store.dispatch({ type: 'company/activate', payload: { id: b.id } }, admin);
    assert.equal(store.get().activeId, b.id);
    assert.equal(store.get().data[b.id].employees.length, 0);
    assert.equal(store.get().data[a].employees.length, nEmp);
  });
  test('sync: batch payload, success clears outbox, failure backs off, offline queues', async () => {
    const store = mk(memoryStorage());
    const admin = { role: 'mgmt', level: 'admin' };
    const id = store.get().activeId;
    const e = store.get().data[id].employees[0];
    store.dispatch({ type: 'settings/save', payload: { sync: { enabled: true, target: 'powerautomate', url: 'https://example.test/flow', token: 'secret' } } }, admin);
    store.dispatch({ type: 'ts/set', payload: { emp: e.id, date: '2026-12-01', entry: { c: 'P' } } }, admin);
    const calls = [];
    let status = 500;
    const sync = C.createSync({ store, deviceId: 'dev-1', now: () => NOW, fetch: async (url, init) => { calls.push({ url, init }); return { ok: status < 300, status, json: async () => ({ actions: [], serverTime: NOW.toISOString() }) }; } });
    const r1 = await sync.flush();
    assert.equal(r1.ok, false);
    assert.equal(r1.retryInMs, 5000);
    assert.ok(sync.status().nextRetryMs > 4000 && sync.status().nextRetryMs <= 5000, 'first retry in about 5 s');
    assert.ok(store.get().data[id].outbox.length > 0);
    status = 200;
    const r2 = await sync.flush({ force: true });
    assert.equal(r2.ok, true);
    assert.equal(store.get().data[id].outbox.length, 0);
    const body = JSON.parse(calls[1].init.body);
    assert.equal(body.target, 'powerautomate');
    assert.equal(body.companyId, id);
    assert.equal(body.deviceId, 'dev-1');
    assert.ok(body.actions.some((a) => a.type === 'ts/set'));
    assert.equal(calls[1].init.headers.Authorization, 'Bearer secret');
    assert.ok(!JSON.stringify(C.snapshot(store.get(), id, {})).includes('secret'), 'token never exported');
    const off = await sync.flush({ online: false });
    assert.equal(off.reason, 'offline');
  });
  test('remote actions merge last-writer-wins and respect locks', () => {
    const store = mk(memoryStorage());
    const admin = { role: 'mgmt', level: 'admin' };
    const id = store.get().activeId;
    const e = store.get().data[id].employees[0];
    store.dispatch({ type: 'ts/set', payload: { emp: e.id, date: '2026-12-01', entry: { c: 'P' } } }, admin);
    store.applyRemote([{ type: 'ts/set', at: '2020-01-01T00:00:00Z', payload: { emp: e.id, date: '2026-12-01', entry: { c: 'AB' } } }]);
    assert.equal(store.get().data[id].ts[e.id]['2026-12-01'].c, 'P');
    store.applyRemote([{ type: 'ts/set', at: '2030-01-01T00:00:00Z', payload: { emp: e.id, date: '2026-12-01', entry: { c: 'SL' } } }]);
    assert.equal(store.get().data[id].ts[e.id]['2026-12-01'].c, 'SL');
    store.dispatch({ type: 'lock/add', payload: { from: '2026-12-01', to: '2026-12-01' } }, admin);
    const res = store.applyRemote([{ type: 'ts/set', at: '2031-01-01T00:00:00Z', payload: { emp: e.id, date: '2026-12-01', entry: { c: 'AB' } } }]);
    assert.equal(res.conflicts.length, 1);
    assert.equal(store.get().data[id].ts[e.id]['2026-12-01'].c, 'SL');
  });
});

describe('i18n (U1)', () => {
  test('Arabic and English dictionaries have identical keys', () => {
    const en = Object.keys(C.I18N.en).sort();
    const ar = Object.keys(C.I18N.ar).sort();
    assert.deepEqual(ar.filter((k) => !en.includes(k)), []);
    assert.deepEqual(en.filter((k) => !ar.includes(k)), []);
  });
  test('interpolation', () => {
    assert.equal(C.t('en', 'test.hello', { name: 'Omar' }), 'Hello Omar');
    assert.equal(C.t('ar', 'test.hello', { name: 'عمر' }), 'مرحبا عمر');
  });
});

describe('Supabase sync client', () => {
  const mk = () => C.createStore({ storage: memoryStorage(), deviceId: 'dev-A', now: () => NOW, initial: () => C.seed(NOW) });
  const admin = { role: 'mgmt', level: 'admin' };
  test('sends JWT + cursor, applies snapshot then actions, records rejections, pages with hasMore', async () => {
    const store = mk();
    const id = store.get().activeId;
    store.dispatch({ type: 'settings/save', payload: { sync: { enabled: true, target: 'supabase', url: 'https://proj.supabase.co/' } } }, admin);
    store.dispatch({ type: 'sync/reset', payload: { cloudUser: 'u1' } });
    const e = store.get().data[id].employees[0];
    store.dispatch({ type: 'ts/set', payload: { emp: e.id, date: '2026-12-01', entry: { c: 'AB' } } }, admin);
    const sent = store.get().data[id].outbox.map((a) => a.id);
    const snap = C.snapshot(store.get(), id, {});
    snap.company.name = { en: 'From Cloud', ar: 'من السحابة' };
    snap.data.employees = snap.data.employees.slice(0, 3);
    const calls = [];
    const replies = [
      { snapshot: snap, actions: [{ id: 'r1', type: 'ts/set', payload: { emp: e.id, date: '2026-11-30', entry: { c: 'SL' } }, at: '2026-12-01T10:00:00Z', deviceId: 'dev-B' }], accepted: [], rejected: [{ id: sent[0], reason: 'locked' }], cursor: 7, hasMore: true },
      { actions: [{ id: 'r2', type: 'ts/set', payload: { emp: e.id, date: '2026-11-29', entry: { c: 'OFF' } }, at: '2026-12-01T10:00:00Z', deviceId: 'dev-B' }], accepted: [], rejected: [], cursor: 9, hasMore: false },
    ];
    const sync = C.createSync({ store, deviceId: 'dev-A', now: () => NOW, authHeaders: async () => ({ Authorization: 'Bearer jwt-1', apikey: 'anon' }),
      fetch: async (url, init) => { calls.push({ url, init: { ...init, body: JSON.parse(init.body) } }); return { ok: true, status: 200, json: async () => replies[calls.length - 1] }; } });
    const r = await sync.flush({ force: true });
    assert.equal(r.ok, true);
    assert.equal(calls[0].url, 'https://proj.supabase.co/functions/v1/ops-sync');
    assert.equal(calls[0].init.headers.Authorization, 'Bearer jwt-1');
    assert.equal(calls[0].init.headers.apikey, 'anon');
    assert.equal(calls[0].init.body.since, null);
    assert.deepEqual(calls[0].init.body.actions.map((a) => a.id), sent);
    assert.equal(calls[1].init.body.since, 7);
    assert.equal(calls[1].init.body.actions.length, 0);
    const d = store.get().data[id];
    assert.equal(store.get().companies[id].name.en, 'From Cloud');
    assert.equal(d.employees.length, 3);
    assert.equal(d.ts[e.id]['2026-11-30'].c, 'SL');
    assert.equal(d.ts[e.id]['2026-11-29'].c, 'OFF');
    assert.equal(d.syncCursor, 9);
    assert.equal(d.outbox.length, 0);
    assert.equal(d.syncRejected[0].reason, 'locked');
    assert.equal(d.settings.sync.target, 'supabase', 'local sync settings survive the snapshot');
    assert.equal(d.cloudUser, 'u1');
  });
  test('401 is reported as an auth problem and keeps the outbox', async () => {
    const store = mk();
    const id = store.get().activeId;
    store.dispatch({ type: 'settings/save', payload: { sync: { enabled: true, target: 'supabase', url: 'https://p.supabase.co' } } }, admin);
    store.dispatch({ type: 'ts/set', payload: { emp: store.get().data[id].employees[0].id, date: '2026-12-01', entry: { c: 'P' } } }, admin);
    const n = store.get().data[id].outbox.length;
    const sync = C.createSync({ store, authHeaders: async () => ({ Authorization: 'Bearer x' }), fetch: async () => ({ ok: false, status: 401, json: async () => ({ error: 'unauthenticated' }) }) });
    const r = await sync.flush({ force: true });
    assert.equal(r.reason, 'auth');
    assert.equal(store.get().data[id].outbox.length, n);
    const noAuth = C.createSync({ store, authHeaders: async () => { throw new Error('signed-out'); }, fetch: async () => { throw new Error('should not call'); } });
    assert.equal((await noAuth.flush({ force: true })).reason, 'auth');
  });
  test('snapshots never carry device sync state', () => {
    const store = mk();
    const id = store.get().activeId;
    store.dispatch({ type: 'sync/reset', payload: { cloudUser: 'u9', cursor: 42 } });
    const s = C.snapshot(store.get(), id, {});
    assert.equal(s.data.syncCursor, null);
    assert.equal(s.data.cloudUser, null);
  });
});

describe('Per-company code scheme (symbols for status, bonus, food and combinations)', () => {
  const custom = () => {
    const co = testCompany({ name: { en: 'Other Co', ar: 'أخرى' } });
    co.lists.bonusCodes.find((b) => b.code === 'BONUS').symbol = 'R';
    co.lists.bonusCodes.find((b) => b.code === 'FOOD').symbol = 'M';
    co.lists.combos = [{ status: 'P', allowances: ['BONUS', 'FOOD'], symbol: 'RM' }, { status: 'P', allowances: ['BONUS'], symbol: 'R' }, { status: 'P', allowances: ['FOOD'], symbol: 'M' }];
    co.lists.attendanceCodes.find((c) => c.code === 'AL').symbol = 'V';
    co.lists.aliases = { BF: 'RM', B: 'R', F: 'M' };
    return co;
  };
  test('renaming symbols changes display/export only — stored data is untouched', () => {
    const co = custom();
    const e = { c: 'P', b: ['BONUS', 'FOOD'] };
    assert.equal(C.companyCode(co, e), 'RM');
    assert.equal(C.companyCode(co, { c: 'AL', cty: 'OUT' }), 'V');
    assert.equal(C.encodeCell({ c: 'AL', cty: 'OUT' }, co), 'V@OUT');
    assert.deepEqual(C.decodeCell('RM', co), { c: 'P', b: ['BONUS', 'FOOD'] });
    assert.deepEqual(C.decodeCell('BF', co), { c: 'P', b: ['BONUS', 'FOOD'] }, 'other company spelling via alias');
    assert.deepEqual(C.decodeCell('V@OUT', co), { c: 'AL', cty: 'OUT', b: [] });
    assert.deepEqual(e, { c: 'P', b: ['BONUS', 'FOOD'] });
  });
  test('scheme validation catches duplicate symbols', () => {
    const co = custom();
    assert.deepEqual(C.checkScheme(co), []);
    co.lists.combos[1].symbol = 'M';
    assert.ok(C.checkScheme(co).some((x) => x.includes('M')));
  });
  test('Excel matrix round-trip under a custom scheme', () => {
    const co = custom();
    const data = C.emptyData();
    data.employees = [{ id: 'e1', empNo: '9964', name: { en: 'A', ar: '' }, role: 'Field', type: 'Direct', site: co.lists.sites[0].id, active: true }];
    data.ts.e1 = { '2026-12-01': { c: 'P', b: ['BONUS', 'FOOD'], site: co.lists.sites[0].id }, '2026-12-02': { c: 'AL', cty: 'OUT', b: [] }, '2026-12-03': { c: 'P', b: ['FOOD'] } };
    const rows = C.timesheetMatrix(co, data, ['2026-12-01', '2026-12-02', '2026-12-03'], 'en');
    assert.deepEqual(rows[1].slice(2), ['RM', 'V@OUT', 'M']);
    const pv = C.importTimesheet(co, C.emptyDataWith(data.employees), rows);
    assert.deepEqual(pv.errors, []);
    assert.deepEqual(pv.entries.map((x) => C.companyCode(co, x.entry)), ['RM', 'V', 'M']);
  });
  test('schema v1 data upgrades without rewriting anything: each company keeps the allowance codes it saved', () => {
    const v1 = C.seed(new Date('2026-12-01T09:00:00Z'));
    const id = v1.activeId;
    v1.schema = 1;
    v1.companies[id].lists.bonusCodes = [{ code: 'X1', requires: ['P'] }, { code: 'X2', requires: ['P'], rate: 7 }];
    delete v1.companies[id].lists.combos;
    const emp = v1.data[id].employees[0].id;
    v1.data[id].ts[emp] = { '2026-11-20': { c: 'P', b: ['X1'] }, '2026-11-21': { c: 'P', b: ['X2', 'X1'] } };
    const m = C.migrate(JSON.parse(JSON.stringify(v1)));
    assert.equal(m.schema, C.SCHEMA);
    const row = m.data[id].ts[emp];
    assert.deepEqual(row['2026-11-20'].b, ['X1'], 'saved entries are not rewritten');
    assert.deepEqual(row['2026-11-21'].b, ['X2', 'X1']);
    const L0 = m.companies[id].lists;
    assert.deepEqual(L0.bonusCodes.map((b) => [b.code, b.symbol]), [['X1', 'X1'], ['X2', 'X2'], ['MOVE', 'MV']]);
    assert.equal(L0.bonusCodes[1].rate, 7, 'rate kept');
    assert.deepEqual(L0.combos, [], 'no built-in combinations are added');
    assert.equal(C.companyCode(m.companies[id], row['2026-11-21']), 'P+X2+X1');
  });
  test('remote actions keep the allowance keys they carry (deduplicated)', () => {
    const store = C.createStore({ storage: memoryStorage(), deviceId: 'd', now: () => NOW, initial: () => C.seed(NOW) });
    const id = store.get().activeId;
    const e = store.get().data[id].employees[0].id;
    store.applyRemote([{ type: 'ts/set', at: '2030-01-01T00:00:00Z', payload: { emp: e, date: '2026-12-01', entry: { c: 'P', b: ['FOOD', 'BONUS', 'FOOD'] } } }]);
    assert.deepEqual(store.get().data[id].ts[e]['2026-12-01'].b, ['BONUS', 'FOOD']);
  });
  test('a new company starts empty: no clients, sites, allowances or combinations — and an existing company keeps its own', () => {
    const co = C.defaultCompany({ name: { en: 'Fresh Co', ar: 'جديدة' } });
    assert.deepEqual([co.lists.clients, co.lists.sites, co.lists.combos], [[], [], []]);
    assert.deepEqual(co.lists.bonusCodes.map((b) => b.code), ['MOVE'], 'only the automatic move day');
    assert.deepEqual(co.lists.attendanceCodes.map((x) => x.code), ['P', 'AL', 'SL', 'OFF', 'AB', 'UL']);
    assert.deepEqual(C.checkScheme(co), []);
    assert.equal(C.companyCode(co, { c: 'P', b: [] }), 'P');
    // a company saved by an earlier release keeps its clients, sites and codes through migrate()
    const old = C.seed(NOW);
    const before = JSON.stringify(old.companies[old.activeId].lists);
    const m = C.migrate(JSON.parse(JSON.stringify(old)));
    assert.equal(JSON.stringify(m.companies[m.activeId].lists), before);
    // a fresh company stays empty after a reload (migrate never adds built-in codes)
    const st = C.migrate(JSON.parse(JSON.stringify(C.initialState(co, C.emptyData()))));
    assert.deepEqual(st.companies[co.id].lists.bonusCodes.map((b) => b.code), ['MOVE']);
    assert.deepEqual(st.companies[co.id].lists.combos, []);
  });
  test('start empty: one empty company replaces everything saved on this device, and stays after a reload', () => {
    const storage = memoryStorage();
    const store = C.createStore({ storage, deviceId: 'd', now: () => NOW, initial: () => C.seed(NOW) });
    const extra = C.defaultCompany({ name: { en: 'Second', ar: 'ثانية' } });
    store.dispatch({ type: 'company/save', payload: extra }, { role: 'mgmt', level: 'admin' });
    assert.ok(storage.getItem('ops:v1:co:co_demo'));
    store.reset(C.emptyState({ lang: 'en', theme: 'dark' }));
    const st = store.get();
    assert.equal(Object.keys(st.companies).length, 1);
    const co = st.companies[st.activeId];
    assert.deepEqual([co.lists.clients, co.lists.sites, co.lists.combos], [[], [], []]);
    assert.deepEqual([st.data[st.activeId].employees, st.data[st.activeId].jobs, st.data[st.activeId].ts], [[], [], {}]);
    assert.deepEqual(st.prefs, { lang: 'en', theme: 'dark' });
    assert.equal(storage.getItem('ops:v1:co:co_demo'), null, 'sample company data removed from storage');
    assert.equal(storage.getItem(`ops:v1:co:${extra.id}`), null);
    const again = C.createStore({ storage, deviceId: 'd2', now: () => NOW, initial: () => C.seed(NOW) });
    assert.deepEqual(Object.keys(again.get().companies), [st.activeId], 'no demo data comes back on reload');
    assert.equal(again.data().employees.length, 0);
  });
  test('new allowance template', () => {
    const a = C.newAllowance('A1');
    assert.deepEqual([a.code, a.symbol, a.requires], ['A1', '', ['P']]);
  });
});

describe('Step 2 — Field-Time-Sheet features in the core', () => {
  test('dispatch tickets may repeat a WBS; planned jobs may not', () => {
    const st = C.seed();
    const cid = st.activeId;
    const by = { kind: 'mgmt', role: 'admin', name: 'Admin' };
    const r = (p) => C.reduce(st, { type: 'job/save', payload: p, by, at: '2026-12-01T00:00:00Z' });
    assert.equal(r({ id: 'j1', wbs: '1002', schedule: '2026-12-01T06:00', crew: [] }).ok, true);
    assert.equal(r({ id: 'j2', wbs: '1002', schedule: '2026-12-02T06:00', crew: [] }).ok, true);
    const w = st.data[cid].jobs[0].wbs;
    assert.equal(r({ id: 'j3', wbs: w, crew: [] }).ok, false);
  });
  const base = () => {
    const co = testCompany();
    const rig = co.lists.sites.find((s) => s.kind === 'Rig');
    rig.wbs = '1002'; rig.client = 'CLA';
    const data = C.emptyData();
    data.employees = [
      { id: 'a', empNo: '9964', name: { en: 'Tech Nine', ar: '' }, position: 'Tong Operator', role: 'Field', type: 'Direct', site: rig.id, rotation: '11/1', department: 'TRS - CLB', active: true },
      { id: 'b', empNo: '9932', name: { en: 'Hakeem Salim', ar: '' }, position: 'Stabber', role: 'Field', type: 'Consultant', site: rig.id, active: true },
    ];
    return { co, rig, data };
  };
  test('WBS → rig lookup (rigs registry)', () => {
    const { co, rig } = base();
    assert.equal(C.siteByWbs(co, '1002').id, rig.id);
    assert.equal(C.siteByWbs(co, ' 1002 ').id, rig.id);
    assert.equal(C.siteByWbs(co, '9999'), null);
  });
  test('date-range entry → one item per day, WBS fills the rig, company code parsed', () => {
    const { co, rig } = base();
    const items = C.rangeItems(co, { emp: 'a', from: '2026-12-01', to: '2026-12-03', code: 'BF', wbs: '1002', size: '9 5/8"', revenue: 1200 });
    assert.equal(items.length, 3);
    assert.deepEqual(items[0], { emp: 'a', date: '2026-12-01', entry: { c: 'P', b: ['BONUS', 'FOOD'], wbs: '1002', site: rig.id, size: '9 5/8"', revenue: 1200 } });
    assert.equal(items[2].date, '2026-12-03');
    assert.throws(() => C.rangeItems(co, { emp: 'a', from: '2026-12-03', to: '2026-12-01', code: 'P' }), /range/);
    assert.throws(() => C.rangeItems(co, { emp: 'a', from: '2026-12-01', to: '2026-12-01', code: 'ZZ' }), /code/);
  });
  test('all-time period spans the earliest record to today', () => {
    const { data } = base();
    data.ts.a = { '2026-01-03': { c: 'P' } };
    data.jobs = [{ id: 'j', start: '2025-12-30', crew: [] }];
    const days = C.allTimeDays(data, '2026-01-05');
    assert.equal(days[0], '2025-12-30');
    assert.equal(days[days.length - 1], '2026-01-05');
  });
  test('brush cycle follows the company code order and wraps to blank', () => {
    const { co } = base();
    const order = ['', ...C.symbolColumns(co)];
    assert.equal(C.cycleCode(co, ''), order[1]);
    assert.equal(C.cycleCode(co, order[order.length - 1]), '');
  });
  test('dispatch: push-to-timesheet writes the job code for the crew on the job date', () => {
    const { co, rig } = base();
    const job = { id: 'j1', wbs: '1002', site: rig.id, sizes: ['13 3/8"'], schedule: '2026-12-05T06:00', jobCode: 'B', revenue: 5000, crew: [{ emp: 'a' }, { emp: 'b' }] };
    const items = C.jobPushItems(co, job);
    assert.deepEqual(items.map((x) => [x.emp, x.date]), [['a', '2026-12-05'], ['b', '2026-12-05']]);
    assert.deepEqual(items[0].entry, { c: 'P', b: ['BONUS'], wbs: '1002', site: rig.id, size: '13 3/8"' });
  });
  test('dispatch thread messages are appended through the store (and synced)', () => {
    const store = C.createStore({ storage: memoryStorage(), deviceId: 'd', now: () => NOW, initial: () => C.seed(NOW) });
    const id = store.get().activeId;
    const job = store.get().data[id].jobs[0];
    const r = store.dispatch({ type: 'job/thread', payload: { jobId: job.id, msg: { id: 'm1', text: 'Crew on location 06:00', files: [{ id: 'f1', name: 'permit.pdf', type: 'application/pdf', size: 1234 }] } } }, { role: 'mgmt', level: 'supervisor', name: 'Sup' });
    assert.equal(r.ok, true);
    const t = store.get().data[id].jobs[0].thread;
    assert.equal(t.length, 1);
    assert.equal(t[0].by, 'Sup');
    assert.equal(t[0].files[0].name, 'permit.pdf');
    assert.ok(store.get().data[id].outbox.some((a) => a.type === 'job/thread'));
    assert.equal(store.dispatch({ type: 'job/thread', payload: { jobId: job.id, msg: { id: 'm2', text: 'x' } } }, { role: 'mgmt', level: 'viewer' }).error, 'forbidden');
  });
  test('analytics: jobs by size and by client (jobs + WBS from the timesheet), crew activity by selected codes', () => {
    const { co, rig, data } = base();
    data.jobs = [{ id: 'j1', wbs: '1002', client: 'CLA', site: rig.id, sizes: ['13 3/8"'], start: '2026-12-02', status: 'Completed', revenue: 5000, crew: [{ emp: 'a' }, { emp: 'b' }] }];
    data.ts.a = { '2026-12-02': { c: 'P', b: ['BONUS', 'FOOD'], wbs: '1002' }, '2026-12-03': { c: 'P', b: ['BONUS'], wbs: '7777', size: '7"', revenue: 800 }, '2026-12-04': { c: 'AL' } };
    data.ts.b = { '2026-12-03': { c: 'P', b: ['FOOD'], wbs: '7777', size: '7"' } };
    const days = C.D.range('2026-12-01', '2026-12-10');
    const a = C.analytics(co, data, days, { codes: ['BF', 'B'] });
    const size = Object.fromEntries(a.bySize.map((x) => [x.label, x]));
    assert.equal(size['13 3/8"'].jobs, 1);
    assert.equal(size['13 3/8"'].crew, 2);
    assert.equal(size['13 3/8"'].revenue, 5000);
    assert.equal(size['7"'].jobs, 1, 'timesheet-only WBS 7777 counts as a job');
    assert.equal(size['7"'].crew, 2);
    assert.equal(size['7"'].revenue, 800);
    const cl = Object.fromEntries(a.byClient.map((x) => [x.label, x]));
    assert.equal(cl.CLA.jobs, 1);
    const crewA = a.crew.find((x) => x.emp.id === 'a');
    assert.equal(crewA.counts.BF, 1);
    assert.equal(crewA.counts.B, 1);
    assert.equal(crewA.selected, 2);
    assert.equal(crewA.workDays, 2);
  });
  test('search matches ID, name, position, department and WBS/size worked in the period', () => {
    const { co, data } = base();
    data.ts.b = { '2026-12-03': { c: 'P', wbs: '7777', size: '7"' } };
    const days = C.D.range('2026-12-01', '2026-12-10');
    const hit = (q) => data.employees.filter((e) => C.matchesSearch(co, data, e, q, days)).map((e) => e.id);
    assert.deepEqual(hit('9964'), ['a']);
    assert.deepEqual(hit('stabber'), ['b']);
    assert.deepEqual(hit('clb'), ['a']);
    assert.deepEqual(hit('7777'), ['b']);
    assert.deepEqual(hit('7"'), ['b']);
  });
  test('employee import/export carries rotation, department and area (FTS columns)', () => {
    const { co, data } = base();
    const pv = C.importEmployees(co, data, [['ID Number', 'Name', 'Position', 'Rotation', 'Department', 'Area'], ['9999', 'New Tech', 'Helper', '2/1', 'TRS - CLC', 'KSA']]);
    assert.equal(pv.add[0].rotation, '2/1');
    assert.equal(pv.add[0].department, 'TRS - CLC');
    assert.equal(pv.add[0].area, 'KSA');
    assert.equal(pv.add[0].position, 'Helper');
    const rows = C.employeesTable(co, data, 'en');
    assert.ok(rows[0].includes('Rotation') && rows[0].includes('Department'));
  });
});

describe('Step 3 — Excel workbook (.xlsx) and Field-Time-Sheet import', () => {
  const seedCo = () => { const st = C.seed(); return { st, co: st.companies[st.activeId], data: st.data[st.activeId] }; };

  test('zip round trip and CRC-32', async () => {
    assert.equal(C.crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
    const z = C.Zip.write([{ name: 'a.txt', data: 'hello' }, { name: 'dir/ب.xml', data: '<x>مرحبا</x>' }]);
    const m = await C.Zip.read(z);
    assert.equal(new TextDecoder().decode(m.get('a.txt')), 'hello');
    assert.equal(new TextDecoder().decode(m.get('dir/ب.xml')), '<x>مرحبا</x>');
  });

  test('xlsx write → read keeps numbers, text (Arabic, symbols, XML specials), blanks and sheet names', async () => {
    const rows = [[2026, 'Name & <ID>', '', 'اسم'], [], ['', 30, 'BF', true]];
    const bytes = C.Xlsx.write([{ name: 'TS 2026', rows, rtl: true, freeze: { rows: 3, cols: 2 }, bold: [0] }, { name: 'TS 2026', rows: [['x']] }]);
    const sheets = await C.Xlsx.read(bytes);
    assert.deepEqual(sheets.map((s) => s.name), ['TS 2026', 'TS 2026 2']);
    assert.deepEqual(sheets[0].rows, [[2026, 'Name & <ID>', '', 'اسم'], [], ['', 30, 'BF', true]]);
  });

  test('xlsx reader handles shared strings with rich-text runs, absolute targets and sparse cells (deflate is covered by the Excel-made fixture)', async () => {
    const sheet = '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="2"><c r="B2" t="s"><v>0</v></c><c r="D2"><v>7.5</v></c></row></sheetData></worksheet>';
    const files = [
      { name: 'xl/workbook.xml', data: '<workbook xmlns:r="r"><sheets><sheet name="Data &amp; more" sheetId="1" r:id="rId1"/></sheets></workbook>' },
      { name: 'xl/_rels/workbook.xml.rels', data: '<Relationships><Relationship Id="rId1" Type="ws" Target="/xl/worksheets/s1.xml"/></Relationships>' },
      { name: 'xl/sharedStrings.xml', data: '<sst><si><r><t>B</t></r><r><t xml:space="preserve">F</t></r></si></sst>' },
      { name: 'xl/worksheets/s1.xml', data: sheet },
    ];
    const stored = C.Zip.write(files);
    const sheets = await C.Xlsx.read(stored);
    assert.deepEqual(sheets, [{ name: 'Data & more', rows: [[], ['', 'BF', '', 7.5]] }]);
    await assert.rejects(C.Xlsx.read(new Uint8Array([1, 2, 3])), /xlsx|zip/i);
  });

  test('company workbook export: 8 employee columns, 38-column months, code + WBS rows, totals by company symbols', () => {
    const { co, data } = seedCo();
    const e = data.employees.find((x) => x.empNo === 'E1001');
    data.ts[e.id] = { '2026-01-01': { c: 'P', b: ['BONUS', 'FOOD'], wbs: '1001' }, '2026-01-02': { c: 'P', b: ['BONUS'] }, '2026-02-03': { c: 'SL', b: [] } };
    const rows = C.companyWorkbook(co, data, 2026, [e]);
    assert.equal(rows[0][0], 2026);
    assert.equal(rows[1][8], 'January'); assert.equal(rows[1][8 + 38], 'February');
    assert.deepEqual(rows[2].slice(0, 8), ['ID Number', 'Name', 'Position', 'Category', 'Rotation', 'Department', 'Area', 'Status']);
    assert.equal(rows[2][8], 1); assert.equal(rows[2][8 + 30], 31);
    assert.deepEqual(C.workbookTotals(co), ['B', 'BF', 'F', 'SL', 'AL']);
    assert.deepEqual(rows[2].slice(8 + 32, 8 + 37), ['B', 'BF', 'F', 'SL', 'AL']);
    const [a, w] = [rows[3], rows[4]];
    assert.equal(a[0], 'E1001'); assert.equal(a[3], 'FIELD'); assert.match(a[7], /CONSULTANT|DIRECT EMPLOYEE/);
    assert.equal(a[8], 'BF'); assert.equal(w[8], 1001); assert.equal(a[9], 'B');
    assert.deepEqual(a.slice(8 + 32, 8 + 37), [1, 1, 0, 0, 0]);
    assert.equal(a[8 + 38 + 2], 'SL'); assert.equal(a[8 + 38 + 32 + 3], 1);
  });

  test('company workbook round trip through .xlsx', async () => {
    const { co, data } = seedCo();
    const rows = C.companyWorkbook(co, data, 2026, data.employees);
    const sheets = await C.Xlsx.read(C.Xlsx.write([{ name: 'TRS 2026 TimeSheet', rows }]));
    const pv = C.parseCompanyWorkbook(co, data, sheets);
    const expected = data.employees.reduce((n, e) => n + Object.keys(data.ts[e.id] || {}).filter((d) => d.startsWith('2026-')).length, 0);
    assert.equal(pv.employees.add.length, 0);
    assert.equal(pv.entries.length, expected);
    assert.deepEqual(pv.errors, []);
    for (const it of pv.entries.slice(0, 50)) {
      const orig = data.ts[it.emp][it.date];
      assert.equal(C.companyCode(co, it.entry), C.companyCode(co, orig), `${it.emp} ${it.date}`);
      assert.equal(it.entry.wbs || '', String(orig.wbs || ''));
    }
  });

  test('company workbook import from an Excel-made file: aliases, WBS-only days, new employees, unknown codes', async () => {
    const { co, data } = seedCo();
    co.lists.aliases.XBF = 'BF'; // the file uses this company's alternative spelling
    const sheets = await C.Xlsx.read(readFileSync(new URL('./fixtures/company-timesheet.xlsx', import.meta.url)));
    const pv = C.parseCompanyWorkbook(co, data, sheets);
    assert.deepEqual(pv.years, [2026]);
    assert.equal(pv.sheets.length, 1, 'the Employees sheet is not a timesheet');
    const [t200, t201] = pv.employees.add;
    assert.equal(t200.empNo, 'T200'); assert.equal(t200.name.en, 'Demo Operator One'); assert.equal(t200.position, 'TONG Operator'); assert.equal(t200.rotation, '11/1'); assert.equal(t200.department, 'TRS - DEMO');
    assert.equal(t201.name.ar, 'مشغل تجريبي'); assert.equal(t201.role, 'Workshop'); assert.equal(t201.type, 'Consultant');
    const at = (emp, d) => pv.entries.find((x) => x.emp === emp.id && x.date === d)?.entry;
    assert.deepEqual(at(t200, '2026-01-01'), { c: 'P', b: ['BONUS'], wbs: '1001', site: co.lists.sites.find((s) => s.code === 'RIG101').id });
    assert.deepEqual(at(t200, '2026-01-02').b, ['BONUS', 'FOOD'], 'XBF alias → BF');
    assert.deepEqual(at(t200, '2026-01-03'), { c: 'P', b: ['FOOD'] });
    assert.equal(at(t200, '2026-02-01').c, 'AL', 'V alias → AL');
    assert.equal(at(t200, '2026-02-02').c, 'SL');
    assert.equal(at(t200, '2026-01-31'), undefined);
    assert.equal(pv.entries.filter((x) => x.emp === t200.id).length, 5, 'totals columns are not read as days');
    assert.deepEqual(at(t201, '2026-01-05'), { c: 'P', b: ['BONUS'], wbs: '1003', site: co.lists.sites.find((s) => s.code === 'RIG310').id });
    assert.equal(pv.errors.length, 1); assert.match(pv.errors[0].reason, /ZZ/);
  });

  test('Field-Time-Sheet state → rigs/WBS, clients, employees (matched by ID), entries, dispatch jobs', () => {
    const { co, data } = seedCo();
    const fts = {
      employees: [
        { id: 'E1001', name: 'Changed Name', phone: '966511111111', position: 'Stabber', workSite: 'FIELD', contractType: 'DIRECT EMPLOYEE', rotation: '14/7' },
        { id: '9100', name: 'Demo Tech', phone: '', position: 'TONG Operator.', workSite: 'WORKSHOP', contractType: 'CONSULTANT', rotation: '2/1', department: 'TRS - DEMO', area: 'KSA' },
      ],
      entries: [
        { id: 'a', empId: '9100', date: '2026-01-03', code: 'BF', wbs: '1002', size: '13 3/8', rig: 'HP-700 DEMO', revenue: '1200' },
        { id: 'b', empId: '9100', date: '2026-01-04', code: 'B', wbs: '7777', size: '7', rig: 'HP-999 NEWCO' },
        { id: 'c', empId: 'NOPE', date: '2026-01-04', code: 'B' },
        null,
      ],
      opsJobs: [{ id: 'JOB_1', wbs: '7777', rig: 'HP-999 NEWCO', client: 'NEWCO', size: '7', revenue: 5000, schedule: '2026-01-04 06:00', jobCode: 'B', crewIds: ['9100'], status: 'OPEN', messages: [{ text: 'Go', attachments: [{ name: 'permit.pdf' }], time: '1/4/2026' }] }],
      rigsList: [{ id: 'r1', name: 'RIG205', client: 'CLB', wbs: '1002' }, { id: 'r2', name: 'HP-999', client: 'NEWCO', wbs: '7777' }],
    };
    assert.equal(C.isFts(fts), true);
    assert.throws(() => C.fromFieldTime(co, data, { app: 'ops' }), /Field-Time-Sheet/);
    const r = C.fromFieldTime(co, data, fts);
    assert.equal(r.counts.sites, 1); assert.equal(r.counts.clients, 1);
    const hp = r.company.lists.sites.find((s) => s.code === 'HP-999');
    assert.equal(hp.wbs, '7777'); assert.equal(hp.client, 'NEWCO');
    assert.equal(r.employees.update.length, 1); assert.equal(r.employees.update[0].mobile, '966511111111'); assert.equal(r.employees.update[0].rotation, '14/7');
    const demo = r.employees.add[0];
    assert.equal(demo.type, 'Consultant'); assert.equal(demo.role, 'Workshop');
    const a = r.entries.find((x) => x.date === '2026-01-03').entry;
    assert.deepEqual([a.c, a.b, a.wbs, a.size, a.revenue], ['P', ['BONUS', 'FOOD'], '1002', '13 3/8"', 1200]);
    assert.equal(a.site, co.lists.sites.find((s) => s.code === 'RIG205').id);
    assert.equal(r.entries.find((x) => x.date === '2026-01-04').entry.site, hp.id);
    assert.equal(r.errors.length, 1);
    const j = r.jobs[0];
    assert.deepEqual([j.wbs, j.site, j.schedule, j.jobCode, j.status, j.crew[0].emp, j.thread[0].files[0].name], ['7777', hp.id, '2026-01-04T06:00', 'B', 'In Progress', demo.id, 'permit.pdf']);
  });

  test('import/apply accepts jobs; FTS export shape round-trips back', () => {
    const st = C.seed(); const co = st.companies[st.activeId];
    const by = { kind: 'mgmt', role: 'admin', name: 'Admin' };
    const r = C.reduce(st, { type: 'import/apply', payload: { employees: [], entries: [], jobs: [{ id: 'job_fts_1', wbs: '1002', schedule: '2026-01-04T06:00', crew: [] }] }, by, at: '2026-12-01T00:00:00Z' });
    assert.equal(r.ok, true); assert.ok(st.data[st.activeId].jobs.some((j) => j.id === 'job_fts_1'));
    const data = st.data[st.activeId];
    const fts = C.toFieldTime(co, data);
    assert.equal(fts.employees.length, data.employees.length);
    assert.ok(fts.rigsList.some((x) => x.wbs === '1001' && x.name === 'RIG101'));
    const back = C.fromFieldTime(co, data, fts);
    assert.equal(back.employees.add.length, 0);
    assert.equal(back.entries.length, fts.entries.length);
    assert.deepEqual(back.errors, []);
  });
});

describe('Step 4 — fleet, crew status, move days, toolbox meetings, daily report, vacation import', () => {
  const T0 = '2026-12-10';
  const setup = () => {
    const st = C.seed(); const co = st.companies[st.activeId]; const data = st.data[st.activeId];
    const by = { kind: 'mgmt', role: 'admin', name: 'Admin' };
    const run = (type, payload) => C.reduce(st, { type, payload, by, at: `${T0}T08:00:00Z` });
    return { st, co, data, run, rig: (code) => co.lists.sites.find((s) => s.code === code) };
  };

  test('fleet flags and timing: overdue, due soon, on track, working, n/a; starting / working today / requested / not reported', () => {
    const { co, data, run, rig } = setup();
    for (const e of data.employees) delete data.ts[e.id]?.[T0];
    const e1 = data.employees[0];
    data.ts[e1.id][T0] = { c: 'P', b: [], wbs: '1003' };
    assert.equal(run('fleet/set', { site: rig('RIG101').id, rec: { area: 'North', size: '9 5/8"', nextSize: '7"', started: '2026-12-01', target: '2026-12-08' } }).ok, true);
    run('fleet/set', { site: rig('RIG205').id, rec: { size: '13 3/8"', started: T0, target: '2026-12-12' } });
    run('fleet/set', { site: rig('RIG310').id, rec: {} });
    const rows = C.fleetRows(co, data, T0);
    const by = (code) => rows.find((r) => r.site.code === code);
    assert.deepEqual([by('RIG101').flag, by('RIG101').timing, by('RIG101').days], ['OVERDUE', 'REQUESTED', -2]);
    assert.deepEqual([by('RIG205').flag, by('RIG205').timing], ['DUE_SOON', 'STARTING_TODAY']);
    assert.deepEqual([by('RIG310').flag, by('RIG310').timing, by('RIG310').crew.map((e) => e.id)], ['WORKING', 'WORKING_TODAY', [e1.id]]);
    assert.ok(!rows.some((r) => r.site.code === 'BASE'), 'only rigs (or sites with a record)');
    run('fleet/set', { site: rig('RIG101').id, rec: { target: '2026-12-30' } });
    assert.equal(C.fleetRows(co, data, T0).find((r) => r.site.code === 'RIG101').flag, 'ON_TRACK');
    run('fleet/set', { site: rig('RIG310').id, rec: null });
    for (const e of data.employees) delete data.ts[e.id]?.[T0];
    assert.deepEqual([C.fleetRows(co, data, T0).find((r) => r.site.code === 'RIG310').flag, C.fleetRows(co, data, T0).find((r) => r.site.code === 'RIG310').timing], ['NA', 'NOT_REPORTED']);
    const sizes = C.fleetSizes(C.fleetRows(co, data, T0));
    assert.deepEqual(sizes.find((x) => x.size === '13 3/8"'), { size: '13 3/8"', current: 1, next: 0 });
  });

  test('crew status: derived from today (on rig / workshop / vacation / sick / ready) with a manual override until a date', () => {
    const { co, data, run, rig } = setup();
    const [a, b, c, d, e] = data.employees.filter((x) => x.role !== 'Office');
    data.ts[a.id] = { [T0]: { c: 'P', b: [], site: rig('RIG101').id } };
    data.ts[b.id] = { [T0]: { c: 'P', b: [], site: 'st_base' } };
    data.ts[c.id] = { [T0]: { c: 'AL', b: [] } };
    data.ts[d.id] = { [T0]: { c: 'SL', b: [] } };
    data.ts[e.id] = { [T0]: { c: 'OFF', b: [] } };
    assert.deepEqual([a, b, c, d, e].map((x) => C.crewStatusOf(co, data, x, T0).status), ['ONRIG', 'WORKSHOP', 'VACATION', 'SICK', 'READY']);
    run('crew/status', { emp: e.id, status: 'WORKSHOP', until: '2026-12-11', note: 'Prep job' });
    assert.deepEqual(C.crewStatusOf(co, data, e, T0), { status: 'WORKSHOP', manual: true, note: 'Prep job', until: '2026-12-11' });
    assert.equal(C.crewStatusOf(co, data, e, '2026-12-12').manual, false, 'override expires');
    run('crew/status', { emp: e.id, status: '' });
    assert.equal(C.crewStatusOf(co, data, e, T0).status, 'READY');
    const counts = C.crewCounts(co, data, T0, [a, b, c, d, e]);
    assert.deepEqual(counts, { READY: 1, ONRIG: 1, WORKSHOP: 1, VACATION: 1, SICK: 1 });
  });

  test('move day: 2+ WBS on a worked day counts the MOVE allowance automatically (company symbol and rate)', () => {
    const { co, data } = setup();
    const e = data.employees[0];
    data.ts[e.id] = { '2026-12-01': { c: 'P', b: ['BONUS'], wbs: '1001, 1002' }, '2026-12-02': { c: 'P', b: [], wbs: '1001' }, '2026-12-03': { c: 'AL', b: [], wbs: '1001, 1002' } };
    assert.deepEqual(C.wbsList(' 1001, 1002 / 1001 '), ['1001', '1002']);
    assert.equal(C.siteByWbs(co, '1002, 1001').code, 'RIG205');
    const mv = co.lists.bonusCodes.find((b) => b.code === 'MOVE');
    mv.rate = 150; mv.symbol = 'MD';
    const t = C.totals(co, data, e.id, ['2026-12-01', '2026-12-02', '2026-12-03']);
    assert.equal(t.bonus.MOVE, 1);
    assert.equal(t.bonusAmount.MOVE, 150);
    assert.deepEqual(C.moveDays(co, data, e.id, ['2026-12-01', '2026-12-02', '2026-12-03']), ['2026-12-01']);
    assert.equal(C.companyCode(co, data.ts[e.id]['2026-12-01']), 'B', 'day code unchanged');
    const head = C.summaryTable(co, data, ['2026-12-01'], 'en', [e])[0];
    assert.ok(head.some((h) => String(h).startsWith('MD ')));
  });

  test('older companies gain MOVE and toolbox-meeting templates on load', () => {
    const st = C.seed(); const co = st.companies[st.activeId];
    co.lists.bonusCodes = co.lists.bonusCodes.filter((b) => b.code !== 'MOVE'); delete co.lists.tbmTemplates;
    C.migrate(st);
    assert.ok(co.lists.bonusCodes.some((b) => b.code === 'MOVE'));
    assert.equal(co.lists.tbmTemplates.length, C.DEFAULT_TBM.length);
  });

  test('toolbox meetings per job: save, edit, remove; supervisor allowed, viewer not; synced', () => {
    const { st, data, run } = setup();
    const j = data.jobs[0];
    assert.equal(run('job/tbm', { jobId: j.id, tbm: { id: 't1', date: T0, topic: 'Pinch points', hazards: 'Tongs', controls: 'Hands off', attendees: ['emp_E1001'], conductedBy: 'Sup' } }).ok, true);
    run('job/tbm', { jobId: j.id, tbm: { id: 't1', date: T0, topic: 'Pinch points & hands', attendees: ['emp_E1001', 'emp_E1002'] } });
    assert.equal(j.tbm.length, 1); assert.equal(j.tbm[0].attendees.length, 2);
    run('job/tbm', { jobId: j.id, remove: 't1' });
    assert.equal(j.tbm.length, 0);
    assert.equal(run('job/tbm', { jobId: 'nope', tbm: { id: 'x' } }).ok, false);
    const store = C.createStore({ storage: memoryStorage(), now: () => new Date(`${T0}T09:00:00Z`) });
    const jid = store.get().data[store.get().activeId].jobs[0].id;
    assert.equal(store.dispatch({ type: 'job/tbm', payload: { jobId: jid, tbm: { id: 't2', date: T0, topic: 'x', attendees: [] } } }, { role: 'mgmt', level: 'supervisor', name: 'Sup' }).ok, true);
    assert.equal(store.dispatch({ type: 'crew/status', payload: { emp: 'emp_E1001', status: 'READY' } }, { role: 'mgmt', level: 'viewer' }).error, 'forbidden');
    assert.ok(store.get().data[store.get().activeId].outbox.some((a) => a.type === 'job/tbm'));
    void st;
  });

  test('daily report text: header, POB, crew statuses, fleet with attention list, move days, TBM, leave', () => {
    const { co, data, run, rig } = setup();
    const e = data.employees[0];
    data.ts[e.id][T0] = { c: 'P', b: [], wbs: '1001, 1002' };
    run('fleet/set', { site: rig('RIG101').id, rec: { area: 'North', size: '9 5/8"', target: '2026-12-09' } });
    run('job/tbm', { jobId: data.jobs[0].id, tbm: { id: 't1', date: T0, topic: 'Lifting', attendees: [e.id] } });
    const txt = C.dailyReport(co, data, T0, 'en');
    assert.ok(txt.startsWith(`🏢 ${co.name.en}`));
    for (const s of ['Daily report', 'POB', 'Overdue', 'North', '1 days overdue', 'Move days', e.empNo, 'Lifting']) assert.ok(txt.includes(s), s);
    const ar = C.dailyReport(co, data, T0, 'ar');
    assert.ok(ar.includes('التقرير اليومي'));
  });

  test('vacation import: Excel serial and dd/mm/yyyy dates, leave type by company symbol, errors', () => {
    const { co, data } = setup();
    assert.equal(C.toIsoDate(46356), '2026-11-30');
    assert.equal(C.toIsoDate('05/01/2026'), '2026-01-05');
    assert.equal(C.toIsoDate('2026-02-03T00:00'), '2026-02-03');
    const rows = [['Employee ID', 'From', 'To', 'Type', 'Country'], ['E1001', 46356, 46358, '', 'OUT'], ['E1002', '05/01/2026', '06/01/2026', 'V', ''], ['E1003', '2026-01-05', '', 'SL', ''], ['X9', '2026-01-01', '2026-01-02', '', ''], ['E1004', '2026-01-05', '2026-01-04', '', ''], ['E1005', '2026-01-05', '2026-01-05', 'BF', '']];
    const pv = C.importVacation(co, data, rows);
    assert.equal(pv.entries.filter((x) => x.emp === 'emp_E1001').length, 3);
    assert.deepEqual(pv.entries[0], { emp: 'emp_E1001', date: '2026-11-30', entry: { c: 'AL', b: [], cty: 'OUT' } });
    assert.deepEqual(pv.entries.filter((x) => x.emp === 'emp_E1002').map((x) => [x.date, x.entry.c]), [['2026-01-05', 'AL'], ['2026-01-06', 'AL']]);
    assert.equal(pv.entries.find((x) => x.emp === 'emp_E1003').entry.c, 'SL');
    assert.equal(pv.errors.length, 3);
    assert.equal(pv.people, 3);
  });
  test('dispatching a second WBS on the same day keeps both (move day)', () => {
    const { co, data } = setup();
    const e = data.employees[0];
    data.ts[e.id][T0] = { c: 'P', b: ['BONUS'], wbs: '1001', site: 'st_rig101' };
    const [it] = C.jobPushItems(co, { wbs: '1002', schedule: `${T0}T14:00`, jobCode: 'B', site: 'st_rig205', crew: [{ emp: e.id }] }, data);
    assert.deepEqual([it.entry.wbs, it.entry.site], ['1001, 1002', 'st_rig101']);
    assert.equal(C.isMoveDay(co, it.entry), true);
  });
});

describe('Step 5 — service tickets', () => {
  const setup = () => { const st = C.seed(); return { st, co: st.companies[st.activeId], data: st.data[st.activeId] }; };
  const TICKET = `TUBULAR SERVICES
SERVICE TICKET No: ST-2026-0457
Date: 08/12/2026
Client: CLB   Rig: RIG 205   WBS: 1002
Casing run 13-3/8" and 9 5/8" casing
Crew: E1007 Tech, E1009
Joints run: 118
Total hours: 14.5
Grand Total (SAR): 48,250.00`;

  test('dates in several formats (incl. Arabic digits)', () => {
    assert.equal(C.ticketDate('08/12/2026'), '2026-12-08');
    assert.equal(C.ticketDate('2026-1-5'), '2026-01-05');
    assert.equal(C.ticketDate('Job done 3 Dec 2026'), '2026-12-03');
    assert.equal(C.ticketDate('December 4, 2026'), '2026-12-04');
    assert.equal(C.ticketDate('٠٩/١٢/٢٠٢٦'), '2026-12-09');
    assert.equal(C.ticketDate('no date'), '');
  });

  test('reads ticket no, date, WBS → rig, client, sizes, crew, joints, hours and amount', () => {
    const { co, data } = setup();
    const t = C.parseTicket(co, data, TICKET);
    assert.equal(t.ticketNo, 'ST-2026-0457');
    assert.equal(t.date, '2026-12-08');
    assert.equal(t.wbs, '1002');
    assert.equal(t.site, 'st_rig205');
    assert.equal(t.client, 'CLB');
    assert.deepEqual(t.sizes, ['13 3/8"', '9 5/8"']);
    assert.deepEqual(t.crew, ['emp_E1007', 'emp_E1009']);
    assert.deepEqual([t.joints, t.hours, t.amount], [118, 14.5, 48250]);
    assert.ok(['ticketNo', 'date', 'wbs', 'site', 'client', 'sizes', 'crew', 'joints', 'hours', 'amount'].every((k) => t.found.includes(k)));
  });

  test('unlabelled text: a known WBS and a rig code still match; Arabic labels; missing values stay empty', () => {
    const { co, data } = setup();
    const t = C.parseTicket(co, data, 'تذكرة\nرقم التذكرة: A-77\nالتاريخ: ١٠/١٢/٢٠٢٦\nwork on rig101 for 1001 crew E1001\nالإجمالي: 1,200');
    assert.deepEqual([t.ticketNo, t.date, t.wbs, t.site, t.client, t.amount], ['A-77', '2026-12-10', '1001', 'st_rig101', 'CLA', 1200]);
    assert.deepEqual([t.joints, t.hours, t.sizes], ['', '', []]);
    const empty = C.parseTicket(co, data, '');
    assert.deepEqual(empty.found, []);
  });

  test('ticket → new completed job with crew days in the timesheet, or adds to the planned job with the same WBS', () => {
    const { co, data } = setup();
    for (const e of data.employees) delete data.ts[e.id]?.['2026-12-08'];
    const t = C.parseTicket(co, data, TICKET);
    const r = C.ticketToJob(co, data, t, { code: 'BF', fileMeta: { id: 'f1', name: 'ticket.pdf' } });
    assert.equal(r.isNew, true);
    assert.deepEqual([r.job.wbs, r.job.site, r.job.status, r.job.start, r.job.joints, r.job.revenue], ['1002', 'st_rig205', 'Completed', '2026-12-08', 118, 48250]);
    assert.deepEqual(r.job.tickets[0], { no: 'ST-2026-0457', date: '2026-12-08', file: 'ticket.pdf', fileId: 'f1', joints: 118, hours: 14.5, amount: 48250 });
    assert.deepEqual(r.items.map((x) => [x.emp, x.date, x.entry.c, x.entry.b, x.entry.wbs]), [['emp_E1007', '2026-12-08', 'P', ['BONUS', 'FOOD'], '1002'], ['emp_E1009', '2026-12-08', 'P', ['BONUS', 'FOOD'], '1002']]);
    const planned = data.jobs[0];
    const t2 = { ...t, wbs: planned.wbs, crew: ['emp_E1012'], joints: 10, amount: 100 };
    const r2 = C.ticketToJob(co, data, t2, {});
    assert.equal(r2.isNew, false);
    assert.equal(r2.job.id, planned.id);
    assert.ok(r2.job.crew.some((c) => c.emp === 'emp_E1012'));
    assert.equal(r2.job.revenue, (Number(planned.revenue) || 0) + 100);
    assert.equal(r2.items.length, 0, 'no code → nothing pushed to the timesheet');
  });
});

describe('Step 6 — smart ops', () => {
  // a small, fully controlled company: 4 field crew, 1 mechanic, one rig with WBS 7001, today = 2026-12-20
  const TODAY = '2026-12-20';
  function smart() {
    const co = testCompany({ name: { en: 'Test Company', ar: 'شركة الاختبار' } });
    const rig = co.lists.sites.find((s) => s.kind === 'Rig');
    rig.wbs = '7001';
    const base = co.lists.sites.find((s) => s.kind !== 'Rig');
    const data = C.emptyData();
    const mk = (id, no, position, role = 'Field', rotation = '28/28') => ({ id, empNo: no, name: { en: `Name ${no}`, ar: `اسم ${no}` }, role, type: 'Direct', site: rig.id, position, rotation, active: true });
    data.employees = [mk('a', 'A1', 'Tong Operator'), mk('b', 'B1', 'Tong Operator'), mk('c', 'C1', 'Stabber'), mk('d', 'D1', 'CRT Operator'), mk('m', 'M1', 'Mechanic', 'Workshop')];
    // every day filled for the last 70 days: OFF by default
    for (const e of data.employees) { data.ts[e.id] = {}; for (let i = 0; i <= 70; i++) data.ts[e.id][C.D.add(TODAY, -i)] = { c: 'OFF', b: [] }; }
    const work = (id, from, to, wbs = '7001', extra = {}) => { for (const d of C.D.range(from, to)) data.ts[id][d] = { c: 'P', b: ['BONUS', 'FOOD'], site: rig.id, wbs, ...extra }; };
    return { co, data, rig, base, work };
  }

  test('rotation text → days on duty; unclear values fall back to the company default', () => {
    assert.deepEqual(['28/28', '21x7', '14/14', '4w/2w', '2m/1m', '14d/7d', '2/1', '11/1', '', 'n/a'].map(C.rotationOnDays), [28, 21, 14, 28, 60, 14, null, null, null, null]);
    const { co } = smart();
    assert.equal(C.smartCfg(co).rotationDays, 28);
    co.smart = { rotationDays: '21', dueSoonDays: -1 };
    assert.equal(C.smartCfg(co).rotationDays, 21);
    assert.equal(C.smartCfg(co).dueSoonDays, 3, 'invalid values keep the default');
  });

  test('alerts: rig overdue / due soon, missing timesheet days, crew coming off or past rotation', () => {
    const { co, data, rig, work } = smart();
    const rig2 = { ...rig, id: 'st_r2', code: 'R2', name: { en: 'Rig Two', ar: 'حفار 2' }, wbs: '7002' };
    co.lists.sites.push(rig2);
    data.fleet = { [rig.id]: { target: C.D.add(TODAY, -2) }, [rig2.id]: { target: C.D.add(TODAY, 1) } };
    delete data.ts.c[C.D.add(TODAY, -1)]; delete data.ts.c[C.D.add(TODAY, -3)];
    work('a', C.D.add(TODAY, -26), TODAY); // 27 days on a 28/28 rotation → 1 day left
    work('b', C.D.add(TODAY, -31), TODAY); // 32 days → past it
    const al = C.alerts(co, data, TODAY);
    const by = Object.fromEntries(al.map((a) => [a.id, a]));
    assert.equal(by[`fleet:${rig.id}`].level, 'bad');
    assert.equal(C.alertText(by[`fleet:${rig.id}`], 'en'), `${rig.name.en}: target date passed 2 days ago (${C.D.add(TODAY, -2)})`);
    assert.equal(by['fleet:st_r2'].level, 'warn');
    assert.match(C.alertText(by['fleet:st_r2'], 'ar'), /حفار 2: موعده بعد 1 يوم/);
    assert.deepEqual(by['missing:c'].dates, [C.D.add(TODAY, -3), C.D.add(TODAY, -1)]);
    assert.equal(by['missing:c'].level, 'warn');
    assert.deepEqual([by['rotation:a'].level, by['rotation:a'].vars.n, by['rotation:a'].vars.left], ['warn', 27, 1]);
    assert.deepEqual([by['rotation:b'].level, by['rotation:b'].key], ['bad', 'al.rotOver']);
    assert.ok(!by['rotation:c'] && !by['missing:a']);
    assert.deepEqual(al.map((a) => a.level), [...al.map((a) => a.level)].sort((x, y) => (x === y ? 0 : x === 'bad' ? -1 : 1)), 'most urgent first');
    // settings: a shorter look-back ignores the older gap; a wider due-soon window
    co.smart = { lookbackDays: 2, dueSoonDays: 0 };
    const al2 = C.alerts(co, data, TODAY);
    assert.deepEqual(al2.find((a) => a.id === 'missing:c').dates, [C.D.add(TODAY, -1)]);
    assert.ok(!al2.some((a) => a.id === 'fleet:st_r2'));
  });

  test('crew planning: ready crew only, rested and fair first, rig experience counts, positions spread', () => {
    const { co, data, rig, work } = smart();
    work('a', C.D.add(TODAY, -40), C.D.add(TODAY, -2)); // just back, worked a lot
    work('b', C.D.add(TODAY, -30), C.D.add(TODAY, -15)); // rested 14 days
    work('c', C.D.add(TODAY, -25), C.D.add(TODAY, -10)); // rested 9 days
    work('d', C.D.add(TODAY, -30), C.D.add(TODAY, -20), '9999'); // rested 19 days, never on this rig
    const r = C.suggestCrew(co, data, { site: rig.id, date: TODAY, n: 3 });
    assert.ok(!r.rows.some((x) => x.emp.id === 'm'), 'workshop staff are not offered for a rig crew');
    const order = r.rows.map((x) => x.emp.id);
    assert.deepEqual(order, ['d', 'b', 'c', 'a']);
    assert.equal(r.rows.find((x) => x.emp.id === 'a').shortRest, true);
    assert.deepEqual(r.rows.find((x) => x.emp.id === 'b').reasons.map((x) => x.key), ['cp.rest', 'cp.field', 'cp.site']);
    assert.deepEqual(r.picks, ['d', 'b', 'c'], 'two tong operators only after the other positions');
    // sick today → not offered; booked on another open job that day → not offered
    data.crewStatus = { d: { status: 'SICK' } };
    data.jobs = [{ id: 'j1', wbs: '7001', site: rig.id, status: 'Planned', start: TODAY, end: C.D.add(TODAY, 3), crew: [{ emp: 'b' }] }];
    const r2 = C.suggestCrew(co, data, { site: rig.id, date: TODAY, n: 2 });
    assert.deepEqual(r2.rows.map((x) => x.emp.id), ['c', 'a']);
    // a booked job that ends before the date counts as worked until its end (no fake rest)
    const r3 = C.suggestCrew(co, data, { site: rig.id, date: C.D.add(TODAY, 4), n: 1 });
    assert.equal(r3.rows.find((x) => x.emp.id === 'b').rest, 0);
  });

  test('crew plan per waiting rig: shows the crew already dispatched, else suggestions, nobody twice', () => {
    const { co, data, rig } = smart();
    const rig2 = { ...rig, id: 'st_r2', code: 'R2', name: { en: 'Rig Two', ar: 'حفار 2' }, wbs: '7002' };
    co.lists.sites.push(rig2);
    data.fleet = { [rig.id]: { nextSize: '7"', target: C.D.add(TODAY, 2) }, [rig2.id]: { nextSize: '9 5/8"', target: C.D.add(TODAY, 5) } };
    let plan = C.crewPlan(co, data, TODAY, { n: 2 });
    assert.deepEqual(plan.map((p) => p.site.id), [rig.id, rig2.id]);
    const all = plan.flatMap((p) => p.suggest.picks);
    assert.equal(new Set(all).size, all.length);
    data.jobs = [{ id: 'j1', wbs: '7001', site: rig.id, status: 'Planned', start: C.D.add(TODAY, 1), end: C.D.add(TODAY, 6), crew: [{ emp: 'a' }, { emp: 'b' }] }];
    plan = C.crewPlan(co, data, TODAY, { n: 2 });
    assert.deepEqual(plan[0].assigned, ['a', 'b']);
    assert.deepEqual(plan[0].suggest.picks, []);
  });

  test('smart fill-in: the open job you are on that day comes first, then your history; usual code and rig', () => {
    const { co, data, rig, work } = smart();
    work('a', C.D.add(TODAY, -10), C.D.add(TODAY, -1), '7001', { b: ['BONUS'] });
    work('c', C.D.add(TODAY, -5), C.D.add(TODAY, -1), '8123');
    data.jobs = [{ id: 'j9', wbs: '8123', site: rig.id, status: 'In Progress', start: C.D.add(TODAY, -5), end: C.D.add(TODAY, 2), crew: [{ emp: 'a' }] }];
    const s = C.fillSuggest(co, data, { emp: 'a', date: TODAY });
    assert.equal(s[0].wbs, '8123', 'dispatched job covering today');
    assert.equal(s[1].wbs, '7001', 'then the WBS worked yesterday');
    assert.equal(s[0].site, rig.id);
    assert.deepEqual(C.fillSuggest(co, data, { emp: 'a', date: TODAY, q: '70' }).map((x) => x.wbs), ['7001']);
    const fc = C.fillCode(co, data, { emp: 'a', wbs: '7001' });
    assert.deepEqual([fc.code, fc.site], [C.companyCode(co, { c: 'P', b: ['BONUS'] }), rig.id]);
    assert.equal(C.fillCode(co, data, { emp: 'b', wbs: '8123' }).code, C.companyCode(co, { c: 'P', b: ['BONUS', 'FOOD'] }), "another crew member's usual code at that WBS");
  });

  test('AI: the context is built locally (names can be hidden) and the request carries no key', () => {
    const st = C.seed(new Date('2026-12-11T09:00:00Z'));
    const co = st.companies[st.activeId], data = st.data[st.activeId];
    const t = '2026-12-11';
    const ctx = C.aiContext(co, data, t, 'en');
    assert.match(ctx, /## Alerts/);
    assert.match(ctx, /## Crew suggestions for the next rigs/);
    assert.ok(ctx.includes(data.employees[0].name.en));
    const anon = C.aiContext(co, data, t, 'en', { anonymize: true }) + C.aiContext(co, data, t, 'ar', { anonymize: true });
    assert.deepEqual(data.employees.filter((e) => anon.includes(e.name.en) || anon.includes(e.name.ar) || anon.includes(e.empNo)).map((e) => e.empNo), []);
    assert.match(anon, /Crew-01/);
    const req = C.aiRequest(ctx, 'Which rigs are late?', 'ar');
    assert.equal(req.model, C.AI_MODEL);
    assert.equal(req.model, 'claude-opus-5-5');
    assert.match(req.system, /Arabic/);
    assert.ok(req.messages[0].content.endsWith('Which rigs are late?'));
    assert.ok(!JSON.stringify(req).includes('sk-ant'), 'no key in the body');
    assert.ok(!('temperature' in req) && !('thinking' in req));
  });
});

describe('Step 7 — closing the old timesheet site gaps (core)', () => {
  const sheet = () => [
    ['Jobs list exported from a spreadsheet'], [],
    ['WBS', 'Rig', 'Client', 'Pipe Size', 'Status', 'Date', 'End', 'Crew', 'Revenue', 'Remarks'],
    ['5001', 'RIG101', 'CLA', '9 5/8" / 7"', 'open', '46000', '46002', 'E100; Tech Two; Nobody', '12,500', 'first'],
    ['5001', '', '', '13 3/8', '', '', '', 'Tech Four (E103)', '', 'second'],
    ['', 'X', '', '', '', '', '', '', '', ''],
    ['5002', 'New Rig 9', 'New Client', '', 'weird', 'bad', '', '', 'abc', ''],
  ];
  test('jobs: headers are recognised, and the header row is found below a title', () => {
    const { company, data } = fixture();
    const pv = C.importJobs(company, data, sheet());
    assert.equal(pv.headerRow, 3);
    assert.deepEqual(pv.map, { wbs: 0, site: 1, client: 2, sizes: 3, status: 4, start: 5, end: 6, crew: 7, revenue: 8, notes: 9 });
    assert.deepEqual(C.guessJobColumns(['رقم WBS', 'الحفار', 'العميل']), { wbs: 0, site: 1, client: 2 });
  });
  test('jobs: rows with the same WBS merge into one job; values are parsed and checked', () => {
    const { company, data, rig } = fixture();
    const pv = C.importJobs(company, data, sheet(), undefined, { canCreate: true });
    const j = pv.add.find((x) => x.wbs === '5001');
    assert.equal(j.site, rig.id);
    assert.equal(j.client, 'CLA');
    assert.deepEqual(j.sizes, ['9 5/8"', '7"', '13 3/8"']);
    assert.equal(j.status, 'In Progress');
    assert.equal(j.start, '2025-12-09'); // Excel date serial
    assert.equal(j.end, '2025-12-11');
    assert.deepEqual(j.crew.map((c) => c.emp), ['e1', 'e2', 'e4']); // by ID, by name, and "Name (ID)"
    assert.equal(j.revenue, 12500);
    assert.equal(j.notes, 'first\nsecond');
    assert.deepEqual(pv.errors, [{ row: 6, reason: 'missing WBS' }]);
    assert.deepEqual(pv.warnings.map((w) => w.reason), ['unknown crew member Nobody', 'unknown status weird (kept as Planned)', 'bad date bad', 'revenue is not a number: abc']);
    const j2 = pv.add.find((x) => x.wbs === '5002');
    assert.equal(j2.status, 'Planned');
    assert.deepEqual(pv.newSites, ['New Rig 9']);
    assert.deepEqual(pv.newClients, ['New Client']);
    assert.ok(pv.company.lists.sites.some((s) => s.id === j2.site && s.code === 'New Rig 9' && s.client === 'New Client'));
  });
  test('jobs: without admin rights unknown sites and clients are reported, not created', () => {
    const { company, data } = fixture();
    const pv = C.importJobs(company, data, sheet(), undefined, { canCreate: false });
    assert.equal(pv.company, null);
    assert.deepEqual(pv.newSites, []);
    assert.ok(pv.warnings.some((w) => w.reason === 'unknown site New Rig 9'));
    assert.ok(pv.warnings.some((w) => w.reason === 'unknown client New Client'));
    assert.equal(pv.add.find((x) => x.wbs === '5002').site, '');
  });
  test('jobs: an existing WBS updates that job and adds crew and sizes', () => {
    const { company, data, rig } = fixture();
    data.jobs.push({ id: 'job_x', wbs: '5001', client: 'CLA', site: rig.id, status: 'Planned', sizes: ['7"'], crew: [{ emp: 'e3', role: 'Supervisor' }], notes: 'old' });
    const pv = C.importJobs(company, data, sheet());
    assert.equal(pv.add.some((x) => x.wbs === '5001'), false);
    const u = pv.update.find((x) => x.wbs === '5001');
    assert.equal(u.id, 'job_x');
    assert.equal(u.status, 'In Progress');
    assert.deepEqual(u.crew.map((c) => c.emp), ['e3', 'e1', 'e2', 'e4']);
    assert.equal(u.crew[0].role, 'Supervisor');
    assert.deepEqual(u.sizes, ['7"', '9 5/8"', '13 3/8"']);
  });
  test('jobs: the column mapping can be changed, and a missing WBS column is an error', () => {
    const { company, data } = fixture();
    const rows = [['Ref', 'Where'], ['7001', 'RIG205']];
    const none = C.importJobs(company, data, rows);
    assert.equal(none.add.length, 0);
    assert.deepEqual(none.errors.map((e) => e.reason), ['choose the WBS column']);
    const pv = C.importJobs(company, data, rows, { wbs: 0, site: 1 });
    assert.equal(pv.add[0].wbs, '7001');
    assert.equal(pv.add[0].site, company.lists.sites.find((s) => s.code === 'RIG205').id);
    const off = C.importJobs(company, data, rows, { wbs: 0, site: -1 });
    assert.equal(off.add[0].site, '');
  });
  test('jobs: crew days go to the timesheet only on blank, unlocked days', () => {
    const { company, data } = fixture();
    data.ts.e1 = { '2026-12-10': { c: 'AL', at: 'x' } };
    data.locks.push({ from: '2026-12-12', to: '2026-12-12', by: 'admin', at: 'x' });
    const rows = [['WBS', 'Rig', 'Start', 'End', 'Crew'], ['8001', 'RIG101', '2026-12-10', '12/12/2026', 'E100, E101']];
    const pv = C.importJobs(company, data, rows, undefined, { tsCode: 'BF' });
    const days = pv.entries.map((e) => `${e.emp} ${e.date}`).sort();
    assert.deepEqual(days, ['e1 2026-12-11', 'e2 2026-12-10', 'e2 2026-12-11']);
    assert.equal(pv.skippedDays, 3); // e1's leave day + both people on the locked day
    assert.equal(pv.entries[0].entry.c, 'P');
    assert.deepEqual(pv.entries[0].entry.b, ['BONUS', 'FOOD']);
    assert.equal(pv.entries[0].entry.wbs, '8001');
  });
  test('jobs: an import applies through import/apply (jobs and timesheet days, existing days kept)', () => {
    const st = C.seed(NOW); const co = st.companies[st.activeId]; const data = st.data[st.activeId];
    const by = { kind: 'mgmt', role: 'admin', name: 'Admin' };
    const e = data.employees[0];
    data.ts[e.id] = { ...(data.ts[e.id] || {}), '2026-12-21': { c: 'SL', at: 'x' } };
    const rows = [['WBS', 'Rig', 'Start', 'End', 'Crew', 'Status'], ['9001', 'RIG101', '2026-12-20', '2026-12-21', e.empNo, 'Completed']];
    const pv = C.importJobs(co, data, rows, undefined, { tsCode: 'P' });
    const r = C.reduce(st, { type: 'import/apply', payload: { employees: [], jobs: [...pv.add, ...pv.update], entries: pv.entries }, by, at: '2026-12-01T00:00:00Z' });
    assert.equal(r.ok, true);
    const job = data.jobs.find((j) => j.wbs === '9001');
    assert.equal(job.status, 'Completed');
    assert.deepEqual(job.crew, [{ emp: e.id, role: '' }]);
    assert.equal(data.ts[e.id]['2026-12-20'].c, 'P');
    assert.equal(data.ts[e.id]['2026-12-21'].c, 'SL');
  });
  test('POB workbook: people on the day, by site and by day — totals match the POB page', () => {
    const { company, data, rig, base } = fixture();
    const date = '2026-11-20';
    const sheets = C.pobWorkbook(company, data, date, ['2026-11-19', '2026-11-20'], 'en');
    assert.deepEqual(sheets.map((s) => s.name), ['POB 2026-11-20', 'By site', 'By day']);
    const [people, bySite, byDay] = sheets.map((s) => s.table);
    assert.deepEqual(people[0], ['Employee ID', 'Name', 'Role', 'Position', 'Code', 'POB', 'WBS', 'Site', 'Group', 'Country', 'In/Out', 'Size']);
    const onSite = people.slice(1).filter((r) => r[5] === 'Yes');
    assert.equal(onSite.length, C.pob(company, data, date).total);
    assert.deepEqual(people.slice(1).map((r) => r[5]), ['Yes', 'Yes', 'Yes', 'No', 'No']); // people on site first
    assert.equal(people.find((r) => r[0] === 'E103')[10], 'OUT');
    assert.deepEqual(bySite.find((r) => r[0] === C.L(rig.name, 'en')).slice(3), [2, 'Tech One; Tech Two']);
    assert.deepEqual(bySite.find((r) => r[0] === C.L(base.name, 'en'))[3], 1);
    assert.deepEqual(bySite[bySite.length - 1], ['Total', '', '', 3, '']);
    const total = byDay[0].indexOf('Total');
    assert.deepEqual(byDay.slice(1).map((r) => [r[0], r[total]]), [['2026-11-19', 1], ['2026-11-20', 3]]);
  });
});

// ---------------- ERP stage 1: departments, equipment & workshop, technician month
describe('ERP stage 1 — departments, equipment & workshop, technician month (core)', () => {
  const T0 = '2026-12-01';
  const store = () => C.createStore({ storage: memoryStorage(), now: () => NOW, initial: () => C.seed(NOW) });
  const sup = (dept) => ({ role: 'mgmt', level: 'supervisor', name: dept, dept });
  const asset = (id, extra = {}) => ({ id, assetNo: id.toUpperCase(), type: 'Power tong', status: 'Available', maintIntervalDays: 90, ...extra });

  test('a new company starts with empty equipment, certificates, maintenance and preps', () => {
    const d = C.emptyData();
    assert.deepEqual([d.assets, d.certs, d.maint, d.preps], [[], [], [], []]);
    const st = C.emptyState ? C.emptyState() : null;
    if (st) for (const k of ['assets', 'certs', 'maint', 'preps']) assert.deepEqual(Object.values(st.data)[0][k], [], k);
  });
  test('users saved before departments (no dept) keep full access; each department writes only its section', () => {
    assert.equal(C.deptOf({}), 'mgmt');
    assert.equal(C.deptOf({ dept: 'nonsense' }), 'mgmt');
    const old = { role: 'mgmt', level: 'supervisor', name: 'Old' };
    for (const t of ['job/save', 'emp/save', 'ts/set', 'eq/save', 'prep/save']) assert.equal(C.canDo(old, t), true, t);
    assert.equal(C.canDo(sup('workshop'), 'eq/save'), true);
    assert.equal(C.canDo(sup('workshop'), 'ts/set'), false);
    assert.equal(C.canDo(sup('ops'), 'eq/save'), false);
    assert.equal(C.canDo(sup('hse'), 'cert/save'), true);
    assert.equal(C.canDo(sup('hse'), 'eq/save'), false);
    assert.equal(C.canDo(sup('hr'), 'emp/save'), true);
    assert.equal(C.canDo(sup('hr'), 'job/save'), false);
    assert.equal(C.canDo(sup('finance'), 'lock/add'), true);
    assert.equal(C.canDo(sup('finance'), 'ts/set'), false);
    assert.equal(C.canDo({ role: 'mgmt', level: 'viewer', dept: 'workshop' }, 'eq/save'), false);
    assert.equal(C.canDo({ role: 'mgmt', level: 'admin', dept: 'finance' }, 'eq/save'), true);
    assert.equal(C.canDo(sup('ops'), 'import/apply', { employees: [{ id: 'x' }] }), false, 'import parts are checked');
    assert.equal(C.canDo(sup('ops'), 'import/apply', { jobs: [{ id: 'x' }] }), true);
  });
  test('the store refuses writes outside the section (enforced in the engine, not only by hiding menus)', () => {
    const s = store();
    assert.equal(s.dispatch({ type: 'eq/save', payload: asset('a9') }, sup('ops')).error, 'forbidden');
    assert.equal(s.dispatch({ type: 'ts/set', payload: { emp: 'emp_E1003', date: T0, entry: { c: 'P' } } }, sup('workshop')).error, 'forbidden');
    assert.equal(s.dispatch({ type: 'eq/save', payload: asset('a9') }, sup('workshop')).ok, true);
    assert.equal(s.data().outbox.at(-1).type, 'eq/save', 'workshop actions are queued for sync');
  });
  test('pages per department; read-only pages; alerts per department', () => {
    const all = ['dashboard', 'smart', 'wbs', 'timesheet', 'people', 'equipment', 'workshop', 'hse', 'settings'];
    assert.deepEqual(C.deptPages('workshop', all), ['smart', 'equipment', 'workshop', 'settings']);
    assert.deepEqual(C.deptPages('mgmt', all), all);
    assert.equal(C.pageAllowed('hr', 'equipment'), false);
    assert.equal(C.pageReadOnly('hse', 'equipment'), true);
    const list = [{ kind: 'cert' }, { kind: 'fleet' }, { kind: 'maint' }, { kind: 'missing' }];
    assert.deepEqual(C.alertsForDept(list, 'workshop').map((a) => a.kind), ['cert', 'maint']);
    assert.deepEqual(C.alertsForDept(list, 'ops').map((a) => a.kind), ['fleet', 'missing']);
    assert.equal(C.alertsForDept(list, 'mgmt').length, 4);
  });
  test('asset register: unique asset no., valid status; delete removes its certificates and maintenance', () => {
    const { company, data } = fixture();
    const st = C.initialState(company, data);
    assert.equal(C.reduce(st, { type: 'eq/save', payload: asset('a1'), at: `${T0}T08:00:00Z` }).ok, true);
    assert.equal(C.reduce(st, { type: 'eq/save', payload: asset('a2', { assetNo: 'a1' }), at: `${T0}T08:00:00Z` }).error, 'duplicate');
    assert.equal(C.reduce(st, { type: 'eq/save', payload: asset('a3', { status: 'Lost' }), at: `${T0}T08:00:00Z` }).error, 'invalid');
    C.reduce(st, { type: 'cert/save', payload: { id: 'c1', assetId: 'a1', kind: 'COC', expires: '2027-01-01' }, at: `${T0}T08:00:00Z` });
    C.reduce(st, { type: 'maint/save', payload: { id: 'm1', assetId: 'a1', date: T0 }, at: `${T0}T08:00:00Z` });
    assert.equal(C.reduce(st, { type: 'cert/save', payload: { id: 'c2', assetId: 'a1', kind: 'Unknown' }, at: `${T0}T08:00:00Z` }).error, 'invalid');
    C.reduce(st, { type: 'eq/delete', payload: { id: 'a1' } });
    const d = st.data[company.id];
    assert.deepEqual([d.assets.length, d.certs.length, d.maint.length], [0, 0, 0]);
  });
  test('certificates: a renewal replaces the older one; expired / expiring / valid', () => {
    const data = { certs: [{ id: 'old', assetId: 'a', kind: 'COC', issued: '2025-01-01', expires: '2026-01-01' }, { id: 'new', assetId: 'a', kind: 'COC', issued: '2026-01-01', expires: '2027-01-01' }, { id: 'n', assetId: 'a', kind: 'NDT', issued: '2026-06-01', expires: '2026-12-20' }] };
    assert.deepEqual(C.currentCerts(data, 'a').map((c) => c.id), ['n', 'new']);
    assert.equal(C.certState({ expires: '2026-11-30' }, T0), 'expired');
    assert.equal(C.certState({ expires: '2026-12-20' }, T0, 30), 'soon');
    assert.equal(C.certState({ expires: '2027-06-01' }, T0, 30), 'ok');
    assert.equal(C.certState({}, T0), 'ok');
  });
  test('preventive schedule: interval from the last preventive job, an explicit next-due date wins', () => {
    const co = C.defaultCompany();
    const data = { assets: [asset('a', { maintIntervalDays: 30 }), asset('b', { maintIntervalDays: 0 }), asset('r', { status: 'Retired' })], maint: [{ id: 'm1', assetId: 'a', date: '2026-10-20', kind: 'Preventive' }, { id: 'm2', assetId: 'b', date: '2026-11-25', kind: 'Corrective', nextDue: '2026-12-05' }] };
    const rows = C.maintSchedule(co, data, T0);
    assert.deepEqual(rows.map((r) => [r.asset.id, r.due, r.flag]), [['a', '2026-11-19', 'OVERDUE'], ['b', '2026-12-05', 'DUE_SOON']], 'retired assets are left out');
  });
  test('Smart ops: certificate expiry and maintenance-due alerts', () => {
    const st = C.seed(NOW), co = st.companies.co_demo, d = st.data.co_demo;
    const list = C.alerts(co, d, C.D.today(NOW));
    const ws = list.filter((a) => ['cert', 'maint'].includes(a.kind));
    assert.ok(ws.some((a) => a.kind === 'cert' && a.level === 'bad' && /PT-002/.test(C.alertText(a, 'en'))), 'expired NDT on PT-002');
    assert.ok(ws.some((a) => a.kind === 'cert' && a.level === 'warn'), 'certificate expiring soon');
    assert.ok(ws.some((a) => a.kind === 'maint' && a.level === 'bad'), 'maintenance overdue');
    assert.ok(ws.every((a) => !/\{\w+\}/.test(C.alertText(a, 'ar'))), 'Arabic texts filled in');
  });
  test('assigning equipment to a job: quarantined / expired is blocked, expiring warns; the check uses the day of the change', () => {
    const st = C.seed(NOW), co = st.companies.co_demo, d = st.data.co_demo;
    const job = d.jobs.find((j) => j.status === 'Planned');
    const day = C.D.today(NOW);
    const win = C.prepWindow(d, { jobId: job.id }, day);
    const iss = (no) => C.assetIssues(co, d, d.assets.find((a) => a.assetNo === no), win);
    assert.ok(iss('EL-001').some((x) => x.level === 'block' && x.key === 'ws.i.status'), 'quarantine blocks');
    assert.ok(iss('PT-002').some((x) => x.level === 'block' && x.key === 'ws.i.certExpired'), 'expired certificate blocks');
    assert.ok(iss('CRT-001').every((x) => x.level !== 'block'));
    const prep = (assets, extra = {}) => ({ type: 'prep/save', payload: { id: 'px', jobId: job.id, status: 'Requested', assets, checklist: [], people: [], ...extra }, at: `${day}T10:00:00Z` });
    const blocked = C.reduce(st, prep(['ast_EL-001']));
    assert.equal(blocked.error, 'blocked-asset');
    assert.equal(blocked.issues[0].assetId, 'ast_EL-001');
    assert.equal(C.reduce(st, prep(['ast_CRT-001'])).ok, true);
    // the asset breaks later: saving the prep again (e.g. ticking the checklist) still works…
    d.assets.find((a) => a.assetNo === 'CRT-001').status = 'Quarantine';
    assert.equal(C.reduce(st, prep(['ast_CRT-001'], { notes: 'tick' })).ok, true);
    // …but it cannot be marked Ready / Dispatched with a quarantined item
    assert.equal(C.reduce(st, prep(['ast_CRT-001'], { status: 'Ready' })).error, 'blocked-asset');
  });
  test('dispatching a prep puts its equipment on the job; returning frees it', () => {
    const st = C.seed(NOW), d = st.data.co_demo, day = C.D.today(NOW);
    const p = { ...C.clone(d.preps[0]), status: 'Dispatched' };
    assert.equal(C.reduce(st, { type: 'prep/save', payload: p, at: `${day}T10:00:00Z` }).ok, true);
    const crt = d.assets.find((a) => a.id === 'ast_CRT-001');
    assert.deepEqual([crt.status, crt.jobId], ['On job', p.jobId]);
    C.reduce(st, { type: 'prep/save', payload: { ...p, status: 'Returned' }, at: `${day}T18:00:00Z` });
    assert.deepEqual([crt.status, crt.jobId], ['Available', null]);
  });
  test('technician month: days with rig / WBS, jobs grouped with dates, totals', () => {
    const st = C.seed(NOW), co = st.companies.co_demo, d = st.data.co_demo;
    const emp = 'emp_E1003', month = C.D.today(NOW).slice(0, 7);
    d.ts[emp][`${month}-01`] = { c: 'P', site: 'st_rig101', wbs: 'CLA-C01-RIG101-001', b: [] };
    const m = C.techMonth(co, d, emp, month);
    assert.equal(m.days.length, 31);
    assert.equal(m.days[0].wbs, 'CLA-C01-RIG101-001');
    assert.equal(m.days[0].job.id, 'job_CLA-C01-RIG101-001');
    const g = m.jobs.find((x) => x.wbs === 'CLA-C01-RIG101-001');
    assert.ok(g && g.from === `${month}-01` && g.days >= 1 && g.site === 'st_rig101');
    assert.equal(m.totals.worked, m.days.filter((x) => x.worked).length);
  });
  test('snapshot merge keeps equipment, certificates, maintenance and preps', () => {
    const st = C.seed(NOW);
    const snap = C.snapshot(st, 'co_demo');
    const other = C.clone(st);
    other.data.co_demo.assets = [];
    const merged = C.importSnapshot(other, snap, 'merge');
    assert.equal(merged.data.co_demo.assets.length, st.data.co_demo.assets.length);
    assert.equal(merged.data.co_demo.preps.length, 2);
  });
});

// ---------------- People import with job skills (assessment) and equipment import
describe('People import with skills, equipment import (core)', () => {
  const store = () => C.createStore({ storage: memoryStorage(), now: () => NOW, initial: () => C.seed(NOW) });
  const sup = (dept) => ({ role: 'mgmt', level: 'supervisor', name: dept, dept });
  const blank = () => { const co = C.defaultCompany({ id: 'co_t' }); return { co, data: C.emptyData() }; };

  test('a new company starts with an empty skill list; old profiles get one', () => {
    assert.deepEqual(C.defaultCompany().lists.skills, []);
    const old = C.defaultCompany(); delete old.lists.skills;
    assert.deepEqual(C.migrate({ schema: 2, companies: { x: old } }).companies.x.lists.skills, []);
  });
  test('levels are read in English, Arabic or 1/2/3; unknown is null', () => {
    assert.deepEqual(['Trainee', 'competent', 'EXPERT', '1', '2', '3', 'متدرب', 'كفء', 'خبير', 'senior', ''].map(C.skillLevelOf), ['Trainee', 'Competent', 'Expert', 'Trainee', 'Competent', 'Expert', 'Trainee', 'Competent', 'Expert', 'Expert', '']);
    assert.equal(C.skillLevelOf('sometimes'), null);
  });
  test('a skills cell is split into skill, level and note', () => {
    const p = C.parseSkills('Tong operator: Expert (night shifts); Stabber - Trainee | CRT operator; مشغل عزم الدوران: كفء');
    assert.deepEqual(p.skills, [
      { skill: 'Tong operator', level: 'Expert', note: 'night shifts' },
      { skill: 'Stabber', level: 'Trainee', note: '' },
      { skill: 'CRT operator', level: '', note: '' },
      { skill: 'مشغل عزم الدوران', level: 'Competent', note: '' },
    ]);
    assert.deepEqual(C.parseSkills('Helper: maybe').bad, ['maybe']);
  });
  test('a sheet with only names (no header, no IDs) creates people with new IDs', () => {
    const { co, data } = blank();
    const pv = C.importPeople(co, data, [['Person One'], ['شخص اثنان'], [''], ['Person One']]);
    assert.equal(pv.add.length, 2, 'the repeated name is one person');
    assert.deepEqual(pv.add.map((e) => e.empNo), ['E0001', 'E0002']);
    assert.equal(pv.generated, 2);
    assert.equal(pv.add[1].name.ar, 'شخص اثنان');
    assert.ok(pv.rows.every((r) => r.generated && r.isNew));
  });
  test('new IDs follow the company style and skip IDs already used in the sheet', () => {
    const { company: co, data } = fixture();
    const max = Math.max(...data.employees.map((e) => Number(String(e.empNo).replace(/\D/g, '')) || 0));
    const pv = C.importPeople(co, data, [['Name', 'Employee ID'], ['Fresh Person', ''], ['Other Person', `E${max + 1}`]]);
    const gen = pv.rows.find((r) => r.generated);
    assert.ok(gen, 'one generated');
    assert.notEqual(gen.emp.empNo, `E${max + 1}`);
    assert.ok(!data.employees.some((e) => e.empNo === gen.emp.empNo));
  });
  test('skill / level / note columns (Arabic headers, numbered columns) fill the assessment; existing people merge', () => {
    const { company: co, data } = fixture();
    co.lists.skills = ['Tong operator', 'Stabber'];
    const known = data.employees[0];
    known.skills = [{ skill: 'Stabber', level: 'Trainee', note: 'keep me' }];
    const pv = C.importPeople(co, data, [
      ['رقم الموظف', 'الاسم', 'المهارة', 'المستوى', 'ملاحظة', 'المهارة 2', 'المستوى 2'],
      [known.empNo, '', 'stabber', 'خبير', '', 'Tong operator', '2'],
      ['', 'New Hand', 'Helper', 'Trainee', 'first rotation', '', ''],
    ]);
    assert.equal(pv.reject.length, 0);
    const up = pv.update.find((e) => e.id === known.id);
    assert.deepEqual(up.skills, [{ skill: 'Stabber', level: 'Expert', note: 'keep me' }, { skill: 'Tong operator', level: 'Competent', note: '' }]);
    assert.equal(up.name.en, known.name.en, 'empty cells keep saved values');
    const nw = pv.add[0];
    assert.deepEqual(nw.skills, [{ skill: 'Helper', level: 'Trainee', note: 'first rotation' }]);
    assert.deepEqual(pv.newSkills, ['Helper']);
  });
  test('people without an ID match an existing person by name; unknown role / level are warnings', () => {
    const { company: co, data } = fixture();
    const e = data.employees[1];
    const pv = C.importPeople(co, data, [['Name', 'Role', 'Skill', 'Level'], [e.name.en, 'Astronaut', 'Stabber', 'sometimes']]);
    assert.equal(pv.update.length, 1);
    assert.equal(pv.update[0].empNo, e.empNo);
    assert.equal(pv.update[0].role, e.role);
    assert.ok(pv.warnings.some((w) => /role/.test(w.msg)) && pv.warnings.some((w) => /level/.test(w.msg)));
  });
  test('HR imports a people list (import/apply with people only); not jobs or days', () => {
    const s = store();
    const hr = sup('hr');
    assert.equal(C.canDo(hr, 'import/apply', { employees: [{ id: 'x' }] }), true);
    assert.equal(C.canDo(hr, 'import/apply', { jobs: [{ id: 'x' }] }), false);
    assert.equal(C.canDo(hr, 'import/apply', { entries: [{ emp: 'x', date: '2026-12-01' }] }), false);
    assert.equal(C.canDo(sup('workshop'), 'import/apply', { employees: [{ id: 'x' }] }), false);
    const st = s.get(), co = st.companies[st.activeId];
    const pv = C.importPeople(co, st.data[st.activeId], [['Name', 'Skills'], ['Imported Person', 'Tong operator: Expert']]);
    const r = s.dispatch({ type: 'import/apply', payload: { employees: pv.add } }, hr);
    assert.equal(r.ok, true);
    const saved = s.get().data[st.activeId].employees.find((x) => x.name.en === 'Imported Person');
    assert.deepEqual(saved.skills, [{ skill: 'Tong operator', level: 'Expert', note: '' }]);
    assert.ok(s.get().data[st.activeId].outbox.some((a) => a.type === 'import/apply'), 'synced');
  });
  test('crew planning ranks people with the rig\'s needed skill and covers each needed skill', () => {
    const s = store();
    const st = s.get(), co = st.companies[st.activeId], data = st.data[st.activeId];
    const base = C.suggestCrew(co, data, { site: 'st_rig205', date: '2026-12-20', n: 3 });
    assert.ok(base.rows.length >= 3);
    const last = base.rows[base.rows.length - 1].emp;
    for (const e of data.employees) e.skills = (e.skills || []).filter((x) => x.skill !== 'Supervisor');
    last.skills = [...(last.skills || []), { skill: 'Supervisor', level: 'Expert', note: '' }];
    const r = C.suggestCrew(co, data, { site: 'st_rig205', date: '2026-12-20', n: 3, skills: ['Supervisor'] });
    assert.ok(r.picks.includes(last.id), 'the only supervisor is picked');
    const row = r.rows.find((x) => x.emp.id === last.id);
    assert.ok(row.reasons.some((x) => x.key === 'cp.skill' && x.vars.level === 'Expert'));
    assert.ok(row.score > base.rows.find((x) => x.emp.id === last.id).score);
    // the rig record carries the skills it needs → crew plan uses them
    data.fleet.st_rig205 = { ...(data.fleet.st_rig205 || {}), nextSize: '7"', skills: ['Supervisor'] };
    const plan = C.crewPlan(co, data, '2026-12-01').find((p) => p.site.id === 'st_rig205');
    assert.ok(plan && !plan.job, 'rig 205 needs a crew');
    const mine = plan.suggest.rows.find((x) => x.emp.id === last.id);
    if (mine) assert.ok(mine.reasons.some((x) => x.key === 'cp.skill'), 'crew plan passes the rig skills');
    assert.ok(plan.suggest.rows.every((x) => x.emp.id === last.id || !x.reasons.some((y) => y.key === 'cp.skill')));
  });
  test('equipment sheet: headers matched in Arabic/English, update by asset no. or serial, certificates added', () => {
    const s = store();
    const st = s.get(), co = st.companies[st.activeId], data = st.data[st.activeId];
    const pt = data.assets.find((a) => a.assetNo === 'PT-001');
    const crt = data.assets.find((a) => a.assetNo === 'CRT-001');
    crt.serial = crt.serial || 'SN-CRT-1';
    const pv = C.importEquipment(co, data, [
      ['Equipment list'],
      ['رقم الأصل', 'Description', 'S/N', 'الحالة', 'Certificate Type', 'Cert No.', 'Expiry Date', 'Maker'],
      ['PT-001', 'Power tong A', '', 'ready', 'Load test', 'LT-77', '2027-03-01', 'Maker X'],
      ['', '', crt.serial, 'صيانة', '', '', '', ''],
      ['NEW-9', 'Spare elevator', 'SN-9', 'quarantine', 'COC', 'C-9', '46400', ''],
      ['NEW-9', '', '', '', 'NDT', '', '2027-06-30', ''],
      ['', 'no number', 'SN-NONE', '', '', '', '', ''],
      ['NEW-10', 'Odd', '', 'flying', 'Hologram', '', '2027-01-01', ''],
    ]);
    assert.equal(pv.headerRow, 1, 'title row skipped');
    assert.deepEqual(pv.add.map((a) => a.assetNo).sort(), ['NEW-10', 'NEW-9']);
    assert.deepEqual(pv.update.map((a) => a.assetNo).sort(), ['CRT-001', 'PT-001']);
    assert.equal(pv.update.find((a) => a.id === pt.id).name, 'Power tong A');
    assert.equal(pv.update.find((a) => a.id === pt.id).maker, 'Maker X');
    assert.equal(pv.update.find((a) => a.id === crt.id).status, 'In maintenance');
    const nine = pv.add.find((a) => a.assetNo === 'NEW-9');
    assert.equal(nine.status, 'Quarantine');
    assert.equal(nine.serial, 'SN-9');
    assert.equal(pv.reject.length, 1, 'unknown serial without asset no.');
    const ninec = pv.certs.add.filter((c) => c.assetId === nine.id);
    assert.deepEqual(ninec.map((c) => c.kind).sort(), ['COC', 'NDT']);
    assert.equal(ninec.find((c) => c.kind === 'COC').expires, '2027-01-13', 'Excel serial date');
    assert.ok(pv.warnings.some((w) => /flying/.test(w.msg)) && pv.warnings.some((w) => /Hologram/.test(w.msg)));
    // same file again: the certificates now update instead of duplicating
    const r = s.dispatch({ type: 'eq/import', payload: { assets: [...pv.add, ...pv.update], certs: [...pv.certs.add, ...pv.certs.update] } }, sup('workshop'));
    assert.equal(r.ok, true);
    const d2 = s.get().data[st.activeId];
    assert.ok(d2.outbox.some((a) => a.type === 'eq/import'), 'synced');
    const again = C.importEquipment(co, d2, [['Asset no', 'Certificate type', 'Certificate no', 'Expiry'], ['PT-001', 'Load test', 'LT-77', '2027-04-01']]);
    assert.equal(again.certs.add.length, 0);
    assert.equal(again.certs.update.length, 1);
    assert.equal(again.certs.update[0].expires, '2027-04-01');
  });
  test('eq/import is a workshop / admin action; checks duplicates, status and certificate kinds', () => {
    const s = store();
    assert.equal(C.canDo(sup('workshop'), 'eq/import'), true);
    assert.equal(C.canDo(sup('hse'), 'eq/import'), false);
    assert.equal(C.canDo(sup('ops'), 'eq/import'), false);
    assert.equal(C.canDo(sup('hr'), 'eq/import'), false);
    const ws = sup('workshop');
    assert.equal(s.dispatch({ type: 'eq/import', payload: { assets: [{ id: 'x1', assetNo: 'PT-001' }] } }, ws).error, 'duplicate');
    assert.equal(s.dispatch({ type: 'eq/import', payload: { assets: [{ id: 'x1', assetNo: 'Z-1' }, { id: 'x2', assetNo: 'z-1' }] } }, ws).error, 'duplicate');
    assert.equal(s.dispatch({ type: 'eq/import', payload: { assets: [{ id: 'x1', assetNo: 'Z-1', status: 'Lost' }] } }, ws).error, 'invalid');
    assert.equal(s.dispatch({ type: 'eq/import', payload: { assets: [{ id: 'x1', assetNo: 'Z-1' }], certs: [{ id: 'c1', assetId: 'x1', kind: 'Magic' }] } }, ws).error, 'invalid');
    assert.equal(s.dispatch({ type: 'eq/import', payload: { assets: [{ id: 'x1', assetNo: 'Z-1' }], certs: [{ id: 'c1', assetId: 'x1', kind: 'COC', expires: '2027-01-01' }] } }, ws).ok, true);
    const d = s.get().data[s.get().activeId];
    assert.equal(d.assets.find((a) => a.id === 'x1').status, 'Available');
    assert.equal(d.certs.find((c) => c.id === 'c1').assetId, 'x1');
  });
  test('templates for both imports read back through the importers', () => {
    const { co, data } = blank();
    for (const lang of ['en', 'ar']) {
      const p = C.importPeople(co, data, C.peopleTemplate(lang));
      assert.equal(p.add.length, 1, lang);
      assert.equal(p.add[0].skills.length, 2, lang);
      assert.ok(p.add[0].skills.every((x) => x.level), lang);
      const e = C.importEquipment(co, data, C.equipmentTemplate(lang));
      assert.equal(e.add.length, 1, lang);
      assert.equal(e.certs.add.length, 1, lang);
      assert.equal(e.add[0].status, 'Available', lang);
    }
  });
});

// ---------------- ERP stage 2: crew certificates and leave
describe('Crew certificates and leave (core)', () => {
  const T0 = '2026-12-01';
  const store = () => C.createStore({ storage: memoryStorage(), now: () => NOW, initial: () => C.seed(NOW) });
  const sup = (dept) => ({ role: 'mgmt', level: 'supervisor', name: dept, dept });
  const st0 = (s) => s.get().data[s.get().activeId];
  const co0 = (s) => s.get().companies[s.get().activeId];
  const blank = () => { const co = C.defaultCompany({ id: 'co_t' }); const data = C.emptyData(); data.employees = [
    { id: 'e1', empNo: 'E1', name: { en: 'Person One', ar: 'شخص واحد' }, active: true },
    { id: 'e2', empNo: 'E2', name: { en: 'Person Two', ar: 'شخص اثنان' }, active: true },
    { id: 'e3', empNo: 'E3', name: { en: 'Person Two', ar: 'شخص ثلاثة' }, active: true },
  ]; return { co, data }; };

  test('a new company has no certificate types (no built-in names), default leave types and 30 days', () => {
    const co = C.defaultCompany();
    assert.deepEqual(co.lists.crewCertKinds, []);
    assert.deepEqual(co.lists.leaveTypes.map((t) => t.key), ['Annual', 'Sick', 'Emergency', 'Unpaid']);
    assert.ok(co.lists.leaveTypes.every((t) => t.name.en && t.name.ar));
    assert.equal(co.lists.leaveDays, 30);
    const old = C.defaultCompany(); delete old.lists.crewCertKinds; delete old.lists.leaveTypes; delete old.lists.leaveDays;
    const m = C.migrate({ schema: 2, companies: { x: old } }).companies.x.lists;
    assert.deepEqual(m.crewCertKinds, []); assert.equal(m.leaveTypes.length, 4); assert.equal(m.leaveDays, 30);
    const d = C.emptyData(); assert.deepEqual(d.crewCerts, []); assert.deepEqual(d.leaves, []);
  });

  test('certificate state: expired, within 7 / 30 / 60 days, ok, none', () => {
    const st = (expires) => C.ccertState({ expires }, T0);
    assert.equal(st('2026-11-30'), 'expired');
    assert.equal(st('2026-12-01'), 'd7');
    assert.equal(st('2026-12-08'), 'd7');
    assert.equal(st('2026-12-09'), 'd30');
    assert.equal(st('2026-12-31'), 'd30');
    assert.equal(st('2027-01-01'), 'd60');
    assert.equal(st('2027-01-30'), 'd60');
    assert.equal(st('2027-01-31'), 'ok');
    assert.equal(st(''), 'none');
    assert.deepEqual(C.CCERT_DAYS, [60, 30, 7]);
  });

  test('the latest certificate of a kind is the current one; alerts at 60/30/7 days and expired', () => {
    const { co, data } = blank();
    data.crewCerts = [
      { id: 'a', emp: 'e1', kind: 'First aid', expires: '2026-11-01' },
      { id: 'b', emp: 'e1', kind: 'first aid', expires: '2028-01-01' }, // renewed: the old one no longer alerts
      { id: 'c', emp: 'e2', kind: 'H2S', expires: '2026-12-05' },
      { id: 'd', emp: 'e2', kind: 'Medical', expires: '2026-12-20' },
      { id: 'e', emp: 'e3', kind: 'Medical', expires: '2027-01-15' },
      { id: 'f', emp: 'e3', kind: 'H2S', expires: '2026-11-20' },
    ];
    assert.deepEqual(C.crewCertsOf(data, 'e1').map((c) => c.id), ['b']);
    const al = C.alerts(co, data, T0).filter((a) => a.kind === 'ccert');
    const lv = Object.fromEntries(al.map((a) => [a.vars.kind + '/' + a.emp, a.level]));
    assert.deepEqual(lv, { 'H2S/e2': 'bad', 'Medical/e2': 'warn', 'Medical/e3': 'info', 'H2S/e3': 'bad' });
    assert.ok(al.find((a) => a.emp === 'e3' && a.vars.kind === 'H2S').key === 'al.ccertExpired');
    assert.ok(al.every((a) => !JSON.stringify(a).includes('First aid')));
    // department filter: HSE and HR see certificate alerts; finance does not
    assert.ok(C.alertsForDept(al, 'hse').length === al.length);
    assert.ok(C.alertsForDept(al, 'hr').length === al.length);
    assert.equal(C.alertsForDept(al, 'finance').length, 0);
  });

  test('leave: days, balance per year (only deducting types), pending, per-person entitlement', () => {
    const { co, data } = blank();
    data.leaves = [
      { id: 'l1', emp: 'e1', type: 'Annual', from: '2026-12-28', to: '2027-01-03', status: 'Approved' }, // 4 days in 2026, 3 in 2027
      { id: 'l2', emp: 'e1', type: 'Sick', from: '2026-03-01', to: '2026-03-02', status: 'Approved' },
      { id: 'l3', emp: 'e1', type: 'Annual', from: '2026-06-01', to: '2026-06-05', status: 'Pending' },
      { id: 'l4', emp: 'e1', type: 'Annual', from: '2026-07-01', to: '2026-07-10', status: 'Rejected' },
    ];
    assert.equal(C.leaveDays(data.leaves[0]), 7);
    assert.equal(C.leaveDays({ from: '2026-02-02', to: '2026-02-01' }), 0);
    const b = C.leaveBalance(co, data, data.employees[0], 2026);
    assert.deepEqual([b.entitlement, b.taken, b.pending, b.other, b.remaining], [30, 4, 5, 2, 26]);
    assert.equal(C.leaveBalance(co, data, data.employees[0], 2027).taken, 3);
    assert.equal(C.leaveBalance(co, data, { ...data.employees[0], leaveDays: 21 }, 2026).remaining, 17);
    co.lists.leaveDays = 25;
    assert.equal(C.leaveBalance(co, data, data.employees[0], 2026).entitlement, 25);
  });

  test('approved leave shows in crew status, POB, and blocks dispatch; clashes with jobs are found', () => {
    const { co, data } = blank();
    data.leaves = [
      { id: 'l1', emp: 'e1', type: 'Annual', from: '2026-11-28', to: '2026-12-05', status: 'Approved' },
      { id: 'l2', emp: 'e2', type: 'Sick', from: T0, to: T0, status: 'Approved' },
      { id: 'l3', emp: 'e3', type: 'Annual', from: T0, to: T0, status: 'Pending' },
    ];
    assert.equal(C.crewStatusOf(co, data, data.employees[0], T0).status, 'VACATION');
    assert.equal(C.crewStatusOf(co, data, data.employees[1], T0).status, 'SICK');
    assert.equal(C.crewStatusOf(co, data, data.employees[2], T0).status, 'READY', 'pending leave is not leave yet');
    assert.deepEqual(C.pob(co, data, T0).onLeave.sort(), ['e1', 'e2']);
    assert.equal(C.leaveOn(data, 'e3', T0), null);
    assert.equal(C.leaveOn(data, 'e3', T0, { pending: true }).id, 'l3');
    data.jobs = [
      { id: 'j1', wbs: 'W-1', status: 'Planned', schedule: '2026-12-04', end: '2026-12-10', crew: [{ emp: 'e1' }] },
      { id: 'j2', wbs: 'W-2', status: 'Completed', schedule: '2026-12-01', crew: [{ emp: 'e1' }] },
      { id: 'j3', wbs: 'W-3', status: 'Planned', schedule: '2026-12-20', crew: ['e1'] },
    ];
    assert.deepEqual(C.leaveClashes(co, data, data.leaves[0]).map((j) => j.wbs), ['W-1']);
    const al = C.alerts(co, data, T0).filter((a) => a.kind === 'leave');
    assert.ok(al.some((a) => a.key === 'al.leaveClash' && a.level === 'bad'));
    assert.ok(al.some((a) => a.key === 'al.leavePending' && a.emp === 'e3'));
  });

  test('crew issues for a dispatch: leave, pending leave, expired certificates, certificates expiring during the job', () => {
    const { co, data } = blank();
    data.leaves = [{ id: 'l1', emp: 'e1', type: 'Annual', from: '2026-12-10', to: '2026-12-12', status: 'Approved' }, { id: 'l2', emp: 'e2', type: 'Annual', from: '2026-12-03', to: '2026-12-03', status: 'Pending' }];
    data.crewCerts = [{ id: 'c1', emp: 'e2', kind: 'H2S', expires: '2026-11-30' }, { id: 'c2', emp: 'e3', kind: 'Medical', expires: '2026-12-05' }, { id: 'c3', emp: 'e3', kind: 'First aid', expires: '2027-12-05' }];
    const k = (emp, a, b) => C.crewIssues(co, data, emp, a, b).map((x) => x.kind);
    assert.deepEqual(k('e1', T0, '2026-12-09'), []);
    assert.deepEqual(k('e1', T0, '2026-12-10'), ['leave']);
    assert.deepEqual(k('e2', T0, '2026-12-07'), ['leave-pending', 'ccert-expired']);
    assert.deepEqual(k('e3', T0, '2026-12-07'), ['ccert-during']);
    assert.deepEqual(k('e3', T0, '2026-12-04'), []);
  });

  test('crew suggestions rank people with expired certificates lower', () => {
    const co = testCompany();
    const rig = co.lists.sites.find((x) => x.kind === 'Rig');
    const data = C.emptyData();
    data.employees = ['a', 'b'].map((id) => ({ id, empNo: id.toUpperCase(), name: { en: id, ar: id }, role: 'Field', type: 'Direct', site: rig.id, position: 'Stabber', rotation: '28/28', active: true }));
    const rows = () => C.suggestCrew(co, data, { site: rig.id, date: T0, n: 5 }).rows;
    const before = rows().find((r) => r.emp.id === 'a');
    data.crewCerts = [{ id: 'x', emp: 'a', kind: 'H2S', expires: '2026-11-01' }];
    const after = rows().find((r) => r.emp.id === 'a');
    assert.equal(after.score, before.score - 10);
    assert.ok(after.reasons.some((r) => r.key === 'cp.certExpired' && r.vars.kind === 'H2S'));
  });

  test('leave actions: request is always Pending; save / decide record who and when; reject needs a known leave', () => {
    const s = store(), hr = sup('hr'), d = () => st0(s);
    const emp = d().employees[0];
    assert.equal(s.dispatch({ type: 'leave/request', payload: { id: 'q1', emp: emp.id, type: 'Annual', from: '2027-02-01', to: '2027-02-05', status: 'Approved' } }, hr).ok, true);
    assert.equal(d().leaves.find((l) => l.id === 'q1').status, 'Pending');
    assert.equal(s.dispatch({ type: 'leave/request', payload: { id: 'q2', emp: emp.id, type: 'Annual', from: '2027-02-05', to: '2027-02-01' } }, hr).error, 'invalid');
    assert.equal(s.dispatch({ type: 'leave/decide', payload: { id: 'q1', emp: emp.id, status: 'Approved' } }, hr).ok, true);
    const l = d().leaves.find((x) => x.id === 'q1');
    assert.equal(l.status, 'Approved'); assert.ok(l.decidedAt); assert.ok(l.decidedBy);
    assert.equal(s.dispatch({ type: 'leave/request', payload: { id: 'q1', emp: emp.id, type: 'Annual', from: '2027-02-01', to: '2027-02-06' } }, hr).error, 'decided');
    assert.equal(s.dispatch({ type: 'leave/decide', payload: { id: 'nope', emp: emp.id, status: 'Approved' } }, hr).error, 'missing');
    assert.equal(s.dispatch({ type: 'leave/decide', payload: { id: 'q1', emp: emp.id, status: 'Maybe' } }, hr).error, 'invalid');
    assert.equal(s.dispatch({ type: 'leave/decide', payload: { id: 'q1', emp: emp.id, status: 'Cancelled', note: 'job moved' } }, hr).ok, true);
    assert.equal(d().leaves.find((x) => x.id === 'q1').decisionNote, 'job moved');
    assert.equal(s.dispatch({ type: 'leave/save', payload: { id: 'q3', emp: emp.id, type: 'Sick', from: '2027-03-01', to: '2027-03-01', status: 'Approved' } }, hr).ok, true);
    assert.ok(d().leaves.find((x) => x.id === 'q3').decidedBy);
    assert.ok(d().outbox.some((a) => a.type === 'leave/decide'), 'synced');
    assert.equal(s.dispatch({ type: 'leave/delete', payload: { id: 'q3', emp: emp.id } }, hr).ok, true);
    assert.equal(d().leaves.some((x) => x.id === 'q3'), false);
  });

  test('certificate actions: save needs person and type; import adds many; synced', () => {
    const s = store(), hse = sup('hse'), d = () => st0(s);
    const emp = d().employees[0];
    assert.equal(s.dispatch({ type: 'ccert/save', payload: { id: 'k1', emp: emp.id, kind: '' } }, hse).error, 'invalid');
    assert.equal(s.dispatch({ type: 'ccert/save', payload: { id: 'k1', emp: emp.id, kind: 'X', expires: 'soon' } }, hse).error, 'invalid');
    assert.equal(s.dispatch({ type: 'ccert/save', payload: { id: 'k1', emp: emp.id, kind: ' Rigging ', expires: '2027-05-01' } }, hse).ok, true);
    assert.equal(d().crewCerts.find((c) => c.id === 'k1').kind, 'Rigging');
    assert.equal(s.dispatch({ type: 'ccert/import', payload: { certs: [{ id: 'k2', emp: emp.id, kind: 'A' }, { id: 'k3', emp: emp.id, kind: 'B' }] } }, hse).ok, true);
    assert.ok(['k2', 'k3'].every((id) => d().crewCerts.some((c) => c.id === id)));
    assert.ok(d().outbox.some((a) => a.type === 'ccert/import'));
    assert.equal(s.dispatch({ type: 'ccert/delete', payload: { id: 'k1', emp: emp.id } }, hse).ok, false, 'HSE cannot delete');
    assert.equal(s.dispatch({ type: 'ccert/delete', payload: { id: 'k1', emp: emp.id } }, sup('hr')).ok, true);
  });

  test('sections: HR writes leave and certificates, HSE adds/edits certificates, ops reads a limited view, tech requests own leave', () => {
    for (const a of C.CREW_ACTIONS) assert.equal(C.canDo(sup('hr'), a), true, a);
    assert.deepEqual(C.CREW_ACTIONS.filter((a) => C.canDo(sup('hse'), a)), ['ccert/save', 'ccert/import']);
    assert.deepEqual(C.CREW_ACTIONS.filter((a) => C.canDo(sup('ops'), a)), []);
    assert.deepEqual(C.CREW_ACTIONS.filter((a) => C.canDo(sup('finance'), a)), []);
    assert.deepEqual(C.CREW_ACTIONS.filter((a) => C.canDo(sup('workshop'), a)), []);
    assert.ok(C.DEPT_DEF.hse.read.includes('crewCerts') && !C.DEPT_DEF.hse.read.includes('leaves'));
    assert.ok(C.DEPT_DEF.ops.read.includes('crewCerts') && C.DEPT_DEF.ops.read.includes('leaves'));
    assert.deepEqual(C.DEPT_DEF.ops.limited.crewCerts, ['id', 'emp', 'kind', 'expires']);
    assert.ok(!C.DEPT_DEF.ops.limited.leaves.includes('note'));
    assert.ok(C.pageReadOnly('ops', 'crew'));
    assert.ok(C.DEPT_DEF.hse.pages.includes('crew') && C.DEPT_DEF.hr.pages.includes('crew'));
    const tech = { role: 'tech', empId: 'emp_E1003' };
    assert.equal(C.canDo(tech, 'leave/request', { emp: 'emp_E1003' }), true);
    assert.equal(C.canDo(tech, 'leave/request', { emp: 'emp_E1004' }), false);
    for (const a of ['leave/save', 'leave/decide', 'ccert/save', 'ccert/import', 'ccert/delete']) assert.equal(C.canDo(tech, a, { emp: 'emp_E1003' }), false, a);
    const s = store(), id = st0(s).employees.find((e) => e.empNo === 'E1003').id;
    const t = { role: 'tech', empId: id };
    assert.equal(s.dispatch({ type: 'leave/request', payload: { id: 'tq', emp: id, type: 'Annual', from: '2027-01-10', to: '2027-01-12' } }, t).ok, true);
    assert.equal(s.dispatch({ type: 'leave/request', payload: { id: 'tq2', emp: 'emp_other', type: 'Annual', from: '2027-01-10', to: '2027-01-12' } }, t).ok, false);
    assert.equal(s.dispatch({ type: 'leave/request', payload: { id: 'tq3', emp: id, type: 'Annual', from: '2027-01-10', to: '2027-01-12', status: 'Approved' } }, t).ok, false);
    assert.equal(st0(s).leaves.find((l) => l.id === 'tq').status, 'Pending');
  });

  test('crew certificate import: by employee no., by unique name, ambiguous names rejected, new types listed, re-import updates', () => {
    const { co, data } = blank();
    co.lists.crewCertKinds = ['First aid'];
    const rows = [
      ['Employee ID', 'Name', 'Certificate type', 'Certificate no.', 'Issue date', 'Expiry date', 'Issued by'],
      ['E1', '', 'first aid', 'FA-1', '2026-01-01', '2028-01-01', 'Centre'],
      ['', 'شخص واحد', 'H2S', 'H-1', '', 46400, ''],
      ['', 'Person Two', 'H2S', 'H-2', '', '2027-01-01', ''],
      ['E9', '', 'H2S', '', '', '', ''],
      ['E2', '', '', '', '', '', ''],
      ['E2', '', 'Medical', '', '', 'whenever', ''],
    ];
    const pv = C.importCrewCerts(co, data, rows);
    assert.equal(pv.add.length, 3);
    assert.equal(pv.add[0].kind, 'First aid', 'matches the company list spelling');
    assert.equal(pv.add[1].emp, 'e1'); assert.equal(pv.add[1].expires, '2027-01-13');
    assert.equal(pv.reject.length, 3);
    assert.ok(pv.reject.some((r) => /2 people named/.test(r.reason)));
    assert.ok(pv.warnings.some((w) => /whenever/.test(w.msg)));
    assert.deepEqual(pv.newKinds, ['H2S', 'Medical']);
    data.crewCerts = pv.add;
    const again = C.importCrewCerts(co, data, [rows[0], ['E1', '', 'First aid', 'FA-1', '', '2029-01-01', '']]);
    assert.equal(again.add.length, 0); assert.equal(again.update.length, 1);
    assert.equal(again.update[0].expires, '2029-01-01'); assert.equal(again.update[0].issuer, 'Centre');
    for (const lang of ['en', 'ar']) {
      const tp = C.importCrewCerts(co, { ...data, employees: [...data.employees, { id: 'ex', empNo: 'E0001', name: { en: 'Example Person', ar: 'مثال' } }] }, C.crewCertTemplate(lang));
      assert.equal(tp.add.length, 1, lang); assert.equal(tp.add[0].emp, 'ex', lang); assert.equal(tp.add[0].expires, '2028-01-01', lang);
    }
    assert.equal(C.importCrewCerts(co, data, [['Name'], ['Person One']]).reject[0].reason, 'no certificate type column');
  });
});

describe('ERP stage 3 — clients, contracts, invoices, payroll (core)', () => {
  const T0 = '2026-12-01';
  const store = () => C.createStore({ storage: memoryStorage(), now: () => NOW, initial: () => C.seed(NOW) });
  const sup = (dept) => ({ role: 'mgmt', level: 'supervisor', name: dept, dept });
  const st0 = (s) => s.get().data[s.get().activeId];
  const co0 = (s) => s.get().companies[s.get().activeId];
  const base = () => {
    const co = testCompany(); const data = C.emptyData();
    data.employees = [
      { id: 'e1', empNo: 'E1', name: { en: 'Day Person', ar: 'يومي' }, type: 'Consultant', active: true, dayRate: 500 },
      { id: 'e2', empNo: 'E2', name: { en: 'Month Person', ar: 'شهري' }, type: 'Direct', active: true, salary: 6000, fixedAllow: 1500 },
      { id: 'e3', empNo: 'E3', name: { en: 'No Pay', ar: 'بدون' }, active: true },
    ];
    data.contracts = [{ id: 'k1', client: 'CLA', code: 'C01', name: 'Frame', start: '2026-01-01', end: '2027-06-30', status: 'Active', value: 100000, currency: 'SAR',
      rates: [{ item: 'Run', unit: 'job', size: '', price: 10000 }, { item: 'Big run', unit: 'job', size: '13 3/8"', price: 2000 }, { item: 'Crew', unit: 'crew-day', size: '', price: 300 }] }];
    data.jobs = [{ id: 'j1', wbs: 'W-1', client: 'CLA', status: 'Completed', start: '2026-11-10', end: '2026-11-12', sizes: ['9 5/8"'], crew: [{ emp: 'e1' }, { emp: 'e2' }] },
      { id: 'j2', wbs: 'W-2', client: 'CLA', status: 'Completed', start: '2026-11-20', end: '2026-11-20', sizes: ['13 3/8"'], crew: [{ emp: 'e1' }] },
      { id: 'j3', wbs: 'W-3', client: 'CLB', status: 'Completed', start: '2026-11-21', end: '2026-11-21', revenue: 7000, crew: [] }];
    return { co, data };
  };

  test('a new company has finance defaults and the new empty lists; migration keeps old data', () => {
    const co = C.defaultCompany();
    assert.deepEqual(co.finance, C.DEFAULT_FINANCE());
    assert.equal(C.finCfg(co).currency, co.currency || 'SAR');
    const d = C.emptyData();
    for (const k of ['contracts', 'contacts', 'activities', 'invoices', 'payroll']) assert.deepEqual(d[k], [], k);
    const old = C.defaultCompany(); delete old.finance;
    assert.deepEqual(C.migrate({ schema: 2, companies: { x: old } }).companies.x.finance, C.DEFAULT_FINANCE());
  });

  test('contract for a job, state by end date, rate-card charges by size and unit', () => {
    const { co, data } = base();
    assert.equal(C.contractFor(co, data, data.jobs[0]).id, 'k1');
    assert.equal(C.contractFor(co, data, data.jobs[2]), null);
    const k = data.contracts[0];
    assert.equal(C.contractState(k, T0), 'active');
    assert.equal(C.contractState({ ...k, end: '2026-12-20' }, T0), 'd30');
    assert.equal(C.contractState({ ...k, end: '2027-01-20' }, T0), 'd60');
    assert.equal(C.contractState({ ...k, end: '2026-11-01' }, T0), 'expired');
    assert.equal(C.contractState({ ...k, end: '' }, T0), 'open');
    assert.equal(C.contractState({ ...k, status: 'Closed' }, T0), 'closed');
    const l1 = C.jobCharges(co, data, data.jobs[0]);
    assert.deepEqual(l1.map((l) => [l.unit, l.qty, l.price]), [['job', 1, 10000], ['crew-day', 6, 300]]); // 3 days × 2 people; the 13 3/8" line does not apply
    const l2 = C.jobCharges(co, data, data.jobs[1]);
    assert.deepEqual(l2.map((l) => l.price), [10000, 2000, 300]);
    assert.deepEqual(C.jobCharges(co, data, data.jobs[2]).map((l) => l.price), [7000], 'no contract: the job revenue');
  });

  test('invoice totals, numbering, states, uninvoiced jobs and receivables aging', () => {
    const { co, data } = base();
    co.finance.taxRate = 15;
    const inv = C.invoiceDraft(co, data, [data.jobs[0]], T0);
    assert.equal(inv.no, 'INV-2026-0001'); assert.equal(inv.contract, 'k1'); assert.equal(inv.due, '2026-12-31'); assert.equal(inv.taxRate, 15);
    assert.deepEqual(C.invoiceTotals(inv), { subtotal: 11800, tax: 1770, total: 13570, paid: 0, balance: 13570 });
    assert.equal(C.invoiceState(inv, T0), 'draft');
    data.invoices = [{ ...inv, status: 'Issued' }];
    assert.equal(C.nextInvoiceNo(co, data, T0), 'INV-2026-0002');
    assert.equal(C.nextInvoiceNo(co, data, '2027-01-02'), 'INV-2027-0001');
    assert.deepEqual(C.uninvoicedJobs(data).map((j) => j.id), ['j2', 'j3']);
    assert.equal(C.invoiceState(data.invoices[0], T0), 'issued');
    assert.equal(C.invoiceState(data.invoices[0], '2027-01-05'), 'overdue');
    data.invoices[0].payments = [{ id: 'p', date: T0, amount: 3570 }];
    assert.equal(C.invoiceState(data.invoices[0], T0), 'partial');
    const ar = C.receivables(co, data, '2027-02-15'); // 46 days late
    assert.equal(ar.d60, 10000); assert.equal(ar.total, 10000); assert.equal(ar.byClient.CLA.d60, 10000);
    assert.deepEqual(C.contractUsage(data, data.contracts[0]), { used: 11800, value: 100000, pct: 0.118 });
    data.invoices[0].payments.push({ id: 'q', date: T0, amount: 10000 });
    assert.equal(C.invoiceState(data.invoices[0], '2027-03-01'), 'paid');
    assert.equal(C.receivables(co, data, '2027-03-01').total, 0);
    data.invoices[0].status = 'Cancelled';
    assert.equal(C.uninvoicedJobs(data).length, 3, 'a cancelled invoice frees its jobs');
  });

  test('job profit: revenue, crew cost from day rate or salary, margin', () => {
    const { co, data } = base();
    const p = C.jobProfit(co, data, data.jobs[0]);
    assert.equal(p.revenue, 11800); assert.equal(p.invoiced, false);
    assert.equal(p.cost, 3 * 500 + 3 * ((6000 + 1500) / 30)); // 2250
    assert.equal(p.margin, 11800 - 2250);
  });

  test('payroll: day rate × paid days, monthly salary less unpaid days, allowances from the timesheet', () => {
    const { co, data } = base();
    co.lists.bonusCodes = [{ code: 'BONUS', name: { en: 'Field bonus', ar: 'بدل' }, rate: 150 }];
    const day = (d) => `2026-11-${String(d).padStart(2, '0')}`;
    data.ts.e1 = {}; data.ts.e2 = {};
    for (let d = 1; d <= 10; d++) data.ts.e1[day(d)] = { c: 'P', b: d <= 4 ? ['BONUS'] : [] };
    for (let d = 1; d <= 30; d++) data.ts.e2[day(d)] = { c: d <= 2 ? 'UL' : 'P' };
    const lines = C.payrollLines(co, data, '2026-11-01', '2026-11-30');
    assert.deepEqual(lines.map((l) => l.emp), ['e1', 'e2'], 'people without pay are left out');
    const [a, b] = lines;
    assert.equal(a.basis, 'day'); assert.equal(a.paidDays, 10); assert.equal(a.basic, 5000); assert.deepEqual(a.allowances, { BONUS: 600 });
    assert.equal(b.basis, 'month'); assert.equal(b.basic, 6000); assert.equal(b.fixed, 1500);
    assert.equal(b.unpaidDays, 2); assert.equal(b.unpaidDeduction, 400);
    assert.equal(b.net, b.gross - b.deductions);
    const t = C.payrollTotals({ lines });
    assert.equal(t.people, 2); assert.equal(t.net, Math.round((a.net + b.net) * 100) / 100);
    assert.equal(C.payCalc({ ...a, overtime: 100, other: 50 }).net, a.net + 50);
  });

  test('ERP alerts: overdue invoice, uninvoiced job, contract ending / expired / used up, follow-up due', () => {
    const { co, data } = base();
    co.finance.uninvoicedDays = 7;
    data.contracts.push({ id: 'k2', client: 'CLB', code: 'C02', status: 'Active', end: '2026-12-10', rates: [] }, { id: 'k3', client: 'CLC', code: 'C03', status: 'Active', end: '2026-11-01', rates: [] });
    data.invoices = [{ id: 'i1', no: 'X1', client: 'CLA', contract: 'k1', status: 'Issued', date: '2026-10-01', due: '2026-10-31', taxRate: 0, lines: [{ qty: 1, price: 95000, jobId: 'j1' }], payments: [] }];
    data.activities = [{ id: 'a1', client: 'CLA', kind: 'Call', date: '2026-11-01', next: '2026-11-30', subject: 'Rates', done: false }, { id: 'a2', client: 'CLA', kind: 'Call', date: '2026-11-01', next: '2026-11-30', done: true }];
    const al = C.alerts(co, data, T0).filter((x) => ['invoice', 'contract', 'crm'].includes(x.kind));
    const keys = al.map((x) => x.key).sort();
    assert.deepEqual(keys, ['al.ctrEnds', 'al.ctrExpired', 'al.ctrUsed', 'al.followUp', 'al.invOverdue', 'al.uninvoiced', 'al.uninvoiced']);
    assert.equal(al.find((x) => x.key === 'al.invOverdue').level, 'bad');
    assert.ok(C.alertText(al.find((x) => x.key === 'al.invOverdue'), 'en').includes('X1'));
    assert.ok(C.alertText(al.find((x) => x.key === 'al.followUp'), 'ar').length > 5);
    assert.deepEqual(C.alertsForDept(al, 'finance').map((x) => x.kind).sort(), [...al.map((x) => x.kind)].sort());
    assert.ok(C.alertsForDept(al, 'ops').every((x) => x.kind !== 'invoice'), 'operations do not see invoice alerts');
  });

  test('reducers: contracts, invoices (issue, lock, pay, over-pay, cancel, delete), payroll status flow', () => {
    const s = store(); const fin = sup('finance');
    const ok = (type, p, by = fin) => s.dispatch({ type, payload: p }, by);
    assert.equal(ok('contract/save', { id: 'kx', client: 'CLA', code: 'CTR-01', rates: [{ item: 'x', unit: 'nope', price: 1 }] }).error, 'invalid');
    assert.equal(ok('contract/save', { id: 'kx', client: 'CLA', code: 'CTR-01', rates: [{ item: 'x', unit: 'job', price: 1 }] }).ok, true);
    assert.equal(ok('contract/save', { id: 'ky', client: 'CLA', code: 'ctr-01' }).error, 'duplicate');
    const inv = { id: 'ix', no: 'T-1', client: 'CLA', contract: 'kx', date: T0, due: '2026-12-31', taxRate: 0, lines: [{ desc: 'a', qty: 1, unit: 'job', price: 1000 }], status: 'Draft' };
    assert.equal(ok('invoice/save', inv).ok, true);
    assert.equal(ok('invoice/pay', { id: 'ix', payment: { id: 'p1', date: T0, amount: 10 } }).error, 'invalid', 'drafts take no payments');
    assert.equal(ok('invoice/save', { ...inv, status: 'Issued' }).ok, true);
    assert.ok(st0(s).invoices.find((i) => i.id === 'ix').issuedAt);
    assert.equal(ok('invoice/save', { ...inv, status: 'Issued', lines: [{ desc: 'a', qty: 2, unit: 'job', price: 1000 }] }).error, 'locked');
    assert.equal(ok('contract/delete', { id: 'kx' }).error, 'inuse');
    assert.equal(ok('invoice/pay', { id: 'ix', payment: { id: 'p1', date: T0, amount: 1500 } }).error, 'over');
    assert.equal(ok('invoice/pay', { id: 'ix', payment: { id: 'p1', date: T0, amount: 400 } }).ok, true);
    assert.equal(ok('invoice/pay', { id: 'ix', payment: { id: 'p1', date: T0, amount: 400 } }).ok, true, 'replayed payment is ignored');
    assert.equal(C.invoiceTotals(st0(s).invoices.find((i) => i.id === 'ix')).paid, 400);
    assert.equal(ok('invoice/save', { ...inv, status: 'Issued', notes: 'note' }).ok, true, 'notes may change');
    assert.equal(st0(s).invoices.find((i) => i.id === 'ix').payments.length, 1, 'payments are kept on save');
    assert.equal(ok('invoice/delete', { id: 'ix' }).error, 'locked');
    assert.equal(ok('invoice/save', { ...inv, no: 'T-2', id: 'iy' }).ok, true);
    assert.equal(ok('invoice/save', { ...inv, id: 'iz' }).error, 'duplicate');
    assert.equal(ok('invoice/save', { ...inv, id: 'iy', no: 'T-2', status: 'Cancelled' }).ok, true);
    assert.equal(ok('invoice/save', { ...inv, id: 'iy', no: 'T-2', status: 'Draft' }).error, 'locked');
    // payroll
    const hr = sup('hr');
    const run = { id: 'rx', from: '2026-12-01', to: '2026-12-15', lines: [{ emp: 'emp_E1001', basis: 'day', rate: 100, paidDays: 10, basic: 1000, fixed: 0, allowances: { BONUS: 300 }, overtime: 0, other: 0, unpaidDeduction: 0 }] };
    assert.equal(ok('payroll/save', run, hr).ok, true);
    const r = () => st0(s).payroll.find((x) => x.id === 'rx');
    assert.equal(r().lines[0].net, 1300); assert.equal(r().status, 'Draft');
    assert.equal(ok('payroll/status', { id: 'rx', status: 'Approved' }, hr).error, 'forbidden', 'HR prepares, finance approves');
    assert.equal(ok('payroll/status', { id: 'rx', status: 'Paid' }).error, 'invalid', 'approve before paying');
    assert.equal(ok('payroll/status', { id: 'rx', status: 'Approved' }).ok, true);
    assert.equal(ok('payroll/save', run, hr).error, 'locked');
    assert.equal(ok('payroll/delete', { id: 'rx' }).error, 'locked');
    assert.equal(ok('payroll/status', { id: 'rx', status: 'Paid' }).ok, true);
    assert.ok(r().paidAt && r().approvedBy);
    assert.equal(ok('payroll/status', { id: 'rx', status: 'Draft' }).error, 'invalid', 'paid runs are final');
  });

  test('department rights: who writes and reads the ERP collections', () => {
    const can = (dept, type) => C.canDo({ role: 'mgmt', level: 'supervisor', dept }, type);
    for (const t of C.FIN_ACTIONS) assert.equal(can('finance', t), true, t);
    assert.deepEqual(['payroll/save', 'payroll/status', 'payroll/delete', 'pay/import', 'invoice/save'].map((t) => can('hr', t)), [true, false, true, true, false]);
    for (const t of C.CRM_ACTIONS) { assert.equal(can('ops', t), true, t); assert.equal(can('finance', t), true, t); }
    for (const t of [...C.FIN_ACTIONS]) assert.equal(can('ops', t), false, t);
    for (const d of ['workshop', 'hse']) for (const t of [...C.FIN_ACTIONS, ...C.CRM_ACTIONS]) assert.equal(can(d, t), false, `${d} ${t}`);
    assert.ok(C.pageAllowed('finance', 'finance') && C.pageAllowed('finance', 'payroll') && C.pageAllowed('hr', 'payroll') && C.pageAllowed('ops', 'clients'));
    assert.ok(!C.pageAllowed('ops', 'finance') && !C.pageAllowed('hr', 'finance') && !C.pageAllowed('workshop', 'clients'));
    assert.ok(!C.DEPT_DEF.ops.read.includes('invoices') && !C.DEPT_DEF.ops.read.includes('payroll'));
  });

  test('imports: contracts with rate lines, contacts, opening invoices, pay data (English and Arabic headers)', () => {
    const { co, data } = base();
    const k = C.importContracts(co, data, [['Client', 'Contract no', 'Start date', 'End date', 'Contract value', 'Item', 'Unit', 'Size', 'Price'],
      ['CLA', 'C01', '', '', '', 'Run', 'per job', '', '12000'], ['CLA', 'C01', '', '', '', 'Standby', 'day', '', '2500'], ['New Client Ltd', 'N-1', '2026-01-01', '2026-12-31', '5000', 'Run', 'joint', '', '40'], ['CLA', 'C09', '', '', '', 'Bad', 'ton', '', '1']]);
    assert.equal(k.update.length, 1); assert.equal(k.add.length, 2);
    assert.equal(k.update[0].rates.find((r) => r.item === 'Run' && r.unit === 'job' && !r.size).price, 12000);
    assert.ok(k.update[0].rates.some((r) => r.item === 'Standby' && r.unit === 'day'));
    assert.deepEqual(k.newClients.map((c) => c.code), ['NEW-CLIENT-LTD']);
    assert.ok(k.warnings.some((w) => /unit/.test(w.msg)));
    const ar = C.importContracts(co, data, C.erpTemplate('contracts', 'ar'));
    assert.equal(ar.add.length + ar.update.length, 1); assert.equal(ar.add[0]?.rates.length, 2);
    const ct = C.importContacts(co, data, C.erpTemplate('contacts', 'en'));
    assert.equal(ct.add.length, 1); assert.equal(ct.add[0].email, 'name@example.com');
    const iv = C.importInvoices(co, data, [['Invoice no', 'Client', 'Invoice date', 'Due date', 'Amount', 'Paid'], ['OB-1', 'CLA', '2026-09-01', '2026-10-01', '1,000', '250'], ['OB-1', 'CLA', '', '', '5', '']], undefined, T0);
    assert.equal(iv.add.length, 1); assert.equal(iv.reject.length, 1);
    assert.equal(iv.add[0].status, 'Issued'); assert.deepEqual(C.invoiceTotals(iv.add[0]).balance, 750);
    const py = C.importPay(co, data, [['رقم الموظف', 'الراتب الأساسي', 'الأجر اليومي', 'الآيبان'], ['E3', '7000', '', 'SA00 1234'], ['E9', '1', '', ''], ['E1', '', '600', '']]);
    assert.deepEqual(py.items, [{ emp: 'e3', salary: 7000, iban: 'SA001234' }, { emp: 'e1', dayRate: 600 }]);
    assert.equal(py.reject.length, 1);
    for (const w of ['contracts', 'contacts', 'invoices', 'pay']) { assert.ok(C.erpTemplate(w, 'en')[0].length > 2); assert.equal(C.erpTemplate(w, 'ar')[0].length, C.erpTemplate(w, 'en')[0].length); }
    const s = store();
    assert.equal(s.dispatch({ type: 'pay/import', payload: { items: [{ emp: 'emp_E1001', salary: 9000 }] } }, sup('hr')).ok, true);
    assert.equal(st0(s).employees.find((e) => e.id === 'emp_E1001').salary, 9000);
    assert.equal(s.dispatch({ type: 'pay/import', payload: { items: [{ emp: 'nobody', salary: 1 }] } }, sup('hr')).error, 'invalid');
    void co0;
  });

  test('the demo seed has fictional contracts, invoices (one overdue), contacts and a paid payroll run', () => {
    const s = store(), d = st0(s), co = co0(s);
    assert.ok(d.contracts.length >= 3 && d.contacts.length >= 3 && d.activities.length >= 3);
    const td = C.D.today(NOW);
    assert.ok(d.invoices.some((i) => C.invoiceState(i, td) === 'paid'));
    assert.ok(d.invoices.some((i) => C.invoiceState(i, td) === 'overdue'));
    assert.ok(C.uninvoicedJobs(d).length >= 1);
    assert.equal(d.payroll[0].status, 'Paid');
    assert.ok(d.payroll[0].lines.length >= 5);
    assert.ok(d.employees.filter((e) => Number(e.salary) > 0 || Number(e.dayRate) > 0).length >= 5);
    assert.ok(d.contacts.every((c) => !c.email || /@example\.com$/.test(c.email)), 'demo e-mails are example.com');
    assert.equal(co.finance.taxRate, 15);
  });
});

describe('Field job updates and certificate fixes', () => {
  const mk = () => C.createStore({ storage: memoryStorage(), deviceId: 'dev-1', now: () => NOW, initial: () => C.seed(NOW) });
  const PNG = `data:image/jpeg;base64,${'A'.repeat(400)}`;
  test('a technician saves progress, delay, safety and help for himself; safety opens an HSE report; the office closes help', () => {
    const store = mk(), id = store.get().activeId, d = () => store.get().data[id];
    const [a, b] = d().employees, tech = { role: 'tech', empId: a.id }, day = NOW.toISOString().slice(0, 10);
    const base = { jobId: 'j1', wbs: 'W-1', emp: a.id, date: day };
    assert.equal(store.dispatch({ type: 'jobu/save', payload: { ...base, id: 'u1', kind: 'progress', joints: 12 } }, tech).ok, true);
    assert.equal(store.dispatch({ type: 'jobu/save', payload: { ...base, id: 'u2', kind: 'delay', reason: 'weather', minutes: 90 } }, tech).ok, true);
    assert.equal(store.dispatch({ type: 'jobu/save', payload: { ...base, id: 'u3', kind: 'hse', type: 'nearMiss', photo: PNG } }, tech).ok, true);
    assert.equal(store.dispatch({ type: 'jobu/save', payload: { ...base, id: 'u4', kind: 'help', need: 'person', item: 'mechanic' } }, tech).ok, true);
    assert.equal(store.dispatch({ type: 'jobu/save', payload: { ...base, id: 'u5', emp: b.id, kind: 'progress', joints: 1 } }, tech).error, 'forbidden');
    assert.equal(store.dispatch({ type: 'jobu/save', payload: { ...base, id: 'u6', kind: 'delay', reason: 'weather', minutes: 5 } }, tech).ok, false);
    assert.equal(d().jobUpdates.length, 4);
    assert.equal(d().jobUpdates.find((u) => u.id === 'u3').photo, undefined, 'the photo lives only in the HSE report');
    const r = d().hseReports.find((x) => x.upd === 'u3');
    assert.equal(r.status, 'Open'); assert.equal(r.photo, PNG); assert.equal(r.wbs, 'W-1');
    const u4 = d().jobUpdates.find((u) => u.id === 'u4');
    assert.equal(store.dispatch({ type: 'jobu/save', payload: { ...u4, status: 'Done' } }, tech).error, 'forbidden', 'only the office closes it');
    assert.equal(store.dispatch({ type: 'jobu/save', payload: { ...u4, status: 'Done' } }, { role: 'mgmt', level: 'supervisor', name: 'Sup' }).ok, true);
    assert.equal(d().jobUpdates.find((u) => u.id === 'u4').status, 'Done');
    assert.equal(store.dispatch({ type: 'hsr/save', payload: { id: r.id, status: 'Reviewed' } }, { role: 'mgmt', level: 'admin' }).ok, true);
    assert.equal(d().hseReports[0].status, 'Reviewed');
    // morning report groups them
    const co = store.get().companies[id];
    for (const lang of ['en', 'ar']) {
      const lines = C.fieldReportLines(co, d(), day, lang);
      assert.equal(lines.length, 4, lang);
      assert.ok(C.dailyReport(co, d(), day, lang).includes('📲'), lang);
    }
    assert.match(C.fieldReportLines(co, d(), day, 'en').join('\n'), /12 joints[\s\S]*Weather · 1 h 30 min[\s\S]*Near miss[\s\S]*Mechanic.*Done/);
    // live: new updates are news, closing one is not
    const sig = (action, mid) => ({ module: 'jobUpdates', id: mid, action });
    assert.equal(C.liveEvent(sig('jobu/save', 'u4'), null, d().jobUpdates.find((u) => u.id === 'u4'), day).kind, 'help');
    assert.equal(C.liveEvent(sig('jobu/save', 'u4'), u4, d().jobUpdates.find((u) => u.id === 'u4'), day), null);
  });
  test('my job: start / finish, progress by phase (joints optional) with a note and a photo, a spare part; same rules as the server', async () => {
    const S = await import('../../supabase/functions/_shared/sync-logic.js');
    const store = mk(), id = store.get().activeId, d = () => store.get().data[id];
    const [a] = d().employees, tech = { role: 'tech', empId: a.id }, day = NOW.toISOString().slice(0, 10);
    const base = { jobId: 'j1', wbs: 'W-1', emp: a.id, date: day };
    const ok = [
      { ...base, id: 'm1', kind: 'start' },
      { ...base, id: 'm2', kind: 'progress', phase: 'rigup' },
      { ...base, id: 'm3', kind: 'progress', phase: 'running', joints: 40, note: 'slow make-up on joint 12', photo: PNG },
      { ...base, id: 'm4', kind: 'delay', reason: 'rig', minutes: 30, note: 'waiting for the derrick man' },
      { ...base, id: 'm5', kind: 'help', need: 'spare', item: 'seals' },
      { ...base, id: 'm6', kind: 'finish' },
      { ...base, id: 'm7', kind: 'progress', joints: 3 }, // older phones: joints only
    ];
    const bad = [
      { ...base, id: 'x1', kind: 'progress' }, // neither phase nor joints
      { ...base, id: 'x2', kind: 'progress', phase: 'dancing' },
      { ...base, id: 'x3', kind: 'progress', phase: 'running', joints: -1 },
      { ...base, id: 'x4', kind: 'progress', phase: 'running', note: 'x'.repeat(301) },
      { ...base, id: 'x5', kind: 'progress', phase: 'running', photo: 'http://example.com/a.png' },
      { ...base, id: 'x6', kind: 'help', need: 'spare', item: 'tongs' },
      { ...base, id: 'x7', kind: 'lunch' },
    ];
    for (const p of ok) { assert.equal(C.jobUpdateOk(p), true, p.id); assert.equal(S.jobUpdateOk(p), true, `server ${p.id}`); assert.equal(store.dispatch({ type: 'jobu/save', payload: p }, tech).ok, true, p.id); }
    for (const p of bad) { assert.equal(C.jobUpdateOk(p), false, p.id); assert.equal(S.jobUpdateOk(p), false, `server ${p.id}`); }
    assert.deepEqual(S.PHASES, C.PHASES); assert.deepEqual(S.HELP_ITEMS, C.HELP_ITEMS); assert.deepEqual(S.JOBU_KINDS, C.JOBU_KINDS);
    const m3 = d().jobUpdates.find((u) => u.id === 'm3');
    assert.equal(m3.photo, PNG, 'a progress photo stays with the update'); assert.equal(m3.note, 'slow make-up on joint 12');
    assert.equal(d().hseReports.length, 0, 'only safety opens an HSE report');
    const co = store.get().companies[id];
    const en = C.fieldReportLines(co, d(), day, 'en').join('\n'), ar = C.fieldReportLines(co, d(), day, 'ar').join('\n');
    assert.match(en, /Running · 3 joints/, "latest phase, latest count per person"); assert.match(en, /▶ .*Work started/); assert.match(en, /■ .*Work finished/); assert.match(en, /Spare part — Seals/);
    assert.match(ar, /إنزال الأنابيب/); assert.match(ar, /بدأ العمل/);
    const sig = (mid) => ({ module: 'jobUpdates', id: mid, action: 'jobu/save' });
    const one = (mid) => d().jobUpdates.find((u) => u.id === mid);
    assert.equal(C.liveEvent(sig('m1'), null, one('m1'), day).kind, 'jstart');
    assert.equal(C.liveEvent(sig('m6'), null, one('m6'), day).kind, 'jfinish');
    assert.equal(C.liveEvent(sig('m3'), null, one('m3'), day).kind, 'jprog');
    // the server: a progress photo reaches the job readers; a safety photo only HSE
    const opsM = { role: 'supervisor', dept: 'workshop' }; // reads job updates, not safety reports
    assert.equal(S.viewAction(opsM, { id: 'a', type: 'jobu/save', payload: ok[2] }).payload.photo, PNG);
    assert.equal(S.viewAction(opsM, { id: 'b', type: 'jobu/save', payload: { ...base, id: 'h', kind: 'hse', type: 'incident', photo: PNG } }).payload.photo, null);
  });
  test('certificates: a renewal without expiry wins; an unchecked phone photo never hides a real certificate', () => {
    const data = { crewCerts: [
      { id: 'a', emp: 'e1', kind: 'H2S', expires: '2026-01-01', updatedAt: '1' },
      { id: 'b', emp: 'e1', kind: 'H2S', expires: '', issued: '2026-11-01', updatedAt: '2' },
      { id: 'c', emp: 'e1', kind: 'Medical', expires: '2027-05-01' },
      { id: 'd', emp: 'e1', kind: 'Medical', expires: '', submitted: { photo: 'x', at: 'z' } },
    ] };
    assert.deepEqual(C.crewCertsOf(data, 'e1').map((c) => c.id).sort(), ['b', 'c']);
  });
  test('merge import keeps certificates, leave, field updates and other ERP lists from the file', () => {
    const store = mk(), id = store.get().activeId;
    const state = store.get();
    const snap = JSON.parse(JSON.stringify({ app: 'ops', company: state.companies[id], data: state.data[id] }));
    const e0 = snap.data.employees[0].id;
    snap.data.crewCerts = [...(snap.data.crewCerts || []), { id: 'cc_new', emp: e0, kind: 'Rigging', expires: '2028-01-01' }];
    snap.data.jobUpdates = [{ id: 'ju_new', jobId: 'j', emp: e0, date: '2026-12-01', kind: 'progress', joints: 3 }];
    snap.data.leaves = [...(snap.data.leaves || []), { id: 'lv_new', emp: e0, type: 'Annual', from: '2027-01-01', to: '2027-01-05', status: 'Pending' }];
    const res = C.importSnapshot(state, snap, 'merge').data[id];
    assert.ok(res.crewCerts.some((c) => c.id === 'cc_new'));
    assert.ok(res.jobUpdates.some((u) => u.id === 'ju_new'));
    assert.ok(res.leaves.some((l) => l.id === 'lv_new'));
  });
});

describe('Sign-in search', () => {
  test('Arabic letter forms, diacritics, case, spaces and digits are ignored', () => {
    assert.equal(C.searchKey('  أحمد   إبراهيم '), C.searchKey('احمد ابراهيم'));
    assert.equal(C.searchKey('هدى فاطمة'), C.searchKey('هدي فاطمه'));
    assert.equal(C.searchKey('مُحَمَّد'), C.searchKey('محمد'));
    assert.equal(C.searchKey('E10٠٢'), 'e1002');
    const e = { empNo: 'E1002', name: { en: 'Sam Test', ar: 'آمنة' } };
    for (const q of ['امنه', 'SAM', 'sam  test', 'e1002', '', '١٠٠٢']) assert.ok(C.personMatches(e, q), q);
    assert.equal(C.personMatches(e, 'zz'), false);
  });
});

describe('Period timesheet: technician record vs office record', () => {
  const admin = { role: 'mgmt', level: 'admin', name: 'Boss' };
  const mk = (storage) => C.createStore({ storage, deviceId: 'dev-1', now: () => NOW, initial: () => C.seed(NOW) });
  const setup = () => {
    const store = mk(memoryStorage());
    const id = store.get().activeId, d = store.get().data[id], co = store.get().companies[id];
    const tech = d.employees.find((e) => C.teamOf(e) === 'operations' && e.active !== false && !d.techTs[e.id]); // not one of the demo's
    const other = d.employees.find((e) => e.id !== tech.id && C.teamOf(e) === 'operations' && !d.techTs[e.id]);
    const ws = d.employees.find((e) => C.teamOf(e) === 'workshop') || null;
    const per = C.periodForEmployee(co, tech, '2026-12-01');
    const pid = C.tperId(tech.id, per.from);
    return { store, id, co, tech, other, ws, per, pid, me: { role: 'tech', empId: tech.id, name: tech.name } };
  };
  test('the technician records his days without touching the official record, and only his own', () => {
    const { store, id, tech, other, me } = setup();
    const before = JSON.stringify(store.get().data[id].ts[tech.id]?.['2026-11-25'] || null);
    assert.equal(store.dispatch({ type: 'tday/set', payload: { emp: tech.id, date: '2026-11-25', c: 'SL', note: 'fever' } }, me).ok, true);
    assert.equal(JSON.stringify(store.get().data[id].ts[tech.id]?.['2026-11-25'] || null), before, 'office record unchanged');
    assert.deepEqual({ c: store.get().data[id].techTs[tech.id]['2026-11-25'].c, note: store.get().data[id].techTs[tech.id]['2026-11-25'].note }, { c: 'SL', note: 'fever' });
    assert.equal(store.dispatch({ type: 'tday/set', payload: { emp: other.id, date: '2026-11-25', c: 'SL' } }, me).error, 'forbidden');
    assert.equal(store.dispatch({ type: 'tday/set', payload: { emp: tech.id, date: '2026-11-25', c: 'XYZ' } }, me).error, 'invalid');
    assert.equal(store.dispatch({ type: 'tper/decide', payload: { id: 'x', emp: tech.id, from: '2026-11-16', to: '2026-12-15', decision: 'approve' } }, me).error, 'forbidden', 'a technician cannot approve');
    assert.equal(store.dispatch({ type: 'tday/set', payload: { emp: tech.id, date: '2026-11-25', c: '' } }, me).ok, true, 'an empty code clears his record');
    assert.equal(store.get().data[id].techTs[tech.id]['2026-11-25'], undefined);
  });
  test('compare both layers: totals per code and differing days', () => {
    const { store, id, co, tech, per, me } = setup();
    const d0 = per.days[0], d1 = per.days[1];
    store.dispatch({ type: 'ts/set', payload: { emp: tech.id, date: d0, entry: { c: 'P' } } }, admin);
    store.dispatch({ type: 'ts/set', payload: { emp: tech.id, date: d1, entry: { c: 'P' } } }, admin);
    store.dispatch({ type: 'tday/set', payload: { emp: tech.id, date: d0, c: 'P' } }, me);
    store.dispatch({ type: 'tday/set', payload: { emp: tech.id, date: d1, c: 'SL' } }, me);
    const cmp = C.tperCompare(co, store.get().data[id], tech.id, per);
    assert.equal(cmp.diffs, 1);
    assert.equal(cmp.recorded, 2);
    assert.equal(cmp.techTotals.SL, 1);
    assert.ok(cmp.officeTotals.P >= 2);
    assert.deepEqual(cmp.days.filter((x) => x.diff).map((x) => x.date), [d1]);
  });
  test('submit → no more edits → approve writes the chosen values, locks the period for him, logs it; partial when the office overrides', () => {
    const { store, id, tech, other, per, pid, me } = setup();
    const [d0, d1, d2] = per.days;
    store.dispatch({ type: 'ts/set', payload: { emp: tech.id, date: d0, entry: { c: 'P', wbs: 'W1', start: '07:00' } } }, admin);
    store.dispatch({ type: 'ts/set', payload: { emp: tech.id, date: d1, entry: { c: 'P' } } }, admin);
    store.dispatch({ type: 'tday/set', payload: { emp: tech.id, date: d0, c: 'P' } }, me);
    store.dispatch({ type: 'tday/set', payload: { emp: tech.id, date: d1, c: 'SL' } }, me);
    store.dispatch({ type: 'tday/set', payload: { emp: tech.id, date: d2, c: 'OFF' } }, me);
    assert.equal(store.dispatch({ type: 'tper/submit', payload: { id: pid, emp: tech.id, from: per.from, to: per.to } }, me).ok, true);
    assert.equal(C.tperStatus(C.tperOf(store.get().data[id], tech.id, per.from)), 'submitted');
    assert.equal(store.dispatch({ type: 'tday/set', payload: { emp: tech.id, date: d1, c: 'P' } }, me).error, 'closed', 'sent: he cannot change his days');
    assert.equal(store.dispatch({ type: 'tper/submit', payload: { id: pid, emp: tech.id, from: per.from, to: per.to } }, me).error, 'closed');
    // the office keeps its value for d1 (with a reason) and takes the technician's OFF for d2
    const days = [{ date: d1, c: 'P', note: 'was on the rig (crew list)' }, { date: d2, c: 'OFF' }];
    assert.equal(store.dispatch({ type: 'tper/decide', payload: { id: pid, emp: tech.id, from: per.from, to: per.to, decision: 'approve', days } }, admin).ok, true);
    const d = store.get().data[id], r = C.tperOf(d, tech.id, per.from);
    assert.equal(r.status, 'partial');
    assert.deepEqual(r.changes.map((x) => [x.date, x.tech, x.final, x.note]), [[d1, 'SL', 'P', 'was on the rig (crew list)']]);
    assert.equal(d.ts[tech.id][d2].c, 'OFF');
    assert.equal(d.ts[tech.id][d0].wbs, 'W1', 'untouched days keep rig and WBS');
    assert.equal(r.log.at(-1).act, 'partial');
    assert.ok(d.audit.some((x) => x.type === 'tper/decide'));
    // the period is locked for him only
    assert.equal(store.dispatch({ type: 'ts/set', payload: { emp: tech.id, date: d0, entry: { c: 'AB' } } }, admin).error, 'locked');
    assert.equal(store.dispatch({ type: 'ts/set', payload: { emp: other.id, date: d0, entry: { c: 'AB' } } }, admin).ok, true);
    assert.equal(store.dispatch({ type: 'tper/decide', payload: { id: pid, emp: tech.id, from: per.from, to: per.to, decision: 'approve' } }, admin).error, 'stale');
    // a company lock/remove of the same range keeps the person's lock
    store.dispatch({ type: 'lock/add', payload: { from: per.from, to: per.to } }, admin);
    store.dispatch({ type: 'lock/remove', payload: { from: per.from, to: per.to } }, admin);
    assert.equal(store.dispatch({ type: 'ts/set', payload: { emp: tech.id, date: d0, entry: { c: 'AB' } } }, admin).error, 'locked');
    // reopen: admin only, with a reason
    const sup = { role: 'mgmt', level: 'supervisor', dept: 'ops', name: 'Sup' };
    assert.equal(store.dispatch({ type: 'tper/reopen', payload: { id: pid, emp: tech.id, from: per.from, to: per.to, reason: 'payroll fix' } }, sup).error, 'forbidden');
    assert.equal(store.dispatch({ type: 'tper/reopen', payload: { id: pid, emp: tech.id, from: per.from, to: per.to, reason: ' ' } }, admin).error, 'invalid');
    assert.equal(store.dispatch({ type: 'tper/reopen', payload: { id: pid, emp: tech.id, from: per.from, to: per.to, reason: 'payroll fix' } }, admin).ok, true);
    assert.equal(C.tperOf(store.get().data[id], tech.id, per.from).status, 'returned');
    assert.equal(store.dispatch({ type: 'tday/set', payload: { emp: tech.id, date: d0, c: 'AB' } }, me).ok, true, 'reopened: he may correct');
  });
  test('approve with every technician value accepted is "approved"; return needs a reason and a sent period', () => {
    const { store, id, tech, per, pid, me } = setup();
    const d0 = per.days[3];
    store.dispatch({ type: 'tday/set', payload: { emp: tech.id, date: d0, c: 'AL' } }, me);
    assert.equal(store.dispatch({ type: 'tper/decide', payload: { id: pid, emp: tech.id, from: per.from, to: per.to, decision: 'return', reason: 'missing days' } }, admin).error, 'stale', 'nothing sent yet');
    store.dispatch({ type: 'tper/submit', payload: { id: pid, emp: tech.id, from: per.from, to: per.to } }, me);
    assert.equal(store.dispatch({ type: 'tper/decide', payload: { id: pid, emp: tech.id, from: per.from, to: per.to, decision: 'return', reason: '' } }, admin).error, 'invalid');
    assert.equal(store.dispatch({ type: 'tper/decide', payload: { id: pid, emp: tech.id, from: per.from, to: per.to, decision: 'return', reason: 'Days are missing' } }, admin).ok, true);
    let r = C.tperOf(store.get().data[id], tech.id, per.from);
    assert.deepEqual([r.status, r.reason], ['returned', 'Days are missing']);
    assert.equal(store.dispatch({ type: 'tday/set', payload: { emp: tech.id, date: per.days[4], c: 'P' } }, me).ok, true, 'returned: open again');
    store.dispatch({ type: 'tper/submit', payload: { id: pid, emp: tech.id, from: per.from, to: per.to } }, me);
    const cmp = C.tperCompare(store.get().companies[id], store.get().data[id], tech.id, per);
    const days = cmp.days.filter((x) => x.diff).map((x) => ({ date: x.date, c: x.tech.c }));
    assert.equal(store.dispatch({ type: 'tper/decide', payload: { id: pid, emp: tech.id, from: per.from, to: per.to, decision: 'approve', days } }, admin).ok, true);
    r = C.tperOf(store.get().data[id], tech.id, per.from);
    assert.equal(r.status, 'approved');
    assert.equal(store.get().data[id].ts[tech.id][d0].c, 'AL');
  });
  test('routing: Operations approves field technicians, the Workshop its staff; Operations still sees the workshop', () => {
    const { store, id, tech, ws } = setup();
    const opsSup = { role: 'mgmt', level: 'supervisor', dept: 'ops' }, wsSup = { role: 'mgmt', level: 'supervisor', dept: 'workshop' };
    const d = store.get().data[id];
    assert.equal(C.canDecide(opsSup, tech), true);
    assert.equal(C.canDecide(wsSup, tech), false);
    assert.equal(C.seesPerson(wsSup, tech), false, 'a field technician is not visible to the workshop');
    const w = ws || { ...tech, id: 'wsx', team: 'workshop' };
    assert.equal(C.canDecide(wsSup, w), true);
    assert.equal(C.canDecide(opsSup, w), false);
    assert.equal(C.seesPerson(opsSup, w), true);
    // the backup approver may act
    const backup = d.employees.find((e) => e.id !== tech.id);
    assert.equal(C.canDecide({ role: 'mgmt', level: 'supervisor', dept: 'hr', empId: backup.id }, { ...tech, approver2: backup.id }), true);
    assert.equal(C.canDecide({ role: 'mgmt', level: 'supervisor', dept: 'hr', empId: backup.id }, tech), false);
  });
  test('older per-day requests still waiting become the technician\'s records (migration)', () => {
    const st = C.seed(NOW), id = st.activeId, d = st.data[id], e = d.employees[0];
    d.tsRequests = [{ id: 'old1', emp: e.id, date: '2026-11-28', entry: { c: 'SL' }, note: 'clinic', status: 'Pending', at: '2026-11-28T10:00:00Z', by: e.name }, { id: 'old2', emp: e.id, date: '2026-11-27', entry: { c: 'AB' }, status: 'Rejected' }];
    Reflect.deleteProperty(d, 'tsreqMoved'); Reflect.deleteProperty(d, 'techTs');
    const storage = memoryStorage();
    const s1 = C.createStore({ storage, now: () => NOW, initial: () => st });
    const s2 = C.createStore({ storage, now: () => NOW });
    for (const x of [s1, s2]) {
      const t = x.get().data[id].techTs[e.id];
      assert.deepEqual([t['2026-11-28'].c, t['2026-11-28'].note], ['SL', 'clinic']);
      assert.equal(t['2026-11-27'], undefined, 'decided requests are history only');
      assert.equal(x.get().data[id].tsRequests.length, 2, 'saved requests are kept as they were');
    }
  });
  test('alerts and late submitters', () => {
    const { store, id, co, tech, per, pid, me } = setup();
    store.dispatch({ type: 'tper/submit', payload: { id: pid, emp: tech.id, from: per.from, to: per.to } }, me);
    const al = C.alerts(co, store.get().data[id], '2026-12-01').filter((a) => a.kind === 'tper' && a.emp === tech.id);
    assert.equal(al.length, 1);
    assert.match(C.alertText(al[0], 'en'), /sent the timesheet/);
    assert.equal(C.alertsForDept(al, 'ops').length, 1);
    assert.equal(C.pendingPeriods(C.seed(NOW).data[id]).length, 2, 'the demo has two sent periods');
    assert.equal(C.alertsForDept(al, 'hse').length, 0);
    // a later day: the period ended and was not approved → late (he uses the app: he has a record)
    const later = C.D.add(per.to, 3);
    store.dispatch({ type: 'tper/decide', payload: { id: pid, emp: tech.id, from: per.from, to: per.to, decision: 'return', reason: 'missing' } }, admin);
    assert.ok(C.lateSubmitters(co, store.get().data[id], later).some((x) => x.e.id === tech.id));
  });
});

describe('HSE register (incidents, near misses, observations), corrective actions and the monthly report', () => {
  const mk = () => C.createStore({ storage: memoryStorage(), deviceId: 'dev-1', now: () => NOW, initial: () => C.seed(NOW) });
  const admin = { role: 'mgmt', level: 'admin', name: 'Admin' };
  const day = NOW.toISOString().slice(0, 10);
  const inc = (over = {}) => ({ id: 'hsr_o1', type: 'incident', date: day, time: '10:30', severity: 'high', category: 'pinch', injury: 'lostTime', lostDays: 2, description: 'Finger caught in the tong jaws', status: 'Open', ref: 'HSE-2026-001',
    actions: [{ id: 'a1', text: 'Hand placement refresher for the crew', owner: 'Crew lead', due: '2026-11-25', done: false }], ...over });
  test('the report check is the same in the app and on the server', async () => {
    const S = await import('../../supabase/functions/_shared/sync-logic.js');
    for (const k of ['HSE_ACTIONS', 'HSE_SEVERITY', 'HSE_CATS', 'HSE_INJURY', 'HSE_OBS']) assert.deepEqual(S[k], C[k], k);
    const ok = [inc(), inc({ type: 'nearMiss', injury: undefined, lostDays: undefined }), inc({ type: 'observation', obs: 'unsafeAct', actions: [] }), inc({ status: 'Closed', actions: [{ id: 'a1', text: 'x', done: true }] }), inc({ severity: '', category: '', time: null, ref: null })];
    const bad = [inc({ type: 'fire' }), inc({ date: '01/12/2026' }), inc({ severity: 'huge' }), inc({ category: 'aliens' }), inc({ injury: 'scratch' }), inc({ lostDays: -1 }), inc({ lostDays: 1.5 }), inc({ time: '25h' }),
      inc({ description: 'x'.repeat(2001) }), inc({ status: 'Closed' }), inc({ actions: [{ id: 'a1', text: '' }] }), inc({ actions: [{ id: 'a1', text: 'x' }, { id: 'a1', text: 'y' }] }), inc({ actions: [{ id: 'a1', text: 'x', due: 'tomorrow' }] }), inc({ photo: 'http://x/a.png' }), inc({ status: 'Pending' })];
    for (const p of ok) { assert.equal(C.hsrOk(p), true, JSON.stringify(p).slice(0, 90)); assert.equal(S.hsrOk(p), true, `server ${JSON.stringify(p).slice(0, 90)}`); }
    for (const p of bad) { assert.equal(C.hsrOk(p), false, JSON.stringify(p).slice(0, 120)); assert.equal(S.hsrOk(p), false, `server ${JSON.stringify(p).slice(0, 120)}`); }
    assert.equal(S.hsrReviewOk({ id: 'x', status: 'Reviewed' }), true); assert.equal(S.hsrReviewOk({ id: 'x', status: 'Reviewed', type: 'incident' }), false);
  });
  test('the office writes a report with corrective actions; it closes only when every action is done; field reports stay on record', () => {
    const store = mk(), id = store.get().activeId, d = () => store.get().data[id];
    assert.equal(C.nextHseRef(d(), day), 'HSE-2026-001');
    assert.equal(store.dispatch({ type: 'hsr/save', payload: inc() }, admin).ok, true);
    assert.equal(C.nextHseRef(d(), day), 'HSE-2026-002');
    let r = d().hseReports.find((x) => x.id === 'hsr_o1');
    assert.equal(r.source, 'office'); assert.equal(r.by, 'Admin'); assert.equal(r.lostDays, 2); assert.equal(C.hsrRef(r), 'HSE-2026-001');
    // a near miss carries no injury
    assert.equal(store.dispatch({ type: 'hsr/save', payload: inc({ id: 'hsr_o2', type: 'nearMiss', ref: 'HSE-2026-002', actions: [] }) }, admin).ok, true);
    assert.equal(d().hseReports.find((x) => x.id === 'hsr_o2').injury, undefined);
    // close is refused while an action is open (full save and review alike)
    assert.equal(store.dispatch({ type: 'hsr/save', payload: { ...inc(), status: 'Closed' } }, admin).error, 'open-actions');
    assert.equal(store.dispatch({ type: 'hsr/save', payload: { id: 'hsr_o1', status: 'Closed' } }, admin).error, 'open-actions');
    // an emptied field is removed
    assert.equal(store.dispatch({ type: 'hsr/save', payload: inc({ category: '', time: null }) }, admin).ok, true);
    r = d().hseReports.find((x) => x.id === 'hsr_o1');
    assert.equal(r.category, undefined); assert.equal(r.time, undefined);
    const done = inc({ status: 'Closed', category: '', actions: [{ ...inc().actions[0], done: true }] });
    assert.equal(store.dispatch({ type: 'hsr/save', payload: done }, admin).ok, true);
    r = d().hseReports.find((x) => x.id === 'hsr_o1');
    assert.equal(r.status, 'Closed'); assert.equal(r.closedBy, 'Admin'); assert.equal(r.reviewedBy, 'Admin'); assert.equal(r.actions[0].doneBy, 'Admin'); assert.ok(r.actions[0].doneAt);
    // reopening clears the close stamp
    assert.equal(store.dispatch({ type: 'hsr/save', payload: { ...done, status: 'Reviewed' } }, admin).ok, true);
    assert.equal(d().hseReports.find((x) => x.id === 'hsr_o1').closedBy, undefined);
    // a technician's report: the office edits it, the photo and reporter stay, it cannot be deleted
    const [a] = d().employees, tech = { role: 'tech', empId: a.id };
    const PNG = `data:image/jpeg;base64,${'A'.repeat(400)}`;
    assert.equal(store.dispatch({ type: 'jobu/save', payload: { id: 'u9', jobId: 'j1', wbs: 'W-1', emp: a.id, date: day, kind: 'hse', type: 'nearMiss', note: 'loose sling', photo: PNG } }, tech).ok, true);
    const f = d().hseReports.find((x) => x.upd === 'u9');
    assert.equal(f.source, 'field'); assert.equal(f.description, 'loose sling');
    assert.equal(store.dispatch({ type: 'hsr/save', payload: { id: f.id, type: 'nearMiss', date: day, severity: 'medium', category: 'lifting', emp: 'someone-else', description: 'Loose sling on the elevator', status: 'Reviewed', actions: [] } }, admin).ok, true);
    const f2 = d().hseReports.find((x) => x.id === f.id);
    assert.equal(f2.photo, PNG); assert.equal(f2.emp, a.id); assert.equal(f2.upd, 'u9'); assert.equal(f2.category, 'lifting');
    assert.equal(store.dispatch({ type: 'hsr/delete', payload: { id: f.id } }, admin).error, 'field');
    assert.equal(store.dispatch({ type: 'hsr/delete', payload: { id: 'hsr_o2' } }, admin).ok, true);
    assert.equal(store.dispatch({ type: 'hsr/delete', payload: { id: 'hsr_o2' } }, admin).error, 'missing');
    // who may write: HSE yes, operations and finance no, technicians never
    const sup = (dept) => ({ role: 'mgmt', level: 'supervisor', dept, name: dept });
    assert.equal(C.canDo(sup('hse'), 'hsr/save', inc()), true); assert.equal(C.canDo(sup('hse'), 'hsr/delete', { id: 'x' }), true);
    for (const dpt of ['ops', 'finance', 'hr', 'workshop']) assert.equal(C.canDo(sup(dpt), 'hsr/delete', { id: 'x' }), false, dpt);
    assert.equal(C.canDo(tech, 'hsr/save', inc()), false);
  });
  test('monthly figures, LTIF / TRIR from the timesheets, days without a lost-time injury, overdue actions as alerts, the Excel workbook', () => {
    const store = mk(), id = store.get().activeId, d = () => store.get().data[id], co = () => store.get().companies[id];
    assert.equal(C.daysSinceLti(d(), day), null);
    store.dispatch({ type: 'hsr/save', payload: inc({ date: '2026-11-20' }) }, admin);
    store.dispatch({ type: 'hsr/save', payload: inc({ id: 'hsr_o3', ref: 'HSE-2026-002', date: '2026-11-22', injury: 'firstAid', lostDays: undefined, severity: 'low', actions: [] }) }, admin);
    store.dispatch({ type: 'hsr/save', payload: inc({ id: 'hsr_o4', ref: 'HSE-2026-003', date: '2026-11-23', type: 'observation', obs: 'good', injury: undefined, lostDays: undefined, severity: '', actions: [] }) }, admin);
    assert.equal(C.daysSinceLti(d(), day), 11);
    const s = C.hseStats(co(), d(), '2026-11-01', '2026-11-30');
    assert.equal(s.total, 3); assert.equal(s.byType.incident, 2); assert.equal(s.byType.observation, 1);
    assert.equal(s.lti, 1); assert.equal(s.recordable, 1); assert.equal(s.firstAid, 1); assert.equal(s.lostDays, 2); assert.equal(s.byObs.good, 1);
    assert.equal(C.smartCfg(co()).shiftHours, 12);
    assert.ok(s.manDays > 0, 'the demo timesheets have worked days'); assert.equal(s.manHours, s.manDays * 12);
    assert.equal(s.ltif, Math.round((1e6 / s.manHours) * 100) / 100); assert.equal(s.trir, Math.round((2e5 / s.manHours) * 100) / 100);
    assert.equal(C.hseStats(co(), { ...d(), ts: {} }, '2026-11-01', '2026-11-30').ltif, null, 'no hours, no rate');
    // alerts: the overdue action and the open incidents
    const al = C.alerts(co(), d(), day).filter((x) => x.kind === 'hse');
    assert.ok(al.some((x) => x.key === 'al.hseOverdue' && x.level === 'bad' && x.vars.ref === 'HSE-2026-001' && x.vars.n === 6));
    assert.equal(al.filter((x) => x.key === 'al.hseOpen').length, 2, 'open incidents wait for review; a good-practice observation does not');
    assert.ok(C.alertsForDept(C.alerts(co(), d(), day), 'hse').some((x) => x.kind === 'hse'));
    assert.equal(C.alertsForDept(C.alerts(co(), d(), day), 'finance').some((x) => x.kind === 'hse'), false);
    for (const lang of ['en', 'ar']) for (const x of al) assert.doesNotMatch(C.t(lang, x.key, x.vars), /\{|al\.hse/, lang);
    // workbook
    for (const lang of ['en', 'ar']) {
      const wb = C.hseWorkbook(co(), d(), '2026-11', lang, day);
      assert.deepEqual(wb.map((x) => x.name), ['Summary', 'Register', 'Actions']);
      assert.equal(wb[1].rows.length, 4); assert.equal(wb[2].rows.length, 2);
      assert.match(wb[2].rows[1][4], lang === 'en' ? /Overdue/ : /متأخر/);
      assert.ok(wb.flatMap((x) => x.rows).flat().every((v) => !/^hsx\.|^fu\./.test(String(v))), `${lang}: every label is translated`);
      assert.ok(C.Xlsx.write(wb).length > 1000);
    }
    // a new incident is live news
    const r = d().hseReports.find((x) => x.id === 'hsr_o1');
    assert.equal(C.liveEvent({ module: 'hseReports', id: r.id, action: 'hsr/save' }, null, r, day).kind, 'hse');
  });
  test('every HSE label exists in English and Arabic', () => {
    const keys = [...C.HSE_SEVERITY.map((k) => `hsx.sev.${k}`), ...C.HSE_CATS.map((k) => `hsx.cat.${k}`), ...C.HSE_INJURY.map((k) => `hsx.inj.${k}`), ...C.HSE_OBS.map((k) => `hsx.obs.${k}`), 'al.k.hse', 'al.hseOverdue', 'al.hseOpen', 'sm.shiftHours', 'hsx.err.openActions', 'hsx.err.field'];
    for (const k of keys) { assert.notEqual(C.t('en', k), k, k); assert.notEqual(C.t('ar', k), C.t('en', k), `ar ${k}`); }
  });
});
