// Fictional Egyptian demo company as a full ops snapshot (schema 2) — same shape as Export › Snapshot (JSON).
// Built with the app's own core (ops/ops.html), following OpsCore.seed() but with Egyptian data: homeCountry EG, EGP.
// Every name, phone number, client, rig and amount here is invented. Dates are relative to "today".
//
//   node ops/tools/seed-egypt.mjs [out.json] [YYYY-MM-DD]
import { writeFileSync } from 'node:fs';
import { loadCore } from '../tests/load-core.mjs';

const C = loadCore();
const { D } = C;
const out = process.argv[2] || 'Nile_Casing_Egypt_snapshot.json';
const today = process.argv[3] || D.today();
const T = (n) => D.add(today, n);
const at = (d, h = '18:00') => `${d}T${h}:00.000Z`;

let rnd = 20261216;
const rand = () => { rnd = (rnd * 1103515245 + 12345) % 2147483648; return rnd / 2147483648; };
const pick = (a) => a[Math.floor(rand() * a.length)];

// ---------------------------------------------------------------- company
const co = C.defaultCompany({
  id: 'co_nile_casing',
  name: { en: 'Nile Casing Services', ar: 'نايل لخدمات تنزيل الأنابيب' },
  tagline: { en: 'Tubular Running Services · Egypt · Demo data', ar: 'خدمات تنزيل الأنابيب · مصر · بيانات تجريبية' },
  colors: { primary: '#0E4D64', accent: '#D4A017' },
  homeCountry: 'EG',
  currency: 'EGP',
});
const egp = (x) => ({ ...x, currency: 'EGP' });
const clients = [
  ['cl_ank', 'ANK', 'Ankh Petroleum (Demo)', 'عنخ للبترول (تجريبي)', 'C11', 'Frame contract — Delta casing & tubing'],
  ['cl_oas', 'OAS', 'Oasis Drilling Partners (Demo)', 'الواحة لشركاء الحفر (تجريبي)', 'C12', 'Western Desert call-off contract'],
  ['cl_lot', 'LOT', 'Lotus Offshore (Demo)', 'لوتس للحقول البحرية (تجريبي)', 'C13', 'Gulf of Suez offshore services'],
  ['cl_rsh', 'RSH', 'Red Sea Hydrocarbons (Demo)', 'البحر الأحمر للهيدروكربونات (تجريبي)', 'C14', 'Sinai workover contract'],
];
const site = (id, code, en, ar, client, wbs, group = 'Rig') => ({ id, code, name: { en, ar }, kind: 'Rig', group, country: 'EG', client, wbs });
Object.assign(co.lists, {
  clients: clients.map(([id, code, en, ar, cc, cn]) => ({ id, code, name: { en, ar }, contracts: [{ id: `ct_${code.toLowerCase()}`, code: cc, name: cn }] })),
  sites: [
    site('st_d101', 'ND101', 'Rig ND-101 · Kafr El Sheikh', 'حفار ND-101 · كفر الشيخ', 'ANK', '2101'),
    site('st_d102', 'ND102', 'Rig ND-102 · Dakahlia', 'حفار ND-102 · الدقهلية', 'ANK', '2102'),
    site('st_d103', 'ND103', 'Rig ND-103 · Beheira', 'حفار ND-103 · البحيرة', 'ANK', '2103'),
    site('st_w201', 'WD201', 'Rig WD-201 · Matrouh', 'حفار WD-201 · مطروح', 'OAS', '2201'),
    site('st_w202', 'WD202', 'Rig WD-202 · Bahariya', 'حفار WD-202 · الواحات البحرية', 'OAS', '2202'),
    site('st_w203', 'WD203', 'Rig WD-203 · El Alamein desert', 'حفار WD-203 · صحراء العلمين', 'OAS', '2203'),
    site('st_w204', 'WD204', 'Rig WD-204 · Siwa road', 'حفار WD-204 · طريق سيوة', 'OAS', '2204'),
    site('st_s301', 'GS301', 'Platform GS-301 · Gulf of Suez (offshore)', 'منصة GS-301 · خليج السويس (بحري)', 'LOT', '2301', 'Offshore'),
    site('st_s302', 'GS302', 'Platform GS-302 · Ras Gharib (offshore)', 'منصة GS-302 · رأس غارب (بحري)', 'LOT', '2302', 'Offshore'),
    site('st_n401', 'SN401', 'Rig SN-401 · Abu Rudeis, Sinai', 'حفار SN-401 · أبو رديس، سيناء', 'RSH', '2401'),
    { id: 'st_base', code: 'BASE', name: { en: 'Main base · 6th of October', ar: 'القاعدة الرئيسية · السادس من أكتوبر' }, kind: 'Base', group: 'Base', country: 'EG' },
    { id: 'st_ras', code: 'RGBASE', name: { en: 'Ras Gharib yard', ar: 'ساحة رأس غارب' }, kind: 'Yard', group: 'Base', country: 'EG' },
  ],
  bonusCodes: [
    egp({ ...C.newAllowance('BONUS'), symbol: 'B', name: { en: 'Rig bonus', ar: 'بدل الحفار' }, siteKinds: ['Rig'], rate: 600 }),
    egp({ ...C.newAllowance('FOOD'), symbol: 'F', name: { en: 'Food allowance', ar: 'بدل الطعام' }, rate: 200 }),
    egp({ ...C.newAllowance('OFFS'), symbol: 'O', name: { en: 'Offshore allowance', ar: 'بدل العمل البحري' }, siteKinds: ['Rig'], rate: 900 }),
    egp({ ...co.lists.bonusCodes.find((b) => b.code === 'MOVE'), rate: 400 }),
  ],
  skills: ['Tong operator', 'CRT operator', 'Torque-turn operator', 'Stabber', 'Supervisor', 'Helper'],
  combos: [
    { status: 'P', allowances: ['BONUS', 'FOOD', 'OFFS'], symbol: 'BFO' },
    { status: 'P', allowances: ['BONUS', 'FOOD'], symbol: 'BF' },
    { status: 'P', allowances: ['BONUS'], symbol: 'B' },
    { status: 'P', allowances: ['FOOD'], symbol: 'F' },
  ],
  crewCertKinds: ['H2S awareness', 'First aid', 'Working at height', 'BOSIET (offshore survival)', 'Medical fitness', 'Tong operator licence', 'Rigging & slinging', 'National ID', 'Passport'],
  leaveDays: 21,
});
co.finance = { ...C.DEFAULT_FINANCE(), taxRate: 14, paymentDays: 45, bank: 'Demo Bank Egypt · IBAN EG00 0000 0000 0000 0000 0000 0000 0' };
co.users = [...co.users, ...[['u_ops', 'Operations', 'ops', '4441'], ['u_ws', 'Workshop', 'workshop', '4442'], ['u_hse', 'HSE', 'hse', '4443'], ['u_hr', 'Admin / HR', 'hr', '4444'], ['u_fin', 'Finance', 'finance', '4445']]
  .map(([id, name, dept, pin]) => ({ id, name, level: 'supervisor', dept, pin }))];
