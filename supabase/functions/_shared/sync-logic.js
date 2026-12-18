// Server-side rules for ops.html cloud sync. Pure JS (runs in Supabase Edge Functions/Deno and in Node tests).
// Mirrors OpsCore.authorize in ops/src/core.js — the server is the real enforcement point.

export const WS_ACTIONS = ['eq/save', 'eq/import', 'eq/delete', 'cert/save', 'cert/delete', 'maint/save', 'maint/delete', 'prep/save', 'prep/delete'];
// ERP stage 2: crew certificates and leave (same list as OpsCore.CREW_ACTIONS)
export const CREW_ACTIONS = ['ccert/save', 'ccert/delete', 'ccert/import', 'ccert/submit', 'leave/request', 'leave/save', 'leave/decide', 'leave/delete'];
// ERP stage 3: finance & invoicing, payroll, clients / contracts / CRM (same lists as OpsCore.FIN_ACTIONS / CRM_ACTIONS)
export const FIN_ACTIONS = ['contract/save', 'contract/delete', 'contract/import', 'invoice/save', 'invoice/delete', 'invoice/pay', 'invoice/import', 'payroll/save', 'payroll/status', 'payroll/delete', 'pay/import'];
export const CRM_ACTIONS = ['contact/save', 'contact/delete', 'contact/import', 'activity/save', 'activity/delete'];
// Field updates from the job (same lists as OpsCore.FIELD_ACTIONS …): progress, delay, safety (opens an HSE report), help.
export const FIELD_ACTIONS = ['jobu/save', 'hsr/save'];
export const JOBU_KINDS = ['progress', 'delay', 'hse', 'help', 'start', 'finish'];
export const PHASES = ['rigup', 'pickup', 'running', 'cementing', 'rigdown', 'other'];
export const DELAY_REASONS = ['weather', 'rig', 'equipment', 'client', 'waiting', 'other'];
export const HSE_TYPES = ['incident', 'nearMiss', 'observation'];
export const HELP_ITEMS = { tool: ['tongs', 'elevator', 'slips', 'torque', 'spares', 'other'], spare: ['dies', 'seals', 'couplings', 'hoses', 'other'], person: ['supervisor', 'operator', 'mechanic', 'medic', 'other'] };
export const HSR_STATUSES = ['Open', 'Reviewed', 'Closed'];
// ERP stage 3: the HSE register (same lists and checks as OpsCore.HSE_* / hsrOk in ops/src/core.js; a test keeps them equal).
export const HSE_ACTIONS = ['hsr/save', 'hsr/delete'];
export const HSE_SEVERITY = ['low', 'medium', 'high', 'critical'];
export const HSE_CATS = ['pinch', 'dropped', 'lifting', 'pressure', 'slips', 'handTools', 'ppe', 'housekeeping', 'vehicle', 'h2s', 'electrical', 'fire', 'environment', 'health', 'other'];
export const HSE_INJURY = ['none', 'firstAid', 'medical', 'restricted', 'lostTime', 'fatality'];
export const HSE_OBS = ['unsafeAct', 'unsafeCondition', 'good'];
const HSR_TEXT = { title: 120, location: 120, description: 2000, immediate: 1000, rootCause: 2000, note: 500, reportedBy: 80, ref: 40, jobId: 80, wbs: 80, site: 80, emp: 80, time: 5 };
const strOk = (x, n) => x === undefined || x === null || (typeof x === 'string' && x.length <= n);
export const hsaOk = (a) => !!a && typeof a.id === 'string' && !!a.id && a.id.length <= 80 && typeof a.text === 'string' && !!a.text.trim() && a.text.length <= 300
  && strOk(a.owner, 80) && (a.due === undefined || a.due === '' || /^\d{4}-\d{2}-\d{2}$/.test(a.due)) && (a.done === undefined || typeof a.done === 'boolean') && strOk(a.doneAt, 40) && strOk(a.doneBy, 80);
