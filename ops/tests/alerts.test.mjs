// Daily alerts: technician events → alerts for the people who answer for him; server routing, storage, states, signals.
// Run: npm run test:ops
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { alertOf, alertSees, alertMessages, ALERT_TYPES, ALERT_KEEP_DAYS, viewSnapshot } from '../../supabase/functions/_shared/sync-logic.js';
import { handleSync, handleAdmin } from '../../supabase/functions/_shared/handler.js';
import { memoryAdapter } from './memory-adapter.mjs';
import { loadCore } from './load-core.mjs';

const TODAY = '2026-12-01';
let n = 0;
const act = (type, payload, extra = {}) => ({ id: `a_${++n}`, type, payload, at: `${TODAY}T08:${String(n % 60).padStart(2, '0')}:00.000Z`, by: 'T-100', deviceId: 'devT', ...extra });
const ju = (emp, kind, extra = {}) => act('jobu/save', { id: `ju_${++n}`, jobId: 'j1', wbs: 'W-1', site: 'R-7', emp, date: TODAY, kind, ...extra });
const PHOTO = 'data:image/jpeg;base64,AAAA';
const FIVE = (emp) => [
  ju(emp, 'start'),
  ju(emp, 'progress', { phase: 'running', joints: 40, note: 'half way', photo: PHOTO }),
  ju(emp, 'delay', { reason: 'weather', minutes: 60 }),
  ju(emp, 'hse', { type: 'nearMiss', note: 'dropped tool' }),
  ju(emp, 'help', { need: 'tool', item: 'tongs' }),
  act('leave/request', { id: 'lv1', emp, type: 'Annual', from: '2026-12-10', to: '2026-12-12' }),
  act('tday/set', { emp, date: TODAY, c: 'P', note: 'worked late' }),
];

describe('Alerts — what an event raises (alertOf)', () => {
  test('each technician event gives one alert with type, priority, job, summary and link — no photo, no pay', () => {
    const list = FIVE('f1').map(alertOf);
    assert.deepEqual(list.map((a) => a.type), ['start', 'progress', 'delay', 'safety', 'help', 'leave', 'timesheet']);
    assert.deepEqual(list.map((a) => a.prio), ['normal', 'normal', 'medium', 'high', 'medium', 'normal', 'normal']);
    assert.deepEqual(list.map((a) => a.decide), [false, false, false, false, true, true, false]);
    const pr = list[1];
    assert.equal(pr.wbs, 'W-1'); assert.equal(pr.site, 'R-7'); assert.equal(pr.day, TODAY); assert.equal(pr.emp, 'f1');
    assert.deepEqual(pr.link, { to: 'job', id: 'j1', upd: pr.link.upd });
    assert.equal(pr.sum.photo, true);
    assert.ok(!JSON.stringify(list).includes('base64'), 'photos never travel in an alert');
    assert.deepEqual(list[5].link, { to: 'leave', id: 'lv1' });
    assert.deepEqual(list[6].link, { to: 'ts', emp: 'f1', date: TODAY });
    assert.equal(alertOf(act('ccert/submit', { id: 'cc1', emp: 'f1', kind: 'H2S', photo: PHOTO })).type, 'cert');
    assert.equal(alertOf(act('tper/submit', { id: `f1:${TODAY}`, emp: 'f1', from: TODAY, to: TODAY })).decide, true);
  });
  test('office work raises nothing: closing an update, other actions, malformed', () => {
    assert.equal(alertOf(ju('f1', 'hse', { type: 'incident', status: 'Done' })), null);
    assert.equal(alertOf(act('job/save', { id: 'j1' })), null);
    assert.equal(alertOf(act('leave/request', { id: 'x' })), null, 'no person');
    assert.equal(alertOf(null), null);
  });
  test('the app makes the same alerts as the server', async () => {
    const C = await loadCore();
    for (const a of [...FIVE('f1'), act('ccert/submit', { id: 'cc1', emp: 'f1', kind: 'H2S', photo: PHOTO })]) assert.deepEqual(C.alertOf(a), alertOf(a), a.type);
    assert.deepEqual(C.ALERT_TYPES, ALERT_TYPES);
    assert.equal(C.ALERT_KEEP_DAYS, ALERT_KEEP_DAYS);
  });
});