const siteById = (id) => co.lists.sites.find((s) => s.id === id);

// ---------------------------------------------------------------- people (90: 10 office, 66 field, 14 workshop)
const FIRST = [['Ahmed', 'أحمد'], ['Mohamed', 'محمد'], ['Mahmoud', 'محمود'], ['Mostafa', 'مصطفى'], ['Ibrahim', 'إبراهيم'], ['Hassan', 'حسن'], ['Hussein', 'حسين'], ['Khaled', 'خالد'], ['Amr', 'عمرو'], ['Tarek', 'طارق'],
  ['Walid', 'وليد'], ['Sherif', 'شريف'], ['Karim', 'كريم'], ['Ayman', 'أيمن'], ['Hany', 'هاني'], ['Samir', 'سمير'], ['Adel', 'عادل'], ['Ashraf', 'أشرف'], ['Osama', 'أسامة'], ['Yasser', 'ياسر'],
  ['Emad', 'عماد'], ['Hesham', 'هشام'], ['Ramy', 'رامي'], ['Islam', 'إسلام'], ['Saeed', 'سعيد'], ['Gamal', 'جمال'], ['Reda', 'رضا'], ['Nader', 'نادر'], ['Fathy', 'فتحي'], ['Magdy', 'مجدي']];
const FAMILY = [['Abdelrahman', 'عبد الرحمن'], ['El-Sayed', 'السيد'], ['Mansour', 'منصور'], ['Fawzy', 'فوزي'], ['Shaker', 'شاكر'], ['Ragab', 'رجب'], ['Soliman', 'سليمان'], ['Zaki', 'زكي'], ['Hamdy', 'حمدي'], ['Farouk', 'فاروق'],
  ['Nasr', 'نصر'], ['Abdelaziz', 'عبد العزيز'], ['El-Masry', 'المصري'], ['Hegazy', 'حجازي'], ['Shawky', 'شوقي'], ['Barakat', 'بركات'], ['Badawy', 'بدوي'], ['Morsy', 'مرسي'], ['Kamel', 'كامل'], ['Rashad', 'رشاد']];