/** A whole HSE report written or edited in the office (hsr/save with a type). */
export function hsrOk(p) {
  if (!p || typeof p.id !== 'string' || !p.id || p.id.length > 80 || !HSE_TYPES.includes(p.type) || !/^\d{4}-\d{2}-\d{2}$/.test(p.date || '')) return false;
  if (!HSR_STATUSES.includes(p.status || 'Open')) return false;
  for (const [k, n] of Object.entries(HSR_TEXT)) if (!strOk(p[k], n)) return false;
  if (p.time && !/^\d{2}:\d{2}$/.test(p.time)) return false;
  if (p.severity !== undefined && p.severity !== '' && !HSE_SEVERITY.includes(p.severity)) return false;
  if (p.category !== undefined && p.category !== '' && !HSE_CATS.includes(p.category)) return false;
  if (p.injury !== undefined && p.injury !== '' && !HSE_INJURY.includes(p.injury)) return false;
  if (p.obs !== undefined && p.obs !== '' && !HSE_OBS.includes(p.obs)) return false;
  if (p.lostDays !== undefined && p.lostDays !== null && !(Number.isInteger(p.lostDays) && p.lostDays >= 0 && p.lostDays <= 3650)) return false;
  if (p.actions !== undefined && !(Array.isArray(p.actions) && p.actions.length <= 30 && p.actions.every(hsaOk) && new Set(p.actions.map((a) => a.id)).size === p.actions.length)) return false;
  if (p.photo !== undefined && p.photo !== null && !certPhotoOk(p.photo)) return false;
  return p.status !== 'Closed' || (p.actions || []).every((a) => a.done);
}
/** A review of a report: status (and a note) only. */
export const hsrReviewOk = (p) => !!p && typeof p.id === 'string' && !!p.id && HSR_STATUSES.includes(p.status) && strOk(p.note, 500) && p.type === undefined;
// Day-edit approvals: a technician asks to change one of his days; his team's supervisor or direct approver decides.
export const TSREQ_ACTIONS = ['tsreq/save', 'tsreq/decide'];
export const TSREQ_STATUSES = ['Pending', 'Approved', 'Rejected', 'Cancelled'];
// Period timesheet (same as OpsCore TPER_*): the technician's own record of his days (tday/set) never changes the
// official record; he sends his period (tper/submit); his approver approves (values → official record, period locked
// for him) or returns it with a reason (tper/decide); only an admin reopens an approved period (tper/reopen).
// The server keeps each person's period states in ops_companies.settings.periods: { empId: { from: [status, to] } }.
export const TPER_ACTIONS = ['tday/set', 'tper/submit', 'tper/decide', 'tper/reopen'];
export const TPER_STATUSES = ['draft', 'submitted', 'approved', 'partial', 'returned'];
const TPER_CLOSED = ['submitted', 'approved', 'partial'];
const TPER_DONE = ['approved', 'partial'];
const txtOk = (x, n = 300) => x === undefined || (typeof x === 'string' && x.length <= n);
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const spanDays = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
export const tdayOk = (p) => !!p && typeof p.emp === 'string' && !!p.emp && ISO_DAY.test(p.date || '') && typeof p.c === 'string' && p.c.length <= 12 && txtOk(p.note);
export const tperOk = (p) => !!p && typeof p.id === 'string' && typeof p.emp === 'string' && !!p.emp && ISO_DAY.test(p.from || '') && ISO_DAY.test(p.to || '') && p.from <= p.to && p.id === `${p.emp}:${p.from}` && spanDays(p.from, p.to) <= 62;
export function tperDecideOk(p) {
  if (!tperOk(p) || !['approve', 'return'].includes(p.decision) || !txtOk(p.reason)) return false;
  if (p.decision === 'return' && !String(p.reason || '').trim()) return false;
  if (p.days !== undefined && (!Array.isArray(p.days) || p.days.length > 63)) return false;
  return (p.days || []).every((x) => x && ISO_DAY.test(x.date || '') && x.date >= p.from && x.date <= p.to && typeof x.c === 'string' && x.c.length <= 12 && txtOk(x.note));
}
export const tperReopenOk = (p) => tperOk(p) && typeof p.reason === 'string' && !!p.reason.trim() && p.reason.length <= 300;
/** The period directory from saved period records (snapshot upload). */
export const periodsFromData = (list) => {
  const out = {};
  for (const r of list || []) if (r && typeof r.emp === 'string' && ISO_DAY.test(r.from || '') && TPER_STATUSES.includes(r.status)) (out[r.emp] ??= {})[r.from] = [r.status, r.to];
  return out;
};
const periodAt = (periods, emp, date) => { for (const [from, [st, to]] of Object.entries(periods?.[emp] || {})) if (date >= from && date <= to) return st; return 'draft'; };
const periodState = (periods, emp, from) => periods?.[emp]?.[from]?.[0] || 'draft';
/** Is this person's day closed by an approved period? */
export const empLocked = (periods, emp, date) => TPER_DONE.includes(periodAt(periods, emp, date));
const withPeriod = (periods, emp, from, to, st) => { const mine = { ...(periods[emp] || {}), [from]: [st, to] }; const keep = Object.keys(mine).sort().slice(-24); return { ...periods, [emp]: Object.fromEntries(keep.map((k) => [k, mine[k]])) }; };
// Teams (same as OpsCore.TEAMS): field technicians belong to Operations; workshop technicians to Workshop AND Operations.
export const TEAMS = ['operations', 'workshop', 'office'];
export const teamOf = (e) => (TEAMS.includes(e?.team) ? e.team : e?.role === 'Workshop' ? 'workshop' : e?.role === 'Office' ? 'office' : 'operations');
export const teamsOf = (t) => (t === 'workshop' ? ['workshop', 'operations'] : t === 'operations' ? ['operations'] : []);
const DEPT_TEAM = { ops: 'operations', workshop: 'workshop' };
/** A day-edit request from the phone (same check as OpsCore.tsReqOk). */
export function tsReqOk(p) {
  if (!p || typeof p.id !== 'string' || !p.id || typeof p.emp !== 'string' || !p.emp || !/^\d{4}-\d{2}-\d{2}$/.test(p.date || '')) return false;
  if (!p.entry || typeof p.entry !== 'object' || typeof p.entry.c !== 'string' || !p.entry.c || p.entry.c.length > 12) return false;
  if (p.old !== null && p.old !== undefined && typeof p.old !== 'object') return false;
  if (p.note !== undefined && (typeof p.note !== 'string' || p.note.length > 300)) return false;
  return p.status === undefined || p.status === 'Pending';
}
export const tsDecideOk = (p) => !!p && typeof p.id === 'string' && !!p.id && typeof p.emp === 'string' && !!p.emp && /^\d{4}-\d{2}-\d{2}$/.test(p.date || '') && ['Approved', 'Rejected'].includes(p.status) && (p.note === undefined || (typeof p.note === 'string' && p.note.length <= 300));
/** The team directory the server keeps in ops_companies.settings.teams: { empId: [team, directApproverEmpId, backupApproverEmpId] }. */
/** Attendance codes that count as a working day (Start / Finish may set them directly). */
export const workedCodesOf = (co) => { const l = (co?.lists?.attendanceCodes || []).filter((x) => x && x.worked).map((x) => String(x.code)); return l.length ? l : ['P']; };
export const teamsFromEmployees = (list) => Object.fromEntries((list || []).filter((e) => e && typeof e.id === 'string').map((e) => [e.id, [teamOf(e), typeof e.approver === 'string' ? e.approver : '', ...(typeof e.approver2 === 'string' && e.approver2 ? [e.approver2] : [])]]));
/** The directory after one stored action (people saved, deleted or imported). */
export function applyTeams(teams, a) {
  const p = a?.payload || {};
  if (a?.type === 'emp/save' && typeof p.id === 'string') return { ...teams, ...teamsFromEmployees([p]) };
  if (a?.type === 'emp/delete' && typeof p.id === 'string') { const t = { ...teams }; delete t[p.id]; return t; }
  if (a?.type === 'import/apply' && (p.employees || []).length) return { ...teams, ...teamsFromEmployees(p.employees) };
  return teams;
}
const teamOfId = (teams, empId) => teams?.[empId]?.[0] || 'operations';
/** May this office member see this person's day requests? Operations: every technician; workshop: the workshop team. */
export function seesPerson(member, empId, teams) {
  if (isFullReader(member)) return true;
  const team = DEPT_TEAM[deptOf(member)];
  return team ? teamsOf(teamOfId(teams, empId)).includes(team) : true;
}
/** May this member approve or reject this person's day request? Admins, management, the person's direct approver
 *  (a supervisor linked to that employee), or a supervisor of one of the person's teams. */
