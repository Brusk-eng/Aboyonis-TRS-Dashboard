// HTTP handlers for the two Edge Functions. Storage goes through a small adapter interface so the same code runs
// against Postgres (pg-adapter.js, in Supabase) and an in-memory database (tests).
//
// Adapter: getUser(jwt) · getMember(cid, uid) · getMemberships(uid) · getCompany(cid) · createCompany(c) · updateCompany(cid, patch)
//          upsertMember(m) · listMembers(cid) · removeMember(cid, uid) · findOrCreateUser(email, password)
//          getLocks(cid) · setLocks(cid, locks) · insertActions(cid, rows) · listActions(cid, afterSeq, limit) · maxSeq(cid)
//          getSnapshot(cid) · putSnapshot(cid, seq, snapshot, uid)
//          insertAlerts(cid, rows) · listAlerts(cid, fromDay, toDay) · getAlerts(cid, ids) · pruneAlerts(cid, beforeDay)
//          listAlertStates(cid, uid, ids) · putAlertStates(rows)   (daily alerts; optional: without them there are no alerts)
//          broadcast(messages) (optional: Supabase Realtime REST; failures never fail a sync)
//          getPin(cid, empId) · listPins(cid) · putPin(row) · deletePin(cid, empId) · pinAttempt(cid, empId) (fails + 1, returns the row)
//          pinSession(userId) (a new sign-in session for that account: { access_token, refresh_token, expires_in, user })
import { planBatch, ROLES, MAX_BATCH, DEPTS, deptOf, viewAction, viewSnapshot, rtMessages, rtRoomsOf, teamsFromEmployees, alertOf, alertSees, alertMessages, ALERT_STATES, ALERT_KEEP_DAYS, periodsFromData, workedCodesOf, PIN_FAILS_MAX, passWeak, normNo, newPin, pinHashOf, pinMatches, pinEmail, randomHex, sameText } from './sync-logic.js';

export const CORS = {
  'Access-Control-Allow-Origin': '*', // ops.html runs from file://, WebView2 virtual hosts and any intranet origin
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Max-Age': '86400',
};
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' } });
const isoDay = (d) => d.toISOString().slice(0, 10);

async function authenticate(db, req) {
  const m = /^Bearer\s+(.+)$/i.exec(req.headers.get('authorization') || '');
  if (!m) return null;
  try { return await db.getUser(m[1].trim()); } catch { return null; }
}
async function readBody(req) {
  try { return await req.json(); } catch { return null; }
}
async function guard(db, req) {
  if (req.method === 'OPTIONS') return { res: new Response(null, { status: 204, headers: CORS }) };
  if (req.method !== 'POST') return { res: json(405, { error: 'method' }) };
  const user = await authenticate(db, req);
  if (!user) return { res: json(401, { error: 'unauthenticated' }) };
  const body = await readBody(req);
  if (!body || typeof body !== 'object') return { res: json(400, { error: 'bad-json' }) };
  return { user, body };
}