const OFFICE = [
  ['Mona', 'منى', 'Operations manager'], ['Nour', 'نور', 'HR specialist'], ['Dina', 'دينا', 'Accountant'], ['Sara', 'سارة', 'Finance controller'], ['Omar', 'عمر', 'HSE manager'],
  ['Youssef', 'يوسف', 'Operations coordinator'], ['Heba', 'هبة', 'Payroll officer'], ['Ali', 'علي', 'Logistics coordinator'], ['Rana', 'رنا', 'Contracts engineer'], ['Tamer', 'تامر', 'Base manager'],
];
const used = new Set();
const fullName = (fi) => { for (;;) { const f = fi ?? pick(FIRST), m = pick(FIRST), l = pick(FAMILY); const k = `${f[0]}|${m[0]}|${l[0]}`; if (!used.has(k)) { used.add(k); return { en: `${f[0]} ${m[0]} ${l[0]}`, ar: `${f[1]} ${m[1]} ${l[1]}` }; } } };
const phone = (i) => `+20${['10', '11', '12', '15'][i % 4]}0000${String(1000 + i).slice(-4)}`; // fictional pattern
const rigs = co.lists.sites.filter((s) => s.kind === 'Rig');
const employees = [];
const addEmp = (role, type, siteId, extra) => {
  const n = employees.length + 1, empNo = `N${2000 + n}`, s = siteById(siteId);
  employees.push({ id: `emp_${empNo}`, empNo, role, type, site: siteId, client: s?.client || '', nationality: 'Egyptian', mobile: phone(n), pin: '0000', active: true, area: 'Egypt',
    department: `TRS - ${s?.client || 'BASE'}`, rotation: role === 'Field' ? '28/28' : '', skills: [], ...extra });
};
OFFICE.forEach(([en, ar, pos]) => addEmp('Office', 'Direct', 'st_base', { name: fullName([en, ar]), position: pos }));
const POS = [['Tong Operator', 'Tong operator'], ['CRT Operator', 'CRT operator'], ['Stabber', 'Stabber'], ['Torque-turn Operator', 'Torque-turn operator'], ['Helper', 'Helper']];
for (let i = 0; i < 66; i++) {
  const r = rigs[i % rigs.length];
  const sup = i < rigs.length; // first person on each rig is the supervisor
  const [pos, sk] = sup ? ['Supervisor', 'Supervisor'] : POS[i % POS.length];
  addEmp('Field', i % 3 === 2 ? 'Consultant' : 'Direct', r.id, { name: fullName(), position: pos,
    skills: [{ skill: sk, level: C.SKILL_LEVELS[sup ? 2 : i % 3], note: '' }, ...(i % 4 === 1 ? [{ skill: 'Torque-turn operator', level: 'Competent', note: '' }] : [])] });
}
for (let i = 0; i < 14; i++) addEmp('Workshop', 'Direct', i < 10 ? 'st_base' : 'st_ras', { name: fullName(), position: ['Mechanic', 'Hydraulic technician', 'Welder', 'Storekeeper'][i % 4] });
for (const e of employees) {
  const k = Number(e.empNo.slice(1));
  Object.assign(e, e.type === 'Consultant' ? { dayRate: 1400 + (k % 5) * 150 } : { salary: e.role === 'Office' ? 26000 + (k % 5) * 4000 : 15000 + (k % 6) * 1500, fixedAllow: e.role === 'Office' ? 2500 : 3500 },
    { bank: 'Demo Bank Egypt', iban: `EG00DEMO${e.empNo.slice(1).padStart(21, '0')}` });
}
const E = (i) => employees[i]; // 0-9 office, 10-75 field, 76-89 workshop
const field = employees.filter((e) => e.role === 'Field');
const crewOf = (siteId) => field.filter((e) => e.site === siteId);

const data = C.emptyData();
data.employees = employees;