export function canDecide(member, empId, teams) {
  if (member?.role === 'admin') return true;
  if (member?.role !== 'supervisor') return false;
  if (deptOf(member) === 'mgmt') return true;
  const [, ap, ap2] = teams?.[empId] || [];
  if (member.emp_id && (ap === member.emp_id || ap2 === member.emp_id)) return true; // direct or backup approver
  const team = DEPT_TEAM[deptOf(member)];
  return !!team && teamOfId(teams, empId) === team; // Operations approves field technicians, the Workshop its own staff
}
export const SYNCABLE = new Set([...TPER_ACTIONS, 'emp/save', 'emp/delete', 'job/save', 'job/delete', 'job/thread', 'fleet/set', 'crew/status', 'job/tbm', 'ts/set', 'ts/bulk', 'lock/add', 'lock/remove', 'import/apply', 'company/save', ...WS_ACTIONS, ...CREW_ACTIONS, ...FIN_ACTIONS, ...CRM_ACTIONS, ...FIELD_ACTIONS, 'hsr/delete', ...TSREQ_ACTIONS]);
const SUPERVISOR = ['emp/save', 'emp/delete', 'job/save', 'job/delete', 'job/thread', 'fleet/set', 'crew/status', 'job/tbm', 'ts/set', 'ts/bulk', 'lock/add', 'lock/remove', 'import/apply', ...WS_ACTIONS, ...CREW_ACTIONS, ...FIN_ACTIONS, ...CRM_ACTIONS, ...FIELD_ACTIONS, 'hsr/delete'];
// Pay fields on an employee record: only payroll readers (HR, finance, management, admins) and the person himself receive them.
/** A technician's certificate photo: a compressed image as a data URL (same check as OpsCore.certPhotoOk). */
export const certPhotoOk = (x) => typeof x === 'string' && x.length <= 450000 && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(x);
export const PAY_FIELDS = ['salary', 'dayRate', 'fixedAllow', 'bank', 'iban'];
/** A field update (same check as OpsCore.jobUpdateOk). */
export function jobUpdateOk(p) {
  if (!p || typeof p.id !== 'string' || !p.id || typeof p.jobId !== 'string' || !p.jobId || typeof p.emp !== 'string' || !p.emp || !/^\d{4}-\d{2}-\d{2}$/.test(p.date || '') || !JOBU_KINDS.includes(p.kind)) return false;
  if (p.status !== undefined && !['Open', 'Done'].includes(p.status)) return false;
  if (p.note !== undefined && p.note !== null && (typeof p.note !== 'string' || p.note.length > 300)) return false;
  if (p.kind === 'start' || p.kind === 'finish') return true;
  if (p.kind === 'progress') {
    const joints = p.joints === undefined || p.joints === null || (Number.isInteger(p.joints) && p.joints >= 0 && p.joints <= 9999);
    const phase = p.phase === undefined || PHASES.includes(p.phase);
    const photo = p.photo === undefined || p.photo === null || certPhotoOk(p.photo);
    return joints && phase && photo && (p.phase !== undefined || Number.isInteger(p.joints));
  }
  if (p.kind === 'delay') return DELAY_REASONS.includes(p.reason) && Number.isInteger(p.minutes) && p.minutes >= 15 && p.minutes <= 1440;
  if (p.kind === 'hse') return HSE_TYPES.includes(p.type) && (p.photo === undefined || p.photo === null || certPhotoOk(p.photo));
  return Object.hasOwn(HELP_ITEMS, p.need) && HELP_ITEMS[p.need].includes(p.item);
}
export const ROLES = ['admin', 'supervisor', 'viewer', 'tech'];

// ---------------------------------------------------------------- departments (ERP stage 1)
// Same table as OpsCore.DEPT_DEF (ops/src/core.js; a test keeps them equal). A member without a department is 'mgmt'
// (everything, as before departments existed). Admins write everything; viewers write nothing; supervisors write
// their department's actions. Reads: members only receive the collections of their section (see viewAction).
export const DEPTS = ['ops', 'workshop', 'hse', 'hr', 'finance', 'mgmt'];
export const DEPT_WRITE = {
  ops: ['job/save', 'job/delete', 'job/thread', 'job/tbm', 'fleet/set', 'crew/status', 'ts/set', 'ts/bulk', 'lock/add', 'lock/remove', 'import/apply', 'wa/save', ...CRM_ACTIONS, 'jobu/save'],
  workshop: [...WS_ACTIONS, 'jobu/save'],
  hse: ['cert/save', 'cert/delete', 'job/tbm', 'ccert/save', 'ccert/import', ...HSE_ACTIONS],
  hr: ['emp/save', 'emp/delete', 'crew/status', 'import/apply', ...CREW_ACTIONS, 'payroll/save', 'payroll/delete', 'pay/import'], // import/apply: people lists only (importAllowed); HR prepares payroll, finance approves and pays
  finance: ['lock/add', 'lock/remove', ...FIN_ACTIONS, ...CRM_ACTIONS],
  mgmt: '*',
};
export const DEPT_READ = {
  ops: ['employees', 'jobs', 'ts', 'fleet', 'crewStatus', 'locks', 'preps', 'crewCerts', 'leaves', 'contracts', 'contacts', 'activities', 'jobUpdates', 'hseReports', 'tsRequests', 'techTs', 'tsPeriods'],
  workshop: ['employees', 'jobs', 'locks', 'assets', 'certs', 'maint', 'preps', 'jobUpdates', 'tsRequests', 'techTs', 'tsPeriods'],
  hse: ['employees', 'jobs', 'ts', 'locks', 'assets', 'certs', 'maint', 'preps', 'crewCerts', 'jobUpdates', 'hseReports'], // ts: worked days → man-hours for LTIF / TRIR
  hr: ['employees', 'jobs', 'ts', 'crewStatus', 'locks', 'crewCerts', 'leaves', 'payroll', 'tsRequests', 'techTs', 'tsPeriods'],
  finance: ['employees', 'jobs', 'ts', 'locks', 'contracts', 'invoices', 'payroll', 'contacts', 'activities', 'tsRequests', 'techTs', 'tsPeriods'],
  mgmt: '*',
};
// Collections a department reads only in part (same as OpsCore.DEPT_DEF[dept].limited): Operations sees who is away
// and certificate status (type, expiry) — not certificate numbers, files, issuers or leave notes; and which contracts run
// (client, number, dates) — not their value or prices.
export const DEPT_LIMITED = {
  ops: { crewCerts: ['id', 'emp', 'kind', 'expires'], leaves: ['id', 'emp', 'type', 'from', 'to', 'status'], contracts: ['id', 'client', 'code', 'name', 'start', 'end', 'status'] },
};
export const deptOf = (m) => (DEPTS.includes(m?.dept) ? m.dept : 'mgmt');
const COLLECTION = { tday: 'techTs', tper: 'tsPeriods', tsreq: 'tsRequests', jobu: 'jobUpdates', hsr: 'hseReports', emp: 'employees', job: 'jobs', ts: 'ts', fleet: 'fleet', crew: 'crewStatus', lock: 'locks', eq: 'assets', cert: 'certs', maint: 'maint', prep: 'preps', ccert: 'crewCerts', leave: 'leaves', contract: 'contracts', contact: 'contacts', activity: 'activities', invoice: 'invoices', payroll: 'payroll' };
export const COLLECTIONS = ['employees', 'jobs', 'ts', 'fleet', 'crewStatus', 'locks', 'assets', 'certs', 'maint', 'preps', 'crewCerts', 'leaves', 'contracts', 'contacts', 'activities', 'invoices', 'payroll', 'jobUpdates', 'hseReports', 'tsRequests', 'techTs', 'tsPeriods'];
const collectionOf = (type) => COLLECTION[String(type).split('/')[0]] || null;
/** Full readers get the whole company (and may read the raw tables through RLS): admins and the management department. */
export const isFullReader = (m) => m?.role === 'admin' || ((m?.role === 'supervisor' || m?.role === 'viewer') && deptOf(m) === 'mgmt');
const writeList = (m) => (m.role === 'supervisor' ? (DEPT_WRITE[deptOf(m)] === '*' ? SUPERVISOR : DEPT_WRITE[deptOf(m)]) : []);
const importAllowed = (list, p = {}) => (!(p.employees || []).length || list.includes('emp/save')) && (!(p.jobs || []).length || list.includes('job/save')) && (!(p.entries || []).length || list.includes('ts/set') || list.includes('ts/bulk'));
export const MAX_BATCH = 500;

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const dayDiff = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
export const isLocked = (locks, date) => locks.some((l) => date >= l.from && date <= l.to);

