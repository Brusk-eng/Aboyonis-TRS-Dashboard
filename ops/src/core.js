/* =====================================================================================
 * ops-core — pure logic for the Integrated Operations Management System.
 * No DOM access at load time. Loaded by the browser (window.OpsCore) and by Node tests.
 * Sections: utils · i18n · model/defaults · periods · timesheet maths · POB · KPIs/WBS ·
 *           auth · reducer/store · sync · IO (CSV/XLS/JSON) · WhatsApp · branding · seed
 * ===================================================================================== */
const OpsCore = (() => {
  'use strict';
  const SCHEMA = 2;

  // ---------------------------------------------------------------- utils
  const clone = (x) => JSON.parse(JSON.stringify(x));
  const uid = (p = 'id') => `${p}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
  const sum = (arr, f = (x) => x) => arr.reduce((a, x) => a + (Number(f(x)) || 0), 0);
  const groupSum = (items, key, val) => {
    const m = new Map();
    for (const it of items) {
      const ks = [].concat(key(it)).filter((k) => k !== undefined && k !== null && k !== '');
      for (const k of ks) m.set(k, (m.get(k) || 0) + val(it));
    }
    return [...m].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value || String(a.label).localeCompare(String(b.label)));
  };

  // Dates are ISO 'YYYY-MM-DD' strings handled in UTC (no DST / timezone off-by-one).
  const D = {
    parse: (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); },
    fmt: (dt) => dt.toISOString().slice(0, 10),
    add: (s, n) => { const d = D.parse(s); d.setUTCDate(d.getUTCDate() + n); return D.fmt(d); },
    diff: (a, b) => Math.round((D.parse(b) - D.parse(a)) / 86400000),
    dow: (s) => D.parse(s).getUTCDay(),
    today: (now = new Date()) => {
      const d = new Date(now);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    },
    range: (from, to) => { const out = []; for (let d = from; d <= to; d = D.add(d, 1)) out.push(d); return out; },
    lastDay: (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate(), // m = 1..12
    ym: (s) => s.split('-').map(Number),
    valid: (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && D.fmt(D.parse(s)) === s,
  };
  const pad2 = (n) => String(n).padStart(2, '0');
  const iso = (y, m, d) => `${y}-${pad2(m)}-${pad2(d)}`;

  // ---------------------------------------------------------------- i18n
  const I18N = {
    en: {
      'test.hello': 'Hello {name}',
      'app.title': 'Operations Management', 'app.sub': 'Integrated Operations Management System',
      'role.pick': 'Choose your workspace', 'role.mgmt': 'Management', 'role.mgmt.sub': 'KPIs, WBS, POB, timesheets, export & sync',
      'role.tech': 'Technicians', 'role.tech.sub': 'My job brief, daily check-in, WhatsApp report',
      'role.pin': 'PIN', 'role.enter': 'Enter', 'role.badpin': "Wrong employee number or password", 'role.user': 'User',
      'role.emp': 'Your name / employee ID', 'role.switch': 'Switch workspace', 'role.demo': "Demo: office Admin / 1234 · Supervisor / 2222 · Viewer / 3333 · technicians type their employee number only (e.g. E1001)",
      'nav.dashboard': 'Dashboard', 'nav.wbs': 'WBS & Jobs', 'nav.pob': 'POB', 'nav.timesheet': 'Timesheet', 'nav.summary': 'Summary',
      'nav.people': 'People', 'nav.whatsapp': 'WhatsApp', 'nav.io': 'Import / Export', 'nav.settings': 'Settings',
      'nav.home': 'My Job', 'nav.checkin': 'Check-in', 'nav.history': 'History', 'nav.report': 'Report',
      'ui.lang': 'العربية', 'ui.theme': 'Theme', 'ui.dark': 'Dark', 'ui.light': 'Light', 'ui.save': 'Save', 'ui.cancel': 'Cancel',
      'ui.delete': 'Delete', 'ui.edit': 'Edit', 'ui.add': 'Add', 'ui.close': 'Close', 'ui.search': 'Search name or ID…', 'ui.all': 'All',
      'ui.print': 'Print / PDF', 'ui.copy': 'Copy', 'ui.copied': 'Copied to clipboard', 'ui.share': 'Share', 'ui.saved': 'Saved',
      'ui.none': 'None', 'ui.yes': 'Yes', 'ui.no': 'No', 'ui.table': 'Table', 'ui.chart': 'Chart', 'ui.from': 'From', 'ui.to': 'To',
      'ui.period': 'Period', 'ui.today': 'Today', 'ui.filters': 'Filters', 'ui.total': 'Total', 'ui.notes': 'Notes', 'ui.status': 'Status',
      'ui.readonly': 'Read-only access', 'ui.generated': 'Generated {at} by {by}', 'ui.page': 'Confidential',
      'f.role': 'Role', 'f.type': 'Employment type', 'f.site': 'Site / Rig', 'f.client': 'Client', 'f.contract': 'Contract', 'f.size': 'Size',
      'f.sizes': 'Sizes', 'f.empNo': 'Employee ID', 'f.name': 'Name', 'f.nameEn': 'Name (English)', 'f.nameAr': 'Name (Arabic)', 'f.mobile': 'Mobile',
      'f.nationality': 'Nationality', 'f.pin': 'PIN', 'f.active': 'Active', 'f.date': 'Date', 'f.code': 'Code', 'f.country': 'Country',
      'f.bonus': 'Allowances', 'f.wbs': 'WBS', 'f.start': 'Start', 'f.end': 'End', 'f.crew': 'Crew', 'f.equipment': 'Equipment',
      'f.safety': 'Safety notes', 'f.revenue': 'Revenue', 'f.hours': 'Job hours', 'f.npt': 'NPT hours', 'f.joints': 'Joints', 'f.whatsapp': 'WhatsApp number / group link',
      'k.activeJobs': 'Active jobs', 'k.pobToday': 'POB today', 'k.rigBase': 'Rig · Base', 'k.alInOut': 'Annual leave In / Out', 'k.ulInOut': 'Unpaid leave In / Out',
      'k.attendance': 'Attendance rate', 'k.utilization': 'Utilization', 'k.completion': 'Completion', 'k.npt': 'NPT %', 'k.jph': 'Joints / hr', 'k.revenue': 'Revenue',
      'k.byClient': 'Revenue by client', 'k.bySite': 'Jobs by site / rig', 'k.bySize': 'Jobs by size', 'k.byCrew': 'P-days by crew member', 'k.pobTrend': 'POB per day',
      'k.inCountry': 'In-Country', 'k.outCountry': 'Outside-Country', 'k.peak': 'Peak', 'k.avg': 'Average',
      'code.P': 'Present', 'code.AL': 'Annual leave', 'code.SL': 'Sick leave', 'code.OFF': 'Day off', 'code.AB': 'Absent', 'code.UL': 'Unpaid leave',
      'cty.IN': 'In-Country', 'cty.OUT': 'Outside-Country',
      'status.Planned': 'Planned', 'status.Mobilizing': 'Mobilizing', 'status.In Progress': 'In Progress', 'status.Standby': 'Standby', 'status.Completed': 'Completed', 'status.Cancelled': 'Cancelled',
      'wbs.new': 'New job', 'wbs.board': 'Board', 'wbs.schedule': 'Schedule', 'wbs.conflict': 'Same person on two sites', 'wbs.move': 'Move to',
      'ts.lock': 'Lock period', 'ts.unlock': 'Unlock', 'ts.locked': 'Locked by {by} · {at}', 'ts.clear': 'Clear', 'ts.fill': 'Fill selection',
      'ts.blank': 'Blank', 'ts.worked': 'Worked', 'ts.paid': 'Paid', 'ts.unpaid': 'Unpaid', 'ts.rate': 'Attendance', 'ts.invalid': 'Ineligible allowance ignored',
      'ts.legend': 'Legend', 'ts.select': 'Click a cell to edit · Shift+click to select a range · type a code letter',
      'ci.title': 'Daily check-in', 'ci.where': 'Location', 'ci.save': 'Save check-in', 'ci.saved': 'Saved · queued for sync', 'ci.locked': 'This day is locked',
      'ci.window': 'You can only edit today and the previous {n} days', 'ci.forbidden': 'Not allowed',
      'brief.title': 'Active assignment', 'brief.none': 'No active assignment', 'brief.checklist': 'Equipment checklist', 'brief.call': 'Call',
      'wa.hub': 'WhatsApp hub', 'wa.toCrew': 'Management → Crew', 'wa.toMgmt': 'Technician → Management', 'wa.template': 'Template', 'wa.recipient': 'Recipient',
      'wa.preview': 'Message preview (editable)', 'wa.send': 'Open WhatsApp', 'wa.group': 'Group links cannot pre-fill text: the message was copied, paste it in the group.',
      'wa.noNumber': 'Add a WhatsApp number first', 'wa.mgmtNumber': 'Management WhatsApp number', 'wa.crewNumbers': 'Crew / supervisor numbers for this job',
      'wa.t.dispatch': 'Job / WBS dispatch', 'wa.t.reminder': 'Timesheet / attendance reminder', 'wa.t.alert': 'Operational / safety alert',
      'wa.t.status': 'Daily status check-in', 'wa.t.issue': 'Delay / issue / NPT report', 'wa.t.request': 'Support / equipment / leave request',
      'wa.h.dispatch': 'JOB DISPATCH', 'wa.h.reminder': 'TIMESHEET REMINDER', 'wa.h.alert': 'OPERATIONAL / SAFETY ALERT', 'wa.h.status': 'DAILY STATUS',
      'wa.h.issue': 'DELAY / NPT REPORT', 'wa.h.request': 'REQUEST', 'wa.l.job': 'Job', 'wa.l.client': 'Client', 'wa.l.site': 'Site', 'wa.l.sizes': 'Sizes',
      'wa.l.dates': 'Dates', 'wa.l.crew': 'Crew', 'wa.l.notes': 'Notes', 'wa.l.missing': 'Please submit your check-in for', 'wa.l.status': 'Status',
      'wa.l.bonus': 'Allowances', 'wa.l.period': 'Period', 'wa.l.npt': 'NPT hours', 'wa.l.reason': 'Reason', 'wa.l.kind': 'Type', 'wa.l.details': 'Details',
      'wa.l.emp': 'Technician', 'wa.l.date': 'Date', 'wa.l.alert': 'Alert', 'wa.l.all': 'All crew checked in ✅', 'wa.kind.Support': 'Support',
      'wa.kind.Equipment': 'Equipment', 'wa.kind.Leave': 'Leave', 'wa.reason': 'Reason / description', 'wa.hours': 'NPT hours', 'wa.alertText': 'Alert text',
      'io.export': 'Export', 'io.import': 'Import', 'io.employees': 'Employees', 'io.timesheet': 'Timesheet', 'io.combined': 'Combined (employees + timesheet)',
      'io.summary': 'Summary', 'io.jobs': 'Jobs / WBS', 'io.snapshot': 'Snapshot (JSON)', 'io.csv': 'CSV (UTF-8)', 'io.xls': 'Excel (.xls)', 'io.layout': 'Layout',
      'io.xlsx': 'Excel (.xlsx)', 'io.workbook': 'Company timesheet workbook', 'io.workbookHint': 'One sheet per year: 8 employee columns, 38 columns per month, a code row and a WBS row per person, totals by your symbols.',
      'io.year': 'Year', 'io.fieldtime': 'Field-Time-Sheet backup (JSON)', 'io.ftsLocal': 'Import from Field-Time-Sheet on this browser', 'io.ftsNone': 'No Field-Time-Sheet data was found in this browser.',
      'io.ftsHint': 'Reads the old Field-Time-Sheet app saved on this same site and browser. Nothing is changed there.', 'io.newSites': 'New rigs / WBS', 'io.newClients': 'New clients', 'io.jobsN': 'Dispatch jobs', 'io.sheets': 'Sheets',
      'rep.title': 'Daily report', 'rep.pob': 'POB', 'rep.fleet': 'Rig fleet', 'rep.attention': 'Needs attention', 'rep.days': '{n} days to target', 'rep.late': '{n} days overdue', 'rep.jobs': "Today's jobs", 'rep.moves': 'Move days', 'rep.tbm': 'Toolbox meetings', 'rep.leave': 'On leave / sick',
      'rep.open': 'Daily report', 'rep.copy': 'Copy', 'rep.copied': 'Copied',
      'cs.READY': 'Ready', 'cs.ONRIG': 'On rig', 'cs.WORKSHOP': 'Workshop', 'cs.VACATION': 'Vacation', 'cs.SICK': 'Sick', 'cs.title': 'Crew status', 'cs.auto': 'Automatic', 'cs.until': 'Until', 'cs.manual': 'set manually',
      'fl.OVERDUE': 'Overdue', 'fl.DUE_SOON': 'Due soon', 'fl.ON_TRACK': 'On track', 'fl.WORKING': 'Working', 'fl.NA': 'N/A',
      'ft.STARTING_TODAY': 'Starting today', 'ft.WORKING_TODAY': 'Working today', 'ft.REQUESTED': 'Requested', 'ft.NOT_REPORTED': 'Not reported',
      'wbs.fleet': 'Fleet', 'fleet.title': 'Rig fleet', 'fleet.area': 'Field area', 'fleet.activity': 'Activity', 'fleet.size': 'Current size', 'fleet.next': 'Next size', 'fleet.started': 'Started', 'fleet.target': 'Target date',
      'fleet.days': 'Days', 'fleet.flag': 'Flag', 'fleet.timing': 'Timing', 'fleet.crew': 'Crew today', 'fleet.edit': 'Update', 'fleet.sizes': 'Rigs by size', 'fleet.history': 'Job history', 'fleet.avg': 'Average days', 'fleet.crewDays': 'Crew-days', 'fleet.clear': 'Clear', 'fleet.attention': 'Fleet attention', 'fleet.mix': 'Current → next sizes',
      'tbm.title': 'Toolbox meeting (TBM)', 'tbm.add': 'New TBM', 'tbm.template': 'Template', 'tbm.topic': 'Topic', 'tbm.hazards': 'Hazards', 'tbm.controls': 'Controls', 'tbm.attendees': 'Attendees', 'tbm.by': 'Conducted by', 'tbm.print': 'Print', 'tbm.list': 'Meetings held', 'tbm.sign': 'Signature',
      'io.vacation': 'Vacation schedule',
      'tk.title': 'Service ticket (PDF / scan)', 'tk.hint': 'Read a service ticket, check the fields, then save it to the job (and the crew days to the timesheet). The PDF/scan reader downloads only when you use it.',
      'tk.read': 'Read PDF text', 'tk.ocr': 'Read a scan (OCR)', 'tk.ocrHint': 'For scanned PDFs and photos. The first use downloads about 8 MB.', 'tk.pick': 'Choose a PDF or photo first', 'tk.notPdf': 'This is not a PDF — use “Read a scan (OCR)” for photos.',
      'tk.loading': 'Loading the reader…', 'tk.noText': 'No text in this PDF (it looks scanned) — use “Read a scan (OCR)”.', 'tk.libBad': 'The downloaded reader did not match its fingerprint, so it was not run.', 'tk.libNet': 'Could not download the reader',
      'tk.found': 'Fields found', 'tk.no': 'Ticket no.', 'tk.hours': 'Hours', 'tk.push': 'Add crew days to the timesheet with code', 'tk.save': 'Save ticket to job', 'tk.saved': 'Ticket saved to WBS {wbs}', 'tk.text': 'Text read from the file', 'tk.newJob': 'New job', 'tk.existing': 'Adds to job', 'mv.hint': 'Two or more WBS on one day (e.g. 2346, 2356) count as a move day.',
      'nav.smart': 'Smart ops', 'nav.s.smart': 'Smart',
      'al.title': 'Alerts', 'al.none': 'No alerts — all rigs on track, timesheets complete, no one due off rotation.', 'al.overdue': '{rig}: target date passed {n} days ago ({date})', 'al.dueToday': '{rig}: due today ({date})', 'al.dueSoon': '{rig}: due in {n} days ({date})',
      'al.missing': '{name} ({emp}): {n} timesheet days missing ({from} → {to})', 'al.rotDue': '{name} ({emp}): {n} days on, {left} days left of {on} — due off {date}', 'al.rotOver': '{name} ({emp}): {n} days on — past the {on}-day rotation',
      'al.k.fleet': 'Rigs', 'al.k.missing': 'Timesheets', 'al.k.rotation': 'Rotation', 'al.fill': 'Fill in', 'al.open': 'Open', 'al.count': '{n} alerts',
      'cp.title': 'Crew planning', 'cp.hint': 'Ready crew ranked for each rig that needs one: longest rest first, a fair share of field days, then experience on that rig and size.', 'cp.none': 'No rig is waiting for a crew. Set a target date or next size in WBS → Fleet.',
      'cp.rest': 'rested {n} days', 'cp.restNone': 'no recent field days', 'cp.field': '{n} field days in {days}', 'cp.site': '{n} days on this rig before', 'cp.size': '{n} days on {size}', 'cp.short': 'only {n} days rest (min {min})',
      'nav.crew': 'Certificates & leave', 'al.k.ccert': 'Crew certificate', 'al.k.leave': 'Leave', 'al.ccertExpired': '{name}: {kind} expired on {date}', 'al.ccertSoon': '{name}: {kind} expires in {n} days ({date})', 'al.leavePending': '{name}: leave request {from} → {to} ({n} days) waits for a decision', 'al.leaveClash': '{name}: leave {from} → {to} clashes with job {wbs}', 'cp.certExpired': '{kind} expired {date}', 'lv.title': 'Leave', 'lv.new': 'New leave', 'lv.request': 'Request leave', 'lv.type': 'Leave type', 'lv.from': 'From', 'lv.to': 'To', 'lv.days': 'Days', 'lv.note': 'Note', 'lv.status': 'Status', 'lv.st.Pending': 'Pending', 'lv.st.Approved': 'Approved', 'lv.st.Rejected': 'Rejected', 'lv.st.Cancelled': 'Cancelled', 'lv.approve': 'Approve', 'lv.reject': 'Reject', 'lv.cancel': 'Cancel leave', 'lv.decided': '{status} by {by} · {at}', 'lv.requested': 'Requested by {by} · {at}', 'lv.balance': 'Leave balance', 'lv.year': 'Year', 'lv.entitlement': 'Days per year', 'lv.taken': 'Taken', 'lv.pending': 'Pending', 'lv.remaining': 'Remaining', 'lv.other': 'Other leave', 'lv.clash': 'Clashes with job {wbs}', 'lv.none': 'No leave', 'lv.onLeave': 'On leave', 'lv.sent': 'Leave request sent', 'lv.mine': 'My leave', 'lv.types': 'Leave types — KEY | Name EN | Name AR | timesheet code | counts against the balance (yes / no)', 'lv.daysDefault': 'Leave days per year (default)', 'lv.daysEmp': 'Leave days per year (this person; empty = company default)', 'lv.badDates': 'Check the dates', 'lv.all': 'All', 'lv.decisionNote': 'Decision note', 'cc.title': 'Crew certificates', 'cc.new': 'Add certificate', 'cc.kind': 'Certificate type', 'cc.number': 'Certificate no.', 'cc.issued': 'Issued', 'cc.expires': 'Expires', 'cc.issuer': 'Issued by', 'cc.files': 'File / photo', 'cc.st.expired': 'Expired', 'cc.st.d7': '≤ 7 days', 'cc.st.d30': '≤ 30 days', 'cc.st.d60': '≤ 60 days', 'cc.st.ok': 'Valid', 'cc.st.none': 'No expiry', 'cc.kinds': 'Crew certificate types', 'cc.kindsHelp': 'Your own list, one per line — for example first aid, H2S, working at height, medical fitness.', 'cc.import': 'Import crew certificates', 'cc.importHelp': 'Excel (.xlsx / .xls) or CSV, one row per certificate. Each row finds its person by employee no., or by name when the name is unique. Type, number, issue and expiry dates; the same person + type + number updates a certificate.', 'cc.none': 'No certificates', 'cc.newKinds': 'New certificate types: {list}', 'cc.mine': 'My certificates', 'cc.status': 'Certificates', 'cc.person': 'Person', 'cc.photoNew': 'New photo from the technician', 'cc.photoSent': 'Photo sent by {by} · {at}', 'cc.photoCheck': 'Photo checked ✓', 'cc.photoChecked': 'Checked', 'dp.issues': 'Check before dispatch', 'dp.iss.leave': '{name}: on leave {from} → {to}', 'dp.iss.leave-pending': '{name}: leave request {from} → {to}', 'dp.iss.ccert-expired': '{name}: {kind} expired {date}', 'dp.iss.ccert-during': '{name}: {kind} expires {date}, during the job', 'dp.confirm': 'Dispatch anyway?', 'pob.onLeave': 'On approved leave',
      'cp.skill': '{skill}: {level}', 'sk.title': 'Job skills', 'sk.skill': 'Skill', 'sk.level': 'Level', 'sk.note': 'Note', 'sk.lv.Trainee': 'Trainee', 'sk.lv.Competent': 'Competent', 'sk.lv.Expert': 'Expert', 'sk.lv.': 'Not assessed', 'sk.add': '+ Skill', 'sk.none': 'No skills recorded', 'sk.needed': 'Skills needed', 'sk.any': 'Any skill', 'sk.has': 'Has the skill', 'sk.list': 'Job skills (company list)', 'sk.listHelp': 'Your own list, one per line — for example tong operator, CRT operator, torque-turn operator, stabber, supervisor, helper. Used in People, crew planning and Dispatch.',
      'pi.title': 'Import people', 'pi.help': 'Excel (.xlsx / .xls) or CSV. Only a name is needed: people without an employee ID get a new ID. Skill / Level / Note columns (also "Skill 2", "Level 2"), or one "Skills" column like "Tong operator: Expert; Helper: Trainee", fill the assessment. Levels: Trainee / Competent / Expert (or 1 / 2 / 3).', 'pi.template': 'Empty template', 'pi.newId': 'new ID', 'pi.newSkills': 'New skills: {list}', 'pi.addSkills': 'They will be added to the company list.', 'pi.keepSkills': 'Only an admin adds them to the company list; they are kept on each person.', 'pi.col': 'Column for', 'pi.none': '— not in the sheet —',
      'ei.title': 'Import equipment', 'ei.help': 'Excel (.xlsx / .xls) or CSV with your equipment list. Columns are matched by header (Arabic or English). Rows update the asset with the same asset no., else the same serial. Certificate type / number / dates add or update certificates.', 'ei.certs': 'Certificates', 'imp.warn': 'Warnings', 'imp.file': 'Choose file', 'ws.name': 'Name',
      'cp.suggest': 'Suggest crew', 'cp.use': 'Dispatch this crew', 'cp.applied': 'Suggested crew selected', 'cp.noReady': 'No ready crew for this date', 'cp.score': 'Score', 'cp.why': 'Why',
      'sf.suggest': 'Suggested', 'sf.apply': 'Use', 'sf.from': 'from your past jobs, tickets and timesheets',
      'ai.title': 'AI assistant', 'ai.off': 'The assistant is off. It turns on only when you add your own Anthropic API key in Settings → AI assistant. Until then nothing is sent anywhere.', 'ai.goSettings': 'Open settings',
      'ai.report': 'Write today\'s daily report', 'ai.ask': 'Ask a question', 'ai.askPh': 'e.g. Who should go to Rig 205 next week? Which rigs are late?', 'ai.send': 'Ask', 'ai.thinking': 'Thinking…', 'ai.sent': 'What is sent', 'ai.sentHint': 'Only this text (and your question) goes to Anthropic, from this device, with your key.',
      'ai.reportQ': 'Write today\'s daily operations report for management from this data: a short summary first, then rigs, crew, jobs, alerts and what needs a decision today. Plain words, ready to paste into WhatsApp.',
      'ai.err': 'The assistant could not answer', 'ai.refused': 'The assistant declined this request.', 'ai.copy': 'Copy', 'ai.key': 'API key (kept on this device only)', 'ai.keyPh': 'sk-ant-…', 'ai.model': 'Model', 'ai.anon': 'Hide names and IDs (send Crew-01, Crew-02…)',
      'ai.save': 'Turn on with this key', 'ai.remove': 'Remove key and turn off', 'ai.on': 'On — using your key on this device', 'ai.offShort': 'Off', 'ai.keyNote': 'Your key is stored only in this browser. It is never synced, exported or shown again. Requests go straight from this device to api.anthropic.com and are billed to your Anthropic account.',
      'ai.badKey': 'That does not look like an Anthropic API key.', 'ai.saved': 'AI assistant turned on', 'ai.removed': 'Key removed — AI assistant off',
      'sm.title': 'Smart rules', 'sm.dueSoonDays': 'Rig "due soon" (days before target)', 'sm.lookbackDays': 'Check missing timesheet days (last N days)', 'sm.rotationDays': 'Default rotation (days on)', 'sm.rotationWarnDays': 'Warn before rotation ends (days)', 'sm.minRestDays': 'Minimum rest before the next rig (days)', 'sm.fairWindowDays': 'Fairness window (days)',
      'io.matrix': 'Matrix (day columns)', 'io.long': 'Long (row per day)', 'io.preview': 'Import preview', 'io.add': 'New', 'io.update': 'Update', 'io.reject': 'Rejected',
      'io.apply': 'Apply import', 'io.replace': 'Replace all', 'io.merge': 'Merge (newest wins)', 'io.done': 'Import applied: {n} records',
      'sync.title': 'Sync', 'sync.enabled': 'Enable sync', 'sync.target': 'Target', 'sync.url': 'Endpoint URL', 'sync.token': 'Bearer token',
      'sync.now': 'Sync now', 'sync.queue': '{n} changes queued', 'sync.ok': 'Synced', 'sync.fail': 'Sync failed — retry in {s}s', 'sync.offline': 'Offline — queued',
      'live.title': 'Live', 'live.btn': 'Online now and activity', 'live.online': 'Online now', 'live.none': 'Nobody else is online', 'live.you': 'you',
      'live.st.live': 'Live', 'live.st.connecting': 'Connecting…', 'live.st.down': 'Live updates paused — checking every 10 s', 'live.st.off': 'Live updates off', 'live.st.offline': 'Offline — {n} changes saved on this device, will send when back online',
      'live.feed': 'Activity', 'live.feedNone': 'No activity yet', 'live.f.all': 'All departments', 'live.f.mine': 'My department', 'live.f.important': 'Important only',
      'live.saved': 'saved', 'live.deleted': 'deleted', 'live.changed': 'changed',
      'live.follow': 'Follow', 'live.following': 'Following {name}', 'live.stop': 'Stop following', 'live.share': 'Follow me (share my screen)', 'live.sharing': 'Others can follow your screen', 'live.shareStop': 'Stop sharing', 'live.ended': '{name} stopped sharing', 'live.sharingBadge': 'sharing',
      'live.editing': '{name} is editing this record too', 'live.conflict': '{name} changed this record while you were editing it ({at}). Saving will replace their change.', 'live.reloadRec': 'Load their version',
      'fu.k.start': "Work started", 'fu.k.finish': "Work finished", 'fu.ph.rigup': "Rig up", 'fu.ph.pickup': "Picking up", 'fu.ph.running': "Running", 'fu.ph.cementing': "Cementing", 'fu.ph.rigdown': "Rig down", 'fu.ph.other': "Other work", 'fu.need.spare': "Spare part", 'fu.it.dies': "Dies", 'fu.it.seals': "Seals", 'fu.it.couplings': "Couplings", 'fu.it.hoses': "Hoses", 'fu.note': "Note",
      'live.ev.jstart': "▶ Work started · {ref} · {by}", 'live.ev.jfinish': "■ Work finished · {ref} · {by}", 'live.ev.jprog': "📈 Progress · {ref} · {by}",
      'fu.title': "Field updates", 'fu.k.progress': "Progress", 'fu.k.delay': "Delay", 'fu.k.hse': "Safety", 'fu.k.help': "Help needed", 'fu.joints': "{n} joints", 'fu.min': "{h} h {m} min", 'fu.dr.weather': "Weather", 'fu.dr.rig': "Rig not ready", 'fu.dr.equipment': "Equipment problem", 'fu.dr.client': "Client decision", 'fu.dr.waiting': "Waiting on materials", 'fu.dr.other': "Other reason", 'fu.ht.incident': "Incident", 'fu.ht.nearMiss': "Near miss", 'fu.ht.observation': "Observation", 'fu.need.tool': "Tool", 'fu.need.person': "Person", 'fu.it.tongs': "Power tongs", 'fu.it.elevator': "Elevator", 'fu.it.slips': "Slips", 'fu.it.torque': "Torque gauge", 'fu.it.spares': "Spare parts", 'fu.it.other': "Something else", 'fu.it.supervisor': "Supervisor", 'fu.it.operator': "Operator", 'fu.it.mechanic': "Mechanic", 'fu.it.medic': "Medic", 'fu.open': "Open", 'fu.done': "Done", 'fu.markDone': "Mark done", 'fu.none': "No field updates today", 'fu.today': "Today from the field", 'fu.hse': "Safety reports from the field", 'fu.hseNone': "No open safety reports", 'fu.review': "Reviewed ✓", 'fu.st.Open': "Open", 'fu.st.Reviewed': "Reviewed", 'fu.st.Closed': "Closed", 'fu.photo': "Photo", 'nav.notif': "Daily alerts", 'nav.s.notif': "Alerts", 'nf.title': "Daily alerts", 'nf.sub': "Everything your technicians sent today: work started, progress, delays, safety, requests, finished work, timesheet days, leave and certificates.", 'nf.today': "Today", 'nf.yesterday': "Yesterday", 'nf.prev': "Previous day", 'nf.next': "Next day", 'nf.day': "Day", 'nf.total': "All", 'nf.c.progress': "Progress", 'nf.c.delay': "Delays", 'nf.c.safety': "Safety", 'nf.c.decide': "Need a decision", 'nf.c.unread': "Unread", 'nf.t.start': "Work started", 'nf.t.progress': "Progress", 'nf.t.delay': "Delay", 'nf.t.safety': "Safety", 'nf.t.help': "Needs something", 'nf.t.finish': "Work finished", 'nf.t.timesheet': "Timesheet", 'nf.t.leave': "Leave request", 'nf.t.cert': "Certificate", 'nf.p.high': "High", 'nf.p.medium': "Medium", 'nf.p.normal': "Normal", 'nf.s.new': "New", 'nf.s.read': "Read", 'nf.s.handled': "Handled", 'nf.g.time': "By time", 'nf.g.job': "By job / rig", 'nf.g.type': "By type", 'nf.g.emp': "By technician", 'nf.f.type': "Type", 'nf.f.prio': "Priority", 'nf.f.site': "Rig / site", 'nf.f.emp': "Technician", 'nf.f.unread': "Unread only", 'nf.f.decide': "Needs a decision", 'nf.all': "All", 'nf.readAll': "Mark all read", 'nf.handled': "Handled", 'nf.markHandled': "Mark handled", 'nf.open': "Open", 'nf.none': "No alerts for this day.", 'nf.noneF': "No alerts match the filters.", 'nf.back': "Back to alerts", 'nf.csv': "CSV", 'nf.pdf': "PDF", 'nf.keep': "Alerts are kept for {n} days, then deleted. Any earlier day in that time can be opened here.", 'nf.settings': "My alert settings", 'nf.recv': "Alert types I receive", 'nf.sound': "Sound for new alerts", 'nf.toast': "Pop-up for new alerts", 'nf.saved': "Saved", 'nf.new': "New alert · {type} · {name}", 'nf.newMany': "{n} new alerts", 'nf.noItem': "This record is not on this device or not open to you.", 'nf.noPage': "Your section cannot open this page.", 'nf.day.act': "Day {date}: {code}", 'nf.per.act': "Sent his timesheet {from} → {to}", 'nf.leave.act': "{type} · {from} → {to}", 'nf.cert.act': "Sent a photo of {kind}", 'nf.noJob': "No job", 'nf.loading': "Loading…", 'nf.col.time': "Time", 'nf.col.type': "Type", 'nf.col.prio': "Priority", 'nf.col.emp': "Technician", 'nf.col.job': "Job / WBS", 'nf.col.site': "Rig / site", 'nf.col.sum': "Summary", 'nf.col.state': "Status", 'nf.count': "{n} unread alerts", 'al.k.tsreq': "Day change", 'al.k.tper': "Timesheet", 'al.tsreq': "{name} asks to change {date}: {from} → {to}", 'rep.tsreq': "Day changes waiting for approval: {n}", 'live.ev.tsreq': "📝 Day change request · {ref} · {by}", 'live.ev.tsreqd': "📝 Day change {status} · {ref}", 'live.mod.tsRequests': "day request", 'tr.title': "Day change approvals", 'tr.sub': "Technicians' changes to their own days wait here until their approver or team supervisor decides.", 'tr.person': "Person", 'tr.date': "Day", 'tr.old': "Was", 'tr.new': "Asks for", 'tr.status': "Status", 'tr.approve': "Approve", 'tr.reject': "Reject", 'tr.note': "Reason (shown to the technician)", 'tr.none': "No requests", 'tr.pending': "Waiting", 'tr.history': "Decided", 'tr.st.Pending': "Waiting", 'tr.st.Approved': "Approved", 'tr.st.Rejected': "Rejected", 'tr.st.Cancelled': "Replaced", 'tr.by': "{by} · {at}", 'tr.noRight': "Only {name}'s approver or team supervisor", 'tr.approver': "Approver", 'f.team': "Team", 'f.approver': "Direct approver", 'f.approver2': "Backup approver", 'login.id': "Employee no. (or user name)", 'login.pass': "Password", 'cloud.idOrEmail': "Employee no. or email", 'cloud.needLink': "Open the company link (QR) on this device first, then sign in with your employee number.", 'cloud.useNumber': "Technicians sign in with the employee number only: press “Technician sign-in”.", 'cloud.locked': "Locked after 5 wrong passwords. Ask the admin for a new temporary password.", 'cloud.left': "{n} tries left",
      'acc.techNote': "Technicians need no account: they scan the company QR and type their employee number.", 'acc.techOk': "Employee no. is enough",
      'qr.open': "Company QR", 'qr.title': "Company QR for the technician app", 'qr.sub': "One QR for everyone. Print it or send it on WhatsApp.", 'qr.s1': "Scan the QR with the phone camera", 'qr.s2': "Choose your language", 'qr.s3': "Type your employee number", 'qr.office': "Office staff: choose Office and use your employee number and password.", 'qr.loading': "Preparing the company link…", 'qr.copy': "Copy link", 'qr.wa': "Send on WhatsApp", 'qr.waText': "Our team app: open the link and type your employee number.", 'qr.priv': "The technician app shows no salary or bank data. Anyone with the link and an employee number can open that person's technician app.",
      'acc.open': "Office accounts", 'acc.title': "Office sign-in accounts", 'acc.help': "Office staff sign in with their employee number and their own password. Each selected person gets a temporary password, shown once on the invitation sheet; they choose their own password the first time. Technicians need no account.", 'acc.selNew': "Everyone without an account", 'acc.selAll': "Everyone", 'acc.selNone': "Nobody", 'acc.kind': "Account", 'acc.kind.office': "Office", 'acc.kind.tech': "Technician app", 'acc.state': "Now", 'acc.has': "Has an account", 'acc.none': "No account yet", 'acc.mustChange': "must choose a password", 'acc.again': "Selecting someone who already has an account gives them a new temporary password; the old password stops working.", 'acc.create': "Create {n} accounts", 'acc.createOne': "Create account", 'acc.confirmReset': "The old password will stop working. Continue?", 'ivt.title': "Invitation sheet", 'ivt.gone': "The invitation sheet is closed. Temporary passwords are shown only once; to give someone a new one, open the person and press “New temporary password”.", 'ivt.waAll': "Send on WhatsApp ({i} of {n})", 'ivt.waDone': "All sent", 'ivt.close': "Close (temporary passwords disappear)", 'ivt.closeAsk': "After closing, these temporary passwords cannot be shown again. Did you print, save or send them?", 'ivt.once': "These temporary passwords are shown only now. Print, save as PDF/CSV or send them before closing this page.", 'ivt.note': "Open the link, choose Office, type your employee number and this temporary password. You will choose your own password the first time.", 'ivt.wa1': "Send on WhatsApp", 'ivt.noMobile': "No mobile number", 'ivt.wa': "Hello {name}, your {co} office account is ready.\nEmployee no.: {no}\nTemporary password: {pin}\nApp: {link}\nYou will choose your own password the first time.", 'pin.newTitle': "Choose your own password", 'pin.newHelp': "This is your first sign-in. Choose a password of at least 6 characters that only you know (not your employee number).", 'pin.new': "New password", 'pin.again': "Type it again", 'pin.save': "Save and enter", 'pin.weak': "Too easy to guess: use at least 6 characters, not 123456 and not your employee number.", 'pin.mismatch': "The two passwords are not the same", 'pin.reset': "New temporary password", 'cloud.pinSignin': "Sign in with my PIN", 'pin.onceNote': "Write it down now: it is shown only once. Press Save to keep it; the user chooses a new password at the first sign-in.", 'pin.locked': "Locked after 5 wrong passwords. Ask the admin for a new temporary password.", 'f.empLink': "Linked employee (approver)", 'team.operations': "Operations", 'team.workshop': "Workshop (+ Operations)", 'team.office': "Office", 'tr.rejectNeedsNote': "Write a reason for the technician", 'nav.approvals': "Timesheet review", 'al.tper': "{name} sent the timesheet {from} → {to}", 'rep.tper': "Timesheets waiting for review: {n}",
      'live.ev.tpers': "📝 Timesheet sent · {ref} · {by}", 'live.ev.tperd': "📝 Timesheet {status} · {ref}", 'live.mod.techTs': "technician day", 'live.mod.tsPeriods': "timesheet period",
      'rv.title': "Timesheet review", 'rv.sub': "Each day has the technician's record (from his phone) and the office record (official: payroll, invoices, dashboards). Compare, decide, then approve or return the period.",
      'rv.period': "Period of", 'rv.prev': "Previous period", 'rv.next': "Next period", 'rv.team': "Team", 'rv.rig': "Rig / site", 'rv.all': "All", 'rv.onlyDiff': "Only differences", 'rv.notSent': "Not submitted",
      'rv.person': "Person", 'rv.range': "Period", 'rv.status': "Status", 'rv.office': "Office record", 'rv.tech': "Technician record", 'rv.diffs': "Differences", 'rv.sent': "Submitted",
      'rv.open': "Review", 'rv.approve': "Approve", 'rv.return': "Return", 'rv.reopen': "Reopen", 'rv.none': "Nobody matches these filters", 'rv.sel': "{n} selected", 'rv.selAll': "Select all",
      'rv.bulkApprove': "Approve selected", 'rv.bulkReturn': "Return selected", 'rv.bulkHelp': "Approving from the list keeps the office value where both records differ and fills empty office days from the technician record.",
      'rv.st.draft': "Draft", 'rv.st.submitted': "Submitted", 'rv.st.approved': "Approved", 'rv.st.partial': "Partly approved", 'rv.st.returned': "Returned",
      'rv.reason': "Reason (shown to the technician)", 'rv.reasonPick': "Choose a reason", 'rv.rs.missing': "Days are missing", 'rv.rs.wrongCode': "Wrong day type", 'rv.rs.noNote': "Add a note for the changed days", 'rv.rs.dates': "Check the job dates", 'rv.rs.other': "Other",
      'rv.needReason': "Choose or write a reason", 'rv.noRight': "Only the person's approver or team supervisor", 'rv.locked': "Approved and locked", 'rv.adminOnly': "Only an admin can reopen an approved period",
      'rv.acceptMatching': "Accept all matching", 'rv.acceptMatchingHelp': "Technician days the office has not filled, and days where both agree", 'rv.acceptTech': "Accept all technician entries", 'rv.keepOffice': "Keep office for all differences",
      'rv.takeTech': "Technician", 'rv.keepOff': "Office", 'rv.other': "Other", 'rv.note': "Note for the technician", 'rv.undecided': "{n} differences not decided (the office value stays)",
      'rv.day': "Day", 'rv.final': "Decision", 'rv.empty': "—", 'rv.byMe': "recorded by the technician", 'rv.changes': "Changed by the office", 'rv.log': "History",
      'rv.act.submit': "Submitted", 'rv.act.return': "Returned", 'rv.act.approved': "Approved", 'rv.act.partial': "Partly approved", 'rv.act.reopen': "Reopened",
      'rv.approved': "Approved — the office record is updated and the period is locked", 'rv.returned': "Returned to the technician", 'rv.reopened': "Reopened", 'rv.confirmBulk': "Approve {n} periods?", 'rv.confirmReopen': "Reopen this approved period? The lock is removed.",
      'rv.reopenReason': "Why reopen? (shown to the technician)", 'rv.back': "Back to the list", 'rv.dayLocked': "Closed period: the office value stays", 'rv.counts': "{code} {n}",
      'wid.title': "Timesheets", 'wid.pending': "Waiting for review", 'wid.late': "Late (not sent)", 'wid.diffs': "Differing days", 'live.ev.help': "🙋 Help needed · {ref} · {by}", 'live.mod.jobUpdates': "field update", 'live.mod.hseReports': "HSE report", 'rep.field': "Field updates (last 24 h)", 'rep.fieldNone': "No field updates", 'sync.localOnly': "This computer is not connected to the cloud: technicians on their own phones will not see changes made here, and you will not see theirs.", 'sync.connect': "Connect to cloud",
      'live.ev.hse': '🚨 HSE incident · {ref} · {by}', 'live.ev.crew': '👷 Crew change · {ref} · {by}', 'live.ev.delay': '⏳ Job delayed · {ref} · {by}', 'live.ev.cert': '🪪 Certificate expiring · {ref}', 'live.ev.leave': '🌴 Leave {status} · {by}',
      'live.hse': 'Report HSE incident', 'live.hseBadge': 'HSE incident',
      'live.mod.employees': 'person', 'live.mod.jobs': 'job', 'live.mod.ts': 'timesheet', 'live.mod.fleet': 'rig', 'live.mod.crewStatus': 'crew status', 'live.mod.locks': 'period lock', 'live.mod.assets': 'equipment', 'live.mod.certs': 'equipment certificate', 'live.mod.maint': 'maintenance', 'live.mod.preps': 'job preparation', 'live.mod.crewCerts': 'crew certificate', 'live.mod.leaves': 'leave', 'live.mod.contracts': 'contract', 'live.mod.contacts': 'contact', 'live.mod.activities': 'client activity', 'live.mod.invoices': 'invoice', 'live.mod.payroll': 'payroll', 'live.mod.import': 'import', 'live.mod.company': 'company settings',
      'sync.local': 'Local only', 'sync.note': 'Without an endpoint, data is shared on this device (and by snapshot). Roles are enforced by the server, not this file.',
      'set.company': 'Company & brand', 'set.profiles': 'Company profiles', 'set.newProfile': 'New company', 'set.activate': 'Activate',
      'set.nameEn': 'Company name (English)', 'set.nameAr': 'Company name (Arabic)', 'set.taglineEn': 'Tagline (English)', 'set.taglineAr': 'Tagline (Arabic)',
      'set.logo': 'Logo', 'set.logoUpload': 'Upload image', 'set.logoUrl': 'Logo URL', 'set.logoSvg': 'Paste SVG', 'set.logoNone': 'Use monogram',
      'set.primary': 'Primary color', 'set.accent': 'Accent color', 'set.reset': 'Reset colors', 'set.contrast': 'Low contrast — text stays readable, but the brand color may be hard to see',
      'set.lists': 'Lists', 'set.clients': 'Clients / contracts', 'set.sites': 'Sites / rigs / locations', 'set.roles': 'Roles', 'set.types': 'Employment types',
      'set.sizes': 'Pipe / item sizes', 'set.codes': 'Attendance codes', 'set.bonus': 'Allowance codes', 'set.periods': 'Pay / billing periods',
      'set.periodFor': 'Period for {type}', 'set.homeCountry': 'Home country (ISO)', 'set.users': 'Management users', 'set.techWindow': 'Technician edit window (days back)', 'set.siteMap': 'Map link or lat,lng (directions for technicians)', 'set.fieldPayslip': 'Technician app: show “My payslip”',
      'set.wbsPattern': 'WBS code pattern', 'set.onePerLine': 'One per line', 'set.storage': 'Storage used: {kb} KB',
      'p.daily': 'Daily', 'p.weekly': 'Weekly', 'p.semi-monthly-16-15': 'Semi-monthly (16th–15th)', 'p.semi-monthly-1-15': 'Semi-monthly (1–15 / 16–end)',
      'p.monthly': 'Monthly', 'p.custom': 'Custom',
      'sum.title': 'Timesheet summary', 'sum.pobTitle': 'POB by day',
      'cloud.title': 'Company cloud', 'cloud.connect': 'Connect this device to the company cloud', 'cloud.url': 'Supabase project URL', 'cloud.anon': 'Public (anon) key',
      'cloud.email': 'Email', 'cloud.password': 'Password', 'cloud.signin': 'Sign in', 'cloud.signup': 'Create admin account & connect', 'cloud.setup': 'Sign in & connect company',
      'cloud.continueAs': 'Continue as {email}', 'cloud.disconnect': 'Disconnect this device from the cloud', 'cloud.pick': 'Choose company', 'cloud.noAccess': 'This account has no company access yet — ask your admin to invite it.',
      'cloud.connected': 'Connected to the cloud', 'cloud.users': 'Cloud users & roles', 'cloud.invite': 'Invite / update user', 'cloud.tempPassword': 'Temporary password (8+)',
      'cloud.link': 'Device connect link', 'cloud.linkHint': 'Open this link on a phone or PC (where ops.html is hosted) to connect it, then sign in.', 'cloud.reload': 'Re-download from cloud',
      'cloud.rejected': '{n} change(s) refused by the server', 'cloud.reauth': 'Cloud session expired — sign in again', 'cloud.empMissing': 'Employee {id} not found in the company data',
      'cloud.notice': 'Roles are enforced by the server: each user signs in with their own account.', 'cloud.as': 'Signed in as {email}', 'cloud.remove': 'Remove access', 'cloud.refused': 'Refused by server',
      'cloud.mode': 'Cloud mode', 'cloud.loading': 'Connecting…',
      'set.codesTitle': 'Codes & symbols', 'set.codesHelp': 'Each company chooses its own symbols. Data is stored by fixed keys, so renaming a symbol never changes past records — only how they are shown and exported.', 'set.key': 'Key', 'set.symbol': 'Symbol', 'set.combos': 'Combinations (status + allowances → one day code)', 'reset.title': 'Sample data', 'reset.body': 'Start empty: removes every company profile, employee, job and timesheet saved in this browser and opens one empty company. Your language, theme and AI key stay. Nothing in the cloud is touched. This cannot be undone — export a snapshot first if you need anything.', 'reset.btn': 'Start empty / clear sample data', 'reset.confirm': 'Delete ALL data saved in this browser (every company profile, employee, job and timesheet) and start with one empty company? This cannot be undone.', 'reset.done': 'Cleared. Sign in as Admin with PIN 1234, then change the PINs in Settings.', 'set.addAllow': 'Add allowance', 'setup.title': 'Set up your company', 'setup.body': 'This company has no data yet. Add your own lists and codes in Settings — nothing is built in.', 'setup.clients': 'Clients & contracts', 'setup.sites': 'Sites / rigs (with WBS numbers)', 'setup.codes': 'Allowance codes & combinations', 'setup.open': 'Open settings', 'setup.askAdmin': 'Ask your admin to finish the setup in Settings.', 'setup.needLists': 'Add at least one client and one site in Settings first.', 'set.addCombo': 'Add combination', 'set.aliases': 'Import aliases (other spellings → your symbol), one per line: ALIAS = SYMBOL', 'ci.code': 'Day code',
      'nav.analytics': 'Analytics', 'p.all': 'All time', 'wbs.dispatch': 'Dispatch', 'wbs.rigs': 'Rigs & WBS',
      'ts.jump': 'Jump to day', 'ts.first': 'First day', 'ts.last': 'Last day',
      'pdf.btn': 'PDF', 'pdf.title': 'Download this page as a PDF file', 'pdf.making': 'Making the PDF…', 'pdf.done': 'PDF saved: {name}', 'pdf.fail': 'Could not make the PDF here ({err}). Opening Print instead.',
      'jm.title': 'Match the columns', 'jm.help': 'Each field is matched to a column of your sheet by its header. Change any that is wrong; the preview updates.', 'jm.none': '— not in the file —', 'jm.col': 'Column',
      'jm.wbs': 'WBS', 'jm.site': 'Site / rig', 'jm.client': 'Client', 'jm.contract': 'Contract', 'jm.sizes': 'Sizes', 'jm.status': 'Status', 'jm.start': 'Start date', 'jm.end': 'End date', 'jm.crew': 'Crew (IDs or names)',
      'jm.jobCode': 'Day code', 'jm.revenue': 'Revenue', 'jm.hours': 'Hours', 'jm.npt': 'NPT', 'jm.joints': 'Joints', 'jm.notes': 'Notes',
      'jm.ts': 'Also add crew days to the timesheet with code', 'jm.tsNote': 'Only blank days from start to end are filled (up to 62 days per job). Days already filled and locked periods are kept.',
      'jm.days': 'Timesheet days', 'jm.kept': 'Days already filled (kept)', 'jm.warn': 'Warnings', 'jm.rows': 'Rows', 'jm.headerRow': 'Header row', 'jm.template': 'Jobs template (.xlsx)',
      'jm.adminOnly': 'Unknown sites and clients are added only when an admin imports; they are listed as warnings.', 'jm.merge': 'Rows with the same WBS become one job; a WBS that already exists updates that job (crew and sizes are added).',
      'nav.equipment': 'Equipment', 'nav.workshop': 'Workshop', 'nav.hse': 'HSE', 'nav.month': 'My month',
      'dept.ops': 'Operations', 'dept.workshop': 'Workshop', 'dept.hse': 'HSE', 'dept.hr': 'Admin / HR', 'dept.finance': 'Finance', 'dept.mgmt': 'Management (all)', 'f.dept': 'Department', 'dept.only': 'Your section: {dept}', 'lvl.admin': 'admin', 'lvl.supervisor': 'supervisor', 'lvl.viewer': 'viewer',
      'al.k.cert': 'Certificates', 'al.k.maint': 'Maintenance', 'al.certExpired': '{asset}: {kind} certificate expired {n} days ago ({date})', 'al.certSoon': '{asset}: {kind} certificate expires in {n} days ({date})', 'al.maintOver': '{asset}: preventive maintenance overdue by {n} days ({date})', 'al.maintDue': '{asset}: preventive maintenance due in {n} days ({date})',
      'ws.assets': 'Asset register', 'ws.certs': 'Certificates & inspections', 'ws.maint': 'Maintenance', 'ws.schedule': 'Preventive schedule', 'ws.preps': 'Workshop prep per job',
      'ws.assetNo': 'Asset no.', 'ws.type': 'Type', 'ws.serial': 'Serial no.', 'ws.size': 'Size', 'ws.maker': 'Maker', 'ws.model': 'Model', 'ws.location': 'Location', 'ws.status': 'Status', 'ws.every': 'PM every (days)', 'ws.inService': 'In service since', 'ws.job': 'Job',
      'ws.kind': 'Kind', 'ws.number': 'Certificate no.', 'ws.issuer': 'Issued by', 'ws.issued': 'Issued', 'ws.expires': 'Expires', 'ws.files': 'Files', 'ws.desc': 'Work done', 'ws.by': 'Done by', 'ws.cost': 'Cost', 'ws.nextDue': 'Next due', 'ws.last': 'Last PM', 'ws.due': 'Due',
      'ws.newAsset': 'New asset', 'ws.addCert': 'Add certificate', 'ws.addMaint': 'Log maintenance', 'ws.newPrep': 'New prep', 'ws.people': 'Assigned people', 'ws.checklist': 'Checklist', 'ws.addItem': 'Add item', 'ws.addAsset': 'Add equipment', 'ws.required': 'Needed by',
      'ws.allStatus': 'All statuses', 'ws.none': 'No equipment yet — add the first asset.', 'ws.noPreps': 'No prep requests yet.', 'ws.blocked': 'Cannot assign: {why}', 'ws.dup': 'This asset no. already exists.', 'ws.pick': 'Choose equipment…', 'ws.fit': 'Fit for the job', 'ws.history': 'History',
      'ws.st.Available': 'Available', 'ws.st.On job': 'On job', 'ws.st.In maintenance': 'In maintenance', 'ws.st.Quarantine': 'Quarantine', 'ws.st.Retired': 'Retired',
      'ws.ck.COC': 'COC', 'ws.ck.Load test': 'Load test', 'ws.ck.NDT': 'NDT', 'ws.ck.Calibration': 'Calibration', 'ws.ck.Inspection': 'Inspection',
      'ws.mk.Preventive': 'Preventive', 'ws.mk.Corrective': 'Corrective', 'ws.mk.Inspection': 'Inspection',
      'ws.ps.Requested': 'Requested', 'ws.ps.In prep': 'In prep', 'ws.ps.Ready': 'Ready', 'ws.ps.Dispatched': 'Dispatched', 'ws.ps.Returned': 'Returned',
      'ws.cs.expired': 'Expired', 'ws.cs.soon': 'Expiring', 'ws.cs.ok': 'Valid', 'ws.fl.OVERDUE': 'Overdue', 'ws.fl.DUE_SOON': 'Due soon', 'ws.fl.OK': 'OK', 'ws.fl.NONE': 'No plan',
      'ws.i.status': '{asset} is {status}', 'ws.i.certExpired': '{asset}: {kind} expired {date}', 'ws.i.certSoon': '{asset}: {kind} expires {date}', 'ws.i.maintDue': '{asset}: maintenance due {date}', 'ws.i.busy': '{asset} is already on prep for {job}', 'ws.i.missing': 'Equipment not found',
      'hse.title': 'HSE', 'hse.sub': 'Incidents, near misses and observations, corrective actions, monthly figures and equipment compliance.', 'hse.out': 'Out of service', 'hse.tbm': 'Toolbox talks on open jobs',
      'ws.cl.0': 'Visual inspection', 'ws.cl.1': 'Function test', 'ws.cl.2': 'Certificates attached', 'ws.cl.3': 'Spares & consumables', 'ws.cl.4': 'Packed & tagged',
      'tm.title': 'My month', 'tm.days': 'Days', 'tm.jobs': 'Jobs this month', 'tm.totals': 'Month totals', 'tm.noJobs': 'No job days logged this month.', 'tm.wbs': 'WBS / job', 'tm.dayN': '{n} days', 'tm.log': 'Log a day',
      'ts.brush': 'Brush', 'ts.brushEdit': 'Edit (popup)', 'ts.brushCycle': 'Cycle codes', 'ts.brushClear': 'Clear', 'ts.brushWbs': 'Brush WBS', 'ts.wbsRow': 'WBS',
      'rng.title': 'Add days (date range)', 'rng.save': 'Save days', 'rng.saved': 'Saved {n} day(s) [{code}]',
      'dp.title': 'Open a job (dispatch)', 'dp.schedule': 'Schedule', 'dp.code': 'Job code pushed to the timesheet', 'dp.push': 'Push to the crew timesheet', 'dp.open': 'Open job',
      'dp.crew': 'Crew', 'dp.opened': 'Job WBS {wbs} opened', 'dp.send': 'Send', 'dp.attach': 'Attach files', 'dp.close': 'Close', 'dp.reopen': 'Reopen', 'dp.openBadge': 'OPEN', 'dp.closedBadge': 'CLOSED', 'dp.msg': 'Update message…', 'dp.none': 'No dispatched jobs yet.',
      'an.size': 'Jobs by size', 'an.client': 'Jobs by client & revenue', 'an.crew': 'Crew activity (select codes)', 'an.jobs': 'Jobs', 'an.crewUnits': 'Crew', 'an.selected': 'Selected', 'an.workDays': 'Work days', 'an.all': 'Select all', 'an.none': 'Clear',
      'rig.save': 'Save rigs', 'rig.add': 'Add rig / site', 'f.rotation': 'Rotation', 'f.department': 'Department', 'f.area': 'Area', 'f.position': 'Position', 'f.kind': 'Kind', 'f.group': 'POB group',
      'empty.none': 'Nothing here yet.', 'grp.Rig': 'Rigs', 'grp.Base': 'Base', 'grp.Dammam': 'Dammam' /* group name in data saved by earlier releases */, 'nav.s.dashboard': 'KPIs', 'nav.s.wbs': 'Jobs', 'nav.s.timesheet': 'Timesheet', 'nav.s.whatsapp': 'WhatsApp', 'nav.s.more': 'More',
    },
    ar: {
      'test.hello': 'مرحبا {name}',
      'app.title': 'إدارة العمليات', 'app.sub': 'نظام إدارة العمليات المتكامل',
      'role.pick': 'اختر مساحة العمل', 'role.mgmt': 'الإدارة', 'role.mgmt.sub': 'المؤشرات، هيكل العمل، الأفراد بالموقع، الدوام، التصدير والمزامنة',
      'role.tech': 'الفنيون', 'role.tech.sub': 'مهمتي، تسجيل الحضور اليومي، تقرير واتساب',
      'role.pin': 'الرمز السري', 'role.enter': 'دخول', 'role.badpin': "الرقم الوظيفي أو كلمة المرور غير صحيحة", 'role.user': 'المستخدم',
      'role.emp': 'اسمك / رقمك الوظيفي', 'role.switch': 'تبديل مساحة العمل', 'role.demo': "تجريبي: المكتب Admin / 1234 · Supervisor / 2222 · Viewer / 3333 · الفنيون يكتبون رقمهم الوظيفي فقط (مثل E1001)",
      'nav.dashboard': 'لوحة المؤشرات', 'nav.wbs': 'هيكل العمل والمهام', 'nav.pob': 'الأفراد بالموقع', 'nav.timesheet': 'سجل الدوام', 'nav.summary': 'الملخص',
      'nav.people': 'الموظفون', 'nav.whatsapp': 'واتساب', 'nav.io': 'استيراد / تصدير', 'nav.settings': 'الإعدادات',
      'nav.home': 'مهمتي', 'nav.checkin': 'تسجيل الحضور', 'nav.history': 'السجل', 'nav.report': 'تقرير',
      'ui.lang': 'English', 'ui.theme': 'المظهر', 'ui.dark': 'داكن', 'ui.light': 'فاتح', 'ui.save': 'حفظ', 'ui.cancel': 'إلغاء',
      'ui.delete': 'حذف', 'ui.edit': 'تعديل', 'ui.add': 'إضافة', 'ui.close': 'إغلاق', 'ui.search': 'ابحث بالاسم أو الرقم…', 'ui.all': 'الكل',
      'ui.print': 'طباعة / PDF', 'ui.copy': 'نسخ', 'ui.copied': 'تم النسخ', 'ui.share': 'مشاركة', 'ui.saved': 'تم الحفظ',
      'ui.none': 'لا يوجد', 'ui.yes': 'نعم', 'ui.no': 'لا', 'ui.table': 'جدول', 'ui.chart': 'رسم', 'ui.from': 'من', 'ui.to': 'إلى',
      'ui.period': 'الفترة', 'ui.today': 'اليوم', 'ui.filters': 'عوامل التصفية', 'ui.total': 'الإجمالي', 'ui.notes': 'ملاحظات', 'ui.status': 'الحالة',
      'ui.readonly': 'صلاحية عرض فقط', 'ui.generated': 'أُنشئ {at} بواسطة {by}', 'ui.page': 'سري',
      'f.role': 'الدور', 'f.type': 'نوع التوظيف', 'f.site': 'الموقع / الحفار', 'f.client': 'العميل', 'f.contract': 'العقد', 'f.size': 'المقاس',
      'f.sizes': 'المقاسات', 'f.empNo': 'رقم الموظف', 'f.name': 'الاسم', 'f.nameEn': 'الاسم (إنجليزي)', 'f.nameAr': 'الاسم (عربي)', 'f.mobile': 'الجوال',
      'f.nationality': 'الجنسية', 'f.pin': 'الرمز السري', 'f.active': 'نشط', 'f.date': 'التاريخ', 'f.code': 'الرمز', 'f.country': 'الدولة',
      'f.bonus': 'البدلات', 'f.wbs': 'رمز هيكل العمل', 'f.start': 'البداية', 'f.end': 'النهاية', 'f.crew': 'الطاقم', 'f.equipment': 'المعدات',
      'f.safety': 'ملاحظات السلامة', 'f.revenue': 'الإيراد', 'f.hours': 'ساعات العمل', 'f.npt': 'ساعات التوقف', 'f.joints': 'عدد الوصلات', 'f.whatsapp': 'رقم واتساب / رابط مجموعة',
      'k.activeJobs': 'المهام النشطة', 'k.pobToday': 'الأفراد بالموقع اليوم', 'k.rigBase': 'الحفار · القاعدة', 'k.alInOut': 'إجازة سنوية داخل / خارج', 'k.ulInOut': 'إجازة بدون راتب داخل / خارج',
      'k.attendance': 'نسبة الحضور', 'k.utilization': 'نسبة الاستغلال', 'k.completion': 'نسبة الإنجاز', 'k.npt': 'نسبة التوقف', 'k.jph': 'وصلة / ساعة', 'k.revenue': 'الإيراد',
      'k.byClient': 'الإيراد حسب العميل', 'k.bySite': 'المهام حسب الموقع', 'k.bySize': 'المهام حسب المقاس', 'k.byCrew': 'أيام الحضور لكل فرد', 'k.pobTrend': 'الأفراد بالموقع يومياً',
      'k.inCountry': 'داخل المملكة', 'k.outCountry': 'خارج المملكة', 'k.peak': 'الأعلى', 'k.avg': 'المتوسط',
      'code.P': 'حاضر', 'code.AL': 'إجازة سنوية', 'code.SL': 'إجازة مرضية', 'code.OFF': 'راحة', 'code.AB': 'غياب', 'code.UL': 'إجازة بدون راتب',
      'cty.IN': 'داخل المملكة', 'cty.OUT': 'خارج المملكة',
      'status.Planned': 'مخطط', 'status.Mobilizing': 'قيد التحرك', 'status.In Progress': 'قيد التنفيذ', 'status.Standby': 'انتظار', 'status.Completed': 'مكتمل', 'status.Cancelled': 'ملغى',
      'wbs.new': 'مهمة جديدة', 'wbs.board': 'اللوحة', 'wbs.schedule': 'الجدول الزمني', 'wbs.conflict': 'نفس الشخص في موقعين', 'wbs.move': 'نقل إلى',
      'ts.lock': 'قفل الفترة', 'ts.unlock': 'فتح', 'ts.locked': 'مقفلة بواسطة {by} · {at}', 'ts.clear': 'مسح', 'ts.fill': 'تعبئة التحديد',
      'ts.blank': 'فارغ', 'ts.worked': 'أيام العمل', 'ts.paid': 'مدفوعة', 'ts.unpaid': 'غير مدفوعة', 'ts.rate': 'الحضور', 'ts.invalid': 'بدل غير مستحق تم تجاهله',
      'ts.legend': 'دليل الرموز', 'ts.select': 'اضغط على خلية للتعديل · Shift للتحديد المتعدد · اكتب حرف الرمز',
      'ci.title': 'تسجيل الحضور اليومي', 'ci.where': 'الموقع', 'ci.save': 'حفظ التسجيل', 'ci.saved': 'تم الحفظ · بانتظار المزامنة', 'ci.locked': 'هذا اليوم مقفل',
      'ci.window': 'يمكنك تعديل اليوم وآخر {n} أيام فقط', 'ci.forbidden': 'غير مسموح',
      'brief.title': 'المهمة الحالية', 'brief.none': 'لا توجد مهمة حالية', 'brief.checklist': 'قائمة فحص المعدات', 'brief.call': 'اتصال',
      'wa.hub': 'مركز واتساب', 'wa.toCrew': 'الإدارة ← الطاقم', 'wa.toMgmt': 'الفني ← الإدارة', 'wa.template': 'القالب', 'wa.recipient': 'المستلم',
      'wa.preview': 'معاينة الرسالة (قابلة للتعديل)', 'wa.send': 'فتح واتساب', 'wa.group': 'روابط المجموعات لا تدعم تعبئة النص: تم نسخ الرسالة، الصقها في المجموعة.',
      'wa.noNumber': 'أضف رقم واتساب أولاً', 'wa.mgmtNumber': 'رقم واتساب الإدارة', 'wa.crewNumbers': 'أرقام الطاقم / المشرف لهذه المهمة',
      'wa.t.dispatch': 'إرسال مهمة / هيكل عمل', 'wa.t.reminder': 'تذكير بسجل الدوام', 'wa.t.alert': 'تنبيه تشغيلي / سلامة',
      'wa.t.status': 'تسجيل الحالة اليومية', 'wa.t.issue': 'تقرير تأخير / مشكلة / توقف', 'wa.t.request': 'طلب دعم / معدات / إجازة',
      'wa.h.dispatch': 'إرسال مهمة', 'wa.h.reminder': 'تذكير سجل الدوام', 'wa.h.alert': 'تنبيه تشغيلي / سلامة', 'wa.h.status': 'الحالة اليومية',
      'wa.h.issue': 'تقرير تأخير / توقف', 'wa.h.request': 'طلب', 'wa.l.job': 'المهمة', 'wa.l.client': 'العميل', 'wa.l.site': 'الموقع', 'wa.l.sizes': 'المقاسات',
      'wa.l.dates': 'التواريخ', 'wa.l.crew': 'الطاقم', 'wa.l.notes': 'ملاحظات', 'wa.l.missing': 'يرجى تسجيل الحضور لـ', 'wa.l.status': 'الحالة',
      'wa.l.bonus': 'البدلات', 'wa.l.period': 'الفترة', 'wa.l.npt': 'ساعات التوقف', 'wa.l.reason': 'السبب', 'wa.l.kind': 'النوع', 'wa.l.details': 'التفاصيل',
      'wa.l.emp': 'الفني', 'wa.l.date': 'التاريخ', 'wa.l.alert': 'التنبيه', 'wa.l.all': 'جميع أفراد الطاقم سجلوا ✅', 'wa.kind.Support': 'دعم',
      'wa.kind.Equipment': 'معدات', 'wa.kind.Leave': 'إجازة', 'wa.reason': 'السبب / الوصف', 'wa.hours': 'ساعات التوقف', 'wa.alertText': 'نص التنبيه',
      'io.export': 'تصدير', 'io.import': 'استيراد', 'io.employees': 'الموظفون', 'io.timesheet': 'سجل الدوام', 'io.combined': 'مدمج (الموظفون + الدوام)',
      'io.summary': 'الملخص', 'io.jobs': 'المهام / هيكل العمل', 'io.snapshot': 'نسخة كاملة (JSON)', 'io.csv': 'CSV (UTF-8)', 'io.xls': 'Excel (.xls)', 'io.layout': 'التنسيق',
      'io.xlsx': 'Excel (.xlsx)', 'io.workbook': 'ملف دوام الشركة (Excel)', 'io.workbookHint': 'ورقة لكل سنة: 8 أعمدة للموظف، 38 عمودًا لكل شهر، صف للرموز وصف لـ WBS لكل موظف، والإجماليات حسب رموزكم.',
      'io.year': 'السنة', 'io.fieldtime': 'نسخة Field-Time-Sheet (JSON)', 'io.ftsLocal': 'استيراد من Field-Time-Sheet على هذا المتصفح', 'io.ftsNone': 'لم يتم العثور على بيانات Field-Time-Sheet في هذا المتصفح.',
      'io.ftsHint': 'يقرأ تطبيق Field-Time-Sheet القديم المحفوظ على نفس الموقع والمتصفح، دون أي تغيير فيه.', 'io.newSites': 'حفارات / WBS جديدة', 'io.newClients': 'عملاء جدد', 'io.jobsN': 'مهام الإرسال', 'io.sheets': 'الأوراق',
      'rep.title': 'التقرير اليومي', 'rep.pob': 'الأفراد بالموقع', 'rep.fleet': 'أسطول الحفارات', 'rep.attention': 'يحتاج متابعة', 'rep.days': '{n} يوم حتى الموعد', 'rep.late': 'متأخر {n} يوم', 'rep.jobs': 'مهام اليوم', 'rep.moves': 'أيام الانتقال', 'rep.tbm': 'اجتماعات السلامة', 'rep.leave': 'في إجازة / مرضية',
      'rep.open': 'التقرير اليومي', 'rep.copy': 'نسخ', 'rep.copied': 'تم النسخ',
      'cs.READY': 'جاهز', 'cs.ONRIG': 'على الحفار', 'cs.WORKSHOP': 'الورشة', 'cs.VACATION': 'إجازة', 'cs.SICK': 'مرضية', 'cs.title': 'حالة الطاقم', 'cs.auto': 'تلقائي', 'cs.until': 'حتى', 'cs.manual': 'مُعدلة يدويًا',
      'fl.OVERDUE': 'متأخر', 'fl.DUE_SOON': 'قريب الموعد', 'fl.ON_TRACK': 'في الموعد', 'fl.WORKING': 'يعمل', 'fl.NA': 'غير محدد',
      'ft.STARTING_TODAY': 'يبدأ اليوم', 'ft.WORKING_TODAY': 'يعمل اليوم', 'ft.REQUESTED': 'مطلوب', 'ft.NOT_REPORTED': 'لم يُبلّغ',
      'wbs.fleet': 'الأسطول', 'fleet.title': 'أسطول الحفارات', 'fleet.area': 'منطقة الحقل', 'fleet.activity': 'النشاط', 'fleet.size': 'المقاس الحالي', 'fleet.next': 'المقاس التالي', 'fleet.started': 'البداية', 'fleet.target': 'الموعد المستهدف',
      'fleet.days': 'الأيام', 'fleet.flag': 'الحالة', 'fleet.timing': 'التوقيت', 'fleet.crew': 'الطاقم اليوم', 'fleet.edit': 'تحديث', 'fleet.sizes': 'الحفارات حسب المقاس', 'fleet.history': 'سجل المهام', 'fleet.avg': 'متوسط الأيام', 'fleet.crewDays': 'أيام الطاقم', 'fleet.clear': 'مسح', 'fleet.attention': 'تنبيهات الأسطول', 'fleet.mix': 'المقاسات الحالية → التالية',
      'tbm.title': 'اجتماع السلامة (TBM)', 'tbm.add': 'اجتماع جديد', 'tbm.template': 'قالب', 'tbm.topic': 'الموضوع', 'tbm.hazards': 'المخاطر', 'tbm.controls': 'إجراءات التحكم', 'tbm.attendees': 'الحضور', 'tbm.by': 'أداره', 'tbm.print': 'طباعة', 'tbm.list': 'الاجتماعات المنعقدة', 'tbm.sign': 'التوقيع',
      'io.vacation': 'جدول الإجازات',
      'tk.title': 'تذكرة الخدمة (PDF / صورة)', 'tk.hint': 'اقرأ تذكرة الخدمة وراجع الحقول ثم احفظها في المهمة (وأيام الطاقم في سجل الدوام). قارئ PDF/الصور يُحمّل فقط عند الاستخدام.',
      'tk.read': 'قراءة نص PDF', 'tk.ocr': 'قراءة صورة (OCR)', 'tk.ocrHint': 'لملفات PDF الممسوحة والصور. أول استخدام يحمّل نحو 8 ميجابايت.', 'tk.pick': 'اختر ملف PDF أو صورة أولًا', 'tk.notPdf': 'هذا ليس ملف PDF — استخدم «قراءة صورة (OCR)» للصور.',
      'tk.loading': 'جارٍ تحميل القارئ…', 'tk.noText': 'لا يوجد نص في هذا الملف (يبدو ممسوحًا) — استخدم «قراءة صورة (OCR)».', 'tk.libBad': 'القارئ الذي تم تنزيله لا يطابق بصمته، لذلك لم يتم تشغيله.', 'tk.libNet': 'تعذر تنزيل القارئ',
      'tk.found': 'الحقول المكتشفة', 'tk.no': 'رقم التذكرة', 'tk.hours': 'الساعات', 'tk.push': 'إضافة أيام الطاقم إلى سجل الدوام بالرمز', 'tk.save': 'حفظ التذكرة في المهمة', 'tk.saved': 'تم حفظ التذكرة في WBS {wbs}', 'tk.text': 'النص المقروء من الملف', 'tk.newJob': 'مهمة جديدة', 'tk.existing': 'تُضاف إلى المهمة', 'mv.hint': 'رقمان أو أكثر لـ WBS في يوم واحد (مثل 2346, 2356) تُحسب يوم انتقال.',
      'nav.smart': 'العمليات الذكية', 'nav.s.smart': 'ذكي',
      'al.title': 'التنبيهات', 'al.none': 'لا توجد تنبيهات — كل الحفارات في موعدها، وسجل الدوام مكتمل، ولا أحد يقترب من نهاية الروتيشن.', 'al.overdue': '{rig}: تجاوز الموعد المستهدف بـ {n} يوم ({date})', 'al.dueToday': '{rig}: موعده اليوم ({date})', 'al.dueSoon': '{rig}: موعده بعد {n} يوم ({date})',
      'al.missing': '{name} ({emp}): {n} أيام بدون تسجيل دوام ({from} ← {to})', 'al.rotDue': '{name} ({emp}): {n} يوم عمل متواصل، باقي {left} من {on} — النزول {date}', 'al.rotOver': '{name} ({emp}): {n} يوم عمل متواصل — تجاوز روتيشن {on} يوم',
      'al.k.fleet': 'الحفارات', 'al.k.missing': 'سجل الدوام', 'al.k.rotation': 'الروتيشن', 'al.fill': 'تسجيل', 'al.open': 'فتح', 'al.count': '{n} تنبيهات',
      'cp.title': 'تخطيط الطاقم', 'cp.hint': 'الطاقم الجاهز مرتب لكل حفار يحتاج طاقمًا: الأطول راحة أولًا، ثم توزيع عادل لأيام الحقل، ثم الخبرة على نفس الحفار والمقاس.', 'cp.none': 'لا يوجد حفار ينتظر طاقمًا. حدد موعدًا مستهدفًا أو المقاس التالي في هيكل العمل ← الأسطول.',
      'cp.rest': 'راحة {n} يوم', 'cp.restNone': 'لا أيام حقل مؤخرًا', 'cp.field': '{n} يوم حقل خلال {days}', 'cp.site': '{n} يوم سابق على هذا الحفار', 'cp.size': '{n} يوم على {size}', 'cp.short': 'راحة {n} يوم فقط (الحد الأدنى {min})',
      'nav.crew': 'الشهادات والإجازات', 'al.k.ccert': 'شهادة طاقم', 'al.k.leave': 'إجازة', 'al.ccertExpired': '{name}: انتهت شهادة {kind} في {date}', 'al.ccertSoon': '{name}: تنتهي شهادة {kind} خلال {n} يوم ({date})', 'al.leavePending': '{name}: طلب إجازة {from} ← {to} ({n} يوم) بانتظار القرار', 'al.leaveClash': '{name}: الإجازة {from} ← {to} تتعارض مع العمل {wbs}', 'cp.certExpired': 'انتهت {kind} في {date}', 'lv.title': 'الإجازات', 'lv.new': 'إجازة جديدة', 'lv.request': 'طلب إجازة', 'lv.type': 'نوع الإجازة', 'lv.from': 'من', 'lv.to': 'إلى', 'lv.days': 'الأيام', 'lv.note': 'ملاحظة', 'lv.status': 'الحالة', 'lv.st.Pending': 'قيد الانتظار', 'lv.st.Approved': 'موافق عليها', 'lv.st.Rejected': 'مرفوضة', 'lv.st.Cancelled': 'ملغاة', 'lv.approve': 'موافقة', 'lv.reject': 'رفض', 'lv.cancel': 'إلغاء الإجازة', 'lv.decided': '{status} بواسطة {by} · {at}', 'lv.requested': 'طلبها {by} · {at}', 'lv.balance': 'رصيد الإجازات', 'lv.year': 'السنة', 'lv.entitlement': 'أيام في السنة', 'lv.taken': 'المأخوذ', 'lv.pending': 'قيد الانتظار', 'lv.remaining': 'المتبقي', 'lv.other': 'إجازات أخرى', 'lv.clash': 'تتعارض مع العمل {wbs}', 'lv.none': 'لا توجد إجازات', 'lv.onLeave': 'في إجازة', 'lv.sent': 'تم إرسال طلب الإجازة', 'lv.mine': 'إجازاتي', 'lv.types': 'أنواع الإجازات — المفتاح | الاسم EN | الاسم AR | رمز الدوام | تُخصم من الرصيد (yes / no)', 'lv.daysDefault': 'أيام الإجازة في السنة (افتراضي)', 'lv.daysEmp': 'أيام الإجازة في السنة (لهذا الشخص؛ فارغ = افتراضي الشركة)', 'lv.badDates': 'تحقق من التواريخ', 'lv.all': 'الكل', 'lv.decisionNote': 'ملاحظة القرار', 'cc.title': 'شهادات الطاقم', 'cc.new': 'إضافة شهادة', 'cc.kind': 'نوع الشهادة', 'cc.number': 'رقم الشهادة', 'cc.issued': 'تاريخ الإصدار', 'cc.expires': 'تاريخ الانتهاء', 'cc.issuer': 'الجهة المصدرة', 'cc.files': 'ملف / صورة', 'cc.st.expired': 'منتهية', 'cc.st.d7': '≤ 7 أيام', 'cc.st.d30': '≤ 30 يوم', 'cc.st.d60': '≤ 60 يوم', 'cc.st.ok': 'سارية', 'cc.st.none': 'بدون انتهاء', 'cc.kinds': 'أنواع شهادات الطاقم', 'cc.kindsHelp': 'قائمتكم الخاصة، نوع في كل سطر — مثل الإسعافات الأولية، H2S، العمل على ارتفاع، اللياقة الطبية.', 'cc.import': 'استيراد شهادات الطاقم', 'cc.importHelp': 'ملف Excel (.xlsx / .xls) أو CSV، صف لكل شهادة. يُعثر على الشخص برقم الموظف، أو بالاسم إذا كان فريدًا. النوع والرقم وتاريخا الإصدار والانتهاء؛ الشخص والنوع والرقم نفسه يحدّث الشهادة.', 'cc.none': 'لا توجد شهادات', 'cc.newKinds': 'أنواع شهادات جديدة: {list}', 'cc.mine': 'شهاداتي', 'cc.status': 'الشهادات', 'cc.person': 'الشخص', 'cc.photoNew': 'صورة جديدة من الفني', 'cc.photoSent': 'أرسل الصورة {by} · {at}', 'cc.photoCheck': 'تم فحص الصورة ✓', 'cc.photoChecked': 'تم الفحص', 'dp.issues': 'تحقق قبل الإرسال', 'dp.iss.leave': '{name}: في إجازة {from} ← {to}', 'dp.iss.leave-pending': '{name}: طلب إجازة {from} ← {to}', 'dp.iss.ccert-expired': '{name}: انتهت {kind} في {date}', 'dp.iss.ccert-during': '{name}: تنتهي {kind} في {date} أثناء العمل', 'dp.confirm': 'الإرسال على أي حال؟', 'pob.onLeave': 'في إجازة معتمدة',
      'cp.skill': '{skill}: {level}', 'sk.title': 'المهارات الوظيفية', 'sk.skill': 'المهارة', 'sk.level': 'المستوى', 'sk.note': 'ملاحظة', 'sk.lv.Trainee': 'متدرب', 'sk.lv.Competent': 'كفء', 'sk.lv.Expert': 'خبير', 'sk.lv.': 'غير مقيّم', 'sk.add': '+ مهارة', 'sk.none': 'لا توجد مهارات مسجلة', 'sk.needed': 'المهارات المطلوبة', 'sk.any': 'أي مهارة', 'sk.has': 'لديه المهارة', 'sk.list': 'المهارات الوظيفية (قائمة الشركة)', 'sk.listHelp': 'قائمتكم الخاصة، مهارة في كل سطر — مثل مشغل التونغ، مشغل CRT، مشغل عزم الدوران، الستابر، المشرف، المساعد. تُستخدم في الأفراد وتخطيط الطاقم والتوزيع.',
      'pi.title': 'استيراد الأفراد', 'pi.help': 'ملف Excel (.xlsx / .xls) أو CSV. يكفي الاسم: من ليس له رقم موظف يُنشأ له رقم جديد. أعمدة المهارة / المستوى / الملاحظة (وأيضًا "المهارة 2" و"المستوى 2")، أو عمود "المهارات" مثل "مشغل تونغ: خبير؛ مساعد: متدرب" تملأ التقييم. المستويات: متدرب / كفء / خبير (أو 1 / 2 / 3).', 'pi.template': 'قالب فارغ', 'pi.newId': 'رقم جديد', 'pi.newSkills': 'مهارات جديدة: {list}', 'pi.addSkills': 'ستُضاف إلى قائمة الشركة.', 'pi.keepSkills': 'يضيفها المدير فقط إلى قائمة الشركة؛ وتبقى محفوظة لكل شخص.', 'pi.col': 'العمود الخاص بـ', 'pi.none': '— غير موجود في الملف —',
      'ei.title': 'استيراد المعدات', 'ei.help': 'ملف Excel (.xlsx / .xls) أو CSV بقائمة معداتكم. تُطابق الأعمدة حسب العنوان (عربي أو إنجليزي). يُحدَّث الأصل ذو رقم الأصل نفسه، وإلا ذو الرقم التسلسلي نفسه. نوع الشهادة ورقمها وتواريخها تضيف الشهادات أو تحدّثها.', 'ei.certs': 'الشهادات', 'imp.warn': 'تنبيهات', 'imp.file': 'اختر ملفًا', 'ws.name': 'الاسم',
      'cp.suggest': 'اقتراح الطاقم', 'cp.use': 'إرسال هذا الطاقم', 'cp.applied': 'تم اختيار الطاقم المقترح', 'cp.noReady': 'لا يوجد طاقم جاهز لهذا التاريخ', 'cp.score': 'النقاط', 'cp.why': 'السبب',
      'sf.suggest': 'مقترح', 'sf.apply': 'استخدام', 'sf.from': 'من مهامك وتذاكرك وسجل الدوام السابق',
      'ai.title': 'المساعد الذكي', 'ai.off': 'المساعد متوقف. يعمل فقط بعد إضافة مفتاح Anthropic API الخاص بك في الإعدادات ← المساعد الذكي. حتى ذلك الحين لا يُرسل أي شيء إلى أي جهة.', 'ai.goSettings': 'فتح الإعدادات',
      'ai.report': 'كتابة التقرير اليومي', 'ai.ask': 'اطرح سؤالًا', 'ai.askPh': 'مثال: من يذهب إلى حفار 205 الأسبوع القادم؟ ما الحفارات المتأخرة؟', 'ai.send': 'اسأل', 'ai.thinking': 'جارٍ التفكير…', 'ai.sent': 'ما الذي يُرسل', 'ai.sentHint': 'هذا النص فقط (مع سؤالك) يُرسل إلى Anthropic من هذا الجهاز وبمفتاحك.',
      'ai.reportQ': 'اكتب تقرير العمليات اليومي للإدارة من هذه البيانات: ملخص قصير أولًا، ثم الحفارات والطاقم والمهام والتنبيهات وما يحتاج قرارًا اليوم. بكلمات بسيطة وجاهز للصق في واتساب.',
      'ai.err': 'تعذر على المساعد الإجابة', 'ai.refused': 'رفض المساعد هذا الطلب.', 'ai.copy': 'نسخ', 'ai.key': 'مفتاح API (يُحفظ على هذا الجهاز فقط)', 'ai.keyPh': 'sk-ant-…', 'ai.model': 'النموذج', 'ai.anon': 'إخفاء الأسماء والأرقام (إرسال Crew-01، Crew-02…)',
      'ai.save': 'تشغيل بهذا المفتاح', 'ai.remove': 'حذف المفتاح وإيقاف المساعد', 'ai.on': 'يعمل — بمفتاحك على هذا الجهاز', 'ai.offShort': 'متوقف', 'ai.keyNote': 'يُحفظ مفتاحك في هذا المتصفح فقط، ولا تتم مزامنته أو تصديره أو عرضه مرة أخرى. تذهب الطلبات مباشرة من هذا الجهاز إلى api.anthropic.com وتُحسب على حسابك في Anthropic.',
      'ai.badKey': 'هذا لا يبدو مفتاح Anthropic API.', 'ai.saved': 'تم تشغيل المساعد الذكي', 'ai.removed': 'تم حذف المفتاح — المساعد متوقف',
      'sm.title': 'قواعد ذكية', 'sm.dueSoonDays': 'الحفار "قريب الموعد" (أيام قبل الهدف)', 'sm.lookbackDays': 'فحص أيام الدوام الناقصة (آخر N يوم)', 'sm.rotationDays': 'الروتيشن الافتراضي (أيام العمل)', 'sm.rotationWarnDays': 'التنبيه قبل نهاية الروتيشن (أيام)', 'sm.minRestDays': 'أقل راحة قبل الحفار التالي (أيام)', 'sm.fairWindowDays': 'فترة العدالة (أيام)',
      'io.matrix': 'مصفوفة (عمود لكل يوم)', 'io.long': 'طولي (صف لكل يوم)', 'io.preview': 'معاينة الاستيراد', 'io.add': 'جديد', 'io.update': 'تحديث', 'io.reject': 'مرفوض',
      'io.apply': 'تطبيق الاستيراد', 'io.replace': 'استبدال الكل', 'io.merge': 'دمج (الأحدث يفوز)', 'io.done': 'تم الاستيراد: {n} سجل',
      'sync.title': 'المزامنة', 'sync.enabled': 'تفعيل المزامنة', 'sync.target': 'الوجهة', 'sync.url': 'رابط الخدمة', 'sync.token': 'رمز الدخول',
      'sync.now': 'مزامنة الآن', 'sync.queue': '{n} تغييرات بالانتظار', 'sync.ok': 'تمت المزامنة', 'sync.fail': 'فشلت المزامنة — إعادة المحاولة بعد {s} ث', 'sync.offline': 'غير متصل — بالانتظار',
      'live.title': 'مباشر', 'live.btn': 'المتصلون الآن والنشاط', 'live.online': 'متصل الآن', 'live.none': 'لا يوجد غيرك متصل', 'live.you': 'أنت',
      'live.st.live': 'مباشر', 'live.st.connecting': 'جارٍ الاتصال…', 'live.st.down': 'التحديث المباشر متوقف — نتحقق كل 10 ث', 'live.st.off': 'التحديث المباشر غير مفعّل', 'live.st.offline': 'غير متصل — {n} تغييرات محفوظة على الجهاز وستُرسل عند عودة الإنترنت',
      'live.feed': 'النشاط', 'live.feedNone': 'لا يوجد نشاط بعد', 'live.f.all': 'كل الأقسام', 'live.f.mine': 'قسمي', 'live.f.important': 'المهم فقط',
      'live.saved': 'حفظ', 'live.deleted': 'حذف', 'live.changed': 'عدّل',
      'live.follow': 'متابعة', 'live.following': 'تتابع شاشة {name}', 'live.stop': 'إيقاف المتابعة', 'live.share': 'تابعني (مشاركة شاشتي)', 'live.sharing': 'يمكن للآخرين متابعة شاشتك', 'live.shareStop': 'إيقاف المشاركة', 'live.ended': 'أوقف {name} المشاركة', 'live.sharingBadge': 'يشارك',
      'live.editing': '{name} يعدّل هذا السجل أيضًا', 'live.conflict': 'عدّل {name} هذا السجل أثناء تعديلك له ({at}). الحفظ سيستبدل تعديله.', 'live.reloadRec': 'تحميل نسخته',
      'fu.k.start': "بدأ العمل", 'fu.k.finish': "انتهى العمل", 'fu.ph.rigup': "تركيب المعدات", 'fu.ph.pickup': "رفع الأنابيب", 'fu.ph.running': "إنزال الأنابيب", 'fu.ph.cementing': "التسميت", 'fu.ph.rigdown': "فك المعدات", 'fu.ph.other': "عمل آخر", 'fu.need.spare': "قطعة غيار", 'fu.it.dies': "أسنان الفك", 'fu.it.seals': "جوانات", 'fu.it.couplings': "وصلات", 'fu.it.hoses': "خراطيم", 'fu.note': "ملاحظة",
      'live.ev.jstart': "▶ بدأ العمل · {ref} · {by}", 'live.ev.jfinish': "■ انتهى العمل · {ref} · {by}", 'live.ev.jprog': "📈 تقدم · {ref} · {by}",
      'fu.title': "تحديثات الموقع", 'fu.k.progress': "التقدم", 'fu.k.delay': "تأخير", 'fu.k.hse': "سلامة", 'fu.k.help': "طلب مساعدة", 'fu.joints': "{n} وصلة", 'fu.min': "{h} س {m} د", 'fu.dr.weather': "الطقس", 'fu.dr.rig': "الحفار غير جاهز", 'fu.dr.equipment': "مشكلة معدات", 'fu.dr.client': "قرار العميل", 'fu.dr.waiting': "انتظار مواد", 'fu.dr.other': "سبب آخر", 'fu.ht.incident': "حادثة", 'fu.ht.nearMiss': "شبه حادثة", 'fu.ht.observation': "ملاحظة", 'fu.need.tool': "أداة", 'fu.need.person': "شخص", 'fu.it.tongs': "مفتاح هيدروليكي", 'fu.it.elevator': "رافعة الأنابيب", 'fu.it.slips': "السلبس", 'fu.it.torque': "مقياس العزم", 'fu.it.spares': "قطع غيار", 'fu.it.other': "شيء آخر", 'fu.it.supervisor': "مشرف", 'fu.it.operator': "مشغّل", 'fu.it.mechanic': "ميكانيكي", 'fu.it.medic': "مسعف", 'fu.open': "مفتوح", 'fu.done': "تم", 'fu.markDone': "تم التنفيذ", 'fu.none': "لا توجد تحديثات من الموقع اليوم", 'fu.today': "اليوم من الموقع", 'fu.hse': "بلاغات السلامة من الموقع", 'fu.hseNone': "لا توجد بلاغات سلامة مفتوحة", 'fu.review': "تمت المراجعة ✓", 'fu.st.Open': "مفتوح", 'fu.st.Reviewed': "تمت المراجعة", 'fu.st.Closed': "مغلق", 'fu.photo': "صورة", 'nav.notif': "التنبيهات اليومية", 'nav.s.notif': "التنبيهات", 'nf.title': "التنبيهات اليومية", 'nf.sub': "كل ما أرسله الفنيون اليوم: بدء العمل، التقدم، التأخير، السلامة، الطلبات، انتهاء العمل، أيام سجل الدوام، الإجازات والشهادات.", 'nf.today': "اليوم", 'nf.yesterday': "أمس", 'nf.prev': "اليوم السابق", 'nf.next': "اليوم التالي", 'nf.day': "اليوم", 'nf.total': "الكل", 'nf.c.progress': "التقدم", 'nf.c.delay': "التأخيرات", 'nf.c.safety': "السلامة", 'nf.c.decide': "تحتاج قرارًا", 'nf.c.unread': "غير مقروءة", 'nf.t.start': "بدء العمل", 'nf.t.progress': "تقدم", 'nf.t.delay': "تأخير", 'nf.t.safety': "سلامة", 'nf.t.help': "يحتاج شيئًا", 'nf.t.finish': "انتهاء العمل", 'nf.t.timesheet': "سجل الدوام", 'nf.t.leave': "طلب إجازة", 'nf.t.cert': "شهادة", 'nf.p.high': "عالية", 'nf.p.medium': "متوسطة", 'nf.p.normal': "عادية", 'nf.s.new': "جديد", 'nf.s.read': "مقروء", 'nf.s.handled': "تمت المعالجة", 'nf.g.time': "حسب الوقت", 'nf.g.job': "حسب المهمة / الحفار", 'nf.g.type': "حسب النوع", 'nf.g.emp': "حسب الفني", 'nf.f.type': "النوع", 'nf.f.prio': "الأولوية", 'nf.f.site': "الحفار / الموقع", 'nf.f.emp': "الفني", 'nf.f.unread': "غير المقروءة فقط", 'nf.f.decide': "تحتاج قرارًا", 'nf.all': "الكل", 'nf.readAll': "تعليم الكل كمقروء", 'nf.handled': "تمت المعالجة", 'nf.markHandled': "تمت المعالجة", 'nf.open': "فتح", 'nf.none': "لا توجد تنبيهات في هذا اليوم.", 'nf.noneF': "لا توجد تنبيهات تطابق الفلاتر.", 'nf.back': "العودة للتنبيهات", 'nf.csv': "CSV", 'nf.pdf': "PDF", 'nf.keep': "تُحفظ التنبيهات {n} يومًا ثم تُحذف. يمكن فتح أي يوم سابق خلال هذه المدة من هنا.", 'nf.settings': "إعدادات تنبيهاتي", 'nf.recv': "أنواع التنبيهات التي أستقبلها", 'nf.sound': "صوت عند وصول تنبيه جديد", 'nf.toast': "إشعار منبثق للتنبيه الجديد", 'nf.saved': "تم الحفظ", 'nf.new': "تنبيه جديد · {type} · {name}", 'nf.newMany': "{n} تنبيهات جديدة", 'nf.noItem': "هذا السجل غير موجود على هذا الجهاز أو غير متاح لك.", 'nf.noPage': "قسمك لا يفتح هذه الصفحة.", 'nf.day.act': "يوم {date}: {code}", 'nf.per.act': "أرسل سجل دوامه {from} ← {to}", 'nf.leave.act': "{type} · {from} ← {to}", 'nf.cert.act': "أرسل صورة {kind}", 'nf.noJob': "بدون مهمة", 'nf.loading': "جارٍ التحميل…", 'nf.col.time': "الوقت", 'nf.col.type': "النوع", 'nf.col.prio': "الأولوية", 'nf.col.emp': "الفني", 'nf.col.job': "المهمة / WBS", 'nf.col.site': "الحفار / الموقع", 'nf.col.sum': "الملخص", 'nf.col.state': "الحالة", 'nf.count': "{n} تنبيهات غير مقروءة", 'al.k.tsreq': "تعديل يوم", 'al.k.tper': "كشف دوام", 'al.tsreq': "{name} يطلب تعديل {date}: {from} ← {to}", 'rep.tsreq': "تعديلات أيام بانتظار الاعتماد: {n}", 'live.ev.tsreq': "📝 طلب تعديل يوم · {ref} · {by}", 'live.ev.tsreqd': "📝 تعديل اليوم {status} · {ref}", 'live.mod.tsRequests': "طلب تعديل يوم", 'tr.title': "اعتماد تعديلات الأيام", 'tr.sub': "تعديلات الفنيين على أيامهم تنتظر هنا حتى يقرر المعتمِد المباشر أو مشرف الفريق.", 'tr.person': "الموظف", 'tr.date': "اليوم", 'tr.old': "كان", 'tr.new': "المطلوب", 'tr.status': "الحالة", 'tr.approve': "اعتماد", 'tr.reject': "رفض", 'tr.note': "السبب (يظهر للفني)", 'tr.none': "لا توجد طلبات", 'tr.pending': "بانتظار القرار", 'tr.history': "تم البت فيها", 'tr.st.Pending': "بانتظار القرار", 'tr.st.Approved': "معتمد", 'tr.st.Rejected': "مرفوض", 'tr.st.Cancelled': "استُبدل", 'tr.by': "{by} · {at}", 'tr.noRight': "فقط المعتمِد المباشر أو مشرف الفريق", 'tr.approver': "المعتمِد", 'f.team': "الفريق", 'f.approver': "المعتمِد المباشر", 'f.approver2': "المعتمِد البديل", 'login.id': "الرقم الوظيفي (أو اسم المستخدم)", 'login.pass': "كلمة المرور", 'cloud.idOrEmail': "الرقم الوظيفي أو البريد", 'cloud.needLink': "افتح رابط الشركة (الباركود) على هذا الجهاز أولًا، ثم ادخل برقمك الوظيفي.", 'cloud.useNumber': "الفنيون يدخلون بالرقم الوظيفي فقط: اضغط «دخول الفنيين».", 'cloud.locked': "مقفل بعد 5 محاولات خاطئة. اطلب من المدير كلمة مرور مؤقتة جديدة.", 'cloud.left': "متبقي {n} محاولات",
      'acc.techNote': "الفنيون لا يحتاجون حسابًا: يمسحون باركود الشركة ويكتبون رقمهم الوظيفي.", 'acc.techOk': "يكفي الرقم الوظيفي",
      'qr.open': "باركود الشركة", 'qr.title': "باركود الشركة لتطبيق الفنيين", 'qr.sub': "باركود واحد للجميع. اطبعه أو أرسله على واتساب.", 'qr.s1': "امسح الباركود بكاميرا الجوال", 'qr.s2': "اختر اللغة", 'qr.s3': "اكتب رقمك الوظيفي", 'qr.office': "موظفو المكتب: اختر «المكتب» وادخل برقمك الوظيفي وكلمة مرورك.", 'qr.loading': "جاري تجهيز رابط الشركة…", 'qr.copy': "نسخ الرابط", 'qr.wa': "إرسال على واتساب", 'qr.waText': "تطبيق فريقنا: افتح الرابط واكتب رقمك الوظيفي.", 'qr.priv': "تطبيق الفني لا يعرض أي راتب أو بيانات بنكية. أي شخص لديه الرابط ورقم وظيفي يستطيع فتح تطبيق الفني لهذا الشخص.",
      'acc.open': "حسابات المكتب", 'acc.title': "حسابات دخول المكتب", 'acc.help': "موظفو المكتب يدخلون برقمهم الوظيفي وكلمة مرور يختارونها بأنفسهم. كل شخص تختاره يحصل على كلمة مرور مؤقتة تظهر مرة واحدة في ورقة الدعوات، ويختار كلمته الخاصة في أول دخول. الفنيون لا يحتاجون حسابًا.", 'acc.selNew': "كل من ليس لديه حساب", 'acc.selAll': "الجميع", 'acc.selNone': "لا أحد", 'acc.kind': "الحساب", 'acc.kind.office': "المكتب", 'acc.kind.tech': "تطبيق الفني", 'acc.state': "الحالة", 'acc.has': "لديه حساب", 'acc.none': "لا يوجد حساب", 'acc.mustChange': "يجب أن يختار كلمة مرور", 'acc.again': "اختيار شخص لديه حساب يعطيه كلمة مرور مؤقتة جديدة وتتوقف كلمته القديمة.", 'acc.create': "إنشاء {n} حساب", 'acc.createOne': "إنشاء حساب", 'acc.confirmReset': "ستتوقف كلمة المرور القديمة عن العمل. متابعة؟", 'ivt.title': "ورقة الدعوات", 'ivt.gone': "أُغلقت ورقة الدعوات. كلمات المرور المؤقتة تظهر مرة واحدة فقط؛ لإعطاء شخص كلمة جديدة افتح بياناته واضغط «كلمة مرور مؤقتة جديدة».", 'ivt.waAll': "إرسال عبر واتساب ({i} من {n})", 'ivt.waDone': "تم الإرسال للجميع", 'ivt.close': "إغلاق (تختفي كلمات المرور المؤقتة)", 'ivt.closeAsk': "بعد الإغلاق لا يمكن عرض كلمات المرور المؤقتة مرة أخرى. هل طبعتها أو حفظتها أو أرسلتها؟", 'ivt.once': "كلمات المرور المؤقتة تظهر الآن فقط. اطبعها أو احفظها PDF/CSV أو أرسلها قبل إغلاق الصفحة.", 'ivt.note': "افتح الرابط، اختر «المكتب»، اكتب رقمك الوظيفي وكلمة المرور المؤقتة. ستختار كلمة مرورك الخاصة في أول مرة.", 'ivt.wa1': "إرسال عبر واتساب", 'ivt.noMobile': "لا يوجد رقم جوال", 'ivt.wa': "مرحبًا {name}، حسابك في مكتب {co} جاهز.\nالرقم الوظيفي: {no}\nكلمة المرور المؤقتة: {pin}\nالتطبيق: {link}\nستختار كلمة مرورك الخاصة في أول دخول.", 'pin.newTitle': "اختر كلمة مرورك", 'pin.newHelp': "هذا أول دخول لك. اختر كلمة مرور من 6 خانات على الأقل لا يعرفها غيرك (ليست رقمك الوظيفي).", 'pin.new': "كلمة المرور الجديدة", 'pin.again': "اكتبها مرة أخرى", 'pin.save': "حفظ ودخول", 'pin.weak': "سهلة التخمين: استخدم 6 خانات على الأقل، ليست 123456 وليست رقمك الوظيفي.", 'pin.mismatch': "كلمتا المرور غير متطابقتين", 'pin.reset': "كلمة مرور مؤقتة جديدة", 'cloud.pinSignin': "الدخول برمزي السري", 'pin.onceNote': "اكتبها الآن: تظهر مرة واحدة فقط. اضغط حفظ لاعتمادها، وسيختار المستخدم كلمة مرور جديدة عند أول دخول.", 'pin.locked': "مقفل بعد 5 محاولات خاطئة. اطلب من المدير كلمة مرور مؤقتة جديدة.", 'f.empLink': "الموظف المرتبط (للاعتماد)", 'team.operations': "العمليات", 'team.workshop': "الورشة (+ العمليات)", 'team.office': "المكتب", 'tr.rejectNeedsNote': "اكتب سببًا للفني", 'nav.approvals': "مراجعة الدوام", 'al.tper': "{name} أرسل كشف الدوام {from} ← {to}", 'rep.tper': "كشوف دوام بانتظار المراجعة: {n}",
      'live.ev.tpers': "📝 أُرسل كشف دوام · {ref} · {by}", 'live.ev.tperd': "📝 كشف الدوام {status} · {ref}", 'live.mod.techTs': "يوم من الفني", 'live.mod.tsPeriods': "فترة دوام",
      'rv.title': "مراجعة الدوام", 'rv.sub': "لكل يوم سجلّان: سجل الفني (من هاتفه) وسجل المكتب (الرسمي: الرواتب والفواتير ولوحات المتابعة). قارن وقرّر، ثم اعتمد الفترة أو أعِدها.",
      'rv.period': "فترة يوم", 'rv.prev': "الفترة السابقة", 'rv.next': "الفترة التالية", 'rv.team': "الفريق", 'rv.rig': "الحفار / الموقع", 'rv.all': "الكل", 'rv.onlyDiff': "الاختلافات فقط", 'rv.notSent': "لم يُرسل",
      'rv.person': "الموظف", 'rv.range': "الفترة", 'rv.status': "الحالة", 'rv.office': "سجل المكتب", 'rv.tech': "سجل الفني", 'rv.diffs': "الاختلافات", 'rv.sent': "أُرسل",
      'rv.open': "مراجعة", 'rv.approve': "اعتماد", 'rv.return': "إعادة", 'rv.reopen': "إعادة فتح", 'rv.none': "لا أحد يطابق هذه الفلاتر", 'rv.sel': "المحدد: {n}", 'rv.selAll': "تحديد الكل",
      'rv.bulkApprove': "اعتماد المحدد", 'rv.bulkReturn': "إعادة المحدد", 'rv.bulkHelp': "الاعتماد من القائمة يُبقي قيمة المكتب عند الاختلاف، ويملأ أيام المكتب الفارغة من سجل الفني.",
      'rv.st.draft': "مسودة", 'rv.st.submitted': "مُرسل", 'rv.st.approved': "معتمد", 'rv.st.partial': "معتمد جزئيًا", 'rv.st.returned': "مُعاد",
      'rv.reason': "السبب (يظهر للفني)", 'rv.reasonPick': "اختر سببًا", 'rv.rs.missing': "أيام ناقصة", 'rv.rs.wrongCode': "نوع اليوم غير صحيح", 'rv.rs.noNote': "أضف ملاحظة للأيام المعدلة", 'rv.rs.dates': "راجع تواريخ العمل", 'rv.rs.other': "أخرى",
      'rv.needReason': "اختر سببًا أو اكتبه", 'rv.noRight': "فقط المعتمِد المباشر أو مشرف الفريق", 'rv.locked': "معتمد ومقفل", 'rv.adminOnly': "إعادة فتح فترة معتمدة للمدير فقط",
      'rv.acceptMatching': "قبول كل المتطابق", 'rv.acceptMatchingHelp': "أيام سجلها الفني ولم يملأها المكتب، والأيام المتفق عليها", 'rv.acceptTech': "قبول كل إدخالات الفني", 'rv.keepOffice': "إبقاء المكتب لكل الاختلافات",
      'rv.takeTech': "الفني", 'rv.keepOff': "المكتب", 'rv.other': "قيمة أخرى", 'rv.note': "ملاحظة للفني", 'rv.undecided': "{n} اختلافات بلا قرار (تبقى قيمة المكتب)",
      'rv.day': "اليوم", 'rv.final': "القرار", 'rv.empty': "—", 'rv.byMe': "سجّله الفني", 'rv.changes': "عدّلها المكتب", 'rv.log': "السجل",
      'rv.act.submit': "أُرسل", 'rv.act.return': "أُعيد", 'rv.act.approved': "اعتُمد", 'rv.act.partial': "اعتُمد جزئيًا", 'rv.act.reopen': "أُعيد فتحه",
      'rv.approved': "تم الاعتماد — حُدّث سجل المكتب وقُفلت الفترة", 'rv.returned': "أُعيد إلى الفني", 'rv.reopened': "أُعيد فتح الفترة", 'rv.confirmBulk': "اعتماد {n} فترات؟", 'rv.confirmReopen': "إعادة فتح هذه الفترة المعتمدة؟ سيُزال القفل.",
      'rv.reopenReason': "لماذا إعادة الفتح؟ (يظهر للفني)", 'rv.back': "العودة للقائمة", 'rv.dayLocked': "فترة مقفلة: تبقى قيمة المكتب", 'rv.counts': "{code} {n}",
      'wid.title': "كشوف الدوام", 'wid.pending': "بانتظار المراجعة", 'wid.late': "متأخر (لم يُرسل)", 'wid.diffs': "أيام مختلفة", 'live.ev.help': "🙋 طلب مساعدة · {ref} · {by}", 'live.mod.jobUpdates': "تحديث من الموقع", 'live.mod.hseReports': "بلاغ سلامة", 'rep.field': "تحديثات الموقع (آخر 24 ساعة)", 'rep.fieldNone': "لا توجد تحديثات", 'sync.localOnly': "هذا الجهاز غير متصل بالسحابة: الفنيون على هواتفهم لن يروا التغييرات التي تتم هنا، ولن ترى تغييراتهم.", 'sync.connect': "الاتصال بالسحابة",
      'live.ev.hse': '🚨 حادث سلامة · {ref} · {by}', 'live.ev.crew': '👷 تغيير طاقم · {ref} · {by}', 'live.ev.delay': '⏳ تأخير عمل · {ref} · {by}', 'live.ev.cert': '🪪 شهادة قاربت على الانتهاء · {ref}', 'live.ev.leave': '🌴 الإجازة {status} · {by}',
      'live.hse': 'إبلاغ عن حادث سلامة', 'live.hseBadge': 'حادث سلامة',
      'live.mod.employees': 'موظف', 'live.mod.jobs': 'عمل', 'live.mod.ts': 'سجل الدوام', 'live.mod.fleet': 'حفار', 'live.mod.crewStatus': 'حالة الطاقم', 'live.mod.locks': 'قفل فترة', 'live.mod.assets': 'معدة', 'live.mod.certs': 'شهادة معدة', 'live.mod.maint': 'صيانة', 'live.mod.preps': 'تجهيز عمل', 'live.mod.crewCerts': 'شهادة موظف', 'live.mod.leaves': 'إجازة', 'live.mod.contracts': 'عقد', 'live.mod.contacts': 'جهة اتصال', 'live.mod.activities': 'نشاط عميل', 'live.mod.invoices': 'فاتورة', 'live.mod.payroll': 'رواتب', 'live.mod.import': 'استيراد', 'live.mod.company': 'إعدادات الشركة',
      'sync.local': 'محلي فقط', 'sync.note': 'بدون خادم، تتم مشاركة البيانات على هذا الجهاز (وعبر النسخ). الصلاحيات يفرضها الخادم وليس هذا الملف.',
      'set.company': 'الشركة والهوية', 'set.profiles': 'ملفات الشركات', 'set.newProfile': 'شركة جديدة', 'set.activate': 'تفعيل',
      'set.nameEn': 'اسم الشركة (إنجليزي)', 'set.nameAr': 'اسم الشركة (عربي)', 'set.taglineEn': 'الشعار النصي (إنجليزي)', 'set.taglineAr': 'الشعار النصي (عربي)',
      'set.logo': 'الشعار', 'set.logoUpload': 'رفع صورة', 'set.logoUrl': 'رابط الشعار', 'set.logoSvg': 'لصق SVG', 'set.logoNone': 'استخدام الأحرف الأولى',
      'set.primary': 'اللون الأساسي', 'set.accent': 'اللون الثانوي', 'set.reset': 'استعادة الألوان', 'set.contrast': 'تباين منخفض — النص يبقى مقروءاً لكن لون الهوية قد لا يظهر بوضوح',
      'set.lists': 'القوائم', 'set.clients': 'العملاء / العقود', 'set.sites': 'المواقع / الحفارات', 'set.roles': 'الأدوار', 'set.types': 'أنواع التوظيف',
      'set.sizes': 'مقاسات الأنابيب / المواد', 'set.codes': 'رموز الحضور', 'set.bonus': 'رموز البدلات', 'set.periods': 'فترات الرواتب / الفوترة',
      'set.periodFor': 'الفترة لـ {type}', 'set.homeCountry': 'الدولة الأساسية (ISO)', 'set.users': 'مستخدمو الإدارة', 'set.techWindow': 'أيام التعديل المسموحة للفني', 'set.siteMap': 'رابط الخريطة أو خط العرض,خط الطول (اتجاهات للفنيين)', 'set.fieldPayslip': 'تطبيق الفنيين: إظهار «قسيمة راتبي»',
      'set.wbsPattern': 'نمط رمز هيكل العمل', 'set.onePerLine': 'عنصر في كل سطر', 'set.storage': 'المساحة المستخدمة: {kb} ك.ب',
      'p.daily': 'يومي', 'p.weekly': 'أسبوعي', 'p.semi-monthly-16-15': 'نصف شهري (16 إلى 15)', 'p.semi-monthly-1-15': 'نصف شهري (1–15 / 16–نهاية الشهر)',
      'p.monthly': 'شهري', 'p.custom': 'مخصص',
      'sum.title': 'ملخص سجل الدوام', 'sum.pobTitle': 'الأفراد بالموقع يومياً',
      'cloud.title': 'سحابة الشركة', 'cloud.connect': 'ربط هذا الجهاز بسحابة الشركة', 'cloud.url': 'رابط مشروع Supabase', 'cloud.anon': 'المفتاح العام (anon)',
      'cloud.email': 'البريد الإلكتروني', 'cloud.password': 'كلمة المرور', 'cloud.signin': 'تسجيل الدخول', 'cloud.signup': 'إنشاء حساب المدير والربط', 'cloud.setup': 'تسجيل الدخول وربط الشركة',
      'cloud.continueAs': 'المتابعة باسم {email}', 'cloud.disconnect': 'فصل هذا الجهاز عن السحابة', 'cloud.pick': 'اختر الشركة', 'cloud.noAccess': 'هذا الحساب ليس له صلاحية على أي شركة بعد — اطلب من المدير دعوته.',
      'cloud.connected': 'تم الربط بالسحابة', 'cloud.users': 'مستخدمو السحابة والصلاحيات', 'cloud.invite': 'دعوة / تحديث مستخدم', 'cloud.tempPassword': 'كلمة مرور مؤقتة (8 أحرف أو أكثر)',
      'cloud.link': 'رابط ربط الأجهزة', 'cloud.linkHint': 'افتح هذا الرابط على الجوال أو الكمبيوتر (حيث يُستضاف ops.html) لربطه ثم سجّل الدخول.', 'cloud.reload': 'إعادة التنزيل من السحابة',
      'cloud.rejected': 'رفض الخادم {n} تغيير/تغييرات', 'cloud.reauth': 'انتهت جلسة السحابة — سجّل الدخول مرة أخرى', 'cloud.empMissing': 'الموظف {id} غير موجود في بيانات الشركة',
      'cloud.notice': 'الصلاحيات يفرضها الخادم: كل مستخدم يدخل بحسابه الخاص.', 'cloud.as': 'مسجّل الدخول باسم {email}', 'cloud.remove': 'إزالة الصلاحية', 'cloud.refused': 'رفضه الخادم',
      'cloud.mode': 'وضع السحابة', 'cloud.loading': 'جارٍ الاتصال…',
      'set.codesTitle': 'الرموز والاختصارات', 'set.codesHelp': 'كل شركة تختار رموزها. البيانات تُحفظ بمفاتيح ثابتة، لذلك تغيير الرمز لا يغيّر السجلات السابقة — فقط طريقة عرضها وتصديرها.', 'set.key': 'المفتاح', 'set.symbol': 'الرمز', 'set.combos': 'التركيبات (الحالة + البدلات ← رمز يوم واحد)', 'reset.title': 'البيانات التجريبية', 'reset.body': 'البدء فارغاً: يحذف كل ملفات الشركات والموظفين والمهام وسجلات الدوام المحفوظة في هذا المتصفح ويفتح شركة واحدة فارغة. تبقى اللغة والمظهر ومفتاح الذكاء الاصطناعي. لا يتأثر أي شيء في السحابة. لا يمكن التراجع — صدّر نسخة أولاً إذا احتجت شيئاً.', 'reset.btn': 'ابدأ فارغاً / امسح البيانات التجريبية', 'reset.confirm': 'حذف كل البيانات المحفوظة في هذا المتصفح (كل الشركات والموظفين والمهام وسجلات الدوام) والبدء بشركة واحدة فارغة؟ لا يمكن التراجع.', 'reset.done': 'تم المسح. سجّل الدخول كمدير برمز 1234 ثم غيّر الرموز من الإعدادات.', 'set.addAllow': 'إضافة بدل', 'setup.title': 'جهّز شركتك', 'setup.body': 'لا توجد بيانات لهذه الشركة بعد. أضف قوائمك ورموزك الخاصة من الإعدادات — لا شيء مُدمج مسبقاً.', 'setup.clients': 'العملاء والعقود', 'setup.sites': 'المواقع / الحفارات (مع أرقام WBS)', 'setup.codes': 'رموز البدلات والتركيبات', 'setup.open': 'فتح الإعدادات', 'setup.askAdmin': 'اطلب من المدير إكمال الإعداد من الإعدادات.', 'setup.needLists': 'أضف عميلاً واحداً وموقعاً واحداً على الأقل من الإعدادات أولاً.', 'set.addCombo': 'إضافة تركيبة', 'set.aliases': 'أسماء بديلة للاستيراد (تهجئة أخرى ← رمزك)، سطر لكل واحدة: البديل = الرمز', 'ci.code': 'رمز اليوم',
      'nav.analytics': 'التحليلات', 'p.all': 'كل الفترات', 'wbs.dispatch': 'إرسال المهام', 'wbs.rigs': 'الحفارات و WBS',
      'ts.jump': 'الانتقال إلى يوم', 'ts.first': 'أول يوم', 'ts.last': 'آخر يوم',
      'pdf.btn': 'PDF', 'pdf.title': 'تنزيل هذه الصفحة كملف PDF', 'pdf.making': 'جارٍ إنشاء ملف PDF…', 'pdf.done': 'تم حفظ ملف PDF: {name}', 'pdf.fail': 'تعذّر إنشاء ملف PDF هنا ({err}). سيتم فتح الطباعة بدلاً من ذلك.',
      'jm.title': 'مطابقة الأعمدة', 'jm.help': 'كل حقل مطابق لعمود في ملفك حسب العنوان. غيّر أي مطابقة غير صحيحة وستتحدث المعاينة.', 'jm.none': '— غير موجود في الملف —', 'jm.col': 'العمود',
      'jm.wbs': 'WBS', 'jm.site': 'الموقع / الحفار', 'jm.client': 'العميل', 'jm.contract': 'العقد', 'jm.sizes': 'المقاسات', 'jm.status': 'الحالة', 'jm.start': 'تاريخ البداية', 'jm.end': 'تاريخ النهاية', 'jm.crew': 'الطاقم (أرقام أو أسماء)',
      'jm.jobCode': 'رمز اليوم', 'jm.revenue': 'الإيراد', 'jm.hours': 'الساعات', 'jm.npt': 'NPT', 'jm.joints': 'الوصلات', 'jm.notes': 'ملاحظات',
      'jm.ts': 'أضف أيضاً أيام الطاقم إلى سجل الدوام بالرمز', 'jm.tsNote': 'تُملأ الأيام الفارغة فقط من البداية إلى النهاية (حتى 62 يوماً لكل عمل). الأيام المعبأة والفترات المقفلة لا تتغير.',
      'jm.days': 'أيام الدوام', 'jm.kept': 'أيام معبأة مسبقاً (بقيت كما هي)', 'jm.warn': 'تنبيهات', 'jm.rows': 'الصفوف', 'jm.headerRow': 'صف العناوين', 'jm.template': 'قالب الأعمال (.xlsx)',
      'jm.adminOnly': 'المواقع والعملاء غير المعروفين يضيفهم المدير فقط عند الاستيراد؛ تظهر هنا كتنبيهات.', 'jm.merge': 'الصفوف بنفس رقم WBS تصبح عملاً واحداً؛ ورقم WBS الموجود يحدّث ذلك العمل (يُضاف الطاقم والمقاسات).',
      'nav.equipment': 'المعدات', 'nav.workshop': 'الورشة', 'nav.hse': 'السلامة', 'nav.month': 'شهري',
      'dept.ops': 'العمليات', 'dept.workshop': 'الورشة', 'dept.hse': 'السلامة (HSE)', 'dept.hr': 'الإدارة / الموارد البشرية', 'dept.finance': 'المالية', 'dept.mgmt': 'الإدارة العليا (الكل)', 'f.dept': 'القسم', 'dept.only': 'قسمك: {dept}', 'lvl.admin': 'مدير النظام', 'lvl.supervisor': 'مشرف', 'lvl.viewer': 'اطلاع فقط',
      'al.k.cert': 'الشهادات', 'al.k.maint': 'الصيانة', 'al.certExpired': '{asset}: شهادة {kind} منتهية منذ {n} يوم ({date})', 'al.certSoon': '{asset}: شهادة {kind} تنتهي بعد {n} يوم ({date})', 'al.maintOver': '{asset}: الصيانة الوقائية متأخرة {n} يوم ({date})', 'al.maintDue': '{asset}: الصيانة الوقائية مستحقة بعد {n} يوم ({date})',
      'ws.assets': 'سجل الأصول', 'ws.certs': 'الشهادات والفحوصات', 'ws.maint': 'الصيانة', 'ws.schedule': 'جدول الصيانة الوقائية', 'ws.preps': 'تجهيز الورشة لكل مهمة',
      'ws.assetNo': 'رقم الأصل', 'ws.type': 'النوع', 'ws.serial': 'الرقم التسلسلي', 'ws.size': 'المقاس', 'ws.maker': 'الصانع', 'ws.model': 'الموديل', 'ws.location': 'الموقع', 'ws.status': 'الحالة', 'ws.every': 'صيانة كل (يوم)', 'ws.inService': 'في الخدمة منذ', 'ws.job': 'المهمة',
      'ws.kind': 'النوع', 'ws.number': 'رقم الشهادة', 'ws.issuer': 'الجهة المصدرة', 'ws.issued': 'تاريخ الإصدار', 'ws.expires': 'تاريخ الانتهاء', 'ws.files': 'الملفات', 'ws.desc': 'العمل المنجز', 'ws.by': 'المنفذ', 'ws.cost': 'التكلفة', 'ws.nextDue': 'الاستحقاق التالي', 'ws.last': 'آخر صيانة', 'ws.due': 'الاستحقاق',
      'ws.newAsset': 'أصل جديد', 'ws.addCert': 'إضافة شهادة', 'ws.addMaint': 'تسجيل صيانة', 'ws.newPrep': 'تجهيز جديد', 'ws.people': 'الأشخاص المكلفون', 'ws.checklist': 'قائمة التحقق', 'ws.addItem': 'إضافة بند', 'ws.addAsset': 'إضافة معدة', 'ws.required': 'مطلوب بتاريخ',
      'ws.allStatus': 'كل الحالات', 'ws.none': 'لا توجد معدات بعد — أضف أول أصل.', 'ws.noPreps': 'لا توجد طلبات تجهيز بعد.', 'ws.blocked': 'لا يمكن التخصيص: {why}', 'ws.dup': 'رقم الأصل موجود مسبقًا.', 'ws.pick': 'اختر معدة…', 'ws.fit': 'صالحة للمهمة', 'ws.history': 'السجل',
      'ws.st.Available': 'متاحة', 'ws.st.On job': 'في مهمة', 'ws.st.In maintenance': 'في الصيانة', 'ws.st.Quarantine': 'محجورة', 'ws.st.Retired': 'خارج الخدمة نهائيًا',
      'ws.ck.COC': 'شهادة المطابقة COC', 'ws.ck.Load test': 'اختبار التحميل', 'ws.ck.NDT': 'فحص NDT', 'ws.ck.Calibration': 'المعايرة', 'ws.ck.Inspection': 'الفحص الدوري',
      'ws.mk.Preventive': 'وقائية', 'ws.mk.Corrective': 'تصحيحية', 'ws.mk.Inspection': 'فحص',
      'ws.ps.Requested': 'مطلوب', 'ws.ps.In prep': 'قيد التجهيز', 'ws.ps.Ready': 'جاهز', 'ws.ps.Dispatched': 'تم الإرسال', 'ws.ps.Returned': 'عاد',
      'ws.cs.expired': 'منتهية', 'ws.cs.soon': 'قاربت على الانتهاء', 'ws.cs.ok': 'سارية', 'ws.fl.OVERDUE': 'متأخرة', 'ws.fl.DUE_SOON': 'قريبًا', 'ws.fl.OK': 'سليمة', 'ws.fl.NONE': 'بلا خطة',
      'ws.i.status': '{asset} حالتها {status}', 'ws.i.certExpired': '{asset}: {kind} منتهية {date}', 'ws.i.certSoon': '{asset}: {kind} تنتهي {date}', 'ws.i.maintDue': '{asset}: صيانة مستحقة {date}', 'ws.i.busy': '{asset} مخصصة لتجهيز {job}', 'ws.i.missing': 'المعدة غير موجودة',
      'hse.title': 'السلامة (HSE)', 'hse.sub': 'الحوادث وشبه الحوادث والملاحظات، الإجراءات التصحيحية، أرقام الشهر وامتثال المعدات.', 'hse.out': 'خارج الخدمة', 'hse.tbm': 'اجتماعات السلامة للمهام المفتوحة',
      'ws.cl.0': 'فحص بصري', 'ws.cl.1': 'اختبار التشغيل', 'ws.cl.2': 'إرفاق الشهادات', 'ws.cl.3': 'قطع الغيار والمستهلكات', 'ws.cl.4': 'تغليف ووضع البطاقات',
      'tm.title': 'شهري', 'tm.days': 'الأيام', 'tm.jobs': 'مهام هذا الشهر', 'tm.totals': 'إجماليات الشهر', 'tm.noJobs': 'لا توجد أيام عمل مسجلة هذا الشهر.', 'tm.wbs': 'WBS / المهمة', 'tm.dayN': '{n} يوم', 'tm.log': 'تسجيل يوم',
      'ts.brush': 'الفرشاة', 'ts.brushEdit': 'تعديل (نافذة)', 'ts.brushCycle': 'تدوير الرموز', 'ts.brushClear': 'مسح', 'ts.brushWbs': 'WBS للفرشاة', 'ts.wbsRow': 'WBS',
      'rng.title': 'إضافة أيام (نطاق تواريخ)', 'rng.save': 'حفظ الأيام', 'rng.saved': 'تم حفظ {n} يوم [{code}]',
      'dp.title': 'فتح مهمة (إرسال)', 'dp.schedule': 'الموعد', 'dp.code': 'رمز المهمة في سجل الدوام', 'dp.push': 'إضافة إلى دوام الطاقم', 'dp.open': 'فتح المهمة',
      'dp.crew': 'الطاقم', 'dp.opened': 'تم فتح المهمة WBS {wbs}', 'dp.send': 'إرسال', 'dp.attach': 'إرفاق ملفات', 'dp.close': 'إغلاق', 'dp.reopen': 'إعادة فتح', 'dp.openBadge': 'مفتوحة', 'dp.closedBadge': 'مغلقة', 'dp.msg': 'رسالة تحديث…', 'dp.none': 'لا توجد مهام مُرسلة بعد.',
      'an.size': 'المهام حسب المقاس', 'an.client': 'المهام حسب العميل والإيراد', 'an.crew': 'نشاط الطاقم (اختر الرموز)', 'an.jobs': 'المهام', 'an.crewUnits': 'الطاقم', 'an.selected': 'المختار', 'an.workDays': 'أيام العمل', 'an.all': 'تحديد الكل', 'an.none': 'إلغاء التحديد',
      'rig.save': 'حفظ الحفارات', 'rig.add': 'إضافة حفار / موقع', 'f.rotation': 'الروتيشن', 'f.department': 'القسم', 'f.area': 'المنطقة', 'f.position': 'المسمى الوظيفي', 'f.kind': 'النوع', 'f.group': 'مجموعة الأفراد',
      'empty.none': 'لا توجد بيانات بعد.', 'grp.Rig': 'الحفارات', 'grp.Dammam': 'الدمام', 'grp.Base': 'القاعدة', 'nav.s.dashboard': 'المؤشرات', 'nav.s.wbs': 'المهام', 'nav.s.timesheet': 'الدوام', 'nav.s.whatsapp': 'واتساب', 'nav.s.more': 'المزيد',
    },
  };
  // ERP stage 3: clients, contracts & CRM · finance & invoicing · payroll & allowances
  Object.assign(I18N.en, {
    'nav.clients': 'Clients & contracts', 'nav.finance': 'Finance', 'nav.payroll': 'Payroll',
    'al.k.invoice': 'Invoice', 'al.k.contract': 'Contract', 'al.k.crm': 'Follow-up',
    'al.invOverdue': 'Invoice {no} ({client}) is {n} days overdue — balance {amount} {cur}', 'al.uninvoiced': 'Job {wbs} completed {n} days ago and is not invoiced yet',
    'al.ctrExpired': 'Contract {name} expired on {date}', 'al.ctrEnds': 'Contract {name} ends in {n} days ({date})', 'al.ctrUsed': 'Contract {name}: {pct}% of the value is used',
    'al.followUp': 'Follow up with {client}: {subject} (due {date})',
    'cr.tab.clients': 'Clients', 'cr.tab.contracts': 'Contracts', 'cr.tab.contacts': 'Contacts', 'cr.tab.activities': 'Activities', 'cr.search': 'Search…', 'cr.client': 'Client',
    'cr.allClients': 'All clients', 'cr.noClients': 'No clients yet — add them in Settings → Lists.', 'cr.openBal': 'Open balance', 'cr.lastAct': 'Last activity', 'cr.nextFollow': 'Next follow-up',
    'cr.manageClients': 'Manage clients', 'cr.newClients': 'New clients: {list}', 'cr.addClients': 'they will be added to the client list', 'cr.askAdmin': 'Ask an admin to add the new clients first',
    'ct.new': 'New contract', 'ct.import': 'Import contracts', 'ct.importHelp': 'Excel (.xlsx / .xls) or CSV, one row per rate line. Rows with the same client and contract code make one contract; an existing client + code is updated. Units: job, day, crew-day, joint, hour, lump.',
    'ct.code': 'Contract no.', 'ct.name': 'Contract name', 'ct.start': 'Start', 'ct.end': 'End', 'ct.status': 'Status', 'ct.value': 'Contract value', 'ct.used': 'Used', 'ct.rates': 'Rate card', 'ct.none': 'No contracts',
    'ct.paymentDays': 'Payment terms (days)', 'ct.currency': 'Currency', 'ct.ratesHelp': 'Prices used for new invoices. A size limits a line to jobs of that size; leave it empty for any size.',
    'ct.item': 'Item', 'ct.unit': 'Unit', 'ct.size': 'Size', 'ct.price': 'Price', 'ct.anySize': 'Any size', 'ct.addRate': 'Add rate',
    'ct.s.Draft': 'Draft', 'ct.s.Active': 'Active', 'ct.s.Closed': 'Closed',
    'ct.st.draft': 'Draft', 'ct.st.closed': 'Closed', 'ct.st.expired': 'Expired', 'ct.st.d30': 'Ends ≤ 30 days', 'ct.st.d60': 'Ends ≤ 60 days', 'ct.st.active': 'Active', 'ct.st.open': 'Open-ended',
    'ct.u.job': 'Per job', 'ct.u.day': 'Per day', 'ct.u.crew-day': 'Per person-day', 'ct.u.joint': 'Per joint', 'ct.u.hour': 'Per hour', 'ct.u.lump': 'Lump sum',
    'ctc.new': 'New contact', 'ctc.import': 'Import contacts', 'ctc.importHelp': 'Excel (.xlsx / .xls) or CSV, one row per person: client, name, role, phone, e-mail. The same client + name updates a contact.',
    'ctc.name': 'Name', 'ctc.role': 'Role', 'ctc.phone': 'Phone', 'ctc.email': 'E-mail', 'ctc.none': 'No contacts',
    'act.new': 'New activity', 'act.date': 'Date', 'act.kind': 'Type', 'act.subject': 'Subject', 'act.next': 'Follow-up date', 'act.done': 'Done', 'act.none': 'No activities', 'act.due': 'follow-ups due',
    'act.k.Call': 'Call', 'act.k.Meeting': 'Meeting', 'act.k.Email': 'E-mail', 'act.k.Visit': 'Visit', 'act.k.Quote': 'Quotation', 'act.k.Other': 'Other',
    'fin.uninvoiced': 'To invoice', 'fin.invoices': 'Invoices', 'fin.aging': 'Receivables aging', 'fin.profit': 'Job profit',
    'fin.kpi.open': 'Open receivables', 'fin.kpi.overdue': 'Overdue', 'fin.kpi.uninv': 'Not invoiced', 'fin.kpi.month': 'Invoiced this month',
    'fin.makeInvoice': 'Create invoice', 'fin.est': 'Estimate', 'fin.noRates': 'no contract rates', 'fin.allInvoiced': 'Every completed job is invoiced.', 'fin.oneClient': 'Choose jobs of one client for one invoice',
    'fin.noOpen': 'No open balances', 'fin.revenue': 'Revenue', 'fin.cost': 'Crew cost', 'fin.margin': 'Margin', 'fin.notInvoiced': 'Estimate from the rate card (not invoiced yet)',
    'fin.costHelp': 'Crew cost = each person’s day cost (day rate, or monthly salary + fixed allowance ÷ days per month) × days on the job. Revenue = invoiced lines, or the rate-card estimate.', 'fin.noJobs': 'No completed or running jobs',
    'fin.age.current': 'Not due', 'fin.age.d30': '1–30 days', 'fin.age.d60': '31–60 days', 'fin.age.d90': '61–90 days', 'fin.age.d90p': '90+ days', 'fin.age.total': 'Total',
    'inv.title': 'Invoice', 'inv.new': 'New invoice', 'inv.import': 'Import opening invoices', 'inv.importHelp': 'Excel (.xlsx / .xls) or CSV for invoices from before this system (opening balances): invoice no., client, date, due date, amount, amount paid. Each becomes an issued invoice; the paid amount is recorded as a payment.',
    'inv.no': 'Invoice no.', 'inv.status': 'Status', 'inv.date': 'Date', 'inv.due': 'Due', 'inv.total': 'Total', 'inv.paid': 'Paid', 'inv.balance': 'Balance', 'inv.none': 'No invoices',
    'inv.taxRate': 'VAT %', 'inv.desc': 'Description', 'inv.qty': 'Qty', 'inv.price': 'Unit price', 'inv.amount': 'Amount', 'inv.subtotal': 'Subtotal', 'inv.tax': 'VAT', 'inv.addLine': 'Add line',
    'inv.locked': 'Issued invoices keep their lines. Cancel it and make a new one to change amounts.', 'inv.payments': 'Payments', 'inv.noPayments': 'No payments yet', 'inv.payDate': 'Payment date', 'inv.payRef': 'Reference',
    'inv.pay': 'Record payment', 'inv.paidOk': 'Payment recorded', 'inv.cancel': 'Cancel invoice', 'inv.download': 'Download (print / PDF)', 'inv.saveDraft': 'Save draft', 'inv.issue': 'Issue', 'inv.billTo': 'Bill to',
    'inv.empty': 'Add at least one line with an amount', 'inv.issueConfirm': 'Issue invoice {no}? Its lines cannot be changed afterwards.', 'inv.cancelConfirm': 'Cancel invoice {no}?',
    'inv.st.draft': 'Draft', 'inv.st.issued': 'Issued', 'inv.st.partial': 'Part paid', 'inv.st.paid': 'Paid', 'inv.st.overdue': 'Overdue', 'inv.st.cancelled': 'Cancelled',
    'pr.from': 'From', 'pr.to': 'To', 'pr.prepare': 'Prepare payroll', 'pr.importPay': 'Import pay data', 'pr.importPayHelp': 'Excel (.xlsx / .xls) or CSV, one row per person found by employee no. (or a unique name): monthly salary, day rate, fixed allowance, bank, IBAN. Empty cells keep the current value.',
    'pr.none': 'No payroll runs yet — choose the dates and press “Prepare payroll”.', 'pr.runs': 'payroll runs', 'pr.people': 'People', 'pr.gross': 'Gross', 'pr.deductions': 'Deductions', 'pr.net': 'Net pay',
    'pr.recalc': 'Recalculate from timesheet', 'pr.approve': 'Approve', 'pr.reopen': 'Back to draft', 'pr.markPaid': 'Mark as paid', 'pr.bankFile': 'Bank transfer file',
    'pr.approvedBy': 'Approved by {by} · {at}', 'pr.paidBy': 'Paid by {by} · {at}', 'pr.basis': 'Basis', 'pr.paidDays': 'Paid days', 'pr.unpaidDays': 'Unpaid days', 'pr.basic': 'Basic', 'pr.fixed': 'Fixed allowance',
    'pr.allow': 'Field allowances', 'pr.overtime': 'Overtime / extra', 'pr.unpaidDeduction': 'Unpaid-day deduction', 'pr.other': 'Other deductions', 'pr.blank': '{n} days without a timesheet entry',
    'pr.payslip': 'Payslip', 'pr.noPay': '{n} active people have no salary or day rate — add them in People or import the pay data.', 'pr.help': 'Day-rate staff are paid for paid timesheet days. Monthly staff get their salary for the period, less unpaid days (salary ÷ days per month). Field allowances come from the timesheet allowance codes and their rates.',
    'pr.mine': 'My payslips', 'pr.noneMine': 'No payslips yet', 'pr.overlap': 'A payroll run already covers these dates', 'pr.noPeople': 'Nobody has a salary or day rate', 'pr.prepared': 'Payroll prepared for {n} people',
    'pr.paidConfirm': 'Mark this payroll ({n} people) as paid? It cannot be changed afterwards.',
    'pr.st.Draft': 'Draft', 'pr.st.Approved': 'Approved', 'pr.st.Paid': 'Paid', 'pr.basis.day': 'Day rate', 'pr.basis.month': 'Monthly',
    'emp.pay': 'Pay (private: HR, finance and admins only)', 'emp.salary': 'Monthly salary', 'emp.dayRate': 'Day rate', 'emp.fixedAllow': 'Fixed monthly allowance', 'emp.bank': 'Bank',
    'emp.payHelp': 'Use a day rate for consultants paid per field day, or a monthly salary. Other departments never receive these fields.',
    'set.finance': 'Finance & payroll', 'set.taxRate': 'VAT % (default for invoices)', 'set.invPrefix': 'Invoice number prefix', 'set.payDays': 'Payment terms (days)', 'set.monthDays': 'Days per month (salary)', 'set.uninvDays': 'Alert when a completed job is not invoiced after (days)', 'set.bankDetails': 'Bank details on invoices',
  });
  Object.assign(I18N.ar, {
    'nav.clients': 'العملاء والعقود', 'nav.finance': 'المالية', 'nav.payroll': 'الرواتب',
    'al.k.invoice': 'فاتورة', 'al.k.contract': 'عقد', 'al.k.crm': 'متابعة',
    'al.invOverdue': 'الفاتورة {no} ({client}) متأخرة {n} يوم — الرصيد {amount} {cur}', 'al.uninvoiced': 'العمل {wbs} اكتمل منذ {n} يوم ولم تصدر فاتورته بعد',
    'al.ctrExpired': 'انتهى العقد {name} في {date}', 'al.ctrEnds': 'ينتهي العقد {name} خلال {n} يوم ({date})', 'al.ctrUsed': 'العقد {name}: تم استهلاك {pct}% من قيمته',
    'al.followUp': 'متابعة مع {client}: {subject} (موعدها {date})',
    'cr.tab.clients': 'العملاء', 'cr.tab.contracts': 'العقود', 'cr.tab.contacts': 'جهات الاتصال', 'cr.tab.activities': 'الأنشطة', 'cr.search': 'بحث…', 'cr.client': 'العميل',
    'cr.allClients': 'كل العملاء', 'cr.noClients': 'لا يوجد عملاء بعد — أضفهم من الإعدادات ← القوائم.', 'cr.openBal': 'الرصيد المفتوح', 'cr.lastAct': 'آخر نشاط', 'cr.nextFollow': 'المتابعة القادمة',
    'cr.manageClients': 'إدارة العملاء', 'cr.newClients': 'عملاء جدد: {list}', 'cr.addClients': 'ستتم إضافتهم إلى قائمة العملاء', 'cr.askAdmin': 'اطلب من المسؤول إضافة العملاء الجدد أولًا',
    'ct.new': 'عقد جديد', 'ct.import': 'استيراد العقود', 'ct.importHelp': 'ملف Excel (.xlsx / .xls) أو CSV، صف لكل بند سعر. الصفوف التي لها نفس العميل ورقم العقد تكوّن عقدًا واحدًا؛ ويُحدَّث العقد الموجود بنفس العميل والرقم. الوحدات: job، day، crew-day، joint، hour، lump.',
    'ct.code': 'رقم العقد', 'ct.name': 'اسم العقد', 'ct.start': 'البداية', 'ct.end': 'النهاية', 'ct.status': 'الحالة', 'ct.value': 'قيمة العقد', 'ct.used': 'المستهلك', 'ct.rates': 'جدول الأسعار', 'ct.none': 'لا توجد عقود',
    'ct.paymentDays': 'مدة السداد (أيام)', 'ct.currency': 'العملة', 'ct.ratesHelp': 'الأسعار المستخدمة في الفواتير الجديدة. المقاس يقصر البند على أعمال ذلك المقاس؛ اتركه فارغًا لأي مقاس.',
    'ct.item': 'البند', 'ct.unit': 'الوحدة', 'ct.size': 'المقاس', 'ct.price': 'السعر', 'ct.anySize': 'أي مقاس', 'ct.addRate': 'إضافة سعر',
    'ct.s.Draft': 'مسودة', 'ct.s.Active': 'ساري', 'ct.s.Closed': 'مغلق',
    'ct.st.draft': 'مسودة', 'ct.st.closed': 'مغلق', 'ct.st.expired': 'منتهي', 'ct.st.d30': 'ينتهي ≤ 30 يوم', 'ct.st.d60': 'ينتهي ≤ 60 يوم', 'ct.st.active': 'ساري', 'ct.st.open': 'مفتوح المدة',
    'ct.u.job': 'لكل عمل', 'ct.u.day': 'لكل يوم', 'ct.u.crew-day': 'لكل فرد/يوم', 'ct.u.joint': 'لكل وصلة', 'ct.u.hour': 'لكل ساعة', 'ct.u.lump': 'مبلغ مقطوع',
    'ctc.new': 'جهة اتصال جديدة', 'ctc.import': 'استيراد جهات الاتصال', 'ctc.importHelp': 'ملف Excel (.xlsx / .xls) أو CSV، صف لكل شخص: العميل، الاسم، الوظيفة، الهاتف، البريد. نفس العميل والاسم يحدّث جهة الاتصال.',
    'ctc.name': 'الاسم', 'ctc.role': 'الوظيفة', 'ctc.phone': 'الهاتف', 'ctc.email': 'البريد الإلكتروني', 'ctc.none': 'لا توجد جهات اتصال',
    'act.new': 'نشاط جديد', 'act.date': 'التاريخ', 'act.kind': 'النوع', 'act.subject': 'الموضوع', 'act.next': 'تاريخ المتابعة', 'act.done': 'تم', 'act.none': 'لا توجد أنشطة', 'act.due': 'متابعات مستحقة',
    'act.k.Call': 'مكالمة', 'act.k.Meeting': 'اجتماع', 'act.k.Email': 'بريد', 'act.k.Visit': 'زيارة', 'act.k.Quote': 'عرض سعر', 'act.k.Other': 'أخرى',
    'fin.uninvoiced': 'للفوترة', 'fin.invoices': 'الفواتير', 'fin.aging': 'أعمار الذمم', 'fin.profit': 'ربحية الأعمال',
    'fin.kpi.open': 'الذمم المفتوحة', 'fin.kpi.overdue': 'المتأخر', 'fin.kpi.uninv': 'غير مفوتر', 'fin.kpi.month': 'فواتير هذا الشهر',
    'fin.makeInvoice': 'إنشاء فاتورة', 'fin.est': 'تقدير', 'fin.noRates': 'لا أسعار عقد', 'fin.allInvoiced': 'كل الأعمال المكتملة مفوترة.', 'fin.oneClient': 'اختر أعمال عميل واحد للفاتورة الواحدة',
    'fin.noOpen': 'لا توجد أرصدة مفتوحة', 'fin.revenue': 'الإيراد', 'fin.cost': 'تكلفة الطاقم', 'fin.margin': 'الهامش', 'fin.notInvoiced': 'تقدير من جدول الأسعار (لم يُفوتر بعد)',
    'fin.costHelp': 'تكلفة الطاقم = تكلفة يوم كل فرد (الأجر اليومي، أو الراتب الشهري والبدل الثابت ÷ أيام الشهر) × أيام العمل. الإيراد = بنود الفواتير أو تقدير جدول الأسعار.', 'fin.noJobs': 'لا توجد أعمال مكتملة أو جارية',
    'fin.age.current': 'غير مستحق', 'fin.age.d30': '1–30 يوم', 'fin.age.d60': '31–60 يوم', 'fin.age.d90': '61–90 يوم', 'fin.age.d90p': '+90 يوم', 'fin.age.total': 'الإجمالي',
    'inv.title': 'فاتورة', 'inv.new': 'فاتورة جديدة', 'inv.import': 'استيراد الفواتير الافتتاحية', 'inv.importHelp': 'ملف Excel (.xlsx / .xls) أو CSV للفواتير السابقة لهذا النظام (أرصدة افتتاحية): رقم الفاتورة، العميل، التاريخ، تاريخ الاستحقاق، المبلغ، المدفوع. كل صف يصبح فاتورة صادرة، ويُسجَّل المدفوع كدفعة.',
    'inv.no': 'رقم الفاتورة', 'inv.status': 'الحالة', 'inv.date': 'التاريخ', 'inv.due': 'الاستحقاق', 'inv.total': 'الإجمالي', 'inv.paid': 'المدفوع', 'inv.balance': 'الرصيد', 'inv.none': 'لا توجد فواتير',
    'inv.taxRate': 'ضريبة القيمة المضافة %', 'inv.desc': 'الوصف', 'inv.qty': 'الكمية', 'inv.price': 'سعر الوحدة', 'inv.amount': 'المبلغ', 'inv.subtotal': 'المجموع قبل الضريبة', 'inv.tax': 'الضريبة', 'inv.addLine': 'إضافة بند',
    'inv.locked': 'الفاتورة الصادرة تحتفظ ببنودها. ألغِها وأنشئ فاتورة جديدة لتغيير المبالغ.', 'inv.payments': 'الدفعات', 'inv.noPayments': 'لا توجد دفعات بعد', 'inv.payDate': 'تاريخ الدفعة', 'inv.payRef': 'المرجع',
    'inv.pay': 'تسجيل دفعة', 'inv.paidOk': 'تم تسجيل الدفعة', 'inv.cancel': 'إلغاء الفاتورة', 'inv.download': 'تنزيل (طباعة / PDF)', 'inv.saveDraft': 'حفظ كمسودة', 'inv.issue': 'إصدار', 'inv.billTo': 'إلى',
    'inv.empty': 'أضف بندًا واحدًا على الأقل بمبلغ', 'inv.issueConfirm': 'إصدار الفاتورة {no}؟ لا يمكن تغيير بنودها بعد ذلك.', 'inv.cancelConfirm': 'إلغاء الفاتورة {no}؟',
    'inv.st.draft': 'مسودة', 'inv.st.issued': 'صادرة', 'inv.st.partial': 'مدفوعة جزئيًا', 'inv.st.paid': 'مدفوعة', 'inv.st.overdue': 'متأخرة', 'inv.st.cancelled': 'ملغاة',
    'pr.from': 'من', 'pr.to': 'إلى', 'pr.prepare': 'تجهيز الرواتب', 'pr.importPay': 'استيراد بيانات الرواتب', 'pr.importPayHelp': 'ملف Excel (.xlsx / .xls) أو CSV، صف لكل شخص يُعثر عليه برقم الموظف (أو اسم فريد): الراتب الشهري، الأجر اليومي، البدل الثابت، البنك، الآيبان. الخلايا الفارغة تُبقي القيمة الحالية.',
    'pr.none': 'لا توجد مسيرات رواتب بعد — اختر التواريخ واضغط «تجهيز الرواتب».', 'pr.runs': 'مسيرات رواتب', 'pr.people': 'الأشخاص', 'pr.gross': 'الإجمالي', 'pr.deductions': 'الخصومات', 'pr.net': 'صافي الراتب',
    'pr.recalc': 'إعادة الحساب من الدوام', 'pr.approve': 'اعتماد', 'pr.reopen': 'إرجاع لمسودة', 'pr.markPaid': 'تأكيد الصرف', 'pr.bankFile': 'ملف التحويل البنكي',
    'pr.approvedBy': 'اعتمدها {by} · {at}', 'pr.paidBy': 'صرفها {by} · {at}', 'pr.basis': 'الأساس', 'pr.paidDays': 'أيام مدفوعة', 'pr.unpaidDays': 'أيام بدون أجر', 'pr.basic': 'الأساسي', 'pr.fixed': 'البدل الثابت',
    'pr.allow': 'البدلات الميدانية', 'pr.overtime': 'إضافي / أخرى', 'pr.unpaidDeduction': 'خصم أيام بدون أجر', 'pr.other': 'خصومات أخرى', 'pr.blank': '{n} يوم بدون تسجيل دوام',
    'pr.payslip': 'قسيمة الراتب', 'pr.noPay': '{n} شخص نشط بدون راتب أو أجر يومي — أضفها من الموظفين أو استورد بيانات الرواتب.', 'pr.help': 'أصحاب الأجر اليومي يُدفع لهم عن أيام الدوام المدفوعة. أصحاب الراتب الشهري يحصلون على راتب الفترة ناقص أيام بدون أجر (الراتب ÷ أيام الشهر). البدلات الميدانية من رموز البدلات في الدوام وأسعارها.',
    'pr.mine': 'قسائم راتبي', 'pr.noneMine': 'لا توجد قسائم بعد', 'pr.overlap': 'يوجد مسير رواتب يغطي هذه التواريخ', 'pr.noPeople': 'لا أحد لديه راتب أو أجر يومي', 'pr.prepared': 'تم تجهيز الرواتب لـ {n} شخص',
    'pr.paidConfirm': 'تأكيد صرف هذا المسير ({n} شخص)؟ لا يمكن تغييره بعد ذلك.',
    'pr.st.Draft': 'مسودة', 'pr.st.Approved': 'معتمد', 'pr.st.Paid': 'مصروف', 'pr.basis.day': 'أجر يومي', 'pr.basis.month': 'شهري',
    'emp.pay': 'الراتب (خاص: الموارد البشرية والمالية والمسؤولون فقط)', 'emp.salary': 'الراتب الشهري', 'emp.dayRate': 'الأجر اليومي', 'emp.fixedAllow': 'بدل شهري ثابت', 'emp.bank': 'البنك',
    'emp.payHelp': 'استخدم الأجر اليومي للاستشاريين المدفوع لهم عن كل يوم ميداني، أو الراتب الشهري. الأقسام الأخرى لا تستلم هذه الحقول أبدًا.',
    'set.finance': 'المالية والرواتب', 'set.taxRate': 'ضريبة القيمة المضافة % (افتراضي للفواتير)', 'set.invPrefix': 'بادئة رقم الفاتورة', 'set.payDays': 'مدة السداد (أيام)', 'set.monthDays': 'أيام الشهر (للراتب)', 'set.uninvDays': 'تنبيه عند عدم فوترة عمل مكتمل بعد (أيام)', 'set.bankDetails': 'البيانات البنكية في الفواتير',
  });

  // HSE register (incidents, near misses, observations), corrective actions and the monthly report
  Object.assign(I18N.en, {
    'hsx.tab.overview': 'Overview', 'hsx.tab.register': 'Register', 'hsx.tab.report': 'Monthly report', 'hsx.tab.compliance': 'Equipment compliance',
    'hsx.new': 'New report', 'hsx.edit': 'HSE report', 'hsx.ref': 'Ref', 'hsx.date': 'Date', 'hsx.time': 'Time', 'hsx.type': 'Type', 'hsx.severity': 'Severity', 'hsx.category': 'Category',
    'hsx.injury': 'Injury', 'hsx.lostDays': 'Lost days', 'hsx.site': 'Rig / site', 'hsx.job': 'Job', 'hsx.person': 'Person involved', 'hsx.reportedBy': 'Reported by', 'hsx.location': 'Exact place',
    'hsx.title': 'Short title', 'hsx.desc': 'What happened', 'hsx.immediate': 'Immediate action taken', 'hsx.rootCause': 'Root cause', 'hsx.status': 'Status', 'hsx.note': 'Review note',
    'hsx.actions': 'Corrective actions', 'hsx.action': 'Action', 'hsx.owner': 'Owner', 'hsx.due': 'Due', 'hsx.done': 'Done', 'hsx.overdue': 'Overdue', 'hsx.addAction': 'Add action', 'hsx.obs': 'Observation kind',
    'hsx.src.field': 'From the field', 'hsx.src.office': 'Office', 'hsx.photo': 'Photo from the field', 'hsx.reviewed': 'Reviewed by {by} · {at}', 'hsx.closedBy': 'Closed by {by} · {at}',
    'hsx.sev.low': 'Low', 'hsx.sev.medium': 'Medium', 'hsx.sev.high': 'High', 'hsx.sev.critical': 'Critical',
    'hsx.cat.pinch': 'Pinch points / hands', 'hsx.cat.dropped': 'Dropped object', 'hsx.cat.lifting': 'Lifting / rigging', 'hsx.cat.pressure': 'Pressure / hydraulics', 'hsx.cat.slips': 'Slips, trips & falls',
    'hsx.cat.handTools': 'Hand / power tools', 'hsx.cat.ppe': 'PPE', 'hsx.cat.housekeeping': 'Housekeeping', 'hsx.cat.vehicle': 'Driving / vehicle', 'hsx.cat.h2s': 'H2S / gas', 'hsx.cat.electrical': 'Electrical',
    'hsx.cat.fire': 'Fire', 'hsx.cat.environment': 'Environment / spill', 'hsx.cat.health': 'Health / heat', 'hsx.cat.other': 'Other',
    'hsx.inj.none': 'No injury', 'hsx.inj.firstAid': 'First aid', 'hsx.inj.medical': 'Medical treatment', 'hsx.inj.restricted': 'Restricted work', 'hsx.inj.lostTime': 'Lost time injury', 'hsx.inj.fatality': 'Fatality',
    'hsx.obs.unsafeAct': 'Unsafe act', 'hsx.obs.unsafeCondition': 'Unsafe condition', 'hsx.obs.good': 'Good practice',
    'hsx.k.daysLti': 'Days without a lost-time injury', 'hsx.k.open': 'Open reports', 'hsx.k.overdue': 'Overdue actions', 'hsx.k.openActions': 'Open actions', 'hsx.k.month': 'This month',
    'hsx.k.manHours': 'Man-hours', 'hsx.k.manDays': 'Worked man-days', 'hsx.k.lti': 'Lost-time injuries', 'hsx.k.recordable': 'Recordable injuries', 'hsx.k.firstAid': 'First-aid cases', 'hsx.k.lostDays': 'Lost days',
    'hsx.k.ltif': 'LTIF (per 1,000,000 h)', 'hsx.k.trir': 'TRIR (per 200,000 h)', 'hsx.k.actions': 'Actions done',
    'hsx.rep.title': 'HSE monthly report', 'hsx.month': 'Month', 'hsx.byType': 'By type', 'hsx.byCat': 'By category', 'hsx.bySev': 'By severity', 'hsx.byInj': 'Incidents by injury',
    'hsx.openActions': 'Open corrective actions', 'hsx.none': 'No reports', 'hsx.noActions': 'No open actions', 'hsx.all': 'All', 'hsx.noLti': 'No lost-time injury recorded yet',
    'hsx.manHelp': 'Man-hours = worked days in the timesheets × shift length ({h} h, in Settings › Smart rules).', 'hsx.del': 'Delete report', 'hsx.saved': 'Report saved', 'hsx.latest': 'Latest reports',
    'hsx.err.openActions': 'Mark every corrective action done before closing the report', 'hsx.err.field': 'Reports sent from the field cannot be deleted; close them instead', 'hsx.err.invalid': 'Check the type, date and text lengths',
    'al.k.hse': 'Safety', 'al.hseOverdue': '{ref}: corrective action "{text}" was due {date} ({n} days late)', 'al.hseOpen': '{ref}: safety report from {date} waits for review',
    'sm.shiftHours': 'Shift length for man-hours (hours)',
  });
  Object.assign(I18N.ar, {
    'hsx.tab.overview': 'نظرة عامة', 'hsx.tab.register': 'سجل البلاغات', 'hsx.tab.report': 'التقرير الشهري', 'hsx.tab.compliance': 'امتثال المعدات',
    'hsx.new': 'بلاغ جديد', 'hsx.edit': 'بلاغ سلامة', 'hsx.ref': 'الرقم', 'hsx.date': 'التاريخ', 'hsx.time': 'الوقت', 'hsx.type': 'النوع', 'hsx.severity': 'الخطورة', 'hsx.category': 'التصنيف',
    'hsx.injury': 'الإصابة', 'hsx.lostDays': 'أيام الغياب', 'hsx.site': 'الحفار / الموقع', 'hsx.job': 'المهمة', 'hsx.person': 'الشخص المعني', 'hsx.reportedBy': 'المُبلّغ', 'hsx.location': 'المكان بالتحديد',
    'hsx.title': 'عنوان مختصر', 'hsx.desc': 'ماذا حدث', 'hsx.immediate': 'الإجراء الفوري', 'hsx.rootCause': 'السبب الجذري', 'hsx.status': 'الحالة', 'hsx.note': 'ملاحظة المراجعة',
    'hsx.actions': 'الإجراءات التصحيحية', 'hsx.action': 'الإجراء', 'hsx.owner': 'المسؤول', 'hsx.due': 'الموعد', 'hsx.done': 'تم', 'hsx.overdue': 'متأخر', 'hsx.addAction': 'إضافة إجراء', 'hsx.obs': 'نوع الملاحظة',
    'hsx.src.field': 'من الموقع', 'hsx.src.office': 'من المكتب', 'hsx.photo': 'صورة من الموقع', 'hsx.reviewed': 'راجعه {by} · {at}', 'hsx.closedBy': 'أغلقه {by} · {at}',
    'hsx.sev.low': 'منخفضة', 'hsx.sev.medium': 'متوسطة', 'hsx.sev.high': 'عالية', 'hsx.sev.critical': 'حرجة',
    'hsx.cat.pinch': 'نقاط الانحشار / اليدين', 'hsx.cat.dropped': 'سقوط أجسام', 'hsx.cat.lifting': 'الرفع والتعليق', 'hsx.cat.pressure': 'الضغط / الهيدروليك', 'hsx.cat.slips': 'الانزلاق والتعثر والسقوط',
    'hsx.cat.handTools': 'العدد اليدوية والكهربائية', 'hsx.cat.ppe': 'معدات الوقاية الشخصية', 'hsx.cat.housekeeping': 'النظافة والترتيب', 'hsx.cat.vehicle': 'القيادة / المركبات', 'hsx.cat.h2s': 'H2S / الغازات', 'hsx.cat.electrical': 'الكهرباء',
    'hsx.cat.fire': 'الحريق', 'hsx.cat.environment': 'البيئة / التسرب', 'hsx.cat.health': 'الصحة / الإجهاد الحراري', 'hsx.cat.other': 'أخرى',
    'hsx.inj.none': 'بدون إصابة', 'hsx.inj.firstAid': 'إسعافات أولية', 'hsx.inj.medical': 'علاج طبي', 'hsx.inj.restricted': 'عمل مقيّد', 'hsx.inj.lostTime': 'إصابة مضيعة للوقت (LTI)', 'hsx.inj.fatality': 'وفاة',
    'hsx.obs.unsafeAct': 'تصرف غير آمن', 'hsx.obs.unsafeCondition': 'وضع غير آمن', 'hsx.obs.good': 'ممارسة جيدة',
    'hsx.k.daysLti': 'أيام بدون إصابة مضيعة للوقت', 'hsx.k.open': 'بلاغات مفتوحة', 'hsx.k.overdue': 'إجراءات متأخرة', 'hsx.k.openActions': 'إجراءات مفتوحة', 'hsx.k.month': 'هذا الشهر',
    'hsx.k.manHours': 'ساعات العمل', 'hsx.k.manDays': 'أيام العمل الفعلية', 'hsx.k.lti': 'إصابات مضيعة للوقت', 'hsx.k.recordable': 'إصابات مسجّلة', 'hsx.k.firstAid': 'حالات إسعاف أولي', 'hsx.k.lostDays': 'أيام الغياب',
    'hsx.k.ltif': 'LTIF (لكل 1,000,000 ساعة)', 'hsx.k.trir': 'TRIR (لكل 200,000 ساعة)', 'hsx.k.actions': 'الإجراءات المنفذة',
    'hsx.rep.title': 'تقرير السلامة الشهري', 'hsx.month': 'الشهر', 'hsx.byType': 'حسب النوع', 'hsx.byCat': 'حسب التصنيف', 'hsx.bySev': 'حسب الخطورة', 'hsx.byInj': 'الحوادث حسب الإصابة',
    'hsx.openActions': 'الإجراءات التصحيحية المفتوحة', 'hsx.none': 'لا توجد بلاغات', 'hsx.noActions': 'لا توجد إجراءات مفتوحة', 'hsx.all': 'الكل', 'hsx.noLti': 'لم تُسجّل إصابة مضيعة للوقت بعد',
    'hsx.manHelp': 'ساعات العمل = أيام العمل في سجل الدوام × طول الوردية ({h} ساعة، من الإعدادات › القواعد الذكية).', 'hsx.del': 'حذف البلاغ', 'hsx.saved': 'تم حفظ البلاغ', 'hsx.latest': 'أحدث البلاغات',
    'hsx.err.openActions': 'علّم كل الإجراءات التصحيحية كمنفذة قبل إغلاق البلاغ', 'hsx.err.field': 'بلاغات الموقع لا تُحذف؛ أغلقها بدلًا من ذلك', 'hsx.err.invalid': 'تحقق من النوع والتاريخ وطول النصوص',
    'al.k.hse': 'السلامة', 'al.hseOverdue': '{ref}: الإجراء التصحيحي "{text}" كان موعده {date} (متأخر {n} يوم)', 'al.hseOpen': '{ref}: بلاغ سلامة بتاريخ {date} بانتظار المراجعة',
    'sm.shiftHours': 'طول الوردية لحساب ساعات العمل (ساعات)',
  });
  const t = (lang, key, vars) => {
    let s = (I18N[lang] && I18N[lang][key]) ?? I18N.en[key] ?? key;
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
    return s;
  };
  const L = (obj, lang) => (obj == null ? '' : typeof obj === 'string' ? obj : obj[lang] || obj.en || obj.ar || '');

  // ---------------------------------------------------------------- model / defaults
  const DEFAULT_COLORS = { primary: '#334155', accent: '#F59E0B' };
  const ATTENDANCE = [
    { code: 'P', symbol: 'P', worked: true, paid: true, pob: true, trackCountry: false, family: 'worked' },
    { code: 'AL', symbol: 'AL', worked: false, paid: true, pob: false, trackCountry: true, family: 'leave' },
    { code: 'SL', symbol: 'SL', worked: false, paid: true, pob: false, trackCountry: false, family: 'leave' },
    { code: 'OFF', symbol: 'OFF', worked: false, paid: true, pob: false, trackCountry: false, family: 'off' },
    { code: 'AB', symbol: 'AB', worked: false, paid: false, pob: false, trackCountry: false, family: 'unpaid' },
    { code: 'UL', symbol: 'UL', worked: false, paid: false, pob: false, trackCountry: true, family: 'unpaid-leave' },
  ];
  const SIZES = ['2 3/8"', '2 7/8"', '3 1/2"', '4"', '4 1/2"', '5"', '5 1/2"', '6 5/8"', '7"', '7 5/8"', '8 5/8"', '9 5/8"', '10 3/4"', '11 3/4"', '13 3/8"', '16"', '18 5/8"', '20"', '24"', '26"', '30"'];
  const JOB_STATUSES = ['Planned', 'Mobilizing', 'In Progress', 'Standby', 'Completed', 'Cancelled'];

  // ---- Per-company code scheme. Data stores stable keys (status c: 'P'…, allowances b: ['BONUS','FOOD']);
  // every company adds its own allowances and chooses its own SYMBOLS for statuses, allowances and combinations
  // (e.g. P + bonus + food → 'BF'). A new company starts with no allowances and no combinations.
  // Move day (CD): counted automatically when a worked day has 2+ WBS numbers; never stored on the entry.
  const MOVE_DEF = () => ({ code: 'MOVE', symbol: 'MV', name: { en: 'Move day (2+ WBS)', ar: 'يوم انتقال (2+ WBS)' }, requires: ['P'], roles: [], siteKinds: [], rate: 0, currency: 'SAR', maxPerPeriod: null, auto: 'multiWbs' });
  function defaultScheme() {
    return { bonusCodes: [MOVE_DEF()], combos: [], aliases: { A: 'AB', V: 'AL' } };
  }
  /** A new, empty allowance definition (Settings → Codes → add). */
  const newAllowance = (key) => ({ code: key, symbol: '', name: { en: '', ar: '' }, requires: ['P'], roles: [], siteKinds: [], rate: 0, currency: 'SAR', maxPerPeriod: null });
  function defaultCompany(over = {}) {
    const id = over.id || uid('co');
    return {
      id,
      name: { en: 'Your Company', ar: 'شركتك' },
      tagline: { en: 'Tubular Running Services', ar: 'خدمات تنزيل الأنابيب' },
      logo: { kind: 'monogram', src: '' },
      colors: { ...DEFAULT_COLORS },
      homeCountry: 'SA',
      wbsPattern: '{CLIENT}-{CONTRACT}-{SITE}-{SEQ:000}',
      techWindowDays: 2,
      lists: {
        clients: [],
        sites: [],
        roles: ['Office', 'Workshop', 'Field'],
        employmentTypes: ['Direct', 'Consultant'],
        attendanceCodes: clone(ATTENDANCE),
        ...defaultScheme(),
        sizes: [...SIZES],
        skills: [],
        crewCertKinds: [],
        leaveTypes: DEFAULT_LEAVE_TYPES(),
        leaveDays: 30,
        tbmTemplates: clone(DEFAULT_TBM),
        periods: { byType: { Direct: 'monthly', Consultant: 'semi-monthly-16-15' }, default: 'semi-monthly-16-15', weekStart: 0 },
      },
      finance: DEFAULT_FINANCE(),
      users: [
        { id: 'u_admin', name: 'Admin', level: 'admin', pin: '1234' },
        { id: 'u_sup', name: 'Supervisor', level: 'supervisor', pin: '2222' },
        { id: 'u_view', name: 'Viewer', level: 'viewer', pin: '3333' },
      ],
      ...over,
      ...(over.name ? { name: { ...{ en: 'Your Company', ar: 'شركتك' }, ...over.name } } : {}),
    };
  }

  function emptyData() {
    return { employees: [], jobs: [], ts: {}, assets: [], certs: [], maint: [], preps: [], crewCerts: [], leaves: [], contracts: [], contacts: [], activities: [], invoices: [], payroll: [], jobUpdates: [], hseReports: [], tsRequests: [], techTs: {}, tsPeriods: [], fleet: {}, crewStatus: {}, locks: [], outbox: [], audit: [], settings: { sync: { enabled: false, target: 'rest', url: '', token: '' }, wa: { mgmt: '', crew: {} } }, lastSync: null, syncCursor: null, syncRejected: [], cloudUser: null };
  }
  const emptyDataWith = (employees) => ({ ...emptyData(), employees: clone(employees) });
  function initialState(company, data) {
    return { schema: SCHEMA, activeId: company.id, companies: { [company.id]: company }, data: { [company.id]: data || emptyData() }, prefs: { lang: 'ar', theme: 'light' } };
  }

  const codeDef = (co, c) => co.lists.attendanceCodes.find((x) => x.code === c);
  const statusSym = (co, c) => codeDef(co, c)?.symbol || c;
  const allowDef = (co, k) => co.lists.bonusCodes.find((x) => x.code === k);
  const allowSym = (co, k) => allowDef(co, k)?.symbol || k;
  const sameSet = (a, b) => a.length === b.length && [...a].sort().every((x, i) => x === [...b].sort()[i]);
  /** Single company code for a day, e.g. {c:'P', b:['BONUS','FOOD']} → 'BF' (per the company's own combinations). */
  function companyCode(co, e) {
    if (!e || !e.c) return '';
    const b = e.b || [];
    const combo = (co.lists.combos || []).find((x) => x.status === e.c && sameSet(x.allowances, b));
    if (combo) return combo.symbol;
    return [statusSym(co, e.c), ...b.map((k) => allowSym(co, k))].join('+');
  }
  /** Parse one company symbol (or alias / key) → {c, b} or null. Case-insensitive. */
  function parseCompanyCode(co, raw) {
    let s = String(raw ?? '').trim().toUpperCase();
    if (!s) return null;
    const aliases = Object.fromEntries(Object.entries(co.lists.aliases || {}).map(([k, v]) => [k.toUpperCase(), String(v).toUpperCase()]));
    if (aliases[s]) s = aliases[s];
    const combo = (co.lists.combos || []).find((x) => String(x.symbol).toUpperCase() === s);
    if (combo) return { c: combo.status, b: [...combo.allowances] };
    const st = co.lists.attendanceCodes.find((x) => String(x.symbol || x.code).toUpperCase() === s) || co.lists.attendanceCodes.find((x) => x.code.toUpperCase() === s);
    return st ? { c: st.code, b: [] } : null;
  }
  /** Map an allowance token (symbol, key or alias, per the company's scheme) → allowance keys. */
  function parseAllowance(co, raw) {
    const s = String(raw ?? '').trim().toUpperCase();
    if (!s) return [];
    const def = co.lists.bonusCodes.find((x) => String(x.symbol).toUpperCase() === s || x.code.toUpperCase() === s);
    if (def) return [def.code];
    const viaCombo = parseCompanyCode(co, s);
    if (viaCombo && viaCombo.b.length) return viaCombo.b;
    return null;
  }
  /** Allowance keys on an entry: unique, in a stable order. */
  const normAllow = (b) => [...new Set((b || []).map(String))].sort();
  /** Problems in a company's scheme (duplicate symbols, unknown references). */
  function checkScheme(co) {
    const out = [], seen = new Map();
    const add = (sym, where) => { const k = String(sym || '').trim().toUpperCase(); if (!k) out.push(`empty symbol (${where})`); else if (seen.has(k)) out.push(`duplicate symbol ${sym} (${seen.get(k)} / ${where})`); else seen.set(k, where); };
    co.lists.attendanceCodes.forEach((c) => add(c.symbol || c.code, `status ${c.code}`));
    (co.lists.combos || []).forEach((x, i) => {
      add(x.symbol, `combination ${i + 1}`);
      if (!codeDef(co, x.status)) out.push(`combination ${i + 1}: unknown status ${x.status}`);
      x.allowances.forEach((k) => { if (!allowDef(co, k)) out.push(`combination ${i + 1}: unknown allowance ${k}`); });
    });
    return out;
  }
  const siteOf = (co, id) => co.lists.sites.find((s) => s.id === id || s.code === id);
  const empById = (data, id) => data.employees.find((e) => e.id === id);

  // ---------------------------------------------------------------- periods
  function period(type, anchor, opts = {}) {
    const [y, m, d] = D.ym(anchor);
    let from, to;
    switch (type) {
      case 'daily': from = to = anchor; break;
      case 'weekly': {
        const ws = opts.weekStart ?? 0;
        from = D.add(anchor, -((D.dow(anchor) - ws + 7) % 7)); to = D.add(from, 6); break;
      }
      case 'monthly': from = iso(y, m, 1); to = iso(y, m, D.lastDay(y, m)); break;
      case 'semi-monthly-1-15':
        if (d <= 15) { from = iso(y, m, 1); to = iso(y, m, 15); } else { from = iso(y, m, 16); to = iso(y, m, D.lastDay(y, m)); }
        break;
      case 'semi-monthly-16-15': {
        // 16th of month M → 15th of month M+1 (inclusive)
        let sy = y, sm = m;
        if (d <= 15) { sm = m - 1; if (sm === 0) { sm = 12; sy = y - 1; } }
        from = iso(sy, sm, 16);
        const ey = sm === 12 ? sy + 1 : sy, em = sm === 12 ? 1 : sm + 1;
        to = iso(ey, em, 15);
        break;
      }
      case 'custom': from = opts.from || anchor; to = opts.to || anchor; if (to < from) [from, to] = [to, from]; break;
      default: throw new Error(`Unknown period type: ${type}`);
    }
    return { type, from, to, days: D.range(from, to) };
  }
  const shiftPeriod = (p, dir, opts) => (p.type === 'custom' ? period('custom', p.from, { from: D.add(p.from, dir * p.days.length), to: D.add(p.to, dir * p.days.length) })
    : period(p.type, dir > 0 ? D.add(p.to, 1) : D.add(p.from, -1), opts));
  function periodForEmployee(co, emp, anchor) {
    const pt = co.lists.periods;
    return period(pt.byType?.[emp.type] || pt.default || 'monthly', anchor, { weekStart: pt.weekStart });
  }

  // ---------------------------------------------------------------- timesheet maths
  function entryCountry(co, entry) {
    if (entry.cty === 'IN' || entry.cty === 'OUT') return entry.cty;
    const s = entry.site && siteOf(co, entry.site);
    if (s && s.country) return s.country === co.homeCountry ? 'IN' : 'OUT';
    return 'IN';
  }
  function bonusEligible(co, emp, entry, b) {
    const def = co.lists.bonusCodes.find((x) => x.code === b);
    if (!def) return { ok: false, reason: 'unknown' };
    if (def.requires?.length && !def.requires.includes(entry.c)) return { ok: false, reason: 'code' };
    if (def.roles?.length && emp && !def.roles.includes(emp.role)) return { ok: false, reason: 'role' };
    if (def.siteKinds?.length) {
      const s = siteOf(co, entry.site || emp?.site);
      if (!s || !def.siteKinds.includes(s.kind)) return { ok: false, reason: 'site' };
    }
    return { ok: true };
  }
  function totals(co, data, empId, days) {
    const emp = empById(data, empId);
    const codes = co.lists.attendanceCodes;
    const out = {
      days: Object.fromEntries(codes.map((c) => [c.code, 0])),
      worked: 0, paid: 0, unpaid: 0, recorded: 0, blank: 0,
      country: {}, bonus: Object.fromEntries(co.lists.bonusCodes.map((b) => [b.code, 0])), bonusAmount: {}, bonusInvalid: [], attendanceRate: null,
      symbols: {}, // counts by company code (e.g. P / AL / the company's combinations) — the FTS summary columns
    };
    for (const c of codes) if (c.trackCountry) out.country[c.code] = { IN: 0, OUT: 0 };
    const row = data.ts[empId] || {};
    for (const d of days) {
      const e = row[d];
      const def = e && codeDef(co, e.c);
      if (!def) { out.blank++; continue; }
      out.days[def.code]++;
      out.recorded++;
      if (def.worked) out.worked++;
      if (def.paid) out.paid++; else out.unpaid++;
      if (def.trackCountry) out.country[def.code][entryCountry(co, e)]++;
      const ok = [];
      for (const b of e.b || []) {
        const el = bonusEligible(co, emp, e, b);
        if (el.ok) { out.bonus[b] = (out.bonus[b] || 0) + 1; ok.push(b); } else out.bonusInvalid.push({ date: d, code: b, reason: el.reason });
      }
      const sym = companyCode(co, { c: e.c, b: ok });
      out.symbols[sym] = (out.symbols[sym] || 0) + 1;
      if (out.bonus.MOVE !== undefined && isMoveDay(co, e) && !(e.b || []).includes('MOVE')) out.bonus.MOVE++;
    }
    for (const b of co.lists.bonusCodes) {
      const n = b.maxPerPeriod ? Math.min(out.bonus[b.code], b.maxPerPeriod) : out.bonus[b.code];
      out.bonusAmount[b.code] = n * (Number(b.rate) || 0);
    }
    // Attendance = worked ÷ (worked + absent). Leave and OFF are excused; blank days are flagged (out.blank), never counted as absence.
    const absent = codes.filter((c) => !c.worked && !c.paid && !c.trackCountry).reduce((a, c) => a + out.days[c.code], 0);
    out.expected = out.worked + absent;
    out.attendanceRate = out.expected > 0 ? out.worked / out.expected : null;
    return out;
  }

  // ---------------------------------------------------------------- POB
  function pob(co, data, date) {
    const r = { date, total: 0, groups: {}, bySite: {}, inCountry: 0, outCountry: 0, leave: {}, onLeave: [] };
    for (const c of co.lists.attendanceCodes) if (c.trackCountry) r.leave[c.code] = { IN: 0, OUT: 0 };
    for (const s of co.lists.sites) { r.groups[s.group || s.kind] ??= 0; r.bySite[s.id] = 0; }
    for (const e of data.employees) {
      if (e.active === false) continue;
      const en = data.ts[e.id]?.[date];
      const def = en && codeDef(co, en.c);
      if ((!def || !def.pob) && leaveOn(data, e.id, date)) r.onLeave.push(e.id); // approved leave (not counted on board)
      if (!def) continue;
      if (def.pob) {
        const s = siteOf(co, en.site || e.site);
        r.total++;
        if (s) {
          r.bySite[s.id] = (r.bySite[s.id] || 0) + 1;
          const g = s.group || s.kind;
          r.groups[g] = (r.groups[g] || 0) + 1;
          if (s.country === co.homeCountry) r.inCountry++; else r.outCountry++;
        } else r.inCountry++;
      }
      if (def.trackCountry) r.leave[def.code][entryCountry(co, en)]++;
    }
    return r;
  }
  function pobRange(co, data, days) {
    const series = days.map((d) => pob(co, data, d));
    let peak = 0, peakDate = null;
    for (const s of series) if (s.total > peak) { peak = s.total; peakDate = s.date; }
    return { series, peak, peakDate, avg: series.length ? sum(series, (s) => s.total) / series.length : 0 };
  }

  // ---------------------------------------------------------------- KPIs / WBS
  function wbsCode(pattern, ctx) {
    return pattern.replace(/\{(CLIENT|CONTRACT|SITE|SEQ)(?::(0+))?\}/g, (_, k, z) => {
      const v = ctx[k.toLowerCase()] ?? '';
      return k === 'SEQ' && z ? String(v).padStart(z.length, '0') : String(v);
    });
  }
  function nextWbs(co, data, { client, contract, site }) {
    const cl = co.lists.clients.find((c) => c.code === client || c.id === client);
    const ct = cl?.contracts?.find((c) => c.id === contract || c.code === contract);
    const st = siteOf(co, site);
    const base = { client: cl?.code || 'X', contract: ct?.code || 'C00', site: st?.code || 'SITE' };
    for (let seq = 1; seq < 10000; seq++) {
      const code = wbsCode(co.wbsPattern, { ...base, seq });
      if (!data.jobs.some((j) => j.wbs === code)) return code;
    }
    return uid('WBS');
  }
  const jobInRange = (j, days) => { const a = days[0], b = days[days.length - 1]; return (j.start || '') <= b && (j.end || j.start || '9999') >= a; };
  // ---------------------------------------------------------------- Field-Time-Sheet features (step 2)
  /** Rigs registry: WBS number → site/rig (a site may list several WBS separated by commas/spaces). */
  function siteByWbs(co, wbs) {
    const w = String(wbs ?? '').split(/[\s,;/+]+/).map((x) => x.trim()).filter(Boolean)[0] || '';
    if (!w) return null;
    return co.lists.sites.find((x) => String(x.wbs || '').split(/[\s,;]+/).filter(Boolean).includes(w)) || null;
  }
  const compact = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== ''));
  /** FTS date-range entry: one ts/bulk item per day. `code` is a company code (e.g. P or a combination); `entry` may be given instead. */
  function rangeItems(co, { emp, from, to, code, entry, wbs, site, size, revenue, note }) {
    if (!D.valid(from) || !D.valid(to || from) || (to || from) < from) throw new Error('bad date range');
    const parsed = entry ? { c: entry.c, b: normAllow(entry.b) } : parseCompanyCode(co, code);
    if (!parsed) throw new Error(`unknown code ${code}`);
    const e = compact({ c: parsed.c, b: parsed.b, cty: entry?.cty, wbs: wbs ? String(wbs).trim() : '', site: site || siteByWbs(co, wbs)?.id, size, revenue: revenue === '' || revenue == null ? '' : Number(revenue), note });
    if (!e.b) e.b = [];
    return D.range(from, to || from).map((date) => ({ emp, date, entry: { ...e, b: [...e.b] } }));
  }
  /** All-time range: earliest timesheet day or job start → today (or the latest record). */
  function allTimeDays(data, today) {
    let min = null, max = today;
    for (const row of Object.values(data.ts || {})) for (const d of Object.keys(row)) { if (!min || d < min) min = d; if (d > max) max = d; }
    for (const j of data.jobs || []) { const d = (j.start || j.schedule || '').slice(0, 10); if (D.valid(d) && (!min || d < min)) min = d; }
    return D.range(min || today, max);
  }
  /** FTS matrix brush "cycle": blank → each company code in order → blank. */
  function cycleCode(co, cur) {
    const order = ['', ...symbolColumns(co)];
    const i = order.indexOf(cur || '');
    return i < 0 ? '' : order[(i + 1) % order.length];
  }
  /** FTS "push job to timesheet": the job code for every crew member on the job date. */
  function jobPushItems(co, job, data) {
    const date = String(job.schedule || job.start || '').slice(0, 10);
    const parsed = parseCompanyCode(co, job.jobCode || 'P');
    if (!D.valid(date) || !parsed) return [];
    const entry = compact({ c: parsed.c, wbs: job.wbs, site: job.site, size: (job.sizes || [])[0] });
    return (job.crew || []).map((c) => {
      // already worked another WBS that day → keep both (a move day); the first rig keeps the site
      const prev = data?.ts?.[c.emp]?.[date];
      const both = prev && codeDef(co, prev.c)?.worked ? wbsList(`${prev.wbs || ''}, ${job.wbs || ''}`) : [];
      const e = both.length >= 2 ? { ...entry, wbs: both.join(', '), site: prev.site || entry.site } : entry;
      return { emp: c.emp, date, entry: { ...e, b: [...parsed.b] } };
    });
  }
  /** FTS analytics: jobs by size and by client (jobs + WBS worked in the timesheet), crew activity by selected codes. */
  function analytics(co, data, days, { codes = [], emps = data.employees } = {}) {
    const from = days[0], to = days[days.length - 1];
    const inRange = (d) => d && d >= from && d <= to;
    const recs = [];
    const jobWbs = new Set();
    for (const j of data.jobs || []) {
      const d = String(j.start || j.schedule || '').slice(0, 10);
      if (!inRange(d) || j.status === 'Cancelled') continue;
      if (j.wbs) jobWbs.add(String(j.wbs));
      recs.push({ wbs: j.wbs, client: j.client || siteOf(co, j.site)?.client || 'UNSPECIFIED', size: (j.sizes || [])[0] || '', crew: (j.crew || []).length, revenue: Number(j.revenue) || 0 });
    }
    const byWbs = new Map();
    for (const [emp, row] of Object.entries(data.ts || {})) for (const [d, e] of Object.entries(row)) {
      if (!inRange(d) || !e?.wbs || jobWbs.has(String(e.wbs))) continue;
      const g = byWbs.get(e.wbs) || { wbs: e.wbs, crew: new Set(), size: '', revenue: 0, client: '' };
      g.crew.add(emp); g.size ||= e.size || ''; g.revenue += Number(e.revenue) || 0;
      g.client ||= siteByWbs(co, e.wbs)?.client || siteOf(co, e.site)?.client || '';
      byWbs.set(e.wbs, g);
    }
    for (const g of byWbs.values()) recs.push({ wbs: g.wbs, client: g.client || 'UNSPECIFIED', size: g.size, crew: g.crew.size, revenue: g.revenue });
    const bucket = (key) => {
      const m = new Map();
      for (const r of recs) { const k = key(r) || 'Unspecified'; const b = m.get(k) || { label: k, jobs: 0, crew: 0, revenue: 0 }; b.jobs++; b.crew += r.crew; b.revenue += r.revenue; m.set(k, b); }
      return [...m.values()].sort((a, b) => b.jobs - a.jobs || b.revenue - a.revenue);
    };
    const crew = emps.filter((e) => e.active !== false).map((e) => {
      const tt = totals(co, data, e.id, days);
      return { emp: e, counts: tt.symbols, selected: codes.reduce((a, c) => a + (tt.symbols[c] || 0), 0), workDays: tt.worked };
    });
    return { bySize: bucket((r) => r.size), byClient: bucket((r) => r.client), crew, records: recs };
  }
  /** FTS search: ID, name, position, role, type, department, area, rotation — or a WBS / size worked in the period. */
  function matchesSearch(co, data, e, q, days) {
    const s = String(q || '').trim().toLowerCase();
    if (!s) return true;
    if ([e.empNo, e.name?.en, e.name?.ar, e.position, e.role, e.type, e.department, e.area, e.rotation].some((x) => String(x || '').toLowerCase().includes(s))) return true;
    const row = data.ts[e.id] || {};
    return (days || Object.keys(row)).some((d) => { const en = row[d]; return en && [en.wbs, en.size].some((x) => String(x || '').toLowerCase().includes(s)); });
  }

  // ---------------------------------------------------------------- Step 4: fleet, crew status, move days, TBM, daily report
  /** WBS numbers in one cell: "2346, 2356" → ['2346','2356'] (a crew member moved between rigs that day). */
  const wbsList = (v) => [...new Set(String(v ?? '').split(/[\s,;/+]+/).map((x) => x.trim()).filter(Boolean))];
  const isMoveDay = (co, en) => !!en && codeDef(co, en.c)?.worked && wbsList(en.wbs).length >= 2;
  const FLEET_FLAGS = ['OVERDUE', 'DUE_SOON', 'ON_TRACK', 'WORKING', 'NA'];
  const FLEET_TIMING = ['STARTING_TODAY', 'WORKING_TODAY', 'REQUESTED', 'NOT_REPORTED'];
  /** Employees working at a site on a date (by site or by one of the site's WBS numbers). */
  function crewAt(co, data, site, date) {
    const wbs = wbsList(site.wbs);
    return data.employees.filter((e) => {
      if (e.active === false) return false;
      const en = data.ts[e.id]?.[date];
      if (!en || !codeDef(co, en.c)?.worked) return false;
      return en.site === site.id || wbsList(en.wbs).some((w) => wbs.includes(w));
    });
  }
  /** CD Rig Fleet: per rig — field area, activity, current/next size, target date, flag and timing, crew today. */
  function fleetRows(co, data, today, { dueSoonDays = 3 } = {}) {
    const fleet = data.fleet || {};
    return co.lists.sites.filter((s) => s.kind === 'Rig' || fleet[s.id]).map((site) => {
      const rec = fleet[site.id] || {};
      const crew = crewAt(co, data, site, today);
      const days = D.valid(rec.target || '') ? D.diff(today, rec.target) : null;
      const flag = days !== null ? (days < 0 ? 'OVERDUE' : days <= dueSoonDays ? 'DUE_SOON' : 'ON_TRACK') : crew.length || (rec.size && rec.started) ? 'WORKING' : 'NA';
      const timing = rec.started === today ? 'STARTING_TODAY' : crew.length ? 'WORKING_TODAY' : rec.target || rec.nextSize ? 'REQUESTED' : 'NOT_REPORTED';
      return { site, rec, crew, days, flag, timing };
    });
  }
  /** Rigs by current and next size. */
  function fleetSizes(rows) {
    const m = new Map();
    for (const r of rows) {
      if (r.rec.size) { const x = m.get(r.rec.size) || { size: r.rec.size, current: 0, next: 0 }; x.current++; m.set(r.rec.size, x); }
      if (r.rec.nextSize) { const x = m.get(r.rec.nextSize) || { size: r.rec.nextSize, current: 0, next: 0 }; x.next++; m.set(r.rec.nextSize, x); }
    }
    return [...m.values()].sort((a, b) => b.current + b.next - (a.current + a.next));
  }
  /** Completed jobs with durations; KPIs. */
  function jobHistory(co, data) {
    const rows = data.jobs.filter((j) => j.status === 'Completed' && D.valid(String(j.start || '').slice(0, 10))).map((j) => {
      const start = String(j.start).slice(0, 10), end = D.valid(String(j.end || '').slice(0, 10)) ? String(j.end).slice(0, 10) : start;
      const days = Math.max(1, D.diff(start, end) + 1);
      return { job: j, start, end, days, crewDays: days * (j.crew || []).length };
    }).sort((a, b) => b.end.localeCompare(a.end));
    const n = rows.length;
    return { rows, count: n, avgDays: n ? rows.reduce((a, r) => a + r.days, 0) / n : 0, crewDays: rows.reduce((a, r) => a + r.crewDays, 0), revenue: rows.reduce((a, r) => a + (Number(r.job.revenue) || 0), 0) };
  }
  const CREW_STATUSES = ['READY', 'ONRIG', 'WORKSHOP', 'VACATION', 'SICK'];
  /** CD crew board: derived from today's entry; a manager can override (until a date). */
  function crewStatusOf(co, data, emp, today) {
    const ov = data.crewStatus?.[emp.id];
    if (ov?.status && (!ov.until || ov.until >= today)) return { status: ov.status, manual: true, note: ov.note || '', until: ov.until || '' };
    const en = data.ts[emp.id]?.[today];
    const def = en && codeDef(co, en.c);
    const lv = (!def || !def.worked) && leaveOn(data, emp.id, today);
    if (lv) return { status: leaveTypeOf(co, lv.type).code === 'SL' ? 'SICK' : 'VACATION', manual: false, leave: lv.id, until: lv.to };
    if (!def) return { status: 'READY', manual: false };
    if (def.family === 'leave' && def.code === 'SL') return { status: 'SICK', manual: false };
    if (def.trackCountry) return { status: 'VACATION', manual: false };
    if (!def.worked) return { status: 'READY', manual: false };
    const site = siteOf(co, en.site) || siteByWbs(co, wbsList(en.wbs)[0]) || siteOf(co, emp.site);
    return { status: site?.kind === 'Rig' ? 'ONRIG' : 'WORKSHOP', manual: false, site: site?.id };
  }
  function crewCounts(co, data, today, emps = data.employees.filter((e) => e.active !== false && e.role !== 'Office')) {
    const out = Object.fromEntries(CREW_STATUSES.map((s) => [s, 0]));
    for (const e of emps) out[crewStatusOf(co, data, e, today).status]++;
    return out;
  }
  /** Move days (2+ WBS on one worked day) in a range. */
  function moveDays(co, data, empId, days) { const row = data.ts[empId] || {}; return days.filter((d) => isMoveDay(co, row[d])); }
  const DEFAULT_TBM = [
    { id: 'tbm_pinch', topic: { en: 'Pinch points & hand safety', ar: 'نقاط الانحشار وسلامة اليدين' }, hazards: { en: 'Tong jaws, slips, elevators, pipe handling', ar: 'فكوك المفتاح، الأسافين، الرافعات، مناولة الأنابيب' }, controls: { en: 'Hands-free tools, gloves, stop-work authority, clear communication', ar: 'أدوات دون استخدام اليد، قفازات، صلاحية إيقاف العمل، تواصل واضح' } },
    { id: 'tbm_height', topic: { en: 'Working at height (stabbing board)', ar: 'العمل على ارتفاع (منصة التلقيم)' }, hazards: { en: 'Falls, dropped objects', ar: 'السقوط، سقوط الأجسام' }, controls: { en: 'Full harness, 100% tie-off, tool lanyards, exclusion zone below', ar: 'حزام كامل، ربط دائم، حبال للأدوات، منطقة محظورة أسفل' } },
    { id: 'tbm_lift', topic: { en: 'Lifting operations & tag lines', ar: 'عمليات الرفع وحبال التوجيه' }, hazards: { en: 'Suspended loads, swinging pipe', ar: 'أحمال معلقة، تأرجح الأنابيب' }, controls: { en: 'Certified slings, tag lines, banksman, never under the load', ar: 'حمالات معتمدة، حبال توجيه، مُوجه رفع، عدم الوقوف تحت الحمل' } },
    { id: 'tbm_pressure', topic: { en: 'Hydraulic power & pressure', ar: 'الطاقة الهيدروليكية والضغط' }, hazards: { en: 'Hose failure, stored energy', ar: 'انفجار الخراطيم، الطاقة المخزنة' }, controls: { en: 'Inspect hoses and whip checks, isolate before work, keep clear', ar: 'فحص الخراطيم وكوابح الارتداد، العزل قبل العمل، الابتعاد' } },
    { id: 'tbm_house', topic: { en: 'Housekeeping, slips & trips', ar: 'النظافة والانزلاق والتعثر' }, hazards: { en: 'Pipe dope, mud, cables on the floor', ar: 'شحم الأنابيب، الطين، الكابلات على الأرض' }, controls: { en: 'Clean as you go, route cables, proper footwear', ar: 'التنظيف أولًا بأول، ترتيب الكابلات، أحذية مناسبة' } },
  ];
  /** Daily / executive report as text (WhatsApp, copy, print). */
  function dailyReport(co, data, today, lang = 'en') {
    const tl = (k, v) => t(lang, k, v);
    const p = pob(co, data, today);
    const cc = crewCounts(co, data, today);
    const fr = fleetRows(co, data, today);
    const jobsToday = data.jobs.filter((j) => String(j.schedule || j.start || '').slice(0, 10) === today);
    const moves = data.employees.filter((e) => isMoveDay(co, data.ts[e.id]?.[today]));
    const tbms = data.jobs.flatMap((j) => (j.tbm || []).filter((x) => x.date === today).map((x) => ({ j, x })));
    const attn = fr.filter((r) => ['OVERDUE', 'DUE_SOON'].includes(r.flag));
    const leave = data.employees.filter((e) => ['VACATION', 'SICK'].includes(crewStatusOf(co, data, e, today).status));
    const nm = (e) => `${L(e.name, lang)} (${iso2(e.empNo)})`;
    const field = fieldReportLines(co, data, today, lang);
    return [
      `🏢 ${L(co.name, lang)}`, `*${tl('rep.title')}* · ${iso2(today)}`, '',
      `👷 ${tl('rep.pob')}: ${p.total} · ${tl('k.inCountry')} ${p.inCountry} · ${tl('k.outCountry')} ${p.outCountry}`,
      `🧭 ${CREW_STATUSES.map((s) => `${tl(`cs.${s}`)} ${cc[s]}`).join(' · ')}`, '',
      `🛢 *${tl('rep.fleet')}*`,
      ...fr.map((r) => `• ${L(r.site.name, lang)}${r.rec.area ? ` [${r.rec.area}]` : ''}: ${tl(`fl.${r.flag}`)} · ${tl(`ft.${r.timing}`)}${r.rec.size ? ` · ${iso2(r.rec.size)}` : ''}${r.rec.nextSize ? ` → ${iso2(r.rec.nextSize)}` : ''}${r.days !== null ? ` · ${r.days < 0 ? tl('rep.late', { n: -r.days }) : tl('rep.days', { n: r.days })}` : ''} · 👷 ${r.crew.length}`),
      ...(attn.length ? ['', `⚠ *${tl('rep.attention')}*`, ...attn.map((r) => `• ${L(r.site.name, lang)}: ${tl(`fl.${r.flag}`)} (${iso2(r.rec.target)})`)] : []),
      ...(jobsToday.length ? ['', `🛠 *${tl('rep.jobs')}*`, ...jobsToday.map((j) => `• WBS ${iso2(j.wbs)} · ${(siteOf(co, j.site) && L(siteOf(co, j.site).name, lang)) || '—'}${(j.sizes || []).length ? ` · ${j.sizes.map(iso2).join(', ')}` : ''} · 👷 ${(j.crew || []).length}`)] : []),
      ...(moves.length ? ['', `⇄ *${tl('rep.moves')}*`, ...moves.map((e) => `• ${nm(e)}: ${wbsList(data.ts[e.id][today].wbs).map(iso2).join(' → ')}`)] : []),
      ...(tbms.length ? ['', `🦺 *${tl('rep.tbm')}*`, ...tbms.map(({ j, x }) => `• WBS ${iso2(j.wbs)}: ${x.topic} (${(x.attendees || []).length})`)] : []),
      ...(leave.length ? ['', `🏖 *${tl('rep.leave')}*`, ...leave.map((e) => `• ${nm(e)} — ${tl(`cs.${crewStatusOf(co, data, e, today).status}`)}`)] : []),
      ...(field.length ? ['', `📲 *${tl('rep.field')}*`, ...field] : []),
      ...(pendingPeriods(data).length ? ['', `📝 *${tl('rep.tper', { n: pendingPeriods(data).length })}*`, ...pendingPeriods(data).map((r) => `• ${(() => { const e = empById(data, r.emp); return e ? nm(e) : r.emp; })()} · ${iso2(r.from)} → ${iso2(r.to)}`)] : []),
    ].join('\n');
  }
  const fmtMin = (lang, n) => t(lang, 'fu.min', { h: Math.floor(n / 60), m: n % 60 });
  /** One line per field update kind and job for the last 24 h (yesterday and today): progress summed, delays summed per reason. */
  function fieldReportLines(co, data, today, lang = 'en') {
    const tl = (k, v) => t(lang, k, v);
    const ups = (data.jobUpdates || []).filter((u) => u.date >= D.add(today, -1) && u.date <= today).sort((a, b) => String(a.at).localeCompare(String(b.at)));
    const who = (id) => { const e = (data.employees || []).find((x) => x.id === id); return e ? L(e.name, lang) : id; };
    const out = [], ref = (u) => `WBS ${iso2(u.wbs || u.jobId)}`;
    const groups = new Map();
    for (const u of ups.filter((x) => x.kind === 'progress')) { // latest phase, latest count per person
      const g = groups.get(u.jobId) || { u, emps: new Map(), phase: '' };
      if (Number.isInteger(u.joints)) g.emps.set(u.emp, u.joints);
      if (u.phase) g.phase = u.phase;
      groups.set(u.jobId, g);
    }
    for (const { u, emps, phase } of groups.values()) out.push(`📈 ${ref(u)}: ${[phase ? tl(`fu.ph.${phase}`) : '', emps.size ? tl('fu.joints', { n: [...emps.values()].reduce((a, b) => a + b, 0) }) : ''].filter(Boolean).join(' · ')}`);
    for (const u of ups.filter((x) => x.kind === 'start' || x.kind === 'finish')) out.push(`${u.kind === 'start' ? '▶' : '■'} ${ref(u)}: ${tl(`fu.k.${u.kind}`)} · ${who(u.emp)} · ${String(u.at).slice(11, 16)}`);
    const delays = new Map();
    for (const u of ups.filter((x) => x.kind === 'delay')) { const k = `${u.jobId}|${u.reason}`; const g = delays.get(k) || { u, min: 0 }; g.min += u.minutes; delays.set(k, g); }
    for (const { u, min } of delays.values()) out.push(`⏳ ${ref(u)}: ${tl(`fu.dr.${u.reason}`)} · ${fmtMin(lang, min)}`);
    for (const u of ups.filter((x) => x.kind === 'hse')) out.push(`🦺 ${ref(u)}: ${tl(`fu.ht.${u.type}`)} · ${who(u.emp)} · ${String(u.at).slice(11, 16)}`);
    for (const u of ups.filter((x) => x.kind === 'help')) out.push(`🙋 ${ref(u)}: ${tl(`fu.need.${u.need}`)} — ${tl(`fu.it.${u.item}`)} · ${who(u.emp)} · ${tl(u.status === 'Done' ? 'fu.done' : 'fu.open')}`);
    return out;
  }
  /** Excel date serial, dd/mm/yyyy or ISO → YYYY-MM-DD ('' if not a date). */
  function toIsoDate(v) {
    if (typeof v === 'number' && v > 20000 && v < 80000) return D.add('1899-12-30', Math.floor(v));
    const s = String(v ?? '').trim();
    if (D.valid(s.slice(0, 10))) return s.slice(0, 10);
    const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
    if (m) { const iso = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; return D.valid(iso) ? iso : ''; }
    return '';
  }
  /** Vacation schedule (Employee ID, From, To, [Type], [Country]) → leave entries per day. */
  function importVacation(co, data, rows) {
    const table = tableFromSheet(rows);
    const [header = [], ...body] = table;
    const find = (names) => header.findIndex((h) => names.includes(norm(h)));
    const c = { emp: find(HEADER_ALIASES.empNo), from: find(['from', 'start', 'start date', 'from date', 'leave start', 'من', 'من تاريخ', 'بداية']), to: find(['to', 'end', 'end date', 'to date', 'leave end', 'return', 'إلى', 'الى', 'إلى تاريخ', 'نهاية']),
      type: find(['type', 'leave type', 'code', 'نوع الإجازة', 'النوع', 'الرمز']), cty: find(HEADER_ALIASES.country) };
    const pv = { entries: [], errors: [], people: 0 };
    if (c.emp < 0 || c.from < 0) { pv.errors.push({ row: 1, reason: 'needs Employee ID and From columns' }); return pv; }
    const byNo = new Map(data.employees.map((e) => [String(e.empNo), e]));
    const seen = new Set();
    body.forEach((r, i) => {
      const emp = byNo.get(String(r[c.emp] ?? '').trim());
      if (!emp) return pv.errors.push({ row: i + 2, reason: `unknown employee ${r[c.emp]}` });
      const from = toIsoDate(r[c.from]), to = c.to >= 0 ? toIsoDate(r[c.to]) || from : from;
      if (!from || to < from) return pv.errors.push({ row: i + 2, reason: `bad dates ${r[c.from]} → ${c.to >= 0 ? r[c.to] : ''}` });
      if (D.diff(from, to) > 366) return pv.errors.push({ row: i + 2, reason: 'longer than a year' });
      const raw = c.type >= 0 ? String(r[c.type] ?? '').trim() : '';
      const parsed = raw ? parseCompanyCode(co, raw) : { c: 'AL', b: [] };
      if (!parsed || codeDef(co, parsed.c)?.worked) return pv.errors.push({ row: i + 2, reason: `not a leave code ${raw}` });
      const cty = c.cty >= 0 ? String(r[c.cty] ?? '').trim().toUpperCase() : '';
      for (const date of D.range(from, to)) {
        const entry = { c: parsed.c, b: [] };
        if (['IN', 'OUT'].includes(cty) && codeDef(co, parsed.c)?.trackCountry) entry.cty = cty;
        pv.entries.push({ emp: emp.id, date, entry });
      }
      seen.add(emp.id);
    });
    pv.people = seen.size;
    return pv;
  }

  // ---------------------------------------------------------------- Step 6: smart ops — alerts, crew planning, smart fill-in, AI context
  const SMART_DEFAULTS = { dueSoonDays: 3, lookbackDays: 7, rotationDays: 28, rotationWarnDays: 3, minRestDays: 7, fairWindowDays: 60, certWarnDays: 30, maintWarnDays: 7, shiftHours: 12 };
  function smartCfg(co) {
    const s = { ...SMART_DEFAULTS };
    for (const k of Object.keys(s)) { const v = Number(co.smart?.[k]); if (Number.isFinite(v) && v >= 0) s[k] = v; }
    return s;
  }
  /** Days on duty from a rotation like "28/28", "21x7", "4w/2w", "2m/1m". Ambiguous numbers ("2/1", "11/1") → null (use the company default). */
  function rotationOnDays(rot) {
    const m = /^\s*(\d+(?:\.\d+)?)\s*([dwm])?\s*[/x×:-]\s*(\d+(?:\.\d+)?)\s*([dwm])?\s*$/i.exec(String(rot ?? ''));
    if (!m) return null;
    const unit = (m[2] || m[4] || '').toLowerCase();
    const n = Number(m[1]);
    if (unit === 'w') return Math.round(n * 7);
    if (unit === 'm') return Math.round(n * 30);
    if (unit === 'd' || (n >= 7 && Number(m[3]) >= 7)) return Math.round(n); // 28/28, 21/7, 14/14
    return null;
  }
  const isWorked = (co, en) => !!en && !!codeDef(co, en.c)?.worked;
  /** Consecutive worked days ending on `date` (0 if not worked that day). */
  function workStreak(co, data, empId, date, max = 400) {
    const row = data.ts[empId] || {};
    let n = 0, d = date;
    while (n < max && isWorked(co, row[d])) { n++; d = D.add(d, -1); }
    return n;
  }
  /** Last worked day on or before `date` ('' if none in the last `max` days). */
  function lastWorked(co, data, empId, date, max = 366) {
    const row = data.ts[empId] || {};
    for (let i = 0, d = date; i <= max; i++, d = D.add(d, -1)) if (isWorked(co, row[d])) return d;
    return '';
  }
  const fieldStaff = (data) => data.employees.filter((e) => e.active !== false && e.role !== 'Office');
  /** Is the employee on an open job's crew on this date (scheduled jobs and planned jobs with dates)? */
  function bookedOn(data, empId, date) {
    return data.jobs.find((j) => !['Completed', 'Cancelled'].includes(j.status) && (j.crew || []).some((c) => (c.emp || c) === empId) && (() => {
      const s = String(j.schedule || j.start || '').slice(0, 10), e = String(j.end || '').slice(0, 10) || s;
      return s && date >= s && date <= e;
    })()) || null;
  }
  /**
   * Alerts: rigs due / overdue, missing timesheet days, crew coming off rotation.
   * Each alert: { id, kind, level ('bad' | 'warn'), key, vars, site?, emp?, dates? } — text with alertText().
   */
  function alerts(co, data, today) {
    const cfg = smartCfg(co), out = [];
    for (const r of fleetRows(co, data, today, { dueSoonDays: cfg.dueSoonDays })) {
      if (r.flag === 'OVERDUE') out.push({ id: `fleet:${r.site.id}`, kind: 'fleet', level: 'bad', key: 'al.overdue', vars: { rig: r.site.name, n: -r.days, date: r.rec.target }, site: r.site.id });
      else if (r.flag === 'DUE_SOON') out.push({ id: `fleet:${r.site.id}`, kind: 'fleet', level: 'warn', key: r.days === 0 ? 'al.dueToday' : 'al.dueSoon', vars: { rig: r.site.name, n: r.days, date: r.rec.target }, site: r.site.id });
    }
    const days = [];
    for (let i = cfg.lookbackDays; i >= 1; i--) days.push(D.add(today, -i));
    for (const e of data.employees.filter((x) => x.active !== false)) {
      const row = data.ts[e.id] || {};
      const first = Object.keys(row).sort()[0];
      const miss = days.filter((d) => !row[d] && (!first || d >= first));
      if (miss.length) out.push({ id: `missing:${e.id}`, kind: 'missing', level: miss.length >= 3 ? 'bad' : 'warn', key: 'al.missing', vars: { name: e.name, emp: e.empNo, n: miss.length, from: miss[0], to: miss[miss.length - 1] }, emp: e.id, dates: miss });
    }
    for (const e of fieldStaff(data)) {
      const streak = workStreak(co, data, e.id, today);
      if (!streak) continue;
      const on = rotationOnDays(e.rotation) || cfg.rotationDays;
      const left = on - streak;
      if (left <= cfg.rotationWarnDays) out.push({ id: `rotation:${e.id}`, kind: 'rotation', level: left < 0 ? 'bad' : 'warn', key: left < 0 ? 'al.rotOver' : 'al.rotDue', vars: { name: e.name, emp: e.empNo, n: streak, on, left: Math.max(0, left), date: D.add(today, Math.max(0, left)) }, emp: e.id });
    }
    for (const a of (data.assets || []).filter((x) => x.status !== 'Retired')) {
      for (const c of currentCerts(data, a.id)) {
        const s = certState(c, today, cfg.certWarnDays);
        if (s !== 'ok') out.push({ id: `cert:${c.id}`, kind: 'cert', level: s === 'expired' ? 'bad' : 'warn', key: s === 'expired' ? 'al.certExpired' : 'al.certSoon', vars: { asset: a.assetNo, kind: c.kind, date: c.expires, n: Math.abs(D.diff(today, c.expires)) }, asset: a.id });
      }
    }
    for (const r of maintSchedule(co, data, today)) {
      if (r.flag === 'OVERDUE' || r.flag === 'DUE_SOON') out.push({ id: `maint:${r.asset.id}`, kind: 'maint', level: r.flag === 'OVERDUE' ? 'bad' : 'warn', key: r.flag === 'OVERDUE' ? 'al.maintOver' : 'al.maintDue', vars: { asset: r.asset.assetNo, date: r.due, n: Math.abs(r.days) }, asset: r.asset.id });
    }
    // crew certificates: expired, or expiring within 60 / 30 / 7 days
    for (const e of data.employees.filter((x) => x.active !== false)) {
      for (const c of crewCertsOf(data, e.id)) {
        const s = ccertState(c, today);
        if (s === 'ok' || s === 'none') continue;
        out.push({ id: `ccert:${c.id}`, kind: 'ccert', level: s === 'expired' || s === 'd7' ? 'bad' : s === 'd30' ? 'warn' : 'info', key: s === 'expired' ? 'al.ccertExpired' : 'al.ccertSoon', vars: { name: e.name, emp: e.empNo, kind: c.kind, date: c.expires, n: Math.abs(D.diff(today, c.expires)) }, emp: e.id });
      }
    }
    // leave: requests waiting for a decision; approved / pending leave that clashes with an open job
    for (const l of (data.leaves || []).filter((x) => ['Pending', 'Approved'].includes(x.status) && x.to >= today)) {
      const e = empById(data, l.emp);
      if (!e) continue;
      if (l.status === 'Pending') out.push({ id: `leave:${l.id}`, kind: 'leave', level: 'warn', key: 'al.leavePending', vars: { name: e.name, emp: e.empNo, from: l.from, to: l.to, n: leaveDays(l) }, emp: e.id, leave: l.id });
      for (const j of leaveClashes(co, data, l)) out.push({ id: `leaveclash:${l.id}:${j.id}`, kind: 'leave', level: 'bad', key: 'al.leaveClash', vars: { name: e.name, emp: e.empNo, from: l.from, to: l.to, wbs: j.wbs }, emp: e.id, leave: l.id, job: j.id });
    }
    // timesheet periods sent and waiting for a decision
    for (const r of pendingPeriods(data)) {
      const e = empById(data, r.emp);
      if (e) out.push({ id: `tper:${r.id}`, kind: 'tper', level: 'warn', key: 'al.tper', vars: { name: e.name, emp: e.empNo, from: r.from, to: r.to }, emp: e.id, tper: r.id });
    }
    // HSE: corrective actions past their due date; serious reports nobody has reviewed yet
    for (const x of hseOpenActions(data, today).filter((y) => y.overdue)) out.push({ id: `hse:${x.r.id}:${x.a.id}`, kind: 'hse', level: 'bad', key: 'al.hseOverdue', vars: { ref: hsrRef(x.r), text: x.a.text, date: x.a.due, n: -x.days }, hsr: x.r.id });
    for (const r of (data.hseReports || []).filter((y) => (y.status || 'Open') === 'Open' && (y.type === 'incident' || ['high', 'critical'].includes(y.severity)))) out.push({ id: `hseopen:${r.id}`, kind: 'hse', level: 'warn', key: 'al.hseOpen', vars: { ref: hsrRef(r), date: hsrDate(r) }, hsr: r.id });
    out.push(...erpAlerts(co, data, today)); // invoices, contracts, CRM follow-ups
    const rank = { bad: 0, warn: 1, info: 2 }, kinds = { fleet: 0, rotation: 1, missing: 2, cert: 3, maint: 4, ccert: 5, leave: 6, invoice: 7, contract: 8, crm: 9, tper: 10, hse: 11 };
    return out.sort((a, b) => rank[a.level] - rank[b.level] || kinds[a.kind] - kinds[b.kind] || String(a.id).localeCompare(String(b.id)));
  }
  function alertText(a, lang = 'en') {
    const v = Object.fromEntries(Object.entries(a.vars).map(([k, x]) => [k, x && typeof x === 'object' ? L(x, lang) : x]));
    return t(lang, a.key, v);
  }
  /**
   * Crew planning: rank ready field staff for a rig on a date — rested first, fair share of field days, then site / size experience.
   * Returns [{ emp, score, rest, field, siteDays, sizeDays, reasons: [{ key, vars }] }] (best first); `picks` = suggested crew of size n.
   */
  function suggestCrew(co, data, { site = '', date, size = '', n = 3, exclude = [], skills = [] } = {}) {
    const cfg = smartCfg(co);
    const win = [];
    for (let i = 1; i <= cfg.fairWindowDays; i++) win.push(D.add(date, -i));
    const siteRec = siteOf(co, site);
    const siteWbs = wbsList(siteRec?.wbs);
    const rigCrew = siteRec?.kind === 'Rig' && fieldStaff(data).some((e) => e.role === 'Field');
    const staff = fieldStaff(data).filter((e) => !exclude.includes(e.id) && (!rigCrew || e.role === 'Field'));
    const fieldCount = new Map(staff.map((e) => [e.id, win.filter((d) => isWorked(co, data.ts[e.id]?.[d])).length]));
    const avg = staff.length ? [...fieldCount.values()].reduce((a, b) => a + b, 0) / staff.length : 0;
    const rows = [];
    for (const e of staff) {
      const st = crewStatusOf(co, data, e, date);
      if (st.status !== 'READY') continue;
      if (bookedOn(data, e.id, date)) continue;
      const row = data.ts[e.id] || {};
      let lw = lastWorked(co, data, e.id, D.add(date, -1));
      for (const j of data.jobs) { // booked on a job that ends before this date counts as worked until its end
        if (['Cancelled'].includes(j.status) || !(j.crew || []).some((c) => (c.emp || c) === e.id)) continue;
        const end = String(j.end || '').slice(0, 10);
        if (D.valid(end) && end < date && end > lw) lw = end;
      }
      const rest = lw ? D.diff(lw, date) - 1 : cfg.fairWindowDays;
      const field = fieldCount.get(e.id);
      let siteDays = 0, sizeDays = 0;
      for (const en of Object.values(row)) {
        if (!isWorked(co, en)) continue;
        if (site && (en.site === site || wbsList(en.wbs).some((w) => siteWbs.includes(w)))) siteDays++;
        if (size && en.size === size) sizeDays++;
      }
      for (const j of data.jobs) {
        if (!(j.crew || []).some((c) => (c.emp || c) === e.id)) continue;
        if (site && j.site === site) siteDays++;
        if (size && (j.sizes || []).includes(size)) sizeDays++;
      }
      const shortRest = lw && rest < cfg.minRestDays;
      const iss = crewIssues(co, data, e.id, date).filter((x) => x.kind === 'ccert-expired');
      const has = skillsMatch(e, skills); // the rig's needed skills this person has, best level first
      const skillPts = has.reduce((t, s) => t + 3 * (LEVEL_POINTS[s.level] || 1), 0);
      const score = Math.min(rest, 30) + (avg - field) * 0.5 + Math.min(siteDays, 10) * 0.6 + Math.min(sizeDays, 10) * 0.6 - (shortRest ? 15 : 0) + skillPts - iss.length * 10;
      const reasons = [{ key: lw ? 'cp.rest' : 'cp.restNone', vars: { n: rest } }, { key: 'cp.field', vars: { n: field, days: cfg.fairWindowDays } }];
      if (siteDays) reasons.push({ key: 'cp.site', vars: { n: siteDays } });
      if (sizeDays) reasons.push({ key: 'cp.size', vars: { n: sizeDays, size } });
      for (const s of has) reasons.push({ key: 'cp.skill', vars: { skill: s.skill, level: s.level } });
      for (const x of iss) reasons.push({ key: 'cp.certExpired', vars: { kind: x.cert.kind, date: x.cert.expires } });
      if (shortRest) reasons.push({ key: 'cp.short', vars: { n: rest, min: cfg.minRestDays } });
      rows.push({ emp: e, score: Math.round(score * 10) / 10, rest, field, siteDays, sizeDays, shortRest: !!shortRest, skills: has, reasons });
    }
    rows.sort((a, b) => b.score - a.score || String(a.emp.empNo).localeCompare(String(b.emp.empNo)));
    // pick n, spreading positions (a tong operator, a CRT operator, a stabber… before doubling one up)
    const picks = [], pool = [...rows];
    for (const need of skills) { // first cover each needed skill with the best person who has it
      if (picks.length >= n || picks.some((p) => p.skills.some((s) => skillKey(s.skill) === skillKey(need)))) continue;
      const best = pool.filter((r) => r.skills.some((s) => skillKey(s.skill) === skillKey(need))).sort((a, b) => b.score - a.score)[0];
      if (best) { picks.push(best); pool.splice(pool.indexOf(best), 1); }
    }
    while (picks.length < n && pool.length) {
      const used = new Set(picks.map((p) => p.emp.position || p.emp.role));
      const best = pool.reduce((b, r) => { const s = r.score - (used.has(r.emp.position || r.emp.role) ? 4 : 0); return !b || s > b.s ? { r, s } : b; }, null).r;
      picks.push(best); pool.splice(pool.indexOf(best), 1);
    }
    return { rows, picks: picks.map((p) => p.emp.id) };
  }
  /** Rigs that will need a crew next (requested / due soon / overdue), with suggestions. */
  function crewPlan(co, data, today, { n = 3 } = {}) {
    const cfg = smartCfg(co);
    const rows = fleetRows(co, data, today, { dueSoonDays: cfg.dueSoonDays }).filter((r) => r.rec.nextSize || r.rec.target || r.timing === 'REQUESTED');
    const taken = [];
    return rows.sort((a, b) => (a.days ?? 999) - (b.days ?? 999)).map((r) => {
      const date = r.rec.target && r.rec.target > today ? r.rec.target : today;
      const job = data.jobs.find((j) => j.site === r.site.id && !['Completed', 'Cancelled'].includes(j.status) && (j.crew || []).length && (() => {
        const s0 = String(j.schedule || j.start || '').slice(0, 10), e0 = String(j.end || '').slice(0, 10) || s0;
        return s0 && date >= s0 && date <= e0;
      })());
      if (job) return { ...r, date, size: r.rec.nextSize || r.rec.size || '', job, assigned: job.crew.map((c) => c.emp || c), suggest: { rows: [], picks: [] } };
      const s = suggestCrew(co, data, { site: r.site.id, date, size: r.rec.nextSize || r.rec.size || '', n, exclude: taken, skills: r.rec.skills || [] });
      taken.push(...s.picks);
      return { ...r, date, size: r.rec.nextSize || r.rec.size || '', job: null, assigned: [], suggest: s };
    });
  }
  /**
   * Smart fill-in: WBS candidates for an employee and date, ranked from open jobs they are on, their own past entries,
   * other crews' entries, jobs and service tickets; plus the rig and the usual day code for the chosen WBS.
   */
  function fillSuggest(co, data, { emp = '', date = '', q = '' } = {}) {
    const score = new Map();
    const add = (wbs, pts, extra = {}) => {
      for (const w of wbsList(wbs)) {
        const x = score.get(w) || { wbs: w, score: 0, site: '', uses: 0, last: '' };
        x.score += pts; if (!x.site && extra.site) x.site = extra.site; score.set(w, x);
      }
    };
    const recency = (d) => (date && d ? Math.max(0.2, 1 - Math.abs(D.diff(d, date)) / 90) : 0.5);
    for (const j of data.jobs) {
      if (!j.wbs) continue;
      const on = emp && (j.crew || []).some((c) => (c.emp || c) === emp);
      const s = String(j.schedule || j.start || '').slice(0, 10), e = String(j.end || '').slice(0, 10) || s;
      const covers = date && s && date >= s && date <= e;
      add(j.wbs, (on ? 4 : 0) + (on && covers ? 20 : 0) + (covers ? 2 : 0) + recency(s) + (j.tickets?.length ? 0.5 : 0), { site: j.site });
    }
    for (const [eid, row] of Object.entries(data.ts)) {
      for (const [d, en] of Object.entries(row)) {
        if (!en?.wbs) continue;
        const mine = eid === emp;
        for (const w of wbsList(en.wbs)) {
          const x = score.get(w) || { wbs: w, score: 0, site: '', uses: 0, last: '' };
          x.score += (mine ? 1 : 0.15) * recency(d) + (mine && D.valid(d) && date && D.diff(d, date) === 1 ? 6 : 0);
          x.uses++; if (d > x.last) x.last = d; if (!x.site && en.site) x.site = en.site;
          score.set(w, x);
        }
      }
    }
    for (const s of co.lists.sites) for (const w of wbsList(s.wbs)) { const x = score.get(w) || { wbs: w, score: 0, site: '', uses: 0, last: '' }; x.site = s.id; x.score += 0.3; score.set(w, x); }
    const needle = String(q || '').trim().toLowerCase();
    const list = [...score.values()].filter((x) => !needle || x.wbs.toLowerCase().includes(needle))
      .sort((a, b) => (needle ? Number(b.wbs.toLowerCase().startsWith(needle)) - Number(a.wbs.toLowerCase().startsWith(needle)) : 0) || b.score - a.score || b.last.localeCompare(a.last));
    return list.map((x) => ({ ...x, site: siteByWbs(co, x.wbs)?.id || x.site || '' }));
  }
  /** Usual day code for an employee at a WBS: their own most-used code there, else the crew's, else the bonus combo. */
  function fillCode(co, data, { emp = '', wbs = '' } = {}) {
    const ws = wbsList(wbs);
    const tally = (only) => {
      const m = new Map();
      for (const [eid, row] of Object.entries(data.ts)) {
        if (only && eid !== only) continue;
        for (const en of Object.values(row)) if (isWorked(co, en) && wbsList(en.wbs).some((w) => ws.includes(w))) { const k = companyCode(co, en); m.set(k, (m.get(k) || 0) + 1); }
      }
      return [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
    };
    const sym = (emp && tally(emp)) || tally('') || co.lists.combos?.find((k) => k.status === 'P' && k.allowances.length === 1 && k.allowances[0] === 'BONUS')?.symbol || statusSym(co, 'P');
    const site = siteByWbs(co, ws[0])?.id || fillSuggest(co, data, { q: ws[0] }).find((x) => x.wbs === ws[0])?.site || '';
    return { code: sym, site };
  }
  /** Everything the AI assistant may read, as plain text built on this device (shown to the user before sending). */
  function aiContext(co, data, today, lang = 'en', { anonymize = false } = {}) {
    const al = alerts(co, data, today);
    const per = period(co.lists.periods.default, today);
    const k = kpis(co, data, per.days.filter((d) => d <= today));
    const aliases = new Map(data.employees.map((e, i) => [e.id, `Crew-${String(i + 1).padStart(2, '0')}`]));
    const who = (e) => (anonymize ? aliases.get(e.id) : `${L(e.name, 'en')} (${e.empNo})`);
    let report = dailyReport(co, data, today, lang);
    if (anonymize) for (const e of data.employees) { report = report.split(`${L(e.name, lang)} (${iso2(e.empNo)})`).join(aliases.get(e.id)).split(L(e.name, lang)).join(aliases.get(e.id)); }
    const plan = crewPlan(co, data, today).slice(0, 5);
    const pc = (x) => (Number.isFinite(x) ? `${(x * 100).toFixed(1)}%` : '-'); // a period's first day may have no rates yet
    const lines = [
      `Company: ${L(co.name, 'en')}. Today: ${today}. Period: ${per.from} to ${per.to}.`,
      '', '## Daily report (generated by the app)', report,
      '', '## Alerts', ...(al.length ? al.map((a) => `- [${a.level}] ${anonymize && a.emp ? alertText({ ...a, vars: { ...a.vars, name: aliases.get(a.emp), emp: '' } }, 'en') : alertText(a, 'en')}`) : ['- none']),
      '', '## KPIs this period', `Active jobs ${k.activeJobs}, completed ${k.completed}, attendance ${pc(k.attendanceRate)}, utilization ${pc(k.utilization)}, NPT ${pc(k.nptPct)}, joints ${k.joints}, joints/hour ${Number.isFinite(k.jph) ? k.jph.toFixed(2) : '-'}, revenue ${k.revenue}`,
      '', '## Crew today', ...fieldStaff(data).map((e) => { const s = crewStatusOf(co, data, e, today); const en = data.ts[e.id]?.[today]; return `- ${who(e)} · ${e.position || e.role} · rotation ${e.rotation || '-'} · ${s.status}${en ? ` · code ${companyCode(co, en)}${en.wbs ? ` WBS ${en.wbs}` : ''}` : ''} · ${workStreak(co, data, e.id, today)} days on`; }),
      '', '## Jobs (open and last 30 days)', ...data.jobs.filter((j) => !['Completed', 'Cancelled'].includes(j.status) || String(j.end || j.start || '') >= D.add(today, -30)).slice(0, 40)
        .map((j) => `- WBS ${j.wbs || '-'} · ${j.status} · ${L(siteOf(co, j.site)?.name, 'en') || '-'} · ${j.client || ''} · ${String(j.start || j.schedule || '').slice(0, 10)}→${String(j.end || '').slice(0, 10)} · sizes ${(j.sizes || []).join(', ') || '-'} · crew ${(j.crew || []).map((c) => { const e = data.employees.find((x) => x.id === (c.emp || c)); return e ? who(e) : ''; }).filter(Boolean).join(', ') || '-'}${j.joints ? ` · joints ${j.joints}` : ''}`),
      '', '## Crew suggestions for the next rigs', ...(plan.length ? plan.map((p) => `- ${L(p.site.name, 'en')} (${p.date}${p.size ? `, ${p.size}` : ''}): ${p.suggest.picks.map((id) => who(data.employees.find((e) => e.id === id))).join(', ') || 'no ready crew'}`) : ['- none']),
    ];
    return lines.join('\n');
  }
  const AI_MODEL = 'claude-opus-5-5';
  /** Messages API request body for the assistant (the caller adds the key; nothing is sent from here). */
  function aiRequest(context, question, lang = 'en', { model = AI_MODEL } = {}) {
    const system = [
      'You are the operations assistant inside a tubular running services (TRS) operations app.',
      'Answer only from the company data in the user message. If the data does not show something, say so plainly instead of guessing.',
      `Reply in ${lang === 'ar' ? 'Arabic' : 'English'}, in plain words a field supervisor understands. Keep numbers, WBS codes and employee IDs exactly as written.`,
      'Keep it short: short paragraphs or bullet points, no tables unless asked.',
    ].join(' ');
    return {
      model, max_tokens: 4000, system,
      output_config: { effort: 'low' },
      fallbacks: 'default',
      messages: [{ role: 'user', content: `<company_data>\n${context}\n</company_data>\n\n${question}` }],
    };
  }

  // ---------------------------------------------------------------- Step 5: service tickets (text from PDF or OCR → job + timesheet)
  const MONTH_RE = 'jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec';
  const arDigits = (s) => String(s).replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0));
  function ticketDate(s) {
    const t = arDigits(s);
    let m = /(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t);
    if (m) { const iso = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`; if (D.valid(iso)) return iso; }
    m = /\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b/.exec(t);
    if (m) { const iso = toIsoDate(`${m[1]}/${m[2]}/${m[3]}`); if (iso) return iso; }
    m = new RegExp(`\\b(\\d{1,2})[\\s-]+(${MONTH_RE})[a-z]*[\\s.,-]+(\\d{4})\\b`, 'i').exec(t);
    if (m) return D.fmt(new Date(Date.UTC(Number(m[3]), MONTH_RE.split('|').indexOf(m[2].toLowerCase().slice(0, 3)), Number(m[1]))));
    m = new RegExp(`\\b(${MONTH_RE})[a-z]*[\\s.]+(\\d{1,2}),?\\s+(\\d{4})\\b`, 'i').exec(t);
    if (m) return D.fmt(new Date(Date.UTC(Number(m[3]), MONTH_RE.split('|').indexOf(m[1].toLowerCase().slice(0, 3)), Number(m[2]))));
    return '';
  }
  const sizeKey = (s) => String(s).replace(/["”″]|\binch(es)?\b|\bin\b/gi, '').replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
  /** Read a service ticket's text into a draft: ticket no, date, WBS, rig, client, sizes, crew, joints, hours, amount. */
  function parseTicket(co, data, text) {
    const raw = arDigits(String(text || '')).replace(/\r/g, '');
    const flat = raw.replace(/[ \t ]+/g, ' ');
    const lines = flat.split('\n').map((l) => l.trim()).filter(Boolean);
    const found = [];
    const labelled = (re) => { for (const l of lines) { const m = re.exec(l); if (m) return m; } return null; };
    const t = { ticketNo: '', date: '', wbs: '', site: '', client: '', sizes: [], crew: [], joints: '', hours: '', amount: '', found };
    const tn = labelled(/(?:service|field|job|work)?\s*ticket\s*(?:no\.?|number|#|n°)?\s*[:#.-]?\s*([A-Z0-9][A-Z0-9/-]{2,})/i) || labelled(/(?:رقم\s*(?:التذكرة|الخدمة|التقرير))\s*[:#-]?\s*([A-Z0-9][A-Z0-9/-]{2,})/i);
    if (tn) { t.ticketNo = tn[1]; found.push('ticketNo'); }
    const dl = labelled(/(?:^|\b)(?:date|job date|service date|التاريخ)\b\s*[:#-]?\s*(.+)$/i);
    t.date = (dl && ticketDate(dl[1])) || ticketDate(flat);
    if (t.date) found.push('date');
    // WBS: a labelled value, else any WBS the company knows (rig registry or jobs) that appears in the text
    const known = [...new Set([...co.lists.sites.flatMap((s) => wbsList(s.wbs)), ...data.jobs.map((j) => String(j.wbs || ''))].filter(Boolean))];
    const wl = labelled(/\bWBS\b\s*(?:no\.?|#)?\s*[:#-]?\s*([A-Z0-9][A-Z0-9-]*)/i);
    const inText = (w) => new RegExp(`(^|[^A-Z0-9-])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^A-Z0-9-]|$)`, 'i').test(flat);
    t.wbs = wl?.[1] || known.find(inText) || '';
    if (t.wbs) found.push('wbs');
    const norm2 = (s) => String(s || '').replace(/[\s_-]+/g, '').toUpperCase();
    const flatN = norm2(flat);
    const site = siteByWbs(co, t.wbs) || co.lists.sites.find((s) => s.kind === 'Rig' && s.code && flatN.includes(norm2(s.code))) || co.lists.sites.find((s) => [s.name.en, s.name.ar].some((n) => n && n.length > 3 && flat.toLowerCase().includes(n.toLowerCase())));
    if (site) { t.site = site.id; found.push('site'); }
    const cl = co.lists.clients.find((c) => new RegExp(`\\b${c.code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(flat)) || co.lists.clients.find((c) => c.code === site?.client);
    if (cl) { t.client = cl.code; found.push('client'); }
    // sizes: 9 5/8", 13-3/8", 7 in → company size list
    const sizeRe = /(\d{1,2})(?:[\s-]+(\d{1,2}\/\d{1,2}))?\s*(?:"|”|″|in\b|inch)/gi;
    for (const m of flat.matchAll(sizeRe)) {
      const k = sizeKey(`${m[1]}${m[2] ? ` ${m[2]}` : ''}`);
      const s = co.lists.sizes.find((x) => sizeKey(x) === k);
      if (s && !t.sizes.includes(s)) t.sizes.push(s);
    }
    if (t.sizes.length) found.push('sizes');
    // crew: employee ID as a word, or full name (English or Arabic)
    const low = flat.toLowerCase();
    for (const e of data.employees) {
      const byNo = e.empNo && new RegExp(`(^|[^A-Z0-9])${String(e.empNo).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^A-Z0-9]|$)`, 'i').test(flat);
      const byName = [e.name?.en, e.name?.ar].some((n) => n && n.trim().length > 4 && low.includes(n.trim().toLowerCase()));
      if (byNo || byName) t.crew.push(e.id);
    }
    if (t.crew.length) found.push('crew');
    const num = (s) => String(s).replace(/,/g, '');
    const j = labelled(/(?:joints?|jts|jnts)\s*(?:run|ran|made up)?\s*[:=#-]?\s*(\d{1,4})\b/i) || labelled(/\b(\d{1,4})\s*(?:joints|jts|jnts)\b/i);
    if (j) { t.joints = Number(j[1]); found.push('joints'); }
    const h = labelled(/(?:total\s*)?(?:hours|hrs|operating hours|ساعات)\s*[:=#-]?\s*(\d{1,3}(?:\.\d+)?)/i) || labelled(/\b(\d{1,3}(?:\.\d+)?)\s*(?:hrs|hours)\b/i);
    if (h) { t.hours = Number(h[1]); found.push('hours'); }
    const a = labelled(/(?:grand\s*total|total\s*amount|amount\s*due|total|amount|الإجمالي|المبلغ)\s*(?:\((?:SAR|USD)\))?\s*[:=#-]?\s*(?:SAR|USD|SR|\$)?\s*([\d,]+(?:\.\d{1,2})?)/i);
    if (a) { t.amount = Number(num(a[1])); found.push('amount'); }
    return t;
  }
  /** Ticket draft → job (new, or the planned job with this WBS updated) and timesheet items for the crew. */
  function ticketToJob(co, data, t, { code, fileMeta } = {}) {
    const ex = data.jobs.find((j) => t.wbs && String(j.wbs) === String(t.wbs) && !j.schedule) || null;
    const date = D.valid(t.date || '') ? t.date : '';
    const crew = [...new Map([...(ex?.crew || []), ...t.crew.map((emp) => ({ emp, role: empById(data, emp)?.position || '' }))].map((c) => [c.emp, c])).values()];
    const ticket = compact({ no: t.ticketNo, date, file: fileMeta?.name, fileId: fileMeta?.id, joints: t.joints, hours: t.hours, amount: t.amount });
    const site = t.site || ex?.site || siteByWbs(co, t.wbs)?.id || '';
    const job = ex
      ? { ...clone(ex), crew, sizes: [...new Set([...(ex.sizes || []), ...t.sizes])], joints: (Number(ex.joints) || 0) + (Number(t.joints) || 0) || ex.joints, hours: (Number(ex.hours) || 0) + (Number(t.hours) || 0) || ex.hours,
        revenue: (Number(ex.revenue) || 0) + (Number(t.amount) || 0) || ex.revenue, tickets: [...(ex.tickets || []), ticket] }
      : { id: uid('job'), wbs: t.wbs || `TICKET-${t.ticketNo || date || uid('t').slice(-5)}`, client: t.client || siteOf(co, site)?.client || '', contract: '', site, sizes: t.sizes, status: 'Completed', start: date, end: date,
        crew, equipment: [], notes: t.ticketNo ? `Service ticket ${t.ticketNo}` : '', safety: '', joints: t.joints === '' ? undefined : t.joints, hours: t.hours === '' ? undefined : t.hours, revenue: t.amount === '' ? undefined : t.amount, tickets: [ticket] };
    const items = date && code ? jobPushItems(co, { ...job, schedule: '', start: date, jobCode: code, crew: t.crew.map((emp) => ({ emp })) }, data) : [];
    return { job, isNew: !ex, items };
  }

  function kpis(co, data, days) {
    const jobs = data.jobs.filter((j) => j.status !== 'Cancelled' && jobInRange(j, days));
    const completed = jobs.filter((j) => j.status === 'Completed');
    const inProg = jobs.filter((j) => j.status === 'In Progress');
    const hours = sum(jobs, (j) => j.hours), npt = sum(jobs, (j) => j.npt), joints = sum(jobs, (j) => j.joints);
    let pDays = 0, pOnJobs = 0, attNum = 0, attDen = 0;
    const crew = new Map();
    for (const e of data.employees) {
      const tt = totals(co, data, e.id, days);
      pDays += tt.worked;
      attNum += tt.worked; attDen += tt.expected;
      if (tt.worked) crew.set(L(e.name, 'en'), tt.worked);
      for (const d of days) {
        const en = data.ts[e.id]?.[d];
        if (en?.c === 'P' && data.jobs.some((j) => j.status !== 'Cancelled' && (j.crew || []).some((c) => c.emp === e.id) && d >= j.start && d <= (j.end || '9999'))) pOnJobs++;
      }
    }
    const activeJobs = data.jobs.filter((j) => ['Mobilizing', 'In Progress', 'Standby'].includes(j.status)).length;
    return {
      jobs: jobs.length, activeJobs, completed: completed.length,
      completion: completed.length + inProg.length ? completed.length / (completed.length + inProg.length) : null,
      revenue: sum(jobs, (j) => j.revenue), hours, npt, joints,
      nptPct: hours ? npt / hours : null,
      jph: hours - npt > 0 ? joints / (hours - npt) : null,
      utilization: pDays ? pOnJobs / pDays : null,
      attendanceRate: attDen ? attNum / attDen : null,
      byClient: groupSum(jobs, (j) => j.client, (j) => Number(j.revenue) || 0).filter((x) => x.value > 0),
      bySite: groupSum(jobs, (j) => L(siteOf(co, j.site)?.name, 'en') || j.site, () => 1),
      bySize: groupSum(jobs, (j) => j.sizes || [], () => 1),
      byCrew: [...crew].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value),
    };
  }
  function conflicts(co, data, days) {
    const out = [];
    for (const d of days) {
      const seen = new Map();
      for (const j of data.jobs) {
        if (['Cancelled', 'Completed'].includes(j.status) || !(d >= j.start && d <= (j.end || '9999'))) continue;
        for (const c of j.crew || []) {
          if (seen.has(c.emp) && seen.get(c.emp).site !== j.site) out.push({ date: d, emp: c.emp, jobs: [seen.get(c.emp).wbs, j.wbs] });
          else seen.set(c.emp, j);
        }
      }
    }
    return out;
  }
  const activeJobFor = (data, empId, date) => data.jobs
    .filter((j) => !['Cancelled', 'Completed'].includes(j.status) && (j.crew || []).some((c) => c.emp === empId))
    .sort((a, b) => (Math.abs(D.diff(a.start, date)) - Math.abs(D.diff(b.start, date))))
    .find((j) => date >= D.add(j.start, -14) && date <= (j.end || '9999')) || null;

  // ---------------------------------------------------------------- departments (ERP stage 1)
  // Each management user / cloud member belongs to one department and works only in its own section. Users saved
  // before departments existed carry no `dept` and keep full access ('mgmt') — read that way, never rewritten.
  // The server (supabase/functions/_shared/sync-logic.js) holds the same table and is the real enforcement point.
  const DEPTS = ['ops', 'workshop', 'hse', 'hr', 'finance', 'mgmt'];
  const WS_ACTIONS = ['eq/save', 'eq/import', 'eq/delete', 'cert/save', 'cert/delete', 'maint/save', 'maint/delete', 'prep/save', 'prep/delete'];
  // ERP stage 2: crew certificates and leave (HR writes both; HSE adds / edits certificates; a technician requests his own leave)
  const CREW_ACTIONS = ['ccert/save', 'ccert/delete', 'ccert/import', 'ccert/submit', 'leave/request', 'leave/save', 'leave/decide', 'leave/delete'];
  // ERP stage 3: contracts & invoicing, payroll, CRM
  const FIN_ACTIONS = ['contract/save', 'contract/delete', 'contract/import', 'invoice/save', 'invoice/delete', 'invoice/pay', 'invoice/import', 'payroll/save', 'payroll/status', 'payroll/delete', 'pay/import'];
  const CRM_ACTIONS = ['contact/save', 'contact/delete', 'contact/import', 'activity/save', 'activity/delete'];
  // Field updates from the job (technician app → office): progress, delay, safety, help. Safety ones open an HSE report.
  const FIELD_ACTIONS = ['jobu/save', 'hsr/save'];
  const JOBU_KINDS = ['progress', 'delay', 'hse', 'help', 'start', 'finish'];
  /** Job phases a technician reports with his progress. */
  const PHASES = ['rigup', 'pickup', 'running', 'cementing', 'rigdown', 'other'];
  const DELAY_REASONS = ['weather', 'rig', 'equipment', 'client', 'waiting', 'other'];
  const HSE_TYPES = ['incident', 'nearMiss', 'observation'];
  const HELP_ITEMS = { tool: ['tongs', 'elevator', 'slips', 'torque', 'spares', 'other'], spare: ['dies', 'seals', 'couplings', 'hoses', 'other'], person: ['supervisor', 'operator', 'mechanic', 'medic', 'other'] };
  const HSR_STATUSES = ['Open', 'Reviewed', 'Closed'];
  // ERP stage 3: the HSE register. Every safety report (from a technician's phone or written in the office) is one record
  // in hseReports: what happened, how serious, the investigation, corrective actions and its status
  // (Open → Reviewed → Closed). Same checks on the server (supabase/functions/_shared/sync-logic.js).
  const HSE_ACTIONS = ['hsr/save', 'hsr/delete'];
  const HSE_SEVERITY = ['low', 'medium', 'high', 'critical'];
  const HSE_CATS = ['pinch', 'dropped', 'lifting', 'pressure', 'slips', 'handTools', 'ppe', 'housekeeping', 'vehicle', 'h2s', 'electrical', 'fire', 'environment', 'health', 'other'];
  const HSE_INJURY = ['none', 'firstAid', 'medical', 'restricted', 'lostTime', 'fatality'];
  const HSE_OBS = ['unsafeAct', 'unsafeCondition', 'good'];
  /** Injury classes that count as recordable (TRIR) and as lost time (LTIF). */
  const HSE_RECORDABLE = ['medical', 'restricted', 'lostTime', 'fatality'];
  const HSE_LTI = ['lostTime', 'fatality'];
  const HSR_TEXT = { title: 120, location: 120, description: 2000, immediate: 1000, rootCause: 2000, note: 500, reportedBy: 80, ref: 40, jobId: 80, wbs: 80, site: 80, emp: 80, time: 5 };
  const strOk = (x, n) => x === undefined || x === null || (typeof x === 'string' && x.length <= n);
  /** A corrective action inside a report. */
  const hsaOk = (a) => !!a && typeof a.id === 'string' && !!a.id && a.id.length <= 80 && typeof a.text === 'string' && !!a.text.trim() && a.text.length <= 300
    && strOk(a.owner, 80) && (a.due === undefined || a.due === '' || /^\d{4}-\d{2}-\d{2}$/.test(a.due)) && (a.done === undefined || typeof a.done === 'boolean') && strOk(a.doneAt, 40) && strOk(a.doneBy, 80);
  /** A whole HSE report written or edited in the office (hsr/save with a type). Same check as hsrOk in sync-logic.js. */
  function hsrOk(p) {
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
  const hsrReviewOk = (p) => !!p && typeof p.id === 'string' && !!p.id && HSR_STATUSES.includes(p.status) && strOk(p.note, 500) && p.type === undefined;
  /** The day a report happened (office reports carry `date`; field reports the time they were sent). */
  const hsrDate = (r) => (/^\d{4}-\d{2}-\d{2}$/.test(r?.date || '') ? r.date : String(r?.at || '').slice(0, 10));
  /** Reference shown on screens and in reports: the office number, or one made from the field report's id. */
  const hsrRef = (r) => r?.ref || `F-${String(r?.upd || r?.id || '').replace(/^hsr_/, '').slice(-6).toUpperCase()}`;
  /** Next office reference for a year: HSE-2026-007. */
  function nextHseRef(data, date) {
    const y = String(date || '').slice(0, 4) || '0000', re = new RegExp(`^HSE-${y}-(\\d+)$`);
    const n = (data.hseReports || []).reduce((m, r) => { const x = re.exec(r.ref || ''); return x ? Math.max(m, Number(x[1])) : m; }, 0);
    return `HSE-${y}-${String(n + 1).padStart(3, '0')}`;
  }
  /** Corrective actions not done: [{ r, a, overdue, days }] — oldest due date first. */
  function hseOpenActions(data, today) {
    const out = [];
    for (const r of data.hseReports || []) for (const a of r.actions || []) if (!a.done) {
      const overdue = !!a.due && a.due < today;
      out.push({ r, a, overdue, days: a.due ? D.diff(today, a.due) : null });
    }
    return out.sort((x, y) => String(x.a.due || '9999').localeCompare(String(y.a.due || '9999')));
  }
  /** Days since the last lost-time injury (null if none recorded). */
  function daysSinceLti(data, today) {
    const last = (data.hseReports || []).filter((r) => r.type === 'incident' && HSE_LTI.includes(r.injury)).map(hsrDate).filter((d) => d && d <= today).sort().pop();
    return last ? D.diff(last, today) : null;
  }
  /**
   * HSE figures for a date range: counts by type / severity / category / injury, man-hours from the worked days of the
   * official timesheet (× smart.shiftHours), LTIF (per 1,000,000 h) and TRIR (per 200,000 h).
   */
  function hseStats(co, data, from, to) {
    const list = (data.hseReports || []).filter((r) => { const d = hsrDate(r); return d >= from && d <= to; });
    const count = (keys, f) => Object.fromEntries(keys.map((k) => [k, list.filter((r) => f(r) === k).length]));
    const inc = list.filter((r) => r.type === 'incident');
    let manDays = 0;
    for (const row of Object.values(data.ts || {})) for (const [d, en] of Object.entries(row || {})) if (d >= from && d <= to && isWorked(co, en)) manDays++;
    const manHours = manDays * smartCfg(co).shiftHours;
    const recordable = inc.filter((r) => HSE_RECORDABLE.includes(r.injury)).length, lti = inc.filter((r) => HSE_LTI.includes(r.injury)).length;
    const rate = (n, base) => (manHours ? Math.round((n * base / manHours) * 100) / 100 : null);
    const acts = list.flatMap((r) => r.actions || []);
    return {
      from, to, list, total: list.length, byType: count(HSE_TYPES, (r) => r.type), bySeverity: count(HSE_SEVERITY, (r) => r.severity || ''),
      byCategory: count(HSE_CATS, (r) => r.category || ''), byInjury: count(HSE_INJURY, (r) => (r.type === 'incident' ? r.injury || 'none' : '')),
      byObs: count(HSE_OBS, (r) => (r.type === 'observation' ? r.obs || '' : '')), byStatus: count(HSR_STATUSES, (r) => r.status || 'Open'),
      firstAid: inc.filter((r) => r.injury === 'firstAid').length, recordable, lti, lostDays: inc.reduce((n, r) => n + (Number(r.lostDays) || 0), 0),
      manDays, manHours, ltif: rate(lti, 1e6), trir: rate(recordable, 2e5), actions: acts.length, actionsDone: acts.filter((a) => a.done).length,
    };
  }
  /** The monthly HSE workbook (summary, register, corrective actions) → sheets for Xlsx.write. */
  function hseWorkbook(co, data, month, lang = 'en', today = D.today()) {
    const from = `${month}-01`, to = D.add(D.add(from, 32).slice(0, 8) + '01', -1), s = hseStats(co, data, from, to), tl = (k) => t(lang, k);
    const name = (x) => (x && typeof x === 'object' ? L(x, lang) : x || '');
    const emp = (id) => name(empById(data, id)?.name) || id || '';
    const summary = [[tl('hsx.rep.title'), `${from} → ${to}`], [], [tl('hsx.k.manHours'), s.manHours], [tl('hsx.k.manDays'), s.manDays], [tl('hsx.k.lti'), s.lti], [tl('hsx.k.recordable'), s.recordable], [tl('hsx.k.firstAid'), s.firstAid], [tl('hsx.k.lostDays'), s.lostDays],
      ['LTIF', s.ltif ?? '—'], ['TRIR', s.trir ?? '—'], [], ...HSE_TYPES.map((k) => [tl(`fu.ht.${k}`), s.byType[k]]), [], ...HSE_SEVERITY.map((k) => [tl(`hsx.sev.${k}`), s.bySeverity[k]]), [],
      ...HSE_CATS.filter((k) => s.byCategory[k]).map((k) => [tl(`hsx.cat.${k}`), s.byCategory[k]])];
    const reg = [[tl('hsx.ref'), tl('hsx.date'), tl('hsx.type'), tl('hsx.severity'), tl('hsx.category'), tl('hsx.injury'), tl('hsx.lostDays'), 'WBS', tl('hsx.site'), tl('hsx.person'), tl('hsx.desc'), tl('hsx.rootCause'), tl('hsx.status')],
      ...s.list.slice().sort((a, b) => hsrDate(a).localeCompare(hsrDate(b))).map((r) => [hsrRef(r), hsrDate(r), tl(`fu.ht.${r.type}`), r.severity ? tl(`hsx.sev.${r.severity}`) : '', r.category ? tl(`hsx.cat.${r.category}`) : '',
        r.type === 'incident' && r.injury ? tl(`hsx.inj.${r.injury}`) : '', r.lostDays ?? '', r.wbs || '', name(siteOf(co, r.site)?.name) || r.site || '', emp(r.emp), r.description || r.title || '', r.rootCause || '', tl(`fu.st.${r.status || 'Open'}`)])];
    const acts = [[tl('hsx.ref'), tl('hsx.action'), tl('hsx.owner'), tl('hsx.due'), tl('hsx.status')],
      ...s.list.flatMap((r) => (r.actions || []).map((a) => [hsrRef(r), a.text, emp(a.owner), a.due || '', a.done ? tl('hsx.done') : a.due && a.due < today ? tl('hsx.overdue') : tl('fu.st.Open')]))];
    return [{ name: 'Summary', rows: summary, bold: [0] }, { name: 'Register', rows: reg, bold: [0], freeze: { rows: 1, cols: 1 } }, { name: 'Actions', rows: acts, bold: [0], freeze: { rows: 1, cols: 1 } }];
  }
  /** Same check as jobUpdateOk in supabase/functions/_shared/sync-logic.js. */
  function jobUpdateOk(p) {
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
  // ---------------------------------------------------------------- day-edit approvals and teams
  // A technician's change to one of his days is a request (tsreq/save, Pending); his direct approver, a supervisor of
  // his team or management decides (tsreq/decide). Field technicians belong to Operations; workshop technicians belong
  // to Workshop AND Operations. Same rules on the server (supabase/functions/_shared/sync-logic.js).
  const TSREQ_ACTIONS = ['tsreq/save', 'tsreq/decide'];
  const TSREQ_STATUSES = ['Pending', 'Approved', 'Rejected', 'Cancelled'];
  const TEAMS = ['operations', 'workshop', 'office'];
  const teamOf = (e) => (TEAMS.includes(e?.team) ? e.team : e?.role === 'Workshop' ? 'workshop' : e?.role === 'Office' ? 'office' : 'operations');
  const teamsOf = (t) => (t === 'workshop' ? ['workshop', 'operations'] : t === 'operations' ? ['operations'] : []);
  const DEPT_TEAM = { ops: 'operations', workshop: 'workshop' };
  function tsReqOk(p) {
    if (!p || typeof p.id !== 'string' || !p.id || typeof p.emp !== 'string' || !p.emp || !/^\d{4}-\d{2}-\d{2}$/.test(p.date || '')) return false;
    if (!p.entry || typeof p.entry !== 'object' || typeof p.entry.c !== 'string' || !p.entry.c || p.entry.c.length > 12) return false;
    if (p.old !== null && p.old !== undefined && typeof p.old !== 'object') return false;
    if (p.note !== undefined && (typeof p.note !== 'string' || p.note.length > 300)) return false;
    return p.status === undefined || p.status === 'Pending';
  }
  const tsDecideOk = (p) => !!p && typeof p.id === 'string' && !!p.id && typeof p.emp === 'string' && !!p.emp && /^\d{4}-\d{2}-\d{2}$/.test(p.date || '') && ['Approved', 'Rejected'].includes(p.status) && (p.note === undefined || (typeof p.note === 'string' && p.note.length <= 300));
  /** May this office user see a person (and his day requests)? Operations: every technician; workshop: its team. */
  function seesPerson(actor, e) {
    if (!actor || actor.role !== 'mgmt') return false;
    const team = DEPT_TEAM[deptOf(actor)];
    return team ? teamsOf(teamOf(e)).includes(team) : true;
  }
  /** May this office user approve or reject this person's day request? */
  function canDecide(actor, e) {
    if (!actor || actor.role !== 'mgmt' || !e) return false;
    if (actor.level === 'admin') return true;
    if (actor.level !== 'supervisor') return false;
    if (deptOf(actor) === 'mgmt') return true;
    if (actor.empId && (e.approver === actor.empId || e.approver2 === actor.empId)) return true; // direct or backup approver
    const team = DEPT_TEAM[deptOf(actor)];
    return !!team && teamOf(e) === team; // Operations approves field technicians, the Workshop its own staff
  }
  // ---------------------------------------------------------------- daily alerts (technician events → the people who answer for him)
  // Same rules as the server (supabase/functions/_shared/sync-logic.js: alertOf / alertSees; a test keeps them equal).
  // In cloud mode the server makes, routes and stores the alerts (ops_alerts) and this device only keeps the copy it
  // was given; on one device (no cloud) dispatch() makes them from the technician's own actions.
  const ALERT_TYPES = ['start', 'progress', 'delay', 'safety', 'help', 'finish', 'timesheet', 'leave', 'cert'];
  const ALERT_PRIOS = ['high', 'medium', 'normal'];
  const ALERT_STATES = ['read', 'handled'];
  const ALERT_KEEP_DAYS = 90;
  const JOBU_ALERT = { start: 'start', progress: 'progress', delay: 'delay', hse: 'safety', help: 'help', finish: 'finish' };
  const ALERT_PRIO = { safety: 'high', delay: 'medium', help: 'medium' };
  const ISO_DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
  const s140 = (x) => (typeof x === 'string' ? x.trim().slice(0, 140) : '');
  function alertOf(a) {
    const p = a?.payload || {};
    const at = typeof a?.at === 'string' && !Number.isNaN(Date.parse(a.at)) ? a.at : '';
    const base = { id: `al_${a?.id || ''}`, emp: typeof p.emp === 'string' ? p.emp : '', at, by: String(a?.by || '').slice(0, 80), day: at.slice(0, 10) };
    let x = null;
    switch (a?.type) {
      case 'jobu/save': {
        if ((p.status && p.status !== 'Open') || !JOBU_ALERT[p.kind]) return null;
        const sum = { kind: p.kind, note: s140(p.note) };
        if (p.kind === 'progress') Object.assign(sum, { phase: p.phase || '', joints: Number.isInteger(p.joints) ? p.joints : null, photo: !!p.photo });
        if (p.kind === 'delay') Object.assign(sum, { reason: p.reason || '', minutes: p.minutes || 0 });
        if (p.kind === 'hse') Object.assign(sum, { hse: p.type || '', photo: !!p.photo });
        if (p.kind === 'help') Object.assign(sum, { need: p.need || '', item: p.item || '' });
        x = { type: JOBU_ALERT[p.kind], jobId: p.jobId || '', wbs: String(p.wbs || '').slice(0, 40), site: String(p.site || '').slice(0, 40), day: ISO_DAY_RE.test(p.date || '') ? p.date : base.day, sum, link: { to: 'job', id: p.jobId || '', upd: p.id || '' } };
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
  /** The team directory the server keeps: { empId: [team, approver, approver2] }. */
  const teamsDir = (employees) => Object.fromEntries((employees || []).filter((e) => e && typeof e.id === 'string').map((e) => [e.id, [teamOf(e), typeof e.approver === 'string' ? e.approver : '', ...(typeof e.approver2 === 'string' && e.approver2 ? [e.approver2] : [])]]));
  /** May this member (server shape: { role: admin|supervisor|viewer|tech, dept, emp_id }) receive this alert? */
  function alertSees(member, al, teams = {}) {
    if (!member || !al || member.role === 'tech' || !['admin', 'supervisor', 'viewer'].includes(member.role)) return false;
    if (member.role === 'admin' || deptOf(member) === 'mgmt') return true;
    const [team = 'operations', ap, ap2] = teams?.[al.emp] || [];
    if (member.emp_id && (member.emp_id === ap || member.emp_id === ap2)) return true;
    const d = deptOf(member), t = DEPT_TEAM[d];
    if (t && teamsOf(team).includes(t)) return true;
    if (d === 'hse') return al.type === 'safety';
    if (d === 'hr') return al.type === 'leave' || al.type === 'cert';
    return false;
  }
  /** The same check for a signed-in office user of this app. */
  const alertSeesActor = (actor, al, data) => actor?.role === 'mgmt' && alertSees({ role: actor.level, dept: actor.dept, emp_id: actor.empId || null }, al, teamsDir(data?.employees));
  /** The alerts of one day for this user, oldest first, each with his state (new / read / handled). */
  function alertsOfDay(data, day, actor, user, { trusted = false } = {}) {
    const st = data?.alertSt?.[user] || {};
    return (data?.alerts || []).filter((a) => a && a.day === day && (trusted || alertSeesActor(actor, a, data))).map((a) => ({ ...a, state: st[a.id] || 'new' })).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  }
  function alertsUnread(data, actor, user, { trusted = false, since = '' } = {}) {
    const st = data?.alertSt?.[user] || {};
    return (data?.alerts || []).filter((a) => a && !st[a.id] && (!since || a.day >= since) && (trusted || alertSeesActor(actor, a, data))).length;
  }
  /** Summary counts for the top of the day page. */
  const alertCounts = (list) => ({ total: list.length, progress: list.filter((a) => a.type === 'progress').length, delay: list.filter((a) => a.type === 'delay').length, safety: list.filter((a) => a.type === 'safety').length, decide: list.filter((a) => a.decide && a.state !== 'handled').length, unread: list.filter((a) => a.state === 'new').length });
  const alertPruneDay = (today) => D.add(today, -ALERT_KEEP_DAYS);

  // ---------------------------------------------------------------- PINs (sign-in codes)
  // A PIN is never stored in clear: only "p1$<salt>$<sha256(salt:pin)>". New PINs are random, 4 digits, unique in the
  // company, never trivial (0000, 1234, all equal, ascending / descending runs). The first sign-in asks for a new PIN.
  const SHA_K = [0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];
  function sha256(str) {
    const bytes = [...unescape(encodeURIComponent(String(str)))].map((ch) => ch.charCodeAt(0));
    const l = bytes.length * 8;
    bytes.push(0x80); while (bytes.length % 64 !== 56) bytes.push(0);
    for (let i = 7; i >= 0; i--) bytes.push(i > 3 ? 0 : (l >>> (i * 8)) & 0xff);
    const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19], w = new Array(64);
    const r = (x, n) => (x >>> n) | (x << (32 - n));
    for (let o = 0; o < bytes.length; o += 64) {
      for (let i = 0; i < 16; i++) w[i] = (bytes[o + i * 4] << 24) | (bytes[o + i * 4 + 1] << 16) | (bytes[o + i * 4 + 2] << 8) | bytes[o + i * 4 + 3];
      for (let i = 16; i < 64; i++) { const s0 = r(w[i - 15], 7) ^ r(w[i - 15], 18) ^ (w[i - 15] >>> 3), s1 = r(w[i - 2], 17) ^ r(w[i - 2], 19) ^ (w[i - 2] >>> 10); w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0; }
      let [a, b, c, d, e, f, g, h] = H;
      for (let i = 0; i < 64; i++) {
        const t1 = (h + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + ((e & f) ^ (~e & g)) + SHA_K[i] + w[i]) | 0, t2 = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      [a, b, c, d, e, f, g, h].forEach((x, i) => { H[i] = (H[i] + x) | 0; });
    }
    return H.map((x) => (x >>> 0).toString(16).padStart(8, '0')).join('');
  }
  const randInt = (n) => { const c = globalThis.crypto; if (c?.getRandomValues) { const a = new Uint32Array(1); c.getRandomValues(a); return a[0] % n; } return Math.floor(Math.random() * n); };
  /** A PIN nobody should use: all digits equal, 0000 / 1234, or a run going up or down by one (0123, 9876, 8901 ...). */
  function pinWeak(pin) {
    const s = String(pin ?? '');
    if (!/^\d{4}$/.test(s)) return true;
    const d = [...s].map(Number), steps = d.slice(1).map((x, i) => (x - d[i] + 10) % 10);
    return steps.every((x) => x === 0) || steps.every((x) => x === 1) || steps.every((x) => x === 9);
  }
  /** A new random PIN, not weak and not in `taken`. */
  function newPin(taken = new Set()) {
    for (let i = 0; i < 1000; i++) { const p = String(randInt(10000)).padStart(4, '0'); if (!pinWeak(p) && !taken.has(p)) { taken.add(p); return p; } }
    throw new Error('no-pin');
  }
  const pinHash = (pin, salt = Array.from({ length: 8 }, () => randInt(36).toString(36)).join('')) => `p1$${salt}$${sha256(`${salt}:${pin}`)}`;
  /** Does `pin` open this record? Accepts the hashed form and, for data saved by older releases, a clear `pin`. */
  function pinCheck(rec, pin) {
    if (!rec) return false;
    if (typeof rec.pinHash === 'string' && rec.pinHash.startsWith('p1$')) { const [, salt, h] = rec.pinHash.split('$'); return sha256(`${salt}:${pin}`) === h; }
    return rec.pin != null && rec.pin !== '' && String(rec.pin) === String(pin);
  }
  const hasPin = (rec) => !!rec && ((typeof rec.pinHash === 'string' && rec.pinHash.startsWith('p1$')) || (rec.pin != null && rec.pin !== ''));
  /** Older releases kept the PIN in clear: hash it and ask for a new one at the next sign-in. */
  function hidePin(rec, must = true) {
    if (!rec || rec.pin == null) return rec;
    if (rec.pin !== '' && !rec.pinHash) { rec.pinHash = pinHash(String(rec.pin)); rec.pinMust = must; }
    Reflect.deleteProperty(rec, 'pin');
    return rec;
  }
  /** Sign-in fields that never leave the office (not to departments, not to phones). */
  const PIN_FIELDS = ['pin', 'pinHash'];
  const PIN_FAILS_MAX = 5;
  /** Kind of a new account from the person's team: office staff get the office app, everyone else the technician app. */
  const accountRoleOf = (e) => (teamOf(e) === 'office' ? 'office' : 'tech');
  /** An employee number as typed on a phone: Arabic digits to Western, no spaces, upper case (same as the server). */
  const normNo = (s) => String(s ?? '').replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x6F0)).replace(/\s+/g, '').toUpperCase();
  /** The active person with this employee number, or null. */
  const empByNo = (data, no) => { const n = normNo(no); return n ? (data.employees || []).find((e) => e.active !== false && normNo(e.empNo) === n) || null : null; };
  /** Office passwords: 6 to 64 characters, not one repeated character, not the employee number, not a well-known sequence. */
  function passWeak(pw, empNo = '') {
    const s = String(pw ?? '');
    if (s.length < 6 || s.length > 64 || /^(.)\1+$/.test(s)) return true;
    if (empNo && normNo(s) === normNo(empNo)) return true;
    return ['123456', '1234567', '12345678', '123456789', '654321', 'password', 'qwerty', '111111', '000000'].includes(s.toLowerCase());
  }
  /** The office user for an office sign-in: by the person's employee number, else by the user name. */
  function officeUserByLogin(company, data, id) {
    const e = empByNo(data, id), users = company.users || [];
    return (e && users.find((u) => u.emp === e.id)) || users.find((u) => normNo(u.name) === normNo(id)) || null;
  }


  // ---------------------------------------------------------------- period timesheet: technician record vs office record
  // Each person-day has two layers. The OFFICE record (data.ts) is the official one: payroll, invoices and dashboards
  // read it. The TECHNICIAN record (data.techTs[emp][date] = { c, note, at, by }) is what the person says on his phone;
  // it never changes the official record by itself. At the end of his period (company settings: monthly, 16–15 …, per
  // employment type) he sends it (tper/submit). His approver compares both layers day by day and approves (the chosen
  // values go to the official record, the period is locked for him, the decision is logged) or returns it with a
  // reason. An approved period reopens only by an admin, with a reason (tper/reopen). This replaces the per-day
  // requests of earlier releases (tsreq/*; still read from older phones, see the reducer and migrate()).
  // Same rules on the server (supabase/functions/_shared/sync-logic.js).
  const TDAY_CODES = ['P', 'AL', 'SL', 'OFF', 'AB']; // the phone's five big buttons: work, leave, sick, off, absent
  const TPER_ACTIONS = ['tday/set', 'tper/submit', 'tper/decide', 'tper/reopen'];
  const TPER_STATUSES = ['draft', 'submitted', 'approved', 'partial', 'returned'];
  const TPER_CLOSED = ['submitted', 'approved', 'partial']; // the technician cannot change his days
  const TPER_DONE = ['approved', 'partial'];
  const RETURN_REASONS = ['missing', 'wrongCode', 'noNote', 'dates', 'other'];
  const tperId = (emp, from) => `${emp}:${from}`;
  const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
  const txtOk = (x, n = 300) => x === undefined || (typeof x === 'string' && x.length <= n);
  const tdayOk = (p) => !!p && typeof p.emp === 'string' && !!p.emp && ISO_DAY.test(p.date || '') && typeof p.c === 'string' && p.c.length <= 12 && txtOk(p.note);
  const tperOk = (p) => !!p && typeof p.id === 'string' && typeof p.emp === 'string' && !!p.emp && ISO_DAY.test(p.from || '') && ISO_DAY.test(p.to || '') && p.from <= p.to && p.id === tperId(p.emp, p.from) && D.diff(p.from, p.to) <= 62;
  function tperDecideOk(p) {
    if (!tperOk(p) || !['approve', 'return'].includes(p.decision) || !txtOk(p.reason)) return false;
    if (p.decision === 'return' && !String(p.reason || '').trim()) return false;
    if (p.days !== undefined && (!Array.isArray(p.days) || p.days.length > 63)) return false;
    return (p.days || []).every((x) => x && ISO_DAY.test(x.date || '') && x.date >= p.from && x.date <= p.to && typeof x.c === 'string' && x.c.length <= 12 && txtOk(x.note));
  }
  const tperReopenOk = (p) => tperOk(p) && typeof p.reason === 'string' && !!p.reason.trim() && p.reason.length <= 300;
  /** The period record of one person (null = draft: nothing sent yet). */
  const tperOf = (data, emp, from) => (data.tsPeriods || []).find((r) => r.emp === emp && r.from === from) || null;
  /** The record of the period that holds this day for this person. */
  const tperAt = (data, emp, date) => (data.tsPeriods || []).find((r) => r.emp === emp && date >= r.from && date <= r.to) || null;
  const tperStatus = (r) => (r && TPER_STATUSES.includes(r.status) ? r.status : 'draft');
  /** May the technician still change this day? Not once his period is sent, approved or locked. */
  const tdayOpen = (data, emp, date) => !TPER_CLOSED.includes(tperStatus(tperAt(data, emp, date))) && !isLocked(data, date, emp);
  /** Both layers of one person's period, day by day. diff = the technician recorded the day otherwise than the office. */
  function tperCompare(co, data, emp, per) {
    const tech = data.techTs?.[emp] || {}, off = data.ts?.[emp] || {};
    const days = per.days.map((date) => { const t = tech[date] || null, o = off[date] || null; return { date, tech: t, office: o, diff: !!t && t.c !== (o?.c || ''), locked: isLocked(data, date) }; });
    const count = (pick) => days.reduce((m, x) => { const c = pick(x); if (c) m[c] = (m[c] || 0) + 1; return m; }, {});
    return { from: per.from, to: per.to, days, diffs: days.filter((x) => x.diff).length, recorded: days.filter((x) => x.tech).length, techTotals: count((x) => x.tech?.c), officeTotals: count((x) => x.office?.c), rec: tperOf(data, per.emp || emp, per.from) };
  }
  /** The values "approve from the list" writes: office kept where both differ, empty office days filled from the technician
   *  (never inside a company lock: a closed payroll period keeps its official record). */
  const tperQuickDays = (cmp) => cmp.days.filter((x) => x.tech && !x.office && !x.locked).map((x) => ({ date: x.date, c: x.tech.c }));
  /** Periods waiting for a decision. */
  const pendingPeriods = (data) => (data.tsPeriods || []).filter((r) => r.status === 'submitted');
  /** People who use the phone app (a PIN, a technician record or a period) and whose last ended period was not sent. */
  function lateSubmitters(co, data, today, people = data.employees) {
    const uses = (e) => hasPin(e) || !!Object.keys(data.techTs?.[e.id] || {}).length || (data.tsPeriods || []).some((r) => r.emp === e.id);
    return people.filter((e) => e.active !== false && teamOf(e) !== 'office' && uses(e)).map((e) => {
      const cur = periodForEmployee(co, e, today), prev = periodForEmployee(co, e, D.add(cur.from, -1));
      return { e, per: prev, status: tperStatus(tperOf(data, e.id, prev.from)) };
    }).filter((x) => ['draft', 'returned'].includes(x.status) && !x.per.days.every((d) => isLocked(data, d, x.e.id)));
  }

  const pendingTsRequests = (data) => (data.tsRequests || []).filter((r) => r.status === 'Pending');
  const DEPT_DEF = {
    ops: { pages: ['notif', 'dashboard', 'smart', 'wbs', 'pob', 'timesheet', 'approvals', 'summary', 'analytics', 'whatsapp', 'io', 'crew', 'clients', 'settings'], readOnly: ['crew'], write: ['job/save', 'job/delete', 'job/thread', 'job/tbm', 'fleet/set', 'crew/status', 'ts/set', 'ts/bulk', 'lock/add', 'lock/remove', 'import/apply', 'wa/save', ...CRM_ACTIONS, 'jobu/save'], read: ['employees', 'jobs', 'ts', 'fleet', 'crewStatus', 'locks', 'preps', 'crewCerts', 'leaves', 'contracts', 'contacts', 'activities', 'jobUpdates', 'hseReports', 'tsRequests', 'techTs', 'tsPeriods'], limited: { crewCerts: ['id', 'emp', 'kind', 'expires'], leaves: ['id', 'emp', 'type', 'from', 'to', 'status'], contracts: ['id', 'client', 'code', 'name', 'start', 'end', 'status'] }, alerts: ['fleet', 'rotation', 'missing', 'ccert', 'leave', 'contract', 'crm', 'tper'] },
    workshop: { pages: ['notif', 'equipment', 'workshop', 'approvals', 'smart', 'settings'], readOnly: [], write: [...WS_ACTIONS, 'jobu/save'], read: ['employees', 'jobs', 'locks', 'assets', 'certs', 'maint', 'preps', 'jobUpdates', 'tsRequests', 'techTs', 'tsPeriods'], alerts: ['cert', 'maint', 'tper'] },
    hse: { pages: ['notif', 'hse', 'equipment', 'crew', 'smart', 'settings'], readOnly: ['equipment'], write: ['cert/save', 'cert/delete', 'job/tbm', 'ccert/save', 'ccert/import', ...HSE_ACTIONS], read: ['employees', 'jobs', 'ts', 'locks', 'assets', 'certs', 'maint', 'preps', 'crewCerts', 'jobUpdates', 'hseReports'], alerts: ['cert', 'ccert', 'hse'] },
    hr: { pages: ['notif', 'people', 'crew', 'payroll', 'timesheet', 'approvals', 'summary', 'settings'], readOnly: ['timesheet', 'summary', 'approvals'], write: ['emp/save', 'emp/delete', 'crew/status', 'import/apply', ...CREW_ACTIONS, 'payroll/save', 'payroll/delete', 'pay/import'], read: ['employees', 'jobs', 'ts', 'crewStatus', 'locks', 'crewCerts', 'leaves', 'payroll', 'tsRequests', 'techTs', 'tsPeriods'], alerts: ['ccert', 'leave'] },
    finance: { pages: ['notif', 'finance', 'clients', 'payroll', 'summary', 'analytics', 'timesheet', 'approvals', 'settings'], readOnly: ['summary', 'analytics', 'approvals'], write: ['lock/add', 'lock/remove', ...FIN_ACTIONS, ...CRM_ACTIONS], read: ['employees', 'jobs', 'ts', 'locks', 'contracts', 'invoices', 'payroll', 'contacts', 'activities', 'tsRequests', 'techTs', 'tsPeriods'], alerts: ['invoice', 'contract', 'crm'] },
    mgmt: { pages: '*', readOnly: [], write: '*', read: '*', alerts: '*' },
  };
  const deptOf = (x) => (DEPTS.includes(x?.dept) ? x.dept : 'mgmt');
  const deptDef = (dept) => DEPT_DEF[DEPTS.includes(dept) ? dept : 'mgmt'];
  const pageAllowed = (dept, page) => { const p = deptDef(dept).pages; return p === '*' || p.includes(page); };
  const pageReadOnly = (dept, page) => deptDef(dept).readOnly.includes(page);
  /** Pages of a department's section, in the order of `all` (the app's menu). */
  const deptPages = (dept, all) => all.filter((p) => pageAllowed(dept, p));
  const alertsForDept = (list, dept) => { const k = deptDef(dept).alerts; return k === '*' ? list : list.filter((a) => k.includes(a.kind)); };
  /** Action types a management actor may write (null = everything, i.e. admin). */
  function writeList(actor) {
    if (!actor || actor.role !== 'mgmt') return [];
    if (actor.level === 'admin') return null;
    if (actor.level !== 'supervisor') return [];
    const w = deptDef(deptOf(actor)).write;
    return w === '*' ? [...MGMT_WRITE.supervisor, ...WS_ACTIONS, ...CREW_ACTIONS, ...FIN_ACTIONS, ...CRM_ACTIONS, ...FIELD_ACTIONS, 'hsr/delete'] : w;
  }
  /** An import carries employees, jobs and day entries; each part needs its own right. */
  const importAllowed = (list, p = {}) => (!(p.employees || []).length || list.includes('emp/save')) && (!(p.jobs || []).length || list.includes('job/save')) && (!(p.entries || []).length || list.includes('ts/set') || list.includes('ts/bulk'));
  const canDo = (actor, type, payload) => {
    if (actor?.role === 'tech') return ['ts/set', 'tsreq/save', 'tday/set', 'tper/submit', 'leave/request', 'ccert/submit', 'jobu/save'].includes(type) && (!payload || payload.emp === actor.empId);
    if (type === 'tsreq/decide' || type === 'tper/decide') return actor?.role === 'mgmt' && (actor.level === 'admin' || actor.level === 'supervisor'); // per person: canDecide
    if (type === 'tper/reopen') return actor?.role === 'mgmt' && actor.level === 'admin';
    const list = writeList(actor);
    if (list === null) return true;
    return list.includes(type) && (type !== 'import/apply' || !payload || importAllowed(list, payload));
  };

  // ---------------------------------------------------------------- equipment & workshop (ERP stage 1)
  const ASSET_STATUSES = ['Available', 'On job', 'In maintenance', 'Quarantine', 'Retired'];
  const BLOCKED_STATUSES = ['In maintenance', 'Quarantine', 'Retired'];
  const CERT_KINDS = ['COC', 'Load test', 'NDT', 'Calibration', 'Inspection'];
  const MAINT_KINDS = ['Preventive', 'Corrective', 'Inspection'];
  const PREP_STATUSES = ['Requested', 'In prep', 'Ready', 'Dispatched', 'Returned'];
  const DEFAULT_PREP_CHECKLIST = ['Visual inspection', 'Function test', 'Certificates attached', 'Spares & consumables', 'Packed & tagged'];
  const assetById = (data, id) => (data.assets || []).find((a) => a.id === id) || null;
  const later = (a, b) => (!a ? b : !b ? a : a > b ? a : b);
  /** Valid certificate of each kind for an asset: a renewed certificate (newer issue date) replaces the older one. */
  function currentCerts(data, assetId) {
    const by = new Map();
    for (const c of (data.certs || []).filter((x) => x.assetId === assetId)) {
      const cur = by.get(c.kind);
      if (!cur || (c.issued || '') > (cur.issued || '') || ((c.issued || '') === (cur.issued || '') && (c.expires || '') > (cur.expires || ''))) by.set(c.kind, c);
    }
    return [...by.values()].sort((a, b) => (a.expires || '9999').localeCompare(b.expires || '9999'));
  }
  /** 'expired' | 'soon' | 'ok' for a certificate on a date (no expiry date = ok). */
  const certState = (cert, date, warnDays = 30) => { if (!cert?.expires) return 'ok'; const n = D.diff(date, cert.expires); return n < 0 ? 'expired' : n <= warnDays ? 'soon' : 'ok'; };
  /** Preventive maintenance: next due date from the latest record that sets one, else last preventive + interval. */
  function maintDue(data, asset) {
    const recs = (data.maint || []).filter((m) => m.assetId === asset.id).sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    const last = recs[recs.length - 1] || null;
    const lastPrev = [...recs].reverse().find((m) => m.kind === 'Preventive') || null;
    const withNext = [...recs].reverse().find((m) => m.nextDue) || null;
    const every = Number(asset.maintIntervalDays) || 0;
    const base = lastPrev?.date || asset.inService || null;
    const byInterval = every && base ? D.add(base, every) : null;
    const due = withNext && (!lastPrev || withNext.date >= lastPrev.date) ? withNext.nextDue : byInterval;
    return { last, lastPrev, due, every };
  }
  function maintSchedule(co, data, today) {
    const cfg = smartCfg(co);
    return (data.assets || []).filter((a) => a.status !== 'Retired').map((a) => {
      const m = maintDue(data, a);
      const days = m.due ? D.diff(today, m.due) : null;
      return { asset: a, ...m, days, flag: days === null ? 'NONE' : days < 0 ? 'OVERDUE' : days <= cfg.maintWarnDays ? 'DUE_SOON' : 'OK' };
    }).sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || String(a.asset.assetNo).localeCompare(String(b.asset.assetNo)));
  }
  /**
   * Problems with sending an asset out between `from` and `to`: level 'block' (status not usable, certificate expired)
   * or 'warn' (certificate expires before the job ends / soon, maintenance due, already on another open prep).
   */
  function assetIssues(co, data, asset, { from, to, prepId } = {}) {
    const cfg = smartCfg(co), out = [];
    if (!asset) return [{ level: 'block', key: 'ws.i.missing', vars: {} }];
    const end = to && to > from ? to : from;
    if (BLOCKED_STATUSES.includes(asset.status)) out.push({ level: 'block', key: 'ws.i.status', vars: { asset: asset.assetNo, status: asset.status } });
    for (const c of currentCerts(data, asset.id)) {
      if (!c.expires) continue;
      if (c.expires < from) out.push({ level: 'block', key: 'ws.i.certExpired', vars: { asset: asset.assetNo, kind: c.kind, date: c.expires } });
      else if (c.expires < end || D.diff(from, c.expires) <= cfg.certWarnDays) out.push({ level: 'warn', key: 'ws.i.certSoon', vars: { asset: asset.assetNo, kind: c.kind, date: c.expires } });
    }
    const m = maintDue(data, asset);
    if (m.due && m.due <= end) out.push({ level: 'warn', key: 'ws.i.maintDue', vars: { asset: asset.assetNo, date: m.due } });
    const other = (data.preps || []).find((p) => p.id !== prepId && !['Returned'].includes(p.status) && (p.assets || []).includes(asset.id));
    if (other) out.push({ level: 'warn', key: 'ws.i.busy', vars: { asset: asset.assetNo, job: (data.jobs.find((j) => j.id === other.jobId) || {}).wbs || other.jobId || '' } });
    return out;
  }
  /** Window a prep's assets must be fit for: from max(day, job start) to the job end. */
  function prepWindow(data, prep, day) {
    const job = data.jobs.find((j) => j.id === prep.jobId) || null;
    const from = later(day, job?.start) || day;
    return { job, from, to: later(from, job?.end || prep.due || null) };
  }
  function prepIssues(co, data, prep, day) {
    const w = prepWindow(data, prep, day);
    return (prep.assets || []).flatMap((id) => assetIssues(co, data, assetById(data, id), { ...w, prepId: prep.id }).map((x) => ({ ...x, assetId: id })));
  }
  const PREP_CHECKED = ['Ready', 'Dispatched']; // moving to these re-checks every asset

  // ---------------------------------------------------------------- technician month (ERP stage 1)
  /** One technician's month: days with code / rig / WBS, the jobs he worked (grouped by WBS) and the period totals. */
  function techMonth(co, data, empId, month) {
    const from = `${month}-01`;
    const days = [];
    for (let d = from; d.slice(0, 7) === month; d = D.add(d, 1)) days.push(d);
    const row = data.ts[empId] || {};
    const jobOn = (d) => data.jobs.find((j) => j.status !== 'Cancelled' && (j.crew || []).some((c) => c.emp === empId) && d >= j.start && d <= (j.end || '9999')) || null;
    const rows = days.map((d) => {
      const en = row[d] || null;
      const byWbs = en?.wbs ? (data.jobs.find((j) => j.wbs === en.wbs && (j.crew || []).some((c) => c.emp === empId)) || data.jobs.find((j) => j.wbs === en.wbs)) : null;
      const job = byWbs || (en && isWorked(co, en) ? jobOn(d) : null);
      const site = en?.site || job?.site || '';
      return { date: d, entry: en, wbs: en?.wbs || job?.wbs || '', site, job, worked: isWorked(co, en) };
    });
    const groups = new Map();
    for (const r of rows.filter((x) => x.worked && (x.wbs || x.site))) {
      const k = r.job ? `job:${r.job.id}` : r.wbs || `site:${r.site}`;
      const g = groups.get(k) || { wbs: r.job?.wbs || r.wbs, logged: r.wbs, site: r.site, client: r.job?.client || siteOf(co, r.site)?.client || '', job: r.job, from: r.date, to: r.date, days: 0 };
      g.to = r.date; g.days++; groups.set(k, g);
    }
    return { month, from, to: days[days.length - 1], days: rows, jobs: [...groups.values()].sort((a, b) => a.from.localeCompare(b.from)), totals: totals(co, data, empId, days) };
  }

  // ---------------------------------------------------------------- authorization
  const MGMT_WRITE = { supervisor: ['emp/save', 'emp/delete', 'job/save', 'job/delete', 'ts/set', 'ts/bulk', 'lock/add', 'lock/remove', 'import/apply', 'wa/save', 'job/thread', 'fleet/set', 'crew/status', 'job/tbm'], admin: '*' };
  const LOCAL = new Set(['prefs/set', 'outbox/ack', 'sync/status', 'sync/reset', 'alerts/merge', 'alerts/state']);
  // PIN changes stay in this device's store (cloud accounts keep their PIN on the server, never in the shared data)
  const PIN_ACTIONS = ['pin/set', 'pin/bulk'];
  function authorize(state, action, actor, today) {
    if (!actor || LOCAL.has(action.type)) return { ok: true };
    if (PIN_ACTIONS.includes(action.type)) { // a technician changes his own PIN; admins create and reset PINs
      if (actor.role === 'tech') return action.type === 'pin/set' && action.payload?.emp === actor.empId && !action.payload.must ? { ok: true } : { ok: false, error: 'forbidden' };
      return actor.role === 'mgmt' && actor.level === 'admin' ? { ok: true } : { ok: false, error: 'forbidden' };
    }
    if (actor.role === 'mgmt' && action.type === 'tper/decide') return canDecide(actor, empById(state.data[state.activeId], action.payload?.emp)) ? { ok: true } : { ok: false, error: 'forbidden' };
    if (actor.role === 'mgmt' && action.type === 'tper/reopen') return actor.level === 'admin' ? { ok: true } : { ok: false, error: 'forbidden' };
    if (actor.role === 'mgmt' && action.type === 'tsreq/decide') return canDecide(actor, empById(state.data[state.activeId], action.payload?.emp)) ? { ok: true } : { ok: false, error: 'forbidden' };
    if (actor.role === 'mgmt') return canDo(actor, action.type, action.payload) ? { ok: true } : { ok: false, error: 'forbidden' };
    if (actor.role === 'tech') {
      if (action.type === 'leave/request') return action.payload?.emp === actor.empId && (!action.payload.status || action.payload.status === 'Pending') ? { ok: true } : { ok: false, error: 'forbidden' };
      if (action.type === 'ccert/submit') return action.payload?.emp === actor.empId ? { ok: true } : { ok: false, error: 'forbidden' };
      if (action.type === 'jobu/save') return action.payload?.emp === actor.empId && (!action.payload.status || action.payload.status === 'Open') ? { ok: true } : { ok: false, error: 'forbidden' };
      // his own record of his days, and sending his period (never the office record, never a decision)
      if (action.type === 'tday/set' || action.type === 'tper/submit') return action.payload?.emp === actor.empId ? { ok: true } : { ok: false, error: 'forbidden' };
      const co = state.companies[state.activeId];
      if (action.type === 'tsreq/save') { // a change to one of his days is a request his supervisor or approver decides
        if (action.payload?.emp !== actor.empId) return { ok: false, error: 'forbidden' };
        const back = D.diff(action.payload.date, today);
        return back < 0 || back > (co.techWindowDays ?? 2) ? { ok: false, error: 'window' } : { ok: true };
      }
      if (action.type !== 'ts/set' || action.payload.emp !== actor.empId) return { ok: false, error: 'forbidden' };
      // direct entries: only Start / Finish of today on a working day; anything else needs approval
      const e = action.payload.entry || {};
      if (action.payload.date !== today) return { ok: false, error: 'window' };
      if (!(e.start || e.end) || !codeDef(co, e.c)?.worked) return { ok: false, error: 'needs-approval' };
      return { ok: true };
    }
    return { ok: false, error: 'forbidden' };
  }
  /** Is this day closed? Company locks close everyone; an approved period (lock with emp) closes that person only. */
  const isLocked = (data, date, emp) => data.locks.some((l) => (!l.emp || l.emp === emp) && date >= l.from && date <= l.to);

  // ---------------------------------------------------------------- reducer
  function reduce(state, action) {
    const s = state;
    const cid = s.activeId;
    const data = s.data[cid];
    const p = action.payload || {};
    const at = action.at;
    const co0 = () => s.companies[cid];
    const upsert = (arr, item) => { const i = arr.findIndex((x) => x.id === item.id); if (i >= 0) arr[i] = item; else arr.push(item); };
    switch (action.type) {
      case 'company/save': {
        const co = { ...p, updatedAt: at };
        if (Array.isArray(co.users)) co.users = co.users.map((u) => hidePin({ ...u }, false)); // office PINs are kept hashed only
        s.companies[co.id] = co;
        s.data[co.id] ??= emptyData();
        return { ok: true };
      }
      case 'company/activate':
        if (!s.companies[p.id]) return { ok: false, error: 'missing' };
        s.activeId = p.id; s.data[p.id] ??= emptyData(); return { ok: true };
      case 'company/delete':
        if (Object.keys(s.companies).length <= 1) return { ok: false, error: 'last' };
        delete s.companies[p.id]; delete s.data[p.id];
        if (s.activeId === p.id) s.activeId = Object.keys(s.companies)[0];
        return { ok: true };
      case 'prefs/set': Object.assign(s.prefs, p); return { ok: true };
      case 'alerts/merge': { // alerts this device was given (cloud) or made (one device); never synced
        const list = (data.alerts ??= []), byId = new Map(list.map((x, i) => [x.id, i]));
        const st = ((data.alertSt ??= {})[String(p.u || '-')] ??= {});
        for (const a of p.list || []) {
          if (!a || typeof a.id !== 'string' || !ISO_DAY_RE.test(a.day || '') || !ALERT_TYPES.includes(a.type)) continue;
          const { state, ...rec } = a;
          if (byId.has(a.id)) list[byId.get(a.id)] = rec; else { byId.set(a.id, list.length); list.push(rec); }
          if (ALERT_STATES.includes(state) && st[a.id] !== 'handled') st[a.id] = state;
        }
        if (p.today) { const cut = alertPruneDay(p.today); data.alerts = list.filter((x) => x.day >= cut); for (const k of Object.keys(data.alertSt)) data.alertSt[k] = Object.fromEntries(Object.entries(data.alertSt[k]).filter(([id]) => data.alerts.some((x) => x.id === id))); }
        return { ok: true };
      }
      case 'alerts/state': { // this user read / handled these alerts ("handled" stays handled)
        if (!ALERT_STATES.includes(p.state)) return { ok: false, error: 'invalid' };
        const st = ((data.alertSt ??= {})[String(p.u || '-')] ??= {});
        for (const id of p.ids || []) if (typeof id === 'string' && (p.state === 'handled' || st[id] !== 'handled')) st[id] = p.state;
        return { ok: true };
      }
      case 'emp/save': { // the sign-in PIN stays as it is on this device (set with pin/set, never through the employee form)
        const old = data.employees.find((e) => e.id === p.id), rec = hidePin({ ...p, updatedAt: at });
        if (!('pinHash' in p) && old?.pinHash) { rec.pinHash = old.pinHash; rec.pinMust = old.pinMust; }
        upsert(data.employees, rec); return { ok: true };
      }
      case 'pin/set': case 'pin/bulk': { // { emp, hash, must } or { items: [...] }: new PINs (hashed); must = change it at the next sign-in
        const items = action.type === 'pin/bulk' ? p.items || [] : [p];
        if (!items.every((it) => data.employees.some((x) => x.id === it?.emp) && typeof it.hash === 'string' && it.hash.startsWith('p1$'))) return { ok: false, error: 'invalid' };
        for (const it of items) { const e = data.employees.find((x) => x.id === it.emp); Reflect.deleteProperty(e, 'pin'); e.pinHash = it.hash; e.pinMust = !!it.must; e.pinAt = at; }
        return { ok: true };
      }
      case 'emp/delete': data.employees = data.employees.filter((e) => e.id !== p.id); delete data.ts[p.id]; return { ok: true };
      case 'job/save':
        // WBS is unique for planned jobs; FTS dispatch tickets (with a schedule) may repeat a rig's WBS
        if (p.wbs && !p.schedule && data.jobs.some((j) => j.wbs === p.wbs && j.id !== p.id && !j.schedule)) return { ok: false, error: 'duplicate' };
        upsert(data.jobs, { crew: [], sizes: [], equipment: [], ...p, updatedAt: at }); return { ok: true };
      case 'job/delete': data.jobs = data.jobs.filter((j) => j.id !== p.id); return { ok: true };
      case 'fleet/set': { // CD rig fleet record per site
        if (!p.site) return { ok: false, error: 'missing' };
        data.fleet ??= {};
        if (!p.rec) delete data.fleet[p.site]; else data.fleet[p.site] = { ...p.rec, updatedAt: at, by: action.by };
        return { ok: true };
      }
      case 'crew/status': { // manual crew-status override
        if (!p.emp) return { ok: false, error: 'missing' };
        data.crewStatus ??= {};
        if (!p.status) delete data.crewStatus[p.emp]; else data.crewStatus[p.emp] = { status: p.status, until: p.until || '', note: p.note || '', at, by: action.by };
        return { ok: true };
      }
      case 'job/tbm': { // toolbox meeting record per job
        const j = data.jobs.find((x) => x.id === p.jobId);
        if (!j) return { ok: false, error: 'missing' };
        j.tbm ??= [];
        if (p.remove) { j.tbm = j.tbm.filter((x) => x.id !== p.remove); return { ok: true }; }
        if (!p.tbm?.id) return { ok: false, error: 'missing' };
        const i = j.tbm.findIndex((x) => x.id === p.tbm.id);
        const rec = { ...p.tbm, attendees: [...(p.tbm.attendees || [])], at, by: action.by };
        if (i >= 0) j.tbm[i] = rec; else j.tbm.push(rec);
        return { ok: true };
      }
      case 'job/thread': { // dispatch message thread (FTS); attachment blobs stay on the device (IndexedDB), metadata syncs
        const j = data.jobs.find((x) => x.id === p.jobId);
        if (!j || !p.msg?.id) return { ok: false, error: 'missing' };
        j.thread ??= [];
        if (!j.thread.some((m) => m.id === p.msg.id)) j.thread.push({ id: p.msg.id, text: String(p.msg.text || ''), ...(p.msg.kind === 'hse' ? { kind: 'hse' } : {}), files: (p.msg.files || []).map(({ id, name, type, size }) => ({ id, name, type, size })), at, by: action.by });
        return { ok: true };
      }
      case 'ts/set': {
        if (isLocked(data, p.date, p.emp)) return { ok: false, error: 'locked' };
        const row = (data.ts[p.emp] ??= {});
        if (!p.entry) delete row[p.date];
        else row[p.date] = { ...p.entry, b: normAllow(p.entry.b), at, by: action.by };
        return { ok: true };
      }
      case 'ts/bulk': {
        let n = 0;
        for (const it of p.items) {
          if (isLocked(data, it.date, it.emp)) continue;
          const row = (data.ts[it.emp] ??= {});
          if (!it.entry) delete row[it.date]; else row[it.date] = { ...it.entry, b: normAllow(it.entry.b), at, by: action.by };
          n++;
        }
        return { ok: true, n };
      }
      case 'lock/add': if (!data.locks.some((l) => !l.emp && l.from === p.from && l.to === p.to)) data.locks.push({ from: p.from, to: p.to, by: action.by, at }); return { ok: true };
      case 'lock/remove': data.locks = data.locks.filter((l) => l.emp || !(l.from === p.from && l.to === p.to)); return { ok: true }; // a person's approved period stays locked
      case 'settings/save':
        data.settings = { ...data.settings, ...p, sync: { ...data.settings.sync, ...(p.sync || {}) }, wa: { ...data.settings.wa, ...(p.wa || {}), crew: { ...data.settings.wa.crew, ...(p.wa?.crew || {}) } } };
        return { ok: true };
      case 'wa/save':
        data.settings.wa = { ...data.settings.wa, ...p, crew: { ...data.settings.wa.crew, ...(p.crew || {}) } };
        return { ok: true };
      case 'outbox/ack': {
        const ids = new Set(p.ids);
        data.outbox = data.outbox.filter((a) => !ids.has(a.id));
        data.lastSync = at;
        if (p.cursor !== undefined && p.cursor !== null) data.syncCursor = p.cursor;
        if (p.rejected?.length) data.syncRejected = [...p.rejected.map((r) => ({ ...r, at })), ...(data.syncRejected || [])].slice(0, 50);
        return { ok: true };
      }
      case 'sync/reset': // switch of cloud user / re-download: drop pending local changes and the cursor
        data.outbox = p.keepOutbox ? data.outbox : [];
        data.syncCursor = p.cursor ?? null;
        data.syncRejected = [];
        if (p.cloudUser !== undefined) data.cloudUser = p.cloudUser;
        return { ok: true };
      case 'import/apply': {
        for (const e of p.employees || []) upsert(data.employees, e);
        for (const j of p.jobs || []) upsert(data.jobs, { crew: [], sizes: [], equipment: [], ...j, updatedAt: at });
        let n = (p.employees || []).length + (p.jobs || []).length;
        for (const it of p.entries || []) {
          if (isLocked(data, it.date, it.emp)) continue;
          (data.ts[it.emp] ??= {})[it.date] = { ...it.entry, b: normAllow(it.entry.b), at, by: action.by }; n++;
        }
        return { ok: true, n };
      }
      case 'eq/save': {
        const list = (data.assets ??= []);
        const no = String(p.assetNo || '').trim();
        if (!p.id || !no) return { ok: false, error: 'invalid' };
        if (list.some((a) => a.id !== p.id && String(a.assetNo).trim().toLowerCase() === no.toLowerCase())) return { ok: false, error: 'duplicate' };
        if (p.status && !ASSET_STATUSES.includes(p.status)) return { ok: false, error: 'invalid' };
        upsert(list, { status: 'Available', ...p, assetNo: no, updatedAt: at }); return { ok: true };
      }
      case 'ccert/save': {
        if (!p.id || !p.emp || !String(p.kind || '').trim()) return { ok: false, error: 'invalid' };
        if (p.expires && !D.valid(p.expires)) return { ok: false, error: 'invalid' };
        upsert((data.crewCerts ??= []), { files: [], ...p, kind: String(p.kind).trim(), updatedAt: at }); return { ok: true };
      }
      case 'ccert/submit': { // a technician's photo of his certificate; the office checks it (only the latest photo is kept)
        if (!p.id || !p.emp || !String(p.kind || '').trim() || !certPhotoOk(p.photo)) return { ok: false, error: 'invalid' };
        const list = (data.crewCerts ??= []), old = list.find((c) => c.id === p.id);
        if (old && old.emp !== p.emp) return { ok: false, error: 'forbidden' };
        const submitted = { at, by: action.by, photo: p.photo };
        upsert(list, old ? { ...old, submitted, updatedAt: at } : { id: p.id, emp: p.emp, kind: String(p.kind).trim(), number: '', issuer: '', issued: '', expires: '', files: [], submitted, updatedAt: at });
        return { ok: true };
      }
      case 'ccert/delete': data.crewCerts = (data.crewCerts || []).filter((c) => c.id !== p.id); return { ok: true };
      case 'tsreq/save': { // older phones: a day request becomes the technician's own record of that day
        if (!tsReqOk(p)) return { ok: false, error: 'invalid' };
        if (!tdayOpen(data, p.emp, p.date)) return { ok: false, error: 'closed' };
        ((data.techTs ??= {})[p.emp] ??= {})[p.date] = { c: p.entry.c, ...(p.note ? { note: String(p.note).slice(0, 300) } : {}), at: p.at || at, by: action.by };
        return { ok: true };
      }
      case 'tday/set': { // the technician's own record of one day — never the official record
        if (!tdayOk(p) || (p.c && !codeDef(co0(), p.c))) return { ok: false, error: 'invalid' };
        if (!tdayOpen(data, p.emp, p.date)) return { ok: false, error: 'closed' };
        const row = ((data.techTs ??= {})[p.emp] ??= {});
        if (!p.c) delete row[p.date];
        else row[p.date] = { c: p.c, ...(String(p.note || '').trim() ? { note: String(p.note).trim().slice(0, 300) } : {}), at, by: action.by };
        return { ok: true };
      }
      case 'tper/submit': { // "send my month": his days wait for his approver and he cannot change them
        if (!tperOk(p)) return { ok: false, error: 'invalid' };
        const list = (data.tsPeriods ??= []);
        let r = list.find((x) => x.id === p.id);
        if (TPER_CLOSED.includes(tperStatus(r))) return { ok: false, error: 'closed' };
        if (!r) { r = { id: p.id, emp: p.emp, from: p.from, to: p.to, status: 'draft', log: [] }; list.push(r); }
        Object.assign(r, { to: p.to, status: 'submitted', submittedAt: at, submittedBy: action.by, updatedAt: at });
        r.log = [...(r.log || []), { at, by: action.by, act: 'submit' }].slice(-50);
        return { ok: true };
      }
      case 'tper/decide': { // approve (chosen values → official record, period locked for him) or return with a reason
        if (!tperDecideOk(p)) return { ok: false, error: 'invalid' };
        const list = (data.tsPeriods ??= []);
        let r = list.find((x) => x.id === p.id);
        if (TPER_DONE.includes(tperStatus(r))) return { ok: false, error: 'stale' };
        if (p.decision === 'return' && tperStatus(r) !== 'submitted') return { ok: false, error: 'stale' };
        if (!r) { r = { id: p.id, emp: p.emp, from: p.from, to: p.to, status: 'draft', log: [] }; list.push(r); }
        const reason = String(p.reason || '').trim().slice(0, 300);
        if (p.decision === 'return') {
          Object.assign(r, { status: 'returned', reason, decidedAt: at, decidedBy: action.by, updatedAt: at });
          r.log = [...(r.log || []), { at, by: action.by, act: 'return', note: reason }].slice(-50);
          return { ok: true };
        }
        const c0 = co0(), tech = data.techTs?.[p.emp] || {}, row = (data.ts[p.emp] ??= {});
        const pick = new Map((p.days || []).map((x) => [x.date, x]));
        const changes = [];
        for (const date of D.range(p.from, p.to)) {
          const t = tech[date] || null, o = row[date] || null, x = pick.get(date), final = x ? x.c : o?.c || '';
          if (x && final !== (o?.c || '')) {
            if (isLocked(data, date, p.emp)) return { ok: false, error: 'locked' };
            if (final && !codeDef(c0, final)) return { ok: false, error: 'invalid' };
            const keep = final && o && codeDef(c0, final)?.worked && codeDef(c0, o.c)?.worked; // work → other work code: keep rig, WBS, times
            if (!final) delete row[date];
            else row[date] = { ...(keep ? o : {}), c: final, b: normAllow(keep ? o.b : []), at, by: action.by, approvedBy: action.by };
          }
          if (t && t.c !== final) changes.push({ date, tech: t.c, office: o?.c || '', final, note: String(x?.note || '').trim().slice(0, 300) });
        }
        const status = changes.length ? 'partial' : 'approved';
        Object.assign(r, { to: p.to, status, reason, changes, decidedAt: at, decidedBy: action.by, updatedAt: at });
        r.log = [...(r.log || []), { at, by: action.by, act: status, n: changes.length, ...(reason ? { note: reason } : {}) }].slice(-50);
        if (!data.locks.some((l) => l.emp === p.emp && l.from === p.from && l.to === p.to)) data.locks.push({ from: p.from, to: p.to, emp: p.emp, by: action.by, at });
        return { ok: true };
      }
      case 'tper/reopen': { // admin only, with a reason: the lock goes, the technician may correct and send again
        if (!tperReopenOk(p)) return { ok: false, error: 'invalid' };
        const r = (data.tsPeriods || []).find((x) => x.id === p.id);
        if (!r || !TPER_DONE.includes(r.status)) return { ok: false, error: 'stale' };
        const reason = p.reason.trim().slice(0, 300);
        data.locks = data.locks.filter((l) => !(l.emp === r.emp && l.from === r.from && l.to === r.to));
        Object.assign(r, { status: 'returned', reason, reopened: true, decidedAt: at, decidedBy: action.by, updatedAt: at });
        r.log = [...(r.log || []), { at, by: action.by, act: 'reopen', note: reason }].slice(-50);
        return { ok: true };
      }
      case 'tsreq/decide': { // approve (the day changes) or reject (it stays as it was)
        if (!tsDecideOk(p)) return { ok: false, error: 'invalid' };
        const r = (data.tsRequests || []).find((x) => x.id === p.id);
        if (!r || r.emp !== p.emp || r.date !== p.date) return { ok: false, error: 'invalid' };
        if (r.status !== 'Pending') return { ok: false, error: 'stale' };
        if (p.status === 'Approved') {
          if (isLocked(data, r.date)) return { ok: false, error: 'locked' };
          (data.ts[r.emp] ??= {})[r.date] = { ...r.entry, b: normAllow(r.entry.b), at, by: action.by, approvedBy: action.by };
        }
        Object.assign(r, { status: p.status, decidedBy: action.by, decidedAt: at, decisionNote: String(p.note || '').slice(0, 300), updatedAt: at });
        return { ok: true };
      }
      case 'jobu/save': { // a field update; the office may only change its status (Open → Done)
        if (!jobUpdateOk(p)) return { ok: false, error: 'invalid' };
        const list = (data.jobUpdates ??= []), old = list.find((u) => u.id === p.id);
        if (old && old.emp !== p.emp) return { ok: false, error: 'forbidden' };
        const { photo, ...rest } = p;
        const u = old ? { ...old, status: p.status || old.status, doneBy: p.status === 'Done' ? action.by : old.doneBy, doneAt: p.status === 'Done' ? at : old.doneAt, updatedAt: at }
          : { ...rest, ...(p.kind === 'progress' && photo ? { photo } : {}), hasPhoto: !!photo, status: p.status || 'Open', at: p.at || at, by: action.by, updatedAt: at };
        upsert(list, u);
        if (!old && p.kind === 'hse' && !(data.hseReports ??= []).some((r) => r.upd === p.id)) {
          data.hseReports.push({ id: `hsr_${p.id}`, upd: p.id, source: 'field', jobId: p.jobId, wbs: p.wbs || '', site: p.site || '', emp: p.emp, type: p.type, ...(p.note ? { description: String(p.note).slice(0, 2000) } : {}), photo: photo || null, at: u.at, by: action.by, status: 'Open', updatedAt: at });
        }
        return { ok: true };
      }
      case 'hsr/save': {
        const list = (data.hseReports ??= []), r = list.find((x) => x.id === p.id);
        const openActs = (x) => (x.actions || []).some((a) => !a.done);
        if (p.type === undefined) { // a review: status (and note) only
          if (!r || !hsrReviewOk(p)) return { ok: false, error: 'invalid' };
          if (p.status === 'Closed' && openActs(r)) return { ok: false, error: 'open-actions' };
          Object.assign(r, { status: p.status, note: String(p.note ?? r.note ?? '').slice(0, 500), reviewedBy: action.by, reviewedAt: at, updatedAt: at, ...(p.status === 'Closed' ? { closedBy: action.by, closedAt: at } : {}) });
          return { ok: true };
        }
        // the whole report, written or edited in the office (the HSE register)
        if (!hsrOk(p)) return { ok: false, error: p.status === 'Closed' && openActs(p) ? 'open-actions' : 'invalid' };
        const KEEP = ['upd', 'source', 'emp', 'photo', 'at', 'by'];
        const fromField = !!r?.upd;
        const status = p.status || r?.status || 'Open';
        const acts = (p.actions || []).map((a) => {
          const was = (r?.actions || []).find((x) => x.id === a.id);
          const done = !!a.done;
          return { id: a.id, text: String(a.text).trim(), owner: a.owner || '', due: a.due || '', done, ...(done ? { doneAt: was?.done ? was.doneAt || at : at, doneBy: was?.done ? was.doneBy || action.by : action.by } : {}) };
        });
        const next = { ...(r || {}), ...p, actions: acts, status, updatedAt: at, updatedBy: action.by };
        for (const k of ['ref', 'title', 'location', 'description', 'immediate', 'rootCause', 'note', 'reportedBy', 'jobId', 'wbs', 'site', 'emp', 'time', 'severity', 'category', 'injury', 'obs', 'lostDays']) if (next[k] === undefined || next[k] === null || next[k] === '') delete next[k];
        if (next.type !== 'incident') { delete next.injury; delete next.lostDays; }
        if (next.type !== 'observation') delete next.obs;
        if (r) { if (fromField) for (const k of KEEP) { if (r[k] === undefined) delete next[k]; else next[k] = r[k]; } }
        else Object.assign(next, { source: 'office', at, by: action.by, photo: p.photo || null });
        if (status !== 'Open' && (!r || r.status === 'Open')) Object.assign(next, { reviewedBy: action.by, reviewedAt: at });
        if (status === 'Closed' && r?.status !== 'Closed') Object.assign(next, { closedBy: action.by, closedAt: at });
        if (status !== 'Closed') { delete next.closedBy; delete next.closedAt; }
        upsert(list, next);
        return { ok: true };
      }
      case 'hsr/delete': { // only reports written in the office; a technician's report stays on record
        const list = data.hseReports || [], r = list.find((x) => x.id === p.id);
        if (!r) return { ok: false, error: 'missing' };
        if (r.upd) return { ok: false, error: 'field' };
        data.hseReports = list.filter((x) => x.id !== p.id);
        return { ok: true };
      }
      case 'ccert/import': {
        const cs = p.certs || [];
        for (const c of cs) if (!c || !c.id || !c.emp || !String(c.kind || '').trim()) return { ok: false, error: 'invalid' };
        for (const c of cs) upsert((data.crewCerts ??= []), { files: [], ...c, updatedAt: at });
        return { ok: true, n: cs.length };
      }
      case 'leave/request': case 'leave/save': {
        if (!p.id || !p.emp || !p.type || !D.valid(p.from) || !D.valid(p.to) || p.from > p.to) return { ok: false, error: 'invalid' };
        const list = (data.leaves ??= []);
        const old = list.find((l) => l.id === p.id);
        if (old && old.emp !== p.emp) return { ok: false, error: 'invalid' };
        if (action.type === 'leave/request') {
          if (old && old.status !== 'Pending') return { ok: false, error: 'decided' };
          upsert(list, { ...(old || {}), id: p.id, emp: p.emp, type: p.type, from: p.from, to: p.to, note: String(p.note || ''), status: 'Pending', requestedAt: old?.requestedAt || at, requestedBy: old?.requestedBy || action.by, updatedAt: at });
          return { ok: true };
        }
        const status = p.status || old?.status || 'Approved';
        if (!LEAVE_STATUSES.includes(status)) return { ok: false, error: 'invalid' };
        const decided = status !== 'Pending' && status !== old?.status;
        upsert(list, { ...(old || {}), ...p, status, requestedAt: old?.requestedAt || p.requestedAt || at, requestedBy: old?.requestedBy || p.requestedBy || action.by, ...(decided ? { decidedAt: at, decidedBy: action.by } : {}), updatedAt: at });
        return { ok: true };
      }
      case 'leave/decide': {
        const l = (data.leaves || []).find((x) => x.id === p.id);
        if (!l || !['Approved', 'Rejected', 'Cancelled'].includes(p.status)) return { ok: false, error: l ? 'invalid' : 'missing' };
        Object.assign(l, { status: p.status, decidedAt: at, decidedBy: action.by, decisionNote: String(p.note || ''), updatedAt: at });
        return { ok: true };
      }
      case 'leave/delete': data.leaves = (data.leaves || []).filter((l) => l.id !== p.id); return { ok: true };
      // ---- ERP stage 3: contracts, CRM, invoices, payroll
      case 'contract/save': {
        if (!p.id || !p.client || !String(p.code || '').trim()) return { ok: false, error: 'invalid' };
        if ((p.start && !D.valid(p.start)) || (p.end && !D.valid(p.end)) || (p.start && p.end && p.end < p.start) || (p.status && !CONTRACT_STATUSES.includes(p.status))) return { ok: false, error: 'invalid' };
        if ((p.rates || []).some((r) => !RATE_UNITS.includes(r.unit) || !(Number(r.price) >= 0))) return { ok: false, error: 'invalid' };
        const list = (data.contracts ??= []);
        if (list.some((c) => c.id !== p.id && c.client === p.client && low(c.code) === low(p.code))) return { ok: false, error: 'duplicate' };
        upsert(list, { status: 'Active', rates: [], files: [], ...p, code: String(p.code).trim(), updatedAt: at }); return { ok: true };
      }
      case 'contract/delete':
        if ((data.invoices || []).some((i) => invoiceLive(i) && i.contract === p.id)) return { ok: false, error: 'inuse' };
        data.contracts = (data.contracts || []).filter((c) => c.id !== p.id); return { ok: true };
      case 'contract/import': {
        const cs = p.contracts || [];
        for (const c of cs) if (!c || !c.id || !c.client || !String(c.code || '').trim() || (c.rates || []).some((r) => !RATE_UNITS.includes(r.unit))) return { ok: false, error: 'invalid' };
        for (const c of cs) upsert((data.contracts ??= []), { status: 'Active', rates: [], files: [], ...c, updatedAt: at });
        return { ok: true, n: cs.length };
      }
      case 'contact/save':
        if (!p.id || !p.client || !String(p.name || '').trim()) return { ok: false, error: 'invalid' };
        upsert((data.contacts ??= []), { ...p, updatedAt: at }); return { ok: true };
      case 'contact/delete': data.contacts = (data.contacts || []).filter((c) => c.id !== p.id); return { ok: true };
      case 'contact/import': {
        const cs = p.contacts || [];
        for (const c of cs) if (!c || !c.id || !c.client || !String(c.name || '').trim()) return { ok: false, error: 'invalid' };
        for (const c of cs) upsert((data.contacts ??= []), { ...c, updatedAt: at });
        return { ok: true, n: cs.length };
      }
      case 'activity/save':
        if (!p.id || !p.client || !D.valid(p.date) || (p.next && !D.valid(p.next)) || (p.kind && !ACTIVITY_KINDS.includes(p.kind))) return { ok: false, error: 'invalid' };
        upsert((data.activities ??= []), { kind: 'Call', done: false, ...p, by: p.by || action.by, updatedAt: at }); return { ok: true };
      case 'activity/delete': data.activities = (data.activities || []).filter((a) => a.id !== p.id); return { ok: true };
      case 'invoice/save': {
        if (!p.id || !String(p.no || '').trim() || !p.client || !D.valid(p.date) || (p.due && !D.valid(p.due)) || !INVOICE_STATUSES.includes(p.status || 'Draft')) return { ok: false, error: 'invalid' };
        if ((p.lines || []).some((l) => !Number.isFinite(Number(l.qty)) || !Number.isFinite(Number(l.price)))) return { ok: false, error: 'invalid' };
        const list = (data.invoices ??= []), old = list.find((i) => i.id === p.id);
        if (list.some((i) => i.id !== p.id && low(i.no) === low(p.no))) return { ok: false, error: 'duplicate' };
        if (old?.status === 'Cancelled') return { ok: false, error: 'locked' };
        // once issued, lines and amounts are fixed (cancel and re-issue to change them)
        if (old && old.status !== 'Draft' && (JSON.stringify(old.lines) !== JSON.stringify(p.lines) || Number(old.taxRate) !== Number(p.taxRate))) return { ok: false, error: 'locked' };
        upsert(list, { jobs: [], lines: [], ...p, payments: old?.payments || [], status: p.status || 'Draft', ...(p.status === 'Issued' && old?.status !== 'Issued' ? { issuedAt: at, issuedBy: action.by } : {}), updatedAt: at });
        return { ok: true };
      }
      case 'invoice/delete': {
        const i = (data.invoices || []).find((x) => x.id === p.id);
        if (i && (i.payments || []).length) return { ok: false, error: 'locked' };
        data.invoices = (data.invoices || []).filter((x) => x.id !== p.id); return { ok: true };
      }
      case 'invoice/pay': {
        const i = (data.invoices || []).find((x) => x.id === p.id), pm = p.payment || {};
        if (!i) return { ok: false, error: 'missing' };
        if (i.status !== 'Issued' || !pm.id || !D.valid(pm.date) || !(Number(pm.amount) > 0)) return { ok: false, error: 'invalid' };
        if ((i.payments || []).some((x) => x.id === pm.id)) return { ok: true }; // already recorded (sync replay)
        if (Number(pm.amount) > invoiceTotals(i).balance + 0.005) return { ok: false, error: 'over' };
        i.payments = [...(i.payments || []), { id: pm.id, date: pm.date, amount: money(pm.amount), ref: String(pm.ref || ''), by: action.by }];
        i.updatedAt = at; return { ok: true };
      }
      case 'invoice/import': {
        const xs = p.invoices || [];
        for (const i of xs) if (!i || !i.id || !String(i.no || '').trim() || !i.client || !INVOICE_STATUSES.includes(i.status || 'Draft')) return { ok: false, error: 'invalid' };
        for (const i of xs) upsert((data.invoices ??= []), { jobs: [], lines: [], payments: [], ...i, updatedAt: at });
        return { ok: true, n: xs.length };
      }
      case 'payroll/save': {
        if (!p.id || !D.valid(p.from) || !D.valid(p.to) || p.from > p.to) return { ok: false, error: 'invalid' };
        const list = (data.payroll ??= []), old = list.find((r) => r.id === p.id);
        if (old && old.status !== 'Draft') return { ok: false, error: 'locked' };
        upsert(list, { ...(old || { createdAt: at, createdBy: action.by }), ...p, lines: (p.lines || []).map(payCalc), status: 'Draft', updatedAt: at });
        return { ok: true };
      }
      case 'payroll/status': {
        let r = (data.payroll || []).find((x) => x.id === p.id);
        if (!r && p.run?.id === p.id) { (data.payroll ??= []).push(clone(p.run)); r = data.payroll[data.payroll.length - 1]; } // a technician receives only his own line
        if (!r || !PAYROLL_STATUSES.includes(p.status)) return { ok: false, error: r ? 'invalid' : 'missing' };
        const next = { Draft: ['Approved'], Approved: ['Paid', 'Draft'], Paid: [] }[r.status] || [];
        if (r.status !== p.status && !next.includes(p.status)) return { ok: false, error: 'invalid' };
        r.status = p.status; r.updatedAt = at;
        if (p.status === 'Approved') Object.assign(r, { approvedAt: at, approvedBy: action.by });
        if (p.status === 'Paid') Object.assign(r, { paidAt: p.paidOn || at, paidBy: action.by });
        return { ok: true };
      }
      case 'payroll/delete': {
        const r = (data.payroll || []).find((x) => x.id === p.id);
        if (r && r.status !== 'Draft') return { ok: false, error: 'locked' };
        data.payroll = (data.payroll || []).filter((x) => x.id !== p.id); return { ok: true };
      }
      case 'pay/import': {
        const items = p.items || [];
        for (const it of items) if (!it?.emp || !data.employees.some((e) => e.id === it.emp) || ['salary', 'dayRate', 'fixedAllow'].some((k) => it[k] !== undefined && !(Number(it[k]) >= 0))) return { ok: false, error: 'invalid' };
        for (const it of items) { const e = data.employees.find((x) => x.id === it.emp); for (const k of PAY_FIELDS) if (it[k] !== undefined) e[k] = it[k]; e.updatedAt = at; }
        return { ok: true, n: items.length };
      }
      case 'eq/import': { // a whole equipment sheet at once: assets (by id) and their certificates
        const list = (data.assets ??= []), cl = (data.certs ??= []);
        const as = p.assets || [], cs = p.certs || [];
        const low = (x) => String(x ?? '').trim().toLowerCase();
        const nos = new Map(list.map((a) => [low(a.assetNo), a.id]));
        for (const a of as) {
          if (!a || !a.id || !low(a.assetNo) || (a.status && !ASSET_STATUSES.includes(a.status))) return { ok: false, error: 'invalid' };
          const other = nos.get(low(a.assetNo));
          if (other && other !== a.id) return { ok: false, error: 'duplicate' };
          nos.set(low(a.assetNo), a.id);
        }
        const ids = new Set([...list.map((a) => a.id), ...as.map((a) => a.id)]);
        for (const c of cs) if (!c || !c.id || !ids.has(c.assetId) || !CERT_KINDS.includes(c.kind)) return { ok: false, error: 'invalid' };
        for (const a of as) upsert(list, { status: 'Available', ...a, assetNo: String(a.assetNo).trim(), updatedAt: at });
        for (const c of cs) upsert(cl, { ...c, updatedAt: at });
        return { ok: true, n: as.length + cs.length };
      }
      case 'eq/delete':
        data.assets = (data.assets || []).filter((a) => a.id !== p.id);
        data.certs = (data.certs || []).filter((c) => c.assetId !== p.id);
        data.maint = (data.maint || []).filter((m) => m.assetId !== p.id);
        for (const pr of data.preps || []) pr.assets = (pr.assets || []).filter((id) => id !== p.id);
        return { ok: true };
      case 'cert/save':
        if (!p.id || !p.assetId || !CERT_KINDS.includes(p.kind)) return { ok: false, error: 'invalid' };
        upsert((data.certs ??= []), { ...p, updatedAt: at }); return { ok: true };
      case 'cert/delete': data.certs = (data.certs || []).filter((c) => c.id !== p.id); return { ok: true };
      case 'maint/save':
        if (!p.id || !p.assetId || !p.date) return { ok: false, error: 'invalid' };
        upsert((data.maint ??= []), { kind: 'Preventive', ...p, updatedAt: at }); return { ok: true };
      case 'maint/delete': data.maint = (data.maint || []).filter((m) => m.id !== p.id); return { ok: true };
      case 'prep/save': {
        if (!p.id || !p.jobId || (p.status && !PREP_STATUSES.includes(p.status))) return { ok: false, error: 'invalid' };
        const preps = (data.preps ??= []);
        const prev = preps.find((x) => x.id === p.id);
        const next = { status: 'Requested', checklist: [], people: [], assets: [], ...p, updatedAt: at };
        // deterministic on every device: checked against the day the change was made (action.at), not the reader's today
        const day = String(at || '').slice(0, 10) || D.today();
        const recheck = PREP_CHECKED.includes(next.status) && prev?.status !== next.status;
        const added = new Set(next.assets.filter((id) => recheck || !(prev?.assets || []).includes(id)));
        const blocked = prepIssues(co0(), data, next, day).filter((x) => x.level === 'block' && added.has(x.assetId));
        if (blocked.length) return { ok: false, error: 'blocked-asset', issues: blocked };
        upsert(preps, next);
        if (next.status === 'Dispatched' && prev?.status !== 'Dispatched') {
          for (const a of (data.assets || []).filter((x) => next.assets.includes(x.id) && x.status === 'Available')) Object.assign(a, { status: 'On job', jobId: next.jobId, updatedAt: at });
        }
        if (next.status === 'Returned' && prev?.status !== 'Returned') {
          for (const a of (data.assets || []).filter((x) => next.assets.includes(x.id) && x.status === 'On job' && x.jobId === next.jobId)) Object.assign(a, { status: 'Available', jobId: null, updatedAt: at });
        }
        return { ok: true, issues: prepIssues(co0(), data, next, day).filter((x) => x.level === 'warn') };
      }
      case 'prep/delete': data.preps = (data.preps || []).filter((x) => x.id !== p.id); return { ok: true };
      default: return { ok: false, error: 'unknown-action' };
    }
  }

  // ---------------------------------------------------------------- store (localStorage-compatible + broadcast)
  const KEY_GLOBAL = 'ops:v1:global';
  const keyCo = (id) => `ops:v1:co:${id}`;
  const SYNCED = new Set([...TPER_ACTIONS, 'emp/save', 'emp/delete', 'job/save', 'job/delete', 'job/thread', 'fleet/set', 'crew/status', 'job/tbm', 'ts/set', 'ts/bulk', 'lock/add', 'lock/remove', 'import/apply', 'company/save', ...WS_ACTIONS, ...CREW_ACTIONS, ...FIN_ACTIONS, ...CRM_ACTIONS, ...FIELD_ACTIONS, 'hsr/delete', ...TSREQ_ACTIONS]);

  function readState(storage) {
    const g = storage.getItem(KEY_GLOBAL);
    if (!g) return null;
    const glob = JSON.parse(g);
    const st = { schema: glob.schema, activeId: glob.activeId, companies: glob.companies, prefs: glob.prefs || { lang: 'ar', theme: 'light' }, data: {} };
    for (const id of Object.keys(st.companies)) {
      const raw = storage.getItem(keyCo(id));
      st.data[id] = raw ? { ...emptyData(), ...JSON.parse(raw) } : emptyData();
    }
    return migrate(st);
  }
  function writeState(storage, st, onlyCo) {
    storage.setItem(KEY_GLOBAL, JSON.stringify({ schema: st.schema, activeId: st.activeId, companies: st.companies, prefs: st.prefs }));
    for (const id of onlyCo ? [onlyCo] : Object.keys(st.data)) storage.setItem(keyCo(id), JSON.stringify(st.data[id]));
  }
  /** Fill fields newer releases added; never replaces anything a company already has. */
  function migrateCompany(co) {
    const L0 = co.lists;
    if (!Array.isArray(L0.bonusCodes)) L0.bonusCodes = [];
    L0.bonusCodes.forEach((b) => { b.symbol ??= b.code; b.name ??= { en: b.code, ar: b.code }; b.requires ??= ['P']; b.roles ??= []; b.siteKinds ??= []; });
    if (!L0.bonusCodes.some((b) => b.code === 'MOVE')) L0.bonusCodes.push(MOVE_DEF());
    if (!Array.isArray(L0.tbmTemplates)) L0.tbmTemplates = clone(DEFAULT_TBM);
    if (!Array.isArray(L0.combos)) L0.combos = [];
    if (!L0.aliases || typeof L0.aliases !== 'object') L0.aliases = defaultScheme().aliases;
    if (!Array.isArray(L0.clients)) L0.clients = [];
    if (!Array.isArray(L0.sites)) L0.sites = [];
    if (!Array.isArray(L0.skills)) L0.skills = [];
    if (!Array.isArray(L0.crewCertKinds)) L0.crewCertKinds = [];
    if (!Array.isArray(L0.leaveTypes) || !L0.leaveTypes.length) L0.leaveTypes = DEFAULT_LEAVE_TYPES();
    if (!Number.isFinite(Number(L0.leaveDays))) L0.leaveDays = 30;
    co.finance = { ...DEFAULT_FINANCE(), ...(co.finance && typeof co.finance === 'object' ? co.finance : {}) };
    L0.attendanceCodes.forEach((c) => { c.symbol ??= c.code; });
    for (const u of co.users || []) hidePin(u, false); // office PINs saved in clear by older releases (no forced change)
    return co;
  }
  function migrate(st) {
    if (!st.schema) st.schema = 1;
    if (st.schema < 2) {
      // v1 → v2 (data saved by the first release): each company keeps the allowance codes it saved, as its own
      // allowances (key = symbol = the saved code). Saved entries are not rewritten.
      st.schema = 2;
    }
    for (const co of Object.values(st.companies || {})) migrateCompany(co); // fills new fields on partially-shaped profiles
    for (const d of Object.values(st.data || {})) for (const e of d?.employees || []) hidePin(e); // PINs saved in clear by older releases
    for (const d of Object.values(st.data || {})) { // per-day requests still waiting (older releases) become the technician's own records
      if (!d || d.tsreqMoved) continue;
      d.techTs ??= {}; d.tsPeriods ??= [];
      for (const r of d.tsRequests || []) if (r?.status === 'Pending' && typeof r.emp === 'string' && r.date && r.entry?.c) ((d.techTs[r.emp] ??= {})[r.date] ??= { c: r.entry.c, ...(r.note ? { note: r.note } : {}), at: r.at || '', by: r.by || '' });
      d.tsreqMoved = true;
    }
    return st;
  }

  function createStore({ storage, channel, deviceId = uid('dev'), now = () => new Date(), initial = () => seed(now()) } = {}) {
    let state = (storage && readState(storage)) || migrate(initial()); // a fresh demo is stored like any saved data (PINs hashed)
    const tab = uid('tab'); // tabs of one browser share the device id
    if (storage && !storage.getItem(KEY_GLOBAL)) writeState(storage, state);
    const subs = new Set();
    const notify = (meta) => subs.forEach((f) => f(state, meta));
    const persist = (cid, sig) => {
      if (!storage) return;
      try { writeState(storage, state, cid); } catch (e) { notify({ error: 'quota', detail: String(e) }); throw e; }
      channel?.postMessage?.({ type: 'changed', deviceId, tab, ...(sig ? { sig } : {}) });
    };
    function dispatch(action, actor) {
      const a = { id: action.id || uid('act'), at: action.at || now().toISOString(), by: action.by || actor?.name || actor?.empId || 'system', deviceId, ...action };
      const today = D.today(now());
      const auth = authorize(state, a, actor, today);
      if (!auth.ok) return auth;
      const next = clone(state);
      const res = reduce(next, a);
      if (!res.ok) return res;
      const cid = next.activeId;
      if (SYNCED.has(a.type)) {
        next.data[cid].outbox.push({ id: a.id, type: a.type, payload: a.payload, at: a.at, by: a.by, deviceId });
        next.data[cid].audit.unshift({ at: a.at, by: a.by, type: a.type });
        next.data[cid].audit.length = Math.min(next.data[cid].audit.length, 1000);
      }
      const al = actor?.role === 'tech' && !(next.data[cid].settings.sync.enabled && next.data[cid].settings.sync.target === 'supabase') ? alertOf(a) : null; // in the cloud the server makes the alert
      if (al) reduce(next, { type: 'alerts/merge', payload: { list: [al], today }, at: a.at });
      state = next;
      persist(a.type.startsWith('company/') || a.type === 'prefs/set' ? undefined : cid, SYNCED.has(a.type) ? liveSignal(a, deviceId) : null);
      notify({ action: a });
      return { ...res, ok: true, action: a };
    }
    function applyRemote(actions) {
      const next = clone(state);
      const data = next.data[next.activeId];
      const conflictsOut = [];
      let applied = 0;
      for (const a of actions) {
        if (a.type === 'ts/set') {
          const cur = data.ts[a.payload.emp]?.[a.payload.date];
          if (isLocked(data, a.payload.date, a.payload.emp)) { conflictsOut.push({ action: a, reason: 'locked' }); continue; }
          if (cur && cur.at && cur.at >= a.at) continue;
          const r = reduce(next, a); if (r.ok) applied++;
        } else if (['emp/save', 'job/save'].includes(a.type)) {
          const arr = a.type === 'emp/save' ? data.employees : data.jobs;
          const cur = arr.find((x) => x.id === a.payload.id);
          if (cur && cur.updatedAt && cur.updatedAt >= a.at) continue;
          if (reduce(next, a).ok) applied++;
        } else if (reduce(next, a).ok) applied++;
      }
      state = next;
      persist(next.activeId);
      notify({ remote: true });
      return { applied, conflicts: conflictsOut };
    }
    function replace(next) { state = migrate(clone(next)); persist(); notify({ replaced: true }); }
    /** Replace everything saved on this device (e.g. "Start empty"): also removes the stored data of companies that are gone. */
    function reset(next) {
      const gone = Object.keys(state.companies || {}).filter((id) => !next.companies[id]);
      if (storage) for (const id of gone) storage.removeItem(keyCo(id));
      replace(next);
    }
    function reload(sig) { if (storage) { const s = readState(storage); if (s) { const before = state; state = s; notify({ reloaded: true, sig, before }); } } }
    if (channel) channel.onmessage = (ev) => { if (ev?.data?.type === 'changed' && (ev.data.tab ? ev.data.tab !== tab : ev.data.deviceId !== deviceId)) reload(ev.data.sig); };
    return {
      get: () => state, dispatch, applyRemote, replace, reset, reload, deviceId,
      subscribe: (f) => { subs.add(f); return () => subs.delete(f); },
      co: () => state.companies[state.activeId], data: () => state.data[state.activeId],
    };
  }

  // ---------------------------------------------------------------- sync (REST / webhook / Power Automate / SharePoint via flow)
  // target 'supabase': POST {url}/functions/v1/ops-sync with the signed-in user's JWT (authHeaders), cursor paging,
  // snapshot on first pull, server-side rejections. Other targets: generic webhook body with optional bearer token.
  function createSync({ store, fetch: fetchImpl, deviceId, now = () => new Date(), authHeaders }) {
    let failures = 0, nextRetryMs = 0, last = null, busy = false;
    async function flush({ force = false, online = true } = {}) {
      const st0 = store.get();
      const cfg = st0.data[st0.activeId].settings.sync;
      if (!cfg.enabled || !cfg.url) return (last = { ok: false, reason: 'disabled' });
      if (!online) return (last = { ok: false, reason: 'offline' });
      if (busy) return { ok: false, reason: 'busy' };
      if (!force && nextRetryMs && Date.now() < nextRetryMs) return { ok: false, reason: 'backoff' };
      const sb = cfg.target === 'supabase';
      const url = sb ? `${cfg.url.replace(/\/+$/, '')}/functions/v1/ops-sync` : cfg.url;
      const dev = deviceId || store.deviceId;
      busy = true;
      let sent = 0, received = 0;
      const conflicts = [], rejected = [];
      let role = null, dept = null, rooms = null;
      try {
        let headers = { 'Content-Type': 'application/json' };
        if (sb) {
          try { headers = { ...headers, ...(await authHeaders()) }; } catch (e) { return (last = { ok: false, reason: 'auth', error: String(e.message || e) }); }
        } else if (cfg.token) headers.Authorization = `Bearer ${cfg.token}`;
        for (let page = 0; page < 20; page++) {
          const st = store.get();
          const cid = st.activeId;
          const d = st.data[cid];
          const outbox = page === 0 ? d.outbox.slice(0, 200) : [];
          const body = { app: 'ops', schema: SCHEMA, target: cfg.target, companyId: cid, company: L(st.companies[cid].name, 'en'), deviceId: dev, since: sb ? d.syncCursor : d.lastSync, sentAt: now().toISOString(), actions: outbox };
          const res = await fetchImpl(url, { method: 'POST', headers, body: JSON.stringify(body) });
          if (res.status === 401 || res.status === 403) { let j = {}; try { j = await res.json(); } catch { /* ignore */ } return (last = { ok: false, reason: res.status === 401 ? 'auth' : 'forbidden', error: j.error || `HTTP ${res.status}` }); }
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          let reply = {};
          try { reply = (await res.json()) || {}; } catch { reply = {}; }
          if (reply.snapshot) {
            const keep = { sync: { ...store.get().data[cid].settings.sync }, outbox: store.get().data[cid].outbox, cloudUser: store.get().data[cid].cloudUser, alerts: store.get().data[cid].alerts || [], alertSt: store.get().data[cid].alertSt || {} };
            const next = importSnapshot(store.get(), reply.snapshot, 'replace');
            next.data[cid].settings.sync = keep.sync;
            next.data[cid].outbox = keep.outbox;
            next.data[cid].cloudUser = keep.cloudUser;
            next.data[cid].alerts = keep.alerts; next.data[cid].alertSt = keep.alertSt;
            store.replace(next);
          }
          const remote = (reply.actions || []).filter((a) => reply.snapshot || a.deviceId !== dev);
          if (remote.length) { const m = store.applyRemote(remote); received += m.applied; conflicts.push(...m.conflicts); }
          store.dispatch({ type: 'outbox/ack', payload: { ids: outbox.map((a) => a.id), cursor: sb ? reply.cursor : undefined, rejected: reply.rejected || [] } });
          sent += outbox.length; rejected.push(...(reply.rejected || [])); role = reply.role || role; dept = reply.dept || dept; rooms = reply.rooms || rooms;
          if (!(sb && reply.hasMore) && !(page === 0 && store.get().data[cid].outbox.length && outbox.length === 200)) break;
        }
        failures = 0; nextRetryMs = 0;
        return (last = { ok: true, sent, received, conflicts, rejected, role, dept, rooms });
      } catch (e) {
        failures++;
        const delay = Math.min(5000 * 2 ** (failures - 1), 300000);
        nextRetryMs = Date.now() + delay;
        return (last = { ok: false, reason: 'error', error: String(e.message || e), retryInMs: delay });
      } finally { busy = false; }
    }
    return { flush, status: () => ({ failures, nextRetryMs: nextRetryMs ? Math.max(0, nextRetryMs - Date.now()) : 0, last }) };
  }

  // ---------------------------------------------------------------- IO: CSV
  const INJECT = /^[=+\-@\t\r]/;
  const csvCell = (v) => {
    let s = v == null ? '' : String(v);
    if (INJECT.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
    return /[",\r\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = (rows, { bom = true } = {}) => (bom ? '﻿' : '') + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
  function parseCsv(text) {
    let s = String(text);
    if (s.charCodeAt(0) === 0xfeff) s = s.slice(1);
    const first = s.split(/\r?\n/, 1)[0] || '';
    const count = (ch) => (first.match(new RegExp(`\\${ch}`, 'g')) || []).length;
    const sep = count(';') > count(',') ? ';' : count('\t') > count(',') ? '\t' : ',';
    const rows = []; let row = [], cell = '', q = false;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (q) {
        if (ch === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch;
      } else if (ch === '"') q = true;
      else if (ch === sep) { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && s[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
      else cell += ch;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows.filter((r) => r.some((c) => c !== '')).map((r) => r.map((c) => (c.startsWith("'") && INJECT.test(c.slice(1)) ? c.slice(1) : c)));
  }

  // ---------------------------------------------------------------- IO: SpreadsheetML (.xls) — opens natively in Excel, UTF-8 safe
  const xmlEsc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const xmlUnesc = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#10;/g, '\n').replace(/&amp;/g, '&');
  function xls({ company, lang = 'en', sheets }) {
    const ink = Brand.ink(company.colors.primary);
    const head = `<?xml version="1.0" encoding="UTF-8"?>\n<?mso-application progid="Excel.Sheet"?>\n<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet" xmlns:x="urn:schemas-microsoft-com:office:excel">\n<Styles>
<Style ss:ID="brand"><Font ss:Bold="1" ss:Size="14" ss:Color="${ink}"/><Interior ss:Color="${company.colors.primary}" ss:Pattern="Solid"/></Style>
<Style ss:ID="title"><Font ss:Bold="1" ss:Size="11"/></Style>
<Style ss:ID="hdr"><Font ss:Bold="1"/><Interior ss:Color="#E9EDF2" ss:Pattern="Solid"/><Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/></Borders></Style>
<Style ss:ID="txt"><NumberFormat ss:Format="@"/></Style>
</Styles>\n`;
    const body = sheets.map((sh) => {
      const cols = Math.max(sh.header?.length || 0, ...sh.rows.map((r) => r.length), 1);
      const cell = (v, style) => {
        const num = typeof v === 'number' && Number.isFinite(v);
        return `<Cell${style ? ` ss:StyleID="${style}"` : ''}><Data ss:Type="${num ? 'Number' : 'String'}">${xmlEsc(v)}</Data></Cell>`;
      };
      const rows = [
        `<Row ss:Height="22">${cell(`${L(company.name, lang)} — ${L(company.name, lang === 'ar' ? 'en' : 'ar')}`, 'brand')}${'<Cell ss:StyleID="brand"/>'.repeat(cols - 1)}</Row>`,
        `<Row>${cell(sh.title || sh.name, 'title')}</Row>`,
        '<Row/>',
        ...(sh.header ? [`<Row>${sh.header.map((h) => cell(h, 'hdr')).join('')}</Row>`] : []),
        ...sh.rows.map((r) => `<Row>${r.map((v) => cell(v, typeof v === 'number' ? '' : 'txt')).join('')}</Row>`),
      ];
      const frozen = sh.header ? 4 : 3;
      return `<Worksheet ss:Name="${xmlEsc(String(sh.name).slice(0, 31))}">\n<Table>${'<Column ss:Width="90"/>'.repeat(Math.min(cols, 2))}\n${rows.join('\n')}\n</Table>\n<WorksheetOptions xmlns="urn:schemas-microsoft-com:office:excel"><FreezePanes/><FrozenNoSplit/><SplitHorizontal>${frozen}</SplitHorizontal><TopRowBottomPane>${frozen}</TopRowBottomPane>${lang === 'ar' ? '<DisplayRightToLeft/>' : ''}</WorksheetOptions>\n</Worksheet>`;
    }).join('\n');
    return `${head}${body}\n</Workbook>\n`;
  }
  function parseXls(text) {
    const sheets = [];
    const wsRe = /<Worksheet[^>]*ss:Name="([^"]*)"[^>]*>([\s\S]*?)<\/Worksheet>/g;
    let m;
    while ((m = wsRe.exec(text))) {
      const rows = [];
      const rowRe = /<Row\b[^>]*?(?:\/>|>([\s\S]*?)<\/Row>)/g;
      let r;
      while ((r = rowRe.exec(m[2]))) {
        const cells = [];
        const cellRe = /<Cell\b([^>]*?)(?:\/>|>([\s\S]*?)<\/Cell>)/g;
        let c;
        while ((c = cellRe.exec(r[1] || ''))) {
          const idx = /ss:Index="(\d+)"/.exec(c[1]);
          if (idx) while (cells.length < Number(idx[1]) - 1) cells.push('');
          const d = /<Data[^>]*>([\s\S]*?)<\/Data>/.exec(c[2] || '');
          cells.push(d ? xmlUnesc(d[1]) : '');
        }
        rows.push(cells);
      }
      sheets.push({ name: xmlUnesc(m[1]), rows });
    }
    return sheets;
  }
  // Strip the branded preamble (title rows) before importing
  function tableFromSheet(rows) {
    const i = rows.findIndex((r) => r.filter((c) => c !== '').length >= 2);
    return i >= 0 ? rows.slice(i).filter((r) => r.some((c) => c !== '')) : [];
  }

  // ---------------------------------------------------------------- IO: tables (export) & import
  // Cell token = company code [@IN|@OUT], e.g. 'P', 'AL@OUT'. Without a company: raw keys.
  function encodeCell(e, co) {
    if (!e || !e.c) return '';
    if (!co) return `${e.c}${e.cty ? `@${e.cty}` : ''}${(e.b || []).map((b) => `+${b}`).join('')}`;
    return `${companyCode(co, e)}${e.cty ? `@${e.cty}` : ''}`;
  }
  function decodeCell(s, co) {
    const str = String(s ?? '').trim();
    if (!str) return null;
    let [head, rest = ''] = str.split('@');
    let cty = '', extra = [];
    if (rest) { const [c2, ...more] = rest.split('+'); cty = c2.trim().toUpperCase(); extra = more; }
    const [first, ...more] = head.split('+').map((x) => x.trim()).filter(Boolean);
    const tokens = [...more, ...extra].map((x) => x.trim()).filter(Boolean);
    if (!co) {
      const out = { c: first.toUpperCase() };
      if (cty) out.cty = cty;
      out.b = tokens.map((b) => b.toUpperCase());
      return out;
    }
    const base = parseCompanyCode(co, first) || { c: first.toUpperCase(), b: [], unknown: true };
    let b = [...base.b];
    for (const tk of tokens) { const k = parseAllowance(co, tk); if (k === null) return { c: base.c, b, badAllowance: tk }; b.push(...k); }
    b = [...new Set(b)];
    const order = co.lists.bonusCodes.map((x) => x.code);
    b.sort((x, y) => order.indexOf(x) - order.indexOf(y));
    const out = { c: base.c };
    if (cty) out.cty = cty;
    out.b = b;
    if (base.unknown) out.unknown = true;
    return out;
  }
  const HEADER_ALIASES = {
    empNo: ['employee id', 'emp id', 'id', 'id number', 'empid', 'emp no', 'employee no', 'رقم الموظف', 'الرقم الوظيفي', 'الرقم'],
    name: ['name', 'employee', 'full name', 'الاسم', 'اسم الموظف'],
    nameEn: ['name (english)', 'name en', 'english name', 'الاسم (إنجليزي)'],
    nameAr: ['name (arabic)', 'name ar', 'arabic name', 'الاسم (عربي)', 'الاسم بالعربي'],
    role: ['role', 'category', 'work site', 'worksite', 'الدور', 'الفئة'],
    position: ['position', 'job title', 'title', 'المسمى الوظيفي', 'الوظيفة'],
    rotation: ['rotation', 'الروتيشن', 'المناوبة'],
    department: ['department', 'company', 'dept', 'القسم', 'الإدارة'],
    area: ['area', 'region', 'المنطقة'],
    type: ['employment type', 'type', 'نوع التوظيف', 'النوع'],
    site: ['site', 'site / rig', 'rig', 'location', 'الموقع', 'الموقع / الحفار', 'الحفار'],
    client: ['client', 'العميل'],
    mobile: ['mobile', 'phone', 'whatsapp', 'الجوال', 'الهاتف'],
    nationality: ['nationality', 'الجنسية'],
    date: ['date', 'التاريخ'],
    code: ['code', 'attendance', 'status', 'الرمز', 'الحالة'],
    country: ['country', 'in/out', 'الدولة'],
    bonus: ['allowances', 'bonus', 'bonus codes', 'البدلات'],
  };
  const norm = (s) => String(s ?? '').trim().toLowerCase();
  function mapHeader(header) {
    const idx = {};
    header.forEach((h, i) => {
      const n = norm(h);
      for (const [k, al] of Object.entries(HEADER_ALIASES)) if (idx[k] === undefined && al.includes(n)) idx[k] = i;
    });
    return idx;
  }
  const hasArabic = (s) => /[؀-ۿ]/.test(s);

  function importEmployees(co, data, rows) {
    const table = tableFromSheet(rows);
    const [header, ...body] = table;
    const h = mapHeader(header || []);
    const pv = { add: [], update: [], reject: [] };
    body.forEach((r, i) => {
      const get = (k) => (h[k] !== undefined ? String(r[h[k]] ?? '').trim() : '');
      const empNo = get('empNo');
      if (!empNo) return pv.reject.push({ row: i + 2, reason: 'missing employee ID' });
      const nm = get('name');
      const name = { en: get('nameEn') || (nm && !hasArabic(nm) ? nm : ''), ar: get('nameAr') || (hasArabic(nm) ? nm : '') };
      if (!name.en && !name.ar) return pv.reject.push({ row: i + 2, reason: 'missing name' });
      // FTS writes FIELD / WORKSHOP and "DIRECT EMPLOYEE" / "CONSULTANT": match case-insensitively / by containment
      const rawRole = get('role'), rawType = get('type');
      const role = rawRole ? co.lists.roles.find((r) => r.toLowerCase() === rawRole.toLowerCase()) : '';
      const type = rawType ? co.lists.employmentTypes.find((t) => rawType.toLowerCase().includes(t.toLowerCase())) : '';
      if (rawRole && !role) return pv.reject.push({ row: i + 2, reason: `unknown role ${rawRole}` });
      if (rawType && !type) return pv.reject.push({ row: i + 2, reason: `unknown type ${rawType}` });
      const site = get('site') ? siteOf(co, co.lists.sites.find((s) => [s.code, s.name.en, s.name.ar].includes(get('site')))?.id || get('site')) : null;
      const existing = data.employees.find((e) => e.empNo === empNo);
      const emp = {
        ...(existing || { id: uid('emp'), active: true }), empNo,
        name: { en: name.en || existing?.name?.en || '', ar: name.ar || existing?.name?.ar || '' },
        role: role || existing?.role || 'Field', type: type || existing?.type || 'Direct',
        site: site?.id || existing?.site || '', client: get('client') || existing?.client || '',
        mobile: get('mobile') || existing?.mobile || '', nationality: get('nationality') || existing?.nationality || '',
        position: get('position') || existing?.position || '', rotation: get('rotation') || existing?.rotation || '',
        department: get('department') || existing?.department || '', area: get('area') || existing?.area || '',
      };
      (existing ? pv.update : pv.add).push(emp);
    });
    return pv;
  }

  function importTimesheet(co, data, rows) {
    const table = tableFromSheet(rows);
    const [header, ...body] = table;
    const h = mapHeader(header || []);
    const pv = { entries: [], errors: [] };
    const byNo = new Map(data.employees.map((e) => [e.empNo, e]));
    const validCodes = new Set(co.lists.attendanceCodes.map((c) => c.code));
    const validBonus = new Set(co.lists.bonusCodes.map((b) => b.code));
    const check = (cell, rowNo, date) => {
      const e = decodeCell(cell, co);
      if (!e) return null;
      if (e.unknown || !validCodes.has(e.c)) { pv.errors.push({ row: rowNo, date, reason: `unknown code ${String(cell).trim()}` }); return null; }
      if (e.badAllowance) { pv.errors.push({ row: rowNo, date, reason: `unknown allowance ${e.badAllowance}` }); return null; }
      if (e.cty && !['IN', 'OUT'].includes(e.cty)) { pv.errors.push({ row: rowNo, date, reason: `bad country ${e.cty}` }); return null; }
      const bad = e.b.find((b) => !validBonus.has(b));
      if (bad) { pv.errors.push({ row: rowNo, date, reason: `unknown allowance ${bad}` }); return null; }
      return e;
    };
    const dateCols = (header || []).map((x, i) => [String(x).trim(), i]).filter(([x]) => D.valid(x));
    if (dateCols.length) {
      body.forEach((r, i) => {
        const emp = byNo.get(String(r[h.empNo ?? 0] ?? '').trim());
        if (!emp) return pv.errors.push({ row: i + 2, reason: `unknown employee ${r[h.empNo ?? 0]}` });
        for (const [date, ci] of dateCols) {
          const e = check(r[ci], i + 2, date);
          if (e) pv.entries.push({ emp: emp.id, date, entry: e });
        }
      });
    } else if (h.date !== undefined && h.code !== undefined) {
      body.forEach((r, i) => {
        const emp = byNo.get(String(r[h.empNo ?? 0] ?? '').trim());
        if (!emp) return pv.errors.push({ row: i + 2, reason: `unknown employee ${r[h.empNo ?? 0]}` });
        const date = String(r[h.date] ?? '').trim();
        if (!D.valid(date)) return pv.errors.push({ row: i + 2, reason: `bad date ${date}` });
        let cell = String(r[h.code] ?? '').trim();
        const cty = h.country !== undefined ? String(r[h.country] ?? '').trim().toUpperCase() : '';
        if (cty && !cell.includes('@')) cell += `@${cty}`;
        const bon = h.bonus !== undefined ? String(r[h.bonus] ?? '').split(/[+,; ]+/).filter(Boolean) : [];
        if (bon.length) cell += bon.map((b) => `+${b}`).join('');
        const e = check(cell, i + 2, date);
        if (e) pv.entries.push({ emp: emp.id, date, entry: e });
      });
    } else pv.errors.push({ row: 1, reason: 'no date columns or Date/Code columns found' });
    return pv;
  }

  // exports — all built from the same Calc functions as the screens
  const empName = (e, lang) => L(e.name, lang);
  /** Search key: case, extra spaces, Arabic letter forms (أ إ آ ٱ ا, ة ه, ى ي), diacritics, tatweel and Arabic digits ignored. */
  const searchKey = (s) => arDigits(String(s ?? '')).normalize('NFKC').toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
    .replace(/\s+/g, ' ').trim();
  /** Does an employee match a sign-in search (Arabic or English name, or employee number)? */
  const personMatches = (e, q) => { const k = searchKey(q); if (!k) return true; return [e?.name?.en, e?.name?.ar, e?.empNo, typeof e?.name === 'string' ? e.name : ''].some((x) => searchKey(x).includes(k)); };
  function employeesTable(co, data, lang = 'en') {
    const H = lang === 'ar'
      ? ['رقم الموظف', 'الاسم (إنجليزي)', 'الاسم (عربي)', 'المسمى الوظيفي', 'الدور', 'نوع التوظيف', 'الروتيشن', 'القسم', 'المنطقة', 'الموقع', 'العميل', 'الجوال', 'الجنسية', 'نشط']
      : ['Employee ID', 'Name (English)', 'Name (Arabic)', 'Position', 'Role', 'Employment type', 'Rotation', 'Department', 'Area', 'Site', 'Client', 'Mobile', 'Nationality', 'Active'];
    return [H, ...data.employees.map((e) => [e.empNo, e.name.en, e.name.ar, e.position || '', e.role, e.type, e.rotation || '', e.department || '', e.area || '', siteOf(co, e.site)?.code || '', e.client || '', e.mobile || '', e.nationality || '', e.active === false ? 'No' : 'Yes'])];
  }
  function timesheetMatrix(co, data, days, lang = 'en', emps = data.employees) {
    return [[lang === 'ar' ? 'رقم الموظف' : 'Employee ID', lang === 'ar' ? 'الاسم' : 'Name', ...days], ...emps.map((e) => [e.empNo, empName(e, lang), ...days.map((d) => encodeCell(data.ts[e.id]?.[d], co))])];
  }
  function timesheetLong(co, data, days, lang = 'en', emps = data.employees) {
    const H = lang === 'ar' ? ['رقم الموظف', 'الاسم', 'التاريخ', 'الرمز', 'الدولة', 'البدلات', 'الموقع'] : ['Employee ID', 'Name', 'Date', 'Code', 'Country', 'Allowances', 'Site'];
    const rows = [H];
    for (const e of emps) for (const d of days) {
      const en = data.ts[e.id]?.[d];
      if (en) rows.push([e.empNo, empName(e, lang), d, companyCode(co, en), codeDef(co, en.c)?.trackCountry ? entryCountry(co, en) : '', '', siteOf(co, en.site)?.code || '']);
    }
    return rows;
  }
  /** Company-code columns in a stable order: each status symbol followed by its combinations (P, P-combos…, AL, …). */
  function symbolColumns(co) {
    const out = [];
    for (const c of co.lists.attendanceCodes) {
      out.push(c.symbol || c.code);
      for (const x of co.lists.combos || []) if (x.status === c.code && !out.includes(x.symbol)) out.push(x.symbol);
    }
    return out;
  }
  function summaryTable(co, data, days, lang = 'en', emps = data.employees) {
    const codes = symbolColumns(co);
    const bonus = co.lists.bonusCodes;
    const H = [lang === 'ar' ? 'رقم الموظف' : 'Employee ID', lang === 'ar' ? 'الاسم' : 'Name', lang === 'ar' ? 'النوع' : 'Type', ...codes, `${statusSym(co, 'AL')} IN`, `${statusSym(co, 'AL')} OUT`, `${statusSym(co, 'UL')} IN`, `${statusSym(co, 'UL')} OUT`,
      t(lang, 'ts.worked'), t(lang, 'ts.paid'), t(lang, 'ts.unpaid'), t(lang, 'ts.blank'), ...bonus.map((b) => `${b.symbol} (${L(b.name, lang)})`), t(lang, 'ts.rate')];
    const rows = emps.map((e) => {
      const tt = totals(co, data, e.id, days);
      return [e.empNo, empName(e, lang), e.type, ...codes.map((c) => tt.symbols[c] || 0), tt.country.AL?.IN ?? 0, tt.country.AL?.OUT ?? 0, tt.country.UL?.IN ?? 0, tt.country.UL?.OUT ?? 0,
        tt.worked, tt.paid, tt.unpaid, tt.blank, ...bonus.map((b) => tt.bonus[b.code] || 0), tt.attendanceRate === null ? '' : Math.round(tt.attendanceRate * 1000) / 10];
    });
    return [H, ...rows];
  }
  function jobsTable(co, data, lang = 'en') {
    const H = ['WBS', 'Client', 'Contract', 'Site', 'Sizes', 'Status', 'Start', 'End', 'Crew', 'Revenue', 'Hours', 'NPT', 'Joints'];
    return [H, ...data.jobs.map((j) => [j.wbs, j.client, j.contract || '', siteOf(co, j.site)?.code || '', (j.sizes || []).join(' / '), j.status, j.start || '', j.end || '',
      (j.crew || []).map((c) => empName(empById(data, c.emp) || { name: { en: c.emp } }, lang)).join('; '), j.revenue ?? '', j.hours ?? '', j.npt ?? '', j.joints ?? ''])];
  }

  // ---------------------------------------------------------------- IO: jobs from an Excel / CSV sheet (column mapping)
  // Each field lists the header names it recognises (English, Arabic, the old Field-Time-Sheet's and this app's own export).
  const JOB_COLUMNS = [
    { key: 'wbs', req: true, names: ['wbs', 'wbs no', 'wbs number', 'wbs / ticket', 'wbs/ticket', 'job', 'job no', 'job number', 'job wbs', 'ticket', 'رقم wbs', 'wbs رقم', 'رقم العمل'] },
    { key: 'site', names: ['site', 'rig', 'rig name', 'rig / site', 'location', 'well site', 'الموقع', 'الحفار', 'الحفارة'] },
    { key: 'client', names: ['client', 'customer', 'operator', 'العميل'] },
    { key: 'contract', names: ['contract', 'contract no', 'العقد'] },
    { key: 'sizes', names: ['sizes', 'size', 'pipe size', 'casing size', 'tubing size', 'المقاس', 'المقاسات'] },
    { key: 'status', names: ['status', 'state', 'job status', 'الحالة'] },
    { key: 'start', names: ['start', 'start date', 'date', 'schedule', 'scheduled', 'job date', 'from', 'البداية', 'التاريخ', 'من'] },
    { key: 'end', names: ['end', 'end date', 'finish', 'to', 'النهاية', 'إلى', 'الى'] },
    { key: 'crew', names: ['crew', 'crew ids', 'crew id', 'crew names', 'technicians', 'employees', 'team', 'الطاقم', 'الفريق'] },
    { key: 'jobCode', names: ['code', 'job code', 'day code', 'timesheet code', 'الرمز'] },
    { key: 'revenue', names: ['revenue', 'amount', 'value', 'total', 'الإيراد', 'المبلغ'] },
    { key: 'hours', names: ['hours', 'total hours', 'الساعات'] },
    { key: 'npt', names: ['npt', 'npt hours'] },
    { key: 'joints', names: ['joints', 'joints run', 'الوصلات'] },
    { key: 'notes', names: ['notes', 'note', 'remarks', 'comment', 'comments', 'ملاحظات'] },
  ];
  const hdrKey = (s) => String(s ?? '').trim().toLowerCase().replace(/[._:#]+/g, ' ').replace(/\s+/g, ' ').trim();
  /** First row (of the first 10) that has a recognisable WBS header, else the first non-empty row. */
  function jobHeaderRow(rows) {
    const wbs = JOB_COLUMNS[0].names;
    const i = rows.slice(0, 10).findIndex((r) => (r || []).some((c) => wbs.includes(hdrKey(c))));
    return i >= 0 ? i : Math.max(0, rows.findIndex((r) => (r || []).filter((c) => String(c ?? '').trim() !== '').length >= 2));
  }
  /** header cells → { field: column index } for every field whose name is recognised. */
  function guessJobColumns(header) {
    const map = {}, used = new Set();
    for (const f of JOB_COLUMNS) {
      const i = (header || []).findIndex((h, k) => !used.has(k) && f.names.includes(hdrKey(h)));
      if (i >= 0) { map[f.key] = i; used.add(i); }
    }
    return map;
  }
  const numOf = (v) => { const s = String(v ?? '').replace(/[^\d.,-]/g, '').replace(/,(?=\d{3}\b)/g, '').replace(',', '.'); return s === '' || Number.isNaN(Number(s)) ? undefined : Number(s); };
  const dateOf = (v) => { const s = String(v ?? '').trim(); return /^\d{5}(\.\d+)?$/.test(s) ? toIsoDate(Number(s)) : toIsoDate(s); };
  function jobStatusOf(v) {
    const s = String(v ?? '').trim().toLowerCase();
    if (!s) return '';
    const exact = JOB_STATUSES.find((x) => x.toLowerCase() === s);
    if (exact) return exact;
    if (/^(open|active|running|ongoing|in progress|جاري|مفتوح)/.test(s)) return 'In Progress';
    if (/^(closed|done|complete|finished|مكتمل|منتهي|مغلق)/.test(s)) return 'Completed';
    if (/^(plan|scheduled|upcoming|new|مخطط)/.test(s)) return 'Planned';
    if (/^(cancel|ملغ)/.test(s)) return 'Cancelled';
    if (/^(mobili|تحريك)/.test(s)) return 'Mobilizing';
    if (/^(standby|on hold|hold|انتظار)/.test(s)) return 'Standby';
    return null;
  }
  /**
   * Jobs sheet → preview. `map` is { field: column index } (default: guessJobColumns).
   * opts.canCreate: add unknown sites / clients to the company (admin); otherwise they are reported.
   * opts.tsCode: also add crew days to the timesheet with this company code, only on days still blank.
   * Rows with the same WBS are merged; a WBS that already exists updates that job (crew and sizes are added, not replaced).
   */
  function importJobs(co, data, rows, map, opts = {}) {
    const clean = (rows || []).map((r) => (r || []).map((c) => (c == null ? '' : String(c).trim())));
    const h = jobHeaderRow(clean);
    const header = clean[h] || [];
    const m = map || guessJobColumns(header);
    const body = clean.slice(h + 1).map((r, i) => ({ r, row: h + i + 2 })).filter(({ r }) => r.some((c) => c !== ''));
    const company = clone(co);
    const sites = company.lists.sites, clients = company.lists.clients;
    const pv = { header, map: m, headerRow: h + 1, rows: body.length, add: [], update: [], entries: [], errors: [], warnings: [], newSites: [], newClients: [], company: null, skippedDays: 0 };
    if (m.wbs === undefined || m.wbs < 0) { pv.errors.push({ row: h + 1, reason: 'choose the WBS column' }); return pv; }
    const get = (r, k) => (m[k] !== undefined && m[k] >= 0 ? String(r[m[k]] ?? '').trim() : '');
    const key = (s) => String(s || '').replace(/\s+/g, '').toUpperCase();
    const empIdx = new Map();
    for (const e of data.employees) {
      empIdx.set(`no:${String(e.empNo).toUpperCase()}`, e);
      for (const n of [e.name?.en, e.name?.ar]) if (n) empIdx.set(`nm:${n.trim().toLowerCase()}`, e);
    }
    const findEmp = (tok) => {
      const t = tok.trim(), id = /\(([^)]+)\)\s*$/.exec(t)?.[1];
      return empIdx.get(`no:${(id || t).toUpperCase()}`) || empIdx.get(`nm:${t.replace(/\s*\([^)]*\)\s*$/, '').toLowerCase()}`) || null;
    };
    const findSite = (txt, wbs) => {
      if (txt) { const k = key(txt); const s = sites.find((x) => [x.code, x.name.en, x.name.ar].some((n) => key(n) === k)); if (s) return s; }
      return wbs ? siteByWbs(company, wbs) : null;
    };
    const byWbs = new Map();
    for (const { r, row } of body) {
      const wbs = get(r, 'wbs');
      if (!wbs) { pv.errors.push({ row, reason: 'missing WBS' }); continue; }
      const prev = byWbs.get(wbs) || { wbs, rows: [], crew: new Set(), sizes: [] };
      prev.rows.push(row);
      // client first, so a new site can carry it
      const clientTxt = get(r, 'client');
      let client = '';
      if (clientTxt) {
        const k = key(clientTxt);
        const cl = clients.find((x) => key(x.code) === k || key(x.name.en) === k || key(x.name.ar) === k);
        if (cl) client = cl.code;
        else if (opts.canCreate) { clients.push({ id: `cl_${clientTxt.toLowerCase().replace(/\W+/g, '') || uid('x')}`, code: clientTxt, name: { en: clientTxt, ar: clientTxt }, contracts: [] }); pv.newClients.push(clientTxt); client = clientTxt; }
        else { pv.warnings.push({ row, reason: `unknown client ${clientTxt}` }); }
      }
      const siteTxt = get(r, 'site');
      let site = findSite(siteTxt, wbs);
      if (!site && siteTxt) {
        if (opts.canCreate) {
          site = { id: uid('st'), code: siteTxt, name: { en: siteTxt, ar: siteTxt }, kind: 'Rig', group: 'Rig', country: company.homeCountry || 'SA', client, wbs };
          sites.push(site); pv.newSites.push(siteTxt);
        } else pv.warnings.push({ row, reason: `unknown site ${siteTxt}` });
      }
      if (site) prev.site = site.id;
      if (client) prev.client = client; else if (!prev.client && site?.client) prev.client = site.client;
      for (const s of get(r, 'sizes').split(/\s*[,;|]\s*|\s+\/\s+|\s+and\s+/).map((x) => x.trim()).filter(Boolean)) { const z = ftsSize(company, s); if (!prev.sizes.includes(z)) prev.sizes.push(z); }
      const st = get(r, 'status');
      if (st) { const v = jobStatusOf(st); if (v) prev.status = v; else pv.warnings.push({ row, reason: `unknown status ${st} (kept as Planned)` }); }
      for (const k of ['start', 'end']) {
        const raw = get(r, k);
        if (!raw) continue;
        const d = dateOf(raw);
        if (d) prev[k] = k === 'start' ? (prev.start && prev.start < d ? prev.start : d) : (prev.end && prev.end > d ? prev.end : d);
        else pv.warnings.push({ row, reason: `bad date ${raw}` });
      }
      for (const tok of get(r, 'crew').split(/[;,\n|/]+/).map((x) => x.trim()).filter(Boolean)) {
        const e = findEmp(tok);
        if (e) prev.crew.add(e.id); else pv.warnings.push({ row, reason: `unknown crew member ${tok}` });
      }
      const code = get(r, 'jobCode');
      if (code) { const p = parseCompanyCode(company, code); if (p) prev.jobCode = companyCode(company, { c: p.c, b: p.b }); else pv.warnings.push({ row, reason: `unknown code ${code}` }); }
      for (const k of ['revenue', 'hours', 'npt', 'joints']) { const raw = get(r, k); if (raw) { const n = numOf(raw); if (n === undefined) pv.warnings.push({ row, reason: `${k} is not a number: ${raw}` }); else prev[k] = n; } }
      const contract = get(r, 'contract'); if (contract) prev.contract = contract;
      const notes = get(r, 'notes'); if (notes && !(prev.notes || '').includes(notes)) prev.notes = [prev.notes, notes].filter(Boolean).join('\n');
      byWbs.set(wbs, prev);
    }
    const tsParsed = opts.tsCode ? parseCompanyCode(company, opts.tsCode) : null;
    if (opts.tsCode && !tsParsed) pv.errors.push({ row: 0, reason: `unknown code ${opts.tsCode}` });
    const filled = new Set();
    for (const g of byWbs.values()) {
      const ex = data.jobs.find((j) => String(j.wbs) === String(g.wbs));
      const fields = Object.fromEntries(['client', 'contract', 'site', 'status', 'start', 'end', 'jobCode', 'revenue', 'hours', 'npt', 'joints', 'notes'].filter((k) => g[k] !== undefined && g[k] !== '').map((k) => [k, g[k]]));
      const crew = [...(ex?.crew || [])];
      for (const id of g.crew) if (!crew.some((c) => c.emp === id)) crew.push({ emp: id, role: '' });
      const sizes = [...new Set([...(ex?.sizes || []), ...g.sizes])];
      const job = ex
        ? { ...ex, ...fields, crew, sizes }
        : { id: uid('job'), wbs: g.wbs, client: '', contract: '', site: '', status: 'Planned', start: '', end: '', schedule: '', jobCode: '', notes: '', safety: '', equipment: [], ...fields, crew, sizes };
      (ex ? pv.update : pv.add).push(job);
      if (tsParsed && g.start && job.start && job.crew.length) { // only jobs whose sheet rows gave a date
        const to = job.end && job.end >= job.start ? job.end : job.start;
        const days = D.range(job.start, to).slice(0, 62);
        for (const c of job.crew) for (const date of days) {
          const k = `${c.emp}|${date}`;
          if (filled.has(k)) continue;
          if (data.ts?.[c.emp]?.[date] || isLocked(data, date, c.emp)) { pv.skippedDays++; continue; }
          filled.add(k);
          pv.entries.push({ emp: c.emp, date, entry: compact({ c: tsParsed.c, b: [...tsParsed.b], wbs: job.wbs, site: job.site, size: (job.sizes || [])[0] }) });
        }
      }
    }
    if (pv.newSites.length || pv.newClients.length) pv.company = company;
    return pv;
  }

  // ---------------------------------------------------------------- people: job skills & assessment, people import
  // Each person can carry job skills (the company's own list, co.lists.skills, starts empty) with a level and a note:
  // emp.skills = [{ skill, level: 'Trainee' | 'Competent' | 'Expert' | '' (not assessed), note }].
  const SKILL_LEVELS = ['Trainee', 'Competent', 'Expert'];
  const LEVEL_POINTS = { Trainee: 1, Competent: 2, Expert: 3 };
  const LEVEL_WORDS = {
    Trainee: ['1', 't', 'trainee', 'training', 'in training', 'beginner', 'junior', 'learner', 'apprentice', 'متدرب', 'تحت التدريب', 'مبتدئ'],
    Competent: ['2', 'c', 'competent', 'qualified', 'intermediate', 'skilled', 'certified', 'كفء', 'كفؤ', 'مؤهل', 'متوسط', 'ماهر'],
    Expert: ['3', 'e', 'expert', 'senior', 'advanced', 'master', 'lead', 'خبير', 'متقدم', 'محترف'],
  };
  /** Level text (English, Arabic or 1/2/3) → a SKILL_LEVELS value, '' when empty, null when not recognised. */
  function skillLevelOf(v) {
    const s = String(v ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (!s) return '';
    for (const [lv, words] of Object.entries(LEVEL_WORDS)) if (words.includes(s)) return lv;
    for (const [lv, words] of Object.entries(LEVEL_WORDS)) if (words.some((w) => w.length > 2 && s.startsWith(w))) return lv;
    return null;
  }
  const skillKey = (s) => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  /** The company's skill list plus any skill already recorded on a person (so nothing recorded is ever hidden). */
  function skillList(co, data) {
    const out = [...(co.lists.skills || [])];
    for (const e of data?.employees || []) for (const s of e.skills || []) if (s?.skill && !out.some((x) => skillKey(x) === skillKey(s.skill))) out.push(s.skill);
    return out;
  }
  /** Same skill name as written in the company list, when it is there. */
  const canonSkill = (co, name) => (co.lists.skills || []).find((x) => skillKey(x) === skillKey(name)) || String(name ?? '').trim().replace(/\s+/g, ' ');
  /** Clean a skills list: drop empty names, one entry per skill (the last one wins), valid level. */
  function normSkills(co, list) {
    const out = [];
    for (const s of list || []) {
      if (!s || !String(s.skill ?? '').trim()) continue;
      const lv = SKILL_LEVELS.includes(s.level) ? s.level : (skillLevelOf(s.level) || '');
      const item = { skill: canonSkill(co, s.skill), level: lv, note: String(s.note ?? '').trim() };
      const i = out.findIndex((x) => skillKey(x.skill) === skillKey(item.skill));
      if (i >= 0) out[i] = item; else out.push(item);
    }
    return out;
  }
  /** Imported skills over existing ones: same skill → new level / note (an empty note keeps the old note). */
  function mergeSkills(co, old, add) {
    const out = normSkills(co, old);
    for (const s of normSkills(co, add)) {
      const i = out.findIndex((x) => skillKey(x.skill) === skillKey(s.skill));
      if (i < 0) out.push(s);
      else out[i] = { skill: out[i].skill, level: s.level || out[i].level, note: s.note || out[i].note };
    }
    return out;
  }
  /**
   * "Tong operator: Expert (night shifts); Stabber - Trainee; CRT operator" → [{ skill, level, note }].
   * Parts are split by ; | newline (or commas outside brackets); level after ':' '=' ' - ' or as the last word(s).
   */
  function parseSkills(text) {
    const out = [], bad = [];
    for (let part of String(text ?? '').split(/[;|\n؛]+|[,،](?![^()]*\))/)) {
      part = part.trim();
      if (!part) continue;
      let note = '';
      const m = part.match(/^(.*?)\s*[([]([^)\]]*)[)\]]\s*$/);
      if (m) { part = m[1].trim(); note = m[2].trim(); }
      let skill = part, level = '';
      const sep = part.match(/^(.*?)\s*(?::|=|\s[-–]\s|\/)\s*(.+)$/);
      if (sep && skillLevelOf(sep[2]) !== null) { skill = sep[1]; level = skillLevelOf(sep[2]); }
      else {
        const w = part.split(/\s+/);
        for (const k of [2, 1]) {
          const tail = w.slice(-k).join(' ').toLowerCase();
          const lv = tail.length > 1 && w.length > k && Object.keys(LEVEL_WORDS).find((x) => LEVEL_WORDS[x].includes(tail));
          if (lv) { skill = w.slice(0, -k).join(' '); level = lv; break; }
        }
        if (sep && !level && /[:=]/.test(part)) { skill = sep[1]; bad.push(sep[2]); }
      }
      if (skill.trim()) out.push({ skill: skill.trim(), level, note });
    }
    return { skills: out, bad };
  }
  /** Skills of a person that are in `wanted` (names), best level first. */
  const skillsMatch = (emp, wanted) => (emp?.skills || []).filter((s) => (wanted || []).some((w) => skillKey(w) === skillKey(s.skill))).sort((a, b) => (LEVEL_POINTS[b.level] || 0) - (LEVEL_POINTS[a.level] || 0));

  const PEOPLE_COLUMNS = [
    { key: 'empNo', names: ['employee id', 'emp id', 'id', 'id number', 'id no', 'empid', 'emp no', 'employee no', 'employee number', 'staff id', 'staff no', 'badge', 'badge no', 'رقم الموظف', 'الرقم الوظيفي', 'الرقم', 'رقم الهوية الوظيفية'] },
    { key: 'name', req: true, names: ['name', 'employee', 'employee name', 'full name', 'staff name', 'technician', 'الاسم', 'اسم الموظف', 'الاسم الكامل', 'الموظف'] },
    { key: 'nameEn', names: ['name (english)', 'name en', 'english name', 'name english', 'الاسم (إنجليزي)', 'الاسم بالإنجليزي'] },
    { key: 'nameAr', names: ['name (arabic)', 'name ar', 'arabic name', 'name arabic', 'الاسم (عربي)', 'الاسم بالعربي'] },
    { key: 'role', names: ['role', 'category', 'work site', 'worksite', 'الدور', 'الفئة'] },
    { key: 'position', names: ['position', 'job title', 'title', 'designation', 'المسمى الوظيفي', 'الوظيفة', 'المسمى'] },
    { key: 'type', names: ['employment type', 'type', 'contract type', 'نوع التوظيف', 'النوع'] },
    { key: 'rotation', names: ['rotation', 'الروتيشن', 'المناوبة'] },
    { key: 'department', names: ['department', 'company', 'dept', 'القسم', 'الإدارة'] },
    { key: 'area', names: ['area', 'region', 'المنطقة'] },
    { key: 'site', names: ['site', 'site / rig', 'rig', 'location', 'الموقع', 'الموقع / الحفار', 'الحفار'] },
    { key: 'mobile', names: ['mobile', 'phone', 'whatsapp', 'mobile no', 'الجوال', 'الهاتف', 'رقم الجوال'] },
    { key: 'nationality', names: ['nationality', 'الجنسية'] },
    { key: 'skills', names: ['skills', 'skill set', 'skillset', 'job skills', 'competencies', 'competency', 'assessment', 'skills & levels', 'skills and levels', 'المهارات', 'التقييم', 'الكفاءات', 'المهارات والمستوى'] },
    { key: 'skill', names: ['skill', 'job skill', 'works as', 'trade', 'craft', 'job', 'المهارة', 'يعمل ك', 'يعمل كـ', 'المهنة', 'العمل'] },
    { key: 'level', names: ['level', 'skill level', 'grade', 'rating', 'المستوى', 'مستوى المهارة', 'الدرجة', 'التقدير'] },
    { key: 'note', names: ['note', 'notes', 'assessment note', 'skill note', 'remarks', 'comment', 'comments', 'ملاحظة', 'ملاحظات', 'ملاحظة التقييم'] },
  ];
  const EQUIP_COLUMNS = [
    { key: 'assetNo', req: true, names: ['asset no', 'asset number', 'asset', 'asset id', 'asset tag', 'tag', 'tag no', 'tag number', 'equipment no', 'equipment number', 'equipment id', 'item no', 'رقم الأصل', 'رقم المعدة', 'رقم الاصل', 'الرقم', 'رقم التعريف'] },
    { key: 'name', names: ['name', 'description', 'equipment', 'equipment name', 'item', 'asset name', 'asset description', 'الاسم', 'الوصف', 'اسم المعدة', 'المعدة', 'البيان'] },
    { key: 'type', names: ['type', 'category', 'equipment type', 'asset type', 'class', 'group', 'النوع', 'الفئة', 'نوع المعدة'] },
    { key: 'serial', names: ['serial', 'serial no', 'serial number', 's/n', 'sn', 'الرقم التسلسلي', 'الرقم المتسلسل', 'رقم تسلسلي', 'الرقم التسلسلى'] },
    { key: 'size', names: ['size', 'sizes', 'range', 'size range', 'المقاس', 'المقاسات'] },
    { key: 'maker', names: ['maker', 'manufacturer', 'make', 'brand', 'oem', 'vendor', 'الصانع', 'الشركة المصنعة', 'المصنع', 'الماركة'] },
    { key: 'model', names: ['model', 'model no', 'الموديل', 'الطراز'] },
    { key: 'location', names: ['location', 'base', 'yard', 'site', 'store', 'الموقع', 'المكان', 'المستودع'] },
    { key: 'status', names: ['status', 'condition', 'state', 'الحالة', 'الوضع'] },
    { key: 'certKind', names: ['certificate type', 'cert type', 'certificate kind', 'certificate', 'cert', 'نوع الشهادة', 'الشهادة'] },
    { key: 'certNo', names: ['certificate no', 'certificate number', 'cert no', 'cert number', 'certificate id', 'رقم الشهادة'] },
    { key: 'certIssued', names: ['issue date', 'issued', 'issued on', 'certificate date', 'cert date', 'inspection date', 'test date', 'تاريخ الإصدار', 'تاريخ الاصدار', 'تاريخ الفحص'] },
    { key: 'certExpires', names: ['expiry', 'expiry date', 'expires', 'expiration', 'expiration date', 'valid until', 'valid to', 'due date', 'cert expiry', 'certificate expiry', 'next inspection', 'تاريخ الانتهاء', 'الانتهاء', 'صالحة حتى', 'تاريخ انتهاء الشهادة'] },
    { key: 'certIssuer', names: ['issued by', 'issuer', 'inspector', 'inspection company', 'الجهة المصدرة', 'جهة الفحص'] },
    { key: 'maintIntervalDays', names: ['pm every', 'pm interval', 'pm days', 'maintenance interval', 'interval days', 'صيانة كل', 'دورة الصيانة'] },
    { key: 'notes', names: ['notes', 'note', 'remarks', 'comment', 'comments', 'ملاحظات', 'ملاحظة'] },
  ];
  /** header cells → { field: column index } by the column lists above (first match wins, each column used once). */
  function guessColumns(cols, header) {
    const map = {}, used = new Set();
    for (const f of cols) {
      const i = (header || []).findIndex((h, k) => !used.has(k) && f.names.includes(hdrKey(h)));
      if (i >= 0) { map[f.key] = i; used.add(i); }
    }
    return map;
  }
  /** First row (of the first 10) with at least `min` recognised headers; -1 when none. */
  function headerRowBy(cols, rows, min = 1) {
    let best = -1, n = 0;
    rows.slice(0, 10).forEach((r, i) => { const k = Object.keys(guessColumns(cols, r)).length; if (k >= min && k > n) { best = i; n = k; } });
    return best;
  }
  const cleanRows = (rows) => (rows || []).map((r) => (r || []).map((c) => (c == null ? '' : String(c).trim())));
  /** Next free employee IDs in the company's own style (prefix + number, e.g. E1014); E0001 for a first list. */
  function idMaker(data, taken = []) {
    const used = new Set([...data.employees.map((e) => String(e.empNo || '').toUpperCase()), ...taken.map((x) => String(x).toUpperCase())]);
    const pref = new Map();
    for (const e of data.employees) { const m = String(e.empNo || '').match(/^(.*?)(\d+)$/); if (m) { const p = pref.get(m[1]) || { n: 0, max: 0, w: 0 }; p.n++; p.max = Math.max(p.max, Number(m[2])); p.w = Math.max(p.w, m[2].length); pref.set(m[1], p); } }
    const top = [...pref.entries()].sort((a, b) => b[1].n - a[1].n)[0];
    const prefix = top ? top[0] : 'E', width = top ? top[1].w : 4;
    let next = top ? top[1].max + 1 : 1;
    return () => { let id; do { id = `${prefix}${String(next++).padStart(width, '0')}`; } while (used.has(id.toUpperCase())); used.add(id.toUpperCase()); return id; };
  }
  const sameName = (a, b) => skillKey(a) && skillKey(a) === skillKey(b);
  /**
   * People list (Excel / CSV rows) → preview, with job skills. Only a name is required: rows without an employee ID
   * match an existing person by name, else get a new ID in the company's style (flagged `generated`).
   * Skills come from a "skills" column ("Skill: Level (note); …") and/or skill / level / note columns
   * (also numbered: "Skill 2", "Level 2"). Unknown roles / types / levels are warnings, not rejections.
   * A sheet with a single unlabelled column is read as a list of names.
   * Returns { header, headerRow, map, rows: [{ row, emp, isNew, generated, warn }], add, update, reject, warnings, newSkills }.
   */
  function importPeople(co, data, rows, map) {
    const clean = cleanRows(rows);
    let h = headerRowBy(PEOPLE_COLUMNS, clean);
    let header = h >= 0 ? clean[h] : [];
    let m = map || guessColumns(PEOPLE_COLUMNS, header);
    if (!map && m.name === undefined && m.nameEn === undefined && m.nameAr === undefined) {
      // only names, without a header: the first non-empty column holds the names
      const firstRow = clean.findIndex((r) => r.some((c) => c !== ''));
      const col = firstRow >= 0 ? clean[firstRow].findIndex((c) => c !== '') : 0;
      h = -1; header = []; m = { ...m, name: col };
    }
    const extra = []; // numbered skill / level / note columns
    header.forEach((c, i) => {
      const k = hdrKey(c), sm = k.match(/^(?:skill|المهارة)\s*(\d+)$/), lm = k.match(/^(?:level|المستوى)\s*(\d+)$/), nm = k.match(/^(?:note|ملاحظة)\s*(\d+)$/);
      const n = sm?.[1] || lm?.[1] || nm?.[1];
      if (!n) return;
      const x = extra.find((e) => e.n === n) || (extra.push({ n }), extra[extra.length - 1]);
      if (sm) x.skill = i; else if (lm) x.level = i; else x.note = i;
    });
    const pv = { header, headerRow: h, map: m, rows: [], add: [], update: [], reject: [], warnings: [], newSkills: [] };
    const known = new Set((co.lists.skills || []).map(skillKey));
    const sheetIds = clean.slice(h + 1).map((r) => (m.empNo !== undefined ? r[m.empNo] : '')).filter(Boolean);
    const nextId = idMaker(data, sheetIds);
    const out = new Map(); // key → preview row (rows of the same person are merged)
    clean.slice(h + 1).forEach((r, i) => {
      if (!r.some((c) => c !== '')) return;
      const row = h + i + 2;
      const get = (k) => (m[k] !== undefined ? String(r[m[k]] ?? '').trim() : '');
      const warn = [];
      const nm = get('name');
      const name = { en: get('nameEn') || (nm && !hasArabic(nm) ? nm : ''), ar: get('nameAr') || (hasArabic(nm) ? nm : '') };
      let empNo = get('empNo');
      const byNo = empNo ? data.employees.find((e) => String(e.empNo).toUpperCase() === empNo.toUpperCase()) : null;
      if (!name.en && !name.ar && !byNo) return pv.reject.push({ row, reason: empNo ? `missing name (${empNo} is not on the list)` : 'missing name' });
      const rawRole = get('role'), rawType = get('type');
      const role = rawRole ? co.lists.roles.find((x) => x.toLowerCase() === rawRole.toLowerCase()) : '';
      const type = rawType ? co.lists.employmentTypes.find((t) => rawType.toLowerCase().includes(t.toLowerCase())) : '';
      if (rawRole && !role) warn.push(`unknown role ${rawRole}`);
      if (rawType && !type) warn.push(`unknown employment type ${rawType}`);
      const siteTxt = get('site');
      const site = siteTxt ? co.lists.sites.find((s) => [s.id, s.code, s.name.en, s.name.ar].some((x) => x && skillKey(x) === skillKey(siteTxt))) : null;
      if (siteTxt && !site) warn.push(`unknown site ${siteTxt}`);
      // skills
      const skills = [];
      if (get('skills')) { const p = parseSkills(get('skills')); skills.push(...p.skills); p.bad.forEach((b) => warn.push(`unknown level ${b}`)); }
      const one = (s, l, n) => {
        if (!s) return;
        const parsed = s.includes(';') || s.includes(':') ? parseSkills(s).skills : [{ skill: s, level: '', note: '' }];
        const lv = skillLevelOf(l);
        if (l && lv === null) warn.push(`unknown level ${l}`);
        parsed.forEach((x, k) => skills.push({ skill: x.skill, level: (k === 0 && lv) || x.level, note: (k === 0 && n) || x.note }));
      };
      one(get('skill'), get('level'), get('note'));
      for (const x of extra) one(x.skill !== undefined ? r[x.skill] : '', x.level !== undefined ? r[x.level] : '', x.note !== undefined ? r[x.note] : '');
      if (!get('skill') && !get('skills') && get('level')) warn.push('level without a skill');
      for (const s of skills) { const k = skillKey(s.skill); if (!known.has(k) && !pv.newSkills.some((x) => skillKey(x) === k)) pv.newSkills.push(s.skill.trim()); }
      // who is it?
      let existing = byNo;
      if (!empNo) {
        const byName = data.employees.filter((e) => (name.en && sameName(e.name?.en, name.en)) || (name.ar && sameName(e.name?.ar, name.ar)));
        if (byName.length === 1) existing = byName[0];
        else if (byName.length > 1) warn.push(`${byName.length} people with this name — a new ID was made`);
      }
      const key = existing ? `id:${existing.id}` : empNo ? `no:${empNo.toUpperCase()}` : `nm:${skillKey(name.en || name.ar)}`;
      const prev = out.get(key);
      if (prev) { // same person again: add skills, keep the first row's details
        prev.emp.skills = mergeSkills(co, prev.emp.skills, skills);
        prev.warn.push(...warn);
        return;
      }
      let generated = false;
      if (!empNo) { if (existing) empNo = existing.empNo; else { empNo = nextId(); generated = true; } }
      const base = existing || { id: uid('emp'), active: true };
      const emp = {
        ...base, empNo,
        name: { en: name.en || base.name?.en || '', ar: name.ar || base.name?.ar || '' },
        role: role || base.role || 'Field', type: type || base.type || co.lists.employmentTypes[0] || 'Direct',
        site: site?.id || base.site || '', mobile: get('mobile') || base.mobile || '', nationality: get('nationality') || base.nationality || '',
        position: get('position') || base.position || '', rotation: get('rotation') || base.rotation || '',
        department: get('department') || base.department || '', area: get('area') || base.area || '',
        skills: mergeSkills(co, base.skills, skills),
      };
      const pr = { row, emp, isNew: !existing, generated, warn };
      out.set(key, pr);
      pv.rows.push(pr);
    });
    for (const pr of pv.rows) { (pr.isNew ? pv.add : pv.update).push(pr.emp); pr.warn.forEach((w) => pv.warnings.push({ row: pr.row, msg: w })); }
    pv.generated = pv.rows.filter((x) => x.generated).length;
    return pv;
  }

  // ---------------------------------------------------------------- equipment import (asset register + certificates)
  const STATUS_WORDS = {
    Available: ['available', 'ready', 'in service', 'serviceable', 'ok', 'good', 'active', 'in stock', 'متاح', 'متاحة', 'جاهز', 'جاهزة', 'صالح', 'في المستودع'],
    'On job': ['on job', 'on-job', 'in use', 'deployed', 'rented', 'on rig', 'field', 'at rig', 'في العمل', 'بالموقع', 'على الحفار', 'مستخدم'],
    'In maintenance': ['in maintenance', 'maintenance', 'under maintenance', 'repair', 'under repair', 'workshop', 'servicing', 'صيانة', 'تحت الصيانة', 'إصلاح', 'اصلاح', 'في الورشة'],
    Quarantine: ['quarantine', 'hold', 'on hold', 'red tag', 'red tagged', 'failed', 'defective', 'damaged', 'not ok', 'حجر', 'معطل', 'معطلة', 'تالف', 'موقوف'],
    Retired: ['retired', 'scrap', 'scrapped', 'disposed', 'out of service', 'decommissioned', 'مستبعد', 'خردة', 'متقاعد', 'خارج الخدمة'],
  };
  function assetStatusOf(v) {
    const s = String(v ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (!s) return '';
    const exact = ASSET_STATUSES.find((x) => x.toLowerCase() === s);
    if (exact) return exact;
    for (const [st, words] of Object.entries(STATUS_WORDS)) if (words.includes(s)) return st;
    for (const [st, words] of Object.entries(STATUS_WORDS)) if (words.some((w) => w.length > 3 && s.startsWith(w))) return st;
    return null;
  }
  function certKindOf(v) {
    const s = String(v ?? '').trim().toLowerCase();
    if (!s) return '';
    const exact = CERT_KINDS.find((x) => x.toLowerCase() === s);
    if (exact) return exact;
    if (/^(coc|c\.o\.c|certificate of conformity|conformity|شهادة مطابقة|مطابقة)/.test(s)) return 'COC';
    if (/(load|proof|اختبار حمل|حمل)/.test(s)) return 'Load test';
    if (/^(ndt|mpi|mt|ut|dpi|pt|ultrasonic|magnetic|dye|فحص غير إتلافي|غير اتلافي)/.test(s)) return 'NDT';
    if (/(calib|معايرة)/.test(s)) return 'Calibration';
    if (/(insp|فحص|تفتيش)/.test(s)) return 'Inspection';
    return null;
  }
  /**
   * Equipment sheet → preview of the asset register. Columns are matched by header (Arabic or English); `map` overrides.
   * Rows update an asset with the same asset no., else the same serial; new assets need an asset no.
   * Rows of the same asset are merged (e.g. one row per certificate). Certificate type / no. / dates make a certificate:
   * the same asset + type + number (or + expiry when there is no number) updates it.
   * Returns { header, headerRow, map, add, update, certs: { add, update }, reject, warnings }.
   */
  function importEquipment(co, data, rows, map) {
    const clean = cleanRows(rows);
    const h = Math.max(0, headerRowBy(EQUIP_COLUMNS, clean));
    const header = clean[h] || [];
    const m = map || guessColumns(EQUIP_COLUMNS, header);
    const pv = { header, headerRow: h, map: m, add: [], update: [], certs: { add: [], update: [] }, reject: [], warnings: [] };
    if (m.assetNo === undefined && m.serial === undefined) { pv.reject.push({ row: h + 1, reason: 'no asset no. or serial column' }); return pv; }
    const assets = data.assets || [], certs = data.certs || [];
    const byKey = new Map(); // asset id → { asset, isNew }
    const lower = (x) => String(x ?? '').trim().toLowerCase();
    const FIELDS = ['name', 'type', 'serial', 'size', 'maker', 'model', 'location', 'notes'];
    clean.slice(h + 1).forEach((r, i) => {
      if (!r.some((c) => c !== '')) return;
      const row = h + i + 2;
      const get = (k) => (m[k] !== undefined ? String(r[m[k]] ?? '').trim() : '');
      const no = get('assetNo'), serial = get('serial');
      const pending = [...byKey.values()];
      let hit = (no && (pending.find((x) => lower(x.asset.assetNo) === lower(no)) || assets.find((a) => lower(a.assetNo) === lower(no))))
        || (serial && (pending.find((x) => lower(x.asset.serial) === lower(serial)) || assets.find((a) => lower(a.serial) === lower(serial))));
      if (hit && hit.asset) hit = hit.asset;
      if (!hit && !no) return pv.reject.push({ row, reason: serial ? `serial ${serial} not found and no asset no.` : 'missing asset no.' });
      const cur = hit ? (byKey.get(hit.id) || { asset: clone(hit), isNew: !assets.includes(hit) && !assets.some((a) => a.id === hit.id) }) : { asset: { id: uid('ast'), assetNo: no, status: 'Available' }, isNew: true };
      const a = cur.asset;
      if (hit && no && lower(a.assetNo) !== lower(no)) pv.warnings.push({ row, msg: `matched by serial ${serial}; asset no. kept as ${a.assetNo} (sheet: ${no})` });
      for (const f of FIELDS) if (get(f)) a[f] = get(f);
      const st = assetStatusOf(get('status'));
      if (st === null) pv.warnings.push({ row, msg: `unknown status ${get('status')} — kept ${a.status || 'Available'}` });
      else if (st) a.status = st;
      const every = numOf(get('maintIntervalDays'));
      if (get('maintIntervalDays') && !(every > 0)) pv.warnings.push({ row, msg: `PM interval ${get('maintIntervalDays')} is not a number` });
      else if (every > 0) a.maintIntervalDays = Math.round(every);
      // certificate
      const ck = get('certKind'), cn = get('certNo'), ci = get('certIssued'), ce = get('certExpires'), cb = get('certIssuer');
      if (ck || cn || ce || ci) {
        let kind = certKindOf(ck);
        if (kind === null || !kind) { pv.warnings.push({ row, msg: ck ? `unknown certificate type ${ck} — saved as Inspection` : 'certificate without a type — saved as Inspection' }); kind = 'Inspection'; }
        const issued = ci ? dateOf(ci) : '', expires = ce ? dateOf(ce) : '';
        if (ci && !issued) pv.warnings.push({ row, msg: `issue date ${ci} not understood` });
        if (ce && !expires) pv.warnings.push({ row, msg: `expiry date ${ce} not understood` });
        const same = (c) => c.assetId === a.id && c.kind === kind && (cn ? lower(c.number) === lower(cn) : !c.number && (c.expires || '') === (expires || ''));
        const inSheet = [...pv.certs.add, ...pv.certs.update].find(same);
        const old = inSheet || certs.find(same);
        const cert = { ...(old || { id: uid('crt'), assetId: a.id, files: [] }), kind, ...(cn ? { number: cn } : {}), ...(issued ? { issued } : {}), ...(expires ? { expires } : {}), ...(cb ? { issuer: cb } : {}) };
        if (inSheet) Object.assign(inSheet, cert);
        else (old ? pv.certs.update : pv.certs.add).push(cert);
      }
      byKey.set(a.id, cur);
    });
    for (const { asset, isNew } of byKey.values()) {
      const clash = assets.find((x) => x.id !== asset.id && lower(x.assetNo) === lower(asset.assetNo));
      if (clash) { pv.reject.push({ row: 0, reason: `asset no. ${asset.assetNo} already used` }); continue; }
      (isNew ? pv.add : pv.update).push(asset);
    }
    const ok = new Set([...pv.add, ...pv.update].map((a) => a.id));
    pv.certs.add = pv.certs.add.filter((c) => ok.has(c.assetId));
    pv.certs.update = pv.certs.update.filter((c) => ok.has(c.assetId));
    return pv;
  }
  /** Empty templates for the two imports (header + one example row; fictional values). */
  function peopleTemplate(lang = 'en') {
    return lang === 'ar'
      ? [['رقم الموظف', 'الاسم', 'الدور', 'المسمى الوظيفي', 'نوع التوظيف', 'الجوال', 'المهارة', 'المستوى', 'ملاحظة', 'المهارة 2', 'المستوى 2'], ['', 'مثال: أحمد', 'Field', '', 'Direct', '', 'مشغل تونغ', 'كفء', '', 'مساعد', 'خبير']]
      : [['Employee ID', 'Name', 'Role', 'Position', 'Employment type', 'Mobile', 'Skill', 'Level', 'Note', 'Skill 2', 'Level 2'], ['', 'Example Person', 'Field', '', 'Direct', '', 'Tong operator', 'Competent', '', 'Helper', 'Expert']];
  }
  function equipmentTemplate(lang = 'en') {
    return lang === 'ar'
      ? [['رقم الأصل', 'الاسم', 'النوع', 'الرقم التسلسلي', 'المقاس', 'الصانع', 'الموديل', 'الموقع', 'الحالة', 'نوع الشهادة', 'رقم الشهادة', 'تاريخ الإصدار', 'تاريخ الانتهاء'], ['EX-001', 'مثال', 'Power tong', 'SN-0000', '9 5/8"', '', '', 'الورشة', 'متاح', 'COC', 'C-0000', '2026-01-01', '2027-01-01']]
      : [['Asset no.', 'Name', 'Type', 'Serial no.', 'Size', 'Maker', 'Model', 'Location', 'Status', 'Certificate type', 'Certificate no.', 'Issue date', 'Expiry date'], ['EX-001', 'Example asset', 'Power tong', 'SN-0000', '9 5/8"', '', '', 'Workshop', 'Available', 'COC', 'C-0000', '2026-01-01', '2027-01-01']];
  }

  // ---------------------------------------------------------------- ERP stage 2: crew certificates & leave
  // data.crewCerts = [{ id, emp, kind, number, issued, expires, issuer, files }] — kinds are the company's own list
  // (co.lists.crewCertKinds, starts empty). data.leaves = [{ id, emp, type, from, to, note, status, requestedAt,
  // requestedBy, decidedAt, decidedBy, decisionNote }]. Leave types: co.lists.leaveTypes; yearly days: co.lists.leaveDays
  // (or emp.leaveDays for one person).
  const LEAVE_STATUSES = ['Pending', 'Approved', 'Rejected', 'Cancelled'];
  const DEFAULT_LEAVE_TYPES = () => [
    { key: 'Annual', name: { en: 'Annual leave', ar: 'إجازة سنوية' }, code: 'AL', deduct: true },
    { key: 'Sick', name: { en: 'Sick leave', ar: 'إجازة مرضية' }, code: 'SL', deduct: false },
    { key: 'Emergency', name: { en: 'Emergency leave', ar: 'إجازة طارئة' }, code: 'AL', deduct: true },
    { key: 'Unpaid', name: { en: 'Unpaid leave', ar: 'إجازة بدون راتب' }, code: 'UL', deduct: false },
  ];
  const CCERT_DAYS = [60, 30, 7];
  const leaveTypeOf = (co, key) => (co.lists.leaveTypes || []).find((x) => x.key === key) || { key, name: { en: key, ar: key }, code: 'AL', deduct: false };
  const overlapDays = (a1, a2, b1, b2) => { const s = a1 > b1 ? a1 : b1, e = a2 < b2 ? a2 : b2; return s <= e ? D.diff(s, e) + 1 : 0; };
  const leaveDays = (lv) => (D.valid(lv?.from) && D.valid(lv?.to) && lv.from <= lv.to ? D.diff(lv.from, lv.to) + 1 : 0);
  /** Approved leave of a person covering a date (with { pending: true } also pending requests). */
  const leaveOn = (data, empId, date, { pending = false } = {}) => (data.leaves || []).find((l) => l.emp === empId && (l.status === 'Approved' || (pending && l.status === 'Pending')) && date >= l.from && date <= l.to) || null;
  /** Leave balance of a person for a calendar year: entitlement, approved days that count, pending days, remaining. */
  function leaveBalance(co, data, emp, year) {
    const from = `${year}-01-01`, to = `${year}-12-31`;
    const entitlement = Number.isFinite(Number(emp?.leaveDays)) && emp?.leaveDays !== '' && emp?.leaveDays != null ? Number(emp.leaveDays) : Number(co.lists.leaveDays ?? 30);
    const r = { year, entitlement, taken: 0, pending: 0, other: 0, byType: {} };
    for (const l of (data.leaves || []).filter((x) => x.emp === emp?.id)) {
      const n = overlapDays(l.from, l.to, from, to);
      if (!n) continue;
      const tp = leaveTypeOf(co, l.type);
      if (l.status === 'Approved') { r.byType[l.type] = (r.byType[l.type] || 0) + n; if (tp.deduct) r.taken += n; else r.other += n; }
      else if (l.status === 'Pending' && tp.deduct) r.pending += n;
    }
    r.remaining = r.entitlement - r.taken;
    return r;
  }
  const jobRange = (j) => { const s = String(j.schedule || j.start || '').slice(0, 10); const e = String(j.end || '').slice(0, 10) || s; return [s, e]; };
  /** Open jobs a leave clashes with (the person is on the crew and the dates overlap). */
  function leaveClashes(co, data, lv) {
    return (data.jobs || []).filter((j) => !['Cancelled', 'Completed'].includes(j.status) && (j.crew || []).some((c) => (c.emp || c) === lv.emp) && (() => { const [s, e] = jobRange(j); return D.valid(s) && overlapDays(s, D.valid(e) ? e : s, lv.from, lv.to) > 0; })());
  }
  /** Certificate state on a date: none (no expiry), ok, d60 / d30 / d7 (expires within), expired. */
  /** A certificate photo a technician may send: a compressed image as a data URL (about 300 KB at most). */
  const CERT_PHOTO_MAX = 450000;
  const certPhotoOk = (x) => typeof x === 'string' && x.length <= CERT_PHOTO_MAX && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(x);
  function ccertState(c, today) {
    if (!c?.expires || !D.valid(c.expires)) return 'none';
    const n = D.diff(today, c.expires);
    if (n < 0) return 'expired';
    for (const d of [...CCERT_DAYS].sort((a, b) => a - b)) if (n <= d) return `d${d}`;
    return 'ok';
  }
  /** A person's current certificate of each kind (the latest expiry / issue wins). */
  function crewCertsOf(data, empId) {
    const by = new Map();
    for (const c of (data.crewCerts || []).filter((x) => x.emp === empId)) {
      const cur = by.get(skillKey(c.kind));
      const rank = (x) => (!x.expires && !x.issued && x.submitted && !x.submitted.checked ? '0' : `${x.expires || '9999-12-31'}|${x.issued || ''}|${x.updatedAt || ''}`); // no expiry = never expires; an unchecked phone photo never hides a real certificate
      if (!cur || rank(c) > rank(cur)) by.set(skillKey(c.kind), c);
    }
    return [...by.values()].sort((a, b) => String(a.kind).localeCompare(String(b.kind)));
  }
  /**
   * Why a person should not (or only carefully) be dispatched from..to: approved leave (or pending), certificates that
   * are expired on the first day or expire before the last day. [{ kind: 'leave' | 'leave-pending' | 'ccert-expired' | 'ccert-during', … }]
   */
  function crewIssues(co, data, empId, from, to = from) {
    const out = [];
    for (const l of (data.leaves || []).filter((x) => x.emp === empId && ['Approved', 'Pending'].includes(x.status) && overlapDays(x.from, x.to, from, to) > 0)) out.push({ kind: l.status === 'Approved' ? 'leave' : 'leave-pending', leave: l });
    for (const c of crewCertsOf(data, empId)) {
      if (!c.expires || !D.valid(c.expires)) continue;
      if (c.expires < from) out.push({ kind: 'ccert-expired', cert: c });
      else if (c.expires <= to) out.push({ kind: 'ccert-during', cert: c });
    }
    return out;
  }
  const CCERT_COLUMNS = [
    { key: 'empNo', names: PEOPLE_COLUMNS[0].names },
    { key: 'name', names: PEOPLE_COLUMNS[1].names },
    { key: 'kind', req: true, names: ['certificate', 'certificate type', 'cert type', 'type', 'course', 'training', 'certification', 'نوع الشهادة', 'الشهادة', 'الدورة', 'التدريب', 'النوع'] },
    { key: 'number', names: ['certificate no', 'certificate number', 'cert no', 'cert number', 'number', 'card no', 'رقم الشهادة', 'الرقم', 'رقم البطاقة'] },
    { key: 'issued', names: ['issue date', 'issued', 'issued on', 'date', 'completion date', 'تاريخ الإصدار', 'تاريخ الاصدار', 'تاريخ الحصول'] },
    { key: 'expires', names: ['expiry', 'expiry date', 'expires', 'expiration', 'expiration date', 'valid until', 'valid to', 'due date', 'تاريخ الانتهاء', 'الانتهاء', 'صالحة حتى'] },
    { key: 'issuer', names: ['issued by', 'issuer', 'provider', 'training provider', 'center', 'الجهة المصدرة', 'مركز التدريب', 'الجهة'] },
  ];
  /**
   * Crew certificates sheet → preview. A row finds its person by employee no., else by a unique name; the same
   * person + type + number (or + expiry when there is no number) updates a certificate. Unknown types are kept as
   * written and listed in `newKinds`. Returns { header, headerRow, map, rows, add, update, reject, warnings, newKinds }.
   */
  function importCrewCerts(co, data, rows, map) {
    const clean = cleanRows(rows);
    const h = Math.max(0, headerRowBy(CCERT_COLUMNS, clean));
    const header = clean[h] || [];
    const m = map || guessColumns(CCERT_COLUMNS, header);
    const pv = { header, headerRow: h, map: m, rows: [], add: [], update: [], reject: [], warnings: [], newKinds: [] };
    if (m.kind === undefined) { pv.reject.push({ row: h + 1, reason: 'no certificate type column' }); return pv; }
    const kinds = co.lists.crewCertKinds || [];
    const low = (x) => String(x ?? '').trim().toLowerCase();
    clean.slice(h + 1).forEach((r, i) => {
      if (!r.some((c) => c !== '')) return;
      const row = h + i + 2;
      const get = (k) => (m[k] !== undefined ? String(r[m[k]] ?? '').trim() : '');
      const no = get('empNo'), nm = get('name');
      let emp = no ? data.employees.find((e) => low(e.empNo) === low(no)) : null;
      if (!emp && nm) {
        const hits = data.employees.filter((e) => sameName(e.name?.en, nm) || sameName(e.name?.ar, nm));
        if (hits.length === 1) emp = hits[0];
        else if (hits.length > 1) return pv.reject.push({ row, reason: `${hits.length} people named ${nm} — add the employee no.` });
      }
      if (!emp) return pv.reject.push({ row, reason: no || nm ? `person not found: ${no || nm}` : 'no employee no. or name' });
      const kt = get('kind');
      if (!kt) return pv.reject.push({ row, reason: 'missing certificate type' });
      const kind = kinds.find((k) => low(k) === low(kt)) || kt.replace(/\s+/g, ' ');
      if (!kinds.some((k) => low(k) === low(kind)) && !pv.newKinds.some((k) => low(k) === low(kind))) pv.newKinds.push(kind);
      const issued = get('issued') ? dateOf(get('issued')) : '', expires = get('expires') ? dateOf(get('expires')) : '';
      if (get('issued') && !issued) pv.warnings.push({ row, msg: `issue date ${get('issued')} not understood` });
      if (get('expires') && !expires) pv.warnings.push({ row, msg: `expiry date ${get('expires')} not understood` });
      const num = get('number');
      const same = (c) => c.emp === emp.id && low(c.kind) === low(kind) && (num ? low(c.number) === low(num) : !c.number && (c.expires || '') === (expires || ''));
      const inSheet = [...pv.add, ...pv.update].find(same);
      const old = inSheet || (data.crewCerts || []).find(same);
      const cert = { ...(old || { id: uid('cc'), emp: emp.id, files: [] }), kind, ...(num ? { number: num } : {}), ...(issued ? { issued } : {}), ...(expires ? { expires } : {}), ...(get('issuer') ? { issuer: get('issuer') } : {}) };
      if (inSheet) Object.assign(inSheet, cert);
      else { (old ? pv.update : pv.add).push(cert); pv.rows.push({ row, cert, emp, isNew: !old }); }
    });
    for (const x of pv.rows) x.cert = [...pv.add, ...pv.update].find((c) => c.id === x.cert.id) || x.cert;
    return pv;
  }
  function crewCertTemplate(lang = 'en') {
    return lang === 'ar'
      ? [['رقم الموظف', 'الاسم', 'نوع الشهادة', 'رقم الشهادة', 'تاريخ الإصدار', 'تاريخ الانتهاء', 'الجهة المصدرة'], ['E0001', 'مثال', 'الإسعافات الأولية', 'FA-0000', '2026-01-01', '2028-01-01', '']]
      : [['Employee ID', 'Name', 'Certificate type', 'Certificate no.', 'Issue date', 'Expiry date', 'Issued by'], ['E0001', 'Example Person', 'First aid', 'FA-0000', '2026-01-01', '2028-01-01', '']];
  }


  // ---------------------------------------------------------------- ERP stage 3: clients & contracts (CRM), finance & invoicing, payroll
  // data.contracts  = [{ id, client (client code), code, name, start, end, currency, value, paymentDays, status, rates: [{ id, item, unit, size, price }], notes, files }]
  // data.contacts   = [{ id, client, name, role, phone, email, notes }]
  // data.activities = [{ id, client, date, kind, subject, note, next, done, by }]          (CRM log + follow-ups)
  // data.invoices   = [{ id, no, client, contract, date, due, currency, taxRate, jobs, lines: [{ id, jobId, desc, qty, unit, price }], payments: [{ id, date, amount, ref }], status, notes }]
  // data.payroll    = [{ id, from, to, label, status, lines: [{ emp, basis, rate, paidDays, unpaidDays, basic, fixed, allowances: { code: amount }, overtime, other, unpaidDeduction, gross, deductions, net, note }] }]
  // Employees may carry pay data: salary (monthly basic), dayRate, fixedAllow (monthly fixed allowances), bank, iban.
  const CONTRACT_STATUSES = ['Draft', 'Active', 'Closed'];
  const RATE_UNITS = ['job', 'day', 'crew-day', 'joint', 'hour', 'lump'];
  const ACTIVITY_KINDS = ['Call', 'Meeting', 'Email', 'Visit', 'Quote', 'Other'];
  const INVOICE_STATUSES = ['Draft', 'Issued', 'Cancelled'];
  const PAYROLL_STATUSES = ['Draft', 'Approved', 'Paid'];
  const PAY_FIELDS = ['salary', 'dayRate', 'fixedAllow', 'bank', 'iban'];
  function DEFAULT_FINANCE() { return { taxRate: 0, invoicePrefix: 'INV-', paymentDays: 30, monthDays: 30, bank: '', uninvoicedDays: 7 }; }
  const finCfg = (co) => ({ ...DEFAULT_FINANCE(), ...(co.finance || {}), currency: co.currency || 'SAR' });
  const money = (n) => Math.round((Number(n) || 0) * 100) / 100;
  const low = (x) => String(x ?? '').trim().toLowerCase();
  /** A client of the company by code, id or name (English or Arabic). */
  const clientOf = (co, x) => { const k = low(x); return k ? co.lists.clients.find((c) => low(c.code) === k || low(c.id) === k || low(c.name?.en) === k || low(c.name?.ar) === k) || null : null; };
  const jobDays = (j) => { const s = String(j.start || j.schedule || '').slice(0, 10), e = String(j.end || '').slice(0, 10); return D.valid(s) ? (D.valid(e) && e >= s ? D.diff(s, e) + 1 : 1) : 1; };
  /** Contract for a job: same client + contract code, else the client's active contract covering the job start. */
  function contractFor(co, data, job) {
    const list = (data.contracts || []).filter((c) => c.client === job.client && c.status !== 'Draft');
    const s = String(job.start || job.schedule || '').slice(0, 10);
    return list.find((c) => job.contract && low(c.code) === low(job.contract)) || list.find((c) => c.status === 'Active' && (!c.start || !s || c.start <= s) && (!c.end || !s || c.end >= s)) || null;
  }
  /** Contract state on a date: draft, closed, expired, d30 / d60 (ends within), active, open (no end date). */
  function contractState(c, today) {
    if (c.status === 'Draft') return 'draft';
    if (c.status === 'Closed') return 'closed';
    if (!c.end || !D.valid(c.end)) return 'open';
    const n = D.diff(today, c.end);
    return n < 0 ? 'expired' : n <= 30 ? 'd30' : n <= 60 ? 'd60' : 'active';
  }
  const invoiceLive = (i) => i.status !== 'Cancelled';
  /** Invoiced (excl. tax) and share of the contract value used. */
  function contractUsage(data, c) {
    const used = money((data.invoices || []).filter((i) => invoiceLive(i) && i.status !== 'Draft' && i.contract === c.id).reduce((a, i) => a + invoiceTotals(i).subtotal, 0));
    const value = Number(c.value) || 0;
    return { used, value, pct: value > 0 ? used / value : null };
  }
  /** Quantity of a rate unit for a job. */
  function unitQty(job, unit) {
    switch (unit) {
      case 'job': case 'lump': return 1;
      case 'day': return jobDays(job);
      case 'crew-day': return jobDays(job) * Math.max(1, (job.crew || []).length);
      case 'joint': return Number(job.joints) || 0;
      case 'hour': return Number(job.hours) || 0;
      default: return 0;
    }
  }
  /** Invoice lines for a job from its contract's rate card (by size where a rate names one); the job revenue when there is no rate card. */
  function jobCharges(co, data, job) {
    const c = contractFor(co, data, job), out = [];
    for (const r of c?.rates || []) {
      if (r.size && !(job.sizes || []).includes(r.size)) continue;
      const qty = unitQty(job, r.unit);
      if (!qty || !(Number(r.price) > 0)) continue;
      out.push({ id: uid('il'), jobId: job.id, desc: `${r.item}${r.size ? ` ${r.size}` : ''} — ${job.wbs}`, qty, unit: r.unit, price: Number(r.price) });
    }
    if (!out.length && Number(job.revenue) > 0) out.push({ id: uid('il'), jobId: job.id, desc: `${job.wbs}`, qty: 1, unit: 'job', price: Number(job.revenue) });
    return out;
  }
  function invoiceTotals(inv) {
    const subtotal = money((inv.lines || []).reduce((a, l) => a + (Number(l.qty) || 0) * (Number(l.price) || 0), 0));
    const tax = money(subtotal * (Number(inv.taxRate) || 0) / 100);
    const total = money(subtotal + tax);
    const paid = money((inv.payments || []).reduce((a, p) => a + (Number(p.amount) || 0), 0));
    return { subtotal, tax, total, paid, balance: money(total - paid) };
  }
  /** draft | cancelled | paid | partial | overdue | issued */
  function invoiceState(inv, today) {
    if (inv.status === 'Draft') return 'draft';
    if (inv.status === 'Cancelled') return 'cancelled';
    const t = invoiceTotals(inv);
    if (t.total > 0 && t.balance <= 0.005) return 'paid';
    if (inv.due && today > inv.due) return 'overdue';
    return t.paid > 0 ? 'partial' : 'issued';
  }
  /** Next invoice number for a year: PREFIX + YYYY-0001, after the highest used. */
  function nextInvoiceNo(co, data, date) {
    const pre = `${finCfg(co).invoicePrefix}${String(date || '').slice(0, 4)}-`;
    const max = (data.invoices || []).reduce((m, i) => (String(i.no || '').startsWith(pre) ? Math.max(m, Number(String(i.no).slice(pre.length)) || 0) : m), 0);
    return `${pre}${String(max + 1).padStart(4, '0')}`;
  }
  /** Completed jobs not on any live invoice. */
  const invoicedJobIds = (data) => new Set((data.invoices || []).filter(invoiceLive).flatMap((i) => [...(i.jobs || []), ...(i.lines || []).map((l) => l.jobId)]).filter(Boolean));
  const uninvoicedJobs = (data) => { const done = invoicedJobIds(data); return data.jobs.filter((j) => j.status === 'Completed' && !done.has(j.id)); };
  /** Draft invoice for one client's jobs (lines from the rate cards). */
  function invoiceDraft(co, data, jobs, date) {
    const f = finCfg(co), j0 = jobs[0] || {};
    const c = contractFor(co, data, j0);
    const days = Number(c?.paymentDays) || f.paymentDays;
    return { id: uid('inv'), no: nextInvoiceNo(co, data, date), client: j0.client || '', contract: c?.id || '', date, due: D.add(date, days), currency: c?.currency || f.currency, taxRate: f.taxRate, jobs: jobs.map((j) => j.id), lines: jobs.flatMap((j) => jobCharges(co, data, j)), payments: [], status: 'Draft', notes: '' };
  }
  /** Open balances by age (days past due): current, 1–30, 31–60, 61–90, 90+; also per client. */
  function receivables(co, data, today) {
    const keys = ['current', 'd30', 'd60', 'd90', 'd90p'];
    const zero = () => Object.fromEntries([...keys, 'total'].map((k) => [k, 0]));
    const r = { ...zero(), byClient: {} };
    for (const i of (data.invoices || []).filter((x) => x.status === 'Issued')) {
      const bal = invoiceTotals(i).balance;
      if (bal <= 0.005) continue;
      const late = i.due ? D.diff(i.due, today) : 0;
      const k = late <= 0 ? 'current' : late <= 30 ? 'd30' : late <= 60 ? 'd60' : late <= 90 ? 'd90' : 'd90p';
      const c = (r.byClient[i.client] ??= zero());
      for (const o of [r, c]) { o[k] = money(o[k] + bal); o.total = money(o.total + bal); }
    }
    return r;
  }
  /** Daily cost of a person: day rate, else (monthly basic + fixed allowances) ÷ days in a pay month. */
  const dayCost = (co, e) => (Number(e?.dayRate) > 0 ? Number(e.dayRate) : ((Number(e?.salary) || 0) + (Number(e?.fixedAllow) || 0)) / finCfg(co).monthDays);
  /** Revenue (invoiced, else the rate card / job revenue), estimated crew cost, and margin of a job. */
  function jobProfit(co, data, job) {
    const lines = (data.invoices || []).filter((i) => invoiceLive(i)).flatMap((i) => (i.lines || []).filter((l) => l.jobId === job.id));
    const invoiced = lines.length > 0;
    const revenue = money((invoiced ? lines : jobCharges(co, data, job)).reduce((a, l) => a + (Number(l.qty) || 0) * (Number(l.price) || 0), 0));
    const cost = money((job.crew || []).reduce((a, c) => a + dayCost(co, empById(data, c.emp || c)) * jobDays(job), 0));
    return { revenue, cost, margin: money(revenue - cost), pct: revenue > 0 ? (revenue - cost) / revenue : null, invoiced };
  }
  /** One person's pay for a period from the timesheet: basic (monthly or by day), allowance amounts, unpaid days. */
  function payLine(co, data, emp, from, to) {
    const t = totals(co, data, emp.id, D.range(from, to));
    const f = finCfg(co);
    const byDay = Number(emp.dayRate) > 0;
    const months = (D.diff(from, to) + 1) / f.monthDays;
    const basic = byDay ? Number(emp.dayRate) * t.paid : (Number(emp.salary) || 0) * Math.min(1, months);
    const unpaidDeduction = byDay ? 0 : ((Number(emp.salary) || 0) / f.monthDays) * t.unpaid;
    const allowances = Object.fromEntries(Object.entries(t.bonusAmount).filter(([, v]) => v > 0).map(([k, v]) => [k, money(v)]));
    return payCalc({ emp: emp.id, basis: byDay ? 'day' : 'month', rate: byDay ? Number(emp.dayRate) : Number(emp.salary) || 0, paidDays: t.paid, unpaidDays: t.unpaid, blankDays: t.blank, basic: money(basic), fixed: money((Number(emp.fixedAllow) || 0) * Math.min(1, months)), allowances, overtime: 0, other: 0, unpaidDeduction: money(unpaidDeduction), note: '' });
  }
  /** Gross, deductions and net of a pay line from its parts (after manual overtime / other deductions). */
  function payCalc(l) {
    const allow = Object.values(l.allowances || {}).reduce((a, v) => a + (Number(v) || 0), 0);
    const gross = money((Number(l.basic) || 0) + (Number(l.fixed) || 0) + allow + (Number(l.overtime) || 0));
    const deductions = money((Number(l.unpaidDeduction) || 0) + (Number(l.other) || 0));
    return { ...l, gross, deductions, net: money(gross - deductions) };
  }
  /** Pay lines for everyone active with pay data (or any timesheet days) in the period. */
  const payrollLines = (co, data, from, to) => data.employees.filter((e) => e.active !== false && (Number(e.salary) > 0 || Number(e.dayRate) > 0)).map((e) => payLine(co, data, e, from, to));
  const payrollTotals = (run) => ['basic', 'fixed', 'overtime', 'unpaidDeduction', 'other', 'gross', 'deductions', 'net'].reduce((o, k) => ({ ...o, [k]: money((run.lines || []).reduce((a, l) => a + (Number(l[k]) || 0), 0)) }), { allowances: money((run.lines || []).reduce((a, l) => a + Object.values(l.allowances || {}).reduce((x, v) => x + (Number(v) || 0), 0), 0)), people: (run.lines || []).length });
  const runsOverlap = (data, run) => (data.payroll || []).filter((r) => r.id !== run.id && r.from <= run.to && r.to >= run.from);
  /** Follow-ups due (open activities whose next date has come). */
  const followUps = (data, today) => (data.activities || []).filter((a) => a.next && !a.done && a.next <= today);
  function erpAlerts(co, data, today) {
    const out = [], f = finCfg(co);
    for (const i of (data.invoices || []).filter((x) => x.status === 'Issued')) {
      if (invoiceState(i, today) !== 'overdue') continue;
      out.push({ id: `inv:${i.id}`, kind: 'invoice', level: 'bad', key: 'al.invOverdue', vars: { no: i.no, client: clientOf(co, i.client)?.name || i.client, n: D.diff(i.due, today), amount: invoiceTotals(i).balance, cur: i.currency || f.currency }, invoice: i.id });
    }
    for (const j of uninvoicedJobs(data)) {
      const end = String(j.end || j.start || '').slice(0, 10);
      const n = D.valid(end) ? D.diff(end, today) : 0;
      if (n >= f.uninvoicedDays) out.push({ id: `uninv:${j.id}`, kind: 'invoice', level: 'warn', key: 'al.uninvoiced', vars: { wbs: j.wbs, n }, job: j.id });
    }
    for (const c of data.contracts || []) {
      const s = contractState(c, today), name = `${c.client} ${c.code}`;
      if (s === 'expired' && c.status === 'Active') out.push({ id: `ctr:${c.id}`, kind: 'contract', level: 'bad', key: 'al.ctrExpired', vars: { name, date: c.end }, contract: c.id });
      else if (s === 'd30' || s === 'd60') out.push({ id: `ctr:${c.id}`, kind: 'contract', level: s === 'd30' ? 'warn' : 'info', key: 'al.ctrEnds', vars: { name, date: c.end, n: D.diff(today, c.end) }, contract: c.id });
      const u = contractUsage(data, c);
      if (c.status === 'Active' && u.pct !== null && u.pct >= 0.9) out.push({ id: `ctruse:${c.id}`, kind: 'contract', level: u.pct >= 1 ? 'bad' : 'warn', key: 'al.ctrUsed', vars: { name, pct: Math.round(u.pct * 100) }, contract: c.id });
    }
    for (const a of followUps(data, today)) out.push({ id: `crm:${a.id}`, kind: 'crm', level: a.next < today ? 'warn' : 'info', key: 'al.followUp', vars: { client: clientOf(co, a.client)?.name || a.client, subject: a.subject || a.kind, date: a.next }, activity: a.id });
    return out;
  }
  // ---- imports (Excel / CSV, English or Arabic headers) and templates
  const CLIENT_COL = { key: 'client', req: true, names: ['client', 'customer', 'client code', 'customer name', 'company', 'العميل', 'اسم العميل', 'الشركة', 'رمز العميل'] };
  const CONTRACT_COLUMNS = [
    CLIENT_COL,
    { key: 'code', req: true, names: ['contract', 'contract no', 'contract number', 'contract code', 'po', 'po no', 'رقم العقد', 'العقد', 'رمز العقد', 'أمر الشراء'] },
    { key: 'name', names: ['contract name', 'title', 'description', 'اسم العقد', 'الوصف'] },
    { key: 'start', names: ['start', 'start date', 'from', 'valid from', 'تاريخ البداية', 'البداية', 'من'] },
    { key: 'end', names: ['end', 'end date', 'to', 'valid to', 'expiry', 'expiry date', 'تاريخ النهاية', 'النهاية', 'إلى', 'تاريخ الانتهاء'] },
    { key: 'currency', names: ['currency', 'cur', 'العملة'] },
    { key: 'value', names: ['value', 'contract value', 'ceiling', 'budget', 'قيمة العقد', 'القيمة', 'السقف'] },
    { key: 'item', names: ['item', 'service', 'rate item', 'line', 'البند', 'الخدمة'] },
    { key: 'unit', names: ['unit', 'uom', 'per', 'الوحدة'] },
    { key: 'size', names: ['size', 'casing size', 'المقاس'] },
    { key: 'price', names: ['price', 'rate', 'unit price', 'السعر', 'سعر الوحدة', 'الفئة'] },
  ];
  const CONTACT_COLUMNS = [
    CLIENT_COL,
    { key: 'name', req: true, names: ['name', 'contact', 'contact name', 'person', 'الاسم', 'جهة الاتصال', 'اسم المسؤول'] },
    { key: 'role', names: ['role', 'title', 'position', 'job title', 'المنصب', 'الوظيفة', 'الدور'] },
    { key: 'phone', names: ['phone', 'mobile', 'tel', 'telephone', 'الجوال', 'الهاتف', 'رقم الجوال'] },
    { key: 'email', names: ['email', 'e-mail', 'mail', 'البريد', 'البريد الإلكتروني'] },
    { key: 'notes', names: ['notes', 'note', 'remarks', 'ملاحظات'] },
  ];
  const INVOICE_COLUMNS = [
    { key: 'no', req: true, names: ['invoice', 'invoice no', 'invoice number', 'inv no', 'no', 'رقم الفاتورة', 'الفاتورة'] },
    CLIENT_COL,
    { key: 'contract', names: ['contract', 'contract no', 'po', 'رقم العقد', 'العقد'] },
    { key: 'date', names: ['date', 'invoice date', 'issue date', 'التاريخ', 'تاريخ الفاتورة'] },
    { key: 'due', names: ['due', 'due date', 'payment due', 'تاريخ الاستحقاق', 'الاستحقاق'] },
    { key: 'amount', req: true, names: ['amount', 'total', 'invoice amount', 'value', 'المبلغ', 'الإجمالي', 'قيمة الفاتورة'] },
    { key: 'paid', names: ['paid', 'amount paid', 'received', 'المدفوع', 'المحصل'] },
    { key: 'desc', names: ['description', 'details', 'الوصف', 'البيان'] },
  ];
  const PAY_COLUMNS = [
    { key: 'empNo', names: PEOPLE_COLUMNS[0].names },
    { key: 'name', names: PEOPLE_COLUMNS[1].names },
    { key: 'salary', names: ['salary', 'basic', 'basic salary', 'monthly salary', 'الراتب', 'الراتب الأساسي', 'الأساسي'] },
    { key: 'dayRate', names: ['day rate', 'daily rate', 'rate per day', 'الأجر اليومي', 'السعر اليومي', 'اليومية'] },
    { key: 'fixedAllow', names: ['allowances', 'fixed allowances', 'housing & transport', 'monthly allowances', 'البدلات الثابتة', 'البدلات', 'السكن والمواصلات'] },
    { key: 'bank', names: ['bank', 'bank name', 'البنك', 'اسم البنك'] },
    { key: 'iban', names: ['iban', 'account', 'account no', 'الآيبان', 'رقم الحساب', 'الحساب'] },
  ];
  const UNIT_WORDS = { job: ['job', 'per job', 'run', 'per run', 'مهمة', 'لكل مهمة', 'عملية'], day: ['day', 'per day', 'daily', 'يوم', 'يومي', 'لكل يوم'], 'crew-day': ['crew-day', 'crew day', 'man-day', 'man day', 'per man day', 'يوم فرد', 'يوم عامل'], joint: ['joint', 'per joint', 'jt', 'وصلة', 'لكل وصلة'], hour: ['hour', 'hr', 'per hour', 'hourly', 'ساعة', 'بالساعة'], lump: ['lump', 'lump sum', 'ls', 'مقطوع', 'مبلغ مقطوع'] };
  const unitOf = (x) => { const k = low(x); if (!k) return 'job'; return Object.keys(UNIT_WORDS).find((u) => u === k || UNIT_WORDS[u].includes(k)) || null; };
  /** Shared sheet reader: header row, column map, and each data row's getter. */
  function sheetRows(cols, rows, map) {
    const clean = cleanRows(rows);
    const h = Math.max(0, headerRowBy(cols, clean));
    const header = clean[h] || [];
    const m = map || guessColumns(cols, header);
    const body = [];
    clean.slice(h + 1).forEach((r, i) => { if (r.some((c) => c !== '')) body.push({ row: h + i + 2, get: (k) => (m[k] !== undefined ? String(r[m[k]] ?? '').trim() : '') }); });
    const missing = cols.filter((c) => c.req && m[c.key] === undefined).map((c) => c.key);
    return { header, headerRow: h, map: m, body, missing };
  }
  /** Client from a cell; unknown clients are listed (an admin may add them) with a stand-in code. */
  function clientCell(co, text, pv) {
    const c = clientOf(co, text);
    if (c) return c.code;
    const code = String(text).trim().toUpperCase().replace(/\s+/g, '-').slice(0, 16);
    if (!pv.newClients.some((x) => x.code === code)) pv.newClients.push({ id: uid('cl'), code, name: { en: String(text).trim(), ar: String(text).trim() }, contracts: [] });
    return code;
  }
  /** Contracts and rate cards: one row per rate line; rows with the same client + contract no. make one contract. */
  function importContracts(co, data, rows, map) {
    const s = sheetRows(CONTRACT_COLUMNS, rows, map);
    const pv = { header: s.header, headerRow: s.headerRow, map: s.map, add: [], update: [], reject: [], warnings: [], newClients: [] };
    if (s.missing.length) { pv.reject.push({ row: s.headerRow + 1, reason: `missing column: ${s.missing.join(', ')}` }); return pv; }
    for (const { row, get } of s.body) {
      if (!get('client') || !get('code')) { pv.reject.push({ row, reason: 'missing client or contract no.' }); continue; }
      const client = clientCell(co, get('client'), pv), code = get('code');
      const same = (c) => c.client === client && low(c.code) === low(code);
      let c = [...pv.add, ...pv.update].find(same);
      if (!c) {
        const old = (data.contracts || []).find(same);
        c = old ? { ...clone(old) } : { id: uid('ct'), client, code, name: '', start: '', end: '', currency: finCfg(co).currency, value: '', paymentDays: '', status: 'Active', rates: [], notes: '', files: [] };
        (old ? pv.update : pv.add).push(c);
      }
      for (const k of ['name', 'currency']) if (get(k)) c[k] = get(k);
      for (const k of ['start', 'end']) if (get(k)) { const d = dateOf(get(k)); if (d) c[k] = d; else pv.warnings.push({ row, msg: `${k} date ${get(k)} not understood` }); }
      if (get('value')) { const v = numOf(get('value')); if (v !== undefined) c.value = v; }
      if (get('item')) {
        const unit = unitOf(get('unit')), price = numOf(get('price'));
        if (!unit) { pv.warnings.push({ row, msg: `unit ${get('unit')} not understood — use job, day, crew-day, joint, hour or lump` }); continue; }
        if (price === undefined) { pv.warnings.push({ row, msg: `price ${get('price')} not understood` }); continue; }
        const size = get('size');
        const r = c.rates.find((x) => low(x.item) === low(get('item')) && x.unit === unit && (x.size || '') === size);
        if (r) r.price = price; else c.rates.push({ id: uid('rt'), item: get('item'), unit, size, price });
      }
    }
    return pv;
  }
  function importContacts(co, data, rows, map) {
    const s = sheetRows(CONTACT_COLUMNS, rows, map);
    const pv = { header: s.header, headerRow: s.headerRow, map: s.map, add: [], update: [], reject: [], warnings: [], newClients: [] };
    if (s.missing.length) { pv.reject.push({ row: s.headerRow + 1, reason: `missing column: ${s.missing.join(', ')}` }); return pv; }
    for (const { row, get } of s.body) {
      if (!get('client') || !get('name')) { pv.reject.push({ row, reason: 'missing client or name' }); continue; }
      const client = clientCell(co, get('client'), pv);
      const same = (c) => c.client === client && sameName(c.name, get('name'));
      if ([...pv.add, ...pv.update].some(same)) { pv.warnings.push({ row, msg: `${get('name')} listed twice — first row kept` }); continue; }
      const old = (data.contacts || []).find(same);
      const c = { ...(old || { id: uid('cp'), client, notes: '' }), name: get('name') };
      for (const k of ['role', 'phone', 'email', 'notes']) if (get(k)) c[k] = get(k);
      (old ? pv.update : pv.add).push(c);
    }
    return pv;
  }
  /** Open invoices from another system (opening balances): one line each; paid amount becomes a payment. */
  function importInvoices(co, data, rows, map, today = D.today()) {
    const s = sheetRows(INVOICE_COLUMNS, rows, map);
    const pv = { header: s.header, headerRow: s.headerRow, map: s.map, add: [], update: [], reject: [], warnings: [], newClients: [] };
    if (s.missing.length) { pv.reject.push({ row: s.headerRow + 1, reason: `missing column: ${s.missing.join(', ')}` }); return pv; }
    const f = finCfg(co);
    for (const { row, get } of s.body) {
      const amount = numOf(get('amount'));
      if (!get('no') || !get('client')) { pv.reject.push({ row, reason: 'missing invoice no. or client' }); continue; }
      if (amount === undefined) { pv.reject.push({ row, reason: `amount ${get('amount')} not understood` }); continue; }
      if ([...pv.add, ...pv.update].some((i) => low(i.no) === low(get('no')))) { pv.reject.push({ row, reason: `invoice ${get('no')} listed twice` }); continue; }
      const client = clientCell(co, get('client'), pv);
      const date = (get('date') && dateOf(get('date'))) || today;
      const due = (get('due') && dateOf(get('due'))) || D.add(date, f.paymentDays);
      const paid = numOf(get('paid')) || 0;
      const ctr = get('contract') ? (data.contracts || []).find((c) => c.client === client && low(c.code) === low(get('contract'))) : null;
      const old = (data.invoices || []).find((i) => low(i.no) === low(get('no')));
      const inv = { ...(old || { id: uid('inv'), jobs: [], notes: '' }), no: get('no'), client, contract: ctr?.id || old?.contract || '', date, due, currency: old?.currency || f.currency, taxRate: 0, status: 'Issued',
        lines: [{ id: uid('il'), jobId: '', desc: get('desc') || 'Opening balance', qty: 1, unit: 'lump', price: amount }],
        payments: paid > 0 ? [{ id: uid('pm'), date, amount: Math.min(paid, amount), ref: 'Opening balance' }] : [] };
      if (paid > amount) pv.warnings.push({ row, msg: `paid ${paid} is more than the amount ${amount}` });
      (old ? pv.update : pv.add).push(inv);
    }
    return pv;
  }
  /** Pay data per person (salary, day rate, fixed allowances, bank, IBAN) matched by employee no. or a unique name. */
  function importPay(co, data, rows, map) {
    const s = sheetRows(PAY_COLUMNS, rows, map);
    const pv = { header: s.header, headerRow: s.headerRow, map: s.map, items: [], reject: [], warnings: [] };
    if (s.map.empNo === undefined && s.map.name === undefined) { pv.reject.push({ row: s.headerRow + 1, reason: 'no employee no. or name column' }); return pv; }
    for (const { row, get } of s.body) {
      const no = get('empNo'), nm = get('name');
      let emp = no ? data.employees.find((e) => low(e.empNo) === low(no)) : null;
      if (!emp && nm) {
        const hits = data.employees.filter((e) => sameName(e.name?.en, nm) || sameName(e.name?.ar, nm));
        if (hits.length > 1) { pv.reject.push({ row, reason: `${hits.length} people named ${nm} — add the employee no.` }); continue; }
        emp = hits[0];
      }
      if (!emp) { pv.reject.push({ row, reason: no || nm ? `person not found: ${no || nm}` : 'no employee no. or name' }); continue; }
      const it = { emp: emp.id };
      for (const k of ['salary', 'dayRate', 'fixedAllow']) if (get(k) !== '') { const v = numOf(get(k)); if (v === undefined || v < 0) pv.warnings.push({ row, msg: `${k} ${get(k)} not understood` }); else it[k] = v; }
      for (const k of ['bank', 'iban']) if (get(k)) it[k] = get(k).replace(/\s+/g, k === 'iban' ? '' : ' ');
      if (Object.keys(it).length === 1) { pv.reject.push({ row, reason: 'no pay data on the row' }); continue; }
      if (pv.items.some((x) => x.emp === emp.id)) { pv.warnings.push({ row, msg: `${emp.empNo} listed twice — last row wins` }); pv.items = pv.items.filter((x) => x.emp !== emp.id); }
      pv.items.push(it);
    }
    return pv;
  }
  const ERP_TEMPLATES = {
    contracts: { en: [['Client', 'Contract no.', 'Contract name', 'Start date', 'End date', 'Currency', 'Contract value', 'Item', 'Unit', 'Size', 'Price'], ['CL1', 'C-001', 'Frame contract', '2026-01-01', '2027-12-31', 'SAR', '500000', 'Casing running', 'job', '9 5/8"', '18000'], ['CL1', 'C-001', '', '', '', '', '', 'Standby', 'day', '', '2500']],
      ar: [['العميل', 'رقم العقد', 'اسم العقد', 'تاريخ البداية', 'تاريخ النهاية', 'العملة', 'قيمة العقد', 'البند', 'الوحدة', 'المقاس', 'السعر'], ['CL1', 'C-001', 'عقد إطاري', '2026-01-01', '2027-12-31', 'SAR', '500000', 'تنزيل تغليف', 'مهمة', '9 5/8"', '18000'], ['CL1', 'C-001', '', '', '', '', '', 'انتظار', 'يوم', '', '2500']] },
    contacts: { en: [['Client', 'Name', 'Role', 'Phone', 'Email', 'Notes'], ['CL1', 'Example Contact', 'Drilling engineer', '+000000000', 'name@example.com', '']],
      ar: [['العميل', 'الاسم', 'المنصب', 'الجوال', 'البريد الإلكتروني', 'ملاحظات'], ['CL1', 'جهة اتصال مثال', 'مهندس حفر', '+000000000', 'name@example.com', '']] },
    invoices: { en: [['Invoice no.', 'Client', 'Contract no.', 'Invoice date', 'Due date', 'Amount', 'Paid', 'Description'], ['OB-0001', 'CL1', 'C-001', '2026-10-01', '2026-10-31', '25000', '10000', 'Opening balance']],
      ar: [['رقم الفاتورة', 'العميل', 'رقم العقد', 'تاريخ الفاتورة', 'تاريخ الاستحقاق', 'المبلغ', 'المدفوع', 'البيان'], ['OB-0001', 'CL1', 'C-001', '2026-10-01', '2026-10-31', '25000', '10000', 'رصيد افتتاحي']] },
    pay: { en: [['Employee ID', 'Name', 'Basic salary', 'Day rate', 'Fixed allowances', 'Bank', 'IBAN'], ['E0001', 'Example Person', '6000', '', '1500', 'Bank name', 'SA0000000000000000000000']],
      ar: [['رقم الموظف', 'الاسم', 'الراتب الأساسي', 'الأجر اليومي', 'البدلات الثابتة', 'البنك', 'الآيبان'], ['E0001', 'مثال', '6000', '', '1500', 'اسم البنك', 'SA0000000000000000000000']] },
  };
  const erpTemplate = (what, lang = 'en') => clone(ERP_TEMPLATES[what][lang === 'ar' ? 'ar' : 'en']);

  // ---------------------------------------------------------------- IO: POB workbook (day list · by site · by day)
  function pobDayTable(co, data, date, lang = 'en') {
    const H = ['Employee ID', 'Name', 'Role', 'Position', 'Code', 'POB', 'WBS', 'Site', 'Group', 'Country', 'In/Out', 'Size'];
    const rows = [];
    for (const e of data.employees) {
      if (e.active === false) continue;
      const en = data.ts[e.id]?.[date];
      const def = en && codeDef(co, en.c);
      const s = def?.pob ? siteOf(co, en.site || e.site) : null;
      rows.push({ on: def?.pob ? 0 : 1, site: s ? L(s.name, lang) : '', r: [e.empNo, empName(e, lang), e.role || '', e.position || '', en ? companyCode(co, en) : '', def?.pob ? 'Yes' : 'No', en?.wbs || '', s ? L(s.name, lang) : '', s ? s.group || s.kind : '', s?.country || '', en && def?.trackCountry ? entryCountry(co, en) : '', en?.size || ''] });
    }
    rows.sort((a, b) => a.on - b.on || a.site.localeCompare(b.site) || String(a.r[0]).localeCompare(String(b.r[0])));
    return [H, ...rows.map((x) => x.r)];
  }
  function pobSiteTable(co, data, date, lang = 'en') {
    const p = pob(co, data, date);
    const crewAtSite = (s) => data.employees.filter((e) => { const en = data.ts[e.id]?.[date]; return e.active !== false && en && codeDef(co, en.c)?.pob && (en.site || e.site) === s.id; }).map((e) => empName(e, lang));
    return [['Site', 'Group', 'Country', 'POB', 'Crew'], ...co.lists.sites.filter((s) => p.bySite[s.id]).map((s) => [L(s.name, lang), s.group || s.kind, s.country, p.bySite[s.id], crewAtSite(s).join('; ')]), ['Total', '', '', p.total, '']];
  }
  function pobSeriesTable(co, data, days) {
    const pr = pobRange(co, data, days);
    const groups = [...new Set(co.lists.sites.map((s) => s.group || s.kind))];
    return [['Date', ...groups, 'Total', 'In-Country', 'Outside', 'AL IN', 'AL OUT', 'UL IN', 'UL OUT'],
      ...pr.series.map((s) => [s.date, ...groups.map((g) => s.groups[g] || 0), s.total, s.inCountry, s.outCountry, s.leave.AL?.IN || 0, s.leave.AL?.OUT || 0, s.leave.UL?.IN || 0, s.leave.UL?.OUT || 0])];
  }
  /** Three sheets for the POB Excel export: people on `date`, POB by site on `date`, POB per day over `days`. */
  function pobWorkbook(co, data, date, days, lang = 'en') {
    return [
      { name: `POB ${date}`, title: `POB · ${date}`, table: pobDayTable(co, data, date, lang) },
      { name: 'By site', title: `POB by site · ${date}`, table: pobSiteTable(co, data, date, lang) },
      { name: 'By day', title: `POB by day · ${days[0] || ''} → ${days[days.length - 1] || ''}`, table: pobSeriesTable(co, data, days) },
    ];
  }

  // ---------------------------------------------------------------- IO: .xlsx (built in — no third-party library)
  // Minimal ZIP + SpreadsheetML reader/writer. Reading needs DecompressionStream (all current browsers and Node 18+).
  const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC_T[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const utf8 = (s) => new TextEncoder().encode(s);
  const Zip = {
    /** files: [{ name, data: Uint8Array|string }] → Uint8Array (stored, no compression) */
    write(files) {
      const parts = [], central = [];
      let off = 0;
      for (const f of files) {
        const name = utf8(f.name), data = typeof f.data === 'string' ? utf8(f.data) : f.data, crc = crc32(data);
        const h = new DataView(new ArrayBuffer(30));
        h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
        h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true);
        const c = new DataView(new ArrayBuffer(46));
        c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
        c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, name.length, true); c.setUint32(42, off, true);
        parts.push(new Uint8Array(h.buffer), name, data);
        central.push(new Uint8Array(c.buffer), name);
        off += 30 + name.length + data.length;
      }
      const cdSize = central.reduce((a, x) => a + x.length, 0);
      const e = new DataView(new ArrayBuffer(22));
      e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cdSize, true); e.setUint32(16, off, true);
      const all = [...parts, ...central, new Uint8Array(e.buffer)];
      const out = new Uint8Array(all.reduce((a, x) => a + x.length, 0));
      let p = 0; for (const x of all) { out.set(x, p); p += x.length; }
      return out;
    },
    /** Uint8Array → Map(name → Uint8Array); handles stored and deflated entries */
    async read(bytes) {
      const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
      const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
      let eocd = -1;
      for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
      if (eocd < 0) throw new Error('Not an .xlsx (zip) file');
      const n = v.getUint16(eocd + 10, true);
      let p = v.getUint32(eocd + 16, true);
      const out = new Map();
      for (let k = 0; k < n; k++) {
        if (v.getUint32(p, true) !== 0x02014b50) throw new Error('Corrupt zip directory');
        const method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true), nlen = v.getUint16(p + 28, true), xlen = v.getUint16(p + 30, true), clen = v.getUint16(p + 32, true), loff = v.getUint32(p + 42, true);
        const name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nlen));
        const start = loff + 30 + v.getUint16(loff + 26, true) + v.getUint16(loff + 28, true);
        const raw = b.subarray(start, start + csize);
        if (method === 0) out.set(name, raw.slice());
        else if (method === 8) out.set(name, new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()));
        else throw new Error(`Unsupported zip method ${method}`);
        p += 46 + nlen + xlen + clen;
      }
      return out;
    },
  };
  const colName = (i) => { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
  const colIndex = (ref) => { let n = 0; for (const ch of ref) { const c = ch.charCodeAt(0); if (c < 65 || c > 90) break; n = n * 26 + (c - 64); } return n - 1; };
  const xmlUnescAll = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|lt|gt|quot|apos|amp);/gi, (m, e) => {
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)));
    return { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' }[e.toLowerCase()];
  });
  const xmlText = (frag) => { let s = ''; const re = /<(?:\w+:)?t\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?t>)/g; let m; while ((m = re.exec(frag))) s += xmlUnescAll(m[1] || ''); return s; };
  const Xlsx = {
    /** sheets: [{ name, rows: any[][], rtl?, freeze?: {rows, cols}, bold?: number[] (row indexes) }] → Uint8Array */
    write(sheets) {
      const safe = (s) => String(s).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Sheet';
      const names = []; for (const sh of sheets) { let nm = safe(sh.name), i = 2; while (names.includes(nm)) nm = `${safe(sh.name).slice(0, 28)} ${i++}`; names.push(nm); }
      const sheetXml = (sh) => {
        const bold = new Set(sh.bold || []);
        const rows = sh.rows.map((r, ri) => {
          const cells = (r || []).map((v, ci) => {
            if (v === '' || v == null) return '';
            const ref = `${colName(ci)}${ri + 1}`, st = bold.has(ri) ? ' s="1"' : '';
            if (typeof v === 'number' && Number.isFinite(v)) return `<c r="${ref}"${st}><v>${v}</v></c>`;
            if (typeof v === 'boolean') return `<c r="${ref}" t="b"${st}><v>${v ? 1 : 0}</v></c>`;
            return `<c r="${ref}" t="inlineStr"${st}><is><t xml:space="preserve">${xmlEsc(v)}</t></is></c>`;
          }).join('');
          return cells ? `<row r="${ri + 1}">${cells}</row>` : '';
        }).join('');
        const fz = sh.freeze, pane = fz && (fz.rows || fz.cols) ? `<pane ${fz.cols ? `xSplit="${fz.cols}" ` : ''}${fz.rows ? `ySplit="${fz.rows}" ` : ''}topLeftCell="${colName(fz.cols || 0)}${(fz.rows || 0) + 1}" activePane="bottomRight" state="frozen"/>` : '';
        return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"${sh.rtl ? ' rightToLeft="1"' : ''}>${pane}</sheetView></sheetViews><sheetData>${rows}</sheetData></worksheet>`;
      };
      const files = [
        { name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${names.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>` },
        { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
        { name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((nm, i) => `<sheet name="${xmlEsc(nm)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>` },
        { name: 'xl/_rels/workbook.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${names.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
        { name: 'xl/styles.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf fontId="0"/><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>' },
        ...sheets.map((sh, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(sh) })),
      ];
      return Zip.write(files);
    },
    /** Uint8Array → [{ name, rows }] (values: numbers, strings, booleans; empty cells = '') */
    async read(bytes) {
      const z = await Zip.read(bytes);
      const txt = (n) => (z.has(n) ? new TextDecoder().decode(z.get(n)) : '');
      const wb = txt('xl/workbook.xml');
      if (!wb) throw new Error('Not an Excel workbook (.xlsx)');
      const rels = {}; for (const m of txt('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\b[^>]*>/g)) { const id = /Id="([^"]+)"/.exec(m[0])?.[1], tg = /Target="([^"]+)"/.exec(m[0])?.[1]; if (id && tg) rels[id] = tg.replace(/^\/?xl\//, '').replace(/^\//, ''); }
      const shared = []; for (const m of txt('xl/sharedStrings.xml').matchAll(/<(?:\w+:)?si\b[^>]*>([\s\S]*?)<\/(?:\w+:)?si>/g)) shared.push(xmlText(m[1]));
      const out = [];
      for (const m of wb.matchAll(/<(?:\w+:)?sheet\b[^>]*\/?>/g)) {
        const name = xmlUnescAll(/\bname="([^"]*)"/.exec(m[0])?.[1] || ''), rid = /r:id="([^"]+)"|\bid="([^"]+)"/.exec(m[0]);
        const target = rels[rid?.[1] || rid?.[2]] || `worksheets/sheet${out.length + 1}.xml`;
        const xml = txt(`xl/${target}`);
        const rows = [];
        let ri = 0;
        for (const r of xml.matchAll(/<(?:\w+:)?row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g)) {
          const rn = /\br="(\d+)"/.exec(r[1]); ri = rn ? Number(rn[1]) - 1 : ri;
          const row = []; let ci = 0;
          for (const c of (r[2] || '').matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
            const ref = /\br="([A-Z]+)\d+"/.exec(c[1]); ci = ref ? colIndex(ref[1]) : ci;
            const type = /\bt="(\w+)"/.exec(c[1])?.[1] || 'n', body = c[2] || '';
            const vm = /<(?:\w+:)?v>([\s\S]*?)<\/(?:\w+:)?v>/.exec(body), vv = vm ? xmlUnescAll(vm[1]) : '';
            let val = '';
            if (type === 's') val = shared[Number(vv)] ?? '';
            else if (type === 'inlineStr') val = xmlText(body);
            else if (type === 'str' || type === 'e') val = vv;
            else if (type === 'b') val = vv === '1';
            else val = vv === '' ? '' : Number(vv);
            while (row.length < ci) row.push('');
            row[ci] = val; ci++;
          }
          while (rows.length < ri) rows.push([]);
          rows[ri] = row; ri++;
        }
        out.push({ name, rows });
      }
      return out;
    },
  };

  // ---------------------------------------------------------------- IO: company timesheet workbook (FTS format)
  // One sheet per year: 8 employee columns, then per month a 38-column block (31 days, gap, 5 totals, gap),
  // two rows per employee (codes, then WBS). Totals columns are the company's symbols.
  const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  const WB_META = ['ID Number', 'Name', 'Position', 'Category', 'Rotation', 'Department', 'Area', 'Status'];
  const WB_BLOCK = 38;
  function workbookTotals(co) {
    if (Array.isArray(co.lists.workbookTotals) && co.lists.workbookTotals.length) return co.lists.workbookTotals.slice(0, 5);
    const combos = co.lists.combos || [];
    const find = (al) => combos.find((x) => x.status === 'P' && [...x.allowances].sort().join('+') === al)?.symbol;
    return [find('BONUS'), find('BONUS+FOOD'), find('FOOD'), statusSym(co, 'SL'), statusSym(co, 'AL')].filter(Boolean).slice(0, 5);
  }
  const numIfDigits = (s) => (/^\d+$/.test(String(s)) ? Number(s) : s);
  const monthIndex = (v) => {
    const s = String(v ?? '').trim().toLowerCase();
    if (!s) return null;
    const i = MONTHS_EN.findIndex((m) => m.toLowerCase() === s || m.slice(0, 3).toLowerCase() === s);
    if (i >= 0) return i + 1;
    const j = MONTHS_AR.indexOf(s);
    return j >= 0 ? j + 1 : null;
  };
  const ftsRole = (co, e) => String(e.role || 'Field').toUpperCase();
  const ftsType = (e) => (/consult/i.test(e.type || '') ? 'CONSULTANT' : 'DIRECT EMPLOYEE');
  function companyWorkbook(co, data, year, emps = data.employees, lang = 'en') {
    const totals = workbookTotals(co);
    const width = 8 + 12 * WB_BLOCK;
    const blank = () => Array(width).fill('');
    const r1 = blank(); r1[0] = year; r1[1] = 'PLEASE USE ONE OF THE FOLLOWING CODES TO REPORT ACTIVITY';
    symbolColumns(co).forEach((s, i) => { r1[8 + i * 2] = numIfDigits(s); });
    const r2 = blank(), r3 = blank();
    WB_META.forEach((h, i) => { r3[i] = h; });
    for (let m = 0; m < 12; m++) {
      const s = 8 + m * WB_BLOCK;
      r2[s] = (lang === 'ar' ? MONTHS_AR : MONTHS_EN)[m];
      for (let d = 1; d <= 31; d++) r3[s + d - 1] = d;
      totals.forEach((t, k) => { r3[s + 32 + k] = numIfDigits(t); });
    }
    const rows = [r1, r2, r3];
    for (const e of emps) {
      const a = blank(), w = blank();
      a[0] = numIfDigits(e.empNo); a[1] = L(e.name, lang === 'ar' ? 'ar' : 'en') || L(e.name, 'ar');
      a[2] = e.position || ''; a[3] = ftsRole(co, e); a[4] = e.rotation || ''; a[5] = e.department || ''; a[6] = e.area || ''; a[7] = ftsType(e);
      w[0] = a[0]; w[1] = a[1];
      const row = data.ts[e.id] || {};
      for (let m = 0; m < 12; m++) {
        const s = 8 + m * WB_BLOCK, counts = {};
        const days = new Date(Date.UTC(year, m + 1, 0)).getUTCDate();
        for (let d = 1; d <= days; d++) {
          const iso = `${year}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
          const en = row[iso];
          if (!en) continue;
          const code = companyCode(co, en);
          a[s + d - 1] = numIfDigits(code);
          counts[code] = (counts[code] || 0) + 1;
          if (en.wbs) w[s + d - 1] = numIfDigits(en.wbs);
        }
        totals.forEach((t, k) => { a[s + 32 + k] = counts[t] || 0; });
      }
      rows.push(a, w);
    }
    return rows;
  }
  /** Import a company timesheet workbook (any sheet with a 1…31 day header row). Matches employees by ID (unique). */
  function parseCompanyWorkbook(co, data, sheets, { year: wantYear } = {}) {
    const pv = { employees: { add: [], update: [] }, entries: [], errors: [], sheets: [], years: [] };
    const byNo = new Map(data.employees.map((e) => [String(e.empNo), e]));
    const added = new Map();
    const wbsDefault = (co.lists.combos || []).find((x) => x.status === 'P' && x.allowances.length === 1 && x.allowances[0] === 'BONUS')?.symbol || statusSym(co, 'P');
    for (const sh of sheets) {
      const m = sh.rows;
      let dayRow = -1, monthRow = -1;
      for (let r = 0; r < Math.min(25, m.length); r++) {
        const row = m[r] || [];
        if (monthRow < 0 && row.some((c) => monthIndex(c))) monthRow = r;
        if (dayRow < 0 && row.filter((c) => /^\d{1,2}$/.test(String(c).trim()) && Number(c) >= 1 && Number(c) <= 31).length >= 10) dayRow = r;
      }
      if (dayRow < 0) continue;
      const year = Number(String(m[0]?.[0] ?? '').match(/\b(20\d\d)\b/)?.[1] || String(sh.name).match(/\b(20\d\d)\b/)?.[1] || wantYear || new Date().getUTCFullYear());
      if (wantYear && year !== Number(wantYear)) continue;
      // day columns: per month block, day numbers must increase; totals headers (e.g. "30") after the days are skipped
      const markers = new Map();
      if (monthRow >= 0) (m[monthRow] || []).forEach((c, i) => { const mi = monthIndex(c); if (mi) markers.set(i, mi); });
      const cols = new Map();
      const hdr = m[dayRow] || [];
      let month = markers.size ? 0 : 1, last = 0;
      for (let c = 2; c < hdr.length; c++) {
        if (markers.has(c)) { month = markers.get(c); last = 0; }
        const raw = String(hdr[c] ?? '').trim();
        if (!/^\d{1,2}$/.test(raw)) continue;
        const d = Number(raw);
        if (d < 1 || d > 31) continue;
        if (d <= last) { if (!markers.size && d === 1) month++; else { last = 99; continue; } }
        if (!month || month > 12) continue;
        last = d;
        if (d <= new Date(Date.UTC(year, month, 0)).getUTCDate()) cols.set(c, `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
      }
      let n = 0;
      for (let r = dayRow + 1; r < m.length; r++) {
        const a = m[r] || [];
        const id = String(a[0] ?? '').trim();
        if (!id || id.startsWith('=') || /^id/i.test(id)) continue;
        const b = m[r + 1] || [];
        const idB = String(b[0] ?? '').trim();
        const hasWbs = r + 1 < m.length && (idB === id || idB.startsWith('=') || (!idB && !String(b[2] ?? '').trim()));
        let emp = byNo.get(id) || added.get(id);
        if (!emp) {
          const nm = String(a[1] ?? '').trim();
          const role = co.lists.roles.find((x) => x.toLowerCase() === String(a[3] ?? '').trim().toLowerCase()) || 'Field';
          const type = /consult/i.test(`${a[7] ?? ''}`) ? (co.lists.employmentTypes.find((t) => /consult/i.test(t)) || co.lists.employmentTypes[0]) : co.lists.employmentTypes[0];
          emp = { id: uid('emp'), active: true, empNo: id, name: { en: hasArabic(nm) ? '' : nm || id, ar: hasArabic(nm) ? nm : '' }, role, type, site: '', client: '', mobile: '', nationality: '',
            position: String(a[2] ?? '').trim(), rotation: String(a[4] ?? '').trim(), department: String(a[5] ?? '').trim(), area: String(a[6] ?? '').trim() };
          added.set(id, emp); pv.employees.add.push(emp);
        }
        for (const [c, date] of cols) {
          const raw = String(a[c] ?? '').trim();
          const wbsRaw = hasWbs ? String(b[c] ?? '').trim() : '';
          const wbs = !wbsRaw || /^(nan|none|-)$/i.test(wbsRaw) || wbsRaw.startsWith('=') ? '' : wbsRaw;
          if ((!raw || /^(nan|none|-)$/i.test(raw)) && !wbs) continue;
          const e = decodeCell(raw && !/^(nan|none|-)$/i.test(raw) ? raw : wbsDefault, co);
          if (!e || e.unknown || e.badAllowance) { pv.errors.push({ row: r + 1, date, reason: `unknown code ${raw}` }); continue; }
          const entry = { c: e.c, b: e.b };
          if (e.cty) entry.cty = e.cty;
          if (wbs) { entry.wbs = wbs; const st = siteByWbs(co, wbs); if (st) entry.site = st.id; }
          pv.entries.push({ emp: emp.id, date, entry }); n++;
        }
        if (hasWbs) r++;
      }
      pv.sheets.push({ name: sh.name, year, entries: n });
      if (!pv.years.includes(year)) pv.years.push(year);
    }
    if (!pv.sheets.length) pv.errors.push({ row: 1, reason: 'no timesheet sheet found (needs a row of day numbers 1…31)' });
    return pv;
  }

  // ---------------------------------------------------------------- IO: Field-Time-Sheet (FTS) whole state
  // FTS keeps { employees, entries, opsJobs, rigsList } in IndexedDB "FieldTimeTRS_Enterprise_DB" / store "app_state".
  const FTS_DB = { name: 'FieldTimeTRS_Enterprise_DB', store: 'app_state', keys: ['employees', 'entries', 'opsJobs', 'rigsList'] };
  const isFts = (o) => !!o && typeof o === 'object' && Array.isArray(o.employees) && Array.isArray(o.entries) && !o.app;
  function ftsSize(co, s) {
    const raw = String(s ?? '').replace(/["”]/g, '').trim();
    if (!raw) return '';
    return co.lists.sizes.find((x) => x.replace(/["”]/g, '').trim() === raw) || `${raw}"`;
  }
  /** Convert an FTS state into this app's records. Returns { company, employees:{add,update}, entries, jobs, counts, errors }. */
  function fromFieldTime(co, data, fts) {
    if (!isFts(fts)) throw new Error('Not a Field-Time-Sheet backup (needs employees + entries)');
    const errors = [];
    const company = clone(co);
    const sites = company.lists.sites, clients = company.lists.clients;
    let newSites = 0, newClients = 0;
    for (const r of fts.rigsList || []) {
      const name = String(r.name || '').trim(), client = String(r.client || '').trim(), wbs = String(r.wbs ?? '').trim();
      if (!name && !wbs) continue;
      if (client && !clients.some((x) => x.code.toLowerCase() === client.toLowerCase())) { clients.push({ id: `cl_${client.toLowerCase().replace(/\W+/g, '')}`, code: client, name: { en: client, ar: client }, contracts: [] }); newClients++; }
      const cl = clients.find((x) => x.code.toLowerCase() === client.toLowerCase())?.code || '';
      if (wbs && siteByWbs(company, wbs)) continue;
      const key = name.replace(/\s+/g, '').toUpperCase();
      const ex = sites.find((x) => x.code.replace(/\s+/g, '').toUpperCase() === key);
      if (ex) { ex.wbs = [ex.wbs, wbs].filter(Boolean).join(', '); if (!ex.client) ex.client = cl; continue; }
      sites.push({ id: uid('st'), code: name || `WBS-${wbs}`, name: { en: name || `WBS ${wbs}`, ar: name || `WBS ${wbs}` }, kind: 'Rig', group: 'Rig', country: company.homeCountry || 'SA', client: cl, wbs });
      newSites++;
    }
    const byNo = new Map(data.employees.map((e) => [String(e.empNo), e]));
    const emps = { add: [], update: [] };
    const idOf = new Map();
    for (const f of fts.employees || []) {
      const no = String(f.id ?? '').trim();
      if (!no) continue;
      const nm = String(f.name || '').trim(), ex = byNo.get(no);
      const role = company.lists.roles.find((x) => x.toLowerCase() === String(f.workSite || f.category || '').toLowerCase()) || ex?.role || 'Field';
      const type = /consult/i.test(`${f.contractType || ''} ${f.status || ''}`) ? (company.lists.employmentTypes.find((t) => /consult/i.test(t)) || 'Consultant') : (ex?.type || company.lists.employmentTypes[0]);
      const e = { ...(ex || { id: uid('emp'), active: true, site: '', client: '', nationality: '' }), empNo: no,
        name: { en: hasArabic(nm) ? ex?.name?.en || '' : nm || ex?.name?.en || no, ar: hasArabic(nm) ? nm : ex?.name?.ar || '' },
        role, type, mobile: String(f.phone || '').trim() || ex?.mobile || '', position: f.position || ex?.position || '', rotation: f.rotation || ex?.rotation || '',
        department: f.department || ex?.department || '', area: f.area || ex?.area || '' };
      (ex ? emps.update : emps.add).push(e);
      idOf.set(no, e.id);
    }
    const entries = [];
    for (const f of fts.entries || []) {
      if (!f) continue;
      const emp = idOf.get(String(f.empId ?? '').trim()) || byNo.get(String(f.empId ?? '').trim())?.id;
      if (!emp) { errors.push({ reason: `unknown employee ${f.empId}`, date: f.date }); continue; }
      if (!D.valid(f.date)) { errors.push({ reason: `bad date ${f.date}` }); continue; }
      const code = String(f.code || '').trim();
      if (!code) continue;
      const e = decodeCell(code, company);
      if (!e || e.unknown || e.badAllowance) { errors.push({ reason: `unknown code ${code}`, date: f.date }); continue; }
      const wbs = String(f.wbs ?? '').trim();
      const entry = compact({ c: e.c, cty: e.cty, wbs, site: siteByWbs(company, wbs)?.id, size: ftsSize(company, f.size), revenue: f.revenue === '' || f.revenue == null || Number.isNaN(Number(f.revenue)) ? '' : Number(f.revenue), note: f.note });
      entry.b = e.b;
      entries.push({ emp, date: f.date, entry });
    }
    const jobs = [];
    for (const j of fts.opsJobs || []) {
      const sched = String(j.schedule || '').replace(' ', 'T');
      const date = sched.slice(0, 10);
      const wbs = String(j.wbs ?? '').trim();
      const site = siteByWbs(company, wbs)?.id || '';
      const parsed = parseCompanyCode(company, j.jobCode || '') ;
      const at = D.valid(date) ? `${date}T00:00:00.000Z` : '';
      jobs.push({ id: `job_fts_${String(j.id || uid('x')).replace(/[^\w-]/g, '')}`, wbs, client: String(j.client || '').trim() || company.lists.sites.find((x) => x.id === site)?.client || '', contract: '', site,
        sizes: j.size ? [ftsSize(company, j.size)] : [], status: String(j.status).toUpperCase() === 'CLOSED' ? 'Completed' : 'In Progress', start: D.valid(date) ? date : '', end: '', schedule: D.valid(date) ? sched : '',
        jobCode: parsed ? companyCode(company, { c: parsed.c, b: parsed.b }) : '', revenue: j.revenue === '' || j.revenue == null ? undefined : Number(j.revenue) || undefined,
        crew: (j.crewIds || []).map((x) => idOf.get(String(x)) || byNo.get(String(x))?.id).filter(Boolean).map((emp) => ({ emp, role: '' })), equipment: [], notes: '', safety: '',
        thread: (j.messages || []).map((msg, i) => ({ id: `fts_${i}`, text: String(msg.text || ''), files: (msg.attachments || []).map((a, k) => ({ id: `fts_missing_${i}_${k}`, name: String(a?.name || a || 'file'), type: a?.type || '', size: 0 })), at: at || '', by: 'Field-Time-Sheet' })) });
    }
    return { company: newSites || newClients ? company : null, employees: emps, entries, jobs, counts: { sites: newSites, clients: newClients, employees: emps.add.length + emps.update.length, entries: entries.length, jobs: jobs.length }, errors };
  }
  /** This app → FTS-shaped JSON (to hand data back to Field-Time-Sheet tools or flows). */
  function toFieldTime(co, data) {
    const employees = data.employees.map((e) => ({ id: e.empNo, name: L(e.name, 'en') || L(e.name, 'ar'), phone: e.mobile || '', position: e.position || '', workSite: ftsRole(co, e), category: ftsRole(co, e), contractType: ftsType(e), rotation: e.rotation || '', department: e.department || '', area: e.area || '', status: /consult/i.test(e.type) ? 'Consultant' : 'Employee' }));
    const entries = [];
    for (const e of data.employees) for (const [date, en] of Object.entries(data.ts[e.id] || {})) {
      const s = siteOf(co, en.site);
      entries.push({ id: `${e.empNo}_${date}`, empId: e.empNo, date, code: companyCode(co, en), wbs: en.wbs || '', size: String(en.size || '').replace(/"/g, ''), rig: s ? `${s.code}${s.client ? ` ${s.client}` : ''}` : '', revenue: en.revenue ?? '' });
    }
    const rigsList = co.lists.sites.filter((s) => s.wbs).flatMap((s) => String(s.wbs).split(/[\s,;]+/).filter(Boolean).map((w) => ({ id: `${s.id}_${w}`, name: s.code, client: s.client || '', wbs: w })));
    const opsJobs = data.jobs.filter((j) => j.schedule).map((j) => ({ id: j.id, wbs: j.wbs, rig: siteOf(co, j.site)?.code || '', client: j.client || '', size: String((j.sizes || [])[0] || '').replace(/"/g, ''), revenue: j.revenue ?? '', schedule: j.schedule, jobCode: j.jobCode || '',
      crewIds: (j.crew || []).map((c) => empById(data, c.emp)?.empNo).filter(Boolean), status: ['Completed', 'Cancelled'].includes(j.status) ? 'CLOSED' : 'OPEN', messages: (j.thread || []).map((m) => ({ text: m.text, attachments: (m.files || []).map((f) => ({ name: f.name })), time: m.at })) }));
    return { employees, entries, opsJobs, rigsList };
  }

  // ---------------------------------------------------------------- snapshot
  function snapshot(state, cid, meta = {}) {
    const co = clone(state.companies[cid]);
    const data = clone(state.data[cid]);
    data.settings.sync = { ...data.settings.sync, token: '' }; // never export secrets
    data.outbox = [];
    data.syncCursor = null; data.syncRejected = []; data.cloudUser = null; data.lastSync = null;
    delete data.alerts; delete data.alertSt; // this device's alerts and read marks stay on this device
    return { app: 'ops', schema: SCHEMA, meta: { exportedAt: meta.at || new Date().toISOString(), exportedBy: meta.by || '', company: { id: co.id, name: co.name, colors: co.colors, logo: co.logo } }, company: co, data };
  }
  function importSnapshot(state, snap, mode = 'replace') {
    if (!snap || snap.app !== 'ops' || !snap.company || !snap.data) throw new Error('Not an ops snapshot');
    const s = clone(state);
    const id = snap.company.id;
    const incoming = { ...emptyData(), ...clone(snap.data) };
    if (mode === 'replace' || !s.data[id]) {
      const keepToken = s.data[id]?.settings?.sync?.token || '';
      s.companies[id] = clone(snap.company);
      s.data[id] = incoming;
      s.data[id].settings.sync.token = keepToken;
    } else {
      const cur = s.data[id];
      s.companies[id] = (snap.company.updatedAt || '') > (s.companies[id].updatedAt || '') ? clone(snap.company) : s.companies[id];
      const mergeArr = (a, b) => { const m = new Map(a.map((x) => [x.id, x])); for (const x of b) { const c = m.get(x.id); if (!c || (x.updatedAt || '') > (c.updatedAt || '')) m.set(x.id, x); } return [...m.values()]; };
      cur.employees = mergeArr(cur.employees, incoming.employees);
      cur.jobs = mergeArr(cur.jobs, incoming.jobs);
      for (const [emp, row] of Object.entries(incoming.ts)) {
        const r = (cur.ts[emp] ??= {});
        for (const [d, e] of Object.entries(row)) if (!r[d] || (e.at || '') > (r[d].at || '')) r[d] = e;
      }
      for (const l of incoming.locks) if (!cur.locks.some((x) => x.from === l.from && x.to === l.to && (x.emp || '') === (l.emp || ''))) cur.locks.push(l);
      for (const [emp, row] of Object.entries(incoming.techTs || {})) { const r = ((cur.techTs ??= {})[emp] ??= {}); for (const [d, e] of Object.entries(row)) if (!r[d] || (e.at || '') > (r[d].at || '')) r[d] = e; }
      for (const k of ['assets', 'certs', 'maint', 'preps', 'crewCerts', 'leaves', 'contracts', 'contacts', 'activities', 'invoices', 'payroll', 'jobUpdates', 'hseReports', 'tsRequests', 'tsPeriods']) cur[k] = mergeArr(cur[k] || [], incoming[k] || []);
      for (const k of ['fleet', 'crewStatus']) cur[k] = { ...(incoming[k] || {}), ...(cur[k] || {}) };
    }
    s.activeId = id;
    return migrate(s);
  }

  // ---------------------------------------------------------------- WhatsApp hub
  const FSI = '⁨', PDI = '⁩';
  const iso2 = (x) => `${FSI}${x}${PDI}`; // isolate IDs/numbers inside Arabic text
  const WA = {
    phone: (n) => { let d = String(n || '').replace(/[^\d]/g, ''); if (d.startsWith('00')) d = d.slice(2); return d; },
    isGroup: (s) => /chat\.whatsapp\.com\//i.test(String(s || '')),
    link(target, text) {
      if (WA.isGroup(target)) return { url: String(target).trim(), copyFirst: true };
      const p = WA.phone(target);
      return { url: `https://wa.me/${p}?text=${encodeURIComponent(text)}`, copyFirst: false, missing: !p };
    },
  };
  const header = (co, lang, key) => `🏢 ${L(co.name, lang)}\n*${t(lang, key)}*`;
  const crewLines = (co, data, job, lang) => (job.crew || []).map((c) => { const e = empById(data, c.emp); return `• ${e ? empName(e, lang) : c.emp}${e ? ` (${iso2(e.empNo)})` : ''}${c.role ? ` — ${c.role}` : ''}`; });
  const jobBlock = (co, data, job, lang) => {
    if (!job) return [];
    const s = siteOf(co, job.site);
    return [
      `🔧 ${t(lang, 'wa.l.job')}: ${iso2(job.wbs)}`,
      `🏷 ${t(lang, 'wa.l.client')}: ${job.client || '—'}${job.contract ? ` · ${job.contract}` : ''}`,
      `📍 ${t(lang, 'wa.l.site')}: ${s ? L(s.name, lang) : '—'}`,
      `📐 ${t(lang, 'wa.l.sizes')}: ${(job.sizes || []).map(iso2).join(', ') || '—'}`,
      `🗓 ${t(lang, 'wa.l.dates')}: ${iso2(job.start || '—')} → ${iso2(job.end || '…')}`,
    ];
  };
  const codeLabel = (co, lang, c) => `${c} (${t(lang, `code.${c}`)})`;
  WA.mgmt = {
    dispatch: ({ company: co, data, job, lang = 'en' }) => [header(co, lang, 'wa.h.dispatch'), ...jobBlock(co, data, job, lang),
      `👷 ${t(lang, 'wa.l.crew')}:`, ...crewLines(co, data, job, lang),
      ...(job.equipment?.length ? [`🧰 ${t(lang, 'f.equipment')}: ${job.equipment.map((x) => x.name || x).join(', ')}`] : []),
      ...(job.notes ? [`📝 ${t(lang, 'wa.l.notes')}: ${job.notes}`] : []), ...(job.safety ? [`⚠️ ${t(lang, 'f.safety')}: ${job.safety}`] : [])].join('\n'),
    reminder: ({ company: co, data, job, lang = 'en', date }) => {
      const missing = (job.crew || []).map((c) => empById(data, c.emp)).filter((e) => e && !data.ts[e.id]?.[date]);
      return [header(co, lang, 'wa.h.reminder'), `🔧 ${t(lang, 'wa.l.job')}: ${iso2(job.wbs)}`, `🗓 ${t(lang, 'wa.l.date')}: ${iso2(date)}`,
        ...(missing.length ? [`${t(lang, 'wa.l.missing')} ${iso2(date)}:`, ...missing.map((e) => `• ${empName(e, lang)} (${iso2(e.empNo)})`)] : [t(lang, 'wa.l.all')])].join('\n');
    },
    alert: ({ company: co, data, job, lang = 'en', date, text }) => [header(co, lang, 'wa.h.alert'), `🚨 ${t(lang, 'wa.l.alert')}: ${text || ''}`,
      ...jobBlock(co, data, job, lang).slice(0, 3), `🗓 ${t(lang, 'wa.l.date')}: ${iso2(date)}`, ...(job?.safety ? [`⚠️ ${job.safety}`] : [])].join('\n'),
  };
  const techHead = (co, data, emp, job, lang, key, date) => {
    const s = siteOf(co, data.ts[emp.id]?.[date]?.site || job?.site || emp.site);
    return [header(co, lang, key), `👷 ${t(lang, 'wa.l.emp')}: ${empName(emp, lang)} (${iso2(emp.empNo)}) — ${emp.role}`, `🗓 ${t(lang, 'wa.l.date')}: ${iso2(date)}`,
      ...(job ? [`🔧 ${t(lang, 'wa.l.job')}: ${iso2(job.wbs)}${job.client ? ` · ${job.client}` : ''}`] : []), `📍 ${t(lang, 'wa.l.site')}: ${s ? L(s.name, lang) : '—'}`];
  };
  WA.tech = {
    status: ({ company: co, data, emp, job, date, lang = 'en' }) => {
      const e = data.ts[emp.id]?.[date];
      const def = e && codeDef(co, e.c);
      const p = periodForEmployee(co, emp, date);
      const tt = totals(co, data, emp.id, p.days);
      const lines = techHead(co, data, emp, job, lang, 'wa.h.status', date);
      lines.push(`✅ ${t(lang, 'wa.l.status')}: ${e ? `${iso2(companyCode(co, e))} (${t(lang, `code.${e.c}`)})` : '—'}${def?.trackCountry ? ` · ${t(lang, `cty.${entryCountry(co, e)}`)}` : ''}`);
      if (e?.b?.length) lines.push(`💰 ${t(lang, 'wa.l.bonus')}: ${e.b.map((k) => `${iso2(allowSym(co, k))} ${L(allowDef(co, k)?.name, lang)}`).join(' + ')}`);
      lines.push(`📊 ${t(lang, 'wa.l.period')} ${iso2(p.from)} → ${iso2(p.to)}: ${symbolColumns(co).filter((x) => tt.symbols[x]).map((x) => `${iso2(x)} ${tt.symbols[x]}`).join(' · ') || '—'}`);
      if (e?.note) lines.push(`📝 ${e.note}`);
      return lines.join('\n');
    },
    issue: ({ company: co, data, emp, job, date, lang = 'en', hours, reason }) => [...techHead(co, data, emp, job, lang, 'wa.h.issue', date),
      `⏱ ${t(lang, 'wa.l.npt')}: ${iso2(hours ?? 0)}`, `❗ ${t(lang, 'wa.l.reason')}: ${reason || '—'}`].join('\n'),
    request: ({ company: co, data, emp, job, date, lang = 'en', kind, details }) => [...techHead(co, data, emp, job, lang, 'wa.h.request', date),
      `📌 ${t(lang, 'wa.l.kind')}: ${kind}${I18N[lang][`wa.kind.${kind}`] && lang !== 'en' ? ` (${t(lang, `wa.kind.${kind}`)})` : ''}`, `📝 ${t(lang, 'wa.l.details')}: ${details || '—'}`].join('\n'),
  };

  // ---------------------------------------------------------------- branding
  const Brand = {
    rgb: (hex) => { let h = String(hex).replace('#', ''); if (h.length === 3) h = h.split('').map((c) => c + c).join(''); const n = parseInt(h, 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; },
    lum: (hex) => { const [r, g, b] = Brand.rgb(hex).map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; },
    contrast: (a, b) => { const [x, y] = [Brand.lum(a), Brand.lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); },
    ink: (bg) => (Brand.contrast('#FFFFFF', bg) >= 4.5 ? '#FFFFFF' : '#111827'),
    hex: (r, g, b) => `#${[r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`.toUpperCase(),
    mix: (a, b, w) => { const A = Brand.rgb(a), B = Brand.rgb(b); return Brand.hex(...A.map((v, i) => v * (1 - w) + B[i] * w)); },
    // Make a brand colour usable as text/marks on a surface (≥ 3:1) by stepping toward white/black.
    onSurface: (c, surface) => { let x = c; const toward = Brand.lum(surface) < 0.2 ? '#FFFFFF' : '#000000'; for (let i = 0; i < 20 && Brand.contrast(x, surface) < 3; i++) x = Brand.mix(x, toward, 0.08); return x; },
    // Flag a brand colour that would be nearly invisible on the light surface (it is auto-stepped on dark).
    check: ({ primary, accent }) => {
      const issues = [['primary', primary], ['accent', accent]].filter(([, c]) => Brand.contrast(c, '#FFFFFF') < 1.6).map(([k]) => k);
      return { ok: issues.length === 0, issues };
    },
    initials: (name) => {
      const words = String(name || '').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
      return (words.length >= 2 ? words[0][0] + words[1][0] : (words[0] || '?').slice(0, 2)).toUpperCase();
    },
    monogram: (name, color) => {
      const ini = Brand.initials(name);
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" role="img" aria-label="${xmlEsc(name)}"><rect width="64" height="64" rx="14" fill="${color}"/><text x="32" y="41" text-anchor="middle" font-family="Inter,Cairo,system-ui,sans-serif" font-size="${ini.length > 1 ? 24 : 30}" font-weight="700" fill="${Brand.ink(color)}">${xmlEsc(ini)}</text></svg>`;
    },
    sanitizeSvg: (s) => String(s || '')
      .replace(/<script[\s\S]*?<\/script\s*>/gi, '').replace(/<script[^>]*\/?>/gi, '')
      .replace(/<foreignObject[\s\S]*?<\/foreignObject\s*>/gi, '')
      .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/(href|xlink:href)\s*=\s*("|')\s*javascript:[^"']*\2/gi, '')
      .replace(/javascript:/gi, '')
      .replace(/^[\s\S]*?(<svg)/i, '$1'),
    vars: (co, theme) => {
      const surf = theme === 'dark' ? '#161B22' : '#FFFFFF';
      const { primary, accent } = co.colors;
      return {
        '--brand-primary': primary, '--brand-accent': accent, '--brand-primary-ink': Brand.ink(primary), '--brand-accent-ink': Brand.ink(accent),
        '--brand-primary-on-surface': Brand.onSurface(primary, surf), '--brand-accent-on-surface': Brand.onSurface(accent, surf),
      };
    },
    logoSrc: (co, lang = 'en') => {
      const lg = co.logo || {};
      if (lg.kind === 'upload' && lg.src) return lg.src;
      if (lg.kind === 'url' && lg.src) return lg.src;
      if (lg.kind === 'svg' && lg.src) return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(Brand.sanitizeSvg(lg.src))}`;
      return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(Brand.monogram(L(co.name, 'en') || L(co.name, lang), co.colors.primary))}`;
    },
  };

  /** A clean start: one empty company (no clients, sites, codes, employees or jobs), no sample data. */
  function emptyState(prefs = { lang: 'ar', theme: 'light' }) {
    const st = initialState(defaultCompany(), emptyData());
    st.prefs = { lang: prefs.lang || 'ar', theme: prefs.theme || 'light' };
    return st;
  }

  // ---------------------------------------------------------------- seed (realistic, deterministic, relative to "now")
  function seed(now = new Date()) {
    const today = D.today(now);
    const co = defaultCompany({ id: 'co_demo', name: { en: 'MoTTIS', ar: 'MoTTIS' }, tagline: { en: 'Tubular Running Services · Demo data', ar: 'خدمات تنزيل الأنابيب · بيانات تجريبية' }, colors: { primary: '#1F3A5F', accent: '#F59E0B' } });
    // Demo only: fictional clients, sites and codes so every screen has something to show. A new company starts empty.
    Object.assign(co.lists, {
      clients: [
        { id: 'cl_a', code: 'CLA', name: { en: 'Client A', ar: 'العميل أ' }, contracts: [{ id: 'ct_a1', code: 'C01', name: 'Frame contract' }] },
        { id: 'cl_b', code: 'CLB', name: { en: 'Client B', ar: 'العميل ب' }, contracts: [{ id: 'ct_b1', code: 'C02', name: 'Call-off contract' }] },
        { id: 'cl_c', code: 'CLC', name: { en: 'Client C', ar: 'العميل ج' }, contracts: [{ id: 'ct_c1', code: 'C03', name: 'Workover contract' }] },
      ],
      sites: [
        { id: 'st_rig101', code: 'RIG101', name: { en: 'Rig 101', ar: 'حفار 101' }, kind: 'Rig', group: 'Rig', country: 'SA', client: 'CLA', wbs: '1001' },
        { id: 'st_rig205', code: 'RIG205', name: { en: 'Rig 205', ar: 'حفار 205' }, kind: 'Rig', group: 'Rig', country: 'SA', client: 'CLB', wbs: '1002' },
        { id: 'st_rig310', code: 'RIG310', name: { en: 'Rig 310', ar: 'حفار 310' }, kind: 'Rig', group: 'Rig', country: 'SA', client: 'CLC', wbs: '1003' },
        { id: 'st_base', code: 'BASE', name: { en: 'Main Base', ar: 'القاعدة الرئيسية' }, kind: 'Base', group: 'Base', country: 'SA' },
      ],
      bonusCodes: [
        { ...newAllowance('BONUS'), symbol: 'B', name: { en: 'Rig bonus', ar: 'بدل الحفار' }, siteKinds: ['Rig'], rate: 150 },
        { ...newAllowance('FOOD'), symbol: 'F', name: { en: 'Food allowance', ar: 'بدل الطعام' }, rate: 40 },
        { ...MOVE_DEF(), rate: 100 },
      ],
      skills: ['Tong operator', 'CRT operator', 'Torque-turn operator', 'Stabber', 'Supervisor', 'Helper'],
      combos: [
        { status: 'P', allowances: ['BONUS', 'FOOD'], symbol: 'BF' },
        { status: 'P', allowances: ['BONUS'], symbol: 'B' },
        { status: 'P', allowances: ['FOOD'], symbol: 'F' },
      ],
    });
    const data = emptyData();
    let rnd = 20251116;
    const rand = () => { rnd = (rnd * 1103515245 + 12345) % 2147483648; return rnd / 2147483648; };
    const people = [
      ['E1001', 'Employee 1', 'الموظف 1', 'Field', 'Direct', 'st_rig101', 'CLA', 'Saudi'],
      ['E1002', 'Employee 2', 'الموظف 2', 'Field', 'Consultant', 'st_rig101', 'CLA', 'Egyptian'],
      ['E1003', 'Employee 3', 'الموظف 3', 'Field', 'Direct', 'st_rig101', 'CLA', 'Saudi'],
      ['E1004', 'Employee 4', 'الموظف 4', 'Field', 'Consultant', 'st_rig205', 'CLB', 'Egyptian'],
      ['E1005', 'Employee 5', 'الموظف 5', 'Field', 'Direct', 'st_rig205', 'CLB', 'Saudi'],
      ['E1006', 'Employee 6', 'الموظف 6', 'Field', 'Consultant', 'st_rig205', 'CLB', 'Jordanian'],
      ['E1007', 'Employee 7', 'الموظف 7', 'Field', 'Consultant', 'st_rig310', 'CLC', 'Egyptian'],
      ['E1008', 'Employee 8', 'الموظف 8', 'Field', 'Direct', 'st_rig310', 'CLC', 'Saudi'],
      ['E1009', 'Employee 9', 'الموظف 9', 'Field', 'Consultant', 'st_rig310', 'CLC', 'Sudanese'],
      ['E1010', 'Employee 10', 'الموظف 10', 'Workshop', 'Direct', 'st_base', '', 'Egyptian'],
      ['E1011', 'Employee 11', 'الموظف 11', 'Workshop', 'Direct', 'st_base', '', 'Saudi'],
      ['E1012', 'Employee 12', 'الموظف 12', 'Workshop', 'Consultant', 'st_base', '', 'Egyptian'],
      ['E1013', 'Employee 13', 'الموظف 13', 'Office', 'Direct', 'st_base', '', 'Saudi'],
      ['E1014', 'Sophia Reed', 'صوفيا ريد', 'Office', 'Direct', 'st_base', '', 'Egyptian'],
    ];
    data.employees = people.map(([empNo, en, ar, role, type, site, client, nat], i) => ({
      id: `emp_${empNo}`, empNo, name: { en, ar }, role, type, site, client, nationality: nat, mobile: `+9665${String(50000000 + i * 1234567).slice(0, 8)}`, pinHash: pinHash('0000'), active: true, // demo PIN (fictional demo company only)
      position: role === 'Field' ? ['Tong Operator', 'CRT Operator', 'Stabber'][i % 3] : role === 'Workshop' ? 'Mechanic' : 'Coordinator', rotation: type === 'Consultant' ? '2/1' : '11/1', department: `TRS - ${client || 'BASE'}`, area: 'KSA',
      skills: role === 'Field' ? [{ skill: ['Tong operator', 'CRT operator', 'Stabber'][i % 3], level: SKILL_LEVELS[(i * 2 + 1) % 3], note: '' }, ...(i % 2 ? [{ skill: 'Torque-turn operator', level: 'Competent', note: '' }] : []), ...(i === 0 ? [{ skill: 'Supervisor', level: 'Expert', note: '' }] : [])] : [],
    }));
    const E = (no) => `emp_${no}`;
    const cur = period('semi-monthly-16-15', today);
    const prevStart = D.add(cur.from, -1);
    const prev = period('semi-monthly-16-15', prevStart);
    const job = (wbs, client, contract, site, sizes, status, startOff, endOff, crew, extra = {}) => ({
      id: `job_${wbs}`, wbs, client, contract, site, sizes, status, start: D.add(today, startOff), end: endOff === null ? '' : D.add(today, endOff),
      crew: crew.map(([no, role]) => ({ emp: E(no), role })),
      equipment: [{ name: 'Power tong 14"', done: false }, { name: 'CRT 500T', done: false }, { name: 'Torque-turn system', done: false }, { name: 'Elevators & slips', done: false }],
      notes: '', safety: 'H2S area — personal monitors mandatory. Pre-job safety meeting 06:00.', ...extra,
    });
    data.jobs = [
      job('CLA-C01-RIG101-001', 'CLA', 'C01', 'st_rig101', ['13 3/8"', '9 5/8"'], 'In Progress', -6, 3, [['E1001', 'Supervisor'], ['E1002', 'CRT Operator'], ['E1003', 'Tong Operator']], { notes: 'Run 9 5/8" casing after 13 3/8" cement job.' }),
      job('CLB-C02-RIG205-001', 'CLB', 'C02', 'st_rig205', ['7"', '4 1/2"'], 'In Progress', -3, 4, [['E1004', 'Supervisor'], ['E1005', 'Tong Operator'], ['E1006', 'Helper']], { notes: '7" liner + 4 1/2" tubing completion.' }),
      job('CLC-C03-RIG310-001', 'CLC', 'C03', 'st_rig310', ['2 7/8"', '3 1/2"'], 'Mobilizing', 1, 6, [['E1007', 'Supervisor'], ['E1008', 'Tong Operator'], ['E1009', 'Helper']], { notes: 'Workover — pull & run 3 1/2" tubing.' }),
      job('CLA-C01-RIG101-002', 'CLA', 'C01', 'st_rig101', ['20"', '30"'], 'Completed', -24, -18, [['E1001', 'Supervisor'], ['E1003', 'Tong Operator']], { revenue: 48500, hours: 41, npt: 3.5, joints: 96 }),
      job('CLB-C02-RIG205-002', 'CLB', 'C02', 'st_rig205', ['9 5/8"'], 'Completed', -16, -12, [['E1004', 'Supervisor'], ['E1005', 'Tong Operator']], { revenue: 36200, hours: 33, npt: 1.5, joints: 182 }),
      job('CLC-C03-RIG310-002', 'CLC', 'C03', 'st_rig310', ['2 3/8"'], 'Completed', -11, -9, [['E1007', 'Supervisor'], ['E1009', 'Helper']], { revenue: 18900, hours: 22, npt: 0, joints: 240 }),
      job('CLA-C01-RIG101-003', 'CLA', 'C01', 'st_rig101', ['7"'], 'Planned', 5, 9, [['E1002', 'CRT Operator'], ['E1003', 'Tong Operator']], { notes: '7" liner run on drill pipe.' }),
      job('CLC-C03-BASE-001', 'CLC', 'C03', 'st_base', ['5 1/2"'], 'Standby', -2, null, [['E1010', 'Workshop'], ['E1011', 'Workshop']], { notes: 'Tool preparation & pressure test at the main base.', safety: 'Pressure test exclusion zone.' }),
    ];
    for (const j of data.jobs) for (const eq of j.equipment) eq.done = j.status === 'Completed';
    // Timesheets: previous + current cycle up to yesterday (today left for the check-in demo)
    const days = D.range(prev.from, D.add(today, -1));
    const rotation = (i, d) => (D.diff(prev.from, d) + i * 3) % 28; // 21 on / 7 off style rotation per person
    data.employees.forEach((e, i) => {
      const row = (data.ts[e.id] = {});
      for (const d of days) {
        let entry;
        const r = rotation(i, d);
        if (e.role === 'Field') {
          if (r < 21) { const x = rand(); entry = { c: 'P', site: e.site, wbs: siteOf(co, e.site)?.wbs || '', b: x < 0.6 ? ['BONUS', 'FOOD'] : x < 0.8 ? ['BONUS'] : ['FOOD'] }; }
          else entry = { c: 'OFF' };
        } else {
          const w = D.dow(d);
          entry = w === 5 || w === 6 ? { c: 'OFF' } : { c: 'P', site: e.site, b: rand() < 0.3 ? ['FOOD'] : [] };
        }
        row[d] = { ...entry, at: `${d}T18:00:00.000Z`, by: 'seed' };
      }
    });
    const put = (no, from, n, entry) => { for (let k = 0; k < n; k++) { const d = D.add(today, from + k); if (d < today) data.ts[E(no)][d] = { ...entry, b: entry.b || [], at: `${d}T18:00:00.000Z`, by: 'seed' }; } };
    put('E1006', -12, 7, { c: 'AL', cty: 'OUT' });   // annual leave abroad
    put('E1011', -9, 3, { c: 'AL', cty: 'IN' });     // annual leave in country
    put('E1008', -5, 2, { c: 'SL' });
    put('E1009', -15, 4, { c: 'UL', cty: 'OUT' });   // unpaid leave abroad
    put('E1012', -4, 1, { c: 'UL', cty: 'IN' });
    put('E1005', -7, 1, { c: 'AB' });
    // today: some crew already checked in so POB today > 0 (never stamped later than "now": a later stamp would win over a real check-in)
    const seedAt = [`${today}T05:30:00.000Z`, new Date(now.getTime() - 60000).toISOString()].sort()[0];
    for (const no of ['E1001', 'E1002', 'E1004', 'E1005', 'E1010', 'E1013']) {
      const e = data.employees.find((x) => x.empNo === no);
      data.ts[e.id][today] = { c: 'P', site: e.site, b: e.role === 'Field' ? ['BONUS', 'FOOD'] : [], at: seedAt, by: 'seed' };
    }
    // period timesheet demo: three technicians recorded their own days on the phone (fictional); two of them sent the
    // period, with a few days that differ from the office record
    data.techTs = {}; data.tsPeriods = [];
    for (const [no, diffs, send] of [['E1001', [[-3, 'SL', 'Clinic visit, paper with me']], true], ['E1004', [[-6, 'P', 'Worked the night move'], [-2, 'OFF', '']], true], ['E1002', [[-4, 'AL', '']], false]]) {
      const e = data.employees.find((x) => x.empNo === no), per = periodForEmployee(co, e, today), row = (data.techTs[e.id] = {});
      for (const d of per.days.filter((x) => x < today)) { const o = data.ts[e.id][d]; if (o) row[d] = { c: o.c, at: `${d}T19:00:00.000Z`, by: L(e.name, 'en') }; }
      const past = per.days.filter((x) => x < today), pool = past.length >= 7 ? past : per.days.slice(0, 7); // early in a period: days ahead
      for (const [k, c, note] of diffs) { const d = pool[pool.length + k]; row[d] = { c, ...(note ? { note } : {}), at: `${d}T19:00:00.000Z`, by: L(e.name, 'en') }; }
      if (send) data.tsPeriods.push({ id: `${e.id}:${per.from}`, emp: e.id, from: per.from, to: per.to, status: 'submitted', submittedAt: `${D.add(today, -1)}T17:00:00.000Z`, submittedBy: L(e.name, 'en'), updatedAt: `${D.add(today, -1)}T17:00:00.000Z`, log: [{ at: `${D.add(today, -1)}T17:00:00.000Z`, by: L(e.name, 'en'), act: 'submit' }] });
    }
    data.tsreqMoved = true;
    data.locks = [{ from: prev.from, to: prev.to, by: 'Admin', at: `${D.add(prev.to, 2)}T08:00:00.000Z` }];
    // a rig asking for a crew soon, so Smart ops has something to plan in the demo
    data.fleet = {
      st_rig310: { area: 'North', activity: 'Casing', size: '', nextSize: '13 3/8"', started: '', target: D.add(today, 2), updatedAt: `${today}T06:00:00.000Z`, by: 'seed' },
      st_rig205: { area: 'South', activity: 'Casing', size: '9 5/8"', nextSize: '7"', started: D.add(today, -3), target: D.add(today, 5), updatedAt: `${today}T06:00:00.000Z`, by: 'seed' },
    };
    data.settings.wa = { mgmt: '+966500000000', crew: { [`job_CLA-C01-RIG101-001`]: '+966500000001', [`job_CLB-C02-RIG205-001`]: 'https://chat.whatsapp.com/DemoGroupLink' } };
    // ERP stage 1 demo (fictional): one user per department, equipment with certificates and maintenance, workshop preps
    co.users = [...co.users, ...[['u_ops', 'Operations', 'ops', '4441'], ['u_ws', 'Workshop', 'workshop', '4442'], ['u_hse', 'HSE', 'hse', '4443'], ['u_hr', 'Admin / HR', 'hr', '4444'], ['u_fin', 'Finance', 'finance', '4445']]
      .map(([id, name, dept, pin]) => ({ id, name, level: 'supervisor', dept, pin }))];
    const asset = (no, type, size, maker, status, extra = {}) => ({ id: `ast_${no}`, assetNo: no, type, serial: `SN-${no}`, size, maker, model: '', location: 'Main base', status, maintIntervalDays: 90, inService: D.add(today, -400), ...extra });
    data.assets = [
      asset('PT-001', 'Power tong', '9 5/8"', 'Maker A', 'On job', { jobId: 'job_CLA-C01-RIG101-001', location: 'Rig 101' }),
      asset('PT-002', 'Power tong', '7"', 'Maker A', 'Available'),
      asset('CRT-001', 'Casing running tool', '13 3/8"', 'Maker B', 'Available'),
      asset('EL-001', 'Elevator', '5 1/2"', 'Maker C', 'Quarantine', { notes: 'Crack found on the latch — waiting for NDT.' }),
      asset('HPU-001', 'Hydraulic power unit', '', 'Maker A', 'In maintenance'),
      asset('SL-001', 'Slips', '4 1/2"', 'Maker C', 'Available'),
    ];
    const cert = (no, kind, from, to) => ({ id: `cert_${no}_${kind.replace(/\s/g, '')}`, assetId: `ast_${no}`, kind, number: `${kind.slice(0, 3).toUpperCase()}-${no}`, issuer: 'Inspection body', issued: D.add(today, from), expires: D.add(today, to), files: [] });
    data.certs = [cert('PT-001', 'COC', -300, 65), cert('PT-001', 'Load test', -170, 12), cert('PT-002', 'COC', -200, 165), cert('PT-002', 'NDT', -380, -15), cert('CRT-001', 'COC', -100, 265), cert('CRT-001', 'Load test', -100, 265), cert('EL-001', 'NDT', -400, -35), cert('SL-001', 'Inspection', -60, 120)];
    const mnt = (n, no, off, kind, desc, extra = {}) => ({ id: `mnt_${n}`, assetId: `ast_${no}`, date: D.add(today, off), kind, desc, by: 'Workshop', ...extra });
    data.maint = [mnt(1, 'PT-001', -85, 'Preventive', 'Jaw dies replaced, hoses checked'), mnt(2, 'PT-002', -95, 'Preventive', 'Full service'), mnt(3, 'CRT-001', -20, 'Preventive', 'Seals replaced'),
      mnt(4, 'EL-001', -60, 'Preventive', 'Service'), mnt(5, 'SL-001', -30, 'Preventive', 'Inserts replaced'), mnt(6, 'HPU-001', -1, 'Corrective', 'Pump leak — under repair', { nextDue: D.add(today, 3) })];
    data.preps = [
      { id: 'prep_1', jobId: 'job_CLC-C03-RIG310-001', status: 'In prep', due: D.add(today, 1), assets: ['ast_CRT-001', 'ast_SL-001'], people: [E('E1010')], checklist: DEFAULT_PREP_CHECKLIST.map((text, i) => ({ text, done: i < 2 })), notes: '', createdAt: `${today}T06:00:00.000Z` },
      { id: 'prep_2', jobId: 'job_CLA-C01-RIG101-003', status: 'Requested', due: D.add(today, 4), assets: [], people: [], checklist: DEFAULT_PREP_CHECKLIST.map((text) => ({ text, done: false })), notes: '', createdAt: `${today}T06:00:00.000Z` },
    ];
    // ERP stage 2 demo: fictional crew certificates (one expired, some expiring soon) and leave (approved and pending)
    co.lists.crewCertKinds = ['First aid', 'H2S awareness', 'Working at height', 'Medical fitness'];
    const cc = (no, kind, issuedOff, expOff) => ({ id: `cc_${no}_${kind.replace(/\W/g, '')}`, emp: E(no), kind, number: `${kind.replace(/\W/g, '').slice(0, 3).toUpperCase()}-${no.slice(1)}`, issuer: 'Training centre', issued: D.add(today, issuedOff), expires: D.add(today, expOff), files: [] });
    data.crewCerts = [
      ...['E1001', 'E1002', 'E1003', 'E1004', 'E1005', 'E1006', 'E1007', 'E1008', 'E1009'].map((no, i) => cc(no, 'First aid', -200 - i * 10, 500 + i * 20)),
      cc('E1001', 'H2S awareness', -300, 400), cc('E1002', 'H2S awareness', -360, 5), cc('E1004', 'H2S awareness', -340, 20), cc('E1005', 'H2S awareness', -400, -12), cc('E1007', 'Medical fitness', -320, 50),
    ];
    const lv = (n, no, type, fromOff, toOff, status, extra = {}) => ({ id: `lv_${n}`, emp: E(no), type, from: D.add(today, fromOff), to: D.add(today, toOff), note: '', status, requestedAt: `${D.add(today, -10)}T08:00:00.000Z`, requestedBy: 'Admin / HR', ...(status !== 'Pending' ? { decidedAt: `${D.add(today, -8)}T08:00:00.000Z`, decidedBy: 'Admin / HR' } : {}), ...extra });
    data.leaves = [lv(1, 'E1008', 'Annual', 10, 20, 'Approved'), lv(2, 'E1006', 'Annual', 6, 12, 'Pending', { note: 'Family visit', requestedBy: 'Employee 6' }), lv(3, 'E1013', 'Annual', -40, -30, 'Approved')];
    // ---- ERP stage 3 demo (fictional): finance settings, contracts with rate cards, CRM, pay data, invoices, a paid payroll
    co.finance = { ...DEFAULT_FINANCE(), taxRate: 15, bank: 'Demo Bank · IBAN SA00 0000 0000 0000 0000 0000' };
    const rate = (n, item, unit, price, size = '') => ({ id: `rt_${n}`, item, unit, size, price });
    data.contracts = [
      { id: 'ctr_a1', client: 'CLA', code: 'C01', name: 'Frame contract — casing & tubing running', start: D.add(today, -300), end: D.add(today, 420), currency: 'SAR', value: 900000, paymentDays: 30, status: 'Active', notes: '', files: [],
        rates: [rate('a1', 'Casing running', 'job', 15000, '9 5/8"'), rate('a2', 'Casing running', 'job', 22000, '13 3/8"'), rate('a3', 'Conductor running', 'job', 26000, '20"'), rate('a4', 'Crew on location', 'crew-day', 750), rate('a5', 'Running per joint', 'joint', 45)] },
      { id: 'ctr_b1', client: 'CLB', code: 'C02', name: 'Call-off contract — completions', start: D.add(today, -200), end: D.add(today, 25), currency: 'SAR', value: 250000, paymentDays: 45, status: 'Active', notes: 'Renewal under discussion.', files: [],
        rates: [rate('b1', 'Liner / casing running', 'job', 14000), rate('b2', 'Standby', 'day', 2500), rate('b3', 'Running per joint', 'joint', 40)] },
      { id: 'ctr_c1', client: 'CLC', code: 'C03', name: 'Workover contract', start: D.add(today, -120), end: D.add(today, 245), currency: 'SAR', value: 400000, paymentDays: 30, status: 'Active', notes: '', files: [],
        rates: [rate('c1', 'Tubing running', 'job', 9000), rate('c2', 'Crew on location', 'crew-day', 700)] },
    ];
    data.contacts = [
      { id: 'cp_a1', client: 'CLA', name: 'Contact A1', role: 'Drilling superintendent', phone: '+966500000101', email: 'a1@example.com', notes: '' },
      { id: 'cp_a2', client: 'CLA', name: 'Contact A2', role: 'Contracts & procurement', phone: '+966500000102', email: 'a2@example.com', notes: 'Send invoices here.' },
      { id: 'cp_b1', client: 'CLB', name: 'Contact B1', role: 'Completion engineer', phone: '+966500000201', email: 'b1@example.com', notes: '' },
      { id: 'cp_c1', client: 'CLC', name: 'Contact C1', role: 'Workover supervisor', phone: '+966500000301', email: 'c1@example.com', notes: '' },
    ];
    const act = (n, client, off, kind, subject, next = null, extra = {}) => ({ id: `ac_${n}`, client, date: D.add(today, off), kind, subject, note: '', next: next === null ? '' : D.add(today, next), done: false, by: 'Admin', ...extra });
    data.activities = [
      act(1, 'CLB', -5, 'Meeting', 'Contract renewal — new rate card', -1),
      act(2, 'CLA', -3, 'Call', 'Next well programme: 13 3/8" + 9 5/8" runs', 4),
      act(3, 'CLC', -12, 'Quote', 'Quotation for 7" liner job', null, { done: true }),
      act(4, 'CLA', -20, 'Visit', 'Rig 101 site visit with the drilling superintendent'),
    ];
    for (const e of data.employees) Object.assign(e, e.type === 'Consultant' ? { dayRate: 420 + (Number(e.empNo.slice(1)) % 5) * 40 } : { salary: 5000 + (Number(e.empNo.slice(1)) % 6) * 750, fixedAllow: 1500 }, { bank: 'Demo Bank', iban: `SA00DEMO${e.empNo.slice(1).padStart(16, '0')}` });
    const jb = (id) => data.jobs.find((j) => j.id === id);
    const mkInv = (id, n, jobId, dateOff, status, pays = []) => {
      const j = jb(jobId), d0 = D.add(today, dateOff);
      const inv = { ...invoiceDraft(co, data, [j], d0), id, no: `INV-${d0.slice(0, 4)}-${String(n).padStart(4, '0')}`, status };
      inv.lines = inv.lines.map((l, i) => ({ ...l, id: `${id}_l${i}` }));
      inv.payments = pays.map(([off, share], i) => ({ id: `${id}_p${i}`, date: D.add(today, off), amount: money(invoiceTotals(inv).total * share), ref: `TRF-${n}${i}` }));
      return inv;
    };
    data.invoices = [mkInv('inv_1', 1, 'job_CLA-C01-RIG101-002', -16, 'Issued', [[-2, 1]]), mkInv('inv_2', 2, 'job_CLB-C02-RIG205-002', -11, 'Issued', [[-3, 0.4]])];
    data.invoices[1].due = D.add(today, -4); // overdue and partly paid
    const prevPay = period('monthly', D.add(period('monthly', today).from, -1));
    const run = { id: 'pr_demo', from: prevPay.from, to: prevPay.to, label: prevPay.from.slice(0, 7), status: 'Paid', lines: payrollLines(co, data, prevPay.from, prevPay.to), createdAt: `${D.add(today, -14)}T08:00:00.000Z`, createdBy: 'Admin / HR', approvedAt: `${D.add(today, -13)}T08:00:00.000Z`, approvedBy: 'Admin / Finance', paidAt: `${D.add(today, -12)}T08:00:00.000Z`, paidBy: 'Admin / Finance' };
    data.payroll = run.lines.length ? [run] : [];
    const st = initialState(co, data);
    st.prefs = { lang: 'ar', theme: 'light' };
    return st;
  }

  // ---------------------------------------------------------------- live updates (PART A)
  // The channel carries signals only: { module, id, action, by, at, dev, seq }. After a signal a device pulls through
  // ops-sync (cloud) or reloads its own storage (local), so each person still receives only what they may read and pay,
  // bank and IBAN never travel over the channel. Presence and follow-me use the office room (non-technicians only).
  const LIVE_COLLECTION = { tday: 'techTs', tper: 'tsPeriods', tsreq: 'tsRequests', jobu: 'jobUpdates', hsr: 'hseReports', emp: 'employees', job: 'jobs', ts: 'ts', fleet: 'fleet', crew: 'crewStatus', lock: 'locks', eq: 'assets', cert: 'certs', maint: 'maint', prep: 'preps', ccert: 'crewCerts', leave: 'leaves', contract: 'contracts', contact: 'contacts', activity: 'activities', invoice: 'invoices', payroll: 'payroll' };
  const LIVE_AREA = { techTs: 'ops', tsPeriods: 'ops', tsRequests: 'ops', jobUpdates: 'ops', hseReports: 'hse', employees: 'hr', jobs: 'ops', ts: 'ops', fleet: 'ops', crewStatus: 'ops', locks: 'hr', assets: 'workshop', certs: 'workshop', maint: 'workshop', preps: 'workshop', crewCerts: 'hse', leaves: 'hr', contracts: 'finance', contacts: 'ops', activities: 'ops', invoices: 'finance', payroll: 'hr' };
  /** The signal for a local action (same shape the server sends; no payload). */
  function liveSignal(a, dev = '') {
    const p = a.payload || {}, head = String(a.type).split('/')[0];
    const id = a.type === 'ts/set' || a.type === 'tday/set' ? `${p.emp || ''}:${p.date || ''}` : a.type === 'fleet/set' ? p.site || '' : a.type === 'crew/status' ? p.emp || ''
      : a.type === 'job/tbm' || a.type === 'job/thread' ? p.jobId || '' : a.type.startsWith('lock/') ? `${p.from || ''}:${p.to || ''}` : typeof p.id === 'string' ? p.id : '';
    return { module: LIVE_COLLECTION[head] || head, id, action: a.type, by: String(a.by || '').slice(0, 80), at: a.at || '', dev: String(dev || a.deviceId || '') };
  }
  /** The department a signal belongs to (feed filter). */
  const liveArea = (sig) => (sig.action === 'job/thread' || sig.action === 'job/tbm' ? 'hse' : sig.action === 'leave/request' || sig.action === 'leave/decide' ? 'hr' : LIVE_AREA[sig.module] || 'mgmt');
  /** The record a signal points at in a company's data (a copy), or null. */
  function liveRecord(data, sig) {
    if (!data || !sig) return null;
    const pick = (x) => (x == null ? null : clone(x));
    if (sig.module === 'ts' || sig.module === 'techTs') { const [emp, date] = String(sig.id).split(':'); return pick(data[sig.module]?.[emp]?.[date]); }
    if (sig.module === 'fleet') return pick(data.fleet?.[sig.id]);
    if (sig.module === 'crewStatus') return pick(data.crewStatus?.[sig.id]);
    const arr = data[sig.module];
    return Array.isArray(arr) ? pick(arr.find((x) => x && x.id === sig.id)) : null;
  }
  /** Is this an important change (toast)? Compares the record before and after the pull.
   *  → { kind: 'hse' | 'crew' | 'delay' | 'cert' | 'leave', ref } or null. */
  function liveEvent(sig, before, after, today) {
    if (!sig || !after) return null;
    if (sig.action === 'job/thread') {
      const old = new Set((before?.thread || []).map((m) => m.id));
      const m = (after.thread || []).find((x) => !old.has(x.id) && x.kind === 'hse');
      return m ? { kind: 'hse', ref: after.wbs || after.id, text: m.text } : null;
    }
    if (sig.action === 'crew/status') return { kind: 'crew', ref: sig.id };
    if (sig.action === 'hsr/save' && !before && after.type === 'incident') return { kind: 'hse', ref: after.wbs || hsrRef(after), text: after.type };
    if (sig.action === 'tper/submit') return after.status === 'submitted' && before?.status !== 'submitted' ? { kind: 'tpers', ref: `${after.from} → ${after.to}`, emp: after.emp } : null;
    if ((sig.action === 'tper/decide' || sig.action === 'tper/reopen') && before?.status !== after.status) return { kind: 'tperd', ref: `${after.from} → ${after.to}`, status: after.status, reason: after.reason || '', n: (after.changes || []).length, emp: after.emp };
    if (sig.action === 'tsreq/save') return before ? null : { kind: 'tsreq', ref: after.date, emp: after.emp };
    if (sig.action === 'tsreq/decide' && before?.status !== after.status) return { kind: 'tsreqd', ref: after.date, status: after.status, emp: after.emp };
    if (sig.action === 'jobu/save') { // a new field update (a status change is not news)
      if (before) return null;
      if (after.kind === 'delay') return { kind: 'delay', ref: after.wbs || after.jobId, text: after.reason, minutes: after.minutes };
      if (after.kind === 'hse') return { kind: 'hse', ref: after.wbs || after.jobId, text: after.type };
      if (after.kind === 'help') return { kind: 'help', ref: after.wbs || after.jobId, text: `${after.need}:${after.item}` };
      if (after.kind === 'start' || after.kind === 'finish') return { kind: `j${after.kind}`, ref: after.wbs || after.jobId, emp: after.emp };
      if (after.kind === 'progress') return { kind: 'jprog', ref: after.wbs || after.jobId, text: after.phase || '', joints: after.joints ?? null, emp: after.emp };
      return null;
    }
    if (sig.action === 'job/save') {
      const crew = (j) => (j?.crew || []).map((c) => c.emp).sort().join(',');
      if (before && crew(before) !== crew(after)) return { kind: 'crew', ref: after.wbs || after.id };
      if ((after.status === 'Standby' && before?.status !== 'Standby') || (before?.end && after.end && after.end > before.end) || (before?.start && after.start && after.start > before.start)) return { kind: 'delay', ref: after.wbs || after.id };
      return null;
    }
    if (sig.action === 'ccert/save' || sig.action === 'cert/save') {
      const stt = ccertState(after, today);
      return stt === 'expired' || stt === 'd7' || stt === 'd30' ? { kind: 'cert', ref: after.number || after.kind || after.id, state: stt } : null;
    }
    if (sig.action === 'leave/decide' && before?.status !== after.status) return { kind: 'leave', ref: after.id, status: after.status };
    return null;
  }

  /** Supabase Realtime client (Phoenix protocol v2, private channels). Works in the browser and in Node 22 (global WebSocket). */
  function createLive({ url, apiKey, token, WebSocketImpl = globalThis.WebSocket, presenceKey = uid('p'), onSignal, onPresence, onEvent, onStatus, heartbeatMs = 25000, retryMaxMs = 30000 }) {
    let ws = null, ref = 0, rooms = [], status = 'off', hb = null, retry = 0, retryT = null, closed = false, meta = null;
    const joined = new Map(); // topic -> { ref, ok }
    const presence = new Map(); // key -> meta
    const officeOf = () => rooms.find((t) => t.endsWith(':office'));
    const setStatus = (v) => { if (v !== status) { status = v; onStatus?.(v); } };
    const emitPresence = () => onPresence?.([...presence].map(([key, m]) => ({ key, ...m })));
    const push = (joinRef, topic, event, payload, r = String(++ref)) => {
      if (!ws || ws.readyState !== 1) return false;
      ws.send(JSON.stringify([joinRef, r, `realtime:${topic}`, event, payload]));
      return true;
    };
    const join = (topic, tok) => {
      const r = String(++ref);
      joined.set(topic, { ref: r, ok: false });
      push(r, topic, 'phx_join', { config: { broadcast: { ack: false, self: false }, presence: { key: presenceKey, enabled: topic.endsWith(':office') }, postgres_changes: [], private: true }, access_token: tok || undefined }, r);
    };
    const trackNow = () => { const o = officeOf(), j = o && joined.get(o); if (meta && j?.ok) push(j.ref, o, 'presence', { type: 'presence', event: 'track', payload: meta }); };
    const schedule = () => { if (closed) return; clearTimeout(retryT); retryT = setTimeout(open, Math.min(1000 * 2 ** retry++, retryMaxMs)); retryT.unref?.(); };
    function handle(raw) {
      let msg; try { msg = JSON.parse(raw); } catch { return; }
      if (!Array.isArray(msg)) return;
      const [, r, fullTopic, event, payload] = msg;
      const topic = String(fullTopic || '').replace(/^realtime:/, '');
      const j = joined.get(topic);
      if (event === 'phx_reply' && j && r === j.ref) {
        if (payload?.status === 'ok') { j.ok = true; if (topic === officeOf()) trackNow(); if ([...joined.values()].every((x) => x.ok)) setStatus('live'); }
        else { joined.delete(topic); onEvent?.({ event: 'denied', topic }); if (!joined.size) setStatus('down'); else if ([...joined.values()].every((x) => x.ok)) setStatus('live'); }
        return;
      }
      if (event === 'broadcast' && payload) {
        if (payload.event === 'sig') onSignal?.(payload.payload?.signals || [], topic, !!payload.payload?.more);
        else onEvent?.({ event: payload.event, payload: payload.payload, topic });
        return;
      }
      if (event === 'presence_state' && topic === officeOf()) {
        presence.clear();
        for (const [key, v] of Object.entries(payload || {})) { const m = (v?.metas || []).slice(-1)[0]; if (m) presence.set(key, m); }
        emitPresence(); return;
      }
      if (event === 'presence_diff' && topic === officeOf()) {
        for (const key of Object.keys(payload?.leaves || {})) if (!payload?.joins?.[key]) presence.delete(key);
        for (const [key, v] of Object.entries(payload?.joins || {})) { const m = (v?.metas || []).slice(-1)[0]; if (m) presence.set(key, m); }
        emitPresence(); return;
      }
      if ((event === 'phx_error' || event === 'phx_close') && j) { j.ok = false; setTimeout(async () => { if (!closed && ws?.readyState === 1) join(topic, await Promise.resolve(token?.()).catch(() => null)); }, 1000); }
    }
    async function open() {
      if (closed || !rooms.length || !WebSocketImpl) return;
      setStatus('connecting');
      let tok = null; try { tok = await token?.(); } catch { tok = null; }
      if (closed) return;
      const wsUrl = `${String(url).replace(/\/+$/, '').replace(/^http/, 'ws')}/realtime/v1/websocket?apikey=${encodeURIComponent(apiKey || '')}&vsn=2.0.0`;
      let sock;
      try { sock = new WebSocketImpl(wsUrl); } catch { setStatus('down'); schedule(); return; }
      ws = sock;
      sock.onopen = () => { retry = 0; for (const t of rooms) join(t, tok); clearInterval(hb); hb = setInterval(() => push(null, 'phoenix', 'heartbeat', {}), heartbeatMs); hb.unref?.(); };
      sock.onmessage = (ev) => { if (ws === sock) handle(typeof ev.data === 'string' ? ev.data : String(ev.data)); };
      sock.onclose = () => {
        if (ws !== sock) return;
        clearInterval(hb); joined.clear(); ws = null;
        if (presence.size) { presence.clear(); emitPresence(); }
        if (!closed) { setStatus('down'); schedule(); }
      };
      sock.onerror = () => { try { sock.close(); } catch { /* ignore */ } };
    }
    return {
      /** Listen to these rooms (reconnects when the set changes). */
      setRooms(list) {
        const next = [...new Set(list || [])].sort();
        if (next.join() === rooms.join() && (ws || retryT)) return;
        rooms = next; closed = false;
        const old = ws; ws = null; clearInterval(hb); joined.clear();
        try { old?.close(); } catch { /* ignore */ }
        if (!rooms.length) { setStatus('off'); return; }
        retry = 0; open();
      },
      track(m) { meta = m; trackNow(); },
      /** Send to the office room (presence helpers, follow-me). */
      broadcast(event, payload) { const o = officeOf(), j = o && joined.get(o); return !!(j?.ok && push(j.ref, o, 'broadcast', { type: 'broadcast', event, payload })); },
      refreshToken(tok) { for (const [t, j] of joined) push(j.ref, t, 'access_token', { access_token: tok }); },
      close() { closed = true; clearTimeout(retryT); clearInterval(hb); const old = ws; ws = null; joined.clear(); presence.clear(); try { old?.close(); } catch { /* ignore */ } setStatus('off'); },
      status: () => status, rooms: () => [...rooms], presence: () => [...presence].map(([key, m]) => ({ key, ...m })),
    };
  }
  /** The same interface between tabs of one device (no cloud): BroadcastChannel 'ops-live'. */
  function createLocalLive({ BroadcastChannelImpl = globalThis.BroadcastChannel, name = 'ops-live', presenceKey = uid('p'), onSignal, onPresence, onEvent, onStatus, ttlMs = 25000, beatMs = 8000 }) {
    if (!BroadcastChannelImpl) return null;
    const bc = new BroadcastChannelImpl(name);
    const peers = new Map(); // key -> { meta, seen }
    let meta = null, timer = null;
    const emit = () => onPresence?.([...peers].map(([key, p]) => ({ key, ...p.meta })).concat(meta ? [{ key: presenceKey, ...meta }] : []));
    const hello = () => meta && bc.postMessage({ t: 'hello', key: presenceKey, meta });
    const prune = () => { const now = Date.now(); let ch = false; for (const [k, p] of peers) if (now - p.seen > ttlMs) { peers.delete(k); ch = true; } if (ch) emit(); };
    bc.onmessage = (ev) => {
      const m = ev?.data || {};
      if (m.key === presenceKey) return;
      if (m.t === 'hello') { const fresh = !peers.has(m.key); peers.set(m.key, { meta: m.meta, seen: Date.now() }); if (fresh) hello(); emit(); }
      else if (m.t === 'bye') { if (peers.delete(m.key)) emit(); }
      else if (m.t === 'sig') onSignal?.(m.signals || [], 'local', false);
      else if (m.t === 'ev') onEvent?.({ event: m.event, payload: m.payload, topic: 'local' });
    };
    timer = setInterval(() => { hello(); prune(); }, beatMs);
    onStatus?.('live');
    return {
      setRooms() {}, refreshToken() {},
      track(m) { meta = m; hello(); emit(); },
      untrack() { meta = null; bc.postMessage({ t: 'bye', key: presenceKey }); emit(); },
      broadcast(event, payload) { bc.postMessage({ t: 'ev', key: presenceKey, event, payload }); return true; },
      signal(sig) { bc.postMessage({ t: 'sig', key: presenceKey, signals: [sig] }); },
      close() { clearInterval(timer); try { bc.postMessage({ t: 'bye', key: presenceKey }); bc.close(); } catch { /* ignore */ } onStatus?.('off'); },
      status: () => 'live', rooms: () => ['local'], presence: () => [...peers].map(([key, p]) => ({ key, ...p.meta })),
    };
  }

  return {
    SCHEMA, D, I18N, t, L, clone, uid, searchKey, personMatches, sha256, pinWeak, newPin, pinHash, pinCheck, hasPin, hidePin, normNo, empByNo, passWeak, officeUserByLogin, PIN_FIELDS, PIN_FAILS_MAX, PIN_ACTIONS, accountRoleOf, JOB_STATUSES, SIZES, DEFAULT_COLORS,
    defaultCompany, emptyData, emptyDataWith, initialState, emptyState, siteOf, empById, codeDef,
    period, shiftPeriod, periodForEmployee, totals, bonusEligible, entryCountry, pob, pobRange,
    defaultScheme, newAllowance, companyCode, parseCompanyCode, parseAllowance, checkScheme, symbolColumns, statusSym, allowSym, migrate, normAllow,
    wbsCode, nextWbs, kpis, conflicts, activeJobFor, authorize, isLocked, reduce, createStore, readState, createSync,
    csv, parseCsv, xls, parseXls, tableFromSheet, encodeCell, decodeCell, importEmployees, importTimesheet, SKILL_LEVELS, skillLevelOf, skillList, normSkills, mergeSkills, parseSkills, skillsMatch, PEOPLE_COLUMNS, EQUIP_COLUMNS, CREW_ACTIONS, LEAVE_STATUSES, DEFAULT_LEAVE_TYPES, CCERT_DAYS, CCERT_COLUMNS, leaveTypeOf, leaveDays, leaveOn, leaveBalance, leaveClashes, ccertState, crewCertsOf, crewIssues, importCrewCerts, crewCertTemplate, guessColumns, importPeople, assetStatusOf, certKindOf, importEquipment, peopleTemplate, equipmentTemplate,
    employeesTable, timesheetMatrix, timesheetLong, summaryTable, jobsTable, snapshot, importSnapshot,
    WA, Brand, seed, KEY_GLOBAL, siteByWbs, rangeItems, allTimeDays, cycleCode, jobPushItems, analytics, matchesSearch,
    parseTicket, ticketToJob, ticketDate,
    SMART_DEFAULTS, smartCfg, rotationOnDays, workStreak, lastWorked, bookedOn, alerts, alertText, suggestCrew, crewPlan, fillSuggest, fillCode, aiContext, aiRequest, AI_MODEL,
    wbsList, isMoveDay, crewAt, fleetRows, fleetSizes, jobHistory, CREW_STATUSES, FLEET_FLAGS, FLEET_TIMING, crewStatusOf, crewCounts, moveDays, DEFAULT_TBM, dailyReport, toIsoDate, importVacation,
    crc32, Zip, Xlsx, workbookTotals, companyWorkbook, parseCompanyWorkbook, FTS_DB, isFts, fromFieldTime, toFieldTime,
    JOB_COLUMNS, guessJobColumns, importJobs, pobDayTable, pobSiteTable, pobSeriesTable, pobWorkbook,
    DEPTS, DEPT_DEF, WS_ACTIONS, deptOf, pageAllowed, pageReadOnly, deptPages, alertsForDept, writeList, canDo, importAllowed,
    ASSET_STATUSES, BLOCKED_STATUSES, CERT_KINDS, MAINT_KINDS, PREP_STATUSES, DEFAULT_PREP_CHECKLIST, assetById, currentCerts, certState, maintDue, maintSchedule, assetIssues, prepWindow, prepIssues, techMonth,
    FIN_ACTIONS, CRM_ACTIONS, CONTRACT_STATUSES, RATE_UNITS, ACTIVITY_KINDS, INVOICE_STATUSES, PAYROLL_STATUSES, PAY_FIELDS, DEFAULT_FINANCE, finCfg, money, clientOf, jobDays, contractFor, contractState, contractUsage, unitQty, jobCharges,
    invoiceTotals, invoiceState, nextInvoiceNo, uninvoicedJobs, invoiceDraft, receivables, dayCost, jobProfit, payLine, payCalc, payrollLines, payrollTotals, runsOverlap, followUps, erpAlerts,
    CONTRACT_COLUMNS, CONTACT_COLUMNS, INVOICE_COLUMNS, PAY_COLUMNS, unitOf, importContracts, importContacts, importInvoices, importPay, erpTemplate,
    liveSignal, liveArea, liveRecord, liveEvent, createLive, createLocalLive, certPhotoOk, CERT_PHOTO_MAX,
    TSREQ_ACTIONS, TSREQ_STATUSES, TDAY_CODES, TPER_ACTIONS, TPER_STATUSES, TPER_CLOSED, TPER_DONE, RETURN_REASONS, tperId, tdayOk, tperOk, tperDecideOk, tperReopenOk, tperOf, tperAt, tperStatus, tdayOpen, tperCompare, tperQuickDays, pendingPeriods, lateSubmitters, TEAMS, teamOf, teamsOf, tsReqOk, tsDecideOk, seesPerson, canDecide, pendingTsRequests,
    FIELD_ACTIONS, JOBU_KINDS, PHASES, DELAY_REASONS, HSE_TYPES, HELP_ITEMS, HSR_STATUSES, jobUpdateOk, fieldReportLines,
    HSE_ACTIONS, HSE_SEVERITY, HSE_CATS, HSE_INJURY, HSE_OBS, HSE_RECORDABLE, HSE_LTI, hsrOk, hsaOk, hsrReviewOk, hsrDate, hsrRef, nextHseRef, hseOpenActions, daysSinceLti, hseStats, hseWorkbook,
    ALERT_TYPES, ALERT_PRIOS, ALERT_STATES, ALERT_KEEP_DAYS, alertOf, alertSees, alertSeesActor, teamsDir, alertsOfDay, alertsUnread, alertCounts,
  };
})();
if (typeof window !== 'undefined') window.OpsCore = OpsCore;
if (typeof module !== 'undefined') module.exports = OpsCore;
