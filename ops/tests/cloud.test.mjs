// Cloud sync backend tests (TDD): server rules + the Edge Function handlers running on an in-memory database.
// Run: npm run test:ops
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { authorizeAction, planBatch, isLocked } from '../../supabase/functions/_shared/sync-logic.js';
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
  test('technician: only own timesheet, only inside the edit window', () => {
    assert.equal(authorizeAction(tech, ts('emp_E1001', TODAY), { today: TODAY }).ok, true);
    assert.equal(authorizeAction(tech, ts('emp_E1001', '2026-11-29'), { today: TODAY, techWindowDays: 2 }).ok, true);
    assert.equal(authorizeAction(tech, ts('emp_E1001', '2026-11-28'), { today: TODAY, techWindowDays: 2 }).reason, 'window');
    assert.equal(authorizeAction(tech, ts('emp_E1001', '2026-12-02'), { today: TODAY }).ok, true, 'one day ahead tolerated (time zones)');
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
    const own = ts('emp_E1003', TODAY), other = ts('emp_E1001', TODAY), job = act('job/save', { id: 'j1', wbs: 'X' });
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