export function authorizeAction(member, a, { today, techWindowDays = 2, teams = {}, workedCodes = ['P'], periods = {} } = {}) {
  if (!a || typeof a !== 'object' || typeof a.id !== 'string' || !a.id || typeof a.type !== 'string' || !a.payload || typeof a.payload !== 'object') return { ok: false, reason: 'invalid' };
  if (!SYNCABLE.has(a.type)) return { ok: false, reason: 'unsupported' };
  if (a.type === 'ts/set' && (!ISO.test(a.payload.date || '') || !a.payload.emp)) return { ok: false, reason: 'invalid' };
  if (a.type === 'payroll/status' && !['Draft', 'Approved', 'Paid'].includes(a.payload.status)) return { ok: false, reason: 'invalid' };
  if (a.type === 'invoice/pay' && !(Number(a.payload.payment?.amount) > 0)) return { ok: false, reason: 'invalid' };
  if (a.type === 'pay/import' && !Array.isArray(a.payload.items)) return { ok: false, reason: 'invalid' };
  if (a.type === 'ccert/submit' && (!a.payload.id || !a.payload.emp || !String(a.payload.kind || '').trim() || !certPhotoOk(a.payload.photo))) return { ok: false, reason: 'invalid' };
  if (a.type === 'jobu/save' && !jobUpdateOk(a.payload)) return { ok: false, reason: 'invalid' };
  if (a.type === 'hsr/save' && !(a.payload.type === undefined ? hsrReviewOk(a.payload) : hsrOk(a.payload))) return { ok: false, reason: 'invalid' };
  if (a.type === 'hsr/delete' && (typeof a.payload.id !== 'string' || !a.payload.id)) return { ok: false, reason: 'invalid' };
  if (a.type === 'tsreq/save' && !tsReqOk(a.payload)) return { ok: false, reason: 'invalid' };
  if (a.type === 'tsreq/decide' && !tsDecideOk(a.payload)) return { ok: false, reason: 'invalid' };
  if (a.type === 'tsreq/decide') return canDecide(member, a.payload.emp, teams) ? { ok: true } : { ok: false, reason: 'forbidden' };
  if (a.type === 'tday/set' && !tdayOk(a.payload)) return { ok: false, reason: 'invalid' };
  if (a.type === 'tper/submit' && !tperOk(a.payload)) return { ok: false, reason: 'invalid' };
  if (a.type === 'tper/decide') {
    if (!tperDecideOk(a.payload)) return { ok: false, reason: 'invalid' };
    if (!canDecide(member, a.payload.emp, teams)) return { ok: false, reason: 'forbidden' };
    const st = periodState(periods, a.payload.emp, a.payload.from);
    return TPER_DONE.includes(st) || (a.payload.decision === 'return' && st !== 'submitted') ? { ok: false, reason: 'stale' } : { ok: true };
  }
  if (a.type === 'tper/reopen') {
    if (!tperReopenOk(a.payload)) return { ok: false, reason: 'invalid' };
    if (member?.role !== 'admin') return { ok: false, reason: 'forbidden' };
    return TPER_DONE.includes(periodState(periods, a.payload.emp, a.payload.from)) ? { ok: true } : { ok: false, reason: 'stale' };
  }
  if ((a.type === 'leave/request' || a.type === 'leave/save') && (!a.payload.emp || !ISO.test(a.payload.from || '') || !ISO.test(a.payload.to || '') || a.payload.from > a.payload.to)) return { ok: false, reason: 'invalid' };
  switch (member?.role) {
    case 'admin': return a.type === 'tday/set' || a.type === 'tper/submit' ? { ok: false, reason: 'forbidden' } : { ok: true }; // a technician's own record is his
    case 'supervisor': {
      const list = writeList(member);
      if (!list.includes(a.type)) return { ok: false, reason: 'forbidden' };
      if (a.type === 'import/apply' && !importAllowed(list, a.payload)) return { ok: false, reason: 'forbidden' };
      return { ok: true };
    }
    case 'tech': {
      // a technician may request leave for himself only, always as a request (no status, no decision)
      if (a.type === 'leave/request') return member.emp_id && a.payload.emp === member.emp_id && (!a.payload.status || a.payload.status === 'Pending') ? { ok: true } : { ok: false, reason: 'forbidden' };
      // ... and send a photo of his own certificate (the office checks it)
      if (a.type === 'ccert/submit') return member.emp_id && a.payload.emp === member.emp_id ? { ok: true } : { ok: false, reason: 'forbidden' };
      // ... and send updates from his own job (progress, delay, safety, help); only the office closes them
      if (a.type === 'jobu/save') return member.emp_id && a.payload.emp === member.emp_id && (!a.payload.status || a.payload.status === 'Open') ? { ok: true } : { ok: false, reason: 'forbidden' };
      const own = member.emp_id && a.payload.emp === member.emp_id;
      // his own record of his days (never the official one) while his period is open; sending the period once
      if (a.type === 'tday/set') {
        if (!own) return { ok: false, reason: 'forbidden' };
        const back = dayDiff(a.payload.date, today);
        if (back < -45 || back > 75) return { ok: false, reason: 'window' };
        return TPER_CLOSED.includes(periodAt(periods, member.emp_id, a.payload.date)) ? { ok: false, reason: 'closed' } : { ok: true };
      }
      if (a.type === 'tper/submit') {
        if (!own) return { ok: false, reason: 'forbidden' };
        return TPER_CLOSED.includes(periodState(periods, member.emp_id, a.payload.from)) ? { ok: false, reason: 'closed' } : { ok: true };
      }
      if (a.type === 'tsreq/save' && TPER_CLOSED.includes(periodAt(periods, member.emp_id, a.payload.date))) return { ok: false, reason: 'closed' };
      if (a.type === 'tsreq/save') { // a change to one of his days is only a request; his supervisor or approver decides
        if (!own) return { ok: false, reason: 'forbidden' };
        const back = dayDiff(a.payload.date, today);
        return back < -1 || back > techWindowDays ? { ok: false, reason: 'window' } : { ok: true };
      }
      if (a.type !== 'ts/set' || !own) return { ok: false, reason: 'forbidden' };
      // direct day entries: only Start / Finish of today on a working day (one day ahead tolerated: device clock vs UTC)
      const back = dayDiff(a.payload.date, today), e = a.payload.entry || {};
      if (back < -1 || back > 0) return { ok: false, reason: 'window' };
      if (!(e.start || e.end) || !workedCodes.includes(e.c)) return { ok: false, reason: 'needs-approval' };
      return { ok: true };
    }
    default: return { ok: false, reason: 'forbidden' };
  }
}

