  // ================================================================= FIELD APP (technicians) — PART B
  // A separate, very simple phone app for technicians: no sidebar, settings or tables. One step per screen, big buttons,
  // short texts (ar/en from ops/src/field-i18n.json), Western digits, a big "Done ✓" after each action, offline-first.
  const FT = /*@FIELD_I18N*/;
  const F = (k, v) => { const s = (FT[lang()] || FT.en)[k] ?? FT.en[k] ?? k; return v ? s.replace(/\{(\w+)\}/g, (_, x) => (v[x] ?? '')) : s; };
  const FPAGES = ['home', 'job', 'days', 'leave', 'certs', 'help', 'pay'];
  ui.f = { install: false, done: null, q: '', pinEmp: '', pin: '', keep: false, wrong: false, np: null, npErr: '', roster: null, rosterErr: '', left: null, locked: false, cloudM: null, leave: null, days: '', certKind: null, busy: false, up: null, dayEdit: null };
  const KEEP = 'ops:keep';
  const fDate = (d, withDay = false) => { if (!d) return '—'; try { return new Intl.DateTimeFormat(lang() === 'ar' ? 'ar-EG-u-nu-latn-ca-gregory' : 'en-GB', { day: 'numeric', month: 'short', ...(withDay ? { weekday: 'short' } : {}), timeZone: 'UTC' }).format(C.D.parse(d)); } catch { return d; } };
  const fMonth = (m) => { try { return new Intl.DateTimeFormat(lang() === 'ar' ? 'ar-EG-u-nu-latn-ca-gregory' : 'en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(C.D.parse(`${m}-01`)); } catch { return m; } };
  const hhmm = () => { const n = new Date(); return `${String(n.getHours()).padStart(2, '0')}:${String(n.getMinutes()).padStart(2, '0')}`; };
  const firstName = (e) => String(empName(e) || e?.empNo || '').split(/\s+/).slice(0, 2).join(' ');
  const fieldPayslip = () => !!co().fieldApp?.payslip;
  const backArrow = () => (lang() === 'ar' ? '→' : '←');
  /** Keep me signed in: the technician's session survives closing the browser on this phone. */
  function keepSession(s) { try { if (s) storage.setItem(KEEP, JSON.stringify({ ...s, co: st().activeId })); else storage.removeItem(KEEP); } catch { /* storage off */ } }
  (() => { // restore a kept technician session
    if (session) return;
    try {
      const k = JSON.parse(storage.getItem(KEEP) || 'null');
      if (k?.role === 'tech' && k.co === st().activeId && C.empById(data(), k.empId) && (!Cloud.cfg() || (k.cloud && Cloud.auth()))) { const { co: _, ...s } = k; setSession(s); }
    } catch { /* ignore */ }
  })();

  /** Plain-language result of a technician action. */
  function fAct(type, payload, doneKey, sub = '') {
    let r;
    try { r = store.dispatch({ type, payload }, actor()); } catch { r = { ok: false, error: 'storage' }; }
    if (!r.ok) { toast(F(r.error === 'window' || r.error === 'locked' || r.error === 'closed' ? 'err.closed' : r.error === 'forbidden' ? 'err.notAllowed' : 'err.generic'), 'bad'); return false; }
    queueSync();
    ui.f.done = { text: F(doneKey), sub: !navigator.onLine ? F('offline.later') : sub, hash: location.hash };
    render();
    setTimeout(() => $('[data-testid=f-done-ok]')?.focus(), 0);
    return true;
  }

  // ---------------------------------------------------------------- sign-in (local devices): language → person → PIN
  function fieldLangScreen() {
    return `<div class="field-app f-center" data-testid="f-lang"><h1 class="f-h1">🌐 ${FT.ar['lang.title']} · ${FT.en['lang.title']}</h1>
      <div class="f-stack"><button class="f-btn f-big" data-action="f-pick-lang" data-lang="ar" lang="ar" dir="rtl">العربية</button><button class="f-btn f-big" data-action="f-pick-lang" data-lang="en" lang="en" dir="ltr">English</button></div></div>`;
  }
  /** Simple drawings for the install help (no screenshots: they would show one phone brand only). */
  const instPic = (os) => {
    const frame = (inner) => `<svg class="f-inst-pic" viewBox="0 0 120 200" role="img" aria-hidden="true"><rect x="6" y="4" width="108" height="192" rx="16" fill="#fff" stroke="#1f2937" stroke-width="4"/><rect x="16" y="22" width="88" height="150" rx="4" fill="#eef2f7"/>${inner}</svg>`;
    return os === 'android'
      ? frame('<rect x="16" y="22" width="88" height="18" fill="#cbd5e1"/><circle cx="96" cy="27" r="2" fill="#1f2937"/><circle cx="96" cy="31" r="2" fill="#1f2937"/><circle cx="96" cy="35" r="2" fill="#1f2937"/><circle cx="96" cy="31" r="9" fill="none" stroke="#d97706" stroke-width="3"/><rect x="40" y="46" width="62" height="56" rx="4" fill="#fff" stroke="#94a3b8"/><rect x="46" y="54" width="50" height="6" rx="2" fill="#94a3b8"/><rect x="46" y="68" width="50" height="10" rx="2" fill="#d97706"/><rect x="46" y="86" width="50" height="6" rx="2" fill="#94a3b8"/>')
      : frame('<rect x="16" y="154" width="88" height="18" fill="#cbd5e1"/><path d="M60 158v10M55 163l5-5 5 5" stroke="#1f2937" stroke-width="2.5" fill="none"/><circle cx="60" cy="163" r="9" fill="none" stroke="#d97706" stroke-width="3"/><rect x="24" y="92" width="72" height="54" rx="6" fill="#fff" stroke="#94a3b8"/><rect x="30" y="100" width="60" height="6" rx="2" fill="#94a3b8"/><rect x="30" y="114" width="60" height="10" rx="2" fill="#d97706"/><rect x="30" y="132" width="60" height="6" rx="2" fill="#94a3b8"/>');
  };
  function fieldInstall(standalone = true) {
    const card = (os, h, steps) => `<section class="f-card f-inst" data-testid="f-inst-${os}"><h2 class="f-h2">${F(h)}</h2><div class="f-inst-row">${instPic(os)}<ol class="f-inst-steps">${steps.map((k) => `<li>${F(k)}</li>`).join('')}</ol></div></section>`;
    const body = `<h1 class="f-h1">📲 ${F('inst.title')}</h1><p class="f-sub">${F('inst.sub')}</p>
      ${card('android', 'inst.android', ['inst.a1', 'inst.a2', 'inst.a3'])}${card('iphone', 'inst.iphone', ['inst.i1', 'inst.i2', 'inst.i3'])}`;
    if (!standalone) return body;
    return `<div class="field-app" data-testid="f-install"><header class="field-top"><div class="f-title"><span class="f-brand">${logo()}<span data-brand="name">${esc(L(co().name))}</span></span></div>${langBtn()}</header><main class="field-main">${body}
      <button class="f-btn f-big f-primary" data-action="f-install-ok" data-testid="f-install-ok">${F('inst.ok')} ✓</button></main></div>`;
  }
  // Wrong PINs are counted on this phone per person and PIN (a new PIN from the office starts again at zero).
  const FAILS_KEY = 'ops.pinFails';
  const failKey = (e) => `${e.id}:${String(e.pinHash || e.pin || '').slice(-8)}`;
  const failsAll = () => { try { return JSON.parse(localStorage.getItem(FAILS_KEY) || '{}') || {}; } catch { return {}; } };
  const failsOf = (e) => Number(failsAll()[failKey(e)] || 0);
  const failsSet = (e, n) => { try { const all = failsAll(); if (n) all[failKey(e)] = n; else Reflect.deleteProperty(all, failKey(e)); localStorage.setItem(FAILS_KEY, JSON.stringify(all)); } catch { /* private mode: nothing kept */ } };
  const pinPad = () => {
    const key = (d) => `<button class="f-key" data-action="f-key" data-key="${d}" aria-label="${esc(F('login.digit', { d }))}">${d}</button>`;
    return `<div class="f-pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(key).join('')}<button class="f-key f-key-del" data-action="f-key" data-key="del" aria-label="${esc(F('login.del'))}">⌫</button>${key(0)}<span></span></div>`;
  };
  const pinDots = (n) => `<div class="f-dots" role="status" aria-live="polite" aria-label="${esc(F('login.dots', { n }))}">${Array.from({ length: 4 }, (_, i) => `<span class="f-dot ${i < n ? 'on' : ''}"></span>`).join('')}</div>`;
  function fieldLogin() {
    if (!st().prefs.langChosen) return fieldLangScreen();
    if (ui.f.install) return fieldInstall();
    const f = ui.f, c = co();
    const top = `<header class="field-top"><button class="f-icon" data-action="${f.pinEmp ? 'f-login-back' : 'f-office'}" aria-label="${esc(f.pinEmp ? F('back') : F('login.office'))}">${backArrow()}</button><div class="f-title"><span class="f-brand">${logo()}<span data-brand="name">${esc(L(c.name))}</span></span></div>${langBtn()}</header>`;
    const cloud = !!Cloud.cfg()?.pinJoin;
    if (cloud && !f.roster && !f.rosterBusy) loadRoster();
    if (!f.pinEmp) {
      const all = cloud ? (f.roster || []) : data().employees.filter((e) => e.active !== false);
      if (cloud && !f.roster) return `<div class="field-app" data-testid="f-login">${top}<main class="field-main f-center"><p class="f-sub" role="status">${f.rosterErr ? `❌ ${esc(f.rosterErr)}` : `⏳ ${F('login.loading')}`}</p>${f.rosterErr ? `<button class="f-btn f-big" data-action="f-roster-retry">↻ ${F('login.retry')}</button>` : ''}</main></div>`;
      const people = all.filter((e) => C.personMatches(e, f.q));
      return `<div class="field-app" data-testid="f-login">${top}<main class="field-main"><h1 class="f-h1">${F('login.who')}</h1>
        <label class="f-search"><span class="sr">${F('login.search')}</span><input id="f-q" type="search" inputmode="search" autocomplete="off" placeholder="🔎 ${esc(F('login.search'))}" value="${esc(f.q)}"></label>
        <ul class="f-list">${people.map((e) => `<li><button class="f-btn f-person" data-action="f-emp" data-f-emp="${esc(e.id)}"><b>${esc(empName(e))}</b><span class="f-mono">${esc(e.empNo)}</span></button></li>`).join('') || `<li class="f-muted" data-testid="f-login-none">${F(all.length ? 'login.none' : 'login.empty')}</li>`}</ul></main></div>`;
    }
    const e = cloud ? (f.roster || []).find((x) => x.id === f.pinEmp) : C.empById(data(), f.pinEmp);
    if (!e) { f.pinEmp = ''; return fieldLogin(); }
    if (!cloud && !C.hasPin(e)) return `<div class="field-app" data-testid="f-noacc">${top}<main class="field-main f-center"><h1 class="f-h1">${esc(empName(e))}</h1><p class="f-big-icon" aria-hidden="true">🔑</p><p class="f-sub">${F('pin.noAccount')}</p></main></div>`;
    if (cloud ? f.locked : failsOf(e) >= C.PIN_FAILS_MAX) return `<div class="field-app" data-testid="f-locked">${top}<main class="field-main f-center"><h1 class="f-h1">${esc(empName(e))}</h1><p class="f-big-icon" aria-hidden="true">🔒</p><p class="f-error" role="alert">${F('pin.locked')}</p></main></div>`;
    if (f.np) return `<div class="field-app" data-testid="f-newpin">${top}<main class="field-main f-center"><h1 class="f-h1">${F(f.np.step === 'new' ? 'pin.newTitle' : 'pin.again')}</h1><p class="f-sub">${F(f.np.step === 'new' ? 'pin.newHelp' : 'pin.againHelp')}</p>
      ${pinDots(f.pin.length)}
      ${f.npErr ? `<p class="f-error" role="alert">❌ ${F(f.npErr)}</p>` : ''}
      ${pinPad()}</main></div>`;
    const dots = Array.from({ length: 4 }, (_, i) => `<span class="f-dot ${i < f.pin.length ? 'on' : ''}"></span>`).join('');
    const key = (d) => `<button class="f-key" data-action="f-key" data-key="${d}" aria-label="${esc(F('login.digit', { d }))}">${d}</button>`;
    return `<div class="field-app" data-testid="f-pin">${top}<main class="field-main f-center"><h1 class="f-h1">${esc(empName(e))}</h1><p class="f-sub">${F('login.pin')}</p>
      <div class="f-dots" role="status" aria-live="polite" aria-label="${esc(F('login.dots', { n: f.pin.length }))}">${dots}</div>
      ${f.busy ? `<p class="f-sub" role="status">⏳</p>` : ''}${f.err ? `<p class="f-error" role="alert">❌ ${esc(f.err)}</p>` : ''}${f.wrong ? `<p class="f-error" role="alert">❌ ${F('login.wrong')} · ${F('pin.left', { n: cloud ? f.left ?? '' : C.PIN_FAILS_MAX - failsOf(e) })}</p>` : ''}
      <div class="f-pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(key).join('')}<button class="f-key f-key-del" data-action="f-key" data-key="del" aria-label="${esc(F('login.del'))}">⌫</button>${key(0)}<span></span></div>
      <button class="f-btn f-toggle" data-action="f-keep" aria-pressed="${f.keep}" data-testid="f-keep"><span class="f-check" aria-hidden="true">${f.keep ? '✓' : ''}</span>${F('login.keep')}</button></main></div>`;
  }
  /** Cloud: the people with a PIN account (needs the join key from the invitation link). */
  async function loadRoster() {
    const f = ui.f, c = Cloud.cfg();
    f.rosterBusy = true; f.rosterErr = '';
    try {
      const r = await Cloud.pub('ops-admin', { action: 'pin-roster', companyId: c.pinCo, join: c.pinJoin });
      if (r.status !== 200) throw new Error(F(r.body.error === 'bad-join' ? 'login.badLink' : 'login.offline'));
      f.roster = r.body.people.map((p) => ({ id: p.empId, empNo: p.empNo, name: p.name }));
    } catch (e) { f.rosterErr = e.message.startsWith('Failed') || e instanceof TypeError ? F('login.offline') : e.message; }
    f.rosterBusy = false; render();
  }
  async function fieldCloudTry() {
    const f = ui.f, c = Cloud.cfg(), pin = f.pin;
    f.busy = true; f.err = ''; f.pin = ''; render();
    try {
      const r = await Cloud.pub('ops-admin', { action: 'pin-login', companyId: c.pinCo, join: c.pinJoin, empId: f.pinEmp, pin });
      f.busy = false;
      if (r.status === 423) { f.locked = true; return render(); }
      if (r.status === 401) { f.wrong = true; f.left = r.body.left; return render(); }
      if (r.status !== 200) throw new Error(r.body.error || `HTTP ${r.status}`);
      Cloud.saveAuth(r.body.session);
      ui.loginRole = 'tech'; // stay on the PIN screens while he chooses his own PIN
      f.cloudM = r.body.membership; f.cloudUser = r.body.session.user;
      if (r.body.mustChange) { f.np = { step: 'new', first: '' }; f.npErr = ''; f.wrong = false; render(); setTimeout(() => $('.f-key')?.focus(), 0); return; }
      await fieldCloudEnter();
    } catch (e) { f.busy = false; f.err = e instanceof TypeError ? F('login.offline') : e.message; render(); }
  }
  async function fieldCloudEnter() {
    const f = ui.f, m = f.cloudM, user = f.cloudUser;
    ui.f = { ...f, pinEmp: '', pin: '', wrong: false, q: '', np: null, npErr: '', left: null, locked: false, cloudM: null, cloudUser: null, busy: false };
    ui.loginRole = null;
    await enterCompany(m, user);
  }
  function fieldLoginTry() {
    if (Cloud.cfg()?.pinJoin) return fieldCloudTry();
    const f = ui.f, e = C.empById(data(), f.pinEmp);
    if (!e) return;
    if (!C.pinCheck(e, f.pin)) { failsSet(e, failsOf(e) + 1); f.wrong = true; f.pin = ''; render(); return; }
    failsSet(e, 0);
    if (e.pinMust) { f.np = { step: 'new', first: '' }; f.npErr = ''; f.pin = ''; f.wrong = false; render(); setTimeout(() => $('.f-key')?.focus(), 0); return; }
    fieldEnter(e);
  }
  /** The first sign-in with a PIN from the office: the technician chooses his own (twice), saved hashed on this phone. */
  function fieldNewPinKey() {
    const f = ui.f, e = C.empById(data(), f.pinEmp);
    if (f.np.step === 'new') {
      if (C.pinWeak(f.pin)) { f.npErr = 'pin.weak'; f.pin = ''; return render(); }
      f.np = { step: 'again', first: f.pin }; f.pin = ''; f.npErr = ''; return render();
    }
    if (f.pin !== f.np.first) { f.np = { step: 'new', first: '' }; f.npErr = 'pin.mismatch'; f.pin = ''; return render(); }
    if (Cloud.cfg()?.pinJoin) {
      const pin = f.pin; f.pin = ''; f.busy = true; render();
      Cloud.fn('ops-admin', { action: 'pin-change', companyId: f.cloudM.company_id, pin })
        .then(() => fieldCloudEnter())
        .catch((err) => { f.busy = false; f.np = { step: 'new', first: '' }; f.npErr = err.message === 'weak-pin' ? 'pin.weak' : ''; f.err = err.message === 'weak-pin' ? '' : err.message; render(); });
      return;
    }
    const s = { role: 'tech', empId: e.id };
    setSession(s);
    const r = act('pin/set', { emp: e.id, hash: C.pinHash(f.pin) });
    if (!r?.ok) { setSession(null); f.np = { step: 'new', first: '' }; f.npErr = 'pin.weak'; f.pin = ''; return render(); }
    f.np = null; f.npErr = '';
    fieldEnter(e, true);
  }
  function fieldEnter(e, already) {
    const f = ui.f;
    const s = { role: 'tech', empId: e.id };
    if (!already) setSession(s);
    if (f.keep) keepSession(s);
    ui.f = { ...ui.f, pinEmp: '', pin: '', wrong: false, q: '', done: null, np: null, npErr: '' };
    ui.loginRole = null;
    location.hash = '#/t/home';
    render();
  }
  const langBtn = () => `<button class="f-lang" data-action="f-lang" lang="${lang() === 'ar' ? 'en' : 'ar'}" aria-label="${esc(F('lang.switchLabel'))}" data-testid="f-lang-switch">${F('lang.switch')}</button>`;

  // ---------------------------------------------------------------- shell
  function fieldSaved() {
    const n = data().outbox.length, cloud = data().settings.sync.enabled && data().settings.sync.url;
    if (!navigator.onLine) return `<span class="f-saved warn" role="status" aria-label="${esc(F('offline.later'))}" data-testid="f-saved">📴 ${F('saved')}</span>`;
    if (n || !cloud) return `<span class="f-saved" role="status" aria-label="${esc(F('saved.label'))}" data-testid="f-saved">💾 ${F('saved')}</span>`;
    return `<span class="f-saved ok" role="status" aria-label="${esc(F('sent.label'))}" data-testid="f-saved">✓ ${F('sent')}</span>`;
  }
  function fieldShell() {
    const r = route(), page = FPAGES.includes(r.page) ? r.page : 'home';
    if (!st().prefs.langChosen) return fieldLangScreen();
    const titles = { home: '', job: F('job.title'), days: F('days.title'), leave: F('leave.title'), certs: F('certs.title'), help: F('help.title'), pay: F('pay.title') };
    if (ui.f.done && ui.f.done.hash !== location.hash) ui.f.done = null;
    const body = ui.f.done ? fieldDone() : ({ home: fieldHome, job: fieldJob, days: fieldDays, leave: fieldLeave, certs: fieldCerts, help: fieldHelp, pay: fieldPay }[page])();
    return `<div class="app field-app" data-view="tech">
      <header class="field-top">${page === 'home' || ui.f.done ? `<span class="f-brand">${logo()}</span>` : `<a class="f-icon" href="#/t/home" aria-label="${esc(F('back'))}">${backArrow()}</a>`}
        <div class="f-title">${page === 'home' || ui.f.done ? `<span data-brand="name">${esc(L(co().name))}</span>` : `<h1>${esc(titles[page])}</h1>`}</div>
        ${fieldSaved()}${langBtn()}</header>
      <main id="main" class="field-main">${body}</main></div>`;
  }
  function fieldDone() {
    const d = ui.f.done;
    return `<section class="f-done" role="alert" data-testid="f-done"><div class="f-done-mark" aria-hidden="true">✓</div><h1>${esc(F('done'))}</h1><p class="f-done-text">${esc(d.text)}</p>${d.sub ? `<p class="f-sub">${esc(d.sub)}</p>` : ''}
      <button class="f-btn f-primary f-big" data-action="f-done-ok" data-testid="f-done-ok">${F('done.ok')}</button></section>`;
  }

  // ---------------------------------------------------------------- home
  function fieldAlerts() {
    const e = me(), d = data(), td = today(), out = [];
    const seen = (() => { try { return JSON.parse(storage.getItem('ops:fseen') || '[]'); } catch { return []; } })();
    for (const c of C.crewCertsOf(d, e.id)) {
      const s = C.ccertState(c, td);
      if (s === 'expired') out.push({ kind: 'bad', text: F('alert.cert.expired', { kind: c.kind }), href: '#/t/certs' });
      else if (s === 'd7' || s === 'd30') out.push({ kind: 'warn', text: F('alert.cert.soon', { kind: c.kind, date: fDate(c.expires) }), href: '#/t/certs' });
    }
    for (const r of (d.tsPeriods || []).filter((x) => x.emp === e.id && ['approved', 'partial', 'returned'].includes(x.status) && x.decidedAt && C.D.diff(String(x.decidedAt).slice(0, 10), td) <= 30)) {
      const key = `${r.id}:${r.status}:${r.decidedAt}`;
      if (seen.includes(key)) continue;
      const v = { from: fDate(r.from), to: fDate(r.to), n: (r.changes || []).length, reason: perReason(r.reason) };
      out.push({ kind: r.status === 'returned' ? 'bad' : 'good', text: F(`per.alert.${r.status}`, v), seen: key, testid: `f-alert-per-${r.status}` });
    }
    { // the reminder: my period ends in 2 days or less and I have not sent it
      const per = myPeriod(td), st = C.tperStatus(C.tperOf(d, e.id, per.from));
      if (['draft', 'returned'].includes(st) && td >= C.D.add(per.to, -2)) out.push({ kind: 'warn', text: F('per.remind', { date: fDate(per.to, true) }), href: '#/t/days', testid: 'f-alert-remind' });
    }
    for (const l of (d.leaves || []).filter((x) => x.emp === e.id && ['Approved', 'Rejected'].includes(x.status) && x.decidedAt && !seen.includes(`${x.id}:${x.status}`) && C.D.diff(String(x.decidedAt).slice(0, 10), td) <= 30)) {
      out.push({ kind: l.status === 'Approved' ? 'good' : 'bad', text: `${F(`alert.leave.${l.status}`)} · ${fDate(l.from)} – ${fDate(l.to)}`, seen: `${l.id}:${l.status}` });
    }
    return out;
  }
  function fieldHome() {
    const e = me();
    const alerts = fieldAlerts().map((a) => `<div class="f-alert ${a.kind}" role="status"${a.testid ? ` data-testid="${a.testid}"` : ''}><span class="grow">${esc(a.text)}</span>${a.seen ? `<button class="f-btn f-small" data-action="f-seen" data-seen="${esc(a.seen)}">${F('alert.ok')}</button>` : a.href ? `<a class="f-btn f-small" href="${a.href}">${backArrow() === '→' ? '←' : '→'}</a>` : ''}</div>`).join('');
    const tile = (p, ico, label) => `<a class="f-tile" href="#/t/${p}" data-testid="f-tile-${p}"><span class="f-tile-ico" aria-hidden="true">${ico}</span><span>${label}</span></a>`;
    return `<h1 class="f-h1">👋 ${esc(F('hello', { name: firstName(e) }))}</h1>
      ${alerts ? `<div class="f-alerts" data-testid="f-alerts">${alerts}</div>` : ''}
      <nav class="f-tiles" aria-label="${esc(L(co().name))}">${tile('job', '🛠', F('home.job'))}${tile('days', '📅', F('home.days'))}${tile('leave', '🌴', F('home.leave'))}${tile('certs', '🪪', F('home.certs'))}</nav>
      ${fieldPayslip() ? `<a class="f-btn f-wide" href="#/t/pay" data-testid="f-tile-pay">💵 ${F('home.pay')}</a>` : ''}
      <a class="f-help" href="#/t/help" data-testid="f-help">❓ ${F('home.help')}</a>`;
  }

  // ---------------------------------------------------------------- my job: start / finish
  function fieldJobOf() {
    const d = data(), e = me(), td = today();
    const now = C.activeJobFor(d, e.id, td);
    if (now && now.status !== 'Cancelled' && now.status !== 'Completed') return { job: now, active: td >= now.start && td <= (now.end || '9999') };
    const next = d.jobs.filter((j) => !['Cancelled', 'Completed'].includes(j.status) && (j.crew || []).some((x) => x.emp === e.id) && j.start > td).sort((a, b) => a.start.localeCompare(b.start))[0];
    return next ? { job: next, active: false } : null;
  }
  function mapLink(site) {
    const m = String(site?.map || '').trim();
    if (/^-?\d{1,2}(\.\d+)?\s*,\s*-?\d{1,3}(\.\d+)?$/.test(m)) return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(m.replace(/\s+/g, ''))}`;
    if (/^https:\/\//.test(m)) return m;
    return '';
  }
  function fieldJob() {
    const x = fieldJobOf();
    if (!x) return `<section class="f-card f-center"><p class="f-big-text">📭 ${F('job.none')}</p><p class="f-sub">${F('job.noneHelp')}</p><a class="f-btn f-wide" href="#/t/help">❓ ${F('home.help')}</a></section>`;
    const { job: j, active } = x, c = co(), site = C.siteOf(c, j.site), map = mapLink(site);
    if (active && ui.f.up) return fieldUpdate(j);
    const en = data().ts[me().id]?.[today()];
    const client = c.lists.clients.find((k) => k.code === j.client);
    let act = '';
    if (!active) act = `<p class="f-note" data-testid="f-job-starts">📆 ${esc(F('job.startsOn', { date: fDate(j.start, true) }))}</p>`;
    else if (!en?.start) act = `<button class="f-btn f-go f-big" data-action="f-start" data-testid="f-start">▶ ${F('job.start')}</button>`;
    else if (!en.end) act = `<p class="f-note good" data-testid="f-started">🟢 ${esc(F('job.started', { t: en.start }))}</p><button class="f-btn f-stop f-big" data-action="f-finish" data-testid="f-finish">■ ${F('job.finish')}</button>`;
    else act = `<p class="f-note good" data-testid="f-day-done">✓ ${esc(F('job.dayDone', { a: en.start, b: en.end }))}</p>`;
    return `<section class="f-card" data-testid="f-job" data-wbs="${esc(j.wbs)}">
      <p class="f-kicker">${active ? F('job.today') : F('job.next')}</p>
      <h2 class="f-wbs" dir="ltr">${esc(j.wbs)}</h2>
      <dl class="f-kv"><dt>${F('job.rig')}</dt><dd>${esc(L(site?.name) || j.site || '—')}</dd>${client ? `<dt>${F('job.client')}</dt><dd>${esc(L(client.name))}</dd>` : ''}
        <dt>${F('job.dates')}</dt><dd>${esc(fDate(j.start, true))} – ${esc(j.end ? fDate(j.end, true) : '…')}</dd><dt>${F('job.status')}</dt><dd>${esc(F(`st.${j.status}`))}</dd></dl>
      ${map ? `<a class="f-btn f-wide" href="${esc(map)}" target="_blank" rel="noopener" aria-label="${esc(F('job.mapLabel'))}" data-testid="f-map">🧭 ${F('job.map')}</a>` : ''}
      ${act}</section>
      ${active ? fieldUpdButtons(j) : ''}`;
  }
  // ---------------------------------------------------------------- during the job: progress, delay, safety, help (one step per screen)
  const UP_ICON = { progress: '📈', delay: '⏳', hse: '🦺', help: '🙋' };
  const myUpdates = (j) => (data().jobUpdates || []).filter((u) => u.jobId === j.id && u.emp === me().id && u.date === today()).sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const durText = (n) => F('up.dur', { h: Math.floor(n / 60), m: n % 60 });
  function upLine(u) {
    if (u.kind === 'progress') return F('up.jointsN', { n: u.joints });
    if (u.kind === 'delay') return `${F(`up.dr.${u.reason}`)} · ${durText(u.minutes)}`;
    if (u.kind === 'hse') return `${F(`up.ht.${u.type}`)}${u.hasPhoto ? ' 📷' : ''}`;
    return `${F(`up.it.${u.item}`)} · ${F(u.status === 'Done' ? 'up.st.Done' : 'up.st.Open')}`;
  }
  function fieldUpdButtons(j) {
    const b = (k, cls = '') => `<button class="f-btn f-big f-up ${cls}" data-action="f-up" data-kind="${k}" data-testid="f-up-${k}"><span aria-hidden="true">${UP_ICON[k]}</span> ${F(`up.${k}`)}</button>`;
    const mine = myUpdates(j).slice(0, 6);
    return `<h2 class="f-h2">${F('up.title')}</h2><div class="f-up-grid" data-testid="f-updates">${b('progress')}${b('delay')}${b('hse', 'f-stop')}${b('help')}</div>
      ${mine.length ? `<h2 class="f-h2">${F('up.mine')}</h2><ul class="f-list" data-testid="f-up-mine">${mine.map((u) => `<li class="f-row" data-up="${esc(u.id)}"><span aria-hidden="true">${UP_ICON[u.kind]}</span><span class="grow">${esc(upLine(u))}</span><span class="f-sub" dir="ltr">${esc(String(u.at || '').slice(11, 16))}</span></li>`).join('')}</ul>` : ''}`;
  }
  function fieldUpdate(j) {
    const u = ui.f.up, cancel = `<button class="f-btn f-wide" data-action="f-up-cancel" data-testid="f-up-cancel">${F('up.cancel')}</button>`;
    const head = (q) => `<p class="f-kicker" dir="ltr">${esc(j.wbs)}</p><h2 class="f-h2">${UP_ICON[u.kind]} ${q}</h2>`;
    const stepper = (val, label, minus, plus) => `<div class="f-stepper" role="group" aria-label="${esc(label)}"><button class="f-key f-step" data-action="f-up-step" data-d="${minus}" aria-label="${esc(F('up.minus'))}" data-testid="f-up-minus">−</button>
      <output class="f-big-num" aria-live="polite" data-testid="f-up-value">${esc(val)}</output><button class="f-key f-step" data-action="f-up-step" data-d="${plus}" aria-label="${esc(F('up.plus'))}" data-testid="f-up-plus">＋</button></div>`;
    const send = `<button class="f-btn f-primary f-big" data-action="f-up-send" data-testid="f-up-send">📤 ${F('up.send')}</button>`;
    const pick = (list, key, attr) => `<div class="f-stack">${list.map((x) => `<button class="f-btn f-big" data-action="f-up-pick" data-${attr}="${x}" data-testid="f-up-${attr}-${x}">${F(`${key}.${x}`)}</button>`).join('')}</div>`;
    if (u.kind === 'progress') return `${head(F('up.jointsQ'))}${stepper(u.joints, F('up.jointsQ'), -1, 1)}<div class="f-row f-quick">${[-10, 10].map((d) => `<button class="f-btn" data-action="f-up-step" data-d="${d}">${d > 0 ? '+' : '−'}10</button>`).join('')}</div>${send}${cancel}`;
    if (u.kind === 'delay') return u.reason ? `${head(F('up.howLong'))}<p class="f-sub">${esc(F(`up.dr.${u.reason}`))}</p>${stepper(durText(u.minutes), F('up.howLong'), -15, 15)}${send}${cancel}` : `${head(F('up.why'))}${pick(C.DELAY_REASONS, 'up.dr', 'reason')}${cancel}`;
    if (u.kind === 'hse') {
      if (!u.type) return `${head(F('up.whatHse'))}${pick(C.HSE_TYPES, 'up.ht', 'type')}${cancel}`;
      return `${head(F(`up.ht.${u.type}`))}<p class="f-sub">${F('up.photoQ')}</p>${ui.f.busy === 'hse' ? `<p class="f-note">${F('certs.busy')}</p>` : `<label class="f-btn f-wide f-photo" data-testid="f-up-photo"><input type="file" accept="image/*" capture="environment" data-f-hse="1" class="sr" aria-label="${esc(F('up.photo'))}">📷 ${F('up.photo')}</label>
        <button class="f-btn f-primary f-big" data-action="f-up-send" data-testid="f-up-send">📤 ${F('up.noPhoto')}</button>`}${cancel}`;
    }
    if (!u.need) return `${head(F('up.needQ'))}${pick(Object.keys(C.HELP_ITEMS), 'up.need', 'need')}${cancel}`;
    return `${head(F(u.need === 'tool' ? 'up.whichTool' : 'up.whichPerson'))}${pick(C.HELP_ITEMS[u.need], 'up.it', 'item')}${cancel}`;
  }
  function fieldUpSend(extra = {}) {
    const x = fieldJobOf(), u = ui.f.up, e = me();
    if (!x?.active || !u) return;
    const base = { id: C.uid('ju'), jobId: x.job.id, wbs: x.job.wbs, site: x.job.site || '', emp: e.id, date: today(), at: new Date().toISOString(), kind: u.kind };
    const p = u.kind === 'progress' ? { joints: u.joints } : u.kind === 'delay' ? { reason: u.reason, minutes: u.minutes } : u.kind === 'hse' ? { type: u.type, ...(extra.photo ? { photo: extra.photo } : {}) } : { need: u.need, item: extra.item };
    if (fAct('jobu/save', { ...base, ...p }, `up.ok.${u.kind}`, u.kind === 'hse' ? F('up.sub.hse') : u.kind === 'help' ? F('up.sub.help') : '')) ui.f.up = null;
  }
  function fieldStartFinish(which) {
    const x = fieldJobOf(), e = me(), td = today();
    if (!x?.active) return;
    const en = data().ts[e.id]?.[td] || null;
    const keep = en && C.codeDef(co(), en.c)?.worked ? en : null;
    const entry = which === 'start'
      ? { ...(keep || {}), c: keep?.c || 'P', b: keep?.b || [], wbs: x.job.wbs, site: x.job.site, start: hhmm() }
      : { ...(en || { c: 'P', b: [], wbs: x.job.wbs, site: x.job.site }), end: hhmm() };
    fAct('ts/set', { emp: e.id, date: td, entry }, which === 'start' ? 'job.startOk' : 'job.finishOk');
  }

  // ---------------------------------------------------------------- my days: colour calendar (read only)
  const DAY_KIND = { P: 'work', AL: 'leave', UL: 'leave', SL: 'sick', OFF: 'off', AB: 'absent' };
  function dayKind(c, en) { if (!en) return 'empty'; const def = C.codeDef(c, en.c); return DAY_KIND[en.c] || (def?.worked ? 'work' : def?.paid ? 'leave' : 'off'); }
  // ---------------------------------------------------------------- my days: my own record of each day, sent once per period
  // What I tap is MY record ("recorded by me"); it never changes the office timesheet. At the end of the period I send it;
  // my supervisor approves (the office record takes the agreed values) or returns it with a reason.
  const TR_ICON = { P: '🛠', AL: '🌴', SL: '🤒', OFF: '🏠', AB: '❌' };
  const trCode = (en) => (en?.c ? (F(`tr.code.${en.c}`) !== `tr.code.${en.c}` ? F(`tr.code.${en.c}`) : en.c) : F('tr.empty'));
  /** A return reason "#key text" in my language. */
  const perReason = (r) => { const m = /^#(\w+)\s?([\s\S]*)$/.exec(String(r || '')); return m ? [F(`rs.${m[1]}`) !== `rs.${m[1]}` ? F(`rs.${m[1]}`) : m[1], m[2]].filter(Boolean).join(': ') : String(r || ''); };
  const myPeriod = (anchor = today()) => C.periodForEmployee(co(), me(), anchor);
  function fieldDayEdit() {
    const c = co(), x = ui.f.dayEdit, e = me(), off = data().ts[e.id]?.[x.date] || null, mine = data().techTs?.[e.id]?.[x.date] || null;
    const codes = C.TDAY_CODES.filter((k) => C.codeDef(c, k));
    return `<p class="f-kicker">${esc(fDate(x.date, true))}</p><h2 class="f-h2">${F('day.q')}</h2>
      <p class="f-sub" data-testid="f-day-office">${esc(F('day.office', { c: trCode(off) }))}${mine ? ` · ${esc(F('day.mineNow', { c: trCode(mine) }))}` : ''}</p>
      <label class="f-label" for="f-day-note">${F('day.note')}</label><textarea id="f-day-note" class="f-input" rows="2" maxlength="300" data-testid="f-day-note">${esc(x.note ?? mine?.note ?? '')}</textarea>
      <div class="f-stack">${codes.map((k) => `<button class="f-btn f-big ${mine?.c === k ? 'f-primary' : ''}" data-action="f-day-code" data-code="${k}" aria-pressed="${mine?.c === k}" data-testid="f-day-code-${k}"><span aria-hidden="true">${TR_ICON[k] || '•'}</span> ${esc(trCode({ c: k }))}</button>`).join('')}</div>
      ${mine ? `<button class="f-btn f-wide" data-action="f-day-clear" data-testid="f-day-clear">🧹 ${F('day.clear')}</button>` : ''}
      <button class="f-btn f-wide" data-action="f-tr-cancel" data-testid="f-tr-cancel">${F('up.cancel')}</button>`;
  }
  /** Status of my period with the reason, the days the office changed and the "send my month" button. */
  function fieldPeriodCard(per, rec, open) {
    const st = C.tperStatus(rec), td = today();
    const tone = { draft: '', submitted: 'warn', approved: 'good', partial: 'good', returned: 'bad' }[st];
    const ch = (rec?.changes || []).map((x) => `<li class="f-row" data-change="${x.date}"><span class="grow"><b>${esc(fDate(x.date, true))}</b> · ${esc(F('per.changeLine', { mine: trCode({ c: x.tech }), final: trCode({ c: x.final }) }))}${x.note ? `<br><span class="f-sub">${esc(x.note)}</span>` : ''}</span></li>`).join('');
    const remind = open && td >= C.D.add(per.to, -2) && td <= C.D.add(per.to, 7);
    return `<section class="f-card" data-testid="f-period" data-status="${st}">
      <p class="f-kicker">${esc(F('per.range', { from: fDate(per.from), to: fDate(per.to) }))}</p>
      <p class="f-big-text"><span class="f-pill ${tone}" data-testid="f-period-status">${esc(F(`per.st.${st}`))}</span></p>
      ${st === 'returned' && rec?.reason ? `<p class="f-note bad" data-testid="f-period-reason">${esc(F('per.reason'))}: ${esc(perReason(rec.reason))}</p>` : ''}
      ${remind ? `<p class="f-note warn" role="status" data-testid="f-period-remind">⏰ ${esc(F('per.remind', { date: fDate(per.to, true) }))}</p>` : ''}
      ${ch ? `<h2 class="f-h2">${F('per.changes')}</h2><ul class="f-list" data-testid="f-period-changes">${ch}</ul>` : ''}
      ${open ? `<p class="f-sub">${F('per.sendHelp')}</p><button class="f-btn f-primary f-big" data-action="f-per-send" data-testid="f-per-send">📤 ${F('per.send')}</button>` : `<p class="f-sub" data-testid="f-period-closed">🔒 ${F(st === 'submitted' ? 'per.waiting' : 'per.locked')}</p>`}</section>`;
  }
  /** Save my record of the day right away (an empty code removes it). */
  function fieldDaySave(code) {
    const x = ui.f.dayEdit, e = me();
    if (!x) return;
    const note = String($('#f-day-note')?.value ?? x.note ?? '').trim();
    if (fAct('tday/set', { emp: e.id, date: x.date, c: code, ...(note && code ? { note } : {}) }, code ? 'day.savedOk' : 'day.clearedOk')) { ui.f.dayEdit = null; ui.f.done.back = '#/t/days'; }
  }
  function fieldDays() {
    if (ui.f.dayEdit) return fieldDayEdit();
    const c = co(), e = me(), d = data(), per = myPeriod(ui.f.days || today());
    const rec = C.tperOf(d, e.id, per.from), cmp = C.tperCompare(c, d, e.id, per);
    const open = per.days.some((x) => C.tdayOpen(d, e.id, x));
    const weekStart = c.lists.periods?.weekStart ?? 0;
    const lead = (C.D.dow(per.from) - weekStart + 7) % 7;
    const count = { work: 0, leave: 0, sick: 0, off: 0, absent: 0 };
    for (const r of cmp.days) { const k = dayKind(c, r.tech || r.office); if (k in count) count[k]++; }
    const label = { work: F('days.work'), leave: F('days.leave'), sick: F('days.sick'), off: F('days.off'), absent: F('days.absent'), empty: F('days.empty') };
    const cell = (r) => {
      const en = r.tech || r.office, k = dayKind(c, en), can = open && C.tdayOpen(d, e.id, r.date);
      const wbs = r.office?.wbs || '', aria = `${fDate(r.date, true)}: ${label[k]}${wbs ? ` · ${wbs}` : ''}${r.tech ? ` · ${F('per.mine')}` : ''}${r.diff ? ` · ${F('per.differs')}` : ''}`;
      const inner = `<b>${Number(r.date.slice(8))}</b><span>${k === 'empty' ? '' : esc(en?.c || '')}</span>${r.tech ? '<i class="f-mark mine" aria-hidden="true">✎</i>' : ''}${r.diff ? '<i class="f-mark diff" aria-hidden="true">≠</i>' : ''}`;
      return can ? `<div role="listitem" class="f-cell"><button class="f-day k-${k} ${r.date === today() ? 'today' : ''}${r.diff ? ' differs' : ''}" data-action="f-day" data-day="${r.date}" aria-label="${esc(aria)}" data-testid="f-day-${r.date}">${inner}</button></div>`
        : `<div class="f-day k-${k} ${r.date === today() ? 'today' : ''}${r.diff ? ' differs' : ''}" data-day="${r.date}" role="listitem" aria-label="${esc(aria)}">${inner}</div>`;
    };
    const dows = Array.from({ length: 7 }, (_, i) => `<div class="f-dow" aria-hidden="true">${esc(new Intl.DateTimeFormat(lang() === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { weekday: 'narrow', timeZone: 'UTC' }).format(C.D.parse(C.D.add(per.from, i - lead))))}</div>`).join('');
    return `<div class="f-month"><button class="f-icon" data-action="f-days" data-m="${C.D.add(per.from, -1)}" aria-label="${esc(F('per.prev'))}" data-testid="f-per-prev">${lang() === 'ar' ? '→' : '←'}</button><h2 data-testid="f-month">${esc(F('per.range', { from: fDate(per.from), to: fDate(per.to) }))}</h2><button class="f-icon" data-action="f-days" data-m="${C.D.add(per.to, 1)}" aria-label="${esc(F('per.next'))}" data-testid="f-per-next">${lang() === 'ar' ? '←' : '→'}</button></div>
      ${open ? `<p class="f-sub">${F('per.tapDay')}</p>` : ''}
      <div class="f-cal" role="list" data-testid="f-days">${dows}${'<div aria-hidden="true"></div>'.repeat(lead)}${cmp.days.map(cell).join('')}</div>
      <p class="f-sub f-legend"><span>✎ ${F('per.mine')}</span> · <span>≠ ${F('per.differs')}</span></p>
      ${fieldPeriodCard(per, rec, open)}
      <section class="f-card"><h2>${F('days.total')}</h2><ul class="f-totals" data-testid="f-totals">${Object.keys(count).map((k) => `<li class="k-${k}" data-total="${k}"><span class="f-sw" aria-hidden="true"></span><span class="grow">${label[k]}</span><b>${count[k]}</b></li>`).join('')}</ul></section>`;
  }

  // ---------------------------------------------------------------- leave: type → from → to → send
  function fieldPicker(min, sel, step) {
    const lv = ui.f.leave, m = lv.mon || (sel || min).slice(0, 7);
    const from = `${m}-01`, days = [];
    for (let d = from; d.slice(0, 7) === m; d = C.D.add(d, 1)) days.push(d);
    const lead = (C.D.dow(from) - (co().lists.periods?.weekStart ?? 0) + 7) % 7;
    const shift = (n) => { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo - 1 + n, 1)).toISOString().slice(0, 7); };
    return `<div class="f-month"><button class="f-icon" data-action="f-lv-mon" data-m="${shift(-1)}" aria-label="${esc(F('cal.prev'))}" ${shift(-1) < min.slice(0, 7) ? 'disabled' : ''}>${lang() === 'ar' ? '→' : '←'}</button><h2>${esc(fMonth(m))}</h2><button class="f-icon" data-action="f-lv-mon" data-m="${shift(1)}" aria-label="${esc(F('cal.next'))}">${lang() === 'ar' ? '←' : '→'}</button></div>
      <div class="f-cal pick" role="group">${'<div></div>'.repeat(lead)}${days.map((d) => `<button class="f-day ${d === sel ? 'sel' : ''}" data-action="f-lv-day" data-step="${step}" data-day="${d}" ${d < min ? 'disabled' : ''} aria-pressed="${d === sel}" aria-label="${esc(fDate(d, true))}"><b>${Number(d.slice(8))}</b></button>`).join('')}</div>`;
  }
  function fieldLeave() {
    const e = me(), lv = ui.f.leave, c = co();
    if (!lv) {
      const mine = (data().leaves || []).filter((l) => l.emp === e.id).sort((a, b) => String(b.from).localeCompare(String(a.from))).slice(0, 12);
      const cls = { Pending: 'warn', Approved: 'good', Rejected: 'bad', Cancelled: '' };
      return `<button class="f-btn f-primary f-big" data-action="f-lv-new" data-testid="f-leave-new">＋ ${F('leave.new')}</button>
        <h2 class="f-h2">${F('leave.mine')}</h2>
        <ul class="f-list" data-testid="f-leave-list">${mine.map((l) => `<li class="f-row" data-leave="${esc(l.id)}"><span class="grow"><b>${esc(L(C.leaveTypeOf(c, l.type)?.name) || l.type)}</b><br><span class="f-sub">${esc(fDate(l.from))} – ${esc(fDate(l.to))}</span></span><span class="f-pill ${cls[l.status] || ''}">${esc(F(`leave.st.${l.status || 'Pending'}`))}</span></li>`).join('') || `<li class="f-muted">${F('leave.none')}</li>`}</ul>`;
    }
    const head = (n, q) => `<p class="f-kicker">${F('leave.step', { n })}</p><h2 class="f-h2">${q}</h2>`;
    if (lv.step === 1) return `${head(1, F('leave.type'))}<div class="f-stack">${['Annual', 'Sick'].filter((k) => C.leaveTypeOf(c, k)).map((k) => `<button class="f-btn f-big" data-action="f-lv-type" data-type="${k}" data-testid="f-lv-${k}">${k === 'Annual' ? '🌴' : '🤒'} ${F(`leave.${k}`)}</button>`).join('')}</div>`;
    const minFrom = lv.type === 'Sick' ? C.D.add(today(), -7) : today();
    if (lv.step === 2) return `${head(2, F('leave.from'))}${fieldPicker(minFrom, lv.from, 2)}`;
    if (lv.step === 3) return `${head(3, F('leave.to'))}${fieldPicker(lv.from, lv.to, 3)}`;
    const n = C.D.diff(lv.from, lv.to) + 1;
    const bal = lv.type === 'Annual' ? C.leaveBalance(c, data(), e.id, Number(today().slice(0, 4))) : null;
    return `<h2 class="f-h2">${F('leave.check')}</h2><section class="f-card" data-testid="f-lv-review"><p class="f-big-text">${lv.type === 'Annual' ? '🌴' : '🤒'} ${F(`leave.${lv.type}`)}</p>
      <p class="f-big-text" dir="auto">${esc(fDate(lv.from, true))} – ${esc(fDate(lv.to, true))}</p><p class="f-sub">${F('leave.days', { n })}${bal && Number.isFinite(bal.remaining) ? ` · ${F('leave.left', { n: bal.remaining })}` : ''}</p></section>
      <button class="f-btn f-primary f-big" data-action="f-lv-send" data-testid="f-lv-send">📤 ${F('leave.send')}</button>`;
  }

  // ---------------------------------------------------------------- certificates: list + photo
  async function compressPhoto(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
      for (const [max, q] of [[1280, 0.7], [1024, 0.6], [800, 0.5], [640, 0.45]]) {
        const k = Math.min(1, max / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height));
        const cv = document.createElement('canvas');
        cv.width = Math.max(1, Math.round((img.naturalWidth || img.width) * k)); cv.height = Math.max(1, Math.round((img.naturalHeight || img.height) * k));
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        const out = cv.toDataURL('image/jpeg', q);
        if (C.certPhotoOk(out)) return out;
      }
      return null;
    } finally { URL.revokeObjectURL(url); }
  }
  function fieldCerts() {
    const e = me(), c = co(), td = today();
    const mine = (data().crewCerts || []).filter((x) => x.emp === e.id);
    const cur = C.crewCertsOf(data(), e.id);
    const list = [...cur, ...mine.filter((x) => !cur.some((y) => y.id === x.id) && x.submitted)];
    const cls = { expired: 'bad', d7: 'bad', d30: 'warn', d60: 'warn', ok: 'good', none: '' };
    const photo = (id, kind) => `<label class="f-btn f-wide f-photo" data-testid="f-photo"><input type="file" accept="image/*" capture="environment" data-f-photo="${esc(id)}" data-kind="${esc(kind)}" class="sr" aria-label="${esc(F('certs.photoLabel', { kind }))}">📷 ${F('certs.photo')}</label>`;
    if (ui.f.certKind === 'pick') {
      const kinds = [...new Set([...(c.lists.crewCertKinds || []), ...cur.map((x) => x.kind)])];
      return `<h2 class="f-h2">${F('certs.pick')}</h2><div class="f-stack">${kinds.map((k) => `<button class="f-btn" data-action="f-cert-kind" data-kind="${esc(k)}">🪪 ${esc(k)}</button>`).join('')}</div>`;
    }
    if (ui.f.certKind) return `<h2 class="f-h2">🪪 ${esc(ui.f.certKind)}</h2>${ui.f.busy ? `<p class="f-note">${F('certs.busy')}</p>` : photo(C.uid('cc'), ui.f.certKind)}`;
    return `<ul class="f-list" data-testid="f-certs">${list.map((x) => { const s = C.ccertState(x, td); return `<li class="f-card f-cert" data-cert="${esc(x.id)}"><div class="f-row"><span class="grow"><b>${esc(x.kind)}</b><br><span class="f-sub">${x.expires ? esc(F('certs.expires', { date: fDate(x.expires) })) : F('certs.noDate')}</span></span><span class="f-pill ${cls[s]}">${esc(F(`certs.st.${s}`))}</span></div>
        ${x.submitted ? `<p class="f-note good">📷 ${F('certs.sent')}</p>` : ''}${ui.f.busy === x.id ? `<p class="f-note">${F('certs.busy')}</p>` : photo(x.id, x.kind)}</li>`; }).join('') || `<li class="f-muted">${F('certs.none')}</li>`}</ul>
      ${Cloud.cfg() || list.length ? '' : `<p class="f-note" data-testid="f-not-linked">ℹ ${F('link.none')}</p>`}
      <button class="f-btn f-wide" data-action="f-cert-new" data-testid="f-cert-new">＋ ${F('certs.new')}</button>`;
  }

  // ---------------------------------------------------------------- payslip (only when the company turns it on) and help
  function fieldPay() {
    if (!fieldPayslip()) return `<p class="f-muted">${F('pay.none')}</p>`;
    const e = me();
    const runs = (data().payroll || []).filter((r) => ['Approved', 'Paid'].includes(r.status) && r.lines?.some((l) => l.emp === e.id)).sort((a, b) => String(b.from).localeCompare(String(a.from)));
    return `<ul class="f-list" data-testid="f-pay">${runs.map((r) => { const l = r.lines.find((x) => x.emp === e.id); return `<li class="f-card"><div class="f-row"><span class="grow"><b>${esc(fDate(r.from))} – ${esc(fDate(r.to))}</b><br><span class="f-sub">${F('pay.net')}: <b dir="ltr">${Math.round(l.net || 0).toLocaleString('en-US')} ${esc(currency())}</b></span></span></div>
      <button class="f-btn f-wide" data-action="pr-slip" data-run="${esc(r.id)}" data-emp="${esc(e.id)}">📄 ${F('pay.open')}</button></li>`; }).join('') || `<li class="f-muted">${F('pay.none')}</li>`}</ul>`;
  }
  function fieldHelp() {
    const num = String(st().prefs.waMgmt || data().settings.wa?.mgmt || '').replace(/[^\d+]/g, '');
    return `${Cloud.cfg() ? '' : `<p class="f-note" data-testid="f-not-linked">ℹ ${F('link.none')}</p>`}<ul class="f-tips"><li>▶ ${F('help.tip1')}</li><li>■ ${F('help.tip2')}</li><li>📴 ${F('help.tip3')}</li></ul>
      <div class="f-stack">${num ? `<a class="f-btn f-wide" href="tel:${esc(num)}" data-testid="f-call">📞 ${F('help.call')}</a><a class="f-btn f-wide f-wa" href="https://wa.me/${esc(num.replace(/^\+/, ''))}" target="_blank" rel="noopener" data-testid="f-wa">🟢 ${F('help.wa')}</a>` : ''}
        <button class="f-btn f-wide" data-action="f-lang">🌐 ${F('lang.switch')}</button>
        <details class="f-card" data-testid="f-help-install"><summary class="f-h2">📲 ${F('inst.help')}</summary>${fieldInstall(false)}</details>
        <button class="f-btn f-wide f-out" data-action="logout" data-testid="f-logout">🚪 ${F('help.out')}</button></div>`;
  }

  // ---------------------------------------------------------------- actions
  Object.assign(H, {
    'f-pick-lang': (el) => { // first run: language, then how to put the app on the home screen (not when it already runs from there)
      store.dispatch({ type: 'prefs/set', payload: { lang: el.dataset.lang, langChosen: true } });
      const installed = window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone;
      ui.f.install = !installed;
      render(); setTimeout(() => $('[data-testid=f-install-ok]')?.focus(), 0);
    },
    'f-install-ok': () => { ui.f.install = false; render(); },
    'f-lang': () => { store.dispatch({ type: 'prefs/set', payload: { lang: lang() === 'ar' ? 'en' : 'ar', langChosen: true } }); render(); },
    'f-office': () => { ui.loginRole = Cloud.cfg() ? 'mgmt' : null; render(); },
    'f-roster-retry': () => { ui.f.roster = null; ui.f.rosterErr = ''; render(); },
    'f-emp': (el) => { Object.assign(ui.f, { pinEmp: el.dataset.fEmp, pin: '', wrong: false, left: null, locked: false, err: '' }); render(); setTimeout(() => $('.f-key')?.focus(), 0); },
    'f-login-back': () => { Object.assign(ui.f, { pinEmp: '', pin: '', wrong: false, np: null, npErr: '', left: null, locked: false, err: '' }); render(); },
    'f-key': (el) => {
      const k = el.dataset.key, f = ui.f;
      if (k === 'del') f.pin = f.pin.slice(0, -1); else if (f.pin.length < 4) { f.pin += k; f.wrong = false; }
      if (f.pin.length === 4) return f.np ? fieldNewPinKey() : fieldLoginTry();
      render(); $(`.f-key[data-key="${k}"]`)?.focus();
    },
    'f-keep': () => { ui.f.keep = !ui.f.keep; render(); $('[data-testid=f-keep]')?.focus(); },
    'f-done-ok': () => { const back = ui.f.done?.back || '#/t/home'; ui.f.done = null; ui.f.leave = null; ui.f.certKind = null; ui.f.up = null; ui.f.dayEdit = null; if (location.hash === back) render(); else location.hash = back; },
    'f-seen': (el) => { try { const s = JSON.parse(storage.getItem('ops:fseen') || '[]'); s.push(el.dataset.seen); storage.setItem('ops:fseen', JSON.stringify(s.slice(-100))); } catch { /* ignore */ } render(); },
    'f-start': () => fieldStartFinish('start'),
    'f-finish': () => fieldStartFinish('finish'),
    'f-days': (el) => { ui.f.days = el.dataset.m; render(); },
    'f-lv-new': () => { ui.f.leave = { step: 1, type: '', from: '', to: '', mon: '' }; render(); },
    'f-lv-type': (el) => { ui.f.leave = { ...ui.f.leave, type: el.dataset.type, step: 2, mon: '' }; render(); },
    'f-lv-mon': (el) => { ui.f.leave.mon = el.dataset.m; render(); },
    'f-lv-day': (el) => {
      const lv = ui.f.leave, d = el.dataset.day;
      if (el.dataset.step === '2') { lv.from = d; lv.to = lv.to && lv.to >= d ? lv.to : ''; lv.step = 3; lv.mon = d.slice(0, 7); } else { lv.to = d; lv.step = 4; }
      render();
    },
    'f-lv-send': () => {
      const lv = ui.f.leave, e = me();
      if (!lv?.from || !lv.to) return;
      fAct('leave/request', { id: C.uid('lv'), emp: e.id, type: lv.type, from: lv.from, to: lv.to, note: '' }, 'leave.sentOk', F('leave.sentSub'));
    },
    'f-up': (el) => {
      const k = el.dataset.kind, x = fieldJobOf();
      const last = x ? myUpdates(x.job).find((u) => u.kind === 'progress') : null;
      ui.f.up = { kind: k, joints: last?.joints || 0, minutes: 60, reason: '', type: '', need: '' };
      render(); setTimeout(() => $('.field-main .f-btn, .field-main .f-key')?.focus(), 0);
    },
    'f-up-cancel': () => { ui.f.up = null; render(); },
    'f-up-step': (el) => {
      const u = ui.f.up, d = Number(el.dataset.d);
      if (u.kind === 'progress') u.joints = Math.max(0, Math.min(9999, u.joints + d)); else u.minutes = Math.max(15, Math.min(1440, u.minutes + d));
      render(); $(`[data-action=f-up-step][data-d="${d}"]`)?.focus();
    },
    'f-up-pick': (el) => {
      const u = ui.f.up, ds = el.dataset;
      if (ds.item) return fieldUpSend({ item: ds.item });
      if (ds.reason) u.reason = ds.reason; else if (ds.type) u.type = ds.type; else if (ds.need) u.need = ds.need;
      render(); setTimeout(() => $('.field-main .f-btn, .field-main .f-key')?.focus(), 0);
    },
    'f-up-send': () => fieldUpSend(),
    'f-day': (el) => { ui.f.dayEdit = { date: el.dataset.day }; render(); setTimeout(() => $('.field-main .f-btn')?.focus(), 0); },
    'f-tr-cancel': () => { ui.f.dayEdit = null; render(); },
    'f-day-code': (el) => fieldDaySave(el.dataset.code),
    'f-day-clear': () => fieldDaySave(''),
    'f-per-send': () => {
      const e = me(), per = myPeriod(ui.f.days || today());
      if (fAct('tper/submit', { id: C.tperId(e.id, per.from), emp: e.id, from: per.from, to: per.to }, 'per.sentOk', F('per.sentSub'))) ui.f.done.back = '#/t/days';
    },
    'f-cert-new': () => { ui.f.certKind = 'pick'; render(); },
    'f-cert-kind': (el) => { ui.f.certKind = el.dataset.kind; render(); },
  });
  window.addEventListener('hashchange', () => { ui.f.leave = null; ui.f.certKind = null; ui.f.done = null; ui.f.up = null; ui.f.dayEdit = null; });
  // typing in the name search and the photo picker
  document.addEventListener('input', (e) => { if (e.target.id === 'f-q') { ui.f.q = e.target.value; render(); } else if (e.target.id === 'f-day-note' && ui.f.dayEdit) ui.f.dayEdit.note = e.target.value; });
  document.addEventListener('change', async (e) => {
    const el = e.target;
    if (el.dataset?.fHse !== undefined && session?.role === 'tech' && ui.f.up?.kind === 'hse') { // safety photo
      const file = el.files?.[0];
      if (!file) return;
      ui.f.busy = 'hse'; render();
      let photo = null;
      try { photo = await compressPhoto(file); } catch { photo = null; }
      ui.f.busy = false;
      if (!photo) { toast(F('certs.bad'), 'bad'); render(); return; }
      return fieldUpSend({ photo });
    }
    if (el.dataset?.fPhoto === undefined || session?.role !== 'tech') return;
    const file = el.files?.[0];
    if (!file) return;
    ui.f.busy = el.dataset.fPhoto; render();
    let photo = null;
    try { photo = await compressPhoto(file); } catch { photo = null; }
    ui.f.busy = false;
    if (!photo) { toast(F('certs.bad'), 'bad'); render(); return; }
    fAct('ccert/submit', { id: el.dataset.fPhoto, emp: me().id, kind: el.dataset.kind, photo }, 'certs.sentOk', F('certs.sent'));
  });