// ---------------------------------------------------------------- contracts (EGP) — one ends in 38 days, one expired
const rate = (n, item, unit, price, size = '') => ({ id: `rt_${n}`, item, unit, size, price });
data.contracts = [
  { id: 'ctr_ank', client: 'ANK', code: 'C11', name: 'Frame contract — Delta casing & tubing', start: T(-330), end: T(400), currency: 'EGP', value: 24000000, paymentDays: 45, status: 'Active', notes: '', files: [],
    rates: [rate('ank1', 'Casing running', 'job', 420000, '9 5/8"'), rate('ank2', 'Casing running', 'job', 560000, '13 3/8"'), rate('ank3', 'Crew on location', 'crew-day', 9500), rate('ank4', 'Running per joint', 'joint', 1100)] },
  { id: 'ctr_oas', client: 'OAS', code: 'C12', name: 'Western Desert call-off contract', start: T(-327), end: T(38), currency: 'EGP', value: 9000000, paymentDays: 60, status: 'Active', notes: 'Ends in 38 days — renewal under discussion.', files: [],
    rates: [rate('oas1', 'Liner / casing running', 'job', 380000), rate('oas2', 'Standby', 'day', 45000), rate('oas3', 'Running per joint', 'joint', 950)] },
  { id: 'ctr_lot', client: 'LOT', code: 'C13', name: 'Gulf of Suez offshore services', start: T(-150), end: T(580), currency: 'EGP', value: 30000000, paymentDays: 30, status: 'Active', notes: 'Offshore rates include marine transfer.', files: [],
    rates: [rate('lot1', 'Offshore casing running', 'job', 780000), rate('lot2', 'Offshore crew on location', 'crew-day', 14000), rate('lot3', 'Running per joint', 'joint', 1400)] },
  { id: 'ctr_rsh', client: 'RSH', code: 'C14', name: 'Sinai workover contract', start: T(-375), end: T(-10), currency: 'EGP', value: 4500000, paymentDays: 45, status: 'Active', notes: 'Expired — extension not signed yet.', files: [],
    rates: [rate('rsh1', 'Tubing running', 'job', 240000), rate('rsh2', 'Crew on location', 'crew-day', 8000)] },
];
data.contacts = clients.flatMap(([, code, en], i) => [
  { id: `cp_${code.toLowerCase()}1`, client: code, name: `${en.split(' ')[0]} drilling superintendent (demo)`, role: 'Drilling superintendent', phone: `+20100000${String(9100 + i * 2)}`, email: `drilling.${code.toLowerCase()}@example.com`, notes: '' },
  { id: `cp_${code.toLowerCase()}2`, client: code, name: `${en.split(' ')[0]} contracts desk (demo)`, role: 'Contracts & procurement', phone: `+20100000${String(9101 + i * 2)}`, email: `contracts.${code.toLowerCase()}@example.com`, notes: 'Send invoices here.' },
]);
const act = (n, client, off, kind, subject, next = null, extra = {}) => ({ id: `ac_${n}`, client, date: T(off), kind, subject, note: '', next: next === null ? '' : T(next), done: false, by: 'Operations manager', ...extra });
data.activities = [
  act(1, 'OAS', -6, 'Meeting', 'Contract C12 renewal — new EGP rate card', -1),
  act(2, 'RSH', -12, 'Email', 'Extension of expired contract C14', 2),
  act(3, 'LOT', -4, 'Call', 'Next offshore campaign at GS-302', 5),
  act(4, 'ANK', -20, 'Visit', 'Rig ND-101 site visit'),
  act(5, 'ANK', -15, 'Quote', 'Quotation for 7" liner jobs', null, { done: true }),
  act(6, 'OAS', -2, 'Call', 'Standby charges for WD-203'),
];

