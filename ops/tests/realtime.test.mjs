// Real-time (PART A): the shipped live client (OpsCore.createLive) against a stand-in Supabase Realtime server that
// enforces the same room rule as the database. Proves: signals arrive within 1 s, a lower-permission member never
// receives a room they may not read, no pay / bank / IBAN data ever crosses the channel, and 50 users stay connected.
// Run: npm run test:ops
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { loadCore } from './load-core.mjs';
import { startMockSupabase } from './mock-supabase.mjs';
import { rtRoomsOf } from '../../supabase/functions/_shared/sync-logic.js';

const C = loadCore();
const CID = 'co_rt';
let sb, admin;
const clients = [];

const post = async (fn, token, body) => {
  const res = await fetch(`${sb.url}/functions/v1/${fn}`, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: sb.anonKey, Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};
const waitFor = async (fn, ms = 5000, what = 'condition') => { const t0 = Date.now(); while (!(await fn())) { if (Date.now() - t0 > ms) throw new Error(`timeout: ${what}`); await new Promise((r) => setTimeout(r, 10)); } };
let n = 0;
/** A signed-in member with a live connection to their rooms. */
async function member(role, extra = {}) {
  const email = `${role}${extra.dept ? `.${extra.dept}` : ''}${extra.emp_id ? `.${extra.emp_id}` : ''}.${++n}@example.test`;
  const u = sb.db.addUser(email, 'pw-123456');
  const m = { company_id: CID, user_id: u.id, role, dept: extra.dept || null, emp_id: extra.emp_id || null, display_name: email };
  await sb.db.upsertMember(m);
  const c = { email, member: m, token: u.token, signals: [], events: [], people: [], status: 'off', got: [] };
  c.live = C.createLive({
    url: sb.url, apiKey: sb.anonKey, token: async () => u.token, presenceKey: `k_${n}`,
    onSignal: (sigs, topic) => { const at = Date.now(); for (const s of sigs) c.signals.push({ ...s, topic, rx: at }); },
    onEvent: (e) => c.events.push(e), onPresence: (p) => { c.people = p; }, onStatus: (s) => { c.status = s; },
  });
  c.live.setRooms(rtRoomsOf(m));
  if (role !== 'tech') c.live.track({ name: email, role, dept: extra.dept || 'mgmt', page: 'dashboard' });
  clients.push(c);
  return c;
}
const act = (type, payload) => ({ id: C.uid('a'), type, payload, at: new Date().toISOString(), by: 'Admin', deviceId: 'dev_admin' });

before(async () => {
  sb = await startMockSupabase();
  const a = sb.db.addUser('admin.rt@example.test', 'pw-123456');
  admin = a;
  const boot = await post('ops-admin', a.token, { action: 'bootstrap', company: { id: CID, name: { en: 'RT Co', ar: 'شركة' }, settings: { techWindowDays: 2 } } });
  assert.equal(boot.status, 200, JSON.stringify(boot.body));
});
after(() => { for (const c of clients) c.live.close(); sb?.close(); });

describe('Realtime rooms and permissions', () => {
  test('a change reaches permitted members within 1 s; lower-permission members never receive it; no pay data on the wire', async () => {
    const boss = await member('admin');
    const ops = await member('supervisor', { dept: 'ops' });
    const hr = await member('viewer', { dept: 'hr' });
    const ws = await member('supervisor', { dept: 'workshop' });
    const t1 = await member('tech', { emp_id: 'emp_T1' });
    const t2 = await member('tech', { emp_id: 'emp_T2' });
    const all = [boss, ops, hr, ws, t1, t2];
    await waitFor(() => all.every((c) => c.status === 'live'), 5000, 'all live');
    await waitFor(() => [boss, ops, hr, ws].every((c) => c.people.length === 4), 5000, 'presence');
    assert.ok([t1, t2].every((c) => c.people.length === 0), 'technicians are not in the office room');

    const t0 = Date.now();
    const r = await post('ops-sync', admin.token, { companyId: CID, deviceId: 'dev_admin', since: 0, actions: [
      act('ts/set', { emp: 'emp_T1', date: C.D.today(), entry: { c: 'P' } }),
      act('emp/save', { id: 'emp_T1', empNo: 'T1', name: { en: 'Tech One', ar: 'فني' }, salary: 98765, bank: 'Fictional Bank', iban: 'EG380019000500000000263180002' }),
      act('payroll/save', { id: 'pr_1', from: '2026-12-01', to: '2026-12-15', status: 'Draft', lines: [{ emp: 'emp_T1', net: 54321 }] }),
      act('eq/save', { id: 'ast_1', assetNo: 'TONG-1', type: 'Tong', status: 'Available' }),
    ] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.accepted.length, 4);
    await waitFor(() => boss.signals.length >= 4 && ops.signals.length >= 1 && t1.signals.length >= 2 && ws.signals.length >= 1, 1000, 'delivery within 1 s');
    const lat = Math.max(...[boss, ops, t1, ws].flatMap((c) => c.signals.map((s) => s.rx - t0)));
    assert.ok(lat < 1000, `latency ${lat} ms`);

    const acts = (c) => c.signals.map((s) => s.action).sort();
    assert.deepEqual(acts(boss), ['emp/save', 'eq/save', 'payroll/save', 'ts/set']);
    assert.ok(!acts(ops).includes('payroll/save') && !acts(ops).includes('eq/save'), `ops got ${acts(ops)}`);
    assert.ok(acts(ws).includes('eq/save') && !acts(ws).includes('payroll/save') && !acts(ws).includes('ts/set'), `workshop got ${acts(ws)}`);
    assert.deepEqual(acts(t1), ['emp/save', 'ts/set'], 'technician 1: only his own records');
    await new Promise((r2) => setTimeout(r2, 150));
    assert.deepEqual(t2.signals, [], 'technician 2 receives nothing');
    // nothing sensitive in any frame any socket received
    const wire = JSON.stringify([...sb.realtime.sockets].map((s) => s.received));
    for (const secret of ['98765', '54321', 'Fictional Bank', 'EG380019000500000000263180002', 'salary', 'iban']) assert.ok(!wire.includes(secret), `leaked ${secret}`);
  });

  test('a member cannot join a room above their rights or another company, and a technician cannot send', async () => {
    const t = await member('tech', { emp_id: 'emp_T9' });
    await waitFor(() => t.status === 'live');
    t.live.setRooms([`ops:${CID}:emp:emp_T9`, `ops:${CID}:all`, `ops:${CID}:dept:payroll`, `ops:${CID}:office`, 'ops:co_other:all', `ops:${CID}:emp:emp_T1`]);
    await waitFor(() => t.events.filter((e) => e.event === 'denied').length === 5, 3000, 'denials');
    assert.deepEqual(t.events.filter((e) => e.event === 'denied').map((e) => e.topic).sort(), [`ops:${CID}:all`, `ops:${CID}:dept:payroll`, `ops:${CID}:emp:emp_T1`, `ops:${CID}:office`, 'ops:co_other:all'].sort());
    assert.equal(t.live.broadcast('follow', { x: 1 }), false, 'no office room, nothing to send to');
    assert.equal(t.status, 'live', 'still live in its own room');
    await post('ops-sync', admin.token, { companyId: CID, deviceId: 'dev_admin', since: 0, actions: [act('ts/set', { emp: 'emp_T1', date: C.D.today(), entry: { c: 'SL' } })] });
    await new Promise((r) => setTimeout(r, 200));
    assert.ok(!t.signals.some((s) => s.id.startsWith('emp_T1')), 'still nothing from someone else');
    assert.ok(t.signals.length === 0);
  });

  test('follow-me messages go between office members only; a client cannot fake a change signal', async () => {
    const lead = await member('supervisor', { dept: 'ops' });
    const follower = await member('viewer', { dept: 'finance' });
    await waitFor(() => lead.status === 'live' && follower.status === 'live');
    assert.equal(lead.live.broadcast('follow', { key: 'k', hash: '#/m/wbs', f: {}, sel: null }), true);
    await waitFor(() => follower.events.some((e) => e.event === 'follow' && e.payload.hash === '#/m/wbs'), 1000, 'follow event');
    assert.ok(!lead.events.some((e) => e.event === 'follow'), 'not echoed to the sender');
    // a forged 'sig' broadcast into a data room is refused (devices may send only to the office room)
    const raw = new WebSocket(`${sb.url.replace('http', 'ws')}/realtime/v1/websocket?apikey=${sb.anonKey}&vsn=2.0.0`);
    await new Promise((r) => { raw.onopen = r; });
    const replies = [];
    raw.onmessage = (e) => replies.push(JSON.parse(e.data));
    raw.send(JSON.stringify(['1', '1', `realtime:ops:${CID}:dept:ops`, 'phx_join', { config: { private: true, broadcast: {}, presence: { enabled: false } }, access_token: lead.token }]));
    await waitFor(() => replies.some((m) => m[1] === '1'));
    raw.send(JSON.stringify(['1', '2', `realtime:ops:${CID}:dept:ops`, 'broadcast', { type: 'broadcast', event: 'sig', payload: { signals: [{ module: 'jobs', id: 'fake', action: 'job/save' }] } }]));
    await new Promise((r) => setTimeout(r, 200));
    assert.ok(!clients.some((c) => c.signals.some((s) => s.id === 'fake')), 'forged signal never delivered');
    raw.close();
  });
});

describe('Realtime load', () => {
  test('50 connected users: everyone joins, presence converges, every change arrives within 1 s, reconnect after a drop', async () => {
    for (const c of clients.splice(0)) c.live.close();
    await new Promise((r) => setTimeout(r, 100));
    const depts = ['mgmt', 'ops', 'workshop', 'hse', 'hr', 'finance'];
    const users = [];
    for (let i = 0; i < 40; i++) users.push(await member(i % 5 === 0 ? 'admin' : i % 2 ? 'supervisor' : 'viewer', { dept: depts[i % depts.length] }));
    for (let i = 0; i < 10; i++) users.push(await member('tech', { emp_id: `emp_L${i}` }));
    const t0 = Date.now();
    await waitFor(() => users.every((c) => c.status === 'live'), 8000, '50 live');
    const joinMs = Date.now() - t0;
    const office = users.filter((c) => c.member.role !== 'tech');
    await waitFor(() => office.every((c) => c.people.length === 40), 8000, 'presence 40');
    const lats = [];
    for (let k = 0; k < 5; k++) {
      const emp = `emp_L${k}`;
      const s0 = Date.now();
      await post('ops-sync', admin.token, { companyId: CID, deviceId: 'dev_admin', since: 0, actions: [act('ts/set', { emp, date: C.D.today(), entry: { c: 'P' } })] });
      const want = users.filter((c) => c.member.role === 'admin' || (c.member.dept === 'mgmt' && c.member.role !== 'tech') || ['ops', 'hse', 'hr', 'finance'].includes(c.member.dept) || c.member.emp_id === emp); // hse reads timesheet days for the man-hours of its monthly report
      await waitFor(() => want.every((c) => c.signals.some((s) => s.id.startsWith(`${emp}:`))), 1000, `change ${k} within 1 s`);
      for (const c of want) lats.push(c.signals.find((s) => s.id.startsWith(`${emp}:`)).rx - s0);
      const notWanted = users.filter((c) => !want.includes(c));
      assert.ok(notWanted.every((c) => !c.signals.some((s) => s.id.startsWith(`${emp}:`))), 'only permitted rooms');
    }
    lats.sort((a, b) => a - b);
    const p95 = lats[Math.floor(lats.length * 0.95)];
    // connection drop: every client reconnects and rejoins by itself
    sb.realtime.dropAll();
    await waitFor(() => users.every((c) => c.status !== 'live'), 3000, 'notice the drop');
    await waitFor(() => users.every((c) => c.status === 'live'), 10000, 'reconnected');
    await waitFor(() => office.every((c) => c.people.length === 40), 8000, 'presence after reconnect');
    console.log(`# realtime load: 50 users joined in ${joinMs} ms; ${lats.length} deliveries, p95 ${p95} ms, max ${lats[lats.length - 1]} ms`);
    assert.ok(p95 < 1000);
  });
});