describe('Alerts — who receives them (alertSees)', () => {
  const teams = { f1: ['operations', 'boss1', 'boss2'], w1: ['workshop', ''], o1: ['office', 'boss1'] };
  const m = (role, dept, emp_id = null) => ({ role, dept, emp_id });
  const al = (emp, type = 'progress') => ({ emp, type });
  test('approver, backup approver, the team department, admins and management; never technicians', () => {
    assert.equal(alertSees(m('admin', 'mgmt'), al('f1'), teams), true);
    assert.equal(alertSees(m('viewer', 'mgmt'), al('f1'), teams), true);
    assert.equal(alertSees(m('supervisor', 'finance', 'boss1'), al('f1'), teams), true, 'direct approver in any department');
    assert.equal(alertSees(m('supervisor', 'finance', 'boss2'), al('f1'), teams), true, 'backup approver');
    assert.equal(alertSees(m('supervisor', 'finance', 'boss3'), al('f1'), teams), false);
    assert.equal(alertSees(m('supervisor', 'ops'), al('f1'), teams), true, 'operations: field technicians');
    assert.equal(alertSees(m('supervisor', 'workshop'), al('f1'), teams), false, 'workshop: not field technicians');
    assert.equal(alertSees(m('supervisor', 'workshop'), al('w1'), teams), true, 'workshop technicians: workshop …');
    assert.equal(alertSees(m('supervisor', 'ops'), al('w1'), teams), true, '… and operations');
    assert.equal(alertSees(m('supervisor', 'ops'), al('o1'), teams), false, 'office staff: only their approver');
    assert.equal(alertSees(m('supervisor', 'hse'), al('f1', 'safety'), teams), true);
    assert.equal(alertSees(m('supervisor', 'hse'), al('f1', 'delay'), teams), false);
    assert.equal(alertSees(m('supervisor', 'hr'), al('f1', 'leave'), teams), true);
    assert.equal(alertSees(m('supervisor', 'hr'), al('f1', 'progress'), teams), false);
    assert.equal(alertSees(m('tech', 'mgmt', 'f1'), al('f1'), teams), false, 'not even his own');
  });
  test('the app routes like the server', async () => {
    const C = await loadCore();
    for (const mem of [m('admin', 'mgmt'), m('supervisor', 'finance', 'boss1'), m('supervisor', 'ops'), m('supervisor', 'workshop'), m('viewer', 'hse'), m('supervisor', 'hr'), m('tech', 'mgmt', 'f1')]) {
      for (const a of [al('f1'), al('w1', 'safety'), al('o1', 'leave'), al('zz', 'cert')]) assert.equal(C.alertSees(mem, a, teams), alertSees(mem, a, teams), `${mem.role}/${mem.dept} ${a.emp}`);
    }
  });
  test('broadcast pointers go only to the rooms of receivers and carry no summary', () => {
    const members = [m('supervisor', 'ops'), m('supervisor', 'workshop'), m('supervisor', 'hse'), m('tech', 'mgmt', 'f1')];
    const msgs = alertMessages('co1', [alertOf(ju('f1', 'hse', { type: 'incident', note: 'secret words' }))], members, teams);
    assert.deepEqual(msgs.map((x) => x.topic).sort(), ['ops:co1:all', 'ops:co1:dept:hse', 'ops:co1:dept:ops']);
    assert.ok(!JSON.stringify(msgs).includes('secret'), 'no summary on the channel');
    assert.deepEqual(Object.keys(msgs[0].payload.signals[0]).sort(), ['action', 'at', 'day', 'dev', 'id', 'module', 'prio']);
  });
  test('a device\'s own alert list never travels in a snapshot', async () => {
    const C = await loadCore();
    const st = C.emptyState ? C.emptyState() : null;
    const snap = { app: 'ops', company: { id: 'c' }, data: { employees: [], alerts: [{ id: 'x' }], alertSt: { u: { x: 'read' } } } };
    assert.equal('alerts' in viewSnapshot({ role: 'admin' }, snap).data, false);
    assert.equal('alertSt' in viewSnapshot({ role: 'supervisor', dept: 'ops' }, snap).data, false);
    if (st) { st.data[st.activeId].alerts = [{ id: 'x' }]; assert.equal('alerts' in C.snapshot(st, st.activeId).data, false); }
  });
});

