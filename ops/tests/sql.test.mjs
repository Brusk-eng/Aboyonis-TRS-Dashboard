// Validates supabase/migrations/*.sql (cloud sync + departments) on a real Postgres engine (PGlite/WASM) with Supabase's
// auth schema and roles stubbed. Run: npm run test:ops
import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { rtCanJoin } from '../../supabase/functions/_shared/sync-logic.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const migrations = readdirSync(path.join(root, 'supabase/migrations')).filter((f) => f.endsWith('.sql')).sort();
const runMigrations = async () => { for (const f of migrations) await db.exec(readFileSync(path.join(root, 'supabase/migrations', f), 'utf8')); };
const U1 = '11111111-1111-1111-1111-111111111111', U2 = '22222222-2222-2222-2222-222222222222', U3 = '33333333-3333-3333-3333-333333333333', U4 = '44444444-4444-4444-4444-444444444444';
let db;

before(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to anon, authenticated, service_role;
    grant execute on function auth.uid() to anon, authenticated, service_role;
    insert into auth.users values ('${U1}', 'admin@example.test'), ('${U2}', 'other@evil.test'), ('${U3}', 'workshop@example.test'), ('${U4}', 'tech@example.test');
  `);
  await runMigrations();
  await db.exec(`
    grant usage on schema public to anon, authenticated, service_role;
    grant select on all tables in schema public to authenticated;
    grant all on all tables in schema public to service_role;
    grant usage on all sequences in schema public to service_role;
    insert into ops_companies (id, name) values ('co_a', '{"en":"A"}'), ('co_b', '{"en":"B"}');
    insert into ops_members (company_id, user_id, role) values ('co_a', '${U1}', 'admin'), ('co_b', '${U2}', 'admin');
  `);
});

const rows = (r) => r.rows;
describe('ops cloud sync SQL', () => {
  test('migration is re-runnable (idempotent DDL)', async () => {
    await runMigrations();
  });
  test('ops_insert_actions inserts in order and ignores duplicate ids', async () => {
    const batch = JSON.stringify([
      { id: 'a1', device_id: 'd', user_id: U1, type: 'ts/set', payload: { emp: 'e', date: '2026-12-01' }, at: '2026-12-01T08:00:00Z', by_name: 'x' },
      { id: 'a2', device_id: 'd', user_id: U1, type: 'job/save', payload: { id: 'j' }, at: '2026-12-01T08:01:00Z', by_name: 'x' },
    ]);
    await db.query('select ops_insert_actions($1, $2::jsonb)', ['co_a', batch]);
    await db.query('select ops_insert_actions($1, $2::jsonb)', ['co_a', batch]);
    const r = rows(await db.query("select id, type, payload->>'emp' as emp from ops_actions where company_id = 'co_a' order by seq"));
    assert.deepEqual(r.map((x) => x.id), ['a1', 'a2']);
    assert.equal(r[0].emp, 'e');
  });
  test('ops_set_locks replaces the lock set atomically', async () => {
    await db.query('select ops_set_locks($1, $2::jsonb)', ['co_a', JSON.stringify([{ from: '2026-11-16', to: '2026-11-30' }, { from: '2026-11-16', to: '2026-11-30' }])]);
    await db.query('select ops_set_locks($1, $2::jsonb)', ['co_a', JSON.stringify([{ from: '2026-10-16', to: '2026-11-15' }])]);
    const r = rows(await db.query("select from_date::text as f, to_date::text as t from ops_locks where company_id = 'co_a'"));
    assert.deepEqual(r, [{ f: '2026-10-16', t: '2026-11-15' }]);
  });
  test('ops_user_id_by_email is case-insensitive', async () => {
    assert.equal(rows(await db.query('select ops_user_id_by_email($1) as id', ['ADMIN@example.test']))[0].id, U1);
    assert.equal(rows(await db.query('select ops_user_id_by_email($1) as id', ['nobody@x.test']))[0].id, null);
  });
  test('constraints: technicians need an employee, roles are restricted, company ids are safe', async () => {
    await assert.rejects(db.query("insert into ops_members (company_id, user_id, role) values ('co_a', $1, 'tech')", [U2]));
    await assert.rejects(db.query("insert into ops_members (company_id, user_id, role) values ('co_a', $1, 'owner')", [U2]));
    await assert.rejects(db.query("insert into ops_companies (id) values ('bad id; drop')"));
  });
  test('RLS: members read only their company; clients cannot write; server functions are not callable by clients', async () => {
    await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${U2}', false);`);
    try {
      assert.equal(rows(await db.query("select count(*)::int as n from ops_actions where company_id = 'co_a'"))[0].n, 0, 'other company hidden');
      assert.deepEqual(rows(await db.query('select id from ops_companies')).map((r) => r.id), ['co_b']);
      await assert.rejects(db.query("insert into ops_actions (company_id, id, type, payload) values ('co_b', 'x', 't', '{}')"));
      await assert.rejects(db.query("select ops_insert_actions('co_b', '[]'::jsonb)"));
      await assert.rejects(db.query("select ops_user_id_by_email('admin@example.test')"));
      await db.exec(`select set_config('request.jwt.claim.sub', '${U1}', false);`);
      assert.equal(rows(await db.query("select count(*)::int as n from ops_actions where company_id = 'co_a'"))[0].n, 2, 'own company visible');
    } finally { await db.exec('reset role;'); }
  });
  test('PIN table: the server counts attempts atomically; no device (not even the admin or the person) reads a hash or calls the function', async () => {
    await db.query("insert into ops_pins (company_id, emp_id, user_id, emp_no, pin_hash) values ('co_a', 'e9', $1, 'E9', 'p1$s$h')", [U1]);
    await assert.rejects(db.query("insert into ops_pins (company_id, emp_id, user_id, pin_hash) values ('co_a', 'e8', $1, '4827')", [U1]), 'only hashes');
    assert.equal(rows(await db.query("select fails from ops_pin_attempt('co_a', 'e9')"))[0].fails, 1);
    assert.equal(rows(await db.query("select fails from ops_pin_attempt('co_a', 'e9')"))[0].fails, 2);
    assert.equal(rows(await db.query("select count(*)::int as n from ops_pin_attempt('co_a', 'nobody')"))[0].n, 0);
    for (const u of [U1, U2]) {
      await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${u}', false);`);
      try {
        const r = await db.query('select count(*)::int as n from ops_pins').then((x) => rows(x)[0].n, () => 0);
        assert.equal(r, 0, 'no PIN rows for devices');
        await assert.rejects(db.query("select * from ops_pin_attempt('co_a', 'e9')"));
        await assert.rejects(db.query("update ops_pins set fails = 0"));
      } finally { await db.exec('reset role;'); }
    }
  });
  test('departments: existing members default to management; department values are restricted', async () => {
    assert.equal(rows(await db.query("select dept from ops_members where company_id = 'co_a' and user_id = $1", [U1]))[0].dept, 'mgmt');
    await assert.rejects(db.query("insert into ops_members (company_id, user_id, role, dept) values ('co_a', $1, 'supervisor', 'sales')", [U3]));
    await db.query("insert into ops_members (company_id, user_id, role, dept) values ('co_a', $1, 'supervisor', 'workshop')", [U3]);
    await db.query("insert into ops_members (company_id, user_id, role, emp_id) values ('co_a', $1, 'tech', 'e1')", [U4]);
    await db.query("insert into ops_snapshots (company_id, seq, snapshot) values ('co_a', 1, '{}')");
  });
  test('RLS: only admins / management read the raw action log and snapshots; department members and technicians do not', async () => {
    try {
      await db.exec('set role authenticated;');
      for (const [u, n, label] of [[U1, 2, 'admin'], [U3, 0, 'workshop supervisor'], [U4, 0, 'technician']]) {
        await db.exec(`select set_config('request.jwt.claim.sub', '${u}', false);`);
        assert.equal(rows(await db.query("select count(*)::int as n from ops_actions where company_id = 'co_a'"))[0].n, n, `${label}: actions`);
        assert.equal(rows(await db.query("select count(*)::int as n from ops_snapshots where company_id = 'co_a'"))[0].n, n ? 1 : 0, `${label}: snapshot`);
        assert.deepEqual(rows(await db.query('select id from ops_companies')).map((r) => r.id), ['co_a'], `${label}: still sees its company`);
      }
    } finally { await db.exec('reset role;'); }
  });
  test('realtime rooms: ops_rt_can equals the server rule (rtCanJoin) for every member and topic', async () => {
    const members = { [U1]: { company_id: 'co_a', role: 'admin' }, [U2]: { company_id: 'co_b', role: 'admin' }, [U3]: { company_id: 'co_a', role: 'supervisor', dept: 'workshop' }, [U4]: { company_id: 'co_a', role: 'tech', emp_id: 'e1' } };
    const topics = ['ops:co_a:all', 'ops:co_a:office', 'ops:co_a:dept:workshop', 'ops:co_a:dept:hr', 'ops:co_a:emp:e1', 'ops:co_a:emp:e2', 'ops:co_b:all', 'ops:co_a:secret', "ops:co_a:all' or 1=1"];
    await db.exec('set role authenticated;');
    try {
      for (const [u, mem] of Object.entries(members)) {
        await db.exec(`select set_config('request.jwt.claim.sub', '${u}', false);`);
        for (const t of topics) for (const w of [false, true]) {
          const got = rows(await db.query('select ops_rt_can($1, $2) as ok', [t, w]))[0].ok;
          assert.equal(got, rtCanJoin(mem, t, w), `${mem.company_id} ${mem.role} ${w ? 'send' : 'read'} ${t}`);
        }
      }
    } finally { await db.exec('reset role;'); }
  });
  test('realtime policies are installed on realtime.messages where that schema exists', async () => {
    await db.exec(`
      create schema if not exists realtime;
      create table if not exists realtime.messages (id bigserial primary key, topic text, extension text, payload jsonb);
      create or replace function realtime.topic() returns text language sql stable as $$ select current_setting('realtime.topic', true) $$;
      grant usage on schema realtime to authenticated; grant select, insert on realtime.messages to authenticated;
      grant usage on all sequences in schema realtime to authenticated; grant execute on function realtime.topic() to authenticated;
      alter table realtime.messages enable row level security;
      insert into realtime.messages (topic, extension, payload) values ('ops:co_a:all', 'broadcast', '{}');
    `);
    await runMigrations();
    const pol = rows(await db.query("select policyname from pg_policies where schemaname = 'realtime' order by 1")).map((r) => r.policyname);
    assert.deepEqual(pol, ['ops_rt_read', 'ops_rt_send']);
    await db.exec('set role authenticated;');
    try {
      const see = async (u, topic) => { await db.exec(`select set_config('request.jwt.claim.sub', '${u}', false); select set_config('realtime.topic', '${topic}', false);`); return rows(await db.query('select count(*)::int as n from realtime.messages'))[0].n; };
      assert.equal(await see(U1, 'ops:co_a:all'), 1, 'admin reads the all room');
      assert.equal(await see(U3, 'ops:co_a:all'), 0, 'workshop supervisor cannot');
      assert.equal(await see(U4, 'ops:co_a:all'), 0, 'technician cannot');
      await db.exec(`select set_config('request.jwt.claim.sub', '${U4}', false); select set_config('realtime.topic', 'ops:co_a:office', false);`);
      await assert.rejects(db.query("insert into realtime.messages (topic, extension, payload) values ('ops:co_a:office', 'broadcast', '{}')"), 'technician cannot send to the office');
      await db.exec(`select set_config('request.jwt.claim.sub', '${U3}', false);`);
      await db.query("insert into realtime.messages (topic, extension, payload) values ('ops:co_a:office', 'presence', '{}')");
    } finally { await db.exec('reset role;'); }
  });
});
