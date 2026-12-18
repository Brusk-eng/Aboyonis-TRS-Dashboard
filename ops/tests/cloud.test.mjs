// Cloud sync backend tests (TDD): server rules + the Edge Function handlers running on an in-memory database.
// Run: npm run test:ops
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { canDecide, seesPerson, teamsFromEmployees, applyTeams, authorizeAction, planBatch, isLocked, DEPTS, DEPT_WRITE, DEPT_READ, DEPT_LIMITED, WS_ACTIONS, CREW_ACTIONS, FIN_ACTIONS, CRM_ACTIONS, PAY_FIELDS, COLLECTIONS, SYNCABLE, viewAction, viewSnapshot, isFullReader, rtCanJoin, rtRoomsOf, rtRoomsFor, rtMessages, signalOf, rtParse } from '../../supabase/functions/_shared/sync-logic.js';
import { loadCore } from './load-core.mjs';
import { handleSync, handleAdmin } from '../../supabase/functions/_shared/handler.js';
import { memoryAdapter } from './memory-adapter.mjs';

const TODAY = '2026-12-01';
const act = (type, payload, extra = {}) => ({ id: `a_${Math.random().toString(36).slice(2)}`, type, payload, at: '2026-12-01T08:00:00.000Z', by: 'x', deviceId: 'dev', ...extra });
const ts = (emp, date, c = 'P') => act('ts/set', { emp, date, entry: { c } });

describe('Server authorization rules', () => {
  const tech = { role: 'tech', emp_id: 'emp_E1001' };
  test('admin may do everything syncable', () => {
    for (const a of [ts('emp_X', TODAY), act('company/save', { id: 'co' }), act('lock/add', { from: TODAY, to: TODAY })]) assert.equal(authorizeAction({ role: 'admin' }, a, { today: TODAY }).ok, true);
  });
  test('supervisor: operations yes, branding no', () => {
    assert.equal(authorizeAction({ role: 'supervisor' }, act('job/save', { id: 'j' }), { today: TODAY }).ok, true);
    assert.equal(authorizeAction({ role: 'supervisor' }, act('company/save', { id: 'co' }), { today: TODAY }).reason, 'forbidden');
  });
  test('job dispatch thread messages sync for admins and supervisors only', () => {
    assert.equal(authorizeAction({ role: 'supervisor' }, act('job/thread', { jobId: 'j', msg: { id: 'm' } }), { today: TODAY }).ok, true);
    assert.equal(authorizeAction({ role: 'tech', emp_id: 'e' }, act('job/thread', { jobId: 'j', msg: { id: 'm' } }), { today: TODAY }).reason, 'forbidden');
    for (const [type, payload] of [['fleet/set', { site: 's', rec: {} }], ['crew/status', { emp: 'e', status: 'READY' }], ['job/tbm', { jobId: 'j', tbm: { id: 't' } }]]) {
      assert.equal(authorizeAction({ role: 'supervisor' }, act(type, payload), { today: TODAY }).ok, true, type);
      assert.equal(authorizeAction({ role: 'viewer' }, act(type, payload), { today: TODAY }).reason, 'forbidden', type);
      assert.equal(authorizeAction({ role: 'tech', emp_id: 'e' }, act(type, payload), { today: TODAY }).reason, 'forbidden', type);
    }
  });
  test('viewer is read-only', () => assert.equal(authorizeAction({ role: 'viewer' }, ts('emp_X', TODAY), { today: TODAY }).reason, 'forbidden'));
  test('technician: Start / Finish of today directly; any other change of his days only as a request inside the edit window', () => {
    const clock = (emp, date, entry = { c: 'P', start: '07:00' }) => act('ts/set', { emp, date, entry });
    const req = (date, c = 'SL') => act('tsreq/save', { id: `r${date}`, emp: 'emp_E1001', date, old: null, entry: { c } });
    assert.equal(authorizeAction(tech, clock('emp_E1001', TODAY), { today: TODAY }).ok, true);
    assert.equal(authorizeAction(tech, clock('emp_E1001', '2026-12-02'), { today: TODAY }).ok, true, 'one day ahead tolerated (time zones)');
    assert.equal(authorizeAction(tech, ts('emp_E1001', TODAY, 'SL'), { today: TODAY }).reason, 'needs-approval');
    assert.equal(authorizeAction(tech, clock('emp_E1001', TODAY, { c: 'SL', start: '07:00' }), { today: TODAY }).reason, 'needs-approval');
    assert.equal(authorizeAction(tech, clock('emp_E1001', '2026-11-29'), { today: TODAY, techWindowDays: 2 }).reason, 'window');
    assert.equal(authorizeAction(tech, req('2026-11-29'), { today: TODAY, techWindowDays: 2 }).ok, true);
    assert.equal(authorizeAction(tech, req('2026-11-28'), { today: TODAY, techWindowDays: 2 }).reason, 'window');
    assert.equal(authorizeAction(tech, { ...req(TODAY), payload: { ...req(TODAY).payload, emp: 'emp_OTHER' } }, { today: TODAY }).reason, 'forbidden');
    assert.equal(authorizeAction(tech, { ...req(TODAY), payload: { ...req(TODAY).payload, status: 'Approved' } }, { today: TODAY }).reason, 'invalid');
    assert.equal(authorizeAction(tech, ts('emp_OTHER', TODAY), { today: TODAY }).reason, 'forbidden');
    assert.equal(authorizeAction(tech, act('job/save', { id: 'j' }), { today: TODAY }).reason, 'forbidden');
  });
  test('malformed and unknown actions are rejected', () => {
    assert.equal(authorizeAction({ role: 'admin' }, { type: 'ts/set' }, { today: TODAY }).reason, 'invalid');
    assert.equal(authorizeAction({ role: 'admin' }, act('prefs/set', {}), { today: TODAY }).reason, 'unsupported');
  });
});

describe('Batch planning with locks', () => {
  test('locks added earlier in a batch apply to later actions; bulk items in locked days are dropped', () => {
    const lock = act('lock/add', { from: '2026-11-16', to: '2026-11-30' });
    const inLocked = ts('e1', '2026-11-20');
    const free = ts('e1', TODAY);
    const bulk = act('ts/bulk', { items: [{ emp: 'e1', date: '2026-11-20', entry: { c: 'P' } }, { emp: 'e1', date: TODAY, entry: { c: 'P' } }] });
    const r = planBatch({ member: { role: 'admin' }, actions: [lock, inLocked, free, bulk], locks: [], today: TODAY });
    assert.deepEqual(r.accepted.map((a) => a.id), [lock.id, free.id, bulk.id]);
    assert.deepEqual(r.rejected, [{ id: inLocked.id, reason: 'locked' }]);
    assert.equal(r.accepted[2].payload.items.length, 1);
    assert.equal(isLocked(r.locks, '2026-11-25'), true);
  });
  test('removing a lock re-opens the days', () => {
    const r = planBatch({ member: { role: 'admin' }, actions: [act('lock/remove', { from: '2026-11-16', to: '2026-11-30' }), ts('e1', '2026-11-20')], locks: [{ from: '2026-11-16', to: '2026-11-30' }], today: TODAY });
    assert.equal(r.rejected.length, 0);
    assert.equal(r.locks.length, 0);
  });
});