/** Decide which actions of a batch to store. Lock changes earlier in the batch apply to later actions. */
export function planBatch({ member, actions, locks, today, techWindowDays = 2, teams = {}, workedCodes = ['P'], periods = {} }) {
  let cur = locks.map((l) => ({ from: l.from, to: l.to }));
  let dir = { ...teams }, per = { ...periods };
  const closed = (emp, date) => isLocked(cur, date) || empLocked(per, emp, date);
  const accepted = [], rejected = [];
  for (const a of actions) {
    const auth = authorizeAction(member, a, { today, techWindowDays, teams: dir, workedCodes, periods: per });
    if (!auth.ok) { rejected.push({ id: a?.id ?? null, reason: auth.reason }); continue; }
    let out = a;
    if ((a.type === 'ts/set' || a.type === 'tsreq/save' || a.type === 'tday/set' || (a.type === 'tsreq/decide' && a.payload.status === 'Approved')) && closed(a.payload.emp, a.payload.date)) { rejected.push({ id: a.id, reason: 'locked' }); continue; }
    if (a.type === 'tper/decide' && a.payload.decision === 'approve' && (a.payload.days || []).some((x) => isLocked(cur, x.date))) { rejected.push({ id: a.id, reason: 'locked' }); continue; }
    if (a.type === 'ts/bulk') {
      const items = (a.payload.items || []).filter((it) => it && ISO.test(it.date || '') && !closed(it.emp, it.date));
      if (!items.length) { rejected.push({ id: a.id, reason: 'locked' }); continue; }
      out = { ...a, payload: { ...a.payload, items } };
    }
    if (a.type === 'import/apply') out = { ...a, payload: { ...a.payload, entries: (a.payload.entries || []).filter((it) => it && !closed(it.emp, it.date)) } };
    if (a.type === 'tper/submit') per = withPeriod(per, a.payload.emp, a.payload.from, a.payload.to, 'submitted');
    if (a.type === 'tper/decide') per = withPeriod(per, a.payload.emp, a.payload.from, a.payload.to, a.payload.decision === 'return' ? 'returned' : 'approved');
    if (a.type === 'tper/reopen') per = withPeriod(per, a.payload.emp, a.payload.from, a.payload.to, 'returned');
    if (a.type === 'lock/add') { if (!ISO.test(a.payload.from || '') || !ISO.test(a.payload.to || '')) { rejected.push({ id: a.id, reason: 'invalid' }); continue; } cur = [...cur, { from: a.payload.from, to: a.payload.to }]; }
    if (a.type === 'lock/remove') cur = cur.filter((l) => !(l.from === a.payload.from && l.to === a.payload.to));
    dir = applyTeams(dir, out);
    accepted.push(out);
  }
  return { accepted, rejected, locks: cur, teams: dir, periods: per };
}

// ---------------------------------------------------------------- reads (what a member receives on pull)
const EMP_PUBLIC = ['id', 'empNo', 'name', 'role', 'position', 'active'];
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o && o[k] !== undefined).map((k) => [k, o[k]]));
const onCrew = (job, empId) => (job?.crew || []).some((c) => c && c.emp === empId);
const noPay = (e) => (e && typeof e === 'object' ? Object.fromEntries(Object.entries(e).filter(([k]) => !PAY_FIELDS.includes(k))) : e);
/** A job as a technician sees it: no money (revenue). */
const techJob = (j) => { if (!j || typeof j !== 'object') return j; const { revenue: _r, ...rest } = j; return rest; };

/** The part of one logged action a member may see, or null. Technicians: own day entries, own jobs, own record (others reduced to name/no.). */
// Sign-in codes (PIN hashes) of people and office users reach only full readers (admins and management).
export const PIN_FIELDS = ['pin', 'pinHash'];
const noPin = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? Object.fromEntries(Object.entries(o).filter(([k]) => !PIN_FIELDS.includes(k))) : o);
const coNoPins = (c) => (c && Array.isArray(c.users) ? { ...c, users: c.users.map(noPin) } : c);
// The company's finance settings (its bank account and IBAN for invoices, VAT, salary month days) reach only
// members who read invoices or payroll — never technicians, Operations or the Workshop.
const readsMoney = (member) => member?.role !== 'tech' && ['invoices', 'payroll'].some((k) => (DEPT_READ[deptOf(member)] || []).includes(k));
const coView = (member, c) => { const x = coNoPins(c); if (!x || typeof x !== 'object' || readsMoney(member) || !('finance' in x)) return x; const out = { ...x }; Reflect.deleteProperty(out, 'finance'); return out; };
function scrubPins(a, member) {
  if (!a) return a;
  const p = a.payload || {};
  if (a.type === 'emp/save') return { ...a, payload: noPin(p) };
  if (a.type === 'import/apply' && Array.isArray(p.employees)) return { ...a, payload: { ...p, employees: p.employees.map(noPin) } };
  if (a.type === 'company/save') return { ...a, payload: member ? coView(member, p) : coNoPins(p) };
  return a;
}
export function viewAction(member, a, ctx = {}) {
  if (!a || isFullReader(member)) return a;
  return scrubPins(viewActionOf(member, a, ctx), member);
}
function viewActionOf(member, a, ctx) {
  const p = a.payload || {};
  if (a.type === 'company/save') return a;
  if (member.role === 'tech') {
    const me = member.emp_id;
    switch (a.type) {
      case 'ts/set': return p.emp === me ? a : null;
      case 'ts/bulk': { const items = (p.items || []).filter((it) => it && it.emp === me); return items.length ? { ...a, payload: { ...p, items } } : null; }
      case 'job/save': return onCrew(p, me) ? { ...a, payload: techJob(p) } : null;
      case 'job/delete': case 'emp/delete': case 'lock/add': case 'lock/remove': return a;
      case 'emp/save': return p.id === me ? { ...a, payload: noPay(p) } : { ...a, payload: pick(p, EMP_PUBLIC) };
      case 'tday/set': case 'tper/submit': case 'tper/decide': case 'tper/reopen': case 'tsreq/save': case 'tsreq/decide': case 'jobu/save': case 'ccert/save': case 'ccert/submit': case 'leave/request': case 'leave/save': case 'leave/decide': case 'leave/delete': return p.emp === me ? a : null;
      case 'ccert/import': { const certs = (p.certs || []).filter((c) => c && c.emp === me); return certs.length ? { ...a, payload: { ...p, certs } } : null; }
      case 'ccert/delete': return a;
      case 'payroll/status': return null; // no payslips on the phone (sign-in with the employee number only)
      case 'pay/import': return null; // pay fields never reach a phone (his payslip comes with the approved run)
      case 'import/apply': {
        const out = { employees: (p.employees || []).map((e) => (e?.id === me ? noPay(e) : pick(e, EMP_PUBLIC))), jobs: (p.jobs || []).filter((j) => onCrew(j, me)).map(techJob), entries: (p.entries || []).filter((it) => it && it.emp === me) };
        return { ...a, payload: { ...p, ...out } };
      }
      default: return null;
    }
  }
  const read = DEPT_READ[deptOf(member)];
  if (read === '*') return a;
  const pay = read.includes('payroll');
  if (a.type === 'import/apply') {
    const ws = deptOf(member) === 'workshop';
    return { ...a, payload: { ...p, employees: read.includes('employees') ? (p.employees || []).map((e) => (ws && !teamsOf(teamOf(e)).includes('workshop') ? pick(e, EMP_PUBLIC) : pay ? e : noPay(e))) : [], jobs: read.includes('jobs') ? p.jobs || [] : [], entries: read.includes('ts') ? p.entries || [] : [] } };
  }
  if (a.type === 'emp/save') {
    if (!read.includes('employees')) return null;
    if (deptOf(member) === 'workshop' && !teamsOf(teamOf(p)).includes('workshop')) return { ...a, payload: pick(p, EMP_PUBLIC) }; // the workshop sees its own team in full
    return pay ? a : { ...a, payload: noPay(p) };
  }
  if (a.type.startsWith('tsreq/')) return read.includes('tsRequests') && seesPerson(member, p.emp, ctx.teams) ? a : null;
  if (a.type.startsWith('tday/') || a.type.startsWith('tper/')) return read.includes('tsPeriods') && seesPerson(member, p.emp, ctx.teams) ? a : null;
  if (a.type === 'pay/import') return pay ? a : null;
  if (a.type === 'jobu/save') { // safety photos only for those who review safety reports (progress photos go to all job readers)
    if (!read.includes('jobUpdates')) return null;
    return p.kind !== 'hse' || read.includes('hseReports') || !p.photo ? a : { ...a, payload: { ...p, photo: null } };
  }
  const lim = DEPT_LIMITED[deptOf(member)] || {};
  if (a.type.startsWith('ccert/') || a.type.startsWith('leave/') || a.type.startsWith('contract/')) {
    const col = collectionOf(a.type);
    if (!read.includes(col)) return null;
    const keys = lim[col];
    if (!keys || a.type.endsWith('/delete')) return a;
    if (a.type === 'ccert/import') return { ...a, payload: { ...p, certs: (p.certs || []).map((c) => pick(c, keys)) } };
    if (a.type === 'contract/import') return { ...a, payload: { ...p, contracts: (p.contracts || []).map((c) => pick(c, keys)) } };
    if (a.type === 'leave/decide') return { ...a, payload: pick(p, ['id', 'emp', 'status']) };
    return { ...a, payload: pick(p, keys) };
  }
  if (a.type === 'eq/import') { // assets + certificates in one action
    if (!read.includes('assets')) return null;
    return read.includes('certs') ? a : { ...a, payload: { ...p, certs: [] } };
  }
  const col = collectionOf(a.type);
  return col && read.includes(col) ? a : null;
}