// ---------------------------------------------------------------- ops-sync
export async function handleSync(db, req, { now = () => new Date() } = {}) {
  const g = await guard(db, req);
  if (g.res) return g.res;
  const { user, body } = g;
  const cid = String(body.companyId || '');
  const member = cid && (await db.getMember(cid, user.id));
  if (!member) return json(403, { error: 'not-a-member' });
  const company = await db.getCompany(cid);
  if (!company) return json(403, { error: 'no-company' });

  if (body.kind === 'snapshot') {
    if (member.role !== 'admin') return json(403, { error: 'forbidden' });
    const snap = body.snapshot;
    if (!snap || snap.app !== 'ops' || !snap.data || !snap.company || snap.company.id !== cid) return json(400, { error: 'bad-snapshot' });
    const seq = await db.maxSeq(cid);
    await db.putSnapshot(cid, seq, snap, user.id);
    await db.setLocks(cid, (snap.data.locks || []).filter((l) => l && !l.emp).map((l) => ({ from: l.from, to: l.to }))); // a person's approved period: settings.periods
    // the team directory and working-day codes the server needs to check day requests (no names, no pay)
    await db.updateCompany(cid, { name: snap.company.name, settings: { ...(company.settings || {}), techWindowDays: snap.company.techWindowDays ?? company.settings?.techWindowDays ?? 2, teams: teamsFromEmployees(snap.data.employees), periods: periodsFromData(snap.data.tsPeriods), workedCodes: workedCodesOf(snap.company) } });
    return json(200, { ok: true, seq });
  }

  if (body.kind === 'alerts' || body.kind === 'alert-state') return handleAlerts(db, { user, body, member, company, cid, now });

  const actions = Array.isArray(body.actions) ? body.actions : [];
  if (actions.length > MAX_BATCH) return json(413, { error: 'batch-too-large', max: MAX_BATCH });
  const today = isoDay(now());
  const teams = company.settings?.teams || {};
  const periods = company.settings?.periods || {};
  const plan = planBatch({ member, actions, locks: await db.getLocks(cid), today, techWindowDays: company.settings?.techWindowDays ?? 2, teams, workedCodes: company.settings?.workedCodes || ['P'], periods });
  if (plan.accepted.length) {
    const validAt = (x) => (typeof x === 'string' && !Number.isNaN(Date.parse(x)) ? x : now().toISOString());
    await db.insertActions(cid, plan.accepted.map((a) => ({ id: a.id, company_id: cid, device_id: String(body.deviceId || a.deviceId || ''), user_id: user.id, type: a.type, payload: a.payload, at: validAt(a.at), by_name: String(a.by || user.email || '').slice(0, 200) })));
    await db.setLocks(cid, plan.locks);
    const cs = plan.accepted.filter((a) => a.type === 'company/save').pop();
    const teamsChanged = JSON.stringify(plan.teams) !== JSON.stringify(teams) || JSON.stringify(plan.periods) !== JSON.stringify(periods);
    if (cs || teamsChanged) {
      const settings = { ...(company.settings || {}), teams: plan.teams, periods: plan.periods };
      if (cs) Object.assign(settings, { techWindowDays: cs.payload.techWindowDays ?? company.settings?.techWindowDays ?? 2, workedCodes: workedCodesOf(cs.payload) });
      await db.updateCompany(cid, { ...(cs ? { name: cs.payload.name } : {}), settings });
    }
    // daily alerts: a technician's events go to the people who answer for him (alertSees)
    let alertMsgs = [];
    if (member.role === 'tech' && db.insertAlerts) {
      const alerts = plan.accepted.map((a) => alertOf({ ...a, at: validAt(a.at), by: String(a.by || member.display_name || '') })).filter(Boolean);
      if (alerts.length) {
        try {
          await db.insertAlerts(cid, alerts.map((al) => ({ company_id: cid, id: al.id, day: al.day, at: al.at, type: al.type, prio: al.prio, emp_id: al.emp, job_id: al.jobId || null, body: al })));
          alertMsgs = alertMessages(cid, alerts, await db.listMembers(cid), plan.teams);
          if (db.pruneAlerts && Math.random() < 0.05) await db.pruneAlerts(cid, isoDay(new Date(now().getTime() - ALERT_KEEP_DAYS * 86400000)));
        } catch { /* the change itself is stored; an alert is a convenience */ }
      }
    }
    // real-time: tell the rooms allowed to see each change that something changed (signals only, no data)
    if (db.broadcast) {
      try { await db.broadcast([...rtMessages(cid, plan.accepted.map((a) => ({ ...a, by: String(a.by || user.email || ''), deviceId: String(body.deviceId || a.deviceId || '') })), { teams: plan.teams }), ...alertMsgs]); } catch { /* polling still delivers the change */ }
    }
  }

  let after = Number.isFinite(body.since) ? Number(body.since) : null;
  let snapshot = null;
  if (after === null) {
    const s = await db.getSnapshot(cid);
    if (s) { snapshot = viewSnapshot(member, s.snapshot); after = s.seq; } else after = 0;
  }
  const limit = Math.max(1, Math.min(Number(body.limit) || 1000, 1000));
  const rows = await db.listActions(cid, after, limit);
  const fresh = body.since === null || body.since === undefined;
  const out = rows.filter((r) => fresh || r.device_id !== String(body.deviceId || ''))
    .map((r) => { const v = viewAction(member, { id: r.id, type: r.type, payload: r.payload }, { teams: plan.teams }); return v ? { ...r, payload: v.payload } : null; }).filter(Boolean);
  return json(200, {
    ok: true, role: member.role, dept: member.role === 'tech' ? null : deptOf(member), empId: member.emp_id || null, rooms: rtRoomsOf({ ...member, company_id: cid }),
    accepted: plan.accepted.map((a) => a.id), rejected: plan.rejected,
    snapshot, actions: out.map((r) => ({ id: r.id, type: r.type, payload: r.payload, at: r.at, by: r.by_name, deviceId: r.device_id, seq: r.seq })),
    cursor: rows.length ? rows[rows.length - 1].seq : after, hasMore: rows.length === limit, serverTime: now().toISOString(),
  });
}