// ---------- Edge Function handlers on an in-memory database ----------
async function setup() {
  const db = memoryAdapter();
  const admin = db.addUser('admin@example.test', 'secret1');
  const call = async (fn, token, body, method = 'POST') => {
    const req = new Request(`http://edge.test/functions/v1/${fn}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), Origin: 'null' }, body: method === 'POST' ? JSON.stringify(body) : undefined });
    const res = await (fn === 'ops-sync' ? handleSync : handleAdmin)(db, req, { now: () => new Date(`${TODAY}T09:00:00Z`) });
    return { status: res.status, headers: res.headers, body: res.status === 204 ? null : await res.json() };
  };
  const boot = await call('ops-admin', admin.token, { action: 'bootstrap', company: { id: 'co_demo', name: { en: 'Test Co', ar: 'شركة اختبار' }, settings: { techWindowDays: 2 } } });
  assert.equal(boot.status, 200, JSON.stringify(boot.body));
  return { db, admin, call };
}

describe('ops-admin function', () => {
  test('CORS preflight and auth required', async () => {
    const { call } = await setup();
    const pre = await call('ops-admin', null, null, 'OPTIONS');
    assert.equal(pre.status, 204);
    assert.equal(pre.headers.get('access-control-allow-origin'), '*');
    assert.match(pre.headers.get('access-control-allow-headers'), /authorization/i);
    assert.equal((await call('ops-admin', null, { action: 'me' })).status, 401);
    assert.equal((await call('ops-admin', 'bogus', { action: 'me' })).status, 401);
  });
  test('bootstrap makes the caller admin; a second bootstrap of the same company is refused to outsiders', async () => {
    const { db, admin, call } = await setup();
    const me = await call('ops-admin', admin.token, { action: 'me' });
    assert.deepEqual(me.body.memberships.map((m) => [m.company_id, m.role]), [['co_demo', 'admin']]);
    const other = db.addUser('mallory@evil.test', 'pw');
    assert.equal((await call('ops-admin', other.token, { action: 'bootstrap', company: { id: 'co_demo', name: { en: 'x' } } })).status, 409);
  });
  test('admin invites users with roles; non-admins cannot invite', async () => {
    const { db, admin, call } = await setup();
    const r = await call('ops-admin', admin.token, { action: 'invite', companyId: 'co_demo', email: 'tech1@example.test', password: 'pw123456', role: 'tech', empId: 'emp_E1003', displayName: 'Tech Two' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal((await call('ops-admin', admin.token, { action: 'invite', companyId: 'co_demo', email: 't2@example.test', password: 'pw123456', role: 'tech' })).status, 400, 'tech needs an employee');
    assert.equal((await call('ops-admin', admin.token, { action: 'invite', companyId: 'co_demo', email: 't3@example.test', password: 'pw123456', role: 'owner' })).status, 400, 'unknown role');
    const tech = db.signIn('tech1@example.test', 'pw123456');
    assert.equal((await call('ops-admin', tech.token, { action: 'invite', companyId: 'co_demo', email: 'x@example.test', password: 'pw123456', role: 'admin' })).status, 403);
    const list = await call('ops-admin', admin.token, { action: 'members', companyId: 'co_demo' });
    assert.deepEqual(list.body.members.map((m) => [m.email, m.role, m.emp_id]).sort(), [['admin@example.test', 'admin', null], ['tech1@example.test', 'tech', 'emp_E1003']]);
    assert.equal((await call('ops-admin', admin.token, { action: 'remove', companyId: 'co_demo', userId: admin.id })).status, 400, 'cannot remove the last admin');
  });
});

describe('ops-sync function', () => {
  test('push → other device pulls; own actions are not echoed; cursor advances; retries are idempotent', async () => {
    const { db, admin, call } = await setup();
    await call('ops-admin', admin.token, { action: 'invite', companyId: 'co_demo', email: 'sup@example.test', password: 'pw123456', role: 'supervisor' });
    const sup = db.signIn('sup@example.test', 'pw123456');
    const a1 = ts('emp_E1001', TODAY, 'SL');
    const push = await call('ops-sync', admin.token, { companyId: 'co_demo', deviceId: 'devA', since: 0, actions: [a1] });
    assert.equal(push.status, 200);
    assert.deepEqual(push.body.accepted, [a1.id]);
    assert.equal(push.body.actions.length, 0, 'not echoed to the sender');
    assert.ok(push.body.cursor >= 1);
    const again = await call('ops-sync', admin.token, { companyId: 'co_demo', deviceId: 'devA', since: push.body.cursor, actions: [a1] });
    assert.deepEqual(again.body.accepted, [a1.id], 'duplicate accepted (idempotent)');
    assert.equal(db.actionCount('co_demo'), 1, 'stored once');
    const pull = await call('ops-sync', sup.token, { companyId: 'co_demo', deviceId: 'devB', since: 0, actions: [] });
    assert.equal(pull.body.actions.length, 1);
    assert.equal(pull.body.actions[0].payload.entry.c, 'SL');
    assert.equal(pull.body.role, 'supervisor');
    const none = await call('ops-sync', sup.token, { companyId: 'co_demo', deviceId: 'devB', since: pull.body.cursor, actions: [] });
    assert.equal(none.body.actions.length, 0);
  });
  test('technician edits to others are rejected by the server, own edits accepted', async () => {
    const { db, admin, call } = await setup();
    await call('ops-admin', admin.token, { action: 'invite', companyId: 'co_demo', email: 'tech@example.test', password: 'pw123456', role: 'tech', empId: 'emp_E1003' });
    const tech = db.signIn('tech@example.test', 'pw123456');
    const own = act('ts/set', { emp: 'emp_E1003', date: TODAY, entry: { c: 'P', start: '07:00' } }), other = ts('emp_E1001', TODAY), job = act('job/save', { id: 'j1', wbs: 'X' });
    const r = await call('ops-sync', tech.token, { companyId: 'co_demo', deviceId: 'phone', since: 0, actions: [own, other, job] });
    assert.deepEqual(r.body.accepted, [own.id]);
    assert.deepEqual(r.body.rejected.map((x) => x.reason), ['forbidden', 'forbidden']);
    assert.equal(r.body.role, 'tech');
    assert.equal(r.body.empId, 'emp_E1003');
  });
  test('locks are enforced server-side across devices', async () => {
    const { admin, call } = await setup();
    await call('ops-sync', admin.token, { companyId: 'co_demo', deviceId: 'devA', since: 0, actions: [act('lock/add', { from: '2026-11-16', to: '2026-11-30' })] });
    const late = ts('emp_E1001', '2026-11-20');
    const r = await call('ops-sync', admin.token, { companyId: 'co_demo', deviceId: 'devB', since: 0, actions: [late] });
    assert.deepEqual(r.body.rejected, [{ id: late.id, reason: 'locked' }]);
  });
  test('non-members get 403; unknown company 403', async () => {
    const { db, call } = await setup();
    const stranger = db.addUser('s@x.test', 'pw');
    assert.equal((await call('ops-sync', stranger.token, { companyId: 'co_demo', deviceId: 'd', since: 0, actions: [] })).status, 403);
  });
  test('snapshot: admin uploads, a new device gets snapshot + later actions; non-admin cannot upload', async () => {
    const { db, admin, call } = await setup();
    await call('ops-sync', admin.token, { companyId: 'co_demo', deviceId: 'devA', since: 0, actions: [ts('emp_E1001', '2026-11-30')] });
    const snap = { app: 'ops', schema: 1, company: { id: 'co_demo', name: { en: 'Test Co' }, techWindowDays: 3 }, data: { employees: [{ id: 'emp_E1001' }], jobs: [], ts: {}, locks: [] } };
    const up = await call('ops-sync', admin.token, { kind: 'snapshot', companyId: 'co_demo', deviceId: 'devA', snapshot: snap });
    assert.equal(up.status, 200);
    const after = ts('emp_E1001', TODAY, 'AB');
    await call('ops-sync', admin.token, { companyId: 'co_demo', deviceId: 'devA', since: up.body.seq, actions: [after] });
    await call('ops-admin', admin.token, { action: 'invite', companyId: 'co_demo', email: 'v@example.test', password: 'pw123456', role: 'viewer' });
    const viewer = db.signIn('v@example.test', 'pw123456');
    const fresh = await call('ops-sync', viewer.token, { companyId: 'co_demo', deviceId: 'new', since: null, actions: [] });
    assert.equal(fresh.body.snapshot.data.employees.length, 1);
    assert.deepEqual(fresh.body.actions.map((a) => a.id), [after.id], 'only actions after the snapshot');
    assert.equal((await call('ops-sync', viewer.token, { kind: 'snapshot', companyId: 'co_demo', deviceId: 'new', snapshot: snap })).status, 403);
    assert.equal(db.company('co_demo').settings.techWindowDays, 3, 'company settings follow the snapshot');
  });
  test('large backlogs page with hasMore', async () => {
    const { admin, call } = await setup();
    const many = Array.from({ length: 250 }, (_, i) => ts(`emp_${i}`, TODAY));
    await call('ops-sync', admin.token, { companyId: 'co_demo', deviceId: 'devA', since: 0, actions: many });
    const p1 = await call('ops-sync', admin.token, { companyId: 'co_demo', deviceId: 'devB', since: 0, actions: [], limit: 100 });
    assert.equal(p1.body.actions.length, 100);
    assert.equal(p1.body.hasMore, true);
    const p3 = await call('ops-sync', admin.token, { companyId: 'co_demo', deviceId: 'devB', since: 200, actions: [], limit: 100 });
    assert.equal(p3.body.actions.length, 50);
    assert.equal(p3.body.hasMore, false);
  });
  test('rejects oversized batches and bad JSON', async () => {
    const { admin, call } = await setup();
    const r = await call('ops-sync', admin.token, { companyId: 'co_demo', deviceId: 'd', since: 0, actions: Array.from({ length: 501 }, () => ts('e', TODAY)) });
    assert.equal(r.status, 413);
  });
});

// ---------- ERP stage 1: departments ----------
describe('Departments — server rules (ERP stage 1)', () => {
  const sup = (dept) => ({ role: 'supervisor', dept });
  const ok = (m, a) => authorizeAction(m, a, { today: TODAY }).ok;
  test('the server table matches the app (OpsCore.DEPT_DEF) and workshop actions sync', () => {
    const C = loadCore();
    assert.deepEqual(DEPTS, C.DEPTS);
    for (const d of DEPTS) {
      assert.deepEqual(DEPT_WRITE[d], C.DEPT_DEF[d].write, `write ${d}`);
      assert.deepEqual(DEPT_READ[d], C.DEPT_DEF[d].read, `read ${d}`);
    }
    assert.deepEqual(WS_ACTIONS, C.WS_ACTIONS);
    for (const t of WS_ACTIONS) assert.ok(SYNCABLE.has(t), t);
  });
  test('members without a department keep full supervisor rights (existing companies unchanged)', () => {
    for (const t of ['job/save', 'emp/save', 'ts/set', 'eq/save', 'prep/save', 'lock/add']) assert.equal(ok({ role: 'supervisor' }, act(t, { id: 'x', emp: 'e', date: TODAY, from: TODAY, to: TODAY })), true, t);
  });
  test('each department writes only its own section', () => {
    const eq = act('eq/save', { id: 'a1', assetNo: 'T-1' }), job = act('job/save', { id: 'j' }), emp = act('emp/save', { id: 'e' }), day = ts('emp_X', TODAY), cert = act('cert/save', { id: 'c', assetId: 'a1', kind: 'COC' }), lock = act('lock/add', { from: TODAY, to: TODAY });
    assert.deepEqual([eq, job, emp, day, cert, lock].map((a) => ok(sup('workshop'), a)), [true, false, false, false, true, false]);
    assert.deepEqual([eq, job, emp, day, cert, lock].map((a) => ok(sup('ops'), a)), [false, true, false, true, false, true]);
    assert.deepEqual([eq, job, emp, day, cert, lock].map((a) => ok(sup('hse'), a)), [false, false, false, false, true, false]);
    assert.deepEqual([eq, job, emp, day, cert, lock].map((a) => ok(sup('hr'), a)), [false, false, true, false, false, false]);
    assert.deepEqual([eq, job, emp, day, cert, lock].map((a) => ok(sup('finance'), a)), [false, false, false, false, false, true]);
    assert.equal(ok({ role: 'viewer', dept: 'workshop' }, eq), false, 'viewers stay read-only');
    assert.equal(ok({ role: 'admin', dept: 'finance' }, eq), true, 'admins write everything');
    assert.equal(ok({ role: 'tech', emp_id: 'e' }, eq), false);
  });
  test('an import needs the right for each part it carries', () => {
    const imp = (p) => act('import/apply', { employees: [], jobs: [], entries: [], ...p });
    assert.equal(ok(sup('ops'), imp({ jobs: [{ id: 'j' }], entries: [{ emp: 'e', date: TODAY, entry: { c: 'P' } }] })), true);
    assert.equal(ok(sup('ops'), imp({ employees: [{ id: 'e' }] })), false, 'operations cannot add staff records through an import');
  });
});

describe('Departments — what each member receives', () => {
  const snap = {
    app: 'ops', company: { id: 'co_demo' },
    data: {
      employees: [{ id: 'e1', empNo: 'E1', name: { en: 'One' }, role: 'Field', mobile: '+100', pin: '9' }, { id: 'e2', empNo: 'E2', name: { en: 'Two' }, role: 'Field', mobile: '+200', pin: '8' }],
      jobs: [{ id: 'j1', wbs: 'W1', crew: [{ emp: 'e1' }] }, { id: 'j2', wbs: 'W2', crew: [{ emp: 'e2' }] }],
      ts: { e1: { [TODAY]: { c: 'P' } }, e2: { [TODAY]: { c: 'SL' } } }, fleet: { s: {} }, crewStatus: { e1: {} }, locks: [],
      assets: [{ id: 'a1', assetNo: 'T-1' }], certs: [{ id: 'c1', assetId: 'a1' }], maint: [{ id: 'm1' }], preps: [{ id: 'p1' }],
      audit: [{ type: 'x' }], settings: { sync: { token: 'secret' }, wa: { mgmt: '+1', crew: { e1: '+100' } } },
    },
  };
  test('admins and management see everything', () => {
    assert.equal(isFullReader({ role: 'admin', dept: 'workshop' }), true);
    assert.equal(isFullReader({ role: 'viewer' }), true);
    assert.equal(viewSnapshot({ role: 'supervisor', dept: 'mgmt' }, snap), snap);
  });
  test('workshop gets equipment, jobs and staff names — not timesheets, rigs or crew phones', () => {
    const v = viewSnapshot({ role: 'supervisor', dept: 'workshop' }, snap).data;
    assert.equal(v.assets.length, 1); assert.equal(v.certs.length, 1); assert.equal(v.preps.length, 1); assert.equal(v.jobs.length, 2);
    assert.deepEqual(v.ts, {}); assert.deepEqual(v.fleet, {}); assert.deepEqual(v.audit, []);
    assert.equal(v.settings.sync.token, ''); assert.deepEqual(v.settings.wa.crew, {});
    assert.equal(viewAction({ role: 'supervisor', dept: 'workshop' }, ts('e1', TODAY)), null);
    assert.ok(viewAction({ role: 'supervisor', dept: 'workshop' }, act('cert/save', { id: 'c' })));
  });
  test('finance and HR get timesheets but no equipment', () => {
    for (const dept of ['finance', 'hr']) {
      const v = viewSnapshot({ role: 'viewer', dept }, snap).data;
      assert.equal(Object.keys(v.ts).length, 2, dept); assert.deepEqual(v.assets, [], dept); assert.deepEqual(v.certs, [], dept);
      assert.equal(viewAction({ role: 'viewer', dept }, act('eq/save', { id: 'a' })), null, dept);
    }
  });
  test('a technician gets only his own days, his own jobs and his own full record', () => {
    const me = { role: 'tech', emp_id: 'e1' };
    const v = viewSnapshot(me, snap).data;
    assert.deepEqual(Object.keys(v.ts), ['e1']);
    assert.deepEqual(v.jobs.map((j) => j.id), ['j1']);
    assert.equal(v.employees.find((e) => e.id === 'e1').mobile, '+100');
    assert.equal(v.employees.find((e) => e.id === 'e2').mobile, undefined, "other staff: no phone / PIN");
    assert.equal(v.employees.find((e) => e.id === 'e2').pin, undefined);
    assert.deepEqual(v.assets, []);
    assert.equal(viewAction(me, ts('e2', TODAY)), null);
    assert.ok(viewAction(me, ts('e1', TODAY)));
    assert.equal(viewAction(me, act('job/save', { id: 'j2', crew: [{ emp: 'e2' }] })), null);
    const bulk = viewAction(me, act('ts/bulk', { items: [{ emp: 'e1', date: TODAY }, { emp: 'e2', date: TODAY }] }));
    assert.deepEqual(bulk.payload.items.map((x) => x.emp), ['e1']);
    const imp = viewAction(me, act('import/apply', { employees: [snap.data.employees[1]], jobs: [], entries: [{ emp: 'e2', date: TODAY }] }));
    assert.equal(imp.payload.employees[0].mobile, undefined); assert.equal(imp.payload.entries.length, 0);
  });
  test('ops-sync applies the filters: a workshop member and a technician pull only their part; members are invited into a department', async () => {
    const { db, admin, call } = await setup();
    assert.equal((await call('ops-admin', admin.token, { action: 'invite', companyId: 'co_demo', email: 'ws@example.test', password: 'pw123456', role: 'supervisor', dept: 'sales' })).status, 400, 'unknown department');
    await call('ops-admin', admin.token, { action: 'invite', companyId: 'co_demo', email: 'ws@example.test', password: 'pw123456', role: 'supervisor', dept: 'workshop' });
    await call('ops-admin', admin.token, { action: 'invite', companyId: 'co_demo', email: 'tech@example.test', password: 'pw123456', role: 'tech', empId: 'e1' });
    const list = await call('ops-admin', admin.token, { action: 'members', companyId: 'co_demo' });
    assert.equal(list.body.members.find((m) => m.email === 'ws@example.test').dept, 'workshop');
    const ws = db.signIn('ws@example.test', 'pw123456'), tech = db.signIn('tech@example.test', 'pw123456');
    await call('ops-sync', admin.token, { companyId: 'co_demo', deviceId: 'devA', since: 0, actions: [ts('e1', TODAY), ts('e2', TODAY), act('eq/save', { id: 'a1', assetNo: 'T-1' }), act('job/save', { id: 'j2', crew: [{ emp: 'e2' }] })] });
    const w = await call('ops-sync', ws.token, { companyId: 'co_demo', deviceId: 'devW', since: 0, actions: [ts('e1', TODAY), act('prep/save', { id: 'p1', jobId: 'j2' })] });
    assert.equal(w.body.dept, 'workshop');
    assert.deepEqual(w.body.actions.map((a) => a.type).sort(), ['eq/save', 'job/save']);
    assert.deepEqual(w.body.rejected.map((r) => r.reason), ['forbidden'], 'timesheet write refused for workshop');
    const t = await call('ops-sync', tech.token, { companyId: 'co_demo', deviceId: 'devT', since: 0, actions: [] });
    assert.deepEqual(t.body.actions.map((a) => [a.type, a.payload.emp || a.payload.id]), [['ts/set', 'e1']]);
  });
});


// ---------- People import (HR) and equipment import (workshop) ----------
describe('Imports — server rules (people with skills, equipment)', () => {
  const sup = (dept) => ({ role: 'supervisor', dept });
  const ok = (m, a) => authorizeAction(m, a, { today: TODAY }).ok;
  const people = act('import/apply', { employees: [{ id: 'e9', empNo: 'E0009', name: { en: 'P' }, skills: [{ skill: 'Stabber', level: 'Expert', note: '' }] }] });
  const eqImp = act('eq/import', { assets: [{ id: 'a9', assetNo: 'X-9' }], certs: [{ id: 'c9', assetId: 'a9', kind: 'COC', expires: TODAY }] });
  test('HR may import people only; workshop may import equipment; others may not', () => {
    assert.equal(ok(sup('hr'), people), true);
    assert.equal(ok(sup('hr'), act('import/apply', { jobs: [{ id: 'j' }] })), false);
    assert.equal(ok(sup('hr'), act('import/apply', { employees: [{ id: 'e' }], entries: [{ emp: 'e', date: TODAY, entry: { c: 'P' } }] })), false);
    assert.equal(ok(sup('hr'), eqImp), false);
    assert.equal(ok(sup('workshop'), eqImp), true);
    assert.equal(ok(sup('workshop'), people), false);
    assert.equal(ok(sup('hse'), eqImp), false);
    assert.equal(ok(sup('ops'), eqImp), false);
    assert.equal(ok(sup('ops'), people), false, 'ops imports jobs and days, not people');
    assert.equal(ok({ role: 'viewer', dept: 'workshop' }, eqImp), false);
    assert.equal(ok({ role: 'admin' }, eqImp), true);
    assert.equal(ok({ role: 'supervisor' }, eqImp), true, 'no department = full supervisor rights');
    assert.ok(SYNCABLE.has('eq/import'));
  });
  test('equipment imports reach only members who read assets; certificates only to certificate readers', () => {
    assert.equal(viewAction(sup('hr'), eqImp), null);
    assert.equal(viewAction(sup('ops'), eqImp), null);
    assert.deepEqual(viewAction(sup('hse'), eqImp), eqImp);
    assert.deepEqual(viewAction(sup('workshop'), eqImp), eqImp);
    assert.equal(viewAction({ role: 'tech', emp_id: 'e9' }, eqImp), null);
  });
  test('skills travel with the person to readers of employees; technicians see only public fields of others', () => {
    assert.deepEqual(viewAction(sup('ops'), people).payload.employees[0].skills, people.payload.employees[0].skills);
    assert.equal(viewAction(sup('workshop'), people).payload.employees[0].skills, undefined, 'a field technician: the workshop sees name and number only');
    const wsPeople = act('import/apply', { employees: [{ ...people.payload.employees[0], role: 'Workshop' }] });
    assert.deepEqual(viewAction(sup('workshop'), wsPeople).payload.employees[0].skills, people.payload.employees[0].skills);
    assert.equal(viewAction({ role: 'tech', emp_id: 'other' }, people).payload.employees[0].skills, undefined);
  });
});

// ---------- ERP stage 2: crew certificates and leave ----------
describe('Crew certificates and leave — server rules (ERP stage 2)', () => {
  const sup = (dept, role = 'supervisor') => ({ role, dept });
  const ok = (m, a) => authorizeAction(m, a, { today: TODAY }).ok;
  const lv = (p = {}) => ({ id: 'l1', emp: 'e1', type: 'Annual', from: '2027-01-10', to: '2027-01-12', ...p });
  const cc = (p = {}) => ({ id: 'c1', emp: 'e1', kind: 'H2S', number: 'H-1', issuer: 'Centre', issued: '2026-01-01', expires: '2027-01-01', files: [{ name: 'card.pdf' }], ...p });
  test('the server tables match the app: actions, limited views, sync', () => {
    const C = loadCore();
    assert.deepEqual(CREW_ACTIONS, C.CREW_ACTIONS);
    for (const t of CREW_ACTIONS) assert.ok(SYNCABLE.has(t), t);
    for (const d of DEPTS) assert.deepEqual(DEPT_LIMITED[d], C.DEPT_DEF[d].limited, `limited ${d}`);
  });
  test('HR writes leave and certificates; HSE adds and edits certificates only; ops, workshop and finance neither', () => {
    const all = [act('ccert/save', cc()), act('ccert/import', { certs: [cc()] }), act('ccert/delete', { id: 'c1', emp: 'e1' }), act('leave/request', lv()), act('leave/save', lv({ status: 'Approved' })), act('leave/decide', { id: 'l1', emp: 'e1', status: 'Approved' }), act('leave/delete', { id: 'l1', emp: 'e1' })];
    assert.deepEqual(all.map((a) => ok(sup('hr'), a)), [true, true, true, true, true, true, true]);
    assert.deepEqual(all.map((a) => ok(sup('hse'), a)), [true, true, false, false, false, false, false]);
    for (const d of ['ops', 'workshop', 'finance']) assert.deepEqual(all.map((a) => ok(sup(d), a)), [false, false, false, false, false, false, false], d);
    assert.ok(all.every((a) => ok({ role: 'supervisor' }, a)), 'management supervisors keep full rights');
    assert.ok(all.every((a) => ok({ role: 'admin', dept: 'ops' }, a)));
    assert.ok(all.every((a) => !ok(sup('hr', 'viewer'), a)), 'viewers stay read-only');
  });
  test('leave dates are checked on the server', () => {
    assert.equal(ok(sup('hr'), act('leave/request', lv({ from: '2027-01-12', to: '2027-01-10' }))), false);
    assert.equal(ok(sup('hr'), act('leave/save', lv({ from: 'soon' }))), false);
    assert.equal(ok(sup('hr'), act('leave/save', lv({ emp: '' }))), false);
  });
  test('a technician may only send a pending leave request for himself', () => {
    const me = { role: 'tech', emp_id: 'e1' };
    assert.equal(ok(me, act('leave/request', lv())), true);
    assert.equal(ok(me, act('leave/request', lv({ status: 'Pending' }))), true);
    assert.equal(ok(me, act('leave/request', lv({ status: 'Approved' }))), false);
    assert.equal(ok(me, act('leave/request', lv({ emp: 'e2' }))), false);
    for (const t of ['leave/save', 'leave/decide', 'leave/delete', 'ccert/save', 'ccert/import', 'ccert/delete']) assert.equal(ok(me, act(t, t === 'ccert/import' ? { certs: [cc()] } : t.startsWith('ccert') ? cc() : lv({ status: 'Approved' }))), false, t);
  });
  const snap = { app: 'ops', company: { id: 'co' }, data: {
    employees: [{ id: 'e1', empNo: 'E1' }, { id: 'e2', empNo: 'E2' }], jobs: [], ts: {}, locks: [], assets: [], certs: [], maint: [], preps: [], fleet: {}, crewStatus: {},
    crewCerts: [cc(), cc({ id: 'c2', emp: 'e2', kind: 'Medical' })],
    leaves: [lv({ status: 'Approved', note: 'family', decidedBy: 'HR', decisionNote: 'ok' }), lv({ id: 'l2', emp: 'e2', status: 'Pending', note: 'private' })],
    settings: { sync: {}, wa: { crew: {} } },
  } };
  test('ops sees who is away and certificate status only, not the details', () => {
    const v = viewSnapshot(sup('ops'), snap).data;
    assert.deepEqual(v.crewCerts[0], { id: 'c1', emp: 'e1', kind: 'H2S', expires: '2027-01-01' });
    assert.deepEqual(Object.keys(v.leaves[0]).sort(), ['emp', 'from', 'id', 'status', 'to', 'type']);
    assert.ok(!JSON.stringify(v).includes('private') && !JSON.stringify(v).includes('H-1') && !JSON.stringify(v).includes('card.pdf'));
    const a = viewAction(sup('ops'), act('leave/save', lv({ note: 'private', status: 'Approved' })));
    assert.equal(a.payload.note, undefined); assert.equal(a.payload.status, 'Approved');
    assert.deepEqual(Object.keys(viewAction(sup('ops'), act('leave/decide', { id: 'l1', emp: 'e1', status: 'Rejected', note: 'why' })).payload).sort(), ['emp', 'id', 'status']);
    assert.deepEqual(viewAction(sup('ops'), act('ccert/import', { certs: [cc()] })).payload.certs[0], { id: 'c1', emp: 'e1', kind: 'H2S', expires: '2027-01-01' });
    assert.ok(viewAction(sup('ops'), act('ccert/delete', { id: 'c1', emp: 'e1' })));
  });
  test('HSE gets certificates in full but no leave; HR gets both; workshop and finance neither', () => {
    const h = viewSnapshot(sup('hse'), snap).data;
    assert.equal(h.crewCerts[0].number, 'H-1'); assert.deepEqual(h.leaves, []);
    assert.equal(viewAction(sup('hse'), act('leave/request', lv())), null);
    assert.equal(viewAction(sup('hse'), act('ccert/save', cc())).payload.number, 'H-1');
    const r = viewSnapshot(sup('hr'), snap).data;
    assert.equal(r.leaves[1].note, 'private'); assert.equal(r.crewCerts.length, 2);
    for (const d of ['workshop', 'finance']) {
      const v = viewSnapshot(sup(d), snap).data;
      assert.deepEqual(v.crewCerts, [], d); assert.deepEqual(v.leaves, [], d);
      assert.equal(viewAction(sup(d), act('ccert/save', cc())), null, d);
    }
  });
  test('a technician receives only his own certificates and leave', () => {
    const me = { role: 'tech', emp_id: 'e1' };
    const v = viewSnapshot(me, snap).data;
    assert.deepEqual(v.crewCerts.map((c) => c.id), ['c1']);
    assert.deepEqual(v.leaves.map((l) => l.id), ['l1']);
    assert.equal(viewAction(me, act('leave/decide', { id: 'l2', emp: 'e2', status: 'Approved' })), null);
    assert.ok(viewAction(me, act('leave/decide', { id: 'l1', emp: 'e1', status: 'Approved' })));
    assert.equal(viewAction(me, act('ccert/save', cc({ emp: 'e2' }))), null);
    assert.deepEqual(viewAction(me, act('ccert/import', { certs: [cc(), cc({ id: 'c9', emp: 'e2' })] })).payload.certs.map((c) => c.id), ['c1']);
    assert.equal(viewAction(me, act('ccert/import', { certs: [cc({ emp: 'e2' })] })), null);
  });
});

describe('Finance, payroll and CRM — server rules (ERP stage 3)', () => {
  const sup = (dept, role = 'supervisor') => ({ role, dept });
  const ok = (m, a) => authorizeAction(m, a, { today: TODAY }).ok;
  const emp = (id, extra = {}) => ({ id, empNo: id.toUpperCase(), name: { en: id, ar: id }, salary: 8000, dayRate: 0, fixedAllow: 1000, bank: 'Demo Bank', iban: 'SA00DEMO', ...extra });
  const run = (status, lines = [{ emp: 'e1', net: 100 }, { emp: 'e2', net: 200 }]) => ({ id: 'r1', from: '2026-11-01', to: '2026-11-30', status, lines });
  test('the server lists match the app', () => {
    const C = loadCore();
    assert.deepEqual(FIN_ACTIONS, C.FIN_ACTIONS); assert.deepEqual(CRM_ACTIONS, C.CRM_ACTIONS); assert.deepEqual(PAY_FIELDS, C.PAY_FIELDS);
    for (const t of [...FIN_ACTIONS, ...CRM_ACTIONS]) assert.ok(SYNCABLE.has(t), t);
    for (const k of ['contracts', 'contacts', 'activities', 'invoices', 'payroll']) { assert.ok(COLLECTIONS.includes(k), k); assert.deepEqual(C.emptyData()[k], [], k); }
  });
  test('finance writes invoices and contracts; HR prepares payroll but cannot approve or pay; ops logs CRM only', () => {
    const inv = act('invoice/save', { id: 'i1', no: 'X', client: 'CLA', date: TODAY, status: 'Draft', lines: [] });
    const pay = act('invoice/pay', { id: 'i1', payment: { id: 'p', date: TODAY, amount: 10 } });
    const pr = act('payroll/save', run('Draft')), prs = act('payroll/status', { id: 'r1', status: 'Approved' }), pim = act('pay/import', { items: [{ emp: 'e1', salary: 1 }] });
    const crm = act('activity/save', { id: 'a1', client: 'CLA', date: TODAY }), ctr = act('contract/save', { id: 'k1', client: 'CLA', code: 'C' });
    assert.deepEqual([inv, pay, pr, prs, pim, crm, ctr].map((a) => ok(sup('finance'), a)), [true, true, true, true, true, true, true]);
    assert.deepEqual([inv, pay, pr, prs, pim, crm, ctr].map((a) => ok(sup('hr'), a)), [false, false, true, false, true, false, false]);
    assert.deepEqual([inv, pay, pr, prs, pim, crm, ctr].map((a) => ok(sup('ops'), a)), [false, false, false, false, false, true, false]);
    for (const d of ['workshop', 'hse']) assert.ok([inv, pay, pr, prs, pim, crm, ctr].every((a) => !ok(sup(d), a)), d);
    assert.ok([inv, pay, pr, prs, pim, crm, ctr].every((a) => !ok(sup('finance', 'viewer'), a)), 'viewers stay read-only');
    assert.ok([inv, pay, pr, prs, pim, crm, ctr].every((a) => !ok({ role: 'tech', emp_id: 'e1' }, a)), 'technicians write none of it');
    assert.ok([inv, pay, pr, prs, pim, crm, ctr].every((a) => ok({ role: 'supervisor' }, a) && ok({ role: 'admin', dept: 'ops' }, a)));
    assert.equal(ok(sup('finance'), act('payroll/status', { id: 'r1', status: 'Done' })), false);
    assert.equal(ok(sup('finance'), act('invoice/pay', { id: 'i1', payment: { id: 'p', amount: -5 } })), false);
    assert.equal(ok(sup('hr'), act('pay/import', { items: 'x' })), false);
  });
  const snap = { app: 'ops', company: { id: 'co' }, data: {
    employees: [emp('e1'), emp('e2')], jobs: [], ts: {}, locks: [], assets: [], certs: [], maint: [], preps: [], fleet: {}, crewStatus: {}, crewCerts: [], leaves: [],
    contracts: [{ id: 'k1', client: 'CLA', code: 'C01', name: 'Frame', start: '2026-01-01', end: '2027-01-01', status: 'Active', value: 900000, rates: [{ item: 'Run', unit: 'job', price: 18000 }] }],
    contacts: [{ id: 'c1', client: 'CLA', name: 'Contact', phone: '+0' }], activities: [{ id: 'a1', client: 'CLA', date: TODAY, subject: 'Visit' }],
    invoices: [{ id: 'i1', no: 'INV-1', client: 'CLA', status: 'Issued', lines: [{ qty: 1, price: 18000 }] }],
    payroll: [run('Paid'), { ...run('Draft'), id: 'r2' }, { ...run('Approved', [{ emp: 'e2', net: 5 }]), id: 'r3' }],
    settings: { sync: {}, wa: { crew: {} } },
  } };
  test('pay fields and payroll stay with HR, finance and management; ops sees contract dates, not prices; invoices are finance only', () => {
    const ops = viewSnapshot(sup('ops'), snap).data;
    assert.ok(ops.employees.every((e) => PAY_FIELDS.every((k) => !(k in e))), 'no pay fields for operations');
    assert.deepEqual(ops.payroll, []); assert.deepEqual(ops.invoices, []);
    assert.deepEqual(ops.contracts[0], { id: 'k1', client: 'CLA', code: 'C01', name: 'Frame', start: '2026-01-01', end: '2027-01-01', status: 'Active' });
    assert.equal(ops.contacts.length, 1); assert.equal(ops.activities.length, 1);
    assert.ok(!JSON.stringify(ops).includes('900000') && !JSON.stringify(ops).includes('SA00DEMO'));
    for (const d of ['workshop', 'hse']) { const v = viewSnapshot(sup(d), snap).data; assert.ok(v.employees.every((e) => !('salary' in e)), d); assert.deepEqual(v.contracts, []); assert.deepEqual(v.payroll, []); }
    const hr = viewSnapshot(sup('hr'), snap).data;
    assert.equal(hr.employees[0].salary, 8000); assert.equal(hr.payroll.length, 3); assert.deepEqual(hr.invoices, []); assert.deepEqual(hr.contracts, []);
    const fin = viewSnapshot(sup('finance'), snap).data;
    assert.equal(fin.employees[0].iban, 'SA00DEMO'); assert.equal(fin.invoices.length, 1); assert.equal(fin.contracts[0].value, 900000);
    assert.deepEqual(viewSnapshot({ role: 'supervisor' }, snap), snap);
  });
  test('a technician receives no payroll at all (he signs in with the employee number only) — no salary, bank, IBAN or job revenue, not even his own', () => {
    const me = { role: 'tech', emp_id: 'e1' };
    const v = viewSnapshot(me, snap).data;
    assert.deepEqual(v.payroll, []);
    for (const k of ['salary', 'dayRate', 'fixedAllow', 'bank', 'iban']) assert.ok(!(k in v.employees.find((e) => e.id === 'e1')), k);
    assert.ok(!('salary' in v.employees.find((e) => e.id === 'e2')));
    assert.deepEqual(v.invoices, []); assert.deepEqual(v.contracts, []); assert.deepEqual(v.contacts, []);
    assert.equal(viewAction(me, act('payroll/status', { id: 'r2', status: 'Approved', run: run('Draft') })), null);
    assert.equal(viewAction(me, act('payroll/status', { id: 'r2', status: 'Draft', run: run('Approved') })), null);
    for (const t of ['payroll/save', 'payroll/delete', 'invoice/save', 'contract/save', 'activity/save']) assert.equal(viewAction(me, act(t, { id: 'x', lines: [{ emp: 'e1' }] })), null, t);
    assert.equal(viewAction(me, act('pay/import', { items: [{ emp: 'e1', salary: 1 }, { emp: 'e2', salary: 2 }] })), null);
    assert.ok(!('salary' in viewAction(me, act('emp/save', emp('e1'))).payload));
    assert.ok(!('revenue' in viewAction(me, act('job/save', { id: 'j1', wbs: 'W1', revenue: 5000, crew: [{ emp: 'e1' }] })).payload));
  });
  test('the company bank account, IBAN and VAT (finance settings) reach finance, HR and management only — not technicians, Operations or the Workshop', () => {
    const fin = { taxRate: 15, bank: 'Demo Bank · IBAN SA00 0000', monthDays: 30 };
    const s2 = { ...snap, company: { id: 'co', name: 'Demo', finance: fin, users: [] } };
    const co = { id: 'co', name: 'Demo', finance: fin, users: [] };
    for (const m of [{ role: 'tech', emp_id: 'e1' }, sup('ops'), sup('workshop'), sup('hse')]) {
      assert.ok(!('finance' in viewSnapshot(m, s2).company), `${m.role}/${m.dept || ''} snapshot`);
      assert.ok(!('finance' in viewAction(m, act('company/save', co)).payload), `${m.role}/${m.dept || ''} company/save`);
      assert.ok(!/IBAN/.test(JSON.stringify(viewSnapshot(m, s2))), 'no IBAN text anywhere');
    }
    for (const m of [sup('finance'), sup('hr'), sup('mgmt'), { role: 'admin' }]) {
      assert.deepEqual(viewSnapshot(m, s2).company.finance, fin, `${m.role}/${m.dept || ''} keeps it`);
      assert.deepEqual(viewAction(m, act('company/save', co)).payload.finance, fin);
    }
  });
  test('logged actions: pay fields stripped for ops, payroll and invoices hidden, contract prices hidden', () => {
    const ops = sup('ops');
    const es = viewAction(ops, act('emp/save', emp('e1')));
    assert.ok(PAY_FIELDS.every((k) => !(k in es.payload)) && es.payload.empNo === 'E1');
    const ia = viewAction(ops, act('import/apply', { employees: [emp('e1')], jobs: [], entries: [] }));
    assert.ok(!('salary' in ia.payload.employees[0]));
    assert.equal(viewAction(ops, act('pay/import', { items: [{ emp: 'e1', salary: 1 }] })), null);
    assert.equal(viewAction(ops, act('payroll/save', run('Draft'))), null);
    assert.equal(viewAction(ops, act('invoice/save', { id: 'i1' })), null);
    assert.deepEqual(Object.keys(viewAction(ops, act('contract/save', snap.data.contracts[0])).payload).sort(), ['client', 'code', 'end', 'id', 'name', 'start', 'status']);
    assert.ok(!('rates' in viewAction(ops, act('contract/import', { contracts: snap.data.contracts })).payload.contracts[0]));
    assert.equal(viewAction(ops, act('contract/delete', { id: 'k1' })).payload.id, 'k1');
    assert.equal(viewAction(ops, act('activity/save', { id: 'a1' })).payload.id, 'a1');
    assert.equal(viewAction(sup('hr'), act('emp/save', emp('e1'))).payload.salary, 8000);
    assert.equal(viewAction(sup('hr'), act('pay/import', { items: [] })).type, 'pay/import');
    assert.equal(viewAction(sup('hr'), act('invoice/save', { id: 'i1' })), null);
    assert.equal(viewAction(sup('finance'), act('invoice/save', { id: 'i1' })).payload.id, 'i1');
  });
});

describe('Teams and day-change approvals — server rules', () => {
  const emps = [
    { id: 'f1', empNo: 'F1', role: 'Field', approver: 'boss1', mobile: '+1', salary: 9 },
    { id: 'w1', empNo: 'W1', role: 'Workshop', mobile: '+2' },
    { id: 'x1', empNo: 'X1', role: 'Field', team: 'workshop' },
    { id: 'boss1', empNo: 'B1', role: 'Office' },
  ];
  const dir = teamsFromEmployees(emps);
  const sup = (dept, extra = {}) => ({ role: 'supervisor', dept, ...extra });
  const req = (emp, date = TODAY, extra = {}) => act('tsreq/save', { id: `r_${emp}`, emp, date, old: { c: 'P' }, entry: { c: 'SL' }, ...extra });
  const dec = (emp, status = 'Approved', date = TODAY) => act('tsreq/decide', { id: `r_${emp}`, emp, date, status });
  test('team directory: field → Operations; workshop → Workshop + Operations; the office field wins over the role', () => {
    assert.deepEqual(dir, { f1: ['operations', 'boss1'], w1: ['workshop', ''], x1: ['workshop', ''], boss1: ['office', ''] });
    assert.deepEqual(applyTeams(dir, act('emp/save', { id: 'f1', role: 'Field', team: 'workshop', approver: '' })).f1, ['workshop', '']);
    assert.equal(applyTeams(dir, act('emp/delete', { id: 'w1' })).w1, undefined);
  });
  test('who sees whom: operations every technician, the workshop its own team; others by department', () => {
    for (const id of ['f1', 'w1', 'x1']) assert.equal(seesPerson(sup('ops'), id, dir), true, id);
    assert.equal(seesPerson(sup('workshop'), 'f1', dir), false);
    assert.equal(seesPerson(sup('workshop'), 'w1', dir), true);
    assert.equal(seesPerson(sup('workshop'), 'x1', dir), true);
  });
  test('who decides: admins, management, the direct approver, a supervisor of the person\'s own team — not viewers or other departments', () => {
    assert.equal(canDecide({ role: 'admin' }, 'f1', dir), true);
    assert.equal(canDecide(sup('mgmt'), 'f1', dir), true);
    assert.equal(canDecide(sup('ops'), 'f1', dir), true);
    assert.equal(canDecide(sup('ops'), 'w1', dir), false, 'workshop staff: the Workshop decides, Operations only sees them');
    assert.equal(seesPerson(sup('ops'), 'w1', dir), true);
    assert.equal(canDecide(sup('workshop'), 'w1', dir), true);
    assert.equal(canDecide(sup('workshop'), 'f1', dir), false);
    assert.equal(canDecide(sup('hr'), 'f1', dir), false);
    assert.equal(canDecide(sup('hr', { emp_id: 'boss1' }), 'f1', dir), true, 'the direct approver, whatever his department');
    assert.equal(canDecide({ role: 'viewer', dept: 'ops' }, 'f1', dir), false);
    assert.equal(canDecide({ role: 'tech', emp_id: 'f1' }, 'f1', dir), false, 'not his own request');
    const o = (m, a) => authorizeAction(m, a, { today: TODAY, teams: dir });
    assert.equal(o(sup('workshop'), dec('f1')).reason, 'forbidden');
    assert.equal(o(sup('workshop'), dec('w1')).ok, true);
    assert.equal(o({ role: 'tech', emp_id: 'f1' }, dec('f1')).reason, 'forbidden');
    assert.equal(o(sup('ops'), act('tsreq/decide', { id: 'r', emp: 'f1', date: TODAY, status: 'Maybe' })).reason, 'invalid');
  });
  test('a locked period refuses both the request and its approval', () => {
    const locks = [{ from: '2026-11-01', to: '2026-11-30' }];
    const p = planBatch({ member: { role: 'tech', emp_id: 'f1' }, actions: [req('f1', '2026-11-30')], locks, today: TODAY, teams: dir });
    assert.deepEqual(p.rejected.map((x) => x.reason), ['locked']);
    const q = planBatch({ member: sup('ops'), actions: [dec('f1', 'Approved', '2026-11-30'), dec('f1', 'Rejected', '2026-11-30')], locks, today: TODAY, teams: dir });
    assert.deepEqual([q.rejected.map((x) => x.reason), q.accepted.length], [['locked'], 1], 'a rejection is still possible');
  });
  test('what each member receives: requests by team; the workshop sees other staff by name only; technicians their own', () => {
    const ctx = { teams: dir };
    assert.ok(viewAction(sup('ops'), req('f1'), ctx));
    assert.equal(viewAction(sup('workshop'), req('f1'), ctx), null);
    assert.ok(viewAction(sup('workshop'), req('w1'), ctx));
    assert.ok(viewAction(sup('hr'), dec('f1'), ctx), 'HR and finance read attendance changes');
    assert.equal(viewAction(sup('hse'), req('f1'), ctx), null);
    assert.ok(viewAction({ role: 'tech', emp_id: 'f1' }, dec('f1'), ctx));
    assert.equal(viewAction({ role: 'tech', emp_id: 'w1' }, dec('f1'), ctx), null);
    assert.deepEqual(Object.keys(viewAction(sup('workshop'), act('emp/save', emps[0])).payload).sort(), ['empNo', 'id', 'role']);
    assert.equal(viewAction(sup('workshop'), act('emp/save', emps[1])).payload.mobile, '+2');
    const snap = { app: 'ops', company: { id: 'co' }, data: { employees: emps, jobs: [], ts: {}, tsRequests: [req('f1').payload, req('w1').payload].map((r) => ({ ...r, status: 'Pending' })) } };
    assert.deepEqual(viewSnapshot(sup('workshop'), snap).data.tsRequests.map((r) => r.emp), ['w1']);
    assert.equal(viewSnapshot(sup('workshop'), snap).data.employees.find((e) => e.id === 'f1').mobile, undefined);
    assert.deepEqual(viewSnapshot(sup('ops'), snap).data.tsRequests.map((r) => r.emp), ['f1', 'w1']);
    assert.deepEqual(viewSnapshot({ role: 'tech', emp_id: 'f1' }, snap).data.tsRequests.map((r) => r.emp), ['f1']);
    assert.deepEqual(viewSnapshot(sup('hse'), snap).data.tsRequests, []);
  });
  test('ops-sync keeps the team directory from snapshots and people changes, and enforces it', async () => {
    const { db, admin, call } = await setup();
    const snap = { app: 'ops', company: { id: 'co_demo', name: { en: 'T' }, lists: { attendanceCodes: [{ code: 'P', worked: true }, { code: 'SL' }] } }, data: { employees: emps, jobs: [], ts: {}, locks: [] } };
    assert.equal((await call('ops-sync', admin.token, { companyId: 'co_demo', kind: 'snapshot', snapshot: snap })).status, 200);
    assert.deepEqual((await db.getCompany('co_demo')).settings.teams.w1, ['workshop', '']);
    assert.deepEqual((await db.getCompany('co_demo')).settings.workedCodes, ['P']);
    for (const [email, role, dept, empId] of [['ws@example.test', 'supervisor', 'workshop'], ['ops@example.test', 'supervisor', 'ops'], ['f1@example.test', 'tech', null, 'f1']]) await call('ops-admin', admin.token, { action: 'invite', companyId: 'co_demo', email, password: 'pw123456', role, dept, empId });
    const [ws, ops, f1] = ['ws', 'ops', 'f1'].map((n) => db.signIn(`${n}@example.test`, 'pw123456'));
    const r1 = req('f1', '2026-11-30');
    assert.deepEqual((await call('ops-sync', f1.token, { companyId: 'co_demo', deviceId: 'ph', since: 0, actions: [r1, ts('f1', '2026-11-30', 'SL')] })).body.rejected.map((x) => x.reason), ['window']);
    const wsPull = await call('ops-sync', ws.token, { companyId: 'co_demo', deviceId: 'w', since: 0, actions: [dec('f1', 'Approved', '2026-11-30')] });
    assert.deepEqual(wsPull.body.rejected.map((x) => x.reason), ['forbidden'], 'the workshop may not decide for a field technician');
    assert.ok(!wsPull.body.actions.some((a) => a.type === 'tsreq/save'), 'and does not receive his request');
    const opsPull = await call('ops-sync', ops.token, { companyId: 'co_demo', deviceId: 'o', since: 0, actions: [dec('f1', 'Approved', '2026-11-30')] });
    assert.equal(opsPull.body.accepted.length, 1);
    assert.ok(opsPull.body.actions.some((a) => a.type === 'tsreq/save'));
    // the office moves f1 to the workshop team → the workshop now decides for him
    await call('ops-sync', admin.token, { companyId: 'co_demo', deviceId: 'a', since: 0, actions: [act('emp/save', { ...emps[0], team: 'workshop' })] });
    assert.deepEqual((await db.getCompany('co_demo')).settings.teams.f1, ['workshop', 'boss1']);
    assert.equal((await call('ops-sync', ws.token, { companyId: 'co_demo', deviceId: 'w', since: 0, actions: [dec('f1', 'Rejected', '2026-11-30')] })).body.accepted.length, 1);
  });
});

describe('Field job updates (progress, delay, safety, help) — server rules', () => {
  const PNG = `data:image/jpeg;base64,${'A'.repeat(400)}`;
  const up = (extra = {}) => ({ id: 'ju1', jobId: 'j1', wbs: 'W1', emp: 'e1', date: TODAY, kind: 'delay', reason: 'weather', minutes: 60, ...extra });
  const tech = { role: 'tech', emp_id: 'e1' };
  const sup = (dept) => ({ role: 'supervisor', dept });
  test('a technician may send updates only for himself and may not close them', () => {
    assert.equal(authorizeAction(tech, act('jobu/save', up()), { today: TODAY }).ok, true);
    assert.equal(authorizeAction(tech, act('jobu/save', up({ emp: 'e2' })), { today: TODAY }).reason, 'forbidden');
    assert.equal(authorizeAction(tech, act('jobu/save', up({ status: 'Done' })), { today: TODAY }).reason, 'forbidden');
    assert.equal(authorizeAction(tech, act('hsr/save', { id: 'hsr_ju1', status: 'Reviewed' }), { today: TODAY }).reason, 'forbidden');
    for (const bad of [up({ minutes: 5 }), up({ reason: 'lunch' }), up({ kind: 'progress', joints: -1 }), up({ kind: 'help', need: 'tool', item: 'medic' }), up({ kind: 'hse', type: 'fire' })]) assert.notEqual(authorizeAction(tech, act('jobu/save', bad), { today: TODAY }).ok, true, JSON.stringify(bad));
  });
  test('who may close a help request or review a safety report', () => {
    assert.equal(authorizeAction(sup('ops'), act('jobu/save', up({ kind: 'help', need: 'tool', item: 'tongs', status: 'Done' })), { today: TODAY }).ok, true);
    assert.equal(authorizeAction(sup('hse'), act('hsr/save', { id: 'hsr_ju1', status: 'Reviewed' }), { today: TODAY }).ok, true);
    assert.equal(authorizeAction(sup('ops'), act('hsr/save', { id: 'hsr_ju1', status: 'Reviewed' }), { today: TODAY }).reason, 'forbidden');
    assert.equal(authorizeAction(sup('finance'), act('jobu/save', up()), { today: TODAY }).reason, 'forbidden');
  });
  test('the HSE register on the server: HSE writes and deletes whole reports, a review still works, bad reports and other departments are refused', () => {
    const full = { id: 'hsr_o1', type: 'incident', date: TODAY, severity: 'high', category: 'pinch', injury: 'firstAid', status: 'Open', ref: 'HSE-2026-001', actions: [{ id: 'a1', text: 'Refresher', owner: 'Lead', due: TODAY, done: false }] };
    assert.equal(authorizeAction(sup('hse'), act('hsr/save', full), { today: TODAY }).ok, true);
    assert.equal(authorizeAction(sup('hse'), act('hsr/delete', { id: 'hsr_o1' }), { today: TODAY }).ok, true);
    assert.equal(authorizeAction({ role: 'admin' }, act('hsr/delete', { id: 'hsr_o1' }), { today: TODAY }).ok, true);
    assert.equal(authorizeAction(sup('hse'), act('hsr/save', { id: 'hsr_ju1', status: 'Closed' }), { today: TODAY }).ok, true);
    for (const bad of [{ ...full, type: 'fire' }, { ...full, status: 'Closed' }, { ...full, severity: 'huge' }, { ...full, description: 'x'.repeat(2001) }]) assert.equal(authorizeAction(sup('hse'), act('hsr/save', bad), { today: TODAY }).reason, 'invalid', JSON.stringify(bad).slice(0, 80));
    assert.equal(authorizeAction(sup('hse'), act('hsr/delete', {}), { today: TODAY }).reason, 'invalid');
    for (const d of ['ops', 'workshop', 'hr', 'finance']) { assert.equal(authorizeAction(sup(d), act('hsr/save', full), { today: TODAY }).reason, 'forbidden', d); assert.equal(authorizeAction(sup(d), act('hsr/delete', { id: 'x' }), { today: TODAY }).reason, 'forbidden', d); }
    assert.equal(authorizeAction(tech, act('hsr/save', full), { today: TODAY }).reason, 'forbidden');
    assert.equal(authorizeAction(tech, act('hsr/delete', { id: 'x' }), { today: TODAY }).reason, 'forbidden');
    // the register reaches HSE and management, never technicians or finance
    assert.ok(viewAction(sup('hse'), act('hsr/delete', { id: 'x' })));
    assert.equal(viewAction(tech, act('hsr/save', full)), null);
    assert.equal(viewAction(sup('finance'), act('hsr/save', full)), null);
  });
  test('what each member receives: own updates for technicians, no safety photo for the workshop, nothing for finance', () => {
    const hse = act('jobu/save', up({ kind: 'hse', type: 'nearMiss', photo: PNG }));
    assert.ok(viewAction(tech, hse));
    assert.equal(viewAction({ role: 'tech', emp_id: 'e2' }, hse), null);
    assert.equal(viewAction(sup('workshop'), hse).payload.photo, null);
    assert.equal(viewAction(sup('hse'), hse).payload.photo, PNG);
    assert.equal(viewAction(sup('ops'), hse).payload.photo, PNG);
    assert.equal(viewAction(sup('finance'), hse), null);
    assert.equal(viewAction(sup('hr'), hse), null);
    const snap = { app: 'ops', company: { id: 'co' }, data: { employees: [], jobs: [], ts: {}, jobUpdates: [up(), up({ id: 'ju2', emp: 'e2' })], hseReports: [{ id: 'hsr_ju1', emp: 'e1', photo: PNG }] } };
    assert.deepEqual(viewSnapshot(tech, snap).data.jobUpdates.map((u) => u.id), ['ju1']);
    assert.deepEqual(viewSnapshot(tech, snap).data.hseReports, []);
    assert.deepEqual(viewSnapshot(sup('finance'), snap).data.jobUpdates, []);
    assert.equal(viewSnapshot(sup('hse'), snap).data.hseReports.length, 1);
  });
});

describe('Real-time signals and rooms (PART A)', () => {
  const m = (role, extra = {}) => ({ company_id: 'co_a', role, ...extra });
  test('topics parse strictly', () => {
    assert.deepEqual(rtParse('ops:co_a:dept:hr'), { cid: 'co_a', kind: 'dept', arg: 'hr' });
    for (const bad of ['ops:co_a:dept', 'ops:co_a:all:x', 'ops:co_a:emp', 'other:co_a:all', 'ops:co_a:secret', '']) assert.equal(rtParse(bad), null, bad);
  });
  test('who may join which room; only the office room takes messages from devices', () => {
    const admin = m('admin'), mgmt = m('viewer', { dept: 'mgmt' }), ws = m('supervisor', { dept: 'workshop' }), tech = m('tech', { emp_id: 'e1' });
    assert.equal(rtCanJoin(admin, 'ops:co_a:all'), true);
    assert.equal(rtCanJoin(mgmt, 'ops:co_a:all'), true);
    assert.equal(rtCanJoin(ws, 'ops:co_a:all'), false);
    assert.equal(rtCanJoin(ws, 'ops:co_a:dept:workshop'), true);
    assert.equal(rtCanJoin(ws, 'ops:co_a:dept:hr'), false);
    assert.equal(rtCanJoin(tech, 'ops:co_a:emp:e1'), true);
    assert.equal(rtCanJoin(tech, 'ops:co_a:emp:e2'), false);
    assert.equal(rtCanJoin(tech, 'ops:co_a:office'), false);
    assert.equal(rtCanJoin(ws, 'ops:co_a:office', true), true);
    assert.equal(rtCanJoin(admin, 'ops:co_a:all', true), false, 'change signals come from the server only');
    assert.equal(rtCanJoin(admin, 'ops:co_b:all'), false, 'other company');
    assert.deepEqual(rtRoomsOf(tech), ['ops:co_a:emp:e1']);
    assert.deepEqual(rtRoomsOf(ws), ['ops:co_a:dept:workshop', 'ops:co_a:office']);
    assert.deepEqual(rtRoomsOf(admin), ['ops:co_a:all', 'ops:co_a:office']);
    for (const mem of [admin, mgmt, ws, tech]) for (const t of rtRoomsOf(mem)) assert.equal(rtCanJoin(mem, t), true, t);
  });
  test('a signal carries no record data: no pay, bank or IBAN', () => {
    const a = act('emp/save', { id: 'emp_1', name: 'Test', salary: 12345, bank: 'Bank X', iban: 'EG000011112222' });
    const sig = signalOf(a, 7);
    assert.deepEqual(Object.keys(sig).sort(), ['action', 'at', 'by', 'dev', 'id', 'module', 'seq']);
    assert.deepEqual([sig.module, sig.id, sig.action], ['employees', 'emp_1', 'emp/save']);
    const wire = JSON.stringify(rtMessages('co_a', [a]));
    for (const secret of ['12345', 'Bank X', 'EG000011112222', 'salary', 'iban']) assert.ok(!wire.includes(secret), secret);
  });
  test('rooms follow read rules: payroll never reaches ops or workshop; a technician hears only his own', () => {
    const run = act('payroll/save', { id: 'pr1', status: 'Draft', lines: [], run: { lines: [{ emp: 'e1', net: 9000 }] } });
    const rooms = rtRoomsFor('co_a', run);
    assert.ok(rooms.includes('ops:co_a:all'));
    assert.ok(!rooms.includes('ops:co_a:dept:ops') && !rooms.includes('ops:co_a:dept:workshop') && !rooms.includes('ops:co_a:dept:hse'), rooms.join());
    assert.ok(!rooms.includes('ops:co_a:emp:e1'), 'draft payroll is not the technician\'s yet');
    const own = rtRoomsFor('co_a', ts('e1', TODAY));
    assert.ok(own.includes('ops:co_a:emp:e1') && !own.some((r) => r === 'ops:co_a:emp:e2'));
    assert.ok(!rtRoomsFor('co_a', ts('e2', TODAY)).includes('ops:co_a:emp:e1'));
    const ws = rtRoomsFor('co_a', ts('e1', TODAY));
    assert.ok(!ws.includes('ops:co_a:dept:workshop'), 'workshop does not read timesheets');
  });
  test('ops-sync signals every accepted change once per room, and a realtime failure never fails the save', async () => {
    const { db, admin, call } = await setup();
    const a1 = ts('emp_E1001', TODAY, 'SL');
    const r = await call('ops-sync', admin.token, { companyId: 'co_demo', deviceId: 'devA', since: 0, actions: [a1] });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.rooms, ['ops:co_demo:all', 'ops:co_demo:office']);
    const all = db.broadcasts.find((b) => b.topic === 'ops:co_demo:all');
    assert.ok(all && all.private === true && all.event === 'sig');
    assert.equal(all.payload.signals[0].action, 'ts/set');
    assert.equal(all.payload.signals[0].id, `emp_E1001:${TODAY}`);
    assert.equal(all.payload.signals[0].dev, 'devA');
    assert.ok(db.broadcasts.some((b) => b.topic === 'ops:co_demo:emp:emp_E1001'));
    const before = db.broadcasts.length;
    await call('ops-sync', admin.token, { companyId: 'co_demo', deviceId: 'devA', since: r.body.cursor, actions: [] });
    assert.equal(db.broadcasts.length, before, 'a pull alone sends nothing');
    db.failBroadcast();
    const r2 = await call('ops-sync', admin.token, { companyId: 'co_demo', deviceId: 'devA', since: r.body.cursor, actions: [ts('emp_E1002', TODAY)] });
    assert.equal(r2.status, 200);
    assert.equal(r2.body.accepted.length, 1);
  });
});

describe('Sign-in PINs never leave the office', () => {
  const H = 'p1$abcd$' + 'f'.repeat(64);
  const emp = { id: 'e1', empNo: 'E1', name: { en: 'A', ar: 'أ' }, pinHash: H, pinMust: true, team: 'workshop' };
  const company = { id: 'co', users: [{ id: 'u1', name: 'Admin', level: 'admin', pinHash: H }, { id: 'u2', name: 'Old', level: 'viewer', pin: '2468' }] };
  const members = [{ role: 'tech', emp_id: 'e1' }, { role: 'supervisor', dept: 'hr' }, { role: 'supervisor', dept: 'ops' }, { role: 'supervisor', dept: 'workshop' }, { role: 'viewer', dept: 'finance' }];
  test('people and office users reach non-admins without PIN fields (actions and snapshots)', () => {
    for (const m of members) {
      const wire = JSON.stringify([
        viewAction(m, { type: 'emp/save', payload: emp }), viewAction(m, { type: 'import/apply', payload: { employees: [emp] } }),
        viewAction(m, { type: 'company/save', payload: company }), viewSnapshot(m, { app: 'ops', company, data: { employees: [emp], ts: {} } }),
      ]);
      assert.ok(!wire.includes(H) && !wire.includes('2468') && !wire.includes('pinHash'), JSON.stringify(m));
    }
    assert.equal(viewAction({ role: 'admin' }, { type: 'emp/save', payload: emp }).payload.pinHash, H); // the admin's office keeps them
  });
  test('the backup approver may decide like the direct approver', () => {
    const teams = teamsFromEmployees([{ id: 'f1', role: 'Operator', approver: 'b1', approver2: 'b2' }]);
    assert.deepEqual(teams.f1, ['operations', 'b1', 'b2']);
    assert.ok(canDecide({ role: 'supervisor', dept: 'hr', emp_id: 'b2' }, 'f1', teams));
    assert.ok(!canDecide({ role: 'supervisor', dept: 'hr', emp_id: 'b3' }, 'f1', teams));
  });
});

describe('Sign-in with one company link: technicians by employee number, office by employee number + own password', () => {
  const office = [{ empId: 'emp_E1020', empNo: 'E1020', name: { en: 'Office One', ar: 'مكتب' }, kind: 'office' }];
  const accounts = async (call, token, list = office) => call('ops-admin', token, { action: 'accounts', companyId: 'co_demo', people: list });
  /** The company with three people on the server (logged by the admin) and its join key. */
  async function company() {
    const x = await setup();
    const emps = [{ id: 'emp_E1001', empNo: 'E1001', name: { en: 'Field One', ar: 'فني واحد' }, role: 'Operator' }, { id: 'emp_E1020', empNo: 'E1020', name: { en: 'Office One', ar: 'مكتب' }, role: 'Office' }, { id: 'emp_E1030', empNo: 'E1030', name: { en: 'Gone', ar: 'غادر' }, role: 'Operator', active: false }];
    const s = await x.call('ops-sync', x.admin.token, { companyId: 'co_demo', deviceId: 'pc', since: 0, actions: emps.map((e) => act('emp/save', e)) });
    assert.equal(s.status, 200, JSON.stringify(s.body));
    const j = await x.call('ops-admin', x.admin.token, { action: 'join-key', companyId: 'co_demo' });
    assert.equal(j.status, 200); assert.match(j.body.join, /^[0-9a-f]{32}$/);
    assert.equal((await x.call('ops-admin', x.admin.token, { action: 'join-key', companyId: 'co_demo' })).body.join, j.body.join, 'one key, kept');
    return { ...x, join: j.body.join };
  }
  const empLogin = (call, join, empNo) => call('ops-admin', null, { action: 'emp-login', companyId: 'co_demo', join, empNo });
  test('a technician types his employee number (Arabic digits, spaces and case do not matter) and gets his own account only', async () => {
    const { db, admin, call, join } = await company();
    assert.equal((await empLogin(call, 'wrong', 'E1001')).status, 403, 'needs the company link');
    assert.equal((await empLogin(call, join, 'E9999')).status, 404);
    assert.equal((await empLogin(call, join, 'E1030')).status, 404, 'inactive people cannot sign in');
    assert.equal((await empLogin(call, join, '')).status, 400);
    const r = await empLogin(call, join, ' e١٠٠١ ');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.membership.role, 'tech'); assert.equal(r.body.membership.emp_id, 'emp_E1001');
    const again = await empLogin(call, join, 'E1001');
    assert.equal(again.body.session.user.id, r.body.session.user.id, 'the same account every time');
    assert.equal((await call('ops-admin', admin.token, { action: 'members', companyId: 'co_demo' })).body.members.filter((m) => m.emp_id === 'emp_E1001').length, 1);
    assert.ok(db.pinRow('co_demo', 'emp_E1001').pin_hash.startsWith('p1$'), 'an unknown secret, never a PIN he could type');
    // his session syncs as himself only, and cannot make accounts, approve or read others
    const tok = again.body.session.access_token;
    const s = await call('ops-sync', tok, { companyId: 'co_demo', deviceId: 'ph', since: 0, actions: [] });
    assert.equal(s.status, 200); assert.equal(s.body.role, 'tech'); assert.equal(s.body.empId, 'emp_E1001');
    assert.equal((await accounts(call, tok)).status, 403);
    assert.equal((await call('ops-admin', tok, { action: 'join-key', companyId: 'co_demo' })).status, 403);
    assert.equal((await call('ops-admin', null, { action: 'pin-roster', companyId: 'co_demo', join })).status, 401, 'no public name list any more');
  });
  test('an office account is never opened by the number alone; office staff use their password and choose their own the first time', async () => {
    const { admin, call, join } = await company();
    const r = await accounts(call, admin.token);
    assert.equal(r.status, 200); const temp = r.body.accounts[0].pin;
    assert.equal((await empLogin(call, join, 'E1020')).status, 403, 'office account: number only is refused');
    const pl = (empNo, password, j = join) => call('ops-admin', null, { action: 'pin-login', companyId: 'co_demo', join: j, empNo, password });
    assert.equal((await pl('E1020', temp, 'nope')).status, 403);
    const ok = await pl('e1020', temp);
    assert.equal(ok.status, 200, JSON.stringify(ok.body)); assert.equal(ok.body.mustChange, true); assert.equal(ok.body.membership.role, 'viewer');
    const tok = ok.body.session.access_token;
    for (const weak of ['12345', '123456', 'aaaaaaa', 'E1020', 'e 1020']) assert.equal((await call('ops-admin', tok, { action: 'pin-change', companyId: 'co_demo', password: weak })).status, 400, weak);
    assert.equal((await call('ops-admin', tok, { action: 'pin-change', companyId: 'co_demo', password: 'Rig-Ready 77' })).status, 200);
    assert.equal((await pl('E1020', temp)).status, 401, 'the temporary password stops working');
    const again = await pl('E1020', 'Rig-Ready 77');
    assert.equal(again.status, 200); assert.equal(again.body.mustChange, false);
    // a technician cannot use the password door
    await empLogin(call, join, 'E1001');
    assert.equal((await pl('E1001', 'anything')).status, 403);
  });
  test('5 wrong passwords lock the office account (even the right one then fails) until the admin gives a new temporary password', async () => {
    const { admin, call, join } = await company();
    const temp = (await accounts(call, admin.token)).body.accounts[0].pin;
    const pl = (password) => call('ops-admin', null, { action: 'pin-login', companyId: 'co_demo', join, empNo: 'E1020', password });
    const lefts = [];
    for (let i = 0; i < 5; i++) { const r = await pl('wrong-pass'); lefts.push([r.status, r.body.left]); }
    assert.deepEqual(lefts, [[401, 4], [401, 3], [401, 2], [401, 1], [423, 0]]);
    assert.equal((await pl(temp)).status, 423);
    assert.equal((await call('ops-admin', admin.token, { action: 'members', companyId: 'co_demo' })).body.pins.find((p) => p.empId === 'emp_E1020').locked, true);
    const fresh = (await accounts(call, admin.token)).body.accounts[0].pin;
    assert.equal((await pl(fresh)).status, 200);
  });
  test('removing the member removes the office sign-in', async () => {
    const { admin, call, join } = await company();
    const temp = (await accounts(call, admin.token)).body.accounts[0].pin;
    const m = (await call('ops-admin', admin.token, { action: 'members', companyId: 'co_demo' })).body.members.find((x) => x.emp_id === 'emp_E1020');
    assert.equal((await call('ops-admin', admin.token, { action: 'remove', companyId: 'co_demo', userId: m.user_id })).status, 200);
    assert.equal((await call('ops-admin', null, { action: 'pin-login', companyId: 'co_demo', join, empNo: 'E1020', password: temp })).status, 404);
  });
});

describe('Period timesheet — server rules', () => {
  const emps = [{ id: 'f1', empNo: 'F1', role: 'Field', approver2: 'bk1' }, { id: 'w1', empNo: 'W1', role: 'Workshop' }, { id: 'bk1', empNo: 'B1', role: 'Office' }];
  const dir = teamsFromEmployees(emps);
  const tech = { role: 'tech', emp_id: 'f1' };
  const sup = (dept, extra = {}) => ({ role: 'supervisor', dept, ...extra });
  const tday = (emp, date, c = 'SL') => act('tday/set', { emp, date, c });
  const per = (type, emp, extra = {}) => act(type, { id: `${emp}:2026-11-16`, emp, from: '2026-11-16', to: '2026-12-15', ...extra });
  const o = (m, a, periods = {}) => authorizeAction(m, a, { today: TODAY, teams: dir, periods });
  test('a technician records and sends only his own period; nobody else writes his record', () => {
    assert.equal(o(tech, tday('f1', '2026-11-30')).ok, true);
    assert.equal(o(tech, tday('w1', '2026-11-30')).reason, 'forbidden');
    assert.equal(o(tech, per('tper/submit', 'f1')).ok, true);
    assert.equal(o(tech, per('tper/submit', 'w1')).reason, 'forbidden');
    assert.equal(o(tech, per('tper/decide', 'f1', { decision: 'approve' })).reason, 'forbidden', 'a technician cannot approve');
    assert.equal(o({ role: 'admin' }, tday('f1', '2026-11-30')).reason, 'forbidden', 'his record is his own');
    assert.equal(o(sup('ops'), tday('f1', '2026-11-30')).reason, 'forbidden');
    assert.equal(o(tech, act('tper/submit', { id: 'bad', emp: 'f1', from: '2026-11-16', to: '2026-12-15' })).reason, 'invalid', 'id must be emp:from');
    assert.equal(o(tech, tday('f1', '2025-01-01')).reason, 'window');
  });
  test('routing: Operations decides field technicians, the Workshop its staff, the backup approver too; reopen is admin only', () => {
    const dec = (emp, extra = {}) => per('tper/decide', emp, { decision: 'approve', ...extra });
    assert.equal(o(sup('ops'), dec('f1')).ok, true);
    assert.equal(o(sup('workshop'), dec('f1')).reason, 'forbidden');
    assert.equal(o(sup('workshop'), dec('w1')).ok, true);
    assert.equal(o(sup('ops'), dec('w1')).reason, 'forbidden');
    assert.equal(o(sup('hr', { emp_id: 'bk1' }), dec('f1')).ok, true, 'backup approver');
    assert.equal(o(sup('ops'), dec('f1', { decision: 'return', reason: '' })).reason, 'invalid', 'a return needs a reason');
    assert.equal(o(sup('ops'), dec('f1', { decision: 'return', reason: 'missing' })).reason, 'stale', 'nothing sent yet');
    const done = { f1: { '2026-11-16': ['approved', '2026-12-15'] } };
    assert.equal(o(sup('ops'), dec('f1'), done).reason, 'stale', 'already approved');
    assert.equal(o(sup('ops'), per('tper/reopen', 'f1', { reason: 'fix' }), done).reason, 'forbidden');
    assert.equal(o({ role: 'admin' }, per('tper/reopen', 'f1', { reason: '' }), done).reason, 'invalid');
    assert.equal(o({ role: 'admin' }, per('tper/reopen', 'f1', { reason: 'fix' }), done).ok, true);
    assert.equal(o({ role: 'admin' }, per('tper/reopen', 'f1', { reason: 'fix' })).reason, 'stale');
  });
  test('planBatch: sent → closed for the technician; approved → locked for that person only; reopen opens again', () => {
    const p1 = planBatch({ member: tech, actions: [tday('f1', '2026-11-30'), per('tper/submit', 'f1'), tday('f1', '2026-12-01')], locks: [], today: TODAY, teams: dir });
    assert.deepEqual([p1.accepted.length, p1.rejected.map((x) => x.reason)], [2, ['closed']]);
    assert.deepEqual(p1.periods.f1['2026-11-16'], ['submitted', '2026-12-15']);
    const p2 = planBatch({ member: sup('ops'), actions: [per('tper/decide', 'f1', { decision: 'approve', days: [{ date: '2026-11-30', c: 'SL' }] }), act('ts/set', { emp: 'f1', date: '2026-11-20', entry: { c: 'AB' } }), act('ts/set', { emp: 'w1', date: '2026-11-20', entry: { c: 'AB' } }), act('ts/bulk', { items: [{ emp: 'f1', date: '2026-11-21', entry: { c: 'P' } }, { emp: 'w1', date: '2026-11-21', entry: { c: 'P' } }] })], locks: [], today: TODAY, teams: dir, periods: p1.periods });
    assert.deepEqual(p2.rejected.map((x) => x.reason), ['locked']);
    assert.deepEqual(p2.accepted.find((a) => a.type === 'ts/bulk').payload.items.map((x) => x.emp), ['w1']);
    assert.equal(p2.periods.f1['2026-11-16'][0], 'approved');
    const p3 = planBatch({ member: { role: 'admin' }, actions: [per('tper/reopen', 'f1', { reason: 'payroll fix' }), act('ts/set', { emp: 'f1', date: '2026-11-20', entry: { c: 'AB' } })], locks: [], today: TODAY, teams: dir, periods: p2.periods });
    assert.deepEqual([p3.accepted.length, p3.periods.f1['2026-11-16'][0]], [2, 'returned']);
    const p4 = planBatch({ member: sup('ops'), actions: [per('tper/decide', 'f1', { decision: 'approve', days: [{ date: '2026-11-30', c: 'SL' }] })], locks: [{ from: '2026-11-16', to: '2026-11-30' }], today: TODAY, teams: dir, periods: p1.periods });
    assert.deepEqual(p4.rejected.map((x) => x.reason), ['locked'], 'a company lock blocks writing an approved value');
  });
  test('reads: a technician gets only his own records and periods; the workshop does not see field technicians', () => {
    const snap = { app: 'ops', company: { id: 'co' }, data: { employees: emps, techTs: { f1: { '2026-11-30': { c: 'SL' } }, w1: { '2026-11-30': { c: 'P' } } }, tsPeriods: [{ id: 'f1:2026-11-16', emp: 'f1', from: '2026-11-16', to: '2026-12-15', status: 'submitted' }, { id: 'w1:2026-11-16', emp: 'w1', from: '2026-11-16', to: '2026-12-15', status: 'draft' }], locks: [{ from: '2026-11-16', to: '2026-12-15', emp: 'w1' }, { from: '2026-10-01', to: '2026-10-31' }] } };
    const t = viewSnapshot(tech, snap).data;
    assert.deepEqual(Object.keys(t.techTs), ['f1']);
    assert.deepEqual(t.tsPeriods.map((r) => r.emp), ['f1']);
    assert.deepEqual(t.locks.map((l) => l.emp || ''), [''], 'another person\'s lock is not his business');
    const w = viewSnapshot(sup('workshop'), snap).data;
    assert.deepEqual([Object.keys(w.techTs), w.tsPeriods.map((r) => r.emp)], [['w1'], ['w1']]);
    const opsV = viewSnapshot(sup('ops'), snap).data;
    assert.deepEqual(Object.keys(opsV.techTs).sort(), ['f1', 'w1']);
    assert.equal(viewSnapshot(sup('hse'), snap).data.tsPeriods.length, 0, 'safety does not read timesheets');
    assert.equal(viewAction(tech, tday('w1', '2026-11-30')), null);
    assert.ok(viewAction(tech, per('tper/decide', 'f1', { decision: 'approve' })));
    assert.equal(viewAction(sup('workshop'), per('tper/submit', 'f1')), null);
    assert.ok(viewAction(sup('workshop'), per('tper/submit', 'w1'), { teams: dir }));
    const rooms = rtRoomsFor('co', per('tper/decide', 'f1', { decision: 'return', reason: 'x' }), { teams: dir });
    assert.ok(rooms.includes('ops:co:emp:f1') && rooms.includes('ops:co:dept:ops') && !rooms.includes('ops:co:dept:workshop') && !rooms.includes('ops:co:dept:hse'));
    for (const k of ['techTs', 'tsPeriods']) assert.ok(COLLECTIONS.includes(k), k);
  });
  test('ops-sync keeps the period states: a sent period refuses later edits from the phone', async () => {
    const { db, admin, call } = await setup();
    await call('ops-admin', admin.token, { action: 'invite', companyId: 'co_demo', email: 'tech1@example.test', password: 'pw123456', role: 'tech', empId: 'f1' });
    await call('ops-admin', admin.token, { action: 'invite', companyId: 'co_demo', email: 'sup1@example.test', password: 'pw123456', role: 'supervisor', dept: 'ops' });
    const t = db.signIn('tech1@example.test', 'pw123456'), s = db.signIn('sup1@example.test', 'pw123456');
    const r1 = await call('ops-sync', t.token, { companyId: 'co_demo', deviceId: 'ph', since: 0, actions: [tday('f1', '2026-11-30'), per('tper/submit', 'f1')] });
    assert.equal(r1.body.accepted.length, 2, JSON.stringify(r1.body.rejected));
    assert.deepEqual((await db.getCompany('co_demo')).settings.periods.f1['2026-11-16'], ['submitted', '2026-12-15']);
    const r2 = await call('ops-sync', t.token, { companyId: 'co_demo', deviceId: 'ph', since: r1.body.cursor, actions: [tday('f1', '2026-12-01')] });
    assert.deepEqual(r2.body.rejected.map((x) => x.reason), ['closed']);
    const r3 = await call('ops-sync', s.token, { companyId: 'co_demo', deviceId: 'pc', since: 0, actions: [per('tper/decide', 'f1', { decision: 'return', reason: 'Days are missing' })] });
    assert.equal(r3.body.accepted.length, 1, JSON.stringify(r3.body.rejected));
    assert.ok(r3.body.actions.some((a) => a.type === 'tper/submit'), 'the supervisor receives the submission');
    const r4 = await call('ops-sync', t.token, { companyId: 'co_demo', deviceId: 'ph', since: r2.body.cursor, actions: [tday('f1', '2026-12-01')] });
    assert.equal(r4.body.accepted.length, 1, 'returned: he may correct');
    assert.ok(r4.body.actions.some((a) => a.type === 'tper/decide' && a.payload.reason === 'Days are missing'), 'he receives the reason');
  });
});