// ---------------------------------------------------------------- jobs (12 WBS; 2 offshore)
const SEQ = {};
const job = (cl, siteId, sizes, status, startOff, endOff, n, extra = {}) => {
  const s = siteById(siteId), c = data.contracts.find((x) => x.client === cl);
  const seq = (SEQ[siteId] = (SEQ[siteId] || 0) + 1);
  const wbs = `${cl}-${c.code}-${s.code}-${String(seq).padStart(3, '0')}`;
  const crew = crewOf(siteId).slice(0, n).map((e, i) => ({ emp: e.id, role: i === 0 ? 'Supervisor' : e.position }));
  return { id: `job_${wbs}`, wbs, client: cl, contract: c.code, site: siteId, sizes, status, start: T(startOff), end: endOff === null ? '' : T(endOff), crew,
    equipment: [{ name: 'Power tong 14"', done: status === 'Completed' }, { name: 'CRT 500T', done: status === 'Completed' }, { name: 'Torque-turn system', done: status === 'Completed' }, { name: 'Elevators & slips', done: status === 'Completed' }],
    notes: '', safety: s.group === 'Offshore' ? 'Offshore: BOSIET and H2S mandatory. Crew transfer by crew boat 05:30. PTW on platform.' : 'Pre-job safety meeting 06:00. H2S monitors on.', ...extra };
};
data.jobs = [
  job('ANK', 'st_d101', ['13 3/8"', '9 5/8"'], 'In Progress', -5, 3, 4, { notes: 'Run 9 5/8" casing after 13 3/8" cement job.' }),
  job('ANK', 'st_d102', ['7"'], 'Planned', 6, 10, 3, { notes: '7" liner on drill pipe.' }),
  job('ANK', 'st_d103', ['9 5/8"'], 'Completed', -26, -22, 4, { revenue: 420000, hours: 38, npt: 2, joints: 175 }),
  job('OAS', 'st_w201', ['20"', '13 3/8"'], 'In Progress', -3, 4, 4, { notes: 'Surface + intermediate casing.' }),
  job('OAS', 'st_w202', ['9 5/8"'], 'Completed', -19, -16, 3, { revenue: 380000, hours: 30, npt: 1.5, joints: 160 }),
  job('OAS', 'st_w203', ['7"'], 'Standby', -2, null, 3, { notes: 'Waiting on rig repair — standby charges apply.' }),
  job('OAS', 'st_w204', ['4 1/2"'], 'Mobilizing', 1, 5, 3, { notes: 'Production tubing run.' }),
  job('LOT', 'st_s301', ['13 3/8"', '9 5/8"'], 'In Progress', -4, 5, 5, { notes: 'Offshore — platform GS-301.' }),
  job('LOT', 'st_s302', ['7"'], 'Planned', 9, 14, 4, { notes: 'Offshore — platform GS-302, 7" liner.' }),
  job('LOT', 'st_s301', ['20"'], 'Completed', -28, -24, 5, { revenue: 780000, hours: 44, npt: 4, joints: 90 }),
  job('RSH', 'st_n401', ['3 1/2"'], 'In Progress', -2, 2, 3, { notes: 'Workover — pull & run 3 1/2" tubing.' }),
  job('RSH', 'st_n401', ['2 7/8"'], 'Completed', -13, -11, 3, { revenue: 240000, hours: 20, npt: 0, joints: 230 }),
];
const jobAt = (siteId, d) => data.jobs.find((j) => j.site === siteId && j.status !== 'Planned' && j.start <= d && (!j.end || j.end >= d));

// ---------------------------------------------------------------- leave (approved past/future, pending, one clash with a planned job)
const lv = (n, emp, type, fromOff, toOff, status, extra = {}) => ({ id: `lv_${n}`, emp: emp.id, type, from: T(fromOff), to: T(toOff), note: '', status, requestedAt: at(T(Math.min(fromOff, 0) - 12), '08:00'), requestedBy: 'Admin / HR', ...(status !== 'Pending' ? { decidedAt: at(T(Math.min(fromOff, 0) - 10), '08:00'), decidedBy: 'Admin / HR' } : {}), ...extra });
const plannedD102 = data.jobs.find((j) => j.site === 'st_d102');
const clashEmp = employees.find((e) => e.id === plannedD102.crew[1].emp);
data.leaves = [
  lv(1, field[20], 'Annual', -18, -12, 'Approved'),
  lv(2, field[33], 'Annual', -9, -5, 'Approved'),
  lv(3, E(3), 'Annual', -25, -21, 'Approved'),
  lv(4, field[40], 'Annual', 12, 25, 'Pending', { note: 'Family visit', requestedBy: field[40].name.en }),
  lv(5, clashEmp, 'Annual', 7, 13, 'Approved', { note: 'Approved before the job was planned' }), // clashes with the planned ND-102 job
  lv(6, E(80), 'Annual', 3, 9, 'Pending'),
];
const onLeave = (emp, d) => data.leaves.find((l) => l.emp === emp.id && l.status === 'Approved' && d >= l.from && d <= l.to);