/** The part of the company snapshot a member may see (same rules as viewAction). */
export function viewSnapshot(member, snap) {
  if (snap?.data && ('alerts' in snap.data || 'alertSt' in snap.data)) { const data = { ...snap.data }; Reflect.deleteProperty(data, 'alerts'); Reflect.deleteProperty(data, 'alertSt'); snap = { ...snap, data }; } // a device's own alert list never travels
  if (!snap || isFullReader(member)) return snap;
  const v = viewSnapshotOf(member, snap);
  return { ...v, company: coView(member, v.company), data: { ...v.data, employees: Array.isArray(v.data?.employees) ? v.data.employees.map(noPin) : v.data?.employees } };
}
function viewSnapshotOf(member, snap) {
  const d = snap.data || {};
  const empty = (k) => (Array.isArray(d[k]) ? [] : {});
  const data = { ...d, audit: [], outbox: [] };
  data.settings = { ...(d.settings || {}), sync: { enabled: false, target: 'rest', url: '', token: '' }, wa: { mgmt: d.settings?.wa?.mgmt || '', crew: {} } };
  if (member.role === 'tech') {
    const me = member.emp_id;
    for (const k of COLLECTIONS) if (!['employees', 'jobs', 'ts', 'locks', 'crewCerts', 'leaves', 'jobUpdates', 'tsRequests', 'techTs', 'tsPeriods'].includes(k)) data[k] = empty(k);
    data.tsRequests = (d.tsRequests || []).filter((r) => r && r.emp === me);
    data.techTs = d.techTs?.[me] ? { [me]: d.techTs[me] } : {};
    data.tsPeriods = (d.tsPeriods || []).filter((r) => r && r.emp === me);
    data.locks = (d.locks || []).filter((l) => l && (!l.emp || l.emp === me));
    data.jobUpdates = (d.jobUpdates || []).filter((u) => u && u.emp === me);
    data.payroll = []; // technicians sign in with the employee number only: no payslips on the phone
    data.crewCerts = (d.crewCerts || []).filter((c) => c && c.emp === me);
    data.leaves = (d.leaves || []).filter((l) => l && l.emp === me);
    data.jobs = (d.jobs || []).filter((j) => onCrew(j, me)).map(techJob);
    data.employees = (d.employees || []).map((e) => (e.id === me ? noPay(e) : pick(e, EMP_PUBLIC))); // no salary, bank or IBAN on the phone, not even his own
    data.ts = d.ts?.[me] ? { [me]: d.ts[me] } : {};
    return { ...snap, data };
  }
  const read = DEPT_READ[deptOf(member)];
  for (const k of COLLECTIONS) if (!read.includes(k) && d[k] !== undefined) data[k] = empty(k);
  for (const [k, keys] of Object.entries(DEPT_LIMITED[deptOf(member)] || {})) if (Array.isArray(d[k])) data[k] = d[k].map((x) => pick(x, keys));
  const dir = teamsFromEmployees(d.employees);
  if (Array.isArray(data.tsRequests)) data.tsRequests = data.tsRequests.filter((r) => r && seesPerson(member, r.emp, dir));
  if (Array.isArray(data.tsPeriods)) data.tsPeriods = data.tsPeriods.filter((r) => r && seesPerson(member, r.emp, dir));
  if (data.techTs && typeof data.techTs === 'object' && !Array.isArray(data.techTs)) data.techTs = Object.fromEntries(Object.entries(data.techTs).filter(([emp]) => seesPerson(member, emp, dir)));
  if (deptOf(member) === 'workshop' && Array.isArray(data.employees)) data.employees = data.employees.map((e) => (teamsOf(teamOf(e)).includes('workshop') ? e : pick(e, EMP_PUBLIC)));
  if (!read.includes('payroll') && Array.isArray(data.employees)) data.employees = data.employees.map(noPay);
  if (deptOf(member) === 'ops') data.settings.wa = d.settings?.wa || data.settings.wa;
  return { ...snap, data };
}

