// HTTP handlers for the two Edge Functions. Storage goes through a small adapter interface so the same code runs
// against Postgres (pg-adapter.js, in Supabase) and an in-memory database (tests).
//
// Adapter: getUser(jwt) · getMember(cid, uid) · getMemberships(uid) · getCompany(cid) · createCompany(c) · updateCompany(cid, patch)
//          upsertMember(m) · listMembers(cid) · removeMember(cid, uid) · findOrCreateUser(email, password)
//          getLocks(cid) · setLocks(cid, locks) · insertActions(cid, rows) · listActions(cid, afterSeq, limit) · maxSeq(cid)
//          getSnapshot(cid) · putSnapshot(cid, seq, snapshot, uid)
//          broadcast(messages) (optional: Supabase Realtime REST; failures never fail a sync)
import { planBatch, ROLES, MAX_BATCH, DEPTS, deptOf, viewAction, viewSnapshot, rtMessages, rtRoomsOf, teamsFromEmployees, workedCodesOf } from './sync-logic.js';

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
    await db.setLocks(cid, (snap.data.locks || []).map((l) => ({ from: l.from, to: l.to })));
    // the team directory and working-day codes the server needs to check day requests (no names, no pay)
    await db.updateCompany(cid, { name: snap.company.name, settings: { ...(company.settings || {}), techWindowDays: snap.company.techWindowDays ?? company.settings?.techWindowDays ?? 2, teams: teamsFromEmployees(snap.data.employees), workedCodes: workedCodesOf(snap.company) } });
    return json(200, { ok: true, seq });
  }

  const actions = Array.isArray(body.actions) ? body.actions : [];
  if (actions.length > MAX_BATCH) return json(413, { error: 'batch-too-large', max: MAX_BATCH });
  const today = isoDay(now());
  const teams = company.settings?.teams || {};
  const plan = planBatch({ member, actions, locks: await db.getLocks(cid), today, techWindowDays: company.settings?.techWindowDays ?? 2, teams, workedCodes: company.settings?.workedCodes || ['P'] });
  if (plan.accepted.length) {
    const validAt = (x) => (typeof x === 'string' && !Number.isNaN(Date.parse(x)) ? x : now().toISOString());
    await db.insertActions(cid, plan.accepted.map((a) => ({ id: a.id, company_id: cid, device_id: String(body.deviceId || a.deviceId || ''), user_id: user.id, type: a.type, payload: a.payload, at: validAt(a.at), by_name: String(a.by || user.email || '').slice(0, 200) })));
    await db.setLocks(cid, plan.locks);
    const cs = plan.accepted.filter((a) => a.type === 'company/save').pop();
    const teamsChanged = JSON.stringify(plan.teams) !== JSON.stringify(teams);
    if (cs || teamsChanged) {
      const settings = { ...(company.settings || {}), teams: plan.teams };
      if (cs) Object.assign(settings, { techWindowDays: cs.payload.techWindowDays ?? company.settings?.techWindowDays ?? 2, workedCodes: workedCodesOf(cs.payload) });
      await db.updateCompany(cid, { ...(cs ? { name: cs.payload.name } : {}), settings });
    }
    // real-time: tell the rooms allowed to see each change that something changed (signals only, no data)
    if (db.broadcast) {
      try { await db.broadcast(rtMessages(cid, plan.accepted.map((a) => ({ ...a, by: String(a.by || user.email || ''), deviceId: String(body.deviceId || a.deviceId || '') })), { teams: plan.teams })); } catch { /* polling still delivers the change */ }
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

// ---------------------------------------------------------------- ops-admin
export async function handleAdmin(db, req) {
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
      return json(200, { members: await db.listMembers(body.companyId) });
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
      return json(200, { ok: true });
    }
    default: return json(400, { error: 'unknown-action' });
  }
}