// ---------------------------------------------------------------- timesheets: last 30 days (P / AL / SL / OFF / AB)
const days = D.range(T(-30), T(-1));
const overtimeEmp = crewOf('st_w201')[1]; // kept on the rig past the 28-day rotation (35 days straight)
const entry = (e, d) => {
  const l = onLeave(e, d);
  if (l) return { c: 'AL', cty: 'IN' };
  if (e.role !== 'Field') return [5, 6].includes(D.dow(d)) ? { c: 'OFF' } : { c: 'P', site: e.site, b: rand() < 0.3 ? ['FOOD'] : [] };
  const k = Number(e.empNo.slice(1));
  const on = e === overtimeEmp ? true : (D.diff('2026-01-01', d) + k * 7) % 56 < 28; // 28 on / 28 off, staggered
  if (!on) return { c: 'OFF' };
  const s = siteById(e.site), offshore = s.group === 'Offshore';
  const j = jobAt(e.site, d);
  return { c: 'P', site: e.site, wbs: j?.wbs || s.wbs, b: offshore ? ['BONUS', 'FOOD', 'OFFS'] : rand() < 0.7 ? ['BONUS', 'FOOD'] : ['BONUS'] };
};
for (const e of employees) {
  const row = (data.ts[e.id] = {});
  for (const d of days) row[d] = { b: [], ...entry(e, d), at: at(d), by: 'seed' };
}
const put = (e, from, n, en) => { for (let k = 0; k < n; k++) { const d = T(from + k); if (d < today) data.ts[e.id][d] = { ...en, b: en.b || [], at: at(d), by: 'seed' }; } };
put(field[5], -8, 3, { c: 'SL' });
put(field[14], -15, 2, { c: 'SL' });
put(E(78), -4, 1, { c: 'SL' });
put(field[27], -6, 1, { c: 'AB' });
put(field[51], -11, 1, { c: 'AB' });
// overtime case: 35 days in a row on WD-201 (30 in the window + 5 before it), still on the rig today
for (let k = 31; k <= 35; k++) { const d = T(-k); data.ts[overtimeEmp.id][d] = { c: 'P', site: overtimeEmp.site, wbs: siteById(overtimeEmp.site).wbs, b: ['BONUS', 'FOOD'], at: at(d), by: 'seed' }; }
// today: the crews on running jobs already checked in
for (const j of data.jobs.filter((x) => x.status === 'In Progress')) for (const c of j.crew) {
  const e = employees.find((x) => x.id === c.emp);
  data.ts[e.id][today] = { c: 'P', site: e.site, wbs: j.wbs, b: siteById(e.site).group === 'Offshore' ? ['BONUS', 'FOOD', 'OFFS'] : ['BONUS', 'FOOD'], at: at(today, '05:30'), by: 'seed' };
}
data.ts[overtimeEmp.id][today] = { c: 'P', site: overtimeEmp.site, wbs: siteById(overtimeEmp.site).wbs, b: ['BONUS', 'FOOD'], at: at(today, '05:30'), by: 'seed' };

data.fleet = {
  st_d102: { area: 'Delta', activity: 'Casing', size: '', nextSize: '7"', started: '', target: T(6), updatedAt: at(today, '06:00'), by: 'seed' },
  st_w204: { area: 'Western Desert', activity: 'Completion', size: '', nextSize: '4 1/2"', started: '', target: T(1), updatedAt: at(today, '06:00'), by: 'seed' },
  st_s302: { area: 'Gulf of Suez', activity: 'Casing', size: '', nextSize: '7"', started: '', target: T(9), updatedAt: at(today, '06:00'), by: 'seed' },
  st_w201: { area: 'Western Desert', activity: 'Casing', size: '20"', nextSize: '13 3/8"', started: T(-3), target: T(4), updatedAt: at(today, '06:00'), by: 'seed' },
};
data.settings.wa = { mgmt: '+201000000000', crew: { [data.jobs[0].id]: '+201000000001' } };