// ---------------------------------------------------------------- real-time signals and rooms (Supabase Realtime)
// The server broadcasts a SIGNAL after it stores a change: { module, id, action, by, at, seq } — never the record itself.
// A device that receives a signal pulls through ops-sync, which applies that member's read rules (viewAction), so pay,
// bank and IBAN data never travel over the channel. Rooms (topics) per company:
//   ops:<cid>:all          full readers (admins, management)        — server signals for every change
//   ops:<cid>:dept:<dept>  department supervisors / viewers          — signals for what that department may read
//   ops:<cid>:emp:<empId>  one technician                            — signals for his own records and jobs
//   ops:<cid>:office       every non-technician member               — presence ("online now") and follow-me
// Clients only read the first three; only the office room accepts messages from clients. The same rule is in SQL
// (supabase/migrations/*_ops_realtime.sql → public.ops_rt_can), which Supabase enforces when a device joins.
export const RT_KINDS = ['all', 'dept', 'emp', 'office'];
export const rtTopic = (cid, kind, arg) => `ops:${cid}:${kind}${arg ? `:${arg}` : ''}`;
/** Parse a topic: { cid, kind, arg } or null. */
export function rtParse(topic) {
  const m = /^ops:([\w-]{2,64}):(all|office|dept|emp)(?::([\w.-]{1,80}))?$/.exec(String(topic || ''));
  if (!m) return null;
  const [, cid, kind, arg = ''] = m;
  if ((kind === 'dept' || kind === 'emp') !== !!arg) return null;
  return { cid, kind, arg };
}
/** May this member read (write = false) or send to (write = true) a topic of their company? */
export function rtCanJoin(member, topic, write = false) {
  const t = rtParse(topic);
  if (!t || !member || member.company_id !== t.cid) return false;
  if (t.kind === 'office') return member.role !== 'tech';
  if (write) return false; // only the server sends change signals
  if (t.kind === 'all') return isFullReader(member);
  if (t.kind === 'dept') return (member.role === 'supervisor' || member.role === 'viewer') && deptOf(member) === t.arg;
  if (t.kind === 'emp') return member.role === 'tech' && !!member.emp_id && member.emp_id === t.arg;
  return false;
}
/** The rooms a member listens to. */
export function rtRoomsOf(member) {
  const cid = member?.company_id;
  if (!cid) return [];
  if (member.role === 'tech') return member.emp_id ? [rtTopic(cid, 'emp', member.emp_id)] : [];
  if (isFullReader(member)) return [rtTopic(cid, 'all'), rtTopic(cid, 'office')];
  return [rtTopic(cid, 'dept', deptOf(member)), rtTopic(cid, 'office')];
}
const recordIdOf = (a) => {
  const p = a.payload || {};
  if (a.type === 'ts/set' || a.type === 'tday/set') return `${p.emp || ''}:${p.date || ''}`;
  if (a.type === 'fleet/set') return p.site || '';
  if (a.type === 'crew/status') return p.emp || '';
  if (a.type === 'job/tbm' || a.type === 'job/thread') return p.jobId || '';
  if (a.type === 'lock/add' || a.type === 'lock/remove') return `${p.from || ''}:${p.to || ''}`;
  return typeof p.id === 'string' ? p.id : '';
};
/** The signal for one stored action (no payload). dev lets the sending device skip its own signal. */
export function signalOf(a, seq = null) {
  const head = String(a.type).split('/')[0];
  return { module: collectionOf(a.type) || head, id: recordIdOf(a), action: a.type, by: String(a.by || a.by_name || '').slice(0, 80), at: a.at || '', dev: String(a.deviceId || a.device_id || '').slice(0, 80), ...(seq != null ? { seq } : {}) };
}
/** Employees an action is about (candidates for their personal room). */
function empsOf(a) {
  const p = a.payload || {}, out = new Set();
  const add = (x) => { if (typeof x === 'string' && x) out.add(x); };
  add(p.emp);
  if (a.type === 'emp/save') add(p.id);
  for (const it of p.items || []) add(it?.emp);
  for (const c of p.certs || []) add(c?.emp);
  for (const c of p.crew || []) add(c?.emp || c);
  for (const l of p.run?.lines || []) add(l?.emp);
  for (const it of p.entries || []) add(it?.emp);
  return [...out];
}
/** Topics a stored action is signalled to: each only if that audience may read some of it (viewAction). */
export function rtRoomsFor(cid, a, ctx = {}) {
  const rooms = [rtTopic(cid, 'all')];
  for (const d of DEPTS.filter((x) => x !== 'mgmt')) if (viewAction({ role: 'supervisor', dept: d }, a, ctx)) rooms.push(rtTopic(cid, 'dept', d));
  if (a.type !== 'import/apply' && a.type !== 'company/save') for (const e of empsOf(a)) if (viewAction({ role: 'tech', emp_id: e }, a)) rooms.push(rtTopic(cid, 'emp', e));
  return rooms;
}
/** Broadcast messages (Supabase Realtime REST shape) for a batch of stored actions: one message per room with its signals. */
export function rtMessages(cid, stored, ctx = {}) {
  const byRoom = new Map();
  for (const a of stored) for (const room of rtRoomsFor(cid, a, ctx)) { if (!byRoom.has(room)) byRoom.set(room, []); byRoom.get(room).push(signalOf(a, a.seq ?? null)); }
  return [...byRoom].map(([topic, signals]) => ({ topic, event: 'sig', payload: { signals: signals.slice(0, 50), more: signals.length > 50 }, private: true }));
}

// ---------------------------------------------------------------- sign-in PINs (cloud; same format as OpsCore.pinHash)
// "p1$<salt>$<sha256(salt:pin)>". New PINs are random, 4 digits, never trivial (same rule as OpsCore.pinWeak).
export const PIN_FAILS_MAX = 5;
export function pinWeak(pin) {
  const s = String(pin ?? '');
  if (!/^\d{4}$/.test(s)) return true;
  const d = [...s].map(Number), steps = d.slice(1).map((x, i) => (x - d[i] + 10) % 10);
  return steps.every((x) => x === 0) || steps.every((x) => x === 1) || steps.every((x) => x === 9);
}
const randBelow = (n) => { const a = new Uint32Array(1); const lim = Math.floor(0x100000000 / n) * n; do crypto.getRandomValues(a); while (a[0] >= lim); return a[0] % n; };
export function newPin(taken = new Set()) {
  for (let i = 0; i < 1000; i++) { const p = String(randBelow(10000)).padStart(4, '0'); if (!pinWeak(p) && !taken.has(p)) { taken.add(p); return p; } }
  throw new Error('no-pin');
}
const hexOf = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
export const randomHex = (bytes) => hexOf(crypto.getRandomValues(new Uint8Array(bytes)));
const sha256Hex = async (s) => hexOf(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
export async function pinHashOf(pin, salt = randomHex(6)) { return `p1$${salt}$${await sha256Hex(`${salt}:${pin}`)}`; }
/** Constant-time comparison of two strings of the same length. */
export function sameText(a, b) {
  a = String(a ?? ''); b = String(b ?? '');
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}
export async function pinMatches(hash, pin) {
  const [tag, salt, h] = String(hash || '').split('$');
  const p = String(pin ?? '');
  if (tag !== 'p1' || !salt || !h || !p || p.length > 128) return false;
  return sameText(await sha256Hex(`${salt}:${pin}`), h);
}
/** Office passwords (chosen by the person): 6 to 64 characters, not one repeated character, not the employee number,
 *  not a well-known sequence. Same rule as OpsCore.passWeak. */
export function passWeak(pw, empNo = '') {
  const s = String(pw ?? '');
  if (s.length < 6 || s.length > 64 || /^(.)\1+$/.test(s)) return true;
  if (empNo && normNo(s) === normNo(empNo)) return true;
  return ['123456', '1234567', '12345678', '123456789', '654321', 'password', 'qwerty', '111111', '000000'].includes(s.toLowerCase());
}
/** An employee number as typed on a phone: Arabic digits to Western, no spaces, upper case. Same as OpsCore.normNo. */
export function normNo(s) {
  return String(s ?? '').replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x6F0)).replace(/\s+/g, '').toUpperCase();
}
/** The sign-in e-mail of a PIN account (never shown; no mail is ever sent to it). */
export const pinEmail = async (cid, empId) => `pin-${(await sha256Hex(`${cid}\n${empId}`)).slice(0, 32)}@ops-pin.example.com`;