// ---------------------------------------------------------------- daily alerts (read, mark read / handled)
//  { kind: 'alerts', day } or { kind: 'alerts', from, to } (at most 31 days) → the alerts this member receives, with his state
//  { kind: 'alert-state', ids: [...], state: 'read' | 'handled' } → his state of those alerts (only alerts he receives)
const ISO_D = /^\d{4}-\d{2}-\d{2}$/;
async function handleAlerts(db, { user, body, member, company, cid, now }) {
  if (member.role === 'tech') return json(403, { error: 'forbidden' });
  if (!db.listAlerts) return json(200, { ok: true, alerts: [], keepDays: ALERT_KEEP_DAYS });
  const teams = company.settings?.teams || {};
  if (body.kind === 'alert-state') {
    const ids = Array.isArray(body.ids) ? body.ids.filter((x) => typeof x === 'string' && x.length <= 120).slice(0, 500) : [];
    if (!ids.length || !ALERT_STATES.includes(body.state)) return json(400, { error: 'invalid' });
    const mine = (await db.getAlerts(cid, ids)).filter((r) => alertSees(member, r.body, teams));
    const at = now().toISOString();
    if (mine.length) await db.putAlertStates(mine.map((r) => ({ company_id: cid, alert_id: r.id, user_id: user.id, state: body.state, updated_at: at })));
    return json(200, { ok: true, ids: mine.map((r) => r.id), state: body.state });
  }
  const from = String(body.from || body.day || isoDay(now())), to = String(body.to || body.day || from);
  if (!ISO_D.test(from) || !ISO_D.test(to) || from > to || (Date.parse(to) - Date.parse(from)) / 86400000 > 31) return json(400, { error: 'invalid' });
  const rows = (await db.listAlerts(cid, from, to)).filter((r) => alertSees(member, r.body, teams));
  const states = rows.length ? await db.listAlertStates(cid, user.id, rows.map((r) => r.id)) : [];
  const st = new Map(states.map((s) => [s.alert_id, s.state]));
  return json(200, { ok: true, from, to, keepDays: ALERT_KEEP_DAYS, alerts: rows.slice(0, 2000).map((r) => ({ ...r.body, state: st.get(r.id) || 'new' })) });
}

// ---------------------------------------------------------------- sign-in without a session (one public company link)
// The phone holds the company's join key from the company QR / link. Without it nobody may try a number or a password.
//  · emp-login: technicians type their employee number only (their app holds no salary, bank or other private data).
//    The account is made on the first sign-in. People with an office account must use their password instead.
//  · pin-login: office staff type their employee number and their own password (5 wrong tries lock the account).
const PUBLIC_ADMIN = new Set(['emp-login', 'pin-login']);
/** The company's people as the server knows them: the last snapshot plus the people changes logged after it. */
async function peopleOf(db, cid) {
  const s = await db.getSnapshot(cid);
  const byId = new Map((s?.snapshot?.data?.employees || []).filter((e) => e && typeof e.id === 'string').map((e) => [e.id, e]));
  let after = s?.seq ?? 0;
  for (let page = 0; page < 20; page++) {
    const rows = await db.listActions(cid, after, 1000);
    for (const r of rows) {
      const p = r.payload || {};
      if (r.type === 'emp/save' && typeof p.id === 'string') byId.set(p.id, { ...(byId.get(p.id) || {}), ...p });
      else if (r.type === 'emp/delete' && typeof p.id === 'string') byId.delete(p.id);
      else if (r.type === 'import/apply') for (const e of p.employees || []) if (e && typeof e.id === 'string') byId.set(e.id, { ...(byId.get(e.id) || {}), ...e });
    }
    if (rows.length < 1000) break;
    after = rows[rows.length - 1].seq;
  }
  return [...byId.values()];
}
async function handlePublic(db, body) {
  const cid = String(body.companyId || '');
  const company = cid && (await db.getCompany(cid));
  const key = company?.settings?.joinKey;
  if (!key || !sameText(key, String(body.join || ''))) return json(403, { error: 'bad-join' });
  const no = normNo(body.empNo);
  if (!no || no.length > 40) return json(400, { error: 'no-number' });
  const people = await peopleOf(db, cid);
  const e = people.find((x) => x.active !== false && normNo(x.empNo) === no);
  const pins = await db.listPins(cid);
  if (body.action === 'emp-login') {
    if (!e) return json(404, { error: 'not-found' });
    const members = await db.listMembers(cid);
    if (members.some((m) => m.emp_id === e.id && m.role !== 'tech')) return json(403, { error: 'office-account' });
    let row = pins.find((r) => r.emp_id === e.id);
    let member = row && (await db.getMember(cid, row.user_id));
    const name = { en: String(e.name?.en || e.name || '').slice(0, 120), ar: String(e.name?.ar || e.name || '').slice(0, 120) };
    if (!row || !member) {
      const u = await db.findOrCreateUser(await pinEmail(cid, e.id), `${randomHex(24)}Aa1!`);
      if (!u) return json(500, { error: 'user-create-failed' });
      member = await db.getMember(cid, u.id);
      if (member && member.role !== 'tech') return json(403, { error: 'office-account' });
      if (!member) {
        await db.upsertMember({ company_id: cid, user_id: u.id, role: 'tech', emp_id: e.id, dept: 'mgmt', display_name: name.en || name.ar || e.id, email: null });
        member = await db.getMember(cid, u.id);
      }
      // No PIN for technicians: a random secret nobody knows fills the column.
      row = { company_id: cid, emp_id: e.id, user_id: u.id, emp_no: String(e.empNo || '').slice(0, 40), name, pin_hash: await pinHashOf(randomHex(16)), fails: 0, must_change: false, updated_at: new Date().toISOString() };
      await db.putPin(row);
    }
    const session = await db.pinSession(row.user_id);
    return json(200, { session, membership: { ...member, company_name: company.name || null } });
  }
  // pin-login: office staff, employee number + own password
  const row0 = pins.find((r) => (e && r.emp_id === e.id) || normNo(r.emp_no) === no);
  const row = row0 && (await db.pinAttempt(cid, row0.emp_id)); // counted before it is checked
  if (!row) return json(404, { error: 'no-account' });
  const member = await db.getMember(cid, row.user_id);
  if (!member) return json(403, { error: 'not-a-member' });
  if (member.role === 'tech') return json(403, { error: 'use-number' });
  if (row.fails > PIN_FAILS_MAX) return json(423, { error: 'locked' });
  if (!(await pinMatches(row.pin_hash, body.password))) {
    const left = Math.max(0, PIN_FAILS_MAX - row.fails);
    return json(left ? 401 : 423, { error: left ? 'bad-password' : 'locked', left });
  }
  await db.putPin({ ...row, fails: 0, updated_at: new Date().toISOString() });
  const session = await db.pinSession(row.user_id);
  return json(200, { session, mustChange: !!row.must_change, membership: { ...member, company_name: company.name || null } });
}