// ---------------------------------------------------------------- equipment, certificates, maintenance, workshop preps
const asset = (no, type, size, status, extra = {}) => ({ id: `ast_${no}`, assetNo: no, type, serial: `SN-NCS-${no}`, size, maker: ['Maker A', 'Maker B', 'Maker C'][no.length % 3], model: '', location: 'Main base · 6th of October', status, maintIntervalDays: 90, inService: T(-500), ...extra });
data.assets = [
  asset('PT-101', 'Power tong', '13 3/8"', 'On job', { jobId: data.jobs[0].id, location: 'Rig ND-101' }),
  asset('PT-102', 'Power tong', '9 5/8"', 'On job', { jobId: data.jobs[3].id, location: 'Rig WD-201' }),
  asset('PT-103', 'Power tong', '7"', 'Available'),
  asset('PT-104', 'Power tong', '4 1/2"', 'Available'),
  asset('PT-105', 'Power tong', '13 3/8"', 'On job', { jobId: data.jobs[7].id, location: 'Platform GS-301' }),
  asset('CRT-201', 'Casing running tool', '13 3/8"', 'Available'),
  asset('CRT-202', 'Casing running tool', '9 5/8"', 'Available'),
  asset('TT-301', 'Torque-turn system', '', 'Available'),
  asset('TT-302', 'Torque-turn system', '', 'On job', { jobId: data.jobs[10].id, location: 'Rig SN-401' }),
  asset('EL-401', 'Elevator', '9 5/8"', 'Available'),
  asset('EL-402', 'Elevator', '5 1/2"', 'Quarantine', { notes: 'Crack found on the latch — waiting for NDT.' }),
  asset('SL-501', 'Slips', '7"', 'Available'),
  asset('SL-502', 'Slips', '4 1/2"', 'Available'),
  asset('HPU-601', 'Hydraulic power unit', '', 'In maintenance', { location: 'Ras Gharib yard' }),
  asset('HPU-602', 'Hydraulic power unit', '', 'Available', { location: 'Ras Gharib yard' }),
  asset('BK-701', 'Bucking unit', '', 'Available'),
];
const cert = (no, kind, from, to) => ({ id: `cert_${no}_${kind.replace(/\s/g, '')}`, assetId: `ast_${no}`, kind, number: `${kind.slice(0, 3).toUpperCase()}-${no}`, issuer: 'Inspection body (demo)', issued: T(from), expires: T(to), files: [] });
data.certs = [];
for (const a of data.assets) data.certs.push(cert(a.assetNo, 'COC', -200, 165 + (a.assetNo.length * 17) % 120));
data.certs.push(cert('PT-101', 'Load test', -170, 120), cert('PT-102', 'Load test', -350, 12), cert('CRT-201', 'Load test', -90, 275), cert('CRT-202', 'Load test', -100, 25));
data.certs.push(cert('PT-104', 'NDT', -400, -20));   // expired, asset still "Available"
data.certs.push(cert('EL-402', 'NDT', -420, -35));   // expired (quarantined)
const mnt = (n, no, off, kind, desc, extra = {}) => ({ id: `mnt_${n}`, assetId: `ast_${no}`, date: T(off), kind, desc, by: 'Workshop', ...extra });
data.maint = data.assets.map((a, i) => mnt(i + 1, a.assetNo, -20 - (i * 5) % 60, 'Preventive', 'Scheduled service'));
data.maint.find((m) => m.assetId === 'ast_SL-502').date = T(-118);                  // inspection overdue (90-day interval)
data.maint.find((m) => m.assetId === 'ast_SL-502').desc = 'Inserts replaced';
data.maint.push(mnt(99, 'HPU-601', -1, 'Corrective', 'Pump leak — under repair', { nextDue: T(3) }));
data.preps = [
  { id: 'prep_1', jobId: data.jobs[6].id, status: 'In prep', due: T(1), assets: ['ast_PT-104', 'ast_SL-502'], people: [E(76).id], checklist: C.DEFAULT_PREP_CHECKLIST.map((text, i) => ({ text, done: i < 2 })), notes: '', createdAt: at(today, '06:00') },
  { id: 'prep_2', jobId: data.jobs[8].id, status: 'Requested', due: T(7), assets: [], people: [], checklist: C.DEFAULT_PREP_CHECKLIST.map((text) => ({ text, done: false })), notes: 'Offshore — pack for crew boat.', createdAt: at(today, '06:00') },
];

