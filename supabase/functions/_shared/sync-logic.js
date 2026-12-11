// Server-side rules for ops.html cloud sync. Pure JS (runs in Supabase Edge Functions/Deno and in Node tests).
// Mirrors OpsCore.authorize in ops/src/core.js — the server is the real enforcement point.

export const SYNCABLE = new Set(['emp/save', 'emp/delete', 'job/save', 'job/delete', 'job/thread', 'fleet/set', 'crew/status', 'job/tbm', 'ts/set', 'ts/bulk', 'lock/add', 'lock/remove', 'import/apply', 'company/save']);
const SUPERVISOR = new Set(['emp/save', 'emp/delete', 'job/save', 'job/delete', 'job/thread', 'fleet/set', 'crew/status', 'job/tbm', 'ts/set', 'ts/bulk', 'lock/add', 'lock/remove', 'import/apply']);
export const ROLES = ['admin', 'supervisor', 'viewer', 'tech'];
export const MAX_BATCH = 500;

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const dayDiff = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
export const isLocked = (locks, date) => locks.some((l) => date >= l.from && date <= l.to);

export function authorizeAction(member, a, { today, techWindowDays = 2 } = {}) {
  if (!a || typeof a !== 'object' || typeof a.id !== 'string' || !a.id || typeof a.type !== 'string' || !a.payload || typeof a.payload !== 'object') return { ok: false, reason: 'invalid' };
  if (!SYNCABLE.has(a.type)) return { ok: false, reason: 'unsupported' };
  if (a.type === 'ts/set' && (!ISO.test(a.payload.date || '') || !a.payload.emp)) return { ok: false, reason: 'invalid' };
  switch (member?.role) {
    case 'admin': return { ok: true };
    case 'supervisor': return SUPERVISOR.has(a.type) ? { ok: true } : { ok: false, reason: 'forbidden' };
    case 'tech': {
      if (a.type !== 'ts/set' || !member.emp_id || a.payload.emp !== member.emp_id) return { ok: false, reason: 'forbidden' };
      const back = dayDiff(a.payload.date, today);
      // one day ahead tolerated: device local date may be ahead of server UTC date
      if (back < -1 || back > techWindowDays) return { ok: false, reason: 'window' };
      return { ok: true };
    }
    default: return { ok: false, reason: 'forbidden' };
  }
}

/** Decide which actions of a batch to store. Lock changes earlier in the batch apply to later actions. */
export function planBatch({ member, actions, locks, today, techWindowDays = 2 }) {
  let cur = locks.map((l) => ({ from: l.from, to: l.to }));
  const accepted = [], rejected = [];
  for (const a of actions) {
    const auth = authorizeAction(member, a, { today, techWindowDays });
    if (!auth.ok) { rejected.push({ id: a?.id ?? null, reason: auth.reason }); continue; }
    let out = a;
    if (a.type === 'ts/set' && isLocked(cur, a.payload.date)) { rejected.push({ id: a.id, reason: 'locked' }); continue; }
    if (a.type === 'ts/bulk') {
      const items = (a.payload.items || []).filter((it) => it && ISO.test(it.date || '') && !isLocked(cur, it.date));
      if (!items.length) { rejected.push({ id: a.id, reason: 'locked' }); continue; }
      out = { ...a, payload: { ...a.payload, items } };
    }
    if (a.type === 'import/apply') out = { ...a, payload: { ...a.payload, entries: (a.payload.entries || []).filter((it) => it && !isLocked(cur, it.date)) } };
    if (a.type === 'lock/add') { if (!ISO.test(a.payload.from || '') || !ISO.test(a.payload.to || '')) { rejected.push({ id: a.id, reason: 'invalid' }); continue; } cur = [...cur, { from: a.payload.from, to: a.payload.to }]; }
    if (a.type === 'lock/remove') cur = cur.filter((l) => !(l.from === a.payload.from && l.to === a.payload.to));
    accepted.push(out);
  }
  return { accepted, rejected, locks: cur };
}