// ---------------------------------------------------------------- ops-admin
export async function handleAdmin(db, req) {
  if (req.method === 'POST') {
    const peek = await readBody(req.clone());
    if (peek && PUBLIC_ADMIN.has(peek.action)) return handlePublic(db, peek);
  }
  const g = await guard(db, req);
  if (g.res) return g.res;
  const { user, body } = g;
  const requireAdmin = async (cid) => { const m = await db.getMember(String(cid || ''), user.id); return m && m.role === 'admin' ? m : null; };
  switch (body.action) {
    case 'me':
      return json(200, { user: { id: user.id, email: user.email }, memberships: await db.getMemberships(user.id) });
    case 'bootstrap': {
      const c = body.company || {};
      if (!c.id || !/^[\w-]{2,64}$/.test(c.id)) return json(400, { error: 'bad-company-id' });
      const existing = await db.getCompany(c.id);
      if (existing) {
        const m = await db.getMember(c.id, user.id);
        return m?.role === 'admin' ? json(200, { ok: true, existing: true }) : json(409, { error: 'company-exists' });
      }
      await db.createCompany({ id: c.id, name: c.name || {}, settings: { techWindowDays: c.settings?.techWindowDays ?? 2 }, created_by: user.id });
      await db.upsertMember({ company_id: c.id, user_id: user.id, role: 'admin', dept: 'mgmt', emp_id: null, display_name: body.displayName || user.email, email: user.email });
      return json(200, { ok: true });
    }
    case 'members': {
      if (!(await requireAdmin(body.companyId))) return json(403, { error: 'forbidden' });
      const pins = (await db.listPins(body.companyId)).map((r) => ({ empId: r.emp_id, userId: r.user_id, mustChange: !!r.must_change, locked: r.fails >= PIN_FAILS_MAX }));
      return json(200, { members: await db.listMembers(body.companyId), pins });
    }
    case 'accounts': { // new PIN accounts (or new PINs) for these people; the PINs are returned once, only to the admin
      if (!(await requireAdmin(body.companyId))) return json(403, { error: 'forbidden' });
      const cid = String(body.companyId);
      const people = Array.isArray(body.people) ? body.people : [];
      if (!people.length || people.length > 500) return json(400, { error: 'bad-people' });
      if (!people.every((x) => x && typeof x.empId === 'string' && /^[\w.-]{1,80}$/.test(x.empId) && ['tech', 'office'].includes(x.kind))) return json(400, { error: 'bad-people' });
      const company = await db.getCompany(cid);
      let join = company?.settings?.joinKey;
      if (!join) { join = randomHex(16); await db.updateCompany(cid, { settings: { ...(company?.settings || {}), joinKey: join } }); }
      const taken = new Set(), accounts = [];
      for (const x of people) {
        const pin = newPin(taken);
        const u = await db.findOrCreateUser(await pinEmail(cid, x.empId), `${randomHex(24)}Aa1!`);
        if (!u) return json(500, { error: 'user-create-failed' });
        const old = await db.getMember(cid, u.id);
        const name = x.name && typeof x.name === 'object' ? { en: String(x.name.en || '').slice(0, 120), ar: String(x.name.ar || '').slice(0, 120) } : { en: String(x.name || '').slice(0, 120), ar: String(x.name || '').slice(0, 120) };
        if (!old) await db.upsertMember({ company_id: cid, user_id: u.id, role: x.kind === 'tech' ? 'tech' : 'viewer', emp_id: x.empId, dept: x.kind === 'tech' ? 'mgmt' : 'ops', display_name: name.en || name.ar || x.empId, email: null });
        await db.putPin({ company_id: cid, emp_id: x.empId, user_id: u.id, emp_no: String(x.empNo || '').slice(0, 40), name, pin_hash: await pinHashOf(pin), fails: 0, must_change: true, updated_at: new Date().toISOString() });
        accounts.push({ empId: x.empId, pin });
      }
      return json(200, { ok: true, accounts, join });
    }
    case 'join-key': { // the company link / QR for everyone (made once, kept)
      if (!(await requireAdmin(body.companyId))) return json(403, { error: 'forbidden' });
      const cid = String(body.companyId);
      const company = await db.getCompany(cid);
      let join = company?.settings?.joinKey;
      if (!join) { join = randomHex(16); await db.updateCompany(cid, { settings: { ...(company?.settings || {}), joinKey: join } }); }
      return json(200, { join });
    }
    case 'pin-change': { // the signed-in office person chooses his own password
      const cid = String(body.companyId || '');
      const m = cid && (await db.getMember(cid, user.id));
      const row = m?.emp_id && (await db.getPin(cid, m.emp_id));
      if (!row || row.user_id !== user.id) return json(403, { error: 'forbidden' });
      if (passWeak(body.password, row.emp_no)) return json(400, { error: 'weak-password' });
      await db.putPin({ ...row, pin_hash: await pinHashOf(String(body.password)), must_change: false, fails: 0, updated_at: new Date().toISOString() });
      return json(200, { ok: true });
    }
    case 'invite': {
      if (!(await requireAdmin(body.companyId))) return json(403, { error: 'forbidden' });
      const email = String(body.email || '').trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json(400, { error: 'bad-email' });
      if (!ROLES.includes(body.role)) return json(400, { error: 'bad-role' });
      if (body.role === 'tech' && !body.empId) return json(400, { error: 'tech-needs-employee' });
      if (body.dept !== undefined && body.dept !== null && !DEPTS.includes(body.dept)) return json(400, { error: 'bad-dept' });
      if (body.password && String(body.password).length < 8) return json(400, { error: 'weak-password' });
      const u = await db.findOrCreateUser(email, body.password);
      if (!u) return json(400, { error: 'user-create-failed' });
      await db.upsertMember({ company_id: body.companyId, user_id: u.id, role: body.role, emp_id: body.empId ? String(body.empId) : null, dept: body.role === 'tech' || body.role === 'admin' ? 'mgmt' : (body.dept || 'mgmt'), display_name: body.displayName || email, email });
      return json(200, { ok: true, userId: u.id, created: !!u.created });
    }
    case 'remove': {
      if (!(await requireAdmin(body.companyId))) return json(403, { error: 'forbidden' });
      const members = await db.listMembers(body.companyId);
      const target = members.find((m) => m.user_id === body.userId);
      if (!target) return json(404, { error: 'not-found' });
      if (target.role === 'admin' && members.filter((m) => m.role === 'admin').length <= 1) return json(400, { error: 'last-admin' });
      await db.removeMember(body.companyId, body.userId);
      if (target.emp_id) { const pin = await db.getPin(body.companyId, target.emp_id); if (pin?.user_id === target.user_id) await db.deletePin(body.companyId, target.emp_id); }
      return json(200, { ok: true });
    }
    default: return json(400, { error: 'unknown-action' });
  }
}