// ---------------------------------------------------------------- crew certificates (HSE / technical / identity)
const cc = (e, kind, issuedOff, expOff) => ({ id: `cc_${e.empNo}_${kind.replace(/\W/g, '')}`, emp: e.id, kind, number: `${kind.replace(/\W/g, '').slice(0, 3).toUpperCase()}-${e.empNo.slice(1)}`, issuer: kind === 'National ID' || kind === 'Passport' ? 'Civil registry (demo)' : 'Training centre (demo)', issued: T(issuedOff), expires: T(expOff), files: [] });
data.crewCerts = [];
for (const [i, e] of employees.entries()) {
  data.crewCerts.push(cc(e, 'National ID', -900, 1200 + i * 3));
  if (e.role === 'Office') continue;
  data.crewCerts.push(cc(e, 'First aid', -300, 400 + i * 5), cc(e, 'Medical fitness', -200, 160 + (i * 7) % 150));
  if (e.role !== 'Field') continue;
  data.crewCerts.push(cc(e, 'H2S awareness', -250, 300 + (i * 11) % 300));
  if (['Tong Operator', 'Supervisor'].includes(e.position)) data.crewCerts.push(cc(e, 'Tong operator licence', -500, 600 + i));
  if (siteById(e.site).group === 'Offshore') data.crewCerts.push(cc(e, 'BOSIET (offshore survival)', -600, 500 + i * 3), cc(e, 'Passport', -1500, 1700));
}
const setExp = (e, kind, off) => { const c = data.crewCerts.find((x) => x.emp === e.id && x.kind === kind); c.expires = T(off); };
setExp(field[6], 'H2S awareness', -12);                                   // expired
setExp(field[17], 'Medical fitness', -3);                                 // expired
setExp(crewOf('st_s301')[2], 'BOSIET (offshore survival)', -20);         // expired, offshore crew
setExp(field[9], 'H2S awareness', 5);                                     // ≤ 7 days
setExp(field[24], 'First aid', 18);                                       // ≤ 30 days
setExp(field[31], 'Medical fitness', 26);                                 // ≤ 30 days
setExp(crewOf('st_s302')[1], 'BOSIET (offshore survival)', 45);          // ≤ 60 days
setExp(E(79), 'First aid', 52);                                           // ≤ 60 days

// ---------------------------------------------------------------- invoices (EGP; two overdue) and one payroll run
const state0 = C.initialState(co, data);
const mkInv = (id, n, jobId, dateOff, status, pays = []) => {
  const j = data.jobs.find((x) => x.id === jobId), d0 = T(dateOff);
  const inv = { ...C.invoiceDraft(co, data, [j], d0), id, no: `INV-${d0.slice(0, 4)}-${String(n).padStart(4, '0')}`, status };
  inv.lines = inv.lines.map((l, i) => ({ ...l, id: `${id}_l${i}` }));
  inv.payments = pays.map(([off, share], i) => ({ id: `${id}_p${i}`, date: T(off), amount: C.money(C.invoiceTotals(inv).total * share), ref: `TRF-${n}${i}` }));
  return inv;
};
const done = data.jobs.filter((j) => j.status === 'Completed');
data.invoices = [
  mkInv('inv_1', 1, done.find((j) => j.client === 'LOT').id, -23, 'Issued', [[-3, 1]]),      // paid in full
  mkInv('inv_2', 2, done.find((j) => j.client === 'ANK').id, -21, 'Issued'),                  // overdue, nothing paid
  mkInv('inv_3', 3, done.find((j) => j.client === 'OAS').id, -15, 'Issued', [[-4, 0.5]]),     // overdue, half paid
  mkInv('inv_4', 4, done.find((j) => j.client === 'RSH').id, -10, 'Issued'),                  // not due yet
];
data.invoices[1].due = T(-6);
data.invoices[2].due = T(-2);
const from = T(-30), to = T(-1);
const lines = C.payrollLines(co, data, from, to).map((l) => (l.emp === overtimeEmp.id ? C.payCalc({ ...l, overtime: 6000, note: 'Kept on the rig past the 28-day rotation — 35 days in a row' }) : l));
data.payroll = [{ id: 'pr_nile_1', from, to, label: `${from} → ${to}`, status: 'Approved', lines, createdAt: at(T(0), '08:00'), createdBy: 'Admin / HR', approvedAt: at(T(0), '10:00'), approvedBy: 'Finance' }];

// ---------------------------------------------------------------- snapshot
const st = C.initialState(co, data);
st.prefs = { lang: 'ar', theme: 'light' };
const snap = C.snapshot(C.migrate(st), co.id, { at: new Date(`${today}T09:00:00Z`).toISOString(), by: 'Demo generator (fictional data)' });
writeFileSync(out, `${JSON.stringify(snap, null, 1)}\n`);
console.log(JSON.stringify({ out, today, employees: data.employees.length, jobs: data.jobs.length, sites: co.lists.sites.length, assets: data.assets.length, certs: data.certs.length, crewCerts: data.crewCerts.length,
  leaves: data.leaves.length, invoices: data.invoices.length, payrollLines: lines.length, tsDays: Object.values(data.ts).reduce((a, r) => a + Object.keys(r).length, 0), overtimeEmp: overtimeEmp.empNo, clashEmp: clashEmp.empNo }));
void state0;