// ---------- ops-sync on an in-memory database ----------
async function setup() {
  const db = memoryAdapter();
  const admin = db.addUser('admin@example.test', 'secret1');
  const call = async (fn, token, body) => {
    const req = new Request(`http://edge.test/functions/v1/${fn}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
    const res = await (fn === 'ops-sync' ? handleSync : handleAdmin)(db, req, { now: () => new Date(`${TODAY}T09:00:00Z`) });
    return { status: res.status, body: await res.json() };
  };
  await call('ops-admin', admin.token, { action: 'bootstrap', company: { id: 'co_demo', name: { en: 'Test Co' } } });
  const invite = async (email, role, extra = {}) => { await call('ops-admin', admin.token, { action: 'invite', companyId: 'co_demo', email, password: 'pw123456', role, ...extra }); return db.signIn(email, 'pw123456'); };
  // people: f1 field technician (approver boss1 in finance), w1 workshop technician
  await call('ops-sync', admin.token, { companyId: 'co_demo', deviceId: 'devA', since: 0, actions: [
    act('emp/save', { id: 'f1', empNo: 'F1', role: 'Field', approver: 'boss1', approver2: 'boss2' }),
    act('emp/save', { id: 'w1', empNo: 'W1', role: 'Field', team: 'workshop' }),
    act('job/save', { id: 'j1', wbs: 'W-1', crew: [{ emp: 'f1' }] }),
  ] });
  return { db, admin, call, invite };
}

describe('Alerts — ops-sync', () => {
  test('a technician sends events → his receivers read them by day; others and technicians cannot', async () => {
    const { db, admin, call, invite } = await setup();
    const tech = await invite('f1@example.test', 'tech', { empId: 'f1' });
    const ops = await invite('ops@example.test', 'supervisor', { dept: 'ops' });
    const ws = await invite('ws@example.test', 'supervisor', { dept: 'workshop' });
    const hr = await invite('hr@example.test', 'supervisor', { dept: 'hr' });
    const fin = await invite('fin@example.test', 'supervisor', { dept: 'finance' });
    const boss = await invite('boss@example.test', 'supervisor', { dept: 'finance', empId: 'boss1' });
    const sent = await call('ops-sync', tech.token, { companyId: 'co_demo', deviceId: 'devT', since: 0, actions: FIVE('f1') });
    assert.equal(sent.body.accepted.length, 7, JSON.stringify(sent.body.rejected));
    assert.equal(db.alertRows('co_demo').length, 7);
    const day = async (u, extra = {}) => call('ops-sync', u.token, { companyId: 'co_demo', kind: 'alerts', day: TODAY, ...extra });
    const a = await day(admin);
    assert.equal(a.status, 200);
    assert.equal(a.body.keepDays, 90);
    assert.deepEqual(a.body.alerts.map((x) => x.type), ['start', 'progress', 'delay', 'safety', 'help', 'leave', 'timesheet']);
    assert.ok(a.body.alerts.every((x) => x.state === 'new'));
    assert.equal((await day(ops)).body.alerts.length, 7, 'operations');
    assert.equal((await day(boss)).body.alerts.length, 7, 'his approver (finance)');
    assert.equal((await day(ws)).body.alerts.length, 0, 'workshop: not a field technician');
    assert.deepEqual((await day(hr)).body.alerts.map((x) => x.type), ['leave'], 'HR: leave only');
    assert.equal((await day(fin)).body.alerts.length, 0, 'finance (not his approver): nothing');
    assert.equal((await day(tech)).status, 403, 'technicians read no alerts');
    assert.equal((await day(admin, { day: '2026-11-30' })).body.alerts.length, 0, 'another day');
    assert.equal((await day(admin, { day: undefined, from: '2026-11-01', to: '2026-12-31' })).status, 400, 'at most 31 days');
  });
  test('read / handled per person; nobody can mark alerts he does not receive; handled stays handled', async () => {
    const { db, admin, call, invite } = await setup();
    const tech = await invite('f1@example.test', 'tech', { empId: 'f1' });
    const ws = await invite('ws@example.test', 'supervisor', { dept: 'workshop' });
    const ops = await invite('ops@example.test', 'supervisor', { dept: 'ops' });
    await call('ops-sync', tech.token, { companyId: 'co_demo', deviceId: 'devT', since: 0, actions: FIVE('f1').slice(0, 3) });
    const ids = db.alertRows('co_demo').map((r) => r.id);
    const mark = (u, state, list = ids) => call('ops-sync', u.token, { companyId: 'co_demo', kind: 'alert-state', ids: list, state });
    assert.deepEqual((await mark(ws, 'read')).body.ids, [], 'workshop receives none of them');
    assert.equal((await mark(tech, 'read')).status, 403);
    assert.equal((await mark(admin, 'gone')).status, 400);
    assert.equal((await mark(admin, 'handled', [ids[0]])).body.ids.length, 1);
    await mark(admin, 'read');
    const st = (await call('ops-sync', admin.token, { companyId: 'co_demo', kind: 'alerts', day: TODAY })).body.alerts.map((x) => x.state);
    assert.deepEqual(st, ['handled', 'read', 'read']);
    const other = (await call('ops-sync', ops.token, { companyId: 'co_demo', kind: 'alerts', day: TODAY })).body.alerts.map((x) => x.state);
    assert.deepEqual(other, ['new', 'new', 'new'], 'states are per person');
  });
  test('workshop technicians reach the workshop and operations; the office closing an update raises nothing; pointers are broadcast', async () => {
    const { db, admin, call, invite } = await setup();
    const w = await invite('w1@example.test', 'tech', { empId: 'w1' });
    const ws = await invite('ws@example.test', 'supervisor', { dept: 'workshop' });
    const before = db.broadcasts.length;
    await call('ops-sync', w.token, { companyId: 'co_demo', deviceId: 'devW', since: 0, actions: [ju('w1', 'help', { need: 'spare', item: 'seals' })] });
    assert.equal((await call('ops-sync', ws.token, { companyId: 'co_demo', kind: 'alerts', day: TODAY })).body.alerts.length, 1);
    const sigs = db.broadcasts.slice(before).filter((m) => m.payload.signals.some((s) => s.module === 'alerts'));
    assert.deepEqual(sigs.map((m) => m.topic).sort(), ['ops:co_demo:all', 'ops:co_demo:dept:workshop'], 'rooms of the members who receive it (no operations member here)');
    const upd = db.alertRows('co_demo')[0].body.link.upd;
    await call('ops-sync', admin.token, { companyId: 'co_demo', deviceId: 'devA', since: 0, actions: [act('jobu/save', { id: upd, jobId: 'j1', emp: 'w1', date: TODAY, kind: 'help', need: 'spare', item: 'seals', status: 'Done' })] });
    assert.equal(db.alertRows('co_demo').length, 1);
  });
});
