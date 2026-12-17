// In-memory stand-in for Supabase (auth + the ops_* tables) used by tests and the local mock server.
import { randomUUID } from 'node:crypto';

export function memoryAdapter() {
  const users = new Map(); // id -> {id,email,password}
  const tokens = new Map(); // access token -> user id
  const refresh = new Map(); // refresh token -> user id
  const companies = new Map();
  const members = []; // {company_id,user_id,role,emp_id,display_name}
  const locks = new Map();
  const actions = []; // {seq,...}
  const snapshots = new Map();
  const pins = new Map(); // `${cid}|${emp}` -> row
  const alerts = new Map(); // `${cid}|${id}` -> row
  const alertStates = new Map(); // `${cid}|${id}|${uid}` -> row
  let seq = 0;
  const broadcasts = []; // realtime messages the server sent (signals only)
  let broadcastFails = false;
  const broadcastListeners = [];

  const issue = (u) => { const token = `tok_${randomUUID()}`; const rt = `ref_${randomUUID()}`; tokens.set(token, u.id); refresh.set(rt, u.id); return { id: u.id, email: u.email, token, refresh: rt }; };
  const addUser = (email, password) => { const u = { id: randomUUID(), email: email.toLowerCase(), password }; users.set(u.id, u); return issue(u); };
  const byEmail = (email) => [...users.values()].find((u) => u.email === email.toLowerCase());

  return {
    // --- test / mock-auth helpers
    addUser,
    signIn(email, password) { const u = byEmail(email); return u && u.password === password ? issue(u) : null; },
    refresh(rt) { const id = refresh.get(rt); if (!id) return null; refresh.delete(rt); return issue(users.get(id)); },
    revoke(token) { tokens.delete(token); },
    actionCount: (cid) => actions.filter((a) => a.company_id === cid).length,
    company: (cid) => companies.get(cid),
    broadcasts,
    failBroadcast(v = true) { broadcastFails = v; },
    onBroadcast(fn) { broadcastListeners.push(fn); },
    // --- adapter interface
    async getUser(jwt) { const id = tokens.get(jwt); const u = id && users.get(id); return u ? { id: u.id, email: u.email } : null; },
    async getMember(cid, uid) { return members.find((m) => m.company_id === cid && m.user_id === uid) || null; },
    async getMemberships(uid) { return members.filter((m) => m.user_id === uid).map((m) => ({ ...m, company_name: companies.get(m.company_id)?.name || null })); },
    async getCompany(cid) { return companies.get(cid) || null; },
    async createCompany(c) { companies.set(c.id, { ...c }); },
    async updateCompany(cid, patch) { companies.set(cid, { ...companies.get(cid), ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) }); },
    async upsertMember(m) { const i = members.findIndex((x) => x.company_id === m.company_id && x.user_id === m.user_id); if (i >= 0) members[i] = { ...m }; else members.push({ ...m }); },
    async listMembers(cid) { return members.filter((m) => m.company_id === cid).map((m) => ({ ...m, email: users.get(m.user_id)?.email })); },
    async removeMember(cid, uid) { const i = members.findIndex((m) => m.company_id === cid && m.user_id === uid); if (i >= 0) members.splice(i, 1); },
    async findOrCreateUser(email, password) { const u = byEmail(email); if (u) return { id: u.id, created: false }; if (!password) return null; const n = addUser(email, password); return { id: n.id, created: true }; },
    async getLocks(cid) { return locks.get(cid) || []; },
    async setLocks(cid, l) { locks.set(cid, l.map((x) => ({ from: x.from, to: x.to }))); },
    async insertActions(cid, rows) { for (const r of rows) if (!actions.some((a) => a.company_id === cid && a.id === r.id)) actions.push({ ...structuredClone(r), seq: ++seq }); },
    async listActions(cid, after, limit) { return actions.filter((a) => a.company_id === cid && a.seq > after).sort((a, b) => a.seq - b.seq).slice(0, limit).map((a) => structuredClone(a)); },
    async maxSeq(cid) { return actions.filter((a) => a.company_id === cid).reduce((m, a) => Math.max(m, a.seq), 0); },
    async getSnapshot(cid) { return snapshots.get(cid) || null; },
    async broadcast(messages) { if (broadcastFails) throw new Error('realtime down'); broadcasts.push(...structuredClone(messages)); for (const fn of broadcastListeners) fn(structuredClone(messages)); },
    async putSnapshot(cid, s, snapshot, uid) { snapshots.set(cid, { seq: s, snapshot: structuredClone(snapshot), updated_by: uid }); },
    async getPin(cid, emp) { const r = pins.get(`${cid}|${emp}`); return r ? structuredClone(r) : null; },
    async listPins(cid) { return [...pins.values()].filter((r) => r.company_id === cid).map((r) => structuredClone(r)); },
    async putPin(row) { pins.set(`${row.company_id}|${row.emp_id}`, structuredClone(row)); },
    async deletePin(cid, emp) { pins.delete(`${cid}|${emp}`); },
    async pinAttempt(cid, emp) { const r = pins.get(`${cid}|${emp}`); if (!r) return null; r.fails += 1; return structuredClone(r); },
    async pinSession(uid) { const u = users.get(uid); const t = issue(u); return { access_token: t.token, refresh_token: t.refresh, token_type: 'bearer', expires_in: 3600, user: { id: u.id, email: u.email } }; },
    pinRow: (cid, emp) => pins.get(`${cid}|${emp}`),
    alertRows: (cid) => [...alerts.values()].filter((r) => r.company_id === cid).map((r) => structuredClone(r)),
    async insertAlerts(cid, rows) { for (const r of rows) if (!alerts.has(`${cid}|${r.id}`)) alerts.set(`${cid}|${r.id}`, structuredClone(r)); },
    async listAlerts(cid, from, to) { return [...alerts.values()].filter((r) => r.company_id === cid && r.day >= from && r.day <= to).sort((a, b) => (a.at < b.at ? -1 : 1)).map((r) => structuredClone(r)); },
    async getAlerts(cid, ids) { return ids.map((id) => alerts.get(`${cid}|${id}`)).filter(Boolean).map((r) => structuredClone(r)); },
    async pruneAlerts(cid, before) { for (const [k, r] of alerts) if (r.company_id === cid && r.day < before) alerts.delete(k); },
    async listAlertStates(cid, uid, ids) { return ids.map((id) => alertStates.get(`${cid}|${id}|${uid}`)).filter(Boolean).map((r) => structuredClone(r)); },
    async putAlertStates(rows) { for (const r of rows) { const k = `${r.company_id}|${r.alert_id}|${r.user_id}`; const old = alertStates.get(k); if (old?.state === 'handled' && r.state === 'read') continue; alertStates.set(k, structuredClone(r)); } },
  };
}