// ---------------------------------------------------------------- daily alerts (events from technicians → the people who answer for them)
// Each technician event becomes one alert, stored per day (ops_alerts). The alert holds a short summary and a link to
// the record, never pay data or photos. Who receives it (alertSees, checked by ops-sync on every read):
//   admins and management · the person's direct approver and backup approver (approver / approver2) · the department
//   of the person's team (operations: every field technician; workshop technicians: the workshop and operations) ·
//   HSE for safety reports · HR for leave requests and certificates. Technicians receive none.
// Same rules as OpsCore.alertOf / alertSees (ops/src/core.js; a test keeps them equal).
export const ALERT_TYPES = ['start', 'progress', 'delay', 'safety', 'help', 'finish', 'timesheet', 'leave', 'cert'];
export const ALERT_PRIOS = ['high', 'medium', 'normal'];
export const ALERT_STATES = ['read', 'handled'];
export const ALERT_KEEP_DAYS = 90; // alerts older than this are deleted
const JOBU_ALERT = { start: 'start', progress: 'progress', delay: 'delay', hse: 'safety', help: 'help', finish: 'finish' };
const ALERT_PRIO = { safety: 'high', delay: 'medium', help: 'medium' };
const s140 = (x) => (typeof x === 'string' ? x.trim().slice(0, 140) : '');
/** The alert one stored action raises (or null). day = the technician's working day for job updates, else the day it was sent (UTC). */
export function alertOf(a) {
  const p = a?.payload || {};
  const at = typeof a?.at === 'string' && !Number.isNaN(Date.parse(a.at)) ? a.at : '';
  const base = { id: `al_${a?.id || ''}`, emp: typeof p.emp === 'string' ? p.emp : '', at, by: String(a?.by || '').slice(0, 80), day: at.slice(0, 10) };
  let x = null;
  switch (a?.type) {
    case 'jobu/save': {
      if ((p.status && p.status !== 'Open') || !JOBU_ALERT[p.kind]) return null; // the office closing an update is no event
      const sum = { kind: p.kind, note: s140(p.note) };
      if (p.kind === 'progress') Object.assign(sum, { phase: p.phase || '', joints: Number.isInteger(p.joints) ? p.joints : null, photo: !!p.photo });
      if (p.kind === 'delay') Object.assign(sum, { reason: p.reason || '', minutes: p.minutes || 0 });
      if (p.kind === 'hse') Object.assign(sum, { hse: p.type || '', photo: !!p.photo });
      if (p.kind === 'help') Object.assign(sum, { need: p.need || '', item: p.item || '' });
      x = { type: JOBU_ALERT[p.kind], jobId: p.jobId || '', wbs: String(p.wbs || '').slice(0, 40), site: String(p.site || '').slice(0, 40), day: ISO.test(p.date || '') ? p.date : base.day, sum, link: { to: 'job', id: p.jobId || '', upd: p.id || '' } };
      break;
    }
    case 'tday/set': x = { type: 'timesheet', sum: { act: 'day', date: p.date, c: String(p.c || '').slice(0, 12), note: s140(p.note) }, link: { to: 'ts', emp: base.emp, date: p.date } }; break;
    case 'tsreq/save': x = { type: 'timesheet', sum: { act: 'day', date: p.date, c: String(p.entry?.c || '').slice(0, 12), note: s140(p.note) }, link: { to: 'ts', emp: base.emp, date: p.date } }; break;
    case 'tper/submit': x = { type: 'timesheet', decide: true, sum: { act: 'period', from: p.from, to: p.to }, link: { to: 'ts', emp: base.emp, date: p.from } }; break;
    case 'leave/request': x = { type: 'leave', decide: true, sum: { leave: String(p.type || '').slice(0, 40), from: p.from, to: p.to, note: s140(p.note) }, link: { to: 'leave', id: p.id || '' } }; break;
    case 'ccert/submit': x = { type: 'cert', decide: true, sum: { cert: String(p.kind || '').slice(0, 60) }, link: { to: 'cert', id: p.id || '', emp: base.emp } }; break;
    default: return null;
  }
  if (!base.emp || !base.at) return null;
  return { jobId: '', wbs: '', site: '', decide: x.type === 'help', ...base, ...x, prio: ALERT_PRIO[x.type] || 'normal' };
}
/** May this member receive this alert? (teams = { empId: [team, approver, approver2] }) */
export function alertSees(member, al, teams = {}) {
  if (!member || !al || member.role === 'tech' || !ROLES.includes(member.role)) return false;
  if (isFullReader(member)) return true;
  const [team = 'operations', ap, ap2] = teams?.[al.emp] || [];
  if (member.emp_id && (member.emp_id === ap || member.emp_id === ap2)) return true;
  const d = deptOf(member), t = DEPT_TEAM[d];
  if (t && teamsOf(team).includes(t)) return true;
  if (d === 'hse') return al.type === 'safety';
  if (d === 'hr') return al.type === 'leave' || al.type === 'cert';
  return false;
}
/** The pointer the server broadcasts for a new alert (no summary, no names): the device then asks ops-sync for it. */
export const alertSignal = (al) => ({ module: 'alerts', id: al.id, action: 'alert/new', at: al.at, day: al.day, prio: al.prio, dev: '' });
/** Broadcast messages for new alerts: one per room of the members who receive them (office room excluded). */
export function alertMessages(cid, alerts, members, teams = {}) {
  const byRoom = new Map();
  for (const al of alerts) {
    const rooms = new Set();
    for (const m of members) if (alertSees(m, al, teams)) for (const r of rtRoomsOf({ ...m, company_id: cid })) if (!r.endsWith(':office')) rooms.add(r);
    rooms.add(rtTopic(cid, 'all'));
    for (const r of rooms) { if (!byRoom.has(r)) byRoom.set(r, []); byRoom.get(r).push(alertSignal(al)); }
  }
  return [...byRoom].map(([topic, signals]) => ({ topic, event: 'sig', payload: { signals: signals.slice(0, 50), more: signals.length > 50 }, private: true }));
}
