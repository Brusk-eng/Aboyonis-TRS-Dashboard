/* =====================================================================================
 * ops-ui — rendering, routing and events for the two views (Management / Technicians).
 * Everything reads from and writes to the single shared OpsCore store.
 * ===================================================================================== */
(() => {
  'use strict';
  const C = window.OpsCore;
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------------------------------------------------------------- storage, store, sync
  const memStore = (m = new Map()) => ({ getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) });
  const safe = (name) => { try { const s = window[name]; s.setItem('__ops_t', '1'); s.removeItem('__ops_t'); return s; } catch { return memStore(); } };
  const storage = safe('localStorage');
  const sess = safe('sessionStorage');
  const deviceId = storage.getItem('ops:device') || (() => { const id = C.uid('dev'); storage.setItem('ops:device', id); return id; })();
  let channel = null;
  try { channel = new BroadcastChannel('ops'); } catch { channel = null; }
  const store = C.createStore({ storage, channel, deviceId });
  window.addEventListener('storage', (e) => { if (!channel && e.key && e.key.startsWith('ops:v1')) store.reload(); }); // with BroadcastChannel the store reloads once per change, with its signal
  // ---------------------------------------------------------------- cloud (Supabase Auth + Edge Functions)
  const Cloud = {
    pending: null, // set during first-time setup, before the device is switched to cloud mode
    cfg: () => Cloud.pending || store.get().prefs.cloud || null,
    base: () => String(Cloud.cfg()?.url || '').replace(/\/+$/, ''),
    auth: () => { try { return JSON.parse(storage.getItem('ops:auth') || 'null'); } catch { return null; } },
    saveAuth(r) { storage.setItem('ops:auth', JSON.stringify({ access_token: r.access_token, refresh_token: r.refresh_token, expires_at: Date.now() + (Number(r.expires_in) || 3600) * 1000, user: { id: r.user?.id, email: r.user?.email } })); },
    async gotrue(path, body) {
      const res = await fetch(`${Cloud.base()}/auth/v1/${path}`, { method: 'POST', headers: { apikey: Cloud.cfg().anonKey, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error_description || j.msg || j.message || j.error || `HTTP ${res.status}`);
      return j;
    },
    async signIn(email, password) { const r = await Cloud.gotrue('token?grant_type=password', { email, password }); Cloud.saveAuth(r); return r.user; },
    async signUp(email, password) {
      const r = await Cloud.gotrue('signup', { email, password });
      if (!r.access_token) throw new Error('Confirm the account from the email Supabase sent, then use “Sign in & connect company”.');
      Cloud.saveAuth(r); return r.user;
    },
    async token() {
      const a = Cloud.auth();
      if (!a?.refresh_token) throw new Error('signed-out');
      if (a.expires_at - Date.now() > 60000) return a.access_token;
      try { const r = await Cloud.gotrue('token?grant_type=refresh_token', { refresh_token: a.refresh_token }); Cloud.saveAuth(r); return r.access_token; } catch (e) {
        const again = Cloud.auth(); // another tab may have refreshed already
        if (again && again.access_token !== a.access_token && again.expires_at - Date.now() > 60000) return again.access_token;
        throw e;
      }
    },
    async headers() { return { Authorization: `Bearer ${await Cloud.token()}`, apikey: Cloud.cfg().anonKey }; },
    async fn(name, body) {
      const res = await fetch(`${Cloud.base()}/functions/v1/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(await Cloud.headers()) }, body: JSON.stringify(body) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || `HTTP ${res.status}`);
      return j;
    },
    /** A call that needs no account session (PIN sign-in: name list and PIN check). */
    async pub(name, body) {
      const res = await fetch(`${Cloud.base()}/functions/v1/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: Cloud.cfg().anonKey, Authorization: `Bearer ${Cloud.cfg().anonKey}` }, body: JSON.stringify(body) });
      return { status: res.status, body: await res.json().catch(() => ({})) };
    },
    signOut() { storage.removeItem('ops:auth'); },
    /** Connect link for phones; with the company's join key it opens the PIN sign-in of that company. */
    link() {
      const c = Cloud.cfg(); if (!c) return '';
      const cid = store.get().activeId, j = c.joins?.[cid];
      return `${location.href.split('#')[0]}#connect=${btoa(JSON.stringify({ u: c.url, k: c.anonKey, ...(j ? { c: cid, j } : {}) }))}`;
    },
  };
  const sync = C.createSync({ store, deviceId, fetch: (...a) => window.fetch(...a), authHeaders: () => Cloud.headers() });
  // Device connect link: ops.html#connect=<base64 {u, k}> (the anon key is public by design)
  if (location.hash.startsWith('#connect=')) {
    try {
      const c = JSON.parse(atob(decodeURIComponent(location.hash.slice(9))));
      if (/^https:\/\/|^http:\/\/(localhost|127\.0\.0\.1)/.test(c.u) && c.k) store.dispatch({ type: 'prefs/set', payload: { cloud: { url: c.u, anonKey: c.k, ...(/^[\w-]{2,64}$/.test(c.c || '') && /^[0-9a-f]{32}$/.test(c.j || '') ? { pinCo: c.c, pinJoin: c.j } : {}) } } });
    } catch { /* ignore malformed link */ }
    history.replaceState(null, '', location.pathname + location.search);
  }
  window.__ops = { store, sync }; // handy for debugging / WebView2 host integration

  // ---------------------------------------------------------------- session & ui state
  let session = (() => { try { return JSON.parse(sess.getItem('ops:session') || 'null'); } catch { return null; } })();
  const setSession = (s) => { session = s; if (s) sess.setItem('ops:session', JSON.stringify(s)); else sess.removeItem('ops:session'); };
  const today = () => C.D.today();
  const ui = {
    loginRole: null, drawer: false, modal: null, editor: null, sel: null,
    dash: { scope: 'period' },
    nf: { day: '', group: 'time', f: { type: '', prio: '', site: '', emp: '', unread: false, decide: false }, back: false, hl: null, known: null, knownFor: '', loaded: false, asked: false, keep: 90, busy: false },
    rv: { anchor: today(), team: '', site: '', onlyDiff: false, notSent: false, emp: null, sel: [], dec: {}, reasonKey: '', reason: '', reopen: '' },
    ts: { type: null, anchor: today(), from: '', to: '', role: '', etype: '', site: '', client: '', q: '', brush: 'edit', brushWbs: '' },
    wbsView: sess.getItem('ops:wbsView') || 'board', wbsF: { client: '', site: '', status: '' },
    rng: { emp: '', from: '', to: '', code: 'P', wbs: '', size: '', rev: '', note: '' },
    dp: { wbs: '', site: '', size: '', schedule: '', code: '', crew: [], push: true, note: '', files: null, skills: [] }, peopleSkill: '',
    an: { codes: null }, rigDraft: null,
    pobDate: today(), peopleQ: '',
    wa: { job: '', template: 'dispatch', date: today(), alert: '', text: '', dirty: false },
    waT: { template: 'status', date: today(), hours: '', reason: '', kind: 'Equipment', details: '', text: '', dirty: false },
    ci: { date: today(), draft: null, forDate: null },
    hist: { anchor: today() },
    eq: { q: '', status: '', tab: 'assets' }, crew: { q: '', status: '', tab: 'leave', year: '' }, hse: { tab: 'overview', q: '', type: '', status: '', sev: '', month: today().slice(0, 7) }, cl: { tab: 'clients', q: '', client: '' }, fin: { tab: 'uninvoiced', sel: [], q: '', status: '' }, pr: { from: '', to: '', run: '' }, tm: { month: today().slice(0, 7) },
    ticket: { file: null, busy: false, status: '', draft: null },
    ai: { busy: false, q: '', answer: '', error: '' },
    io: { kind: 'timesheet', layout: 'matrix', mode: 'merge', file: null, preview: null, year: Number(today().slice(0, 4)) },
    coDraft: null, syncMsg: '', syncTarget: null,
    cloud: { memberships: null, busy: false, members: null, membersLoading: false, error: '' },
    form: {}, // controlled values for cloud / invite inputs so re-renders (e.g. live sync) never wipe typing
  };
  // live layer state (PART A); see the 'live updates' section below
  const Live = { h: null, mode: 'none', key: C.uid('p'), status: 'off', rooms: null, people: [], feed: [], filter: 'mine', open: false, following: null, sharing: false, conflict: null, modalObj: null, askT: null, pending: [], pullT: null, refreshT: null, lastMeta: '', lastShare: '', applying: false };
  const fv = (id, dflt = '') => esc(ui.form[id] ?? dflt);

  const st = () => store.get();
  const co = () => store.co();
  const data = () => store.data();
  const lang = () => st().prefs.lang || 'ar';
  const T = (k, v) => C.t(lang(), k, v);
  const L = (o) => C.L(o, lang());
  const isMgmt = () => session?.role === 'mgmt';
  const level = () => session?.level;
  const dept = () => (isMgmt() ? C.deptOf(session) : null);
  // Write rights follow the department (ERP stage 1): a page is editable when the user's level and department allow the page's main action.
  const PAGE_WRITE = { dashboard: 'job/save', wbs: 'job/save', pob: 'job/save', timesheet: 'ts/set', smart: 'ts/bulk', people: 'emp/save', whatsapp: 'wa/save', io: 'import/apply', equipment: 'eq/save', workshop: 'prep/save', hse: 'cert/save' };
  const can = (type, payload) => !!session && C.canDo(actor(), type, payload);
  const canEdit = () => { if (!isMgmt() || level() === 'viewer') return false; const pg = route().page; return !C.pageReadOnly(dept(), pg) && (!PAGE_WRITE[pg] || can(PAGE_WRITE[pg])); };
  const isAdmin = () => isMgmt() && level() === 'admin';
  const me = () => (session?.role === 'tech' ? C.empById(data(), session.empId) : null);
  const actor = () => (isMgmt() ? { role: 'mgmt', level: level(), name: session.name, dept: C.deptOf(session), empId: session.empId || null } : session?.role === 'tech' ? { role: 'tech', empId: session.empId, name: me()?.empNo } : null);
  const currency = () => co().currency || 'SAR';
  const pct = (x) => (x === null || x === undefined || Number.isNaN(x) ? '—' : `${(x * 100).toFixed(1)}%`);
  const n1 = (x) => (x === null || x === undefined ? '—' : (Math.round(x * 100) / 100).toLocaleString('en-US'));
  const money = (x) => `${Math.round(x || 0).toLocaleString('en-US')} ${currency()}`;
  const fmtDate = (d) => { if (!d) return '—'; try { return new Intl.DateTimeFormat(lang() === 'ar' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(C.D.parse(d)); } catch { return d; } };
  const dowShort = (d) => new Intl.DateTimeFormat(lang() === 'ar' ? 'ar-SA-u-ca-gregory' : 'en-GB', { weekday: 'short', timeZone: 'UTC' }).format(C.D.parse(d));
  const siteName = (id) => L(C.siteOf(co(), id)?.name) || id || '—';
  const empName = (e) => (e ? L(e.name) : '—');
  const codeT = (c) => T(`code.${c}`);
  const grpT = (g) => { const k = `grp.${g}`; const v = T(k); return v === k ? g : v; };

  function act(type, payload) {
    try {
      const r = store.dispatch({ type, payload }, actor());
      if (!r.ok && r.error === 'blocked-asset') toast(T('ws.blocked', { why: (r.issues || []).map(issueText).join(' · ') }), 'bad');
      else if (!r.ok && r.error === 'duplicate') toast(`⚠ ${T('ws.dup')}`, 'bad');
      else if (!r.ok && type.startsWith('hsr/') && ['open-actions', 'field', 'invalid'].includes(r.error)) toast(`⚠ ${T({ 'open-actions': 'hsx.err.openActions', field: 'hsx.err.field', invalid: 'hsx.err.invalid' }[r.error])}`, 'bad');
      else if (!r.ok) toast(r.error === 'locked' ? T('ci.locked') : r.error === 'window' ? T('ci.window', { n: co().techWindowDays }) : r.error === 'forbidden' ? T('ci.forbidden') : `⚠ ${r.error}`, 'bad');
      else if (type !== 'prefs/set') queueSync();
      return r;
    } catch (e) {
      toast(/quota/i.test(String(e)) ? 'Storage full — export a snapshot and archive old periods.' : `⚠ ${e.message || e}`, 'bad');
      return { ok: false };
    }
  }

  // ---------------------------------------------------------------- toasts, clipboard, downloads
  function toast(msg, kind = '') {
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.textContent = msg;
    $('#toasts').append(el);
    setTimeout(() => el.remove(), kind === 'bad' ? 6000 : 3000);
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); } catch {
      const ta = document.createElement('textarea'); ta.value = text; document.body.append(ta); ta.select();
      try { document.execCommand('copy'); } catch { /* ignore */ } ta.remove();
    }
    toast(T('ui.copied'));
  }
  function download(name, content, type) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const a = document.createElement('a'); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }
  const slug = () => (C.L(co().name, 'en') || 'company').replace(/[^\w]+/g, '_').replace(/^_|_$/g, '');

  // ---------------------------------------------------------------- brand chrome (§2.2 universal propagation)
  const logoSrc = () => C.Brand.logoSrc(co(), lang());
  const monoSrc = () => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(C.Brand.monogram(C.L(co().name, 'en') || L(co().name), co().colors.primary))}`;
  const logo = (alt = true) => `<span class="logo-plate"><img data-brand="logo" src="${esc(logoSrc())}" alt="${alt ? esc(L(co().name)) : ''}"></span>`;
  const brandName = (tag = 'strong') => `<${tag} data-brand="name">${esc(L(co().name))}</${tag}>`;
  const altName = () => C.L(co().name, lang() === 'ar' ? 'en' : 'ar');
  document.addEventListener('error', (e) => { const t = e.target; if (t?.matches?.('img[data-brand=logo], #co-logo-preview') && !t.src.startsWith('data:image/svg')) t.src = monoSrc(); }, true);

  function applyChrome() {
    const h = document.documentElement;
    const l = lang();
    h.lang = l; h.dir = l === 'ar' ? 'rtl' : 'ltr';
    h.dataset.theme = st().prefs.theme || 'light';
    for (const [k, v] of Object.entries(C.Brand.vars(co(), h.dataset.theme))) h.style.setProperty(k, v);
    document.title = `${L(co().name)} · ${T('app.title')}`;
    $('meta[name=theme-color]').setAttribute('content', co().colors.primary);
    $('#favicon').setAttribute('href', logoSrc());
  }

  // ---------------------------------------------------------------- routing
  const MGMT = [['dashboard', '📊'], ['smart', '✨'], ['notif', '🔔'], ['wbs', '🗂'], ['pob', '👷'], ['timesheet', '🗓'], ['approvals', '📝'], ['summary', '🧾'], ['analytics', '📈'], ['people', '👥'], ['crew', '🪪'], ['clients', '🤝'], ['finance', '💰'], ['payroll', '💵'], ['whatsapp', '💬'], ['io', '⇅'], ['equipment', '🧰'], ['workshop', '🛠'], ['hse', '🦺'], ['settings', '⚙']];
  const TECH = [['home'], ['job'], ['days'], ['leave'], ['certs'], ['help'], ['pay']]; // technician app pages (field.js)
  const myPages = () => MGMT.filter(([p]) => C.pageAllowed(dept(), p));
  const homePage = () => (myPages().find(([p]) => p !== 'notif') || myPages()[0])[0];
  const route = () => { const m = /^#\/(m|t)\/([\w-]+)/.exec(location.hash); return m ? { area: m[1], page: m[2] } : { area: '', page: '' }; };
  function guard() {
    if (!session) return true;
    const r = route();
    if (isMgmt() && (r.area !== 'm' || !(myPages().some(([p]) => p === r.page) || (['invite', 'qr'].includes(r.page) && isAdmin())))) { location.replace(`#/m/${homePage()}`); return false; }
    if (session.role === 'tech' && (r.area !== 't' || !TECH.some(([p]) => p === r.page))) { location.replace('#/t/home'); return false; }
    return true;
  }
  window.addEventListener('hashchange', () => { ui.drawer = false; ui.editor = null; ui.sel = null; if (route().page === 'notif') { ui.nf.back = false; ui.nf.hl = null; nfLoad(ui.nf.day || today()); } render(); });

  // ---------------------------------------------------------------- render loop
  function capture() {
    const a = document.activeElement;
    const mw = $('.matrix-wrap'), bd = $('.board');
    return {
      id: a && a.id && a !== document.body ? a.id : null,
      sel: a && 'selectionStart' in a ? (() => { try { return [a.selectionStart, a.selectionEnd]; } catch { return null; } })() : null,
      mx: mw ? [mw.scrollLeft, mw.scrollTop] : null, bd: bd ? bd.scrollLeft : null, y: window.scrollY,
    };
  }
  const viewKey = () => `${session ? session.role : '-'}|${location.hash}`;
  let lastView = null;
  function restore(c) {
    const changed = lastView !== viewKey();
    lastView = viewKey();
    if (changed) { window.scrollTo(0, 0); return; }
    if (c.id) { const el = document.getElementById(c.id); if (el) { el.focus({ preventScroll: true }); if (c.sel && 'setSelectionRange' in el) try { el.setSelectionRange(...c.sel); } catch { /* ignore */ } } }
    const mw = $('.matrix-wrap'); if (mw && c.mx) [mw.scrollLeft, mw.scrollTop] = c.mx;
    const bd = $('.board'); if (bd && c.bd !== null) bd.scrollLeft = c.bd;
    if (c.y) window.scrollTo(0, c.y);
  }
  let rendering = false;
  function render() {
    if (rendering) return;
    rendering = true;
    try {
      if (session?.role === 'tech' && !me()) setSession(null);
      if (session && Cloud.cfg() && !session.cloud) setSession(null); // cloud devices sign in with server accounts only
      applyChrome();
      if (!guard()) return;
      const c = capture();
      $('#app').innerHTML = session ? shell() : viewRole();
      renderModal();
      renderEditor();
      restore(c);
      nfHighlight();
    } finally { rendering = false; }
    liveStart(); liveTrack(); liveShare();
    nfCheck();
  }
  store.subscribe(() => render());

  // ---------------------------------------------------------------- role / login screen
  function viewCloudLogin() {
    const c = co(), cl = Cloud.cfg(), a = Cloud.auth(), u = ui.cloud;
    const host = (() => { try { return new URL(cl.url).host; } catch { return cl.url; } })();
    return `<div class="role-screen"><div class="role-wrap">
      <div class="row" style="justify-content:flex-end"><button class="btn ghost" data-action="toggle-lang">${T('ui.lang')}</button><button class="btn ghost icon" data-action="toggle-theme" aria-label="${T('ui.theme')}">${st().prefs.theme === 'dark' ? '☀' : '🌙'}</button></div>
      <div class="role-brand" data-slot="role">${logo()}<div><h1 data-brand="name">${esc(L(c.name))}</h1><div class="muted" data-brand="tagline">${esc(L(c.tagline))}</div><div class="small muted">${T('app.sub')}</div></div></div>
      ${u.np ? `<form class="login-box stack" data-form="newpin" data-testid="cloud-newpw" autocomplete="off"><h2>🔑 ${T('pin.newTitle')}</h2><p class="small muted">${T('pin.newHelp')}</p>
        <label class="field"><span>${T('pin.new')}</span><input id="np-1" type="password" minlength="6" maxlength="64" autocomplete="new-password"></label>
        <label class="field"><span>${T('pin.again')}</span><input id="np-2" type="password" minlength="6" maxlength="64" autocomplete="new-password"></label>
        ${u.np.err ? `<p class="badge bad" role="alert">${T(u.np.err)}</p>` : ''}
        <button class="btn primary big-cta" type="submit" data-action="cloud-np-save" ${u.busy ? 'disabled' : ''}>${T('pin.save')}</button></form>` : ''}
      <div class="login-box stack" data-testid="cloud-login" ${u.np ? 'hidden' : ''}>
        <div class="row"><h2 class="grow">☁ ${T('cloud.title')}</h2><span class="badge info mono">${esc(host)}</span></div>
        ${u.memberships && u.memberships.length > 1 ? `<label class="field"><span>${T('cloud.pick')}</span><select id="cloud-company">${u.memberships.map((m) => opt(m.company_id, `${C.L(m.company_name || { en: m.company_id }, lang())} · ${m.role}`)).join('')}</select></label>
          <button class="btn primary big-cta" data-action="cloud-pick">${T('role.enter')}</button>` : `<form class="grid2" data-form="login" autocomplete="on">
          <label class="field"><span>${T(cl.pinJoin ? 'cloud.idOrEmail' : 'cloud.email')}</span><input id="cloud-email" dir="ltr" autocomplete="username" autocapitalize="none" spellcheck="false" value="${fv('cloud-email', a?.user?.email?.endsWith('@ops-pin.example.com') ? '' : a?.user?.email || '')}"></label>
          <label class="field"><span>${T('cloud.password')}</span><input id="cloud-password" type="password" autocomplete="current-password" value="${fv('cloud-password')}"></label>
          <div class="span-all"><button class="btn primary big-cta" type="submit" data-action="cloud-login" ${u.busy ? 'disabled' : ''}>${u.busy ? T('cloud.loading') : T('cloud.signin')}</button></div></form>
          ${a?.refresh_token ? `<button class="btn" data-action="cloud-resume" ${u.busy ? 'disabled' : ''}>↻ ${T('cloud.continueAs', { email: esc(a.user?.email || '') })}</button>` : ''}`}
        ${u.error ? `<div class="lock-banner" role="alert">⚠ ${esc(u.error)}</div>` : ''}
        ${cl.pinJoin ? `<button class="btn big-cta" data-action="pick-role" data-role="tech" data-testid="cloud-pin">👷 ${T('cloud.pinSignin')}</button>` : ''}
        <p class="small muted">🔐 ${T('cloud.notice')}</p>
        <div><button class="btn ghost sm" data-action="cloud-disconnect">⏏ ${T('cloud.disconnect')}</button></div>
      </div>
    </div></div>`;
  }
  function viewRole() {
    if (Cloud.cfg()) return Cloud.cfg().pinJoin && (ui.loginRole === 'tech' || (ui.loginRole !== 'mgmt' && !Cloud.auth()?.refresh_token)) ? fieldLogin() : viewCloudLogin();
    if (ui.loginRole === 'tech' || location.hash === '#/field') return fieldLogin();
    const c = co();
    return `<div class="role-screen"><div class="role-wrap">
      <div class="row" style="justify-content:flex-end">
        <button class="btn ghost" data-action="toggle-lang">${T('ui.lang')}</button>
        <button class="btn ghost icon" data-action="toggle-theme" aria-label="${T('ui.theme')}">${st().prefs.theme === 'dark' ? '☀' : '🌙'}</button>
      </div>
      <div class="role-brand" data-slot="role">${logo()}<div><h1 data-brand="name">${esc(L(c.name))}</h1><div class="muted" data-brand="tagline">${esc(L(c.tagline))}</div><div class="small muted">${T('app.sub')}</div></div></div>
      <h2>${T('role.pick')}</h2>
      <div class="role-cards">
        <button class="role-card" data-testid="role-mgmt" data-action="pick-role" data-role="mgmt" aria-pressed="${ui.loginRole === 'mgmt'}"><span class="big">🧭</span><strong>${T('role.mgmt')} · نسخة الإدارة</strong><span class="muted small">${T('role.mgmt.sub')}</span></button>
        <button class="role-card" data-testid="role-tech" data-action="pick-role" data-role="tech" aria-pressed="${ui.loginRole === 'tech'}"><span class="big">👷</span><strong>${T('role.tech')} · نسخة الفنيين</strong><span class="muted small">${T('role.tech.sub')}</span></button>
      </div>
      ${ui.loginRole === 'mgmt' && ui.newPin ? newPinForm() : ''}
      ${ui.loginRole === 'mgmt' && !ui.newPin ? `<form class="login-box grid3" data-form="login" autocomplete="on" data-testid="office-login">
        <label class="field"><span>${T('login.id')}</span><input id="login-id" dir="ltr" autocomplete="username" autocapitalize="characters" spellcheck="false" value="${fv('login-id')}"></label>
        <label class="field"><span>${T('login.pass')}</span><input id="login-pass" type="password" autocomplete="current-password"></label>
        <div class="field"><span>&nbsp;</span><button class="btn primary" type="submit" data-action="login-mgmt" data-testid="login-mgmt">${T('role.enter')}</button></div>
      </form>` : ''}
      <p class="muted small">🔐 ${T('role.demo')}</p>
      <details class="login-box"><summary>☁ ${T('cloud.connect')}</summary>
        <div class="grid2" style="margin-top:12px"><label class="field"><span>${T('cloud.url')}</span><input id="cloud-url" class="mono" placeholder="https://xxxx.supabase.co" value="${fv('cloud-url')}"></label>
        <label class="field"><span>${T('cloud.anon')}</span><input id="cloud-key" class="mono" value="${fv('cloud-key')}"></label>
        <div class="span-all"><button class="btn primary" data-action="cloud-connect">☁ ${T('cloud.connect')}</button></div></div></details>
    </div></div>`;
  }

  // ---------------------------------------------------------------- shell
  function syncPill() {
    const d = data();
    const n = d.outbox.length;
    const on = d.settings.sync.enabled && d.settings.sync.url;
    const label = !navigator.onLine ? `📴 ${T('sync.offline')}${n ? ` · ${n}` : ''}` : !on ? `💾 ${T('sync.local')}${n ? ` · ${n}` : ''}` : n ? `⏳ ${T('sync.queue', { n })}` : `☁ ${T('sync.ok')}${session?.cloud ? ` · ${esc(session.email)}` : ''}`;
    return `<span class="badge ${!on ? '' : n ? 'warn sync-pill queued' : 'good'} sync-pill hide-sm" title="${esc(ui.syncMsg || label)}">${label}</span>`;
  }
  function pageTitle() {
    const r = route();
    return T(`nav.${r.page}`);
  }
  function shell() {
    if (!isMgmt()) return fieldShell();
    const r = route();
    const mg = isMgmt();
    const pages = mg ? myPages() : TECH;
    const roleLabel = mg ? `${dept() === 'mgmt' ? T('role.mgmt') : T(`dept.${dept()}`)}${session.name && session.name !== T(`dept.${dept()}`) ? ` · ${esc(session.name)}` : ''}` : `${T('role.tech')} · ${esc(me()?.empNo)}`;
    const view = mg ? mgmtPage(r.page) : techPage(r.page);
    const nfN = mg ? nfUnread().length : 0;
    const link = ([p, ico]) => `<a class="nav-link" href="#/${mg ? 'm' : 't'}/${p}" ${r.page === p ? 'aria-current="page"' : ''}><span aria-hidden="true">${ico}</span> ${T(`nav.${p}`)}${p === 'notif' && nfN ? ` <span class="badge bad nav-n" data-testid="nav-notif-n">${nfN > 99 ? '99+' : nfN}</span>` : ''}</a>`;
    const bottom = mg ? (dept() === 'mgmt' ? ['dashboard', 'wbs', 'timesheet', 'whatsapp'].map((n) => MGMT.find(([p]) => p === n)) : pages.slice(0, 4)) : TECH;
    const navS = (p) => { const k = `nav.s.${p}`, v = T(k); return v === k ? T(`nav.${p}`) : v; };
    return `<div class="app ${ui.drawer ? 'drawer-open' : ''}" data-view="${mg ? 'mgmt' : 'tech'}">
      <header class="topbar" data-slot="topbar">
        ${mg ? `<button class="btn ghost icon menu-btn" data-action="drawer" aria-label="Menu">☰</button>` : ''}
        <div class="brand">${logo()}<div class="grow">${brandName()}<div class="tagline" data-brand="tagline">${esc(L(co().tagline))}</div></div></div>
        <span class="badge role-badge hide-sm">${roleLabel}</span>
        ${liveButton()}
        ${syncPill()}
        ${mg && C.pageAllowed(dept(), 'notif') ? (() => { const n = nfUnread().length; return `<a class="btn ghost icon bell" href="#/m/notif" data-testid="alert-bell" title="${esc(T('nf.count', { n }))}" aria-label="${esc(T('nf.count', { n }))}">🔔${n ? `<span class="bell-n" data-testid="bell-n">${n > 99 ? '99+' : n}</span>` : ''}</a>`; })() : ''}
        <button class="btn ghost icon hide-sm" data-action="share-summary" title="${T('ui.share')}" aria-label="${T('ui.share')}">⤴</button>
        <button class="btn ghost icon hide-sm" data-action="print" title="${T('ui.print')}" aria-label="${T('ui.print')}">🖨</button>
        <button class="btn ghost icon" data-action="pdf" data-testid="pdf-top" title="${T('pdf.title')}" aria-label="${T('pdf.title')}">📄</button>
        <button class="btn ghost" data-action="toggle-lang" aria-label="language"><span class="hide-sm">${T('ui.lang')}</span><span class="show-sm">${lang() === 'ar' ? 'EN' : 'ع'}</span></button>
        <button class="btn ghost icon" data-action="toggle-theme" aria-label="${T('ui.theme')}">${st().prefs.theme === 'dark' ? '☀' : '🌙'}</button>
        <button class="btn ghost icon" data-action="logout" title="${T('role.switch')}" aria-label="${T('role.switch')}">⎋</button>
      </header>
      ${mg ? `<aside class="sidebar" aria-label="navigation"><div class="side-brand" data-slot="sidebar">${logo()}<div>${brandName()}<div class="small muted" data-brand="tagline">${esc(L(co().tagline))}</div></div></div>
        <nav>${pages.map(link).join('')}</nav>
        <div class="side-foot"><div><b>${esc(session.name)}</b> · ${esc(['admin', 'supervisor', 'viewer'].includes(level()) ? T(`lvl.${level()}`) : level())}</div>${dept() !== 'mgmt' ? `<div class="badge info" data-testid="dept-badge">${T('dept.only', { dept: T(`dept.${dept()}`) })}</div>` : ''}${level() === 'viewer' ? `<div class="badge warn">${T('ui.readonly')}</div>` : ''}</div></aside>
        <div class="drawer-scrim" data-action="drawer"></div>` : ''}
      ${livePanel()}
      ${mg && ui.nf.back && r.page !== 'notif' ? `<button class="nf-back no-print" data-action="nf-back" data-testid="nf-back">${lang() === 'ar' ? '→' : '←'} 🔔 ${T('nf.back')}</button>` : ''}
      <main id="main">
        ${liveBanner()}
        <div class="print-header" data-slot="print-header">${logo()}<div class="grow">${brandName()} <span data-brand="name-alt">· ${esc(altName())}</span>
          <div><b>${esc(pageTitle())}</b>${printPeriod()}</div><div class="small">${T('ui.generated', { at: new Date().toLocaleString(lang() === 'ar' ? 'ar-SA-u-nu-latn' : 'en-GB'), by: esc(mg ? session.name : me()?.empNo) })}</div></div></div>
        ${view}
        <div class="print-footer" data-slot="print-footer">${logo(false)}${brandName('span')}<span>· ${T('ui.page')}</span><span class="grow"></span><span>${esc(today())}</span></div>
      </main>
      <nav class="bottom-nav" aria-label="navigation">${bottom.map(([p, ico]) => `<a href="#/${mg ? 'm' : 't'}/${p}" ${r.page === p ? 'aria-current="page"' : ''}><span class="ico" aria-hidden="true">${ico}</span><span class="lbl">${mg ? navS(p) : T(`nav.${p}`)}</span></a>`).join('')}
        ${mg ? `<button data-action="drawer" aria-label="Menu"><span class="ico" aria-hidden="true">☰</span><span class="lbl">${T('nav.s.more')}</span></button>` : ''}</nav>
    </div>`;
  }
  function printPeriod() {
    const r = route();
    if (['timesheet', 'summary'].includes(r.page)) { const p = tsPeriod(); return ` · ${T('ui.period')}: ${esc(p.from)} → ${esc(p.to)}`; }
    if (r.page === 'history') { const p = histPeriod(); return ` · ${esc(p.from)} → ${esc(p.to)}`; }
    return ` · ${esc(today())}`;
  }
  const pageHead = (title, sub, tools = '') => `<div class="page-head"><div><h1>${title}</h1>${sub ? `<p>${sub}</p>` : ''}</div>${tools ? `<div class="toolbar no-print">${tools}</div>` : ''}</div>`;
  const opt = (v, label, cur) => `<option value="${esc(v)}" ${String(v) === String(cur ?? '') ? 'selected' : ''}>${esc(label)}</option>`;
  const chip = (e) => (e ? `<span class="chip code-${esc(e.c)}${e.b?.length ? ' has-allow' : ''}">${esc(C.companyCode(co(), e))}${e.cty ? `<span class="cty">${e.cty === 'OUT' ? '✈' : '🏠'}</span>` : ''}</span>` : '');
  const allowLabel = (b) => `${esc(b.symbol)} · ${esc(L(b.name))}`;
  const codePreview = (e) => `<div class="code-preview" aria-live="polite">${T('ci.code')}: <b data-testid="code-preview">${e?.c ? esc(C.companyCode(co(), e)) : '—'}</b></div>`;
  const dots = () => '';
  const kpi = (key, label, value, hint = '') => `<div class="kpi" data-kpi="${key}"><div class="kpi-label">${label}</div><div class="kpi-value">${value}</div>${hint ? `<div class="kpi-hint">${hint}</div>` : ''}</div>`;
  const bars = (rows, fmt = (x) => n1(x)) => {
    if (!rows.length) return `<div class="empty">${T('empty.none')}</div>`;
    const max = Math.max(...rows.map((r) => r.value), 1);
    return `<div class="bars">${rows.map((r) => `<div class="bar-row" title="${esc(r.label)}: ${esc(fmt(r.value))}"><span class="lbl">${esc(r.label)}</span><span class="bar-track"><span class="bar-fill" style="width:${(r.value / max) * 100}%"></span></span><span class="val">${esc(fmt(r.value))}</span></div>`).join('')}</div>
      <details class="tbl"><summary>${T('ui.table')}</summary><div class="table-wrap"><table><tbody>${rows.map((r) => `<tr><td>${esc(r.label)}</td><td class="num">${esc(fmt(r.value))}</td></tr>`).join('')}</tbody></table></div></details>`;
  };

  // QR codes for the invitation sheet: qrcode-generator (MIT, Kazuhiko Arase), inlined by ops/build.mjs
  const qrcode = /*@QRCODE*/;

  // ================================================================= MANAGEMENT PAGES
  function mgmtPage(p) {
    return ({ dashboard: viewDashboard, smart: viewSmart, wbs: viewWbs, pob: viewPob, timesheet: viewTimesheet, summary: viewSummary, analytics: viewAnalytics, people: viewPeople, crew: viewCrew, clients: viewClients, finance: viewFinance, payroll: viewPayroll, whatsapp: viewWaMgmt, io: viewIO, settings: viewSettings, equipment: viewEquipment, workshop: viewWorkshop, hse: viewHse, approvals: viewApprovals, notif: viewNotif, invite: viewInvite, qr: viewCompanyQr }[p] || viewDashboard)();
  }


  // ---------------- daily alerts (technician events, by day; see C.alertOf / C.alertSees and ops-sync kind 'alerts')
  const NF_ICON = { start: '▶', progress: '📈', delay: '⏳', safety: '🦺', help: '🙋', finish: '■', timesheet: '🗓', leave: '🌴', cert: '🪪' };
  const nfUser = () => String(session?.email || session?.userId || session?.name || '-');
  const nfTrusted = () => !!session?.cloud; // in the cloud the server already chose the alerts this account receives
  const nfPrefs = () => ({ off: [], sound: false, toast: true, ...((st().prefs.notif || {})[nfUser()] || {}) });
  const nfOn = (a) => !nfPrefs().off.includes(a.type);
  const nfDay = (day) => (isMgmt() ? C.alertsOfDay(data(), day, actor(), nfUser(), { trusted: nfTrusted() }).filter(nfOn) : []);
  function nfUnread() {
    if (!isMgmt() || !C.pageAllowed(dept(), 'notif')) return [];
    const stt = data().alertSt?.[nfUser()] || {}, since = C.D.add(today(), -6);
    return (data().alerts || []).filter((a) => a && a.day >= since && !stt[a.id] && nfOn(a) && (nfTrusted() || C.alertSeesActor(actor(), a, data())));
  }
  const nfEmp = (a) => { const e = C.empById(data(), a.emp); return e ? `${empName(e)}${e.empNo ? ` (${e.empNo})` : ''}` : a.by || a.emp; };
  const nfTime = (at) => { const d = new Date(at); return Number.isNaN(d.getTime()) ? '' : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  function nfText(a) {
    const s = a.sum || {}, note = s.note ? ` · “${s.note}”` : '';
    switch (a.type) {
      case 'start': case 'finish': return `${T(`fu.k.${a.type}`)}${note}`;
      case 'progress': return [s.phase ? T(`fu.ph.${s.phase}`) : '', Number.isInteger(s.joints) ? T('fu.joints', { n: s.joints }) : '', s.photo ? '📷' : ''].filter(Boolean).join(' · ') + note;
      case 'delay': return `${T(`fu.dr.${s.reason}`)} · ${T('fu.min', { h: Math.floor((s.minutes || 0) / 60), m: (s.minutes || 0) % 60 })}${note}`;
      case 'safety': return `${T(`fu.ht.${s.hse}`)}${s.photo ? ' 📷' : ''}${note}`;
      case 'help': return `${T(`fu.need.${s.need}`)} — ${T(`fu.it.${s.item}`)}${note}`;
      case 'timesheet': return s.act === 'period' ? T('nf.per.act', { from: s.from, to: s.to }) : `${T('nf.day.act', { date: s.date, code: s.c || '—' })}${note}`;
      case 'leave': return `${T('nf.leave.act', { type: lvType(s.leave), from: s.from, to: s.to })}${note}`;
      case 'cert': return T('nf.cert.act', { kind: s.cert || '' });
      default: return '';
    }
  }
  function nfFiltered(list) {
    const f = ui.nf.f;
    return list.filter((a) => (!f.type || a.type === f.type) && (!f.prio || a.prio === f.prio) && (!f.site || a.site === f.site) && (!f.emp || a.emp === f.emp) && (!f.unread || a.state === 'new') && (!f.decide || (a.decide && a.state !== 'handled')));
  }
  const nfItem = (a) => `<li class="nf-item prio-${esc(a.prio)} t-${esc(a.type)} st-${esc(a.state)}" data-testid="nf-item" data-id="${esc(a.id)}" data-type="${esc(a.type)}" data-prio="${esc(a.prio)}" data-state="${esc(a.state)}">
      <span class="nf-ico" aria-hidden="true">${NF_ICON[a.type] || '•'}</span>
      <div class="nf-body"><div class="nf-top"><b>${esc(T(`nf.t.${a.type}`))}</b>${a.prio !== 'normal' ? ` <span class="badge ${a.prio === 'high' ? 'bad' : 'warn'}">${esc(T(`nf.p.${a.prio}`))}</span>` : ''}${a.decide && a.state !== 'handled' ? ` <span class="badge info">${esc(T('nf.c.decide'))}</span>` : ''}${a.state === 'new' ? ' <span class="nf-dot" aria-label="' + esc(T('nf.s.new')) + '"></span>' : ''} · <span class="nf-who">${esc(nfEmp(a))}</span></div>
        <div class="nf-sum">${esc(nfText(a))}</div>
        <div class="small muted"><bdi dir="ltr" class="mono">${esc(nfTime(a.at))}</bdi>${a.wbs ? ` · <span class="mono">${esc(a.wbs)}</span>` : ''}${a.site ? ` · ${esc(siteName(a.site))}` : ''} · <span class="nf-state">${esc(T(`nf.s.${a.state}`))}</span></div></div>
      <div class="nf-act no-print"><button class="btn sm primary" data-action="nf-open" data-id="${esc(a.id)}" data-testid="nf-open">${T('nf.open')}</button>${a.state !== 'handled' ? `<button class="btn sm" data-action="nf-handled" data-id="${esc(a.id)}" data-testid="nf-handled">✓ ${T('nf.markHandled')}</button>` : `<span class="badge good">✓ ${T('nf.handled')}</span>`}</div></li>`;
  function viewNotif() {
    const day = ui.nf.day || today();
    if (!ui.nf.day) ui.nf.day = day;
    const all = nfDay(day), list = nfFiltered(all), k = C.alertCounts(all), f = ui.nf.f;
    const groupKey = { job: (a) => (a.wbs || a.site ? `${a.wbs || ''}${a.site ? ` · ${siteName(a.site)}` : ''}` : T('nf.noJob')), type: (a) => T(`nf.t.${a.type}`), emp: (a) => nfEmp(a) }[ui.nf.group];
    let body;
    if (!all.length) body = `<p class="empty" data-testid="nf-empty">${T('nf.none')}</p>`;
    else if (!list.length) body = `<p class="empty" data-testid="nf-empty">${T('nf.noneF')}</p>`;
    else if (!groupKey) body = `<ul class="nf-list" data-testid="nf-list">${list.map(nfItem).join('')}</ul>`;
    else {
      const groups = new Map();
      for (const a of list) { const g = groupKey(a); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(a); }
      body = [...groups].map(([g, xs]) => `<section class="nf-group" data-testid="nf-group"><h3>${esc(g)} <span class="badge">${xs.length}</span></h3><ul class="nf-list">${xs.map(nfItem).join('')}</ul></section>`).join('');
    }
    const sites = [...new Set(all.map((a) => a.site).filter(Boolean))], emps = [...new Set(all.map((a) => a.emp))];
    const kp = (key, label, n, tone = '') => `<button class="kpi nf-kpi ${tone} ${(key === 'decide' ? f.decide : key === 'unread' ? f.unread : key ? f.type === key : !f.type && !f.decide && !f.unread) ? 'on' : ''}" data-action="nf-quick" data-v="${key}" data-testid="nf-k-${key || 'total'}"><div class="kpi-label">${label}</div><div class="kpi-value">${n}</div></button>`;
    const pr = nfPrefs(), smartN = C.pageAllowed(dept(), 'smart') ? myAlerts().length : 0;
    return `${pageHead(`🔔 ${T('nf.title')}`, T('nf.sub'), `<button class="btn" data-action="nf-csv" data-testid="nf-csv">⬇ ${T('nf.csv')}</button><button class="btn" data-action="pdf" data-testid="nf-pdf">📄 ${T('nf.pdf')}</button><button class="btn primary" data-action="nf-read-all" data-testid="nf-read-all" ${k.unread ? '' : 'disabled'}>✓ ${T('nf.readAll')}</button>`)}
      <section class="card nf-day no-print" data-testid="nf-daybar"><div class="row wrap" style="gap:8px;align-items:center">
        <button class="btn" data-action="nf-day" data-d="-1" aria-label="${T('nf.prev')}" data-testid="nf-prev">${lang() === 'ar' ? '→' : '←'}</button>
        <input type="date" id="nf-date" data-nf-day value="${esc(day)}" max="${esc(today())}" min="${esc(C.D.add(today(), -ui.nf.keep))}" aria-label="${T('nf.day')}" data-testid="nf-date">
        <button class="btn" data-action="nf-day" data-d="1" aria-label="${T('nf.next')}" data-testid="nf-next" ${day >= today() ? 'disabled' : ''}>${lang() === 'ar' ? '←' : '→'}</button>
        <button class="btn ${day === today() ? 'primary' : ''}" data-action="nf-day" data-v="today" data-testid="nf-today">${T('nf.today')}</button>
        <button class="btn ${day === C.D.add(today(), -1) ? 'primary' : ''}" data-action="nf-day" data-v="yesterday" data-testid="nf-yesterday">${T('nf.yesterday')}</button>
        <b class="grow" data-testid="nf-day-label">${esc(fmtDate(day))}</b>${ui.nf.busy ? `<span class="small muted">${T('nf.loading')}</span>` : ''}
        ${smartN ? `<a class="btn ghost sm" href="#/m/smart">✨ ${T('nav.smart')} · ${smartN}</a>` : ''}</div></section>
      <section class="kpis nf-kpis" data-testid="nf-summary">${kp('', T('nf.total'), k.total)}${kp('progress', T('nf.c.progress'), k.progress)}${kp('delay', T('nf.c.delay'), k.delay, k.delay ? 'warn' : '')}${kp('safety', T('nf.c.safety'), k.safety, k.safety ? 'bad' : '')}${kp('decide', T('nf.c.decide'), k.decide, k.decide ? 'info' : '')}${kp('unread', T('nf.c.unread'), k.unread)}</section>
      <section class="card stack no-print" data-testid="nf-filters"><div class="row wrap" style="gap:8px;align-items:end">
        <label>${T('nf.f.type')}<select data-nf="type" data-testid="nf-f-type">${opt('', T('nf.all'), f.type)}${C.ALERT_TYPES.filter((x) => !pr.off.includes(x)).map((x) => opt(x, T(`nf.t.${x}`), f.type)).join('')}</select></label>
        <label>${T('nf.f.prio')}<select data-nf="prio" data-testid="nf-f-prio">${opt('', T('nf.all'), f.prio)}${C.ALERT_PRIOS.map((x) => opt(x, T(`nf.p.${x}`), f.prio)).join('')}</select></label>
        <label>${T('nf.f.site')}<select data-nf="site" data-testid="nf-f-site">${opt('', T('nf.all'), f.site)}${sites.map((x) => opt(x, siteName(x), f.site)).join('')}</select></label>
        <label>${T('nf.f.emp')}<select data-nf="emp" data-testid="nf-f-emp">${opt('', T('nf.all'), f.emp)}${emps.map((x) => opt(x, nfEmp({ emp: x }), f.emp)).join('')}</select></label>
        <label class="check"><input type="checkbox" data-nf="unread" ${f.unread ? 'checked' : ''} data-testid="nf-f-unread"> ${T('nf.f.unread')}</label>
        <label class="check"><input type="checkbox" data-nf="decide" ${f.decide ? 'checked' : ''} data-testid="nf-f-decide"> ${T('nf.f.decide')}</label></div>
        <div class="seg" role="group" aria-label="group">${['time', 'job', 'type', 'emp'].map((g) => `<button class="btn sm ${ui.nf.group === g ? 'primary' : ''}" data-action="nf-group" data-v="${g}" aria-pressed="${ui.nf.group === g}" data-testid="nf-g-${g}">${T(`nf.g.${g}`)}</button>`).join('')}</div></section>
      <section class="card" data-testid="nf-body">${body}</section>
      <details class="card no-print" data-testid="nf-settings"><summary>⚙ ${T('nf.settings')}</summary><div class="stack" style="margin-top:8px">
        <b>${T('nf.recv')}</b><div class="row wrap" style="gap:10px">${C.ALERT_TYPES.map((x) => `<label class="check"><input type="checkbox" data-nf-recv="${x}" ${pr.off.includes(x) ? '' : 'checked'} data-testid="nf-recv-${x}"> ${NF_ICON[x]} ${T(`nf.t.${x}`)}</label>`).join('')}</div>
        <label class="check"><input type="checkbox" data-nf-pref="toast" ${pr.toast ? 'checked' : ''} data-testid="nf-pref-toast"> ${T('nf.toast')}</label>
        <label class="check"><input type="checkbox" data-nf-pref="sound" ${pr.sound ? 'checked' : ''} data-testid="nf-pref-sound"> 🔊 ${T('nf.sound')}</label></div></details>
      <p class="small muted" data-testid="nf-keep">🗄 ${T('nf.keep', { n: ui.nf.keep })}</p>`;
  }
  function nfSetPrefs(patch) {
    const all = C.clone(st().prefs.notif || {});
    all[nfUser()] = { ...nfPrefs(), ...patch };
    store.dispatch({ type: 'prefs/set', payload: { notif: all } });
  }
  /** Mark alerts read / handled: on this device at once, and on the server (cloud) for this account. */
  function nfMark(ids, state) {
    if (!ids.length) return;
    store.dispatch({ type: 'alerts/state', payload: { ids, state, u: nfUser() } });
    if (session?.cloud && Cloud.cfg()) Cloud.fn('ops-sync', { kind: 'alert-state', companyId: co().id, ids, state }).catch(() => { /* kept on this device; the next mark sends it again */ });
  }
  /** Cloud: fetch one day of alerts this account receives (the server checks who may see what). */
  async function nfLoad(day = today(), { show = false } = {}) {
    if (!session?.cloud || !Cloud.cfg() || !isMgmt() || !C.pageAllowed(dept(), 'notif') || !data().settings.sync.enabled) return;
    if (show) { ui.nf.busy = true; render(); }
    try {
      const r = await Cloud.fn('ops-sync', { kind: 'alerts', companyId: co().id, day });
      if (Number.isFinite(r.keepDays)) ui.nf.keep = r.keepDays;
      if (day === today()) ui.nf.loaded = true;
      store.dispatch({ type: 'alerts/merge', payload: { list: r.alerts || [], u: nfUser(), today: today() } });
    } catch { /* offline: the alerts already on this device stay */ }
    if (show) { ui.nf.busy = false; render(); }
  }
  let nfAudio = null;
  function nfBeep(high) {
    try {
      nfAudio ??= new (window.AudioContext || window.webkitAudioContext)();
      const o = nfAudio.createOscillator(), g = nfAudio.createGain();
      o.frequency.value = high ? 880 : 660; g.gain.value = 0.08;
      o.connect(g); g.connect(nfAudio.destination); o.start(); o.stop(nfAudio.currentTime + (high ? 0.45 : 0.2));
    } catch { /* no sound on this device */ }
  }
  /** New alerts since the last look: a short pop-up (and a sound if chosen), never a page reload. */
  function nfCheck() {
    if (!isMgmt() || !C.pageAllowed(dept(), 'notif')) { ui.nf.known = null; return; }
    if (nfTrusted() && !ui.nf.loaded) { if (!ui.nf.asked) { ui.nf.asked = true; nfLoad(today()); } return; } // wait for the first answer from the server
    const list = nfDay(today());
    if (!ui.nf.known || ui.nf.knownFor !== nfUser()) { ui.nf.known = new Set(list.map((a) => a.id)); ui.nf.knownFor = nfUser(); return; }
    const fresh = list.filter((a) => !ui.nf.known.has(a.id) && a.state === 'new');
    for (const a of list) ui.nf.known.add(a.id);
    if (!fresh.length) return;
    const pr = nfPrefs(), high = fresh.some((a) => a.prio === 'high');
    if (pr.toast) {
      if (fresh.length > 3) toast(`🔔 ${T('nf.newMany', { n: fresh.length })}`, high ? 'bad' : '');
      else for (const a of fresh) toast(`${NF_ICON[a.type] || '🔔'} ${T('nf.new', { type: T(`nf.t.${a.type}`), name: nfEmp(a) })}`, a.prio === 'high' ? 'bad' : '');
    }
    if (pr.sound) nfBeep(high);
  }
  /** After opening an alert: mark the record it points to (once it is on screen). */
  function nfHighlight() {
    const h = ui.nf.hl;
    if (!h) return;
    if (Date.now() > h.until) { ui.nf.hl = null; return; }
    const el = document.querySelector(h.sel);
    if (!el) return;
    el.classList.add('nf-hl');
    el.setAttribute('data-nf-hl', '');
    if (!h.done) { h.done = true; setTimeout(() => el.scrollIntoView?.({ block: 'center', behavior: 'smooth' }), 30); }
  }
  /** Open the exact record an alert is about: the job, the technician's timesheet day, the leave request, the certificate. */
  function nfGo(a) {
    const d = data(), l = a.link || {};
    if (a.state === 'new') nfMark([a.id], 'read');
    const go = (page, sel, modal = null) => {
      if (!C.pageAllowed(dept(), page)) return toast(T('nf.noPage'), 'bad');
      ui.nf.back = true; ui.nf.hl = { sel, until: Date.now() + 8000, done: false }; ui.modal = modal;
      if (location.hash !== `#/m/${page}`) location.hash = `#/m/${page}`; else render();
    };
    const missing = () => toast(T('nf.noItem'), 'bad');
    if (l.to === 'job') {
      const j = d.jobs.find((x) => x.id === l.id);
      if (!j) return missing();
      return go('wbs', '#modal-root .modal', { kind: 'job', draft: C.clone(j) });
    }
    if (l.to === 'ts') {
      const e = C.empById(d, l.emp);
      if (!e || !rvSees(e)) return missing();
      Object.assign(ui.rv, { emp: e.id, anchor: l.date || today(), dec: {}, sel: [], reasonKey: '', reason: '', reopen: '' });
      return go('approvals', `tr[data-day="${String(l.date || '').replace(/[^\d-]/g, '')}"]`);
    }
    if (l.to === 'leave') {
      const x = (d.leaves || []).find((y) => y.id === l.id);
      if (!x) return missing();
      ui.crew.tab = 'leave';
      return go('crew', '#modal-root .modal', { kind: 'leave', draft: C.clone(x) });
    }
    if (l.to === 'cert') {
      const x = (d.crewCerts || []).find((y) => y.id === l.id);
      if (!x) return missing();
      ui.crew.tab = 'certs';
      return go('crew', '#modal-root .modal', { kind: 'ccert', draft: C.clone(x) });
    }
    return missing();
  }

  // ---------------- dashboard
  function dashDays() {
    const t = today();
    switch (ui.dash.scope) {
      case 'today': return [t];
      case 'month': return C.period('monthly', t).days;
      case 'prev': return C.period(co().lists.periods.default, C.D.add(C.period(co().lists.periods.default, t).from, -1)).days;
      default: return C.period(co().lists.periods.default, t).days;
    }
  }
  /** Empty-state guide: a new company starts with no clients, sites or allowance codes; shows what is still missing. */
  function setupCard() {
    const L0 = co().lists;
    const steps = [['clients', L0.clients.length], ['sites', L0.sites.length], ['codes', L0.bonusCodes.some((b) => b.code !== 'MOVE') || (L0.combos || []).length]];
    if (steps.every(([, n]) => n)) return '';
    return `<section class="card setup" data-testid="setup-card"><h2>🧭 ${T('setup.title')}</h2><p class="muted">${T('setup.body')}</p>
      <ol>${steps.map(([k, n]) => `<li class="${n ? 'done' : ''}">${n ? '✓' : '○'} ${T(`setup.${k}`)}</li>`).join('')}</ol>
      ${isAdmin() ? `<a class="btn primary" href="#/m/settings" data-testid="setup-open">⚙ ${T('setup.open')}</a>` : `<p class="small muted">${T('setup.askAdmin')}</p>`}</section>`;
  }
  /** Local mode warning: with no cloud link, the office and the technicians' phones each keep their own data. */
  function localOnlyCard() {
    if (!isAdmin() || Cloud.cfg() || (data().settings.sync?.enabled && data().settings.sync?.url)) return '';
    return `<section class="card setup" data-testid="local-only" role="note"><p>📴 ${T('sync.localOnly')}</p><a class="btn primary sm" href="#/m/io" data-testid="local-only-connect">☁ ${T('sync.connect')}</a></section>`;
  }
  const readsCol = (col) => { const r = C.DEPT_DEF[C.deptOf({ dept: dept() })]?.read; return r === '*' || (r || []).includes(col); };
  const FU_ICON = { progress: '📈', delay: '⏳', hse: '🦺', help: '🙋', start: '▶', finish: '■' };
  function fuText(u) {
    const note = u.note ? ` · “${u.note}”` : '';
    if (u.kind === 'start' || u.kind === 'finish') return T(`fu.k.${u.kind}`);
    if (u.kind === 'progress') return [u.phase ? T(`fu.ph.${u.phase}`) : '', Number.isInteger(u.joints) ? T('fu.joints', { n: u.joints }) : ''].filter(Boolean).join(' · ') + note;
    if (u.kind === 'delay') return `${T(`fu.dr.${u.reason}`)} · ${T('fu.min', { h: Math.floor(u.minutes / 60), m: u.minutes % 60 })}${note}`;
    if (u.kind === 'hse') return `${T(`fu.ht.${u.type}`)}${u.hasPhoto ? ' 📷' : ''}`;
    return `${T(`fu.need.${u.need}`)} — ${T(`fu.it.${u.item}`)}`;
  }
  /** Field updates (progress, delay, safety, help) as a list; help requests get a "Done" button for the office. */
  function fuList(ups, withJob = true) {
    return `<ul class="crew-list fu-list">${ups.map((u) => {
      const help = u.kind === 'help', done = u.status === 'Done';
      return `<li data-fu="${esc(u.id)}" data-kind="${esc(u.kind)}"><span>${FU_ICON[u.kind]} ${withJob ? `<span class="mono">${esc(u.wbs || '')}</span> · ` : ''}<b>${esc(T(`fu.k.${u.kind}`))}</b>${u.kind === 'start' || u.kind === 'finish' ? '' : `: ${esc(fuText(u))}`}${u.kind === 'progress' && u.photo ? `<br><img class="fu-photo" src="${esc(u.photo)}" alt="${esc(T('fu.photo'))}" loading="lazy" data-testid="fu-photo">` : ''}<br><span class="small muted">${esc(empName(C.empById(data(), u.emp)) || u.emp)} · <bdi dir="ltr">${esc(String(u.at || '').slice(11, 16))}</bdi>${u.date !== today() ? ` · ${esc(fmtDate(u.date))}` : ''}</span></span>
        ${help ? (done ? `<span class="badge good">✓ ${T('fu.done')}</span>` : can('jobu/save', u) ? `<button class="btn sm primary" data-action="fu-done" data-id="${esc(u.id)}" data-testid="fu-done">✓ ${T('fu.markDone')}</button>` : `<span class="badge warn">${T('fu.open')}</span>`) : ''}</li>`;
    }).join('')}</ul>`;
  }
  function fieldTodayCard() {
    if (!readsCol('jobUpdates')) return '';
    const t = today(), ups = (data().jobUpdates || []).filter((u) => u.date === t).sort((a, b) => String(b.at).localeCompare(String(a.at)));
    const open = ups.filter((u) => u.kind === 'help' && u.status !== 'Done').length;
    return `<section class="card" data-testid="field-updates"><div class="card-head"><h2>📲 ${T('fu.today')}</h2>${open ? `<span class="badge warn">🙋 ${open}</span>` : ''}</div>
      ${ups.length ? fuList(ups.slice(0, 15)) : `<p class="muted small">${T('fu.none')}</p>`}</section>`;
  }
  function jobUpdatesHtml(jobId) {
    if (!readsCol('jobUpdates')) return '';
    const ups = (data().jobUpdates || []).filter((u) => u.jobId === jobId).sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 10);
    return ups.length ? `<div class="stack" data-testid="job-updates" style="gap:6px;margin-top:10px"><h3 class="small">📲 ${T('fu.title')}</h3>${fuList(ups, false)}</div>` : '';
  }
  function hseReportsCard() {
    if (!readsCol('hseReports')) return '';
    const list = (data().hseReports || []).filter((r) => r.status === 'Open' || C.D.diff(String(r.reviewedAt || r.at).slice(0, 10), today()) <= 7).sort((a, b) => String(b.at).localeCompare(String(a.at)));
    const tone = { Open: 'bad', Reviewed: 'good', Closed: '' };
    return `<section class="card" data-testid="hse-reports"><h2>📲 ${T('fu.hse')}</h2>${list.length ? `<ul class="crew-list">${list.map((r) => `<li data-hsr="${esc(r.id)}"><span>🦺 <span class="mono">${esc(C.hsrRef(r))}</span>${r.wbs ? ` · <span class="mono">${esc(r.wbs)}</span>` : ''} · <b>${esc(T(`fu.ht.${r.type}`))}</b>${r.severity ? ` <span class="badge ${SEV_TONE[r.severity]}">${esc(T(`hsx.sev.${r.severity}`))}</span>` : ''}<br><span class="small muted">${esc(empName(C.empById(data(), r.emp)) || r.emp)} · <bdi dir="ltr">${esc(String(r.at || '').replace('T', ' ').slice(0, 16))}</bdi></span></span>
      ${r.photo ? `<img src="${esc(r.photo)}" alt="${esc(T('fu.photo'))}" class="hsr-photo" style="max-width:96px;max-height:96px;border-radius:8px" data-testid="hsr-photo">` : ''}
      <span class="badge ${tone[r.status] || ''}">${esc(T(`fu.st.${r.status}`))}</span>${r.status === 'Open' && can('hsr/save') ? `<button class="btn sm primary" data-action="hsr-review" data-id="${esc(r.id)}" data-testid="hsr-review">${T('fu.review')}</button>` : ''}<button class="btn sm" data-action="hsr-open" data-id="${esc(r.id)}">${T('al.open')}</button></li>`).join('')}</ul>` : `<p class="muted small">${T('fu.hseNone')}</p>`}</section>`;
  }
  function viewDashboard() {
    const c = co(), d = data(), t = today();
    const days = dashDays();
    const k = C.kpis(c, d, days);
    const p = C.pob(c, d, t);
    const pr = C.pobRange(c, d, days.filter((x) => x <= t));
    let alIn = 0, alOut = 0, ulIn = 0, ulOut = 0;
    for (const e of d.employees) { const tt = C.totals(c, d, e.id, days); alIn += tt.country.AL?.IN || 0; alOut += tt.country.AL?.OUT || 0; ulIn += tt.country.UL?.IN || 0; ulOut += tt.country.UL?.OUT || 0; }
    const g = p.groups;
    const scope = `<select id="dash-scope" aria-label="${T('ui.period')}">${opt('today', T('ui.today'), ui.dash.scope)}${opt('period', `${T('ui.period')} · ${T(`p.${c.lists.periods.default}`)}`, ui.dash.scope)}${opt('prev', `← ${T(`p.${c.lists.periods.default}`)}`, ui.dash.scope)}${opt('month', T('p.monthly'), ui.dash.scope)}</select>`;
    return `${localOnlyCard()}${setupCard()}${pageHead(T('nav.dashboard'), `${esc(fmtDate(days[0]))} → ${esc(fmtDate(days[days.length - 1]))}`, `${scope}<button class="btn primary" data-action="report-open">📝 ${T('rep.open')}</button><button class="btn" data-action="share-summary">⤴ ${T('ui.share')}</button><button class="btn" data-action="pdf" title="${T('pdf.title')}">📄 ${T('pdf.btn')}</button><button class="btn" data-action="print">🖨 ${T('ui.print')}</button>`)}
      <section class="kpis">
        ${kpi('activeJobs', T('k.activeJobs'), k.activeJobs, `${k.jobs} · ${T('ui.period')}`)}
        ${kpi('pob', T('k.pobToday'), p.total, `${T('k.inCountry')} ${p.inCountry} · ${T('k.outCountry')} ${p.outCountry}`)}
        ${kpi('rigBase', T('k.rigBase'), `${g.Rig || 0} · ${Object.entries(g).reduce((n, [k, v]) => n + (k === 'Rig' ? 0 : v), 0)}`, `${T('k.peak')} ${pr.peak} · ${T('k.avg')} ${n1(pr.avg)}`)}
        ${kpi('al', T('k.alInOut'), `${p.leave.AL?.IN || 0} / ${p.leave.AL?.OUT || 0}`, `${T('ui.period')}: ${alIn} / ${alOut}`)}
        ${kpi('ul', T('k.ulInOut'), `${p.leave.UL?.IN || 0} / ${p.leave.UL?.OUT || 0}`, `${T('ui.period')}: ${ulIn} / ${ulOut}`)}
        ${kpi('attendance', T('k.attendance'), pct(k.attendanceRate))}
        ${kpi('utilization', T('k.utilization'), pct(k.utilization))}
        ${kpi('completion', T('k.completion'), pct(k.completion), `${k.completed} ${T('status.Completed')}`)}
        ${kpi('npt', T('k.npt'), pct(k.nptPct), `${n1(k.npt)} / ${n1(k.hours)} h`)}
        ${kpi('jph', T('k.jph'), n1(k.jph), `${k.joints} ${T('f.joints')}`)}
        ${kpi('revenue', T('k.revenue'), money(k.revenue))}
      </section>
      <section class="grid-cards">${alertsCard(myAlerts(), 5)}${fieldTodayCard()}${tperCard()}</section>
      ${dashCrewFleet()}
      <section class="grid-cards">
        <div class="card"><div class="card-head"><h2>${T('k.byClient')}</h2></div>${bars(k.byClient, money)}</div>
        <div class="card"><div class="card-head"><h2>${T('k.bySite')}</h2></div>${bars(k.bySite.map((x) => ({ ...x, label: siteName(C.siteOf(c, x.label)?.id || c.lists.sites.find((s) => s.name.en === x.label)?.id || x.label) })))}</div>
        <div class="card"><div class="card-head"><h2>${T('k.bySize')}</h2></div>${bars(k.bySize)}</div>
        <div class="card"><div class="card-head"><h2>${T('k.byCrew')}</h2></div>${bars(k.byCrew.slice(0, 10).map((x) => ({ ...x, label: empName(d.employees.find((e) => e.name.en === x.label)) })))}</div>
      </section>
      <section class="card"><div class="card-head"><h2>${T('k.pobTrend')}</h2><span class="muted small">${T('k.peak')} ${pr.peak} · ${T('k.avg')} ${n1(pr.avg)}</span></div>
        <div class="cols" role="img" aria-label="${T('k.pobTrend')}">${pr.series.map((s) => `<span class="col" style="height:${pr.peak ? (s.total / pr.peak) * 100 : 0}%" data-tip="${esc(s.date)}: ${s.total}"></span>`).join('')}</div>
        <details class="tbl"><summary>${T('ui.table')}</summary><div class="table-wrap">${pobTable(pr.series)}</div></details>
      </section>`;
  }
  function dashCrewFleet() {
    const c = co(), d = data(), t = today();
    const cc = C.crewCounts(c, d, t);
    const rows = C.fleetRows(c, d, t);
    const attn = rows.filter((r) => ['OVERDUE', 'DUE_SOON'].includes(r.flag) || r.timing === 'NOT_REPORTED');
    const mix = C.fleetSizes(rows);
    return `<section class="grid-cards">
      <div class="card"><div class="card-head"><h2>🧭 ${T('cs.title')}</h2><a class="small" href="#/m/people">${T('nav.people')} →</a></div><div class="crew-tiles" data-testid="crew-counts">${C.CREW_STATUSES.map((s) => `<div class="crew-tile cs-${s.toLowerCase()}" data-cs="${s}"><b>${cc[s]}</b><span>${T(`cs.${s}`)}</span></div>`).join('')}</div></div>
      <div class="card"><div class="card-head"><h2>⚠ ${T('fleet.attention')}</h2><a class="small" href="#/m/wbs" data-action="wbs-view" data-v="fleet">${T('wbs.fleet')} →</a></div>
        <ul class="crew-list" data-testid="fleet-attention">${attn.map((r) => `<li><span><b>${esc(L(r.site.name))}</b> ${r.rec.area ? `<span class="muted small">${esc(r.rec.area)}</span>` : ''}</span><span class="badge ${['OVERDUE', 'DUE_SOON'].includes(r.flag) ? FLAG_TONE[r.flag] : ''}">${['OVERDUE', 'DUE_SOON'].includes(r.flag) ? T(`fl.${r.flag}`) : T(`ft.${r.timing}`)}</span></li>`).join('') || `<li class="muted">${T('empty.none')}</li>`}</ul>
        ${mix.length ? `<p class="small muted">${T('fleet.mix')}: ${mix.map((x) => `${sz(x.size)} ${x.current}→${x.next}`).join(' · ')}</p>` : ''}</div>
    </section>`;
  }
  function pobTable(series) {
    const groups = [...new Set(co().lists.sites.map((s) => s.group || s.kind))];
    return `<table><thead><tr><th>${T('f.date')}</th>${groups.map((g) => `<th class="num">${esc(grpT(g))}</th>`).join('')}<th class="num">${T('ui.total')}</th><th class="num">${T('k.inCountry')}</th><th class="num">AL 🏠/✈</th><th class="num">UL 🏠/✈</th></tr></thead>
      <tbody>${series.map((s) => `<tr><td class="mono">${esc(s.date)}</td>${groups.map((g) => `<td class="num">${s.groups[g] || 0}</td>`).join('')}<td class="num"><b>${s.total}</b></td><td class="num">${s.inCountry}</td><td class="num">${s.leave.AL?.IN || 0} / ${s.leave.AL?.OUT || 0}</td><td class="num">${s.leave.UL?.IN || 0} / ${s.leave.UL?.OUT || 0}</td></tr>`).join('')}</tbody></table>`;
  }

  // ---------------- WBS & scheduling
  function viewWbs() {
    const c = co(), d = data();
    const f = ui.wbsF;
    const jobs = d.jobs.filter((j) => (!f.client || j.client === f.client) && (!f.site || j.site === f.site) && (!f.status || j.status === f.status));
    const tools = `<div class="seg" role="group">${['board', 'schedule', 'dispatch', 'fleet', 'rigs'].map((v) => `<button data-action="wbs-view" data-v="${v}" aria-pressed="${ui.wbsView === v}">${T(`wbs.${v}`)}</button>`).join('')}</div>
      <select id="wbs-client" aria-label="${T('f.client')}">${opt('', `${T('f.client')}: ${T('ui.all')}`, f.client)}${c.lists.clients.map((x) => opt(x.code, x.code, f.client)).join('')}</select>
      <select id="wbs-site" aria-label="${T('f.site')}">${opt('', `${T('f.site')}: ${T('ui.all')}`, f.site)}${c.lists.sites.map((x) => opt(x.id, L(x.name), f.site)).join('')}</select>
      ${canEdit() ? `<button class="btn primary" data-action="job-new">＋ ${T('wbs.new')}</button>` : ''}`;
    let body;
    if (ui.wbsView === 'board') {
      body = `<div class="board">${C.JOB_STATUSES.map((s) => {
        const list = jobs.filter((j) => j.status === s);
        return `<section class="board-col" aria-label="${esc(T(`status.${s}`))}"><h2>${T(`status.${s}`)} <span class="badge">${list.length}</span></h2>
          ${list.map((j) => `<article class="job-card" data-action="job-open" data-id="${esc(j.id)}" tabindex="0">
            <span class="wbs mono">${esc(j.wbs)}</span>
            <span class="small">${esc(j.client)} · ${esc(siteName(j.site))}</span>
            <span class="row">${(j.sizes || []).map((z) => `<span class="badge">${esc(z)}</span>`).join('')}</span>
            <span class="small muted mono">${esc(j.start || '—')} → ${esc(j.end || '…')}</span>
            <span class="small">👷 ${(j.crew || []).length} ${j.revenue ? `· ${money(j.revenue)}` : ''}</span>
            ${canEdit() ? `<select class="no-print" data-move="${esc(j.id)}" aria-label="${T('wbs.move')}" onclick="event.stopPropagation()">${C.JOB_STATUSES.map((x) => opt(x, `${T('wbs.move')}: ${T(`status.${x}`)}`, s)).join('')}</select>` : ''}
          </article>`).join('')}</section>`;
      }).join('')}</div>`;
    } else {
      const p = C.period(c.lists.periods.default, today());
      const conf = C.conflicts(c, d, p.days);
      const confSet = new Set(conf.map((x) => `${x.date}`));
      body = `<div class="card flush"><div class="table-wrap"><table class="sched"><thead><tr><th>${T('f.site')}</th>${p.days.map((x) => `<th class="mono">${x.slice(8)}</th>`).join('')}</tr></thead><tbody>
        ${c.lists.sites.map((s) => `<tr><td><b>${esc(L(s.name))}</b></td>${p.days.map((x) => {
          const j = jobs.find((jb) => jb.site === s.id && jb.status !== 'Cancelled' && x >= jb.start && x <= (jb.end || '9999'));
          return j ? `<td class="job ${confSet.has(x) ? 'conf' : ''}" title="${esc(j.wbs)}" data-action="job-open" data-id="${esc(j.id)}">${esc(j.wbs.split('-').pop())}</td>` : '<td></td>';
        }).join('')}</tr>`).join('')}</tbody></table></div></div>
        ${conf.length ? `<div class="card"><h2>⚠ ${T('wbs.conflict')}</h2><ul>${conf.slice(0, 20).map((x) => `<li class="mono">${esc(x.date)} · ${esc(empName(C.empById(d, x.emp)))} · ${esc(x.jobs.join(' / '))}</li>`).join('')}</ul></div>` : ''}`;
    }
    if (ui.wbsView === 'dispatch') body = viewDispatch();
    if (ui.wbsView === 'rigs') body = viewRigs();
    if (ui.wbsView === 'fleet') body = viewFleet();
    return `${setupCard()}${pageHead(T('nav.wbs'), `${jobs.length} · ${esc(c.wbsPattern)}`, tools)}${body}`;
  }
  // ---------------- Fleet tracker (CD): per rig flag / timing / sizes / target; sizes; job history
  const FLAG_TONE = { OVERDUE: 'bad', DUE_SOON: 'warn', ON_TRACK: 'good', WORKING: 'info', NA: '' };
  const TIMING_TONE = { STARTING_TODAY: 'info', WORKING_TODAY: 'good', REQUESTED: 'warn', NOT_REPORTED: '' };
  const sz = (x) => (x ? `<bdi dir="ltr">${esc(x)}</bdi>` : '—');
  function viewFleet() {
    const c = co(), d = data(), rows = C.fleetRows(c, d, today()), h = C.jobHistory(c, d);
    const sizes = C.fleetSizes(rows);
    return `<section class="card flush"><div class="card-head" style="padding:12px 16px 0"><h2>🛢 ${T('fleet.title')}</h2><span class="muted small">${esc(fmtDate(today()))}</span></div><div class="table-wrap"><table data-testid="fleet"><thead><tr>
        <th>${T('f.site')}</th><th>${T('f.client')}</th><th>${T('fleet.area')}</th><th>${T('fleet.activity')}</th><th>${T('fleet.size')}</th><th>${T('fleet.next')}</th><th>${T('fleet.started')}</th><th>${T('fleet.target')}</th><th class="num">${T('fleet.days')}</th><th>${T('fleet.flag')}</th><th>${T('fleet.timing')}</th><th>${T('fleet.crew')}</th><th></th></tr></thead><tbody>
      ${rows.map((r) => `<tr data-fleet-site="${esc(r.site.id)}"><td><b>${esc(L(r.site.name))}</b><div class="micro muted mono">${esc(r.site.wbs || '')}</div></td><td>${esc(r.site.client || '—')}</td><td>${esc(r.rec.area || '—')}</td><td class="small">${esc(r.rec.activity || '—')}</td>
        <td>${sz(r.rec.size)}</td><td>${sz(r.rec.nextSize)}</td><td class="mono small">${esc(r.rec.started || '—')}</td><td class="mono small">${esc(r.rec.target || '—')}</td><td class="num">${r.days ?? '—'}</td>
        <td><span class="badge ${FLAG_TONE[r.flag]}" data-flag="${r.flag}">${T(`fl.${r.flag}`)}</span></td><td><span class="badge ${TIMING_TONE[r.timing]}" data-timing="${r.timing}">${T(`ft.${r.timing}`)}</span></td>
        <td class="small">${r.crew.map((e) => esc(e.empNo)).join(', ') || '—'}</td><td>${canEdit() ? `<button class="btn sm" data-action="fleet-edit" data-site="${esc(r.site.id)}">✎ ${T('fleet.edit')}</button>` : ''}</td></tr>`).join('')}
      </tbody></table></div></section>
      <section class="grid-cards">
        <div class="card"><h2>📏 ${T('fleet.sizes')}</h2><div class="table-wrap"><table data-testid="fleet-sizes"><thead><tr><th></th><th class="num">${T('fleet.size')}</th><th class="num">${T('fleet.next')}</th></tr></thead><tbody>${sizes.map((x) => `<tr><td><b>${sz(x.size)}</b></td><td class="num">${x.current}</td><td class="num">${x.next}</td></tr>`).join('') || `<tr><td colspan="3" class="muted">${T('empty.none')}</td></tr>`}</tbody></table></div></div>
        <div class="card"><h2>🗂 ${T('fleet.history')}</h2><p class="small muted">${h.count} · ${T('fleet.avg')} ${n1(h.avgDays)} · ${T('fleet.crewDays')} ${h.crewDays}${h.revenue ? ` · ${money(h.revenue)}` : ''}</p>
          <div class="table-wrap"><table data-testid="job-history"><thead><tr><th>WBS</th><th>${T('f.site')}</th><th>${T('fleet.started')}</th><th class="num">${T('fleet.days')}</th><th class="num">👷</th></tr></thead><tbody>${h.rows.slice(0, 30).map((r) => `<tr><td class="mono small">${esc(r.job.wbs)}</td><td>${esc(siteName(r.job.site))}</td><td class="mono small">${esc(r.start)} → ${esc(r.end)}</td><td class="num">${r.days}</td><td class="num">${(r.job.crew || []).length}</td></tr>`).join('') || `<tr><td colspan="5" class="muted">${T('empty.none')}</td></tr>`}</tbody></table></div></div>
      </section>`;
  }
  function fleetModal(m) {
    const c = co(), r = m.draft, s = C.siteOf(c, m.site);
    const areas = [...new Set(Object.values(data().fleet || {}).map((x) => x.area).filter(Boolean))];
    const f = (k, label, type = 'text', extra = '') => `<label class="field"><span>${label}</span><input type="${type}" id="fl-${k}" data-m="${k}" value="${esc(r[k] || '')}" ${extra}></label>`;
    const sel = (k, label) => `<label class="field"><span>${label}</span><select id="fl-${k}" data-m="${k}">${opt('', '—', r[k] || '')}${c.lists.sizes.map((x) => opt(x, x, r[k] || '')).join('')}</select></label>`;
    return `<div class="modal" role="dialog"><div class="card-head"><h2>🛢 ${esc(L(s?.name || { en: m.site }))}</h2><button class="btn ghost icon" data-action="modal-close">✕</button></div>
      <div class="grid3">${f('area', T('fleet.area'), 'text', 'list="fleet-areas"')}<datalist id="fleet-areas">${areas.map((a) => `<option value="${esc(a)}">`).join('')}</datalist>${f('activity', T('fleet.activity'))}
        ${sel('size', T('fleet.size'))}${sel('nextSize', T('fleet.next'))}${f('started', T('fleet.started'), 'date')}${f('target', T('fleet.target'), 'date')}</div>
      <label class="field"><span>${T('ui.notes')}</span><input id="fl-note" data-m="note" value="${esc(r.note || '')}"></label>
      <div class="field" data-testid="fleet-skills"><span>🎯 ${T('sk.needed')}</span>${skillCheckGrid('data-fl-skill', r.skills)}</div>
      <div class="row" style="justify-content:space-between"><button class="btn danger" data-action="fleet-clear">${T('fleet.clear')}</button><div class="row"><button class="btn" data-action="modal-close">${T('ui.cancel')}</button><button class="btn primary" data-action="fleet-save">${T('ui.save')}</button></div></div></div>`;
  }
  // ---------------- Toolbox meeting (CD TBM) per job, printable
  function tbmModal(m) {
    const c = co(), d = data(), r = m.draft, j = d.jobs.find((x) => x.id === r.jobId);
    const crewIds = new Set((j?.crew || []).map((x) => x.emp));
    const people = d.employees.filter((e) => e.active !== false && e.role !== 'Office').sort((a, b) => Number(crewIds.has(b.id)) - Number(crewIds.has(a.id)));
    const ta = (k, label) => `<label class="field span2"><span>${label}</span><textarea id="tbm-${k}" data-m="${k}" style="min-height:52px">${esc(r[k] || '')}</textarea></label>`;
    return `<div class="modal" role="dialog"><div class="card-head"><h2>🦺 ${T('tbm.title')} · <span class="mono">WBS ${esc(j?.wbs || '')}</span></h2><button class="btn ghost icon" data-action="modal-close">✕</button></div>
      <div class="grid3"><label class="field"><span>${T('tbm.template')}</span><select id="tbm-template">${opt('', '—', r.template || '')}${(c.lists.tbmTemplates || []).map((x) => opt(x.id, L(x.topic), r.template || '')).join('')}</select></label>
        <label class="field"><span>${T('f.date')}</span><input type="date" id="tbm-date" data-m="date" value="${esc(r.date)}"></label>
        <label class="field"><span>${T('tbm.by')}</span><input id="tbm-by" data-m="conductedBy" value="${esc(r.conductedBy || '')}"></label>
        <label class="field span3"><span>${T('tbm.topic')}</span><input id="tbm-topic" data-m="topic" value="${esc(r.topic || '')}"></label></div>
      <div class="grid4">${ta('hazards', T('tbm.hazards'))}${ta('controls', T('tbm.controls'))}</div>
      <div class="field"><span>${T('tbm.attendees')} (${r.attendees.length})</span><div class="check-grid">${people.map((e) => `<label class="check"><input type="checkbox" data-tbm-att="${esc(e.id)}" ${r.attendees.includes(e.id) ? 'checked' : ''}> <span class="mono">${esc(e.empNo)}</span> ${esc(empName(e))}</label>`).join('')}</div></div>
      <label class="field"><span>${T('ui.notes')}</span><input id="tbm-notes" data-m="notes" value="${esc(r.notes || '')}"></label>
      ${(j?.tbm || []).length ? `<div class="field"><span>${T('tbm.list')}</span><ul class="crew-list">${j.tbm.map((x) => `<li><span><span class="mono small">${esc(x.date)}</span> ${esc(x.topic)} · 👷 ${(x.attendees || []).length}</span><span class="row"><button class="btn sm" data-action="tbm-print" data-tbm="${esc(x.id)}">🖨</button>${canEdit() ? `<button class="btn sm" data-action="tbm-edit" data-tbm="${esc(x.id)}">✎</button>` : ''}</span></li>`).join('')}</ul></div>` : ''}
      <div class="row" style="justify-content:space-between"><button class="btn" data-action="tbm-print">🖨 ${T('tbm.print')}</button><div class="row"><button class="btn" data-action="modal-close">${T('ui.cancel')}</button>${canEdit() ? `<button class="btn primary" data-action="tbm-save">${T('ui.save')}</button>` : ''}</div></div></div>`;
  }
  function printDoc(title, body) {
    const c = co(), dir = lang() === 'ar' ? 'rtl' : 'ltr';
    const html = `<!doctype html><html lang="${lang()}" dir="${dir}"><head><meta charset="utf-8"><title>${esc(title)}</title><style>
      body{font:14px/1.5 system-ui,sans-serif;margin:24px;color:#111}h1{font-size:20px;margin:0 0 4px}h2{font-size:15px;margin:18px 0 6px}
      table{border-collapse:collapse;width:100%}td,th{border:1px solid #999;padding:6px 8px;text-align:start}th{background:#eee}.brand{border-bottom:3px solid ${esc(c.colors.primary)};padding-bottom:8px;margin-bottom:12px}
      pre{white-space:pre-wrap;font:inherit}@media print{button{display:none}}</style></head><body><div class="brand"><h1>${esc(L(c.name))}</h1><div>${esc(title)}</div></div>${body}
      <p><button onclick="print()">🖨 Print</button></p><script>setTimeout(()=>print(),300)<\/script></body></html>`;
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
    window.open(url, '_blank', 'noopener');
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  function tbmPrint(job, x) {
    const d = data();
    const rows = (x.attendees || []).map((id, i) => { const e = C.empById(d, id); return `<tr><td>${i + 1}</td><td>${esc(e?.empNo || id)}</td><td>${esc(e ? empName(e) : '')}</td><td>${esc(e?.position || '')}</td><td style="width:30%"></td></tr>`; }).join('');
    printDoc(`${T('tbm.title')} · WBS ${job.wbs} · ${x.date}`, `<table><tr><th>WBS</th><td>${esc(job.wbs)}</td><th>${T('f.site')}</th><td>${esc(siteName(job.site))}</td></tr><tr><th>${T('f.date')}</th><td>${esc(x.date)}</td><th>${T('tbm.by')}</th><td>${esc(x.conductedBy || '')}</td></tr></table>
      <h2>${T('tbm.topic')}</h2><pre>${esc(x.topic || '')}</pre><h2>${T('tbm.hazards')}</h2><pre>${esc(x.hazards || '')}</pre><h2>${T('tbm.controls')}</h2><pre>${esc(x.controls || '')}</pre>${x.notes ? `<h2>${T('ui.notes')}</h2><pre>${esc(x.notes)}</pre>` : ''}
      <h2>${T('tbm.attendees')}</h2><table><tr><th>#</th><th>${T('f.empNo')}</th><th>${T('f.name')}</th><th>${T('f.position')}</th><th>${T('tbm.sign')}</th></tr>${rows}</table>`);
  }
  // ---------------- Daily report (CD): text for WhatsApp / copy / print
  function reportModal() {
    const text = C.dailyReport(co(), data(), today(), lang());
    return `<div class="modal" role="dialog"><div class="card-head"><h2>📝 ${T('rep.open')} · ${esc(fmtDate(today()))}</h2><button class="btn ghost icon" data-action="modal-close">✕</button></div>
      <textarea id="report-text" readonly style="min-height:320px;font-family:var(--font-ui)">${esc(text)}</textarea>
      <div class="row" style="justify-content:flex-end"><button class="btn" data-action="report-copy">📋 ${T('rep.copy')}</button><button class="btn" data-action="report-print">🖨 ${T('ui.print')}</button><button class="btn wa" data-action="report-wa">🟢 WhatsApp</button></div></div>`;
  }

  // ---------------- Dispatch (FTS operations): open a job for a crew, push to timesheet, message thread with attachments
  const isOpenJob = (j) => !['Completed', 'Cancelled'].includes(j.status);
  /** Dispatch dates: the schedule day to the end date, or the rotation length when no end is set. */
  function dpRange() {
    const f = ui.dp, a = String(f.schedule || today()).slice(0, 10) || today();
    const b = f.end && C.D.valid(f.end) && f.end >= a ? f.end : C.D.add(a, Math.max(0, (C.smartCfg(co()).rotationDays || 1) - 1));
    return [a, b];
  }
  function dpIssues() { const [a, b] = dpRange(); return ui.dp.crew.flatMap((id) => { const e = empOf(id); return e ? C.crewIssues(co(), data(), id, a, b).map((x) => ({ ...x, e })) : []; }); }
  function dpIssuesHtml() {
    const is = dpIssues();
    return is.length ? `<div class="card soft" data-testid="dp-issues"><b>⚠ ${T('dp.issues')}</b><ul class="plain">${is.map((x) => `<li class="small ${['leave', 'ccert-expired'].includes(x.kind) ? 'bad-text' : ''}">${esc(crewIssueText(x, x.e))}</li>`).join('')}</ul></div>` : '';
  }
  function viewDispatch() {
    const c = co(), d = data(), f = ui.dp;
    const need = f.skills || [];
    const best = (e) => C.skillsMatch(e, need).reduce((t, x) => t + (LEVEL_RANK[x.level] || 1), 0);
    const crew = d.employees.filter((e) => e.active !== false && e.role !== 'Office').map((e, i) => ({ e, i, b: need.length ? best(e) : 0 })).sort((a, b) => b.b - a.b || a.i - b.i).map((x) => x.e);
    const jobs = d.jobs.filter((j) => j.schedule || j.thread?.length).sort((a, b) => String(b.schedule || b.start).localeCompare(String(a.schedule || a.start)));
    const form = canEdit() ? `<section class="card stack"><h2>🛠 ${T('dp.title')}</h2><div class="grid4">
      <label class="field"><span>WBS</span><input id="dp-wbs" class="mono" list="wbs-list" value="${esc(f.wbs)}"></label>
      <label class="field"><span>${T('f.site')}</span><select id="dp-site">${opt('', '—', f.site)}${c.lists.sites.map((x) => opt(x.id, `${L(x.name)}${x.client ? ` · ${x.client}` : ''}`, f.site)).join('')}</select></label>
      <label class="field"><span>${T('f.size')}</span><select id="dp-size">${opt('', '—', f.size)}${c.lists.sizes.map((x) => opt(x, x, f.size)).join('')}</select></label>
      <label class="field"><span>${T('dp.schedule')}</span><input type="datetime-local" id="dp-schedule" value="${esc(f.schedule || `${today()}T06:00`)}"></label>
      <label class="field"><span>${T('f.end')}</span><input type="date" id="dp-end" value="${esc(f.end || '')}"></label>
      <label class="field"><span>${T('dp.code')}</span><select id="dp-code">${C.symbolColumns(c).map((x) => opt(x, x, f.code || (c.lists.combos?.find((k) => k.allowances.length === 1 && k.allowances[0] === 'BONUS')?.symbol) || 'P')).join('')}</select></label>
      <label class="field span2"><span>${T('ui.notes')}</span><textarea id="dp-note" style="min-height:44px">${esc(f.note)}</textarea></label>
      <label class="field"><span>${T('dp.attach')}</span><input type="file" id="dp-files" multiple></label></div>
      ${dpIssuesHtml()}
      ${C.skillList(c, d).length ? `<div class="field" data-testid="dp-skills"><span>🎯 ${T('sk.needed')}</span>${skillCheckGrid('data-dp-skill', need)}</div>` : ''}
      <div class="field"><span>${T('dp.crew')} (${f.crew.length})</span><div class="check-grid">${crew.map((e) => `<label class="check"><input type="checkbox" data-dp-crew="${esc(e.id)}" ${f.crew.includes(e.id) ? 'checked' : ''}> <span class="mono">${esc(e.empNo)}</span> ${esc(empName(e))} <span class="muted micro">${esc(e.position || e.role)}</span>${need.length ? ` ${skillChips(C.skillsMatch(e, need), need)}` : ''}${(() => { const [a, b] = dpRange(); const is = C.crewIssues(c, d, e.id, a, b); return is.length ? ` <span class="badge ${is.some((x) => ['leave', 'ccert-expired'].includes(x.kind)) ? 'bad' : 'warn'}" data-dp-issue="${esc(e.id)}" title="${esc(is.map((x) => crewIssueText(x, e)).join(' · '))}">${is.some((x) => x.kind.startsWith('leave')) ? '🌴' : '🪪'}</span>` : ''; })()}</label>`).join('')}</div></div>
      <div class="row"><label class="check"><input type="checkbox" id="dp-push" ${f.push ? 'checked' : ''}> ${T('dp.push')}</label><span class="grow"></span><button class="btn" data-action="dp-suggest" title="${esc(T('cp.hint'))}">✨ ${T('cp.suggest')}</button><button class="btn primary" data-action="dispatch-open">🚀 ${T('dp.open')}</button></div>${ui.dpWhy ? `<p class="small muted" data-testid="dp-why">${ui.dpWhy}</p>` : ''}${wbsDatalist()}
    </section>` : '';
    const cards = jobs.map((j) => {
      const open = isOpenJob(j);
      const msgs = (j.thread || []).map((m) => `<div class="thread-msg${m.kind === 'hse' ? ' hse' : ''}"><div class="small">${m.kind === 'hse' ? `<span class="badge bad">🚨 ${T('live.hseBadge')}</span> ` : ''}<b>${esc(m.by || '')}</b> <span class="muted">${esc(String(m.at || '').replace('T', ' ').slice(0, 16))}</span></div><div>${esc(m.text)}</div>
        ${(m.files || []).map((fl) => `<button class="btn sm ghost" data-file="${esc(fl.id)}" data-action="open-file">📎 ${esc(fl.name)}</button>`).join('')}</div>`).join('');
      return `<article class="card dispatch-card" data-job="${esc(j.id)}">
        <div class="card-head"><h2><span class="mono">WBS ${esc(j.wbs)}</span> · ${esc(siteName(j.site))}</h2><span class="badge ${open ? 'good' : ''}">${open ? T('dp.openBadge') : T('dp.closedBadge')}</span></div>
        <div class="small muted">⏰ ${esc(String(j.schedule || j.start || '').replace('T', ' '))} · 📏 <bdi dir="ltr">${esc((j.sizes || []).join(', ') || '—')}</bdi> · ${j.jobCode ? chip(C.parseCompanyCode(c, j.jobCode)) : ''}${j.revenue ? ` · ${money(j.revenue)}` : ''}</div>
        <ul class="crew-list" style="margin:10px 0">${(j.crew || []).map((cr) => { const e = C.empById(d, cr.emp); return `<li><span><span class="mono">${esc(e?.empNo)}</span> ${esc(empName(e))}</span><button class="btn sm wa" data-action="dp-wa" data-id="${esc(j.id)}" data-emp="${esc(cr.emp)}">🟢 WhatsApp</button></li>`; }).join('')}</ul>
        ${msgs ? `<div class="stack" style="gap:8px">${msgs}</div>` : ''}
        ${jobUpdatesHtml(j.id)}
        ${canEdit() && open ? `<div class="stack" style="gap:6px;margin-top:10px"><textarea data-thread="${esc(j.id)}" placeholder="${T('dp.msg')}" style="min-height:44px"></textarea>
          <div class="row"><input type="file" data-thread-files="${esc(j.id)}" multiple class="grow"><button class="btn primary sm" data-action="thread-send" data-id="${esc(j.id)}">📤 ${T('dp.send')}</button><button class="btn sm danger" data-action="thread-hse" data-id="${esc(j.id)}" data-testid="thread-hse">🚨 ${T('live.hse')}</button></div></div>` : ''}
        <div class="row" style="margin-top:8px">${canEdit() ? `<button class="btn sm" data-action="dp-toggle" data-id="${esc(j.id)}">${open ? T('dp.close') : T('dp.reopen')}</button>` : ''}<button class="btn sm" data-action="tbm-new" data-id="${esc(j.id)}">🦺 TBM${(j.tbm || []).length ? ` · ${j.tbm.length}` : ''}</button></div>
      </article>`;
    }).join('');
    return `${form}<section class="grid-cards">${cards || `<div class="empty">${T('dp.none')}</div>`}</section>`;
  }
  // attachments live in IndexedDB on this device (metadata syncs, blobs don't)
  const FilesDB = {
    db: null,
    open() { return this.db ||= new Promise((res, rej) => { const r = indexedDB.open('ops-files', 1); r.onupgradeneeded = () => r.result.createObjectStore('files'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); },
    async put(file) { const id = C.uid('file'); const db = await this.open(); await new Promise((res, rej) => { const tx = db.transaction('files', 'readwrite'); tx.objectStore('files').put({ name: file.name, type: file.type, blob: file }, id); tx.oncomplete = res; tx.onerror = () => rej(tx.error); }); return { id, name: file.name, type: file.type, size: file.size }; },
    async get(id) { const db = await this.open(); return new Promise((res, rej) => { const r = db.transaction('files').objectStore('files').get(id); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); },
  };
  /** Close a certificate / maintenance form: back to its asset when opened from one, else to the page. */
  function subBack(m) { const a = m?.back && C.assetById(data(), m.back); ui.modal = a ? { kind: 'asset', draft: C.clone(a) } : null; render(); }
  async function saveFiles(list) { const out = []; for (const f of [...(list || [])]) { if (f.size > 15 * 1024 * 1024) { toast(`⚠ ${f.name} > 15 MB`, 'bad'); continue; } out.push(await FilesDB.put(f)); } return out; }
  function crewBrief(j, e) {
    const c = co(), last = (j.thread || []).slice(-1)[0], files = (j.thread || []).flatMap((m) => m.files || []).map((f) => f.name);
    return [`🏢 ${L(c.name)}`, `${empName(e)} (${e.empNo})`, `🛠️ WBS: ${j.wbs} | ${siteName(j.site)}${C.siteOf(c, j.site)?.client ? ` ${C.siteOf(c, j.site).client}` : ''}`,
      ...((j.sizes || []).length ? [`📏 ${T('f.size')}: ${j.sizes.join(', ')}`] : []), `⏰ ${String(j.schedule || j.start || '').replace('T', ' ')}`,
      ...(j.jobCode ? [`✅ ${T('ci.code')}: ${j.jobCode}`] : []), ...(last?.text ? [`📌 ${last.text}`] : []), ...(files.length ? [`📎 ${files.join(', ')}`] : [])].join('\n');
  }
  // ---------------- Rigs & WBS registry (FTS): client + WBS per rig, used for WBS → rig lookup everywhere
  function rigDraft() { if (!ui.rigDraft || ui.rigDraft.co !== co().id) ui.rigDraft = { co: co().id, list: C.clone(co().lists.sites) }; return ui.rigDraft.list; }
  function viewRigs() {
    const c = co(), list = rigDraft(), ro = !isAdmin(), dis = ro ? 'disabled' : '';
    return `<section class="card stack"><h2>🛢 ${T('wbs.rigs')}</h2><div class="table-wrap"><table><thead><tr><th>${T('f.code')}</th><th>${T('f.nameEn')}</th><th>${T('f.nameAr')}</th><th>${T('f.kind')}</th><th>${T('f.group')}</th><th>${T('f.client')}</th><th>WBS</th><th>${T('f.country')}</th></tr></thead><tbody>
      ${list.map((r, i) => `<tr><td class="mono"><input data-rigf="${i}:code" class="mono" style="max-width:110px" value="${esc(r.code)}" ${dis}></td><td><input data-rigf="${i}:name.en" value="${esc(r.name.en)}" ${dis}></td><td><input data-rigf="${i}:name.ar" dir="rtl" value="${esc(r.name.ar)}" ${dis}></td>
        <td><select data-rigf="${i}:kind" ${dis}>${['Rig', 'Base', 'Yard', 'Workshop', 'Office', 'Site'].map((k) => opt(k, k, r.kind)).join('')}</select></td><td><input data-rigf="${i}:group" style="max-width:110px" value="${esc(r.group || '')}" ${dis}></td>
        <td><select data-rigf="${i}:client" style="min-width:120px" ${dis}>${opt('', '—', r.client)}${c.lists.clients.map((x) => opt(x.code, x.code, r.client)).join('')}</select></td>
        <td><input data-rigf="${i}:wbs" class="mono" placeholder="2346, 2350" value="${esc(r.wbs || '')}" ${dis}></td><td><input data-rigf="${i}:country" class="mono" maxlength="2" style="max-width:60px" value="${esc(r.country || '')}" ${dis}></td></tr>`).join('')}
      </tbody></table></div>${ro ? `<p class="muted small">${T('ui.readonly')}</p>` : `<div class="row"><button class="btn" data-action="rig-add">＋ ${T('rig.add')}</button><span class="grow"></span><button class="btn primary" data-action="rigs-save">💾 ${T('rig.save')}</button></div>`}</section>`;
  }
  function jobModal(m) {
    const c = co(), d = data(), j = m.draft;
    const cl = c.lists.clients.find((x) => x.code === j.client);
    const ro = !canEdit();
    return `<div class="modal" role="dialog" aria-label="${T('f.wbs')}"><div class="card-head"><h2 class="mono">${esc(j.wbs || T('wbs.new'))}</h2><button class="btn ghost icon" data-action="modal-close" aria-label="${T('ui.close')}">✕</button></div>
      <div class="grid3">
        <label class="field"><span class="req">${T('f.client')}</span><select data-m="client" data-rerender ${ro ? 'disabled' : ''}>${c.lists.clients.map((x) => opt(x.code, `${x.code} · ${L(x.name)}`, j.client)).join('')}</select></label>
        <label class="field"><span>${T('f.contract')}</span><select data-m="contract" ${ro ? 'disabled' : ''}>${(cl?.contracts || []).map((x) => opt(x.code, `${x.code} · ${x.name}`, j.contract)).join('')}</select></label>
        <label class="field"><span class="req">${T('f.site')}</span><select data-m="site" ${ro ? 'disabled' : ''}>${c.lists.sites.map((x) => opt(x.id, L(x.name), j.site)).join('')}</select></label>
        <label class="field span2"><span class="req">${T('f.wbs')}</span><input data-m="wbs" class="mono" value="${esc(j.wbs)}" ${ro ? 'disabled' : ''}></label>
        <div class="field"><span>&nbsp;</span>${ro ? '' : `<button class="btn" data-action="job-genwbs">↻ ${esc(c.wbsPattern)}</button>`}</div>
        <label class="field"><span>${T('ui.status')}</span><select data-m="status" ${ro ? 'disabled' : ''}>${C.JOB_STATUSES.map((x) => opt(x, T(`status.${x}`), j.status)).join('')}</select></label>
        <label class="field"><span>${T('f.start')}</span><input type="date" data-m="start" value="${esc(j.start)}" ${ro ? 'disabled' : ''}></label>
        <label class="field"><span>${T('f.end')}</span><input type="date" data-m="end" value="${esc(j.end)}" ${ro ? 'disabled' : ''}></label>
      </div>
      <div class="field"><span>${T('f.sizes')}</span><div class="bonus-grid">${c.lists.sizes.map((z) => `<button type="button" data-action="job-size" data-size="${esc(z)}" aria-pressed="${(j.sizes || []).includes(z)}" ${ro ? 'disabled' : ''}>${esc(z)}</button>`).join('')}</div></div>
      <div class="field"><span>${T('f.crew')}</span>
        <div class="table-wrap"><table><tbody>${(j.crew || []).map((cr, i) => `<tr><td>${esc(empName(C.empById(d, cr.emp)))} <span class="muted mono">${esc(C.empById(d, cr.emp)?.empNo)}</span></td><td><input data-crew-role="${i}" value="${esc(cr.role || '')}" ${ro ? 'disabled' : ''}></td><td>${ro ? '' : `<button class="btn ghost sm" data-action="crew-del" data-i="${i}">✕</button>`}</td></tr>`).join('')}</tbody></table></div>
        ${ro ? '' : `<div class="row"><select id="crew-add" class="grow">${d.employees.filter((e) => e.active !== false && !(j.crew || []).some((x) => x.emp === e.id)).map((e) => opt(e.id, `${e.empNo} · ${empName(e)} · ${e.role}`)).join('')}</select><button class="btn" data-action="crew-add">＋</button></div>`}</div>
      <label class="field"><span>${T('f.equipment')} (${T('set.onePerLine')})</span><textarea data-m-lines="equipment" ${ro ? 'disabled' : ''}>${esc((j.equipment || []).map((x) => x.name || x).join('\n'))}</textarea></label>
      <div class="grid2"><label class="field"><span>${T('ui.notes')}</span><textarea data-m="notes" ${ro ? 'disabled' : ''}>${esc(j.notes)}</textarea></label>
        <label class="field"><span>${T('f.safety')}</span><textarea data-m="safety" ${ro ? 'disabled' : ''}>${esc(j.safety)}</textarea></label></div>
      <div class="grid4">${['revenue', 'hours', 'npt', 'joints'].map((k) => `<label class="field"><span>${T(`f.${k}`)}</span><input type="number" step="any" data-m="${k}" data-num value="${esc(j[k] ?? '')}" ${ro ? 'disabled' : ''}></label>`).join('')}</div>
      ${m.isNew ? '' : jobUpdatesHtml(j.id)}
      ${ro ? '' : `<div class="row" style="justify-content:space-between">${m.isNew ? '<span></span>' : `<div class="row"><button class="btn danger" data-action="job-delete">${T('ui.delete')}</button><button class="btn" data-action="tbm-new" data-id="${esc(m.draft.id)}">🦺 TBM${(m.draft.tbm || []).length ? ` · ${m.draft.tbm.length}` : ''}</button></div>`}<div class="row"><button class="btn" data-action="modal-close">${T('ui.cancel')}</button><button class="btn primary" data-action="job-save">${T('ui.save')}</button></div></div>`}
    </div>`;
  }

  // ---------------- POB
  function viewPob() {
    const c = co(), d = data();
    const p = C.pob(c, d, ui.pobDate);
    const per = C.period(c.lists.periods.default, ui.pobDate);
    const pr = C.pobRange(c, d, per.days.filter((x) => x <= today()));
    return `${pageHead(T('nav.pob'), esc(fmtDate(ui.pobDate)), `<input type="date" id="pob-date" value="${esc(ui.pobDate)}"><button class="btn" data-action="pob-xlsx" data-testid="pob-xlsx">⬇ ${T('io.xlsx')}</button><button class="btn" data-action="pdf">📄 ${T('pdf.btn')}</button><button class="btn" data-action="print">🖨 ${T('ui.print')}</button>`)}
      <section class="kpis">
        ${kpi('pob', T('k.pobToday'), p.total)}
        ${Object.entries(p.groups).map(([g, v]) => kpi(`g-${g}`, esc(grpT(g)), v)).join('')}
        ${kpi('in', T('k.inCountry'), p.inCountry)}
        ${kpi('al', T('k.alInOut'), `${p.leave.AL?.IN || 0} / ${p.leave.AL?.OUT || 0}`)}
        ${kpi('ul', T('k.ulInOut'), `${p.leave.UL?.IN || 0} / ${p.leave.UL?.OUT || 0}`)}
        ${kpi('onleave', `🌴 ${T('pob.onLeave')}`, p.onLeave.length)}
      </section>
      ${p.onLeave.length ? `<section class="card" data-testid="pob-leave"><h2>🌴 ${T('pob.onLeave')}</h2><p class="small">${p.onLeave.map((id) => { const e = empOf(id), l = C.leaveOn(d, id, ui.pobDate); return `<span class="badge">${esc(empName(e))} · ${esc(lvType(l?.type))} ${dates(l?.from, l?.to)}</span>`; }).join(' ')}</p></section>` : ''}
      <section class="card"><h2>${T('f.site')}</h2><div class="table-wrap"><table><thead><tr><th>${T('f.site')}</th><th>${T('f.country')}</th><th class="num">POB</th><th>${T('f.crew')}</th></tr></thead><tbody>
        ${c.lists.sites.map((s) => `<tr><td><b>${esc(L(s.name))}</b> <span class="badge">${esc(grpT(s.group || s.kind))}</span></td><td>${esc(s.country)}</td><td class="num"><b>${p.bySite[s.id] || 0}</b></td>
          <td class="small">${d.employees.filter((e) => { const en = d.ts[e.id]?.[ui.pobDate]; return en && C.codeDef(c, en.c)?.pob && (en.site || e.site) === s.id; }).map((e) => esc(empName(e))).join(', ')}</td></tr>`).join('')}
      </tbody></table></div></section>
      <section class="card"><div class="card-head"><h2>${T('sum.pobTitle')} · ${esc(per.from)} → ${esc(per.to)}</h2><span class="muted small">${T('k.peak')} ${pr.peak} (${esc(pr.peakDate || '—')}) · ${T('k.avg')} ${n1(pr.avg)}</span></div><div class="table-wrap">${pobTable(pr.series)}</div></section>`;
  }

  // ---------------- timesheet matrix
  function tsPeriod() {
    const s = ui.ts, c = co();
    const type = s.type || c.lists.periods.default;
    if (type === 'all') { const days = C.allTimeDays(data(), today()); return { type, from: days[0], to: days[days.length - 1], days }; }
    return type === 'custom' ? C.period('custom', s.anchor, { from: s.from || s.anchor, to: s.to || s.anchor }) : C.period(type, s.anchor, { weekStart: c.lists.periods.weekStart });
  }
  function tsEmployees() {
    const f = ui.ts, q = f.q.trim().toLowerCase();
    return data().employees.filter((e) => e.active !== false && (!f.role || e.role === f.role) && (!f.etype || e.type === f.etype) && (!f.site || e.site === f.site) && (!f.client || e.client === f.client)
      && C.matchesSearch(co(), data(), e, q, q ? tsPeriod().days : null));
  }
  function tsToolbar(withLock) {
    const c = co(), s = ui.ts, p = tsPeriod(), d = data();
    const locked = d.locks.find((l) => l.from === p.from && l.to === p.to);
    return `<select id="ts-type" aria-label="${T('ui.period')}">${['monthly', 'semi-monthly-16-15', 'semi-monthly-1-15', 'weekly', 'daily', 'custom', 'all'].map((x) => opt(x, T(`p.${x}`), s.type || c.lists.periods.default)).join('')}</select>
      <button class="btn icon" data-action="ts-shift" data-dir="-1" aria-label="previous"><span class="flip">◀</span></button>
      ${(s.type || c.lists.periods.default) === 'custom' ? `<input type="date" id="ts-from" value="${esc(s.from || p.from)}"><input type="date" id="ts-to" value="${esc(s.to || p.to)}">` : `<input type="date" id="ts-anchor" value="${esc(s.anchor)}" aria-label="${T('ui.period')}">`}
      <button class="btn icon" data-action="ts-shift" data-dir="1" aria-label="next"><span class="flip">▶</span></button>
      <select id="ts-role" aria-label="${T('f.role')}">${opt('', `${T('f.role')}: ${T('ui.all')}`, s.role)}${c.lists.roles.map((x) => opt(x, x, s.role)).join('')}</select>
      <select id="ts-etype" aria-label="${T('f.type')}">${opt('', `${T('f.type')}: ${T('ui.all')}`, s.etype)}${c.lists.employmentTypes.map((x) => opt(x, x, s.etype)).join('')}</select>
      <select id="ts-site" aria-label="${T('f.site')}">${opt('', `${T('f.site')}: ${T('ui.all')}`, s.site)}${c.lists.sites.map((x) => opt(x.id, L(x.name), s.site)).join('')}</select>
      <select id="ts-client" aria-label="${T('f.client')}">${opt('', `${T('f.client')}: ${T('ui.all')}`, s.client)}${c.lists.clients.map((x) => opt(x.code, x.code, s.client)).join('')}</select>
      <input id="ts-search" type="search" placeholder="${T('ui.search')}" value="${esc(s.q)}" aria-label="${T('ui.search')}">
      ${withLock && can('lock/add') && level() !== 'viewer' ? (locked ? `<button class="btn" data-action="ts-unlock">🔓 ${T('ts.unlock')}</button>` : `<button class="btn" data-action="ts-lock">🔒 ${T('ts.lock')}</button>`) : ''}
      <button class="btn" data-action="pdf" title="${T('pdf.title')}">📄</button><button class="btn" data-action="print">🖨</button>`;
  }
  function legend() {
    const c = co();
    const comboTxt = (x) => [codeT(x.status), ...x.allowances.map((k) => L(c.lists.bonusCodes.find((b) => b.code === k)?.name))].join(' + ');
    return `<div class="legend"><b>${T('ts.legend')}:</b>${c.lists.attendanceCodes.map((x) => `<span>${chip({ c: x.code })} ${esc(codeT(x.code))}</span>`).join('')}
      ${(c.lists.combos || []).map((x) => `<span>${chip({ c: x.status, b: x.allowances })} ${esc(comboTxt(x))}</span>`).join('')}
      <span>🏠 ${T('cty.IN')}</span><span>✈ ${T('cty.OUT')}</span>
      <span class="muted no-print">· ${T('ts.select')} (P · L=AL · S=SL · O=OFF · B=AB · U=UL)</span></div>`;
  }
  function viewTimesheet() {
    const c = co(), d = data(), p = tsPeriod(), emps = tsEmployees(), t = today();
    const lock = d.locks.find((l) => l.from <= p.to && l.to >= p.from);
    const selKey = new Set((ui.sel?.cells || []).map((x) => `${x.emp}|${x.date}`));
    const allLocked = p.days.every((x) => C.isLocked(d, x));
    return `${pageHead(T('nav.timesheet'), `${esc(fmtDate(p.from))} → ${esc(fmtDate(p.to))} · ${p.days.length} · ${emps.length} 👷`, tsToolbar(true))}
      ${lock ? `<div class="lock-banner">🔒 ${T('ts.locked', { by: esc(lock.by), at: esc(String(lock.at).slice(0, 10)) })} (${esc(lock.from)} → ${esc(lock.to)})</div>` : ''}
      ${legend()}
      ${canEdit() ? brushBar() + rangeForm() : ''}
      ${jumpBar(p)}
      <section class="card flush"><div class="matrix-wrap" tabindex="0"><table class="matrix ${allLocked ? 'locked' : ''}" role="grid" aria-rowcount="${emps.length + 1}">
        <thead><tr><th class="sticky-1">${T('f.empNo')}</th><th class="sticky-2">${T('f.name')} <span class="muted micro">/ ${T('ts.wbsRow')}</span></th>
          ${p.days.map((x) => { const w = C.D.dow(x); return `<th data-day="${x}" class="${w === 5 || w === 6 ? 'we' : ''} ${x === t ? 'today' : ''}">${x.slice(8)}<span class="dow">${esc(dowShort(x))}</span></th>`; }).join('')}
          <th>P</th></tr></thead>
        <tbody>${emps.map((e) => {
          const row = d.ts[e.id] || {};
          let pCount = 0;
          const cells = p.days.map((x) => {
            const en = row[x]; if (en?.c === 'P') pCount++;
            const w = C.D.dow(x);
            const lk = C.isLocked(d, x);
            const lvx = !en && C.leaveOn(d, e.id, x);
            return `<td class="${lk ? '' : 'cell'} ${w === 5 || w === 6 ? 'we' : ''} ${x === t ? 'today' : ''} ${selKey.has(`${e.id}|${x}`) ? 'sel' : ''} ${lvx ? 'on-leave' : ''}" data-emp="${esc(e.id)}" data-date="${x}" title="${esc(empName(e))} · ${x}${en ? ` · ${esc(C.encodeCell(en))}` : ''}${lvx ? ` · 🌴 ${esc(lvType(lvx.type))}` : ''}">${chip(en)}${dots(en)}${lvx ? `<span class="chip leave-ghost" data-leave-day>${esc(C.statusSym(c, C.leaveTypeOf(c, lvx.type).code))}</span>` : ''}</td>`;
          }).join('');
          const wbsCells = p.days.map((x) => {
            const en = row[x], w = C.D.dow(x), lk = C.isLocked(d, x);
            const mv = C.isMoveDay(co(), en);
            return `<td class="wbs ${lk ? '' : 'wcell'} ${w === 5 || w === 6 ? 'we' : ''} ${mv ? 'move' : ''}" data-wbs-emp="${esc(e.id)}" data-wbs-date="${x}" ${mv ? `title="⇄ ${esc(T('rep.moves'))}"` : ''}>${mv ? '⇄ ' : ''}${esc(en?.wbs || '')}</td>`;
          }).join('');
          return `<tr data-emp="${esc(e.id)}"><td class="sticky-1" rowspan="2">${esc(e.empNo)}</td><td class="sticky-2" rowspan="2" title="${esc(e.position || e.role)} · ${esc(e.type)} · ${esc(siteName(e.site))}">${esc(empName(e))}<div class="micro muted">${esc(e.position || '')}</div></td>${cells}<td class="num" rowspan="2"><b>${pCount}</b></td></tr>
            <tr class="wbs-row" data-wbs-of="${esc(e.id)}">${wbsCells}</tr>`;
        }).join('')}</tbody></table>
        ${ui.sel && ui.sel.cells.length > 1 && canEdit() ? `<div class="fillbar no-print"><b>${T('ts.fill')} (${ui.sel.cells.length})</b>${c.lists.attendanceCodes.map((x) => `<button class="btn sm" data-action="fill" data-code="${x.code}">${chip({ c: x.code })}</button>`).join('')}<button class="btn sm danger" data-action="fill" data-code="">${T('ts.clear')}</button></div>` : ''}
      </div></section>`;
  }
  // ---------------- jump to day: scroll the grid so that day's column sits right after the sticky ID / name columns
  function jumpBar(p) {
    const t = today();
    const pick = p.days.length <= 62
      ? `<select id="ts-jump" aria-label="${T('ts.jump')}"><option value="">—</option>${p.days.map((x) => opt(x, `${x.slice(8)} · ${dowShort(x)}${x === t ? ` · ${T('ui.today')}` : ''}`, '')).join('')}</select>`
      : `<input type="date" id="ts-jump" min="${esc(p.from)}" max="${esc(p.to)}" aria-label="${T('ts.jump')}">`;
    return `<div class="toolbar no-print jumpbar" data-testid="jumpbar"><label class="row"><span class="small">📍 ${T('ts.jump')}</span>${pick}</label>
      <button class="btn sm" data-action="ts-jump-edge" data-edge="first" title="${T('ts.first')}" aria-label="${T('ts.first')}"><span class="flip">⏮</span></button>
      <button class="btn sm" data-action="ts-jump-today">📅 ${T('ui.today')}</button>
      <button class="btn sm" data-action="ts-jump-edge" data-edge="last" title="${T('ts.last')}" aria-label="${T('ts.last')}"><span class="flip">⏭</span></button></div>`;
  }
  function jumpToDay(date) {
    const mw = $('.matrix-wrap'), th = mw?.querySelector(`thead th[data-day="${date}"]`);
    if (!th) return false;
    const rtl = getComputedStyle(mw).direction === 'rtl';
    // LTR: the column's left edge goes right after the sticky ID / name columns; RTL: its right edge goes right before them.
    // Measured twice: the sticky columns only settle at their stuck place once the grid has scrolled.
    for (let i = 0; i < 2; i++) {
      const sticky = [...mw.querySelectorAll('thead th.sticky-1, thead th.sticky-2')].map((x) => x.getBoundingClientRect());
      const r = th.getBoundingClientRect();
      mw.scrollLeft += rtl ? r.right - Math.min(...sticky.map((x) => x.left)) : r.left - Math.max(...sticky.map((x) => x.right));
    }
    mw.querySelectorAll('.jumped').forEach((el) => el.classList.remove('jumped'));
    const cells = [th, ...mw.querySelectorAll(`td[data-date="${date}"], td[data-wbs-date="${date}"]`)];
    cells.forEach((el) => { void el.offsetWidth; el.classList.add('jumped'); });
    setTimeout(() => cells.forEach((el) => el.classList.remove('jumped')), 2000);
    const sel = $('#ts-jump'); if (sel) sel.value = date;
    return true;
  }
  function brushBar() {
    const c = co(), s = ui.ts;
    return `<div class="toolbar no-print brushbar"><label class="row"><span class="small">🖌 ${T('ts.brush')}</span>
      <select id="ts-brush">${opt('edit', T('ts.brushEdit'), s.brush)}${opt('cycle', T('ts.brushCycle'), s.brush)}${opt('clear', T('ts.brushClear'), s.brush)}${C.symbolColumns(c).map((x) => opt(x, x, s.brush)).join('')}</select></label>
      <input id="ts-brush-wbs" class="mono" style="max-width:140px" placeholder="${T('ts.brushWbs')}" value="${esc(s.brushWbs)}"></div>`;
  }
  function rangeForm() {
    const c = co(), r = ui.rng, emps = data().employees.filter((e) => e.active !== false);
    return `<details class="card no-print" data-testid="range-form" ${ui.rngOpen === false ? '' : 'open'}><summary><b>➕ ${T('rng.title')}</b></summary><div class="grid4" style="margin-top:12px">
      <label class="field span2"><span>${T('f.name')} / ${T('f.empNo')}</span><select id="rng-emp">${opt('', '—', r.emp)}${emps.map((e) => opt(e.id, `${e.empNo} · ${empName(e)}`, r.emp)).join('')}</select></label>
      <label class="field"><span>${T('ui.from')}</span><input type="date" id="rng-from" value="${esc(r.from || today())}"></label>
      <label class="field"><span>${T('ui.to')}</span><input type="date" id="rng-to" value="${esc(r.to || r.from || today())}"></label>
      <label class="field"><span>${T('ci.code')}</span><select id="rng-code">${C.symbolColumns(c).map((x) => opt(x, x, r.code)).join('')}</select></label>
      <label class="field"><span>WBS</span><input id="rng-wbs" class="mono" list="wbs-list" value="${esc(r.wbs)}"></label>
      <label class="field"><span>${T('f.size')}</span><select id="rng-size">${opt('', '—', r.size)}${c.lists.sizes.map((x) => opt(x, x, r.size)).join('')}</select></label>
      <label class="field"><span>${T('f.revenue')}</span><input type="number" step="any" id="rng-rev" value="${esc(r.rev)}"></label>
      <label class="field span2"><span>${T('ui.notes')}</span><input id="rng-note" value="${esc(r.note)}"></label>
      <div class="field"><span>&nbsp;</span><button class="btn primary" data-action="range-save">💾 ${T('rng.save')}</button></div>
    </div>${r.emp ? `${smartDatalist(r.emp, r.from || today())}${!r.wbs ? fillChip(r.emp, r.from || today(), '', 'rng-suggest') : ''}` : wbsDatalist()}</details>`;
  }
  const wbsDatalist = () => `<datalist id="wbs-list">${co().lists.sites.filter((x) => x.wbs).flatMap((x) => String(x.wbs).split(/[\s,;]+/).filter(Boolean).map((w) => `<option value="${esc(w)}">${esc(L(x.name))}${x.client ? ` · ${esc(x.client)}` : ''}</option>`)).join('')}</datalist>`;
  function brushApply(empId, date) {
    const c = co(), d = data(), e = C.empById(d, empId), cur = d.ts[empId]?.[date];
    const mode = ui.ts.brush;
    let sym = mode === 'clear' ? '' : mode === 'cycle' ? C.cycleCode(c, cur ? C.companyCode(c, cur) : '') : mode;
    if (!sym) return act('ts/set', { emp: empId, date, entry: null });
    const parsed = C.parseCompanyCode(c, sym);
    if (!parsed) return toast(`⚠ ${sym}`, 'bad');
    const wbs = ui.ts.brushWbs.trim() || cur?.wbs || '';
    const site = (wbs && C.siteByWbs(c, wbs)?.id) || cur?.site || e?.site;
    const dr = { c: parsed.c, b: parsed.b, site, wbs, size: cur?.size || '', revenue: cur?.revenue ?? '', note: cur?.note || '' };
    return act('ts/set', { emp: empId, date, entry: cleanEntry(c, e, dr) });
  }
  function openEditor(empId, date, el, focusWbs) {
    const en = data().ts[empId]?.[date];
    const r = el.getBoundingClientRect();
    ui.editor = { emp: empId, date, x: r.left, y: r.bottom + 6, draft: en ? { c: en.c, cty: en.cty, site: en.site, b: [...(en.b || [])], note: en.note || '', wbs: en.wbs || '', size: en.size || '', revenue: en.revenue ?? '' } : { c: '', b: [], note: '', wbs: '', size: '', revenue: '', site: C.empById(data(), empId)?.site } };
    renderEditor();
    if (focusWbs) setTimeout(() => $('#ed-wbs')?.focus(), 0);
  }
  function renderEditor() {
    let root = $('#editor-root');
    if (!root) { root = document.createElement('div'); root.id = 'editor-root'; document.body.append(root); }
    const ed = ui.editor;
    if (!ed || route().page !== 'timesheet') { root.innerHTML = ''; return; }
    const c = co(), e = C.empById(data(), ed.emp), dr = ed.draft;
    const def = C.codeDef(c, dr.c);
    const w = Math.min(360, window.innerWidth - 24);
    const left = Math.max(12, Math.min(ed.x, window.innerWidth - w - 12));
    const top = Math.min(ed.y, window.innerHeight - 440);
    root.innerHTML = `<div class="cell-editor" style="left:${left}px;top:${Math.max(12, top)}px" role="dialog" aria-label="${esc(empName(e))} ${esc(ed.date)}">
      <div class="row"><b class="grow">${esc(empName(e))} <span class="mono muted">${esc(e?.empNo)}</span></b><span class="mono small">${esc(ed.date)}</span></div>
      <div class="code-grid">${c.lists.attendanceCodes.map((x) => `<button type="button" data-set-code="${x.code}" data-action="ed-code" aria-pressed="${dr.c === x.code}">${esc(x.symbol || x.code)}<br><small>${esc(codeT(x.code))}</small></button>`).join('')}</div>
      ${def?.trackCountry ? `<div class="seg" role="group" aria-label="${T('f.country')}">${['IN', 'OUT'].map((v) => `<button type="button" data-set-cty="${v}" data-action="ed-cty" aria-pressed="${(dr.cty || C.entryCountry(c, dr)) === v}">${v === 'IN' ? '🏠' : '✈'} ${T(`cty.${v}`)}</button>`).join('')}</div>` : ''}
      ${dr.c === 'P' ? `<label class="field"><span>${T('f.site')}</span><select id="ed-site">${c.lists.sites.map((s) => opt(s.id, L(s.name), dr.site || e?.site)).join('')}</select></label>` : ''}
      <div class="bonus-grid">${c.lists.bonusCodes.map((b) => { const ok = dr.c && C.bonusEligible(c, e, { ...dr, site: dr.site || e?.site }, b.code).ok; return `<button type="button" data-set-bonus="${b.code}" data-action="ed-bonus" aria-pressed="${dr.b.includes(b.code)}" ${ok ? '' : 'disabled'}>${allowLabel(b)}</button>`; }).join('')}</div>
      ${codePreview(dr)}
      <div class="grid3"><label class="field"><span>WBS</span><input id="ed-wbs" class="mono" list="wbs-list" value="${esc(dr.wbs)}" title="${esc(T('mv.hint'))}"></label>
        <label class="field"><span>${T('f.size')}</span><select id="ed-size">${opt('', '—', dr.size)}${c.lists.sizes.map((x) => opt(x, x, dr.size)).join('')}</select></label>
        <label class="field"><span>${T('f.revenue')}</span><input id="ed-rev" type="number" step="any" value="${esc(dr.revenue)}"></label></div>${smartDatalist(ed.emp, ed.date)}
      ${!dr.c ? fillChip(ed.emp, ed.date, dr.wbs, 'ed-suggest') : ''}
      <input id="ed-note" placeholder="${T('ui.notes')}" value="${esc(dr.note)}">
      <div class="row" style="justify-content:space-between"><button class="btn danger sm" data-action="cell-clear">${T('ts.clear')}</button><div class="row"><button class="btn sm" data-action="cell-cancel">${T('ui.cancel')}</button><button class="btn primary sm" data-action="cell-save">${T('ui.save')}</button></div></div>
    </div>`;    const box = root.firstElementChild; // place by real height so Save never falls off-screen
    if (box && !window.matchMedia('(max-width: 599px)').matches) box.style.top = `${Math.max(12, Math.min(ed.y, window.innerHeight - box.offsetHeight - 12))}px`;
  }
  function cleanEntry(c, e, dr) {
    const def = C.codeDef(c, dr.c);
    const out = { c: dr.c, b: dr.b.filter((b) => C.bonusEligible(c, e, { ...dr, site: dr.site || e?.site }, b).ok) };
    if (def?.trackCountry) out.cty = dr.cty || C.entryCountry(c, dr);
    if (def?.pob) out.site = dr.site || e?.site;
    if (dr.note) out.note = dr.note;
    if (dr.wbs) out.wbs = String(dr.wbs).trim();
    if (dr.size) out.size = dr.size;
    if (dr.revenue !== '' && dr.revenue != null && !Number.isNaN(Number(dr.revenue))) out.revenue = Number(dr.revenue);
    return out;
  }

  // ---------------- summary
  function viewSummary() {
    const c = co(), d = data(), p = tsPeriod(), emps = tsEmployees();
    const codes = C.symbolColumns(c), bonus = c.lists.bonusCodes.map((x) => `allow:${x.code}`);
    const cols = [...codes, 'AL_IN', 'AL_OUT', 'UL_IN', 'UL_OUT', 'worked', 'paid', 'unpaid', 'blank', ...bonus, 'rate'];
    const sAL = C.statusSym(c, 'AL'), sUL = C.statusSym(c, 'UL');
    const head = { AL_IN: `${sAL} 🏠`, AL_OUT: `${sAL} ✈`, UL_IN: `${sUL} 🏠`, UL_OUT: `${sUL} ✈`, worked: T('ts.worked'), paid: T('ts.paid'), unpaid: T('ts.unpaid'), blank: T('ts.blank'), rate: T('ts.rate'),
      ...Object.fromEntries(c.lists.bonusCodes.map((b) => [`allow:${b.code}`, `Σ ${b.symbol}`])) };
    const tot = Object.fromEntries(cols.map((k) => [k, 0]));
    const val = (tt, k) => (codes.includes(k) ? tt.symbols[k] || 0 : k.startsWith('allow:') ? tt.bonus[k.slice(6)] || 0 : k === 'AL_IN' ? tt.country.AL?.IN ?? 0 : k === 'AL_OUT' ? tt.country.AL?.OUT ?? 0 : k === 'UL_IN' ? tt.country.UL?.IN ?? 0 : k === 'UL_OUT' ? tt.country.UL?.OUT ?? 0
      : bonus.includes(k) ? tt.bonus[k] : k === 'rate' ? null : tt[k]);
    let invalid = 0;
    const rows = emps.map((e) => {
      const tt = C.totals(c, d, e.id, p.days);
      invalid += tt.bonusInvalid.length;
      return `<tr data-emp="${esc(e.id)}"><td class="mono">${esc(e.empNo)}</td><td>${esc(empName(e))}</td><td><span class="badge">${esc(e.type)}</span></td>${cols.map((k) => {
        if (k === 'rate') return `<td class="num" data-col="rate">${pct(tt.attendanceRate)}</td>`;
        const v = val(tt, k); tot[k] += v;
        return `<td class="num" data-col="${k}">${v}</td>`;
      }).join('')}</tr>`;
    }).join('');
    const pr = C.pobRange(c, d, p.days.filter((x) => x <= today()));
    return `${pageHead(T('nav.summary'), `${esc(fmtDate(p.from))} → ${esc(fmtDate(p.to))}`, `${tsToolbar(false)}<button class="btn" data-export="summary:xls">⬇ Excel</button><button class="btn" data-export="summary:csv">⬇ CSV</button>`)}
      <div class="report-head">${logo()}<div class="grow">${brandName()}<div class="small">${T('sum.title')} · ${esc(p.from)} → ${esc(p.to)}</div></div><span class="badge">${emps.length} 👷</span></div>
      ${invalid ? `<div class="lock-banner">⚠ ${T('ts.invalid')}: ${invalid}</div>` : ''}
      <section class="card flush"><div class="table-wrap"><table><thead><tr><th>${T('f.empNo')}</th><th>${T('f.name')}</th><th>${T('f.type')}</th>${cols.map((k) => `<th class="num">${esc(head[k] || k)}</th>`).join('')}</tr></thead>
        <tbody>${rows}</tbody><tfoot><tr><td colspan="3">${T('ui.total')}</td>${cols.map((k) => `<td class="num">${k === 'rate' ? '' : tot[k]}</td>`).join('')}</tr></tfoot></table></div></section>
      <section class="card"><div class="card-head"><h2>${T('sum.pobTitle')}</h2><span class="small muted">${T('k.peak')} ${pr.peak} · ${T('k.avg')} ${n1(pr.avg)}</span></div><div class="table-wrap">${pobTable(pr.series)}</div></section>`;
  }

  // ---------------- analytics (FTS): jobs by size, by client & revenue, crew activity by selected company codes
  function viewAnalytics() {
    const c = co(), d = data(), p = tsPeriod(), emps = tsEmployees();
    const all = C.symbolColumns(c);
    const codes = ui.an.codes || [...(c.lists.combos || []).map((x) => x.symbol), C.statusSym(c, 'P'), C.statusSym(c, 'AL')].filter((x, i, a) => all.includes(x) && a.indexOf(x) === i);
    const a = C.analytics(c, d, p.days, { codes, emps });
    const tbl = (id, rows) => `<div class="table-wrap"><table data-testid="${id}"><thead><tr><th></th><th class="num">${T('an.jobs')}</th><th class="num">${T('an.crewUnits')}</th><th class="num">${T('f.revenue')}</th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td><b><bdi dir="ltr">${esc(r.label)}</bdi></b></td><td class="num">${r.jobs}</td><td class="num">${r.crew}</td><td class="num">${r.revenue ? money(r.revenue) : '—'}</td></tr>`).join('') || `<tr><td colspan="4" class="muted">${T('empty.none')}</td></tr>`}</tbody></table></div>`;
    return `${pageHead(`📈 ${T('nav.analytics')}`, `${esc(fmtDate(p.from))} → ${esc(fmtDate(p.to))}`, tsToolbar(false))}
      <section class="grid-cards"><div class="card"><h2>📏 ${T('an.size')}</h2>${tbl('an-size', a.bySize)}</div><div class="card"><h2>🏢 ${T('an.client')}</h2>${tbl('an-client', a.byClient)}</div></section>
      <section class="card stack"><div class="card-head"><h2>👷 ${T('an.crew')}</h2><div class="row"><button class="btn sm" data-action="an-all">${T('an.all')}</button><button class="btn sm" data-action="an-none">${T('an.none')}</button></div></div>
        <div class="bonus-grid">${all.map((x) => `<button type="button" data-action="an-code" data-code="${esc(x)}" aria-pressed="${codes.includes(x)}">${esc(x)}</button>`).join('')}</div>
        <div class="table-wrap"><table data-testid="an-crew"><thead><tr><th>${T('f.empNo')}</th><th>${T('f.name')}</th>${codes.map((x) => `<th class="num">${esc(x)}</th>`).join('')}<th class="num">${T('an.selected')}</th><th class="num">${T('an.workDays')}</th></tr></thead><tbody>
          ${a.crew.sort((x, y) => y.selected - x.selected).map((r) => `<tr data-emp="${esc(r.emp.id)}"><td class="mono">${esc(r.emp.empNo)}</td><td>${esc(empName(r.emp))}</td>${codes.map((x) => `<td class="num">${r.counts[x] || 0}</td>`).join('')}<td class="num" data-col="selected"><b>${r.selected}</b></td><td class="num">${r.workDays}</td></tr>`).join('')}
        </tbody></table></div></section>`;
  }

  // ---------------- people
  // ---------------- ERP stage 2: crew certificates & leave
  const canC = (type) => isMgmt() && level() !== 'viewer' && !C.pageReadOnly(dept(), 'crew') && can(type);
  const reads = (col) => { const r = C.DEPT_DEF[C.deptOf({ dept: dept() })]?.read; return !isMgmt() || r === '*' || (r || []).includes(col); };
  // Departments with a limited view (ops) see availability and status only, not the details.
  const limitedC = () => isMgmt() && !!C.DEPT_DEF[C.deptOf({ dept: dept() })]?.limited;
  const CC_TONE = { expired: 'bad', d7: 'bad', d30: 'warn', d60: 'info', ok: 'good', none: '' };
  const LV_TONE = { Pending: 'warn', Approved: 'good', Rejected: 'bad', Cancelled: '' };
  const ccBadge = (c) => { const s = C.ccertState(c, today()); return `<span class="badge ${CC_TONE[s]}" data-cc-state="${s}">${T(`cc.st.${s}`)}</span>`; };
  const lvBadge = (l) => `<span class="badge ${LV_TONE[l.status] || ''}" data-lv-status="${esc(l.status)}">${T(`lv.st.${l.status}`)}</span>`;
  const lvType = (k) => L(C.leaveTypeOf(co(), k).name);
  const empOf = (id) => C.empById(data(), id);
  const dates = (a, b) => `<bdi class="mono nowrap" dir="ltr">${esc(a || '')}${b && b !== a ? ` → ${esc(b)}` : ''}</bdi>`;
  const stamp = (at) => esc(String(at || '').replace('T', ' ').slice(0, 16));
  const crewIssueText = (x, e) => T(`dp.iss.${x.kind}`, { name: empName(e), from: x.leave?.from, to: x.leave?.to, kind: x.cert?.kind, date: x.cert?.expires });
  function leaveTable(list, { person = true, actions = true } = {}) {
    if (!list.length) return `<div class="empty">${T('lv.none')}</div>`;
    const c = co(), d = data(), lim = limitedC();
    return `<div class="table-wrap"><table data-testid="leave-table"><thead><tr>${person ? `<th>${T('cc.person')}</th>` : ''}<th>${T('lv.type')}</th><th>${T('lv.from')} → ${T('lv.to')}</th><th class="num">${T('lv.days')}</th><th>${T('lv.status')}</th>${lim ? '' : `<th>${T('lv.note')}</th>`}${actions && !lim ? '<th></th>' : ''}</tr></thead><tbody>
      ${list.map((l) => { const e = empOf(l.emp), clash = C.leaveClashes(c, d, l); return `<tr data-leave="${esc(l.id)}">${person ? `<td><b>${esc(empName(e) || l.emp)}</b> <span class="mono small muted">${esc(e?.empNo || '')}</span></td>` : ''}<td>${esc(lvType(l.type))}</td><td>${dates(l.from, l.to)}</td><td class="num">${C.leaveDays(l)}</td>
        <td>${lvBadge(l)}${lim ? '' : l.decidedBy ? `<div class="micro muted">${esc(T('lv.decided', { status: T(`lv.st.${l.status}`), by: l.decidedBy, at: stamp(l.decidedAt) }))}</div>` : l.requestedBy ? `<div class="micro muted">${esc(T('lv.requested', { by: l.requestedBy, at: stamp(l.requestedAt) }))}</div>` : ''}${clash.length && ['Pending', 'Approved'].includes(l.status) ? `<div class="small bad-text" data-clash>⚠ ${esc(T('lv.clash', { wbs: clash.map((j) => j.wbs).join(', ') }))}</div>` : ''}</td>
        ${lim ? '' : `<td class="small">${esc(l.note || '')}${l.decisionNote ? `<div class="muted">${esc(l.decisionNote)}</div>` : ''}</td>`}
        ${actions && !lim ? `<td class="nowrap">${l.status === 'Pending' && canC('leave/decide') ? `<button class="btn sm primary" data-action="lv-decide" data-id="${esc(l.id)}" data-v="Approved">✓ ${T('lv.approve')}</button> <button class="btn sm danger" data-action="lv-decide" data-id="${esc(l.id)}" data-v="Rejected">✕ ${T('lv.reject')}</button>` : ''}${l.status === 'Approved' && canC('leave/decide') ? `<button class="btn sm" data-action="lv-decide" data-id="${esc(l.id)}" data-v="Cancelled">${T('lv.cancel')}</button>` : ''}${canC('leave/save') ? ` <button class="btn sm ghost" data-action="lv-open" data-id="${esc(l.id)}" aria-label="${T('ui.edit')}">✎</button>` : ''}</td>` : ''}</tr>`; }).join('')}</tbody></table></div>`;
  }
  function ccTable(list, { person = true } = {}) {
    if (!list.length) return `<div class="empty">${T('cc.none')}</div>`;
    const edit = canC('ccert/save'), lim = limitedC();
    if (lim) return `<div class="table-wrap"><table data-testid="ccert-table" data-limited><thead><tr>${person ? `<th>${T('cc.person')}</th>` : ''}<th>${T('cc.kind')}</th><th>${T('cc.expires')}</th><th>${T('lv.status')}</th></tr></thead><tbody>
      ${list.map((x) => { const e = empOf(x.emp); return `<tr data-ccert="${esc(x.id)}">${person ? `<td><b>${esc(empName(e) || x.emp)}</b> <span class="mono small muted">${esc(e?.empNo || '')}</span></td>` : ''}<td>${esc(x.kind)}</td><td class="mono">${esc(x.expires || '')}</td><td>${ccBadge(x)}</td></tr>`; }).join('')}</tbody></table></div>`;
    return `<div class="table-wrap"><table data-testid="ccert-table"><thead><tr>${person ? `<th>${T('cc.person')}</th>` : ''}<th>${T('cc.kind')}</th><th>${T('cc.number')}</th><th>${T('cc.issuer')}</th><th>${T('cc.issued')}</th><th>${T('cc.expires')}</th><th>${T('lv.status')}</th><th>${T('cc.files')}</th></tr></thead><tbody>
      ${list.map((x) => { const e = empOf(x.emp); return `<tr class="${edit ? 'click' : ''}" ${edit ? `data-action="cc-open" data-id="${esc(x.id)}"` : ''} data-ccert="${esc(x.id)}">${person ? `<td><b>${esc(empName(e) || x.emp)}</b> <span class="mono small muted">${esc(e?.empNo || '')}</span></td>` : ''}<td>${esc(x.kind)}</td><td class="mono">${esc(x.number || '')}</td><td>${esc(x.issuer || '')}</td><td class="mono">${esc(x.issued || '')}</td><td class="mono">${esc(x.expires || '')}</td><td>${ccBadge(x)}${x.submitted?.photo && !x.submitted.checked ? ` <span class="badge warn" data-testid="cc-photo-new">📷 ${T('cc.photoNew')}</span>` : ''}</td><td data-action="noop">${filesLinks(x.files)}</td></tr>`; }).join('')}</tbody></table></div>`;
  }
  function viewCrew() {
    const c = co(), d = data(), s = ui.crew;
    const tabs = [reads('leaves') && 'leave', reads('crewCerts') && 'certs', reads('leaves') && !limitedC() && 'balance'].filter(Boolean);
    if (!tabs.includes(s.tab)) s.tab = tabs[0];
    const q = s.q.toLowerCase();
    const match = (empId) => { if (!q) return true; const e = empOf(empId); return [e?.empNo, e?.name?.en, e?.name?.ar].some((x) => String(x || '').toLowerCase().includes(q)); };
    const al = C.alertsForDept(C.alerts(c, d, today()), dept()).filter((a) => ['ccert', 'leave'].includes(a.kind));
    let body = '', tools = '';
    if (s.tab === 'leave') {
      const order = { Pending: 0, Approved: 1, Rejected: 2, Cancelled: 3 };
      const list = (d.leaves || []).filter((l) => match(l.emp) && (!s.status || l.status === s.status)).sort((a, b) => order[a.status] - order[b.status] || String(b.from).localeCompare(String(a.from)));
      tools = `<select id="crew-status" aria-label="${T('lv.status')}">${opt('', T('lv.all'), s.status)}${C.LEAVE_STATUSES.map((x) => opt(x, T(`lv.st.${x}`), s.status)).join('')}</select>${canC('leave/save') ? `<button class="btn primary" data-action="lv-new" data-testid="lv-new">＋ ${T('lv.new')}</button>` : ''}`;
      body = leaveTable(list);
    } else if (s.tab === 'certs') {
      const rank = { expired: 0, d7: 1, d30: 2, d60: 3, ok: 4, none: 5 };
      const list = d.employees.filter((e) => e.active !== false && match(e.id)).flatMap((e) => { const cur = C.crewCertsOf(d, e.id); return [...cur, ...(d.crewCerts || []).filter((x) => x.emp === e.id && x.submitted?.photo && !x.submitted.checked && !cur.includes(x))]; }).filter((x) => !s.status || C.ccertState(x, today()) === s.status).sort((a, b) => rank[C.ccertState(a, today())] - rank[C.ccertState(b, today())] || String(a.expires || '9').localeCompare(String(b.expires || '9')));
      tools = `<select id="crew-status" aria-label="${T('lv.status')}">${opt('', T('lv.all'), s.status)}${['expired', 'd7', 'd30', 'd60', 'ok', 'none'].map((x) => opt(x, T(`cc.st.${x}`), s.status)).join('')}</select>${canC('ccert/import') ? `<button class="btn" data-action="imp-open" data-what="ccert" data-testid="cc-import">📥 ${T('cc.import')}</button>` : ''}${canC('ccert/save') ? `<button class="btn primary" data-action="cc-new" data-testid="cc-new">＋ ${T('cc.new')}</button>` : ''}`;
      body = ccTable(list);
    } else {
      const yr = Number(s.year) || Number(today().slice(0, 4));
      const rows = d.employees.filter((e) => e.active !== false && match(e.id)).map((e) => ({ e, b: C.leaveBalance(c, d, e, yr) }));
      tools = `<label class="row small">${T('lv.year')} <input type="number" id="crew-year" min="2000" max="2100" value="${yr}" style="width:96px"></label>`;
      body = `<div class="table-wrap"><table data-testid="balance-table"><thead><tr><th>${T('cc.person')}</th><th class="num">${T('lv.entitlement')}</th><th class="num">${T('lv.taken')}</th><th class="num">${T('lv.pending')}</th><th class="num">${T('lv.remaining')}</th><th class="num">${T('lv.other')}</th></tr></thead><tbody>
        ${rows.map(({ e, b }) => `<tr data-balance="${esc(e.id)}"><td><b>${esc(empName(e))}</b> <span class="mono small muted">${esc(e.empNo)}</span></td><td class="num">${b.entitlement}</td><td class="num">${b.taken}</td><td class="num">${b.pending}</td><td class="num"><b class="${b.remaining < 0 ? 'bad-text' : ''}">${b.remaining}</b></td><td class="num">${b.other}</td></tr>`).join('')}</tbody></table></div>`;
    }
    const tabBtns = tabs.map((k) => `<button type="button" data-action="crew-tab" data-v="${k}" aria-pressed="${s.tab === k}">${T(k === 'leave' ? 'lv.title' : k === 'certs' ? 'cc.title' : 'lv.balance')}</button>`).join('');
    return `${pageHead(`🪪 ${T('nav.crew')}`, `${(d.leaves || []).filter((l) => l.status === 'Pending').length} ${T('lv.st.Pending')} · ${d.employees.filter((e) => C.leaveOn(d, e.id, today())).length} ${T('lv.onLeave')}`, `<input id="crew-q" type="search" placeholder="${T('ui.search')}" value="${esc(s.q)}">${tools}`)}
      <div class="seg no-print" role="group">${tabBtns}</div>
      ${al.length ? `<section class="grid-cards">${alertsCard(al, 6)}</section>` : ''}
      <section class="card flush" data-testid="crew-body">${body}</section>`;
  }
  function leaveModal(m) {
    const c = co(), d = data(), x = m.draft, tech = !isMgmt();
    const e = empOf(x.emp), b = e ? C.leaveBalance(c, d, e, Number(String(x.from || today()).slice(0, 4))) : null;
    const ok = C.D.valid(x.from) && C.D.valid(x.to) && x.from <= x.to;
    const clash = ok && x.emp ? C.leaveClashes(c, d, x) : [];
    const people = d.employees.filter((p) => p.active !== false);
    return `<div class="modal" role="dialog" data-testid="leave-modal"><div class="card-head"><h2>🌴 ${tech ? T('lv.request') : esc(m.isNew ? T('lv.new') : empName(e))}</h2><button class="btn ghost icon" data-action="modal-close">✕</button></div>
      <div class="grid3">${tech ? '' : `<label class="field"><span>${T('cc.person')}</span><select id="lv-emp" data-m="emp" data-rerender>${opt('', '—', x.emp)}${people.map((p) => opt(p.id, `${p.empNo} · ${empName(p)}`, x.emp)).join('')}</select></label>`}
        <label class="field"><span>${T('lv.type')}</span><select id="lv-type" data-m="type" data-rerender>${(c.lists.leaveTypes || []).map((t) => opt(t.key, L(t.name), x.type)).join('')}</select></label>
        <label class="field"><span>${T('lv.from')}</span><input type="date" id="lv-from" data-m="from" data-rerender value="${esc(x.from || '')}"></label>
        <label class="field"><span>${T('lv.to')}</span><input type="date" id="lv-to" data-m="to" data-rerender value="${esc(x.to || '')}"></label>
        ${tech ? '' : `<label class="field"><span>${T('lv.status')}</span><select id="lv-status" data-m="status">${C.LEAVE_STATUSES.map((s) => opt(s, T(`lv.st.${s}`), x.status)).join('')}</select></label>`}
        <label class="field span-all"><span>${T('lv.note')}</span><input id="lv-note" data-m="note" value="${esc(x.note || '')}"></label></div>
      <p class="small" data-testid="lv-summary">${ok ? `${T('lv.days')}: <b>${C.leaveDays(x)}</b>` : `<span class="bad-text">${T('lv.badDates')}</span>`}${b ? ` · ${T('lv.balance')} ${b.year}: ${T('lv.remaining')} <b>${b.remaining}</b> / ${b.entitlement}${b.pending ? ` (${T('lv.pending')} ${b.pending})` : ''}` : ''}</p>
      ${clash.length ? `<p class="small bad-text" data-clash>⚠ ${esc(T('lv.clash', { wbs: clash.map((j) => j.wbs).join(', ') }))}</p>` : ''}
      <div class="row" style="justify-content:space-between">${!m.isNew && canC('leave/delete') ? `<button class="btn danger" data-action="lv-delete">${T('ui.delete')}</button>` : '<span></span>'}<div class="row"><button class="btn" data-action="modal-close">${T('ui.cancel')}</button><button class="btn primary" data-action="lv-save" data-testid="lv-save">${tech ? T('lv.request') : T('ui.save')}</button></div></div></div>`;
  }
  function ccertModal(m) {
    const c = co(), d = data(), x = m.draft;
    const f = (k, label, type = 'text', extra = '') => `<label class="field"><span>${label}</span><input type="${type}" id="cc-${k}" data-m="${k}" value="${esc(x[k] ?? '')}" ${extra}></label>`;
    return `<div class="modal" role="dialog" data-testid="ccert-modal"><div class="card-head"><h2>🪪 ${esc(empName(empOf(x.emp)) || T('cc.new'))}</h2><button class="btn ghost icon" data-action="modal-close">✕</button></div>
      <datalist id="cc-kinds">${(c.lists.crewCertKinds || []).map((k) => `<option value="${esc(k)}">`).join('')}</datalist>
      <div class="grid3"><label class="field"><span>${T('cc.person')}</span><select id="cc-emp" data-m="emp">${opt('', '—', x.emp)}${d.employees.filter((p) => p.active !== false || p.id === x.emp).map((p) => opt(p.id, `${p.empNo} · ${empName(p)}`, x.emp)).join('')}</select></label>
        ${f('kind', T('cc.kind'), 'text', 'list="cc-kinds" required')}${f('number', T('cc.number'), 'text', 'class="mono"')}${f('issuer', T('cc.issuer'))}${f('issued', T('cc.issued'), 'date')}${f('expires', T('cc.expires'), 'date')}
        <label class="field span-all"><span>${T('cc.files')}</span><input type="file" id="cc-files" multiple accept=".pdf,image/*"></label></div>
      ${(x.files || []).length ? `<div class="row">${filesLinks(x.files)}</div>` : ''}
      ${x.submitted?.photo ? `<figure class="cc-photo" data-testid="cc-photo"><img src="${esc(x.submitted.photo)}" alt="${esc(`${x.kind || ''} · ${empName(empOf(x.emp))}`)}"><figcaption class="small muted">${esc(T('cc.photoSent', { by: x.submitted.by || '', at: String(x.submitted.at || '').slice(0, 16).replace('T', ' ') }))}${x.submitted.checked ? ` · <span class="badge good">${T('cc.photoChecked')}</span>` : canC('ccert/save') ? ` <button class="btn sm" data-action="cc-photo-ok" data-testid="cc-photo-ok">${T('cc.photoCheck')}</button>` : ''}</figcaption></figure>` : ''}
      <div class="row" style="justify-content:space-between">${!m.isNew && canC('ccert/delete') ? `<button class="btn danger" data-action="cc-delete">${T('ui.delete')}</button>` : '<span></span>'}<div class="row"><button class="btn" data-action="modal-close">${T('ui.cancel')}</button><button class="btn primary" data-action="cc-save" data-testid="cc-save">${T('ui.save')}</button></div></div></div>`;
  }
  /** Employee card: certificates and leave of the person (read rules of the department apply). */
  function empCrewSections(m) {
    if (m.isNew) return '';
    const c = co(), d = data(), e = m.draft, yr = Number(today().slice(0, 4));
    const certs = reads('crewCerts') ? `<fieldset class="stack sk-edit" data-testid="emp-ccerts"><legend>🪪 ${T('cc.title')}</legend>${ccTable((d.crewCerts || []).filter((x) => x.emp === e.id).sort((a, b) => String(a.kind).localeCompare(String(b.kind))), { person: false })}
      ${canC('ccert/save') ? `<div><button type="button" class="btn sm" data-action="cc-new" data-emp="${esc(e.id)}">＋ ${T('cc.new')}</button></div>` : ''}</fieldset>` : '';
    const b = C.leaveBalance(c, d, e, yr);
    const leave = reads('leaves') ? `<fieldset class="stack sk-edit" data-testid="emp-leave"><legend>🌴 ${T('lv.title')}${limitedC() ? '' : ` · <span class="small">${T('lv.balance')} ${yr}: ${T('lv.remaining')} <b>${b.remaining}</b> / ${b.entitlement}${b.pending ? ` · ${T('lv.pending')} ${b.pending}` : ''}</span>`}</legend>
      ${leaveTable((d.leaves || []).filter((l) => l.emp === e.id).sort((a, b2) => String(b2.from).localeCompare(String(a.from))).slice(0, 8), { person: false })}
      ${canC('leave/save') ? `<div><button type="button" class="btn sm" data-action="lv-new" data-emp="${esc(e.id)}">＋ ${T('lv.new')}</button></div>` : ''}</fieldset>` : '';
    return certs + leave;
  }
  const leaveTypesText = (list) => (list || []).map((t) => [t.key, t.name?.en || '', t.name?.ar || '', t.code || '', t.deduct ? 'yes' : 'no'].join(' | ')).join('\n');
  function parseLeaveTypes(text, old = []) {
    const out = String(text || '').split('\n').map((l) => l.split('|').map((x) => x.trim())).filter((p) => p[0]).map(([key, en, ar, code, ded]) => ({ ...(old.find((o) => o.key === key) || {}), key, name: { en: en || key, ar: ar || en || key }, code: (code || 'AL').toUpperCase(), deduct: /^(y|yes|true|1|نعم)$/i.test(ded || '') }));
    return out.length ? out : old;
  }
  /** Back to the employee card a certificate / leave form was opened from, else close. */
  const crewBack = (m) => { const e = m?.backEmp && empOf(m.backEmp); ui.modal = e ? { kind: 'emp', draft: C.clone(e) } : null; render(); };
  // ---------------- ERP stage 3: clients & CRM, finance & invoicing, payroll
  const curRun = () => { const runs = (data().payroll || []).slice().sort((a, b) => String(b.from).localeCompare(String(a.from))); return runs.find((r) => r.id === ui.pr.run) || runs[0] || null; };
  const ERP_MODALS = new Set(['contract', 'contact', 'activity', 'invoice']);
  const canF = (type, page) => isMgmt() && level() !== 'viewer' && !C.pageReadOnly(dept(), page || route().page) && can(type);
  const amt = (x, cur) => `${(Number(x) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${cur === '' ? '' : ` ${esc(cur || currency())}`}`;
  const clientName = (code) => L(C.clientOf(co(), code)?.name) || code || '—';
  const clientOpts = (sel, blank = true) => `${blank ? opt('', '—', sel) : ''}${co().lists.clients.map((x) => opt(x.code, `${x.code} · ${L(x.name)}`, sel)).join('')}`;
  const CT_TONE = { draft: '', closed: '', expired: 'bad', d30: 'warn', d60: 'info', active: 'good', open: 'good' };
  const INV_TONE = { draft: '', issued: 'info', partial: 'warn', paid: 'good', overdue: 'bad', cancelled: '' };
  const PR_TONE = { Draft: 'warn', Approved: 'info', Paid: 'good' };
  const ctBadge = (c) => { const s = C.contractState(c, today()); return `<span class="badge ${CT_TONE[s]}" data-ct-state="${s}">${T(`ct.st.${s}`)}</span>`; };
  const invBadge = (i) => { const s = C.invoiceState(i, today()); return `<span class="badge ${INV_TONE[s]}" data-inv-state="${s}">${T(`inv.st.${s}`)}</span>`; };
  const prBadge = (r) => `<span class="badge ${PR_TONE[r.status]}" data-pr-state="${r.status}">${T(`pr.st.${r.status}`)}</span>`;
  const unitText = (u) => T(`ct.u.${u}`);
  const tabsHtml = (key, tabs, cur) => `<div class="seg no-print" role="group">${tabs.map(([k, label]) => `<button type="button" data-action="${key}" data-v="${k}" aria-pressed="${cur === k}">${label}</button>`).join('')}</div>`;
  const kpiTile = (label, value, tone = '', testid = '') => `<div class="card kpi ${tone}" ${testid ? `data-testid="${testid}"` : ''}><div class="small muted">${label}</div><div class="kpi-v">${value}</div></div>`;

  // ---- Clients & CRM page
  function viewClients() {
    const c = co(), d = data(), s = ui.cl, td = today(), lim = limitedC();
    const tabs = [['clients', T('cr.tab.clients')], reads('contracts') && ['contracts', T('cr.tab.contracts')], reads('contacts') && ['contacts', T('cr.tab.contacts')], reads('activities') && ['activities', T('cr.tab.activities')]].filter(Boolean);
    if (!tabs.some(([k]) => k === s.tab)) s.tab = tabs[0][0];
    const q = s.q.toLowerCase(), byClient = (x) => !s.client || x.client === s.client;
    const hit = (...xs) => !q || xs.some((x) => String(x || '').toLowerCase().includes(q));
    let tools = `<input id="cl-q" type="search" placeholder="${T('cr.search')}" value="${esc(s.q)}"><select id="cl-client" aria-label="${T('cr.client')}">${opt('', T('cr.allClients'), s.client)}${c.lists.clients.map((x) => opt(x.code, `${x.code} · ${L(x.name)}`, s.client)).join('')}</select>`, body = '';
    if (s.tab === 'clients') {
      if (!c.lists.clients.length) body = `<div class="empty">${T('cr.noClients')} ${isAdmin() ? `<a href="#/m/settings">${T('setup.open')}</a>` : ''}</div>`;
      else {
        const ar = reads('invoices') ? C.receivables(c, d, td) : null;
        body = `<div class="table-wrap"><table data-testid="clients-table"><thead><tr><th>${T('cr.client')}</th><th>${T('cr.tab.contracts')}</th>${ar ? `<th class="num">${T('cr.openBal')}</th>` : ''}<th class="num">${T('cr.tab.contacts')}</th><th>${T('cr.lastAct')}</th><th>${T('cr.nextFollow')}</th><th></th></tr></thead><tbody>
          ${c.lists.clients.filter((x) => (!s.client || x.code === s.client) && hit(x.code, x.name?.en, x.name?.ar)).map((x) => {
            const cts = (d.contracts || []).filter((k) => k.client === x.code), acts = (d.activities || []).filter((a) => a.client === x.code);
            const last = acts.slice().sort((a, b) => String(b.date).localeCompare(String(a.date)))[0], next = acts.filter((a) => a.next && !a.done).sort((a, b) => a.next.localeCompare(b.next))[0];
            return `<tr data-client="${esc(x.code)}"><td><b>${esc(x.code)}</b> ${esc(L(x.name))}</td><td>${cts.length ? cts.map((k) => `<span class="mono small">${esc(k.code)}</span> ${ctBadge(k)}`).join('<br>') : '<span class="muted small">—</span>'}</td>${ar ? `<td class="num">${ar.byClient[x.code]?.total ? amt(ar.byClient[x.code].total) : '—'}</td>` : ''}<td class="num">${(d.contacts || []).filter((k) => k.client === x.code).length}</td><td class="small">${last ? `${esc(fmtDate(last.date))} · ${esc(T(`act.k.${last.kind}`))} · ${esc(last.subject || '')}` : '—'}</td><td class="small">${next ? `<span class="badge ${next.next <= td ? 'warn' : ''}">${esc(fmtDate(next.next))}</span> ${esc(next.subject || '')}` : '—'}</td><td><button class="btn sm" data-action="cl-pick" data-v="${esc(x.code)}">${T('al.open')}</button></td></tr>`;
          }).join('')}</tbody></table></div><p class="small muted">${T('cr.manageClients')}</p>`;
      }
    } else if (s.tab === 'contracts') {
      const list = (d.contracts || []).filter((k) => byClient(k) && hit(k.code, k.name, k.client, clientName(k.client))).sort((a, b) => String(a.client).localeCompare(String(b.client)) || String(a.code).localeCompare(String(b.code)));
      tools += `${canF('contract/import') ? `<button class="btn" data-action="imp-open" data-what="contracts" data-testid="ct-import">📥 ${T('ct.import')}</button>` : ''}${canF('contract/save') ? `<button class="btn primary" data-action="ct-new" data-testid="ct-new">＋ ${T('ct.new')}</button>` : ''}`;
      const edit = canF('contract/save');
      body = list.length ? `<div class="table-wrap"><table data-testid="contracts-table" ${lim ? 'data-limited' : ''}><thead><tr><th>${T('cr.client')}</th><th>${T('ct.code')}</th><th>${T('ct.name')}</th><th>${T('ct.start')} → ${T('ct.end')}</th><th>${T('ct.status')}</th>${lim ? '' : `<th class="num">${T('ct.value')}</th><th class="num">${T('ct.used')}</th><th class="num">${T('ct.rates')}</th>`}</tr></thead><tbody>
        ${list.map((k) => { const u = lim ? null : C.contractUsage(d, k); return `<tr class="${edit ? 'click' : ''}" ${edit ? `data-action="ct-open" data-id="${esc(k.id)}"` : ''} data-contract="${esc(k.id)}"><td>${esc(clientName(k.client))}</td><td class="mono"><b>${esc(k.code)}</b></td><td>${esc(k.name || '')}</td><td>${dates(k.start, k.end)}</td><td>${ctBadge(k)}</td>${lim ? '' : `<td class="num">${k.value ? amt(k.value, k.currency) : '—'}</td><td class="num">${u.pct === null ? '—' : `<span class="${u.pct >= 0.9 ? 'bad-text' : ''}">${Math.round(u.pct * 100)}%</span>`}</td><td class="num">${(k.rates || []).length}</td>`}</tr>`; }).join('')}</tbody></table></div>` : `<div class="empty">${T('ct.none')}</div>`;
    } else if (s.tab === 'contacts') {
      const list = (d.contacts || []).filter((k) => byClient(k) && hit(k.name, k.role, k.phone, k.email, clientName(k.client))).sort((a, b) => String(a.client).localeCompare(String(b.client)) || String(a.name).localeCompare(String(b.name)));
      tools += `${canF('contact/import') ? `<button class="btn" data-action="imp-open" data-what="contacts" data-testid="ctc-import">📥 ${T('ctc.import')}</button>` : ''}${canF('contact/save') ? `<button class="btn primary" data-action="ctc-new" data-testid="ctc-new">＋ ${T('ctc.new')}</button>` : ''}`;
      const edit = canF('contact/save');
      body = list.length ? `<div class="table-wrap"><table data-testid="contacts-table"><thead><tr><th>${T('cr.client')}</th><th>${T('ctc.name')}</th><th>${T('ctc.role')}</th><th>${T('ctc.phone')}</th><th>${T('ctc.email')}</th><th>${T('ui.notes')}</th></tr></thead><tbody>
        ${list.map((k) => `<tr class="${edit ? 'click' : ''}" ${edit ? `data-action="ctc-open" data-id="${esc(k.id)}"` : ''} data-contact="${esc(k.id)}"><td>${esc(clientName(k.client))}</td><td><b>${esc(k.name)}</b></td><td>${esc(k.role || '')}</td><td>${k.phone ? `<a href="tel:${esc(k.phone)}" data-action="noop" dir="ltr">${esc(k.phone)}</a>` : ''}</td><td>${k.email ? `<a href="mailto:${esc(k.email)}" data-action="noop">${esc(k.email)}</a>` : ''}</td><td class="small">${esc(k.notes || '')}</td></tr>`).join('')}</tbody></table></div>` : `<div class="empty">${T('ctc.none')}</div>`;
    } else {
      const list = (d.activities || []).filter((a) => byClient(a) && hit(a.subject, a.note, a.kind, clientName(a.client))).sort((a, b) => (a.next && !a.done ? 0 : 1) - (b.next && !b.done ? 0 : 1) || (a.next && !a.done && b.next && !b.done ? a.next.localeCompare(b.next) : String(b.date).localeCompare(String(a.date))));
      tools += canF('activity/save') ? `<button class="btn primary" data-action="act-new" data-testid="act-new">＋ ${T('act.new')}</button>` : '';
      const edit = canF('activity/save');
      body = list.length ? `<div class="table-wrap"><table data-testid="activities-table"><thead><tr><th>${T('act.date')}</th><th>${T('cr.client')}</th><th>${T('act.kind')}</th><th>${T('act.subject')}</th><th>${T('act.next')}</th><th>${T('act.done')}</th></tr></thead><tbody>
        ${list.map((a) => `<tr class="${edit ? 'click' : ''}" ${edit ? `data-action="act-open" data-id="${esc(a.id)}"` : ''} data-activity="${esc(a.id)}"><td class="mono">${esc(a.date)}</td><td>${esc(clientName(a.client))}</td><td>${esc(T(`act.k.${a.kind}`))}</td><td><b>${esc(a.subject || '')}</b>${a.note ? `<div class="small muted">${esc(a.note)}</div>` : ''}</td><td>${a.next ? `<span class="badge ${!a.done && a.next < td ? 'warn' : !a.done && a.next === td ? 'info' : ''}">${esc(a.next)}</span>` : '—'}</td><td data-action="noop">${edit ? `<input type="checkbox" data-act-done="${esc(a.id)}" ${a.done ? 'checked' : ''} aria-label="${T('act.done')}">` : a.done ? '✓' : ''}</td></tr>`).join('')}</tbody></table></div>` : `<div class="empty">${T('act.none')}</div>`;
    }
    const al = C.alertsForDept(C.alerts(c, d, td), dept()).filter((a) => ['contract', 'crm'].includes(a.kind));
    return `${pageHead(`🤝 ${T('nav.clients')}`, `${c.lists.clients.length} ${T('cr.tab.clients')} · ${(d.contracts || []).filter((k) => k.status === 'Active').length} ${T('ct.st.active')} · ${C.followUps(d, td).length} ${T('act.due')}`, tools)}
      ${tabsHtml('cl-tab', tabs, s.tab)}
      ${al.length ? `<section class="grid-cards">${alertsCard(al, 6)}</section>` : ''}
      <section class="card flush" data-testid="clients-body">${body}</section>`;
  }
  function contractModal(m) {
    const c = co(), d = data(), x = m.draft, f = (k, label, type = 'text', extra = '') => `<label class="field"><span>${label}</span><input type="${type}" id="ct-${k}" data-m="${k}" ${type === 'number' ? 'data-num' : ''} value="${esc(x[k] ?? '')}" ${extra}></label>`;
    const u = m.isNew ? null : C.contractUsage(d, x);
    return `<div class="modal wide" role="dialog" data-testid="contract-modal"><div class="card-head"><h2>📑 ${esc(x.code || T('ct.new'))}</h2><button class="btn ghost icon" data-action="modal-close">✕</button></div>
      <div class="grid4"><label class="field"><span>${T('cr.client')}</span><select id="ct-client" data-m="client">${clientOpts(x.client)}</select></label>
        ${f('code', T('ct.code'), 'text', 'class="mono" required')}${f('name', T('ct.name'))}<label class="field"><span>${T('ct.status')}</span><select data-m="status">${C.CONTRACT_STATUSES.map((k) => opt(k, T(`ct.s.${k}`), x.status)).join('')}</select></label>
        ${f('start', T('ct.start'), 'date')}${f('end', T('ct.end'), 'date')}${f('value', T('ct.value'), 'number', 'min="0" step="0.01"')}${f('paymentDays', T('ct.paymentDays'), 'number', `min="0" placeholder="${C.finCfg(c).paymentDays}"`)}
        ${f('currency', T('ct.currency'), 'text', 'class="mono" maxlength="3"')}<label class="field span-all"><span>${T('ui.notes')}</span><input data-m="notes" value="${esc(x.notes || '')}"></label></div>
      ${u && u.value ? `<p class="small">${T('ct.used')}: <b>${amt(u.used, x.currency)}</b> / ${amt(u.value, x.currency)} (${Math.round((u.pct || 0) * 100)}%)</p>` : ''}
      <fieldset class="stack"><legend>💲 ${T('ct.rates')}</legend><p class="small muted">${T('ct.ratesHelp')}</p>
        <div class="table-wrap"><table data-testid="rates-table"><thead><tr><th>${T('ct.item')}</th><th>${T('ct.unit')}</th><th>${T('ct.size')}</th><th class="num">${T('ct.price')}</th><th></th></tr></thead><tbody>
        ${(x.rates || []).map((r, i) => `<tr data-rate="${i}"><td><input data-m="rates.${i}.item" value="${esc(r.item || '')}" aria-label="${T('ct.item')}"></td><td><select data-m="rates.${i}.unit" aria-label="${T('ct.unit')}">${C.RATE_UNITS.map((k) => opt(k, unitText(k), r.unit)).join('')}</select></td><td><select data-m="rates.${i}.size" aria-label="${T('ct.size')}">${opt('', T('ct.anySize'), r.size || '')}${c.lists.sizes.map((z) => opt(z, z, r.size || '')).join('')}</select></td><td><input type="number" min="0" step="0.01" data-num data-m="rates.${i}.price" value="${esc(r.price ?? '')}" aria-label="${T('ct.price')}" class="num"></td><td><button type="button" class="btn ghost sm" data-action="ct-rate-del" data-i="${i}" aria-label="${T('ui.delete')}">✕</button></td></tr>`).join('')}</tbody></table></div>
        <div><button type="button" class="btn sm" data-action="ct-rate-add" data-testid="ct-rate-add">＋ ${T('ct.addRate')}</button></div></fieldset>
      <div class="row" style="justify-content:space-between">${!m.isNew && canF('contract/delete') ? `<button class="btn danger" data-action="ct-delete">${T('ui.delete')}</button>` : '<span></span>'}<div class="row"><button class="btn" data-action="modal-close">${T('ui.cancel')}</button><button class="btn primary" data-action="ct-save" data-testid="ct-save">${T('ui.save')}</button></div></div></div>`;
  }
  function contactModal(m) {
    const x = m.draft, f = (k, label, type = 'text', extra = '') => `<label class="field"><span>${label}</span><input type="${type}" id="ctc-${k}" data-m="${k}" value="${esc(x[k] ?? '')}" ${extra}></label>`;
    return `<div class="modal" role="dialog" data-testid="contact-modal"><div class="card-head"><h2>👤 ${esc(x.name || T('ctc.new'))}</h2><button class="btn ghost icon" data-action="modal-close">✕</button></div>
      <div class="grid2"><label class="field"><span>${T('cr.client')}</span><select id="ctc-client" data-m="client">${clientOpts(x.client)}</select></label>${f('name', T('ctc.name'), 'text', 'required')}${f('role', T('ctc.role'))}${f('phone', T('ctc.phone'), 'tel', 'dir="ltr"')}${f('email', T('ctc.email'), 'email', 'dir="ltr"')}${f('notes', T('ui.notes'))}</div>
      <div class="row" style="justify-content:space-between">${!m.isNew && canF('contact/delete') ? `<button class="btn danger" data-action="ctc-delete">${T('ui.delete')}</button>` : '<span></span>'}<div class="row"><button class="btn" data-action="modal-close">${T('ui.cancel')}</button><button class="btn primary" data-action="ctc-save" data-testid="ctc-save">${T('ui.save')}</button></div></div></div>`;
  }
  function activityModal(m) {
    const x = m.draft, f = (k, label, type = 'text', extra = '') => `<label class="field"><span>${label}</span><input type="${type}" id="act-${k}" data-m="${k}" value="${esc(x[k] ?? '')}" ${extra}></label>`;
    return `<div class="modal" role="dialog" data-testid="activity-modal"><div class="card-head"><h2>🗒 ${esc(x.subject || T('act.new'))}</h2><button class="btn ghost icon" data-action="modal-close">✕</button></div>
      <div class="grid2"><label class="field"><span>${T('cr.client')}</span><select id="act-client" data-m="client">${clientOpts(x.client)}</select></label><label class="field"><span>${T('act.kind')}</span><select id="act-kind" data-m="kind">${C.ACTIVITY_KINDS.map((k) => opt(k, T(`act.k.${k}`), x.kind)).join('')}</select></label>
        ${f('date', T('act.date'), 'date')}${f('next', T('act.next'), 'date')}<label class="field span-all"><span>${T('act.subject')}</span><input id="act-subject" data-m="subject" value="${esc(x.subject || '')}"></label><label class="field span-all"><span>${T('ui.notes')}</span><textarea data-m="note">${esc(x.note || '')}</textarea></label>
        <label class="check"><input type="checkbox" data-m="done" data-bool ${x.done ? 'checked' : ''}> ${T('act.done')}</label></div>
      <div class="row" style="justify-content:space-between">${!m.isNew && canF('activity/delete') ? `<button class="btn danger" data-action="act-delete">${T('ui.delete')}</button>` : '<span></span>'}<div class="row"><button class="btn" data-action="modal-close">${T('ui.cancel')}</button><button class="btn primary" data-action="act-save" data-testid="act-save">${T('ui.save')}</button></div></div></div>`;
  }

  // ---- Finance page
  function viewFinance() {
    const c = co(), d = data(), s = ui.fin, td = today();
    const tabs = [['uninvoiced', T('fin.uninvoiced')], ['invoices', T('fin.invoices')], ['aging', T('fin.aging')], ['profit', T('fin.profit')]];
    const ar = C.receivables(c, d, td), un = C.uninvoicedJobs(d);
    const est = (j) => C.jobCharges(c, d, j).reduce((a, l) => a + l.qty * l.price, 0);
    const month = td.slice(0, 7), inMonth = (d.invoices || []).filter((i) => i.status === 'Issued' && String(i.date).startsWith(month)).reduce((a, i) => a + C.invoiceTotals(i).total, 0);
    const kpis = `<section class="grid-cards kpis">${kpiTile(T('fin.kpi.open'), amt(ar.total), '', 'kpi-open')}${kpiTile(T('fin.kpi.overdue'), amt(ar.total - ar.current), ar.total - ar.current > 0 ? 'bad' : '', 'kpi-overdue')}${kpiTile(T('fin.kpi.uninv'), `${un.length} · ${amt(un.reduce((a, j) => a + est(j), 0))}`, un.length ? 'warn' : '', 'kpi-uninv')}${kpiTile(T('fin.kpi.month'), amt(inMonth), '', 'kpi-month')}</section>`;
    let tools = '', body = '';
    if (s.tab === 'uninvoiced') {
      s.sel = s.sel.filter((id) => un.some((j) => j.id === id));
      tools = canF('invoice/save') ? `<button class="btn primary" data-action="fin-invoice" data-testid="fin-invoice" ${s.sel.length ? '' : 'disabled'}>🧾 ${T('fin.makeInvoice')} (${s.sel.length})</button>` : '';
      body = un.length ? `<div class="table-wrap"><table data-testid="uninvoiced-table"><thead><tr><th></th><th>WBS</th><th>${T('cr.client')}</th><th>${T('ct.code')}</th><th>${T('f.start')} → ${T('f.end')}</th><th class="num">${T('fin.est')}</th></tr></thead><tbody>
        ${un.map((j) => { const k = C.contractFor(c, d, j), e = est(j); return `<tr data-uninv="${esc(j.id)}"><td>${canF('invoice/save') ? `<input type="checkbox" data-fin-job="${esc(j.id)}" ${s.sel.includes(j.id) ? 'checked' : ''} aria-label="${esc(j.wbs)}">` : ''}</td><td class="mono"><b>${esc(j.wbs)}</b></td><td>${esc(clientName(j.client))}</td><td class="mono">${k ? esc(k.code) : `<span class="badge warn">${T('fin.noRates')}</span>`}</td><td>${dates(String(j.start || '').slice(0, 10), String(j.end || '').slice(0, 10))}</td><td class="num">${e ? amt(e) : '—'}</td></tr>`; }).join('')}</tbody></table></div>` : `<div class="empty">${T('fin.allInvoiced')}</div>`;
    } else if (s.tab === 'invoices') {
      const list = (d.invoices || []).filter((i) => (!s.status || C.invoiceState(i, td) === s.status) && (!s.q || [i.no, i.client, clientName(i.client)].some((x) => String(x || '').toLowerCase().includes(s.q.toLowerCase())))).sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.no).localeCompare(String(a.no)));
      tools = `<input id="fin-q" type="search" placeholder="${T('inv.no')} / ${T('cr.client')}" value="${esc(s.q)}"><select id="fin-status" aria-label="${T('inv.status')}">${opt('', T('ui.all'), s.status)}${['draft', 'issued', 'partial', 'overdue', 'paid', 'cancelled'].map((k) => opt(k, T(`inv.st.${k}`), s.status)).join('')}</select>
        <button class="btn" data-action="fin-export" data-testid="fin-export">⬇ ${T('io.xlsx')}</button>${canF('invoice/import') ? `<button class="btn" data-action="imp-open" data-what="invoices" data-testid="inv-import">📥 ${T('inv.import')}</button>` : ''}${canF('invoice/save') ? `<button class="btn primary" data-action="inv-new" data-testid="inv-new">＋ ${T('inv.new')}</button>` : ''}`;
      body = list.length ? `<div class="table-wrap"><table data-testid="invoices-table"><thead><tr><th>${T('inv.no')}</th><th>${T('cr.client')}</th><th>${T('inv.date')}</th><th>${T('inv.due')}</th><th class="num">${T('inv.total')}</th><th class="num">${T('inv.paid')}</th><th class="num">${T('inv.balance')}</th><th>${T('inv.status')}</th></tr></thead><tbody>
        ${list.map((i) => { const t = C.invoiceTotals(i); return `<tr class="click" data-action="inv-open" data-id="${esc(i.id)}" data-invoice="${esc(i.no)}"><td class="mono"><b>${esc(i.no)}</b></td><td>${esc(clientName(i.client))}</td><td class="mono">${esc(i.date)}</td><td class="mono">${esc(i.due || '')}</td><td class="num">${amt(t.total, i.currency)}</td><td class="num">${amt(t.paid, i.currency)}</td><td class="num"><b>${amt(i.status === 'Cancelled' ? 0 : t.balance, i.currency)}</b></td><td>${invBadge(i)}</td></tr>`; }).join('')}</tbody></table></div>` : `<div class="empty">${T('inv.none')}</div>`;
    } else if (s.tab === 'aging') {
      const keys = ['current', 'd30', 'd60', 'd90', 'd90p', 'total'];
      const rows = Object.entries(ar.byClient).sort((a, b) => b[1].total - a[1].total);
      body = rows.length ? `<div class="table-wrap"><table data-testid="aging-table"><thead><tr><th>${T('cr.client')}</th>${keys.map((k) => `<th class="num">${T(`fin.age.${k}`)}</th>`).join('')}</tr></thead><tbody>
        ${rows.map(([cl, r]) => `<tr data-aging="${esc(cl)}"><td>${esc(clientName(cl))}</td>${keys.map((k) => `<td class="num ${k !== 'current' && k !== 'total' && r[k] ? 'bad-text' : ''}">${r[k] ? amt(r[k]) : '—'}</td>`).join('')}</tr>`).join('')}
        <tr class="total"><td><b>${T('fin.age.total')}</b></td>${keys.map((k) => `<td class="num"><b>${ar[k] ? amt(ar[k]) : '—'}</b></td>`).join('')}</tr></tbody></table></div>` : `<div class="empty">${T('fin.noOpen')}</div>`;
    } else {
      const jobs = d.jobs.filter((j) => ['Completed', 'In Progress'].includes(j.status)).map((j) => ({ j, p: C.jobProfit(c, d, j) })).sort((a, b) => b.p.revenue - a.p.revenue);
      const tot = jobs.reduce((a, x) => ({ revenue: a.revenue + x.p.revenue, cost: a.cost + x.p.cost }), { revenue: 0, cost: 0 });
      body = jobs.length ? `<div class="table-wrap"><table data-testid="profit-table"><thead><tr><th>WBS</th><th>${T('cr.client')}</th><th>${T('inv.status')}</th><th class="num">${T('fin.revenue')}</th><th class="num">${T('fin.cost')}</th><th class="num">${T('fin.margin')}</th><th class="num">%</th></tr></thead><tbody>
        ${jobs.map(({ j, p }) => `<tr data-profit="${esc(j.id)}"><td class="mono"><b>${esc(j.wbs)}</b></td><td>${esc(clientName(j.client))}</td><td>${esc(T(`status.${j.status}`))}${p.invoiced ? '' : ` <span class="badge" title="${T('fin.notInvoiced')}">≈</span>`}</td><td class="num">${amt(p.revenue)}</td><td class="num">${amt(p.cost)}</td><td class="num ${p.margin < 0 ? 'bad-text' : ''}"><b>${amt(p.margin)}</b></td><td class="num">${p.pct === null ? '—' : `${Math.round(p.pct * 100)}%`}</td></tr>`).join('')}
        <tr class="total"><td colspan="3"><b>${T('fin.age.total')}</b></td><td class="num"><b>${amt(tot.revenue)}</b></td><td class="num"><b>${amt(tot.cost)}</b></td><td class="num"><b>${amt(tot.revenue - tot.cost)}</b></td><td class="num">${tot.revenue ? `${Math.round(((tot.revenue - tot.cost) / tot.revenue) * 100)}%` : '—'}</td></tr></tbody></table></div><p class="small muted">${T('fin.costHelp')}</p>` : `<div class="empty">${T('fin.noJobs')}</div>`;
    }
    const al = C.alertsForDept(C.alerts(c, d, td), dept()).filter((a) => ['invoice', 'contract'].includes(a.kind));
    return `${pageHead(`💰 ${T('nav.finance')}`, `${(d.invoices || []).length} ${T('fin.invoices')} · ${T('fin.kpi.open')}: ${amt(ar.total)}`, tools)}
      ${kpis}${tabsHtml('fin-tab', tabs, s.tab)}
      ${al.length ? `<section class="grid-cards">${alertsCard(al, 6)}</section>` : ''}
      <section class="card flush" data-testid="finance-body">${body}</section>`;
  }
  function invoiceModal(m) {
    const c = co(), d = data(), x = m.draft, draft = x.status === 'Draft', t = C.invoiceTotals(x), st = C.invoiceState(x, today());
    const ed = draft && canF('invoice/save', 'finance'), dis = ed ? '' : 'disabled';
    const ctrs = (d.contracts || []).filter((k) => k.client === x.client);
    const f = (k, label, type = 'text', extra = '') => `<label class="field"><span>${label}</span><input type="${type}" id="inv-${k}" data-m="${k}" ${type === 'number' ? 'data-num data-rerender' : ''} value="${esc(x[k] ?? '')}" ${extra} ${dis}></label>`;
    const pay = m.pay || {};
    return `<div class="modal wide" role="dialog" data-testid="invoice-modal"><div class="card-head"><h2>🧾 ${esc(x.no)} ${invBadge(x)}</h2><button class="btn ghost icon" data-action="modal-close">✕</button></div>
      <div class="grid4">${f('no', T('inv.no'), 'text', 'class="mono"')}<label class="field"><span>${T('cr.client')}</span><select id="inv-client" data-m="client" data-rerender ${dis}>${clientOpts(x.client)}</select></label>
        <label class="field"><span>${T('ct.code')}</span><select id="inv-contract" data-m="contract" ${dis}>${opt('', '—', x.contract)}${ctrs.map((k) => opt(k.id, `${k.code} · ${k.name || ''}`, x.contract)).join('')}</select></label>${f('currency', T('ct.currency'), 'text', 'class="mono" maxlength="3"')}
        ${f('date', T('inv.date'), 'date')}${f('due', T('inv.due'), 'date')}${f('taxRate', T('inv.taxRate'), 'number', 'min="0" max="100" step="0.01"')}<label class="field"><span>${T('ui.notes')}</span><input data-m="notes" value="${esc(x.notes || '')}" ${dis}></label></div>
      <div class="table-wrap"><table data-testid="lines-table"><thead><tr><th>${T('inv.desc')}</th><th class="num">${T('inv.qty')}</th><th>${T('ct.unit')}</th><th class="num">${T('inv.price')}</th><th class="num">${T('inv.amount')}</th>${ed ? '<th></th>' : ''}</tr></thead><tbody>
        ${(x.lines || []).map((l, i) => `<tr data-line="${i}"><td>${ed ? `<input data-m="lines.${i}.desc" value="${esc(l.desc || '')}" aria-label="${T('inv.desc')}">` : esc(l.desc)}</td><td class="num">${ed ? `<input type="number" step="0.01" data-num data-rerender data-m="lines.${i}.qty" value="${esc(l.qty)}" class="num" aria-label="${T('inv.qty')}">` : esc(l.qty)}</td><td>${ed ? `<select data-m="lines.${i}.unit" aria-label="${T('ct.unit')}">${C.RATE_UNITS.map((k) => opt(k, unitText(k), l.unit)).join('')}</select>` : esc(unitText(l.unit))}</td><td class="num">${ed ? `<input type="number" step="0.01" data-num data-rerender data-m="lines.${i}.price" value="${esc(l.price)}" class="num" aria-label="${T('inv.price')}">` : amt(l.price, '')}</td><td class="num">${amt((Number(l.qty) || 0) * (Number(l.price) || 0), x.currency)}</td>${ed ? `<td><button type="button" class="btn ghost sm" data-action="inv-line-del" data-i="${i}" aria-label="${T('ui.delete')}">✕</button></td>` : ''}</tr>`).join('')}
        <tr class="total"><td colspan="4">${T('inv.subtotal')}</td><td class="num" data-testid="inv-subtotal">${amt(t.subtotal, x.currency)}</td>${ed ? '<td></td>' : ''}</tr><tr><td colspan="4">${T('inv.tax')} (${esc(x.taxRate || 0)}%)</td><td class="num">${amt(t.tax, x.currency)}</td>${ed ? '<td></td>' : ''}</tr><tr class="total"><td colspan="4"><b>${T('inv.total')}</b></td><td class="num" data-testid="inv-total"><b>${amt(t.total, x.currency)}</b></td>${ed ? '<td></td>' : ''}</tr></tbody></table></div>
      ${ed ? `<div><button type="button" class="btn sm" data-action="inv-line-add">＋ ${T('inv.addLine')}</button></div>` : !draft && x.status !== 'Cancelled' ? `<p class="small muted">🔒 ${T('inv.locked')}</p>` : ''}
      ${x.status !== 'Draft' ? `<fieldset class="stack" data-testid="inv-payments"><legend>💳 ${T('inv.payments')} · ${T('inv.balance')}: <b data-testid="inv-balance">${amt(t.balance, x.currency)}</b></legend>
        ${(x.payments || []).length ? `<ul class="plain">${x.payments.map((p) => `<li class="small"><bdi class="mono" dir="ltr">${esc(p.date)}</bdi> · <b>${amt(p.amount, x.currency)}</b>${p.ref ? ` · ${esc(p.ref)}` : ''}</li>`).join('')}</ul>` : `<p class="small muted">${T('inv.noPayments')}</p>`}
        ${x.status === 'Issued' && t.balance > 0 && canF('invoice/pay', 'finance') ? `<div class="row"><label class="field"><span>${T('inv.payDate')}</span><input type="date" id="inv-pay-date" value="${esc(pay.date || today())}"></label><label class="field"><span>${T('inv.amount')}</span><input type="number" min="0" step="0.01" id="inv-pay-amount" value="${esc(pay.amount ?? t.balance)}"></label><label class="field"><span>${T('inv.payRef')}</span><input id="inv-pay-ref" value="${esc(pay.ref || '')}"></label><button class="btn primary" data-action="inv-pay" data-testid="inv-pay">${T('inv.pay')}</button></div>` : ''}</fieldset>` : ''}
      <div class="row" style="justify-content:space-between"><div class="row">${draft && !m.isNew && canF('invoice/delete', 'finance') ? `<button class="btn danger" data-action="inv-delete">${T('ui.delete')}</button>` : ''}${x.status === 'Issued' && !(x.payments || []).length && canF('invoice/save', 'finance') ? `<button class="btn danger" data-action="inv-cancel" data-testid="inv-cancel">${T('inv.cancel')}</button>` : ''}<button class="btn" data-action="inv-download" data-testid="inv-download">⬇ ${T('inv.download')}</button></div>
        <div class="row"><button class="btn" data-action="modal-close">${T('ui.close')}</button>${ed ? `<button class="btn" data-action="inv-save" data-testid="inv-save">${T('inv.saveDraft')}</button><button class="btn primary" data-action="inv-issue" data-testid="inv-issue">${T('inv.issue')}</button>` : ''}${!draft && x.status !== 'Cancelled' && st !== 'cancelled' && canF('invoice/save', 'finance') ? `<button class="btn primary" data-action="inv-save" data-testid="inv-save">${T('ui.save')}</button>` : ''}</div></div></div>`;
  }
  /** A self-contained printable invoice (HTML file: open it and print or save as PDF). */
  function invoiceHtml(x) {
    const c = co(), t = C.invoiceTotals(x), k = (data().contracts || []).find((y) => y.id === x.contract), cl = C.clientOf(c, x.client), rtl = lang() === 'ar';
    const rows = (x.lines || []).map((l) => `<tr><td>${esc(l.desc)}</td><td class="n">${esc(l.qty)}</td><td>${esc(unitText(l.unit))}</td><td class="n">${amt(l.price, '')}</td><td class="n">${amt((Number(l.qty) || 0) * (Number(l.price) || 0), '')}</td></tr>`).join('');
    return `<!doctype html><html lang="${lang()}" dir="${rtl ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><title>${esc(x.no)}</title><style>body{font-family:system-ui,'Segoe UI',Tahoma,sans-serif;margin:32px;color:#111}h1{color:${esc(c.colors?.primary || '#1F3A5F')};margin:0}table{width:100%;border-collapse:collapse;margin-top:16px}th,td{border-bottom:1px solid #ddd;padding:6px;text-align:start}.n{text-align:end}.tot td{font-weight:700}.head{display:flex;justify-content:space-between;gap:24px}.muted{color:#666;font-size:12px}</style></head><body>
      <div class="head"><div><h1>${esc(L(c.name))}</h1><div class="muted">${esc(L(c.tagline))}</div></div><div><h2>${T('inv.title')} ${esc(x.no)}</h2><div>${T('inv.date')}: ${esc(x.date)}</div><div>${T('inv.due')}: ${esc(x.due || '')}</div></div></div>
      <p><b>${T('inv.billTo')}:</b> ${esc(cl ? `${cl.code} · ${L(cl.name)}` : x.client)}${k ? ` · ${T('ct.code')} ${esc(k.code)}` : ''}</p>
      <table><thead><tr><th>${T('inv.desc')}</th><th class="n">${T('inv.qty')}</th><th>${T('ct.unit')}</th><th class="n">${T('inv.price')}</th><th class="n">${T('inv.amount')}</th></tr></thead><tbody>${rows}
      <tr class="tot"><td colspan="4">${T('inv.subtotal')}</td><td class="n">${amt(t.subtotal, x.currency)}</td></tr><tr><td colspan="4">${T('inv.tax')} (${esc(x.taxRate || 0)}%)</td><td class="n">${amt(t.tax, x.currency)}</td></tr><tr class="tot"><td colspan="4">${T('inv.total')}</td><td class="n">${amt(t.total, x.currency)}</td></tr>
      ${t.paid ? `<tr><td colspan="4">${T('inv.paid')}</td><td class="n">${amt(t.paid, x.currency)}</td></tr><tr class="tot"><td colspan="4">${T('inv.balance')}</td><td class="n">${amt(t.balance, x.currency)}</td></tr>` : ''}</tbody></table>
      ${C.finCfg(c).bank ? `<p class="muted">${T('set.bankDetails')}: ${esc(C.finCfg(c).bank)}</p>` : ''}${x.notes ? `<p>${esc(x.notes)}</p>` : ''}</body></html>`;
  }

  // ---- Payroll page
  function viewPayroll() {
    const c = co(), d = data(), s = ui.pr;
    if (!s.from) { const p = C.period('monthly', C.D.add(C.period('monthly', today()).from, -1)); s.from = p.from; s.to = p.to; }
    const runs = (d.payroll || []).slice().sort((a, b) => String(b.from).localeCompare(String(a.from)));
    if (s.run && !runs.some((r) => r.id === s.run)) s.run = '';
    const run = runs.find((r) => r.id === s.run) || runs[0] || null;
    const noPay = d.employees.filter((e) => e.active !== false && !(Number(e.salary) > 0) && !(Number(e.dayRate) > 0));
    const tools = `<label class="row small">${T('pr.from')} <input type="date" id="pr-from" value="${esc(s.from)}"></label><label class="row small">${T('pr.to')} <input type="date" id="pr-to" value="${esc(s.to)}"></label>
      ${canF('payroll/save') ? `<button class="btn primary" data-action="pr-prepare" data-testid="pr-prepare">⚙ ${T('pr.prepare')}</button>` : ''}${canF('pay/import') ? `<button class="btn" data-action="imp-open" data-what="pay" data-testid="pay-import">📥 ${T('pr.importPay')}</button>` : ''}`;
    const runList = runs.length ? `<div class="seg no-print" role="group" data-testid="pr-runs">${runs.map((r) => `<button type="button" data-action="pr-pick" data-v="${esc(r.id)}" aria-pressed="${run?.id === r.id}">${esc(r.label || `${r.from} → ${r.to}`)} · ${T(`pr.st.${r.status}`)}</button>`).join('')}</div>` : `<div class="empty">${T('pr.none')}</div>`;
    let detail = '';
    if (run) {
      const tt = C.payrollTotals(run), ed = run.status === 'Draft' && canF('payroll/save'), allowNames = Object.fromEntries(c.lists.bonusCodes.map((b) => [b.code, L(b.name) || b.code]));
      const cell = (i, k, v) => (ed ? `<input type="number" min="0" step="0.01" class="num" data-pl="${i}.${k}" value="${esc(v || 0)}" aria-label="${T(`pr.${k}`)}" style="width:96px">` : amt(v, ''));
      detail = `<section class="grid-cards kpis">${kpiTile(T('pr.people'), tt.people)}${kpiTile(T('pr.gross'), amt(tt.gross), '', 'pr-gross')}${kpiTile(T('pr.deductions'), amt(tt.deductions))}${kpiTile(T('pr.net'), amt(tt.net), 'good', 'pr-net')}</section>
        <section class="card flush" data-testid="pr-detail" data-run="${esc(run.id)}"><div class="card-head" style="padding:12px 16px"><h2>${esc(run.label || '')} <span class="small muted">${dates(run.from, run.to)}</span> ${prBadge(run)}</h2>
          <div class="row no-print">${ed ? `<button class="btn" data-action="pr-recalc">↻ ${T('pr.recalc')}</button>` : ''}${run.status === 'Draft' && canF('payroll/status') ? `<button class="btn primary" data-action="pr-status" data-v="Approved" data-testid="pr-approve">✓ ${T('pr.approve')}</button>` : ''}${run.status === 'Approved' && canF('payroll/status') ? `<button class="btn" data-action="pr-status" data-v="Draft">${T('pr.reopen')}</button><button class="btn primary" data-action="pr-status" data-v="Paid" data-testid="pr-paid">💸 ${T('pr.markPaid')}</button>` : ''}<button class="btn" data-action="pr-export" data-testid="pr-export">⬇ ${T('io.xlsx')}</button><button class="btn" data-action="pr-bank" data-testid="pr-bank">🏦 ${T('pr.bankFile')}</button>${run.status === 'Draft' && canF('payroll/delete') ? `<button class="btn danger" data-action="pr-delete">${T('ui.delete')}</button>` : ''}</div></div>
          ${run.status !== 'Draft' ? `<p class="small muted" style="padding:0 16px">${run.approvedBy ? esc(T('pr.approvedBy', { by: run.approvedBy, at: stamp(run.approvedAt) })) : ''}${run.paidBy ? ` · ${esc(T('pr.paidBy', { by: run.paidBy, at: stamp(run.paidAt) }))}` : ''}</p>` : ''}
          <div class="table-wrap"><table data-testid="payroll-table"><thead><tr><th>${T('cc.person')}</th><th>${T('pr.basis')}</th><th class="num">${T('pr.paidDays')}</th><th class="num">${T('pr.unpaidDays')}</th><th class="num">${T('pr.basic')}</th><th class="num">${T('pr.fixed')}</th><th class="num">${T('pr.allow')}</th><th class="num">${T('pr.overtime')}</th><th class="num">${T('pr.unpaidDeduction')}</th><th class="num">${T('pr.other')}</th><th class="num">${T('pr.net')}</th><th></th></tr></thead><tbody>
          ${run.lines.map((l, i) => { const e = empOf(l.emp), al = Object.entries(l.allowances || {}); return `<tr data-pay-line="${esc(l.emp)}"><td><b>${esc(empName(e) || l.emp)}</b> <span class="mono small muted">${esc(e?.empNo || '')}</span>${l.blankDays ? `<div class="micro muted">${esc(T('pr.blank', { n: l.blankDays }))}</div>` : ''}</td><td class="small">${T(`pr.basis.${l.basis}`)} · ${amt(l.rate, '')}</td><td class="num">${l.paidDays}</td><td class="num ${l.unpaidDays ? 'bad-text' : ''}">${l.unpaidDays}</td><td class="num">${amt(l.basic, '')}</td><td class="num">${amt(l.fixed, '')}</td><td class="num" title="${esc(al.map(([k, v]) => `${allowNames[k] || k}: ${v}`).join(' · '))}">${amt(al.reduce((a, [, v]) => a + v, 0), '')}</td><td class="num">${cell(i, 'overtime', l.overtime)}</td><td class="num">${amt(l.unpaidDeduction, '')}</td><td class="num">${cell(i, 'other', l.other)}</td><td class="num"><b>${amt(l.net, '')}</b></td><td><button class="btn ghost sm" data-action="pr-slip" data-run="${esc(run.id)}" data-emp="${esc(l.emp)}" title="${T('pr.payslip')}">📄</button></td></tr>`; }).join('')}
          <tr class="total"><td colspan="4"><b>${T('fin.age.total')}</b></td><td class="num"><b>${amt(tt.basic, '')}</b></td><td class="num"><b>${amt(tt.fixed, '')}</b></td><td class="num"><b>${amt(tt.allowances, '')}</b></td><td class="num"><b>${amt(tt.overtime, '')}</b></td><td class="num"><b>${amt(tt.unpaidDeduction, '')}</b></td><td class="num"><b>${amt(tt.other, '')}</b></td><td class="num"><b>${amt(tt.net)}</b></td><td></td></tr></tbody></table></div></section>`;
    }
    return `${pageHead(`💵 ${T('nav.payroll')}`, `${runs.length} ${T('pr.runs')}`, tools)}
      ${noPay.length ? `<p class="card soft small" data-testid="pr-nopay">ℹ ${esc(T('pr.noPay', { n: noPay.length }))}</p>` : ''}
      ${runList}${detail}<p class="small muted">${T('pr.help')}</p>`;
  }
  /** Payslip for one person in a run (HTML file to print or save as PDF). */
  function payslipHtml(run, l) {
    const c = co(), e = empOf(l.emp), rtl = lang() === 'ar', allowNames = Object.fromEntries(c.lists.bonusCodes.map((b) => [b.code, L(b.name) || b.code]));
    const row = (k, v, bold) => `<tr${bold ? ' class="tot"' : ''}><td>${k}</td><td class="n">${amt(v)}</td></tr>`;
    return `<!doctype html><html lang="${lang()}" dir="${rtl ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><title>${T('pr.payslip')} ${esc(e?.empNo || '')}</title><style>body{font-family:system-ui,'Segoe UI',Tahoma,sans-serif;margin:32px}h1{color:${esc(c.colors?.primary || '#1F3A5F')};margin:0}table{width:100%;max-width:560px;border-collapse:collapse;margin-top:12px}td{border-bottom:1px solid #ddd;padding:6px}.n{text-align:end}.tot td{font-weight:700}.muted{color:#666;font-size:12px}</style></head><body>
      <h1>${esc(L(c.name))}</h1><h2>${T('pr.payslip')} · ${esc(run.from)} → ${esc(run.to)}</h2><p><b>${esc(empName(e) || l.emp)}</b> · ${esc(e?.empNo || '')} · ${esc(e?.position || e?.role || '')}</p>
      <table>${row(`${T('pr.basic')} (${T(`pr.basis.${l.basis}`)} · ${l.paidDays} ${T('pr.paidDays')})`, l.basic)}${l.fixed ? row(T('pr.fixed'), l.fixed) : ''}${Object.entries(l.allowances || {}).map(([k, v]) => row(allowNames[k] || k, v)).join('')}${l.overtime ? row(T('pr.overtime'), l.overtime) : ''}${row(T('pr.gross'), l.gross, true)}
      ${l.unpaidDeduction ? row(`${T('pr.unpaidDeduction')} (${l.unpaidDays})`, -l.unpaidDeduction) : ''}${l.other ? row(T('pr.other'), -l.other) : ''}${row(T('pr.net'), l.net, true)}</table>
      ${e?.iban ? `<p class="muted">${esc(e.bank || '')} · ${esc(e.iban)}</p>` : ''}${l.note ? `<p>${esc(l.note)}</p>` : ''}<p class="muted">${T(`pr.st.${run.status}`)}</p></body></html>`;
  }
  const payFieldsHtml = (e) => (reads('payroll') || isAdmin() ? `<fieldset class="stack" data-testid="emp-pay"><legend>💵 ${T('emp.pay')}</legend><div class="grid3">
      ${[['salary', 'emp.salary'], ['dayRate', 'emp.dayRate'], ['fixedAllow', 'emp.fixedAllow']].map(([k, l]) => `<label class="field"><span>${T(l)}</span><input type="number" min="0" step="0.01" data-num data-m="${k}" id="emp-${k}" value="${esc(e[k] ?? '')}"></label>`).join('')}
      <label class="field"><span>${T('emp.bank')}</span><input data-m="bank" value="${esc(e.bank || '')}"></label><label class="field span-2"><span>IBAN</span><input data-m="iban" class="mono" dir="ltr" value="${esc(e.iban || '')}"></label></div><p class="small muted">${T('emp.payHelp')}</p></fieldset>` : '');
  /** Settings → finance & payroll (company profile). */
  const financeSettings = (dr, dis) => { const f = { ...C.DEFAULT_FINANCE(), ...(dr.finance || {}) }; return `<section class="card stack" data-testid="set-finance"><h2>💰 ${T('set.finance')}</h2><div class="grid4">
      <label class="field"><span>${T('set.taxRate')}</span><input type="number" min="0" max="100" step="0.01" data-d="finance.taxRate" data-num id="set-tax" value="${esc(f.taxRate)}" ${dis}></label>
      <label class="field"><span>${T('set.invPrefix')}</span><input data-d="finance.invoicePrefix" class="mono" value="${esc(f.invoicePrefix)}" ${dis}></label>
      <label class="field"><span>${T('set.payDays')}</span><input type="number" min="0" data-d="finance.paymentDays" data-num value="${esc(f.paymentDays)}" ${dis}></label>
      <label class="field"><span>${T('set.monthDays')}</span><input type="number" min="1" max="31" data-d="finance.monthDays" data-num value="${esc(f.monthDays)}" ${dis}></label>
      <label class="field"><span>${T('set.uninvDays')}</span><input type="number" min="0" data-d="finance.uninvoicedDays" data-num value="${esc(f.uninvoicedDays)}" ${dis}></label>
      <label class="field span-3"><span>${T('set.bankDetails')}</span><input data-d="finance.bank" value="${esc(f.bank)}" ${dis}></label></div></section>`; };
  /** Import preview rows for the ERP stage 3 sheets. */
  function erpImportBody(what, pv) {
    const list = (arr, cls, f) => arr.slice(0, 12).map((x) => `<div class="small ${cls}">${x.row ? `#${x.row} ` : ''}${esc(f(x))}</div>`).join('') + (arr.length > 12 ? `<div class="small muted">… +${arr.length - 12}</div>` : '');
    const counts = what === 'pay' ? `<span class="badge info">${T('io.update')}: ${pv.items.length}</span>` : `<span class="badge good">${T('io.add')}: ${pv.add.length}</span> <span class="badge info">${T('io.update')}: ${pv.update.length}</span>`;
    const rowsOf = what === 'pay' ? pv.items.map((it) => ({ it, isNew: false })) : [...pv.add.map((it) => ({ it, isNew: true })), ...pv.update.map((it) => ({ it, isNew: false }))];
    const head = { contracts: [T('cr.client'), T('ct.code'), T('ct.name'), T('ct.start'), T('ct.end'), T('ct.rates')], contacts: [T('cr.client'), T('ctc.name'), T('ctc.role'), T('ctc.phone'), T('ctc.email')], invoices: [T('inv.no'), T('cr.client'), T('inv.date'), T('inv.due'), T('inv.total'), T('inv.paid')], pay: [T('f.empNo'), T('f.name'), T('emp.salary'), T('emp.dayRate'), T('emp.fixedAllow'), 'IBAN'] }[what];
    const cells = ({ it }) => (what === 'contracts' ? [it.client, it.code, it.name, it.start, it.end, (it.rates || []).map((r) => `${r.item} · ${unitText(r.unit)}${r.size ? ` ${r.size}` : ''} = ${r.price}`).join('; ')]
      : what === 'contacts' ? [it.client, it.name, it.role, it.phone, it.email]
        : what === 'invoices' ? (() => { const t = C.invoiceTotals(it); return [it.no, it.client, it.date, it.due, amt(t.total, it.currency), amt(t.paid, it.currency)]; })()
          : (() => { const e = empOf(it.emp); return [e?.empNo, empName(e), it.salary ?? '', it.dayRate ?? '', it.fixedAllow ?? '', it.iban || '']; })());
    const rows = rowsOf.slice(0, 60).map((r) => `<tr data-imp-row>${cells(r).map((v) => `<td>${esc(v ?? '')}</td>`).join('')}<td><span class="badge ${r.isNew ? 'good' : 'info'}">${r.isNew ? T('io.add') : T('io.update')}</span></td></tr>`).join('');
    return `<p data-testid="imp-counts">${counts} <span class="badge bad">${T('io.reject')}: ${pv.reject.length}</span></p>
      ${(pv.newClients || []).length ? `<p class="small">🤝 ${esc(T('cr.newClients', { list: pv.newClients.map((x) => x.code).join(', ') }))} — ${isAdmin() ? T('cr.addClients') : T('cr.askAdmin')}</p>` : ''}
      ${list(pv.reject, 'bad-text', (x) => x.reason)}${pv.warnings.length ? `<details><summary class="small">${T('imp.warn')} (${pv.warnings.length})</summary>${list(pv.warnings, 'muted', (x) => x.msg)}</details>` : ''}
      ${rows ? `<div class="table-wrap"><table data-testid="imp-table"><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}<th></th></tr></thead><tbody>${rows}</tbody></table></div>` : ''}`;
  }
  const ERP_IMPORTS = {
    contracts: { cols: () => C.CONTRACT_COLUMNS, run: (c, d, rows, map) => C.importContracts(c, d, rows, map), title: 'ct.import', help: 'ct.importHelp', file: 'contracts' },
    contacts: { cols: () => C.CONTACT_COLUMNS, run: (c, d, rows, map) => C.importContacts(c, d, rows, map), title: 'ctc.import', help: 'ctc.importHelp', file: 'contacts' },
    invoices: { cols: () => C.INVOICE_COLUMNS, run: (c, d, rows, map) => C.importInvoices(c, d, rows, map, today()), title: 'inv.import', help: 'inv.importHelp', file: 'opening_invoices' },
    pay: { cols: () => C.PAY_COLUMNS, run: (c, d, rows, map) => C.importPay(c, d, rows, map), title: 'pr.importPay', help: 'pr.importPayHelp', file: 'pay_data' },
  };
  const erpColLabel = (k) => ({ client: T('cr.client'), code: T('ct.code'), name: T('ct.name'), start: T('ct.start'), end: T('ct.end'), currency: T('ct.currency'), value: T('ct.value'), item: T('ct.item'), unit: T('ct.unit'), size: T('ct.size'), price: T('ct.price'), role: T('ctc.role'), phone: T('ctc.phone'), email: T('ctc.email'), notes: T('ui.notes'), no: T('inv.no'), contract: T('ct.code'), date: T('inv.date'), due: T('inv.due'), amount: T('inv.amount'), paid: T('inv.paid'), desc: T('inv.desc'), empNo: T('f.empNo'), salary: T('emp.salary'), dayRate: T('emp.dayRate'), fixedAllow: T('emp.fixedAllow'), bank: T('emp.bank'), iban: 'IBAN' })[k] || k;
  /** Apply an ERP import (admins also add new clients to the company list). */
  function erpImportApply(what, pv) {
    if ((pv.newClients || []).length) {
      if (!isAdmin()) { toast(`⚠ ${T('cr.askAdmin')}`, 'bad'); return { ok: false }; }
      const c = co(); act('company/save', { ...c, lists: { ...c.lists, clients: [...c.lists.clients, ...pv.newClients] } });
    }
    if (what === 'contracts') return act('contract/import', { contracts: [...pv.add, ...pv.update] });
    if (what === 'contacts') return act('contact/import', { contacts: [...pv.add, ...pv.update] });
    if (what === 'invoices') return act('invoice/import', { invoices: [...pv.add, ...pv.update] });
    return act('pay/import', { items: pv.items });
  }
  const erpExportInvoices = () => {
    const d = data(), td = today();
    const rows = [[T('inv.no'), T('cr.client'), T('ct.code'), T('inv.date'), T('inv.due'), T('ct.currency'), T('inv.subtotal'), T('inv.tax'), T('inv.total'), T('inv.paid'), T('inv.balance'), T('inv.status')],
      ...(d.invoices || []).map((i) => { const t = C.invoiceTotals(i); return [i.no, i.client, (d.contracts || []).find((k) => k.id === i.contract)?.code || '', i.date, i.due || '', i.currency || currency(), t.subtotal, t.tax, t.total, t.paid, i.status === 'Cancelled' ? 0 : t.balance, T(`inv.st.${C.invoiceState(i, td)}`)]; })];
    const ar = C.receivables(co(), d, td), keys = ['current', 'd30', 'd60', 'd90', 'd90p', 'total'];
    const aging = [[T('cr.client'), ...keys.map((k) => T(`fin.age.${k}`))], ...Object.entries(ar.byClient).map(([cl, r]) => [cl, ...keys.map((k) => r[k])]), [T('fin.age.total'), ...keys.map((k) => ar[k])]];
    download(`${slug()}_invoices_${td}.xlsx`, C.Xlsx.write([{ name: 'Invoices', rows, freeze: { rows: 1, cols: 1 }, bold: [0] }, { name: 'Aging', rows: aging, bold: [0] }]), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  };
  const erpExportPayroll = (run, bank) => {
    const c = co(), codes = c.lists.bonusCodes.map((b) => b.code);
    const rows = bank
      ? [[T('f.empNo'), T('f.name'), T('emp.bank'), 'IBAN', T('pr.net'), T('ct.currency')], ...run.lines.map((l) => { const e = empOf(l.emp); return [e?.empNo || '', empName(e), e?.bank || '', e?.iban || '', l.net, currency()]; })]
      : [[T('f.empNo'), T('f.name'), T('pr.basis'), T('pr.paidDays'), T('pr.unpaidDays'), T('pr.basic'), T('pr.fixed'), ...codes.map((k) => L(c.lists.bonusCodes.find((b) => b.code === k)?.name) || k), T('pr.overtime'), T('pr.gross'), T('pr.unpaidDeduction'), T('pr.other'), T('pr.deductions'), T('pr.net')],
        ...run.lines.map((l) => { const e = empOf(l.emp); return [e?.empNo || '', empName(e), T(`pr.basis.${l.basis}`), l.paidDays, l.unpaidDays, l.basic, l.fixed, ...codes.map((k) => l.allowances?.[k] || 0), l.overtime, l.gross, l.unpaidDeduction, l.other, l.deductions, l.net]; })];
    download(`${slug()}_${bank ? 'bank_transfer' : 'payroll'}_${run.from}_${run.to}.xlsx`, C.Xlsx.write([{ name: bank ? 'Bank' : 'Payroll', rows, freeze: { rows: 1, cols: 2 }, bold: [0] }]), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  };
  // ---------------- job skills (assessment): chips, editor rows, import modal
  const LEVEL_RANK = { Trainee: 1, Competent: 2, Expert: 3 };
  const SK_TONE = { Trainee: 'warn', Competent: 'info', Expert: 'good', '': '' };
  const lvText = (lv) => T(`sk.lv.${lv || ''}`);
  const skillChips = (list, hi = []) => (list || []).map((x) => `<span class="badge sk ${SK_TONE[x.level || ''] || ''}${hi.some((h) => h.toLowerCase() === String(x.skill).toLowerCase()) ? ' sk-hit' : ''}" title="${esc([lvText(x.level), x.note].filter(Boolean).join(' · '))}">${esc(x.skill)} · ${esc(lvText(x.level))}</span>`).join(' ');
  const skillCheckGrid = (attr, chosen) => { const all = C.skillList(co(), data()); return all.length ? `<div class="check-grid sk-grid">${all.map((x) => `<label class="check"><input type="checkbox" ${attr}="${esc(x)}" ${(chosen || []).some((c) => c.toLowerCase() === x.toLowerCase()) ? 'checked' : ''}> ${esc(x)}</label>`).join('')}</div>` : `<p class="small muted">${T('sk.listHelp')}</p>`; };
  function importModal(m) {
    if (ERP_IMPORTS[m.what]) return erpImportModal(m);
    const c = co(), d = data(), people = m.what === 'people', crew = m.what === 'ccert';
    const cols = people ? C.PEOPLE_COLUMNS : crew ? C.CCERT_COLUMNS : C.EQUIP_COLUMNS;
    const pv = m.rows ? (people ? C.importPeople(c, d, m.rows, m.map || undefined) : crew ? C.importCrewCerts(c, d, m.rows, m.map || undefined) : C.importEquipment(c, d, m.rows, m.map || undefined)) : null;
    m.pv = pv;
    if (pv) m.map = { ...pv.map };
    const letter = (i) => { let x = ''; for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) x = String.fromCharCode(65 + ((n - 1) % 26)) + x; return x; };
    const label = (k) => (crew ? { empNo: T('f.empNo'), name: T('f.name'), kind: T('cc.kind'), number: T('cc.number'), issued: T('cc.issued'), expires: T('cc.expires'), issuer: T('cc.issuer') } : people ? { empNo: T('f.empNo'), name: T('f.name'), nameEn: T('f.nameEn'), nameAr: T('f.nameAr'), role: T('f.role'), position: T('f.position'), type: T('f.type'), rotation: T('f.rotation'), department: T('f.department'), area: T('f.area'), site: T('f.site'), mobile: T('f.mobile'), nationality: T('f.nationality'), skills: T('sk.title'), skill: T('sk.skill'), level: T('sk.level'), note: T('sk.note') }
      : { assetNo: T('ws.assetNo'), name: T('ws.name'), type: T('ws.type'), serial: T('ws.serial'), size: T('ws.size'), maker: T('ws.maker'), model: T('ws.model'), location: T('ws.location'), status: T('ws.status'), certKind: `${T('ei.certs')} · ${T('ws.kind')}`, certNo: T('ws.number'), certIssued: T('ws.issued'), certExpires: T('ws.expires'), certIssuer: T('ws.issuer'), maintIntervalDays: T('ws.every'), notes: T('ui.notes') })[k] || k;
    const grid = pv && pv.header.length ? `<details class="imp-map" ${m.mapOpen ? 'open' : ''}><summary>${T('jm.title')}</summary><div class="grid4">${cols.map((f) => `<label class="field"><span>${esc(label(f.key))}${f.req ? ' *' : ''}</span><select data-impmap="${f.key}">${opt('', T('pi.none'), pv.map[f.key] >= 0 ? String(pv.map[f.key]) : '')}${pv.header.map((h, i) => opt(String(i), `${letter(i)} · ${h || '—'}`, pv.map[f.key] >= 0 ? String(pv.map[f.key]) : '')).join('')}</select></label>`).join('')}</div></details>` : '';
    const list = (arr, cls, f) => arr.slice(0, 12).map((x) => `<div class="small ${cls}">${x.row ? `#${x.row} ` : ''}${esc(f(x))}</div>`).join('') + (arr.length > 12 ? `<div class="small muted">… +${arr.length - 12}</div>` : '');
    let body = '';
    if (pv && crew) {
      const rows = pv.rows.slice(0, 60).map((r) => `<tr data-imp-row="${r.row}"><td class="mono">${esc(r.emp.empNo)}</td><td>${esc(empName(r.emp))}</td><td>${esc(r.cert.kind)}</td><td class="mono">${esc(r.cert.number || '')}</td><td class="mono">${esc(r.cert.expires || '')}</td><td>${ccBadge(r.cert)}</td><td><span class="badge ${r.isNew ? 'good' : 'info'}">${r.isNew ? T('io.add') : T('io.update')}</span></td></tr>`).join('');
      body = `<p data-testid="imp-counts">🪪 <span class="badge good">${T('io.add')}: ${pv.add.length}</span> <span class="badge info">${T('io.update')}: ${pv.update.length}</span> <span class="badge bad">${T('io.reject')}: ${pv.reject.length}</span></p>
        ${pv.newKinds.length ? `<p class="small">🪪 ${esc(T('cc.newKinds', { list: pv.newKinds.join(', ') }))} — ${isAdmin() ? T('pi.addSkills') : T('pi.keepSkills')}</p>` : ''}
        ${list(pv.reject, 'bad-text', (x) => x.reason)}${pv.warnings.length ? `<details><summary class="small">${T('imp.warn')} (${pv.warnings.length})</summary>${list(pv.warnings, 'muted', (x) => x.msg)}</details>` : ''}
        ${rows ? `<div class="table-wrap"><table data-testid="imp-table"><thead><tr><th>${T('f.empNo')}</th><th>${T('f.name')}</th><th>${T('cc.kind')}</th><th>${T('cc.number')}</th><th>${T('cc.expires')}</th><th>${T('lv.status')}</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : ''}`;
    } else if (pv && people) {
      const rows = pv.rows.slice(0, 60).map((r) => `<tr data-imp-row="${r.row}"><td class="mono">${esc(r.emp.empNo)}${r.generated ? ` <span class="badge info" data-gen>${T('pi.newId')}</span>` : ''}</td><td>${esc(r.emp.name.en || r.emp.name.ar)}${r.emp.name.en && r.emp.name.ar ? `<div class="small muted">${esc(r.emp.name.ar)}</div>` : ''}</td><td>${esc(r.emp.role)}${r.emp.position ? `<div class="small muted">${esc(r.emp.position)}</div>` : ''}</td><td>${skillChips(r.emp.skills) || '<span class="muted small">—</span>'}</td><td><span class="badge ${r.isNew ? 'good' : 'info'}">${r.isNew ? T('io.add') : T('io.update')}</span></td></tr>`).join('');
      body = `<p data-testid="imp-counts">👷 <span class="badge good">${T('io.add')}: ${pv.add.length}</span> <span class="badge info">${T('io.update')}: ${pv.update.length}</span> <span class="badge bad">${T('io.reject')}: ${pv.reject.length}</span>${pv.generated ? ` · 🆔 ${T('pi.newId')}: <b>${pv.generated}</b>` : ''}</p>
        ${pv.newSkills.length ? `<p class="small">🎯 ${esc(T('pi.newSkills', { list: pv.newSkills.join(', ') }))} — ${isAdmin() ? T('pi.addSkills') : T('pi.keepSkills')}</p>` : ''}
        ${list(pv.reject, 'bad-text', (x) => x.reason)}${pv.warnings.length ? `<details><summary class="small">${T('imp.warn')} (${pv.warnings.length})</summary>${list(pv.warnings, 'muted', (x) => x.msg)}</details>` : ''}
        ${rows ? `<div class="table-wrap"><table data-testid="imp-table"><thead><tr><th>${T('f.empNo')}</th><th>${T('f.name')}</th><th>${T('f.role')}</th><th>${T('sk.title')}</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>${pv.rows.length > 60 ? `<div class="small muted">… +${pv.rows.length - 60}</div>` : ''}` : ''}`;
    } else if (pv) {
      const all = [...pv.add.map((a) => ({ a, isNew: true })), ...pv.update.map((a) => ({ a, isNew: false }))];
      const certsOf = (a) => [...pv.certs.add, ...pv.certs.update].filter((x) => x.assetId === a.id);
      const rows = all.slice(0, 60).map(({ a, isNew }) => `<tr data-imp-asset="${esc(a.assetNo)}"><td class="mono"><b>${esc(a.assetNo)}</b></td><td>${esc(a.name || '')}</td><td>${esc(a.type || '')}</td><td class="mono">${esc(a.serial || '')}</td><td>${esc(T(`ws.st.${a.status || 'Available'}`))}</td><td class="small">${certsOf(a).map((x) => `${esc(T(`ws.ck.${x.kind}`))}${x.expires ? ` <bdi class="mono" dir="ltr">${esc(x.expires)}</bdi>` : ''}`).join('<br>') || '—'}</td><td><span class="badge ${isNew ? 'good' : 'info'}">${isNew ? T('io.add') : T('io.update')}</span></td></tr>`).join('');
      body = `<p data-testid="imp-counts">🧰 <span class="badge good">${T('io.add')}: ${pv.add.length}</span> <span class="badge info">${T('io.update')}: ${pv.update.length}</span> <span class="badge bad">${T('io.reject')}: ${pv.reject.length}</span> · 📜 ${T('ei.certs')}: <span class="badge good">${T('io.add')}: ${pv.certs.add.length}</span> <span class="badge info">${T('io.update')}: ${pv.certs.update.length}</span></p>
        ${list(pv.reject, 'bad-text', (x) => x.reason)}${pv.warnings.length ? `<details><summary class="small">${T('imp.warn')} (${pv.warnings.length})</summary>${list(pv.warnings, 'muted', (x) => x.msg)}</details>` : ''}
        ${rows ? `<div class="table-wrap"><table data-testid="imp-table"><thead><tr><th>${T('ws.assetNo')}</th><th>${T('ws.name')}</th><th>${T('ws.type')}</th><th>${T('ws.serial')}</th><th>${T('ws.status')}</th><th>${T('ei.certs')}</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>${all.length > 60 ? `<div class="small muted">… +${all.length - 60}</div>` : ''}` : ''}`;
    }
    const ok = pv && (people || crew ? pv.add.length + pv.update.length : pv.add.length + pv.update.length + pv.certs.add.length + pv.certs.update.length) > 0;
    return `<div class="modal wide" role="dialog" data-testid="import-modal"><div class="card-head"><h2>📥 ${T(people ? 'pi.title' : crew ? 'cc.import' : 'ei.title')}</h2><button class="btn ghost icon" data-action="modal-close">✕</button></div>
      <p class="small muted">${T(people ? 'pi.help' : crew ? 'cc.importHelp' : 'ei.help')}</p>
      <div class="row"><label class="field grow"><span>Excel (.xlsx / .xls) / CSV</span><input type="file" id="imp-file" accept=".xlsx,.xls,.csv,.txt,.xml,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"></label><button class="btn" data-action="imp-template">⬇ ${T('pi.template')}</button></div>
      ${m.error ? `<p class="badge bad">⛔ ${esc(m.error)}</p>` : ''}${m.name ? `<p class="small muted">📄 ${esc(m.name)}</p>` : ''}${grid}${body}
      <div class="row" style="justify-content:flex-end"><button class="btn" data-action="modal-close">${T('ui.cancel')}</button><button class="btn primary" data-action="imp-apply" ${ok ? '' : 'disabled'}>${T('io.apply')}</button></div></div>`;
  }
  function erpImportModal(m) {
    const spec = ERP_IMPORTS[m.what], cols = spec.cols();
    const pv = m.rows ? spec.run(co(), data(), m.rows, m.map || undefined) : null;
    m.pv = pv;
    if (pv) m.map = { ...pv.map };
    const letter = (i) => { let x = ''; for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) x = String.fromCharCode(65 + ((n - 1) % 26)) + x; return x; };
    const grid = pv && pv.header.length ? `<details class="imp-map" ${m.mapOpen ? 'open' : ''}><summary>${T('jm.title')}</summary><div class="grid4">${cols.map((f) => `<label class="field"><span>${esc(erpColLabel(f.key))}${f.req ? ' *' : ''}</span><select data-impmap="${f.key}">${opt('', T('pi.none'), pv.map[f.key] >= 0 ? String(pv.map[f.key]) : '')}${pv.header.map((h, i) => opt(String(i), `${letter(i)} · ${h || '—'}`, pv.map[f.key] >= 0 ? String(pv.map[f.key]) : '')).join('')}</select></label>`).join('')}</div></details>` : '';
    const ok = pv && (m.what === 'pay' ? pv.items.length : pv.add.length + pv.update.length) > 0;
    return `<div class="modal wide" role="dialog" data-testid="import-modal" data-what="${esc(m.what)}"><div class="card-head"><h2>📥 ${T(spec.title)}</h2><button class="btn ghost icon" data-action="modal-close">✕</button></div>
      <p class="small muted">${T(spec.help)}</p>
      <div class="row"><label class="field grow"><span>Excel (.xlsx / .xls) / CSV</span><input type="file" id="imp-file" accept=".xlsx,.xls,.csv,.txt,.xml,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"></label><button class="btn" data-action="imp-template">⬇ ${T('pi.template')}</button></div>
      ${m.error ? `<p class="badge bad">⛔ ${esc(m.error)}</p>` : ''}${m.name ? `<p class="small muted">📄 ${esc(m.name)}</p>` : ''}${grid}${pv ? erpImportBody(m.what, pv) : ''}
      <div class="row" style="justify-content:flex-end"><button class="btn" data-action="modal-close">${T('ui.cancel')}</button><button class="btn primary" data-action="imp-apply" ${ok ? '' : 'disabled'}>${T('io.apply')}</button></div></div>`;
  }
  function viewPeople() {
    const c = co(), d = data(), q = ui.peopleQ.toLowerCase();
    const skills = C.skillList(c, d), sk = ui.peopleSkill || '';
    const list = d.employees.filter((e) => (!q || [e.empNo, e.name.en, e.name.ar, e.role, e.type, e.position, ...(e.skills || []).map((x) => x.skill)].some((x) => String(x || '').toLowerCase().includes(q))) && (!sk || C.skillsMatch(e, [sk]).length))
      .sort((a, b) => (sk ? (LEVEL_RANK[C.skillsMatch(b, [sk])[0]?.level] || 0) - (LEVEL_RANK[C.skillsMatch(a, [sk])[0]?.level] || 0) : 0));
    const imp = canEdit() && can('import/apply') ? `<button class="btn" data-action="imp-open" data-what="people">📥 ${T('pi.title')}</button>` : '';
    return `${pageHead(T('nav.people'), `${list.length}`, `<input id="people-q" type="search" placeholder="${T('ui.search')}" value="${esc(ui.peopleQ)}">${skills.length ? `<select id="people-skill" aria-label="${T('sk.skill')}">${opt('', T('sk.any'), sk)}${skills.map((x) => opt(x, x, sk)).join('')}</select>` : ''}${imp}${isAdmin() ? `<a class="btn" href="#/m/qr" data-testid="qr-open">▦ ${T('qr.open')}</a><button class="btn" data-action="acc-open" data-testid="acc-open">🔑 ${T('acc.open')}</button>` : ''}${canEdit() ? `<button class="btn primary" data-action="emp-new">＋ ${T('ui.add')}</button>` : ''}`)}
      <section class="card flush"><div class="table-wrap"><table><thead><tr><th>${T('f.empNo')}</th><th>${T('f.name')}</th><th>${T('f.role')}</th><th>${T('f.type')}</th><th>${T('f.site')}</th><th>${T('f.client')}</th><th>${T('f.mobile')}</th><th>${T('sk.title')}</th><th>${T('cs.title')}</th><th>${T('ui.period')}</th></tr></thead>
      <tbody>${list.map((e) => `<tr class="${canEdit() ? 'click' : ''}" ${canEdit() ? `data-action="emp-open" data-id="${esc(e.id)}"` : ''}><td class="mono">${esc(e.empNo)}</td><td><b>${esc(e.name.en)}</b><div class="small muted">${esc(e.name.ar)}</div></td><td>${esc(e.role)}</td><td><span class="badge">${esc(e.type)}</span></td><td>${esc(siteName(e.site))}</td><td>${esc(e.client || '—')}</td><td class="mono small">${esc(e.mobile || '')}</td><td class="sk-cell">${skillChips(e.skills, sk ? [sk] : []) || '<span class="muted small">—</span>'}</td><td data-action="noop">${crewCell(e)}</td><td class="small">${T(`p.${c.lists.periods.byType[e.type] || c.lists.periods.default}`)}</td></tr>`).join('')}</tbody></table></div></section>`;
  }
  function crewCell(e) {
    const s = C.crewStatusOf(co(), data(), e, today());
    const badge = `<span class="badge cs-${s.status.toLowerCase()}" data-cs-of="${esc(e.id)}" title="${s.manual ? `${T('cs.manual')}${s.until ? ` · ${T('cs.until')} ${s.until}` : ''}` : T('cs.auto')}">${T(`cs.${s.status}`)}${s.manual ? ' ✎' : ''}</span>`;
    if (!canEdit()) return badge;
    return `${badge} <select class="sm" data-crew-status="${esc(e.id)}" aria-label="${T('cs.title')}">${opt('', T('cs.auto'), s.manual ? s.status : '')}${C.CREW_STATUSES.map((x) => opt(x, T(`cs.${x}`), s.manual ? s.status : '')).join('')}</select>`;
  }
  function empModal(m) {
    const c = co(), e = m.draft;
    const f = (k, label, type = 'text', extra = '') => `<label class="field"><span>${label}</span><input type="${type}" data-m="${k}" value="${esc(k.includes('.') ? e.name[k.split('.')[1]] : e[k])}" ${extra}></label>`;
    return `<div class="modal" role="dialog"><div class="card-head"><h2>${esc(e.empNo || T('ui.add'))}</h2><button class="btn ghost icon" data-action="modal-close">✕</button></div>
      <div class="grid3">${f('empNo', T('f.empNo'), 'text', 'class="mono" required')}${f('name.en', T('f.nameEn'))}${f('name.ar', T('f.nameAr'), 'text', 'dir="rtl"')}
        <label class="field"><span>${T('f.role')}</span><select data-m="role">${c.lists.roles.map((x) => opt(x, x, e.role)).join('')}</select></label>
        <label class="field"><span>${T('f.team')}</span><select data-m="team" data-testid="emp-team">${C.TEAMS.map((x) => opt(x, T(`team.${x}`), C.teamOf(e))).join('')}</select></label>
        <label class="field"><span>${T('f.approver')}</span><select data-m="approver" data-testid="emp-approver">${opt('', '—', e.approver || '')}${data().employees.filter((x) => x.id !== e.id && x.active !== false).map((x) => opt(x.id, `${x.empNo} · ${empName(x)}`, e.approver || '')).join('')}</select></label>
        <label class="field"><span>${T('f.approver2')}</span><select data-m="approver2" data-testid="emp-approver2">${opt('', '—', e.approver2 || '')}${data().employees.filter((x) => x.id !== e.id && x.active !== false).map((x) => opt(x.id, `${x.empNo} · ${empName(x)}`, e.approver2 || '')).join('')}</select></label>
        <label class="field"><span>${T('f.type')}</span><select data-m="type">${c.lists.employmentTypes.map((x) => opt(x, x, e.type)).join('')}</select></label>
        <label class="field"><span>${T('f.site')}</span><select data-m="site">${c.lists.sites.map((x) => opt(x.id, L(x.name), e.site)).join('')}</select></label>
        <label class="field"><span>${T('f.client')}</span><select data-m="client">${opt('', '—', e.client)}${c.lists.clients.map((x) => opt(x.code, x.code, e.client)).join('')}</select></label>
        ${f('position', T('f.position'))}${f('rotation', T('f.rotation'), 'text', 'placeholder="11/1"')}${f('department', T('f.department'))}${f('area', T('f.area'))}
        ${f('mobile', T('f.mobile'), 'tel')}${f('nationality', T('f.nationality'))}<div class="field"><span>${T('f.pin')}</span><div class="row" data-testid="emp-pin">${!m.isNew && C.accountRoleOf(e) !== 'office' ? `<span class="badge good" data-testid="emp-pin-tech">🪪 ${T('acc.techOk')}</span>` : (Cloud.cfg() ? hasAccount(e) : C.hasPin(e)) ? `<span class="badge good">✓ ${T('acc.has')}</span>` : `<span class="badge">${T('acc.none')}</span>`}${isAdmin() && !m.isNew && C.accountRoleOf(e) === 'office' ? `<button type="button" class="btn sm" data-action="pin-reset" data-testid="pin-reset">🔑 ${T(C.hasPin(e) || hasAccount(e) ? 'pin.reset' : 'acc.createOne')}</button>` : ''}</div></div>${f('leaveDays', T('lv.daysEmp'), 'number', `min="0" placeholder="${esc(c.lists.leaveDays ?? 30)}"`)}
        <label class="field"><span>${T('f.active')}</span><select data-m="active" data-bool>${opt('true', T('ui.yes'), String(e.active !== false))}${opt('false', T('ui.no'), String(e.active !== false))}</select></label></div>
      <fieldset class="stack sk-edit" data-testid="emp-skills"><legend>🎯 ${T('sk.title')}</legend><datalist id="sk-list">${C.skillList(c, data()).map((x) => `<option value="${esc(x)}">`).join('')}</datalist>
        ${(e.skills || []).map((x, i) => `<div class="row sk-row"><input data-m="skills.${i}.skill" list="sk-list" placeholder="${T('sk.skill')}" value="${esc(x.skill || '')}" aria-label="${T('sk.skill')}"><select data-m="skills.${i}.level" aria-label="${T('sk.level')}">${opt('', lvText(''), x.level || '')}${C.SKILL_LEVELS.map((lv) => opt(lv, lvText(lv), x.level || '')).join('')}</select><input class="grow" data-m="skills.${i}.note" placeholder="${T('sk.note')}" value="${esc(x.note || '')}" aria-label="${T('sk.note')}"><button type="button" class="btn ghost icon" data-action="sk-del" data-i="${i}" aria-label="${T('ui.delete')}">✕</button></div>`).join('') || `<p class="small muted">${T('sk.none')}</p>`}
        <div><button type="button" class="btn sm" data-action="sk-add">${T('sk.add')}</button></div></fieldset>
      ${payFieldsHtml(e)}
      ${empCrewSections(m)}
      <div class="row" style="justify-content:space-between">${m.isNew ? '<span></span>' : `<button class="btn danger" data-action="emp-delete">${T('ui.delete')}</button>`}<div class="row"><button class="btn" data-action="modal-close">${T('ui.cancel')}</button><button class="btn primary" data-action="emp-save">${T('ui.save')}</button></div></div></div>`;
  }

  // ---------------- accounts, PINs and the invitation sheet
  // PINs are random, shown ONCE on the invitation sheet (print / PDF / CSV / WhatsApp) and only stored hashed.
  const appLink = () => (Cloud.cfg() ? Cloud.link() : `${location.href.split('#')[0]}#/field`);
  const hasAccount = (e) => (Cloud.cfg() ? (ui.cloud.pins || []).some((p) => p.empId === e.id) || (ui.cloud.members || []).some((m) => m.emp_id === e.id) : C.hasPin(e));
  const kindT = (e) => T(C.accountRoleOf(e) === 'office' ? 'acc.kind.office' : 'acc.kind.tech');
  function accountsModal(m) {
    const list = data().employees.filter((e) => e.active !== false && C.accountRoleOf(e) === 'office');
    const n = list.filter((e) => m.sel.includes(e.id)).length;
    const cloudWait = Cloud.cfg() && !ui.cloud.members;
    return `<div class="modal wide" role="dialog" aria-labelledby="acc-h" data-testid="acc-modal"><div class="card-head"><h2 id="acc-h">🔑 ${T('acc.title')}</h2><button class="btn ghost icon" data-action="modal-close" aria-label="${T('ui.close')}">✕</button></div>
      <p class="small muted">${T('acc.help')}</p>
      <p class="badge info" data-testid="acc-tech-note">👷 ${T('acc.techNote')} <a class="btn sm" href="#/m/qr" data-action="modal-close">▦ ${T('qr.open')}</a></p>
      ${cloudWait ? `<p class="badge warn">${T('cloud.loading')}</p>` : ''}
      <div class="row"><button class="btn sm" data-action="acc-all" data-v="new">${T('acc.selNew')}</button><button class="btn sm" data-action="acc-all" data-v="all">${T('acc.selAll')}</button><button class="btn sm" data-action="acc-all" data-v="none">${T('acc.selNone')}</button></div>
      <div class="table-wrap"><table data-testid="acc-table"><thead><tr><th></th><th>${T('f.empNo')}</th><th>${T('f.name')}</th><th>${T('f.team')}</th><th>${T('acc.kind')}</th><th>${T('acc.state')}</th></tr></thead><tbody>
      ${list.map((e) => `<tr data-acc-row="${esc(e.id)}"><td><input type="checkbox" data-acc="${esc(e.id)}" ${m.sel.includes(e.id) ? 'checked' : ''} aria-label="${esc(`${e.empNo} ${empName(e)}`)}"></td><td class="mono">${esc(e.empNo)}</td><td>${esc(empName(e))}</td><td>${T(`team.${C.teamOf(e)}`)}</td><td>${kindT(e)}</td>
        <td>${hasAccount(e) ? `<span class="badge good">✓ ${T('acc.has')}${e.pinMust ? ` · ${T('acc.mustChange')}` : ''}</span>` : `<span class="badge">${T('acc.none')}</span>`}</td></tr>`).join('')}</tbody></table></div>
      <p class="small muted">⚠ ${T('acc.again')}</p>
      <div class="row" style="justify-content:flex-end"><button class="btn" data-action="modal-close">${T('ui.cancel')}</button><button class="btn primary" data-action="acc-create" data-testid="acc-create" ${n && !cloudWait ? '' : 'disabled'}>🔑 ${T('acc.create', { n })}</button></div></div>`;
  }
  /** New PINs for these people: local devices store the hash in the person's record (and an office user for office
   *  staff); cloud companies create the accounts on the server (ops-admin), which keeps the hash. */
  async function createAccounts(ids) {
    const people = ids.map((id) => C.empById(data(), id)).filter(Boolean);
    if (!people.length) return;
    let rows;
    if (Cloud.cfg()) {
      try {
        const r = await Cloud.fn('ops-admin', { action: 'accounts', companyId: co().id, people: people.map((e) => ({ empId: e.id, empNo: e.empNo, name: { en: L(e.name, 'en'), ar: L(e.name, 'ar') }, kind: C.accountRoleOf(e) })) });
        rows = r.accounts.map((a) => ({ emp: a.empId, pin: a.pin }));
        const cfg = store.get().prefs.cloud;
        if (cfg && r.join) store.dispatch({ type: 'prefs/set', payload: { cloud: { ...cfg, joins: { ...(cfg.joins || {}), [co().id]: r.join } } } });
        ui.cloud.members = null; ui.cloud.pins = null;
      } catch (e) { return toast(`⚠ ${e.message}`, 'bad'); }
    } else {
      const taken = new Set();
      rows = people.map((e) => ({ emp: e.id, pin: C.newPin(taken) }));
      const hashes = Object.fromEntries(rows.map((r) => [r.emp, C.pinHash(r.pin)]));
      if (!act('pin/bulk', { items: rows.map((r) => ({ emp: r.emp, hash: hashes[r.emp], must: true })) }).ok) return;
      const c = C.clone(co()); let users = false;
      for (const e of people.filter((x) => C.accountRoleOf(x) === 'office')) { // office staff: an office sign-in linked to the person
        const u = c.users.find((x) => x.emp === e.id);
        if (u) { Reflect.deleteProperty(u, 'pin'); u.pinHash = C.pinHash(rows.find((r) => r.emp === e.id).pin); u.pinMust = true; } else c.users.push({ id: C.uid('u'), name: empName(e), level: 'viewer', dept: 'ops', emp: e.id, pinHash: C.pinHash(rows.find((r) => r.emp === e.id).pin), pinMust: true });
        users = true;
      }
      if (users) act('company/save', c);
    }
    ui.invite = { rows, at: new Date().toISOString(), link: appLink(), next: 0 };
    ui.modal = null;
    location.hash = '#/m/invite';
    render();
  }
  function inviteText(e, pin, lg) {
    return C.t(lg, 'ivt.wa', { name: L(e.name, lg) || L(e.name), no: e.empNo, pin, link: ui.invite.link, co: L(co().name, lg) });
  }
  const waNum = (e) => String(e?.mobile || '').replace(/[^\d]/g, '');
  const waHref = (e, pin) => `https://wa.me/${waNum(e)}?text=${encodeURIComponent(`${inviteText(e, pin, 'ar')}\n\n${inviteText(e, pin, 'en')}`)}`;
  function qrSvg(text) {
    const q = qrcode(0, 'M'); q.addData(unescape(encodeURIComponent(text)), 'Byte'); q.make();
    return q.createSvgTag({ cellSize: 3, margin: 2, scalable: true }).replace('<svg ', '<svg role="img" aria-label="QR" class="qr" ');
  }
  /** The invitation sheet: shown once, right after accounts are created or a PIN is reset. */
  function viewInvite() {
    const v = ui.invite;
    if (!v) return `${pageHead(`🔑 ${T('ivt.title')}`)}<section class="card stack"><p data-testid="inv-gone">${T('ivt.gone')}</p><a class="btn" href="#/m/people">👥 ${T('nav.people')}</a></section>`;
    const rows = v.rows.map((r) => ({ ...r, e: C.empById(data(), r.emp) })).filter((r) => r.e);
    const qr = qrSvg(v.link);
    const withMobile = rows.filter((r) => waNum(r.e));
    const next = withMobile[v.next];
    return `${pageHead(`🔑 ${T('ivt.title')}`, `${rows.length}`, `<button class="btn" data-action="inv-csv" data-testid="inv-csv">⤓ CSV</button><button class="btn" data-action="pdf" data-testid="inv-pdf">📄 PDF</button><button class="btn" data-action="print">🖨 ${T('ui.print')}</button>${next ? `<a class="btn wa" href="${esc(waHref(next.e, next.pin))}" target="_blank" rel="noopener" data-action="inv-wa-next" data-testid="inv-wa-all">🟢 ${T('ivt.waAll', { i: v.next + 1, n: withMobile.length })}</a>` : withMobile.length ? `<span class="badge good">✓ ${T('ivt.waDone')}</span>` : ''}<button class="btn danger" data-action="inv-close" data-testid="inv-close">✕ ${T('ivt.close')}</button>`)}
      <p class="badge warn no-print" data-testid="inv-once">⚠ ${T('ivt.once')}</p>
      <div class="inv-grid" data-testid="inv-sheet">${rows.map((r) => `<article class="inv-card" data-inv="${esc(r.e.id)}">
        <div class="inv-head">${logo()}<strong>${esc(L(co().name))}</strong></div>
        <div class="inv-body"><div class="inv-qr">${qr}</div><dl class="inv-dl">
          <dt>الاسم · Name</dt><dd><b>${esc(L(r.e.name, 'ar') || empName(r.e))}</b><br>${esc(L(r.e.name, 'en'))}</dd>
          <dt>الرقم الوظيفي · Employee no.</dt><dd class="mono">${esc(r.e.empNo)}</dd>
          <dt>الرمز السري · PIN</dt><dd class="mono inv-pin" data-pin="${esc(r.pin)}">${esc(r.pin)}</dd>
          <dt>التطبيق · App</dt><dd class="mono small inv-link">${esc(v.link.length > 70 ? `${v.link.slice(0, 67)}…` : v.link)}</dd></dl></div>
        <p class="small inv-note" dir="rtl" lang="ar">${C.t('ar', 'ivt.note')}</p><p class="small inv-note" dir="ltr" lang="en">${C.t('en', 'ivt.note')}</p>
        ${waNum(r.e) ? `<a class="btn wa sm no-print" href="${esc(waHref(r.e, r.pin))}" target="_blank" rel="noopener" data-testid="inv-wa">🟢 ${T('ivt.wa1')}</a>` : `<span class="small muted no-print">${T('ivt.noMobile')}</span>`}</article>`).join('')}</div>`;
  }
  /** One QR for everyone: technicians scan it and type their employee number (cloud: the link carries the company's join key). */
  function viewCompanyQr() {
    const cl = Cloud.cfg(), cid = co().id;
    if (cl && !cl.joins?.[cid]) {
      if (!ui.qrBusy) {
        ui.qrBusy = true;
        Cloud.fn('ops-admin', { action: 'join-key', companyId: cid })
          .then((r) => { const cfg = store.get().prefs.cloud; store.dispatch({ type: 'prefs/set', payload: { cloud: { ...cfg, joins: { ...(cfg.joins || {}), [cid]: r.join } } } }); })
          .catch((e) => toast(`⚠ ${e.message}`, 'bad'))
          .finally(() => { ui.qrBusy = false; render(); });
      }
      return `${pageHead(`▦ ${T('qr.title')}`)}<section class="card"><p role="status">⏳ ${T('qr.loading')}</p></section>`;
    }
    const link = appLink();
    const wa = `https://wa.me/?text=${encodeURIComponent(`🏢 ${L(co().name, 'ar')}\n${C.t('ar', 'qr.waText')}\n\n🏢 ${L(co().name, 'en')}\n${C.t('en', 'qr.waText')}\n\n${link}`)}`;
    const steps = (lg) => `<div><ol class="qr-steps" lang="${lg}" dir="${lg === 'ar' ? 'rtl' : 'ltr'}"><li>${C.t(lg, 'qr.s1')}</li><li>${C.t(lg, 'qr.s2')}</li><li>${C.t(lg, 'qr.s3')}</li></ol><p class="small" lang="${lg}" dir="${lg === 'ar' ? 'rtl' : 'ltr'}">${C.t(lg, 'qr.office')}</p></div>`;
    return `${pageHead(`▦ ${T('qr.title')}`, '', `<button class="btn" data-action="copy-text" data-text="${esc(link)}" data-testid="qr-copy">⧉ ${T('qr.copy')}</button><a class="btn wa" href="${esc(wa)}" target="_blank" rel="noopener" data-testid="qr-wa">🟢 ${T('qr.wa')}</a><button class="btn" data-action="pdf">📄 PDF</button><button class="btn" data-action="print">🖨 ${T('ui.print')}</button>`)}
      <p class="small muted no-print">${T('qr.sub')}</p>
      <article class="qr-poster" data-testid="qr-poster">
        <div class="inv-head">${logo()}<strong>${esc(L(co().name))}</strong></div>
        <div class="qr-big">${qrSvg(link).replace('class="qr"', 'class="qr" data-testid="qr-code"')}</div>
        <div class="qr-cols">${steps('ar')}${steps('en')}</div>
        <p class="mono small qr-link" data-testid="qr-link">${esc(link.length > 90 ? `${link.slice(0, 87)}…` : link)}</p>
      </article>
      <p class="small muted no-print" data-testid="qr-priv">🔐 ${T('qr.priv')}</p>`;
  }
  function inviteCsv() {
    const v = ui.invite;
    const rows = v.rows.map((r) => ({ ...r, e: C.empById(data(), r.emp) })).filter((r) => r.e);
    const head = ['Employee no. / الرقم الوظيفي', 'Name (EN)', 'الاسم', 'PIN / الرمز السري', 'App link / رابط التطبيق', 'WhatsApp'];
    download(`${slug()}_invitations_${today()}.csv`, C.csv([head, ...rows.map((r) => [r.e.empNo, L(r.e.name, 'en'), L(r.e.name, 'ar'), r.pin, v.link, waNum(r.e) ? waHref(r.e, r.pin) : ''])]), 'text/csv;charset=utf-8');
  }
  /** Office sign-in (local devices): a new PIN is asked at the first sign-in after an account was created or reset. */
  function newPinForm() {
    const x = ui.newPin;
    return `<form class="login-box stack" data-form="newpin" data-testid="newpin" autocomplete="off"><h2>🔑 ${T('pin.newTitle')}</h2><p class="small muted">${T('pin.newHelp')}</p>
      <label class="field"><span>${T('pin.new')}</span><input id="np-1" type="password" minlength="6" maxlength="64" autocomplete="new-password"></label>
      <label class="field"><span>${T('pin.again')}</span><input id="np-2" type="password" minlength="6" maxlength="64" autocomplete="new-password"></label>
      ${x.err ? `<p class="badge bad" role="alert">${T(x.err)}</p>` : ''}
      <button class="btn primary big-cta" type="submit" data-action="np-save">${T('pin.save')}</button></form>`;
  }

  // ---------------- WhatsApp hub (management → crew)
  const MGMT_TEMPLATES = ['dispatch', 'reminder', 'alert'];
  function waMgmtText() {
    const c = co(), d = data(), j = d.jobs.find((x) => x.id === ui.wa.job);
    if (!j) return '';
    return C.WA.mgmt[ui.wa.template]({ company: c, data: d, job: j, lang: lang(), date: ui.wa.date, text: ui.wa.alert });
  }
  function viewWaMgmt() {
    const c = co(), d = data();
    const jobs = d.jobs.filter((j) => j.status !== 'Cancelled');
    if (!ui.wa.job || !jobs.some((j) => j.id === ui.wa.job)) ui.wa.job = (jobs.find((j) => j.status === 'In Progress') || jobs[0])?.id || '';
    if (!ui.wa.dirty) ui.wa.text = waMgmtText();
    const to = d.settings.wa.crew[ui.wa.job] || '';
    return `${pageHead(`💬 ${T('wa.hub')}`, T('wa.toCrew'))}
      <section class="card stack">
        <div class="grid3">
          <label class="field"><span>${T('wa.l.job')}</span><select id="wa-job">${jobs.map((j) => opt(j.id, `${j.wbs} · ${T(`status.${j.status}`)}`, ui.wa.job)).join('')}</select></label>
          <label class="field"><span>${T('wa.template')}</span><select id="wa-template">${MGMT_TEMPLATES.map((x) => opt(x, T(`wa.t.${x}`), ui.wa.template)).join('')}</select></label>
          <label class="field"><span>${T('f.date')}</span><input type="date" id="wa-date" value="${esc(ui.wa.date)}"></label>
          ${ui.wa.template === 'alert' ? `<label class="field span-all"><span>${T('wa.alertText')}</span><input id="wa-alert" value="${esc(ui.wa.alert)}"></label>` : ''}
          <label class="field span2"><span>${T('wa.crewNumbers')} · ${T('f.whatsapp')}</span><input id="wa-to" class="mono" value="${esc(to)}" placeholder="+9665XXXXXXXX / https://chat.whatsapp.com/…" ${canEdit() ? '' : 'disabled'}></label>
          <div class="field"><span>&nbsp;</span>${canEdit() ? `<button class="btn" data-action="wa-save-number">💾 ${T('ui.save')}</button>` : ''}</div>
        </div>
        <label class="field"><span>${T('wa.preview')}</span><textarea id="wa-text" class="wa-preview" dir="auto">${esc(ui.wa.text)}</textarea></label>
        <div class="row"><button class="btn wa" data-action="wa-send">🟢 ${T('wa.send')}</button><button class="btn" data-action="wa-copy">📋 ${T('ui.copy')}</button>${ui.wa.dirty ? `<button class="btn ghost" data-action="wa-reset">↻</button>` : ''}</div>
      </section>
      <section class="card"><h2>${T('wa.crewNumbers')}</h2><div class="table-wrap"><table><thead><tr><th>${T('f.wbs')}</th><th>${T('f.site')}</th><th>${T('f.whatsapp')}</th></tr></thead><tbody>
        ${jobs.map((j) => `<tr><td class="mono">${esc(j.wbs)}</td><td>${esc(siteName(j.site))}</td><td class="mono small">${esc(d.settings.wa.crew[j.id] || '—')}</td></tr>`).join('')}</tbody></table></div>
        <p class="small muted">${T('wa.mgmtNumber')}: <span class="mono">${esc(d.settings.wa.mgmt || '—')}</span></p></section>`;
  }
  function sendWa(to, text) {
    if (!to) return toast(T('wa.noNumber'), 'bad');
    const l = C.WA.link(to, text);
    if (l.copyFirst) { copy(text); toast(T('wa.group')); }
    window.open(l.url, '_blank', 'noopener');
  }

  // ---------------- import / export / sync
  function viewIO() {
    const d = data(), p = tsPeriod(), s = d.settings.sync;
    const tgt = ui.syncTarget || s.target || 'rest';
    const ex = (what, fmt, label) => `<button class="btn" data-export="${what}:${fmt}">⬇ ${label}</button>`;
    const pv = ui.io.preview;
    return `${pageHead(T('nav.io'), `${T('ui.period')}: ${esc(p.from)} → ${esc(p.to)}`, tsToolbar(false))}
      <section class="card stack"><h2>⬇ ${T('io.export')}</h2>
        <div class="row"><span class="small">${T('io.layout')}:</span><div class="seg">${['matrix', 'long'].map((x) => `<button data-action="io-layout" data-v="${x}" aria-pressed="${ui.io.layout === x}">${T(`io.${x}`)}</button>`).join('')}</div></div>
        <div class="table-wrap"><table><tbody>
          <tr><td><b>${T('io.employees')}</b></td><td class="row">${ex('employees', 'csv', T('io.csv'))}${ex('employees', 'xlsx', T('io.xlsx'))}${ex('employees', 'xls', T('io.xls'))}</td></tr>
          <tr><td><b>${T('io.timesheet')}</b></td><td class="row">${ex('timesheet', 'csv', T('io.csv'))}${ex('timesheet', 'xlsx', T('io.xlsx'))}${ex('timesheet', 'xls', T('io.xls'))}</td></tr>
          <tr><td><b>${T('io.combined')}</b></td><td class="row">${ex('combined', 'csv', T('io.csv'))}${ex('combined', 'xlsx', T('io.xlsx'))}${ex('combined', 'xls', T('io.xls'))}</td></tr>
          <tr><td><b>${T('io.summary')}</b></td><td class="row">${ex('summary', 'csv', T('io.csv'))}${ex('summary', 'xlsx', T('io.xlsx'))}${ex('summary', 'xls', T('io.xls'))}<button class="btn" data-action="print-summary">🖨 PDF</button></td></tr>
          <tr><td><b>${T('io.jobs')}</b></td><td class="row">${ex('jobs', 'csv', T('io.csv'))}${ex('jobs', 'xlsx', T('io.xlsx'))}${ex('jobs', 'xls', T('io.xls'))}</td></tr>
          <tr><td><b>${T('io.workbook')}</b><div class="small muted">${T('io.workbookHint')}</div></td><td class="row"><label class="row small">${T('io.year')} <input id="wb-year" type="number" min="2000" max="2100" style="max-width:96px" value="${esc(ui.io.year)}"></label>${ex('workbook', 'xlsx', T('io.xlsx'))}</td></tr>
          <tr><td><b>${T('io.snapshot')}</b></td><td class="row">${ex('snapshot', 'json', 'JSON')}</td></tr>
          <tr><td><b>${T('io.fieldtime')}</b></td><td class="row">${ex('fieldtime', 'json', 'JSON')}</td></tr>
        </tbody></table></div></section>
      ${canEdit() ? `<section class="card stack"><h2>⬆ ${T('io.import')}</h2>
        <div class="grid3">
          <label class="field"><span>${T('io.import')}</span><select id="import-kind">${['timesheet', 'employees', 'combined', 'jobs', 'workbook', 'vacation', ...(isAdmin() ? ['fieldtime', 'snapshot'] : [])].map((x) => opt(x, T(`io.${x}`), ui.io.kind)).join('')}</select></label>
          ${ui.io.kind === 'jobs' ? `<label class="field"><span>&nbsp;</span><button class="btn" data-action="jobs-template" data-testid="jobs-template">⬇ ${T('jm.template')}</button></label>` : ''}
          <label class="field"><span>Excel (.xlsx / .xls) / CSV / JSON</span><input type="file" id="import-file" accept=".xlsx,.csv,.txt,.xls,.xml,.json,text/csv,application/json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"></label>
          ${ui.io.kind === 'snapshot' ? `<label class="field"><span>&nbsp;</span><select id="import-mode">${opt('merge', T('io.merge'), ui.io.mode)}${opt('replace', T('io.replace'), ui.io.mode)}</select></label>` : ''}
        </div>
        <div class="row"><button class="btn primary" data-action="import-preview">👁 ${T('io.preview')}</button><span class="small muted">${esc(ui.io.file?.name || '')}</span>
          ${isAdmin() ? `<span class="grow"></span><button class="btn" data-action="fts-local" title="${esc(T('io.ftsHint'))}">⇪ ${T('io.ftsLocal')}</button>` : ''}</div>
        ${pv ? `<div class="card" data-testid="import-preview"><h2>${T('io.preview')}</h2>${pv.html}<div class="row" style="margin-top:12px"><button class="btn primary" data-action="import-apply" ${pv.ok ? '' : 'disabled'}>✔ ${T('io.apply')}</button></div></div>` : ''}
      </section>` : ''}
      ${canEdit() ? ticketCard() : ''}
      ${isAdmin() ? `<section class="card stack"><h2>☁ ${T('sync.title')}</h2>
        <p class="small muted">ℹ ${T('sync.note')}</p>
        <div class="grid3">
          ${tgt === 'supabase' ? '' : `<label class="field"><span>${T('sync.enabled')}</span><select id="sync-enabled">${opt('false', T('ui.no'), String(s.enabled))}${opt('true', T('ui.yes'), String(s.enabled))}</select></label>`}
          <label class="field"><span>${T('sync.target')}</span><select id="sync-target">${[['supabase', 'Supabase (cloud accounts)'], ['rest', 'REST /api/sync'], ['webhook', 'Webhook'], ['powerautomate', 'Power Automate (HTTP)'], ['sharepoint', 'SharePoint List (via Power Automate)']].map(([v, l]) => opt(v, l, tgt)).join('')}</select></label>
          ${tgt === 'supabase' ? `<label class="field"><span>${T('cloud.url')}</span><input id="sync-url" class="mono" value="${fv('sync-url', s.target === 'supabase' ? s.url : Cloud.cfg()?.url || '')}" placeholder="https://xxxx.supabase.co" ${session.cloud ? 'disabled' : ''}></label>
          <label class="field"><span>${T('cloud.anon')}</span><input id="sync-anon" class="mono" value="${fv('sync-anon', Cloud.cfg()?.anonKey || '')}" ${session.cloud ? 'disabled' : ''}></label>
          ${session.cloud ? '' : `<label class="field"><span>${T('cloud.email')}</span><input id="cloud-email" type="email" autocomplete="username" value="${fv('cloud-email')}"></label><label class="field"><span>${T('cloud.password')}</span><input id="cloud-password" type="password" autocomplete="new-password" value="${fv('cloud-password')}"></label>`}`
          : `<label class="field"><span>${T('sync.url')}</span><input id="sync-url" class="mono" value="${esc(s.target === 'supabase' ? '' : s.url)}" placeholder="https://…/api/sync"></label>
          <label class="field"><span>${T('sync.token')}</span><input id="sync-token" type="password" value="${esc(s.token)}" autocomplete="off"></label>`}
        </div>
        ${tgt === 'supabase' && session.cloud ? `<p class="badge good">☁ ${T('cloud.as', { email: esc(session.email) })}</p>` : ''}
        <div class="row">${tgt === 'supabase' ? (session.cloud ? `<button class="btn" data-action="cloud-reload">⤓ ${T('cloud.reload')}</button>` : `<button class="btn primary" data-action="cloud-setup">☁ ${T('cloud.setup')}</button><button class="btn" data-action="cloud-signup">＋ ${T('cloud.signup')}</button>`) : `<button class="btn primary" data-action="sync-save">💾 ${T('ui.save')}</button>`}<button class="btn" data-action="sync-now">⟳ ${T('sync.now')}</button>
          <span class="badge ${d.outbox.length ? 'warn' : 'good'}">${T('sync.queue', { n: d.outbox.length })}</span><span class="small muted">${esc(ui.syncMsg)}${d.lastSync ? ` · ${esc(d.lastSync)}` : ''}</span></div>
        ${d.syncRejected?.length ? `<details><summary class="small">⚠ ${T('cloud.refused')}: ${d.syncRejected.length}</summary><ul class="small mono">${d.syncRejected.slice(0, 20).map((r) => `<li>${esc(r.reason)} · ${esc(r.id)}</li>`).join('')}</ul></details>` : ''}
      </section>` : ''}`;
  }
  // ---------------- Step 6: Smart ops — alerts, crew planning, smart fill-in, AI assistant
  // The AI key lives only in this browser (never in the store: not synced, exported or shown again).
  const AI_KEY = 'ops:ai';
  const aiCfg = () => { try { return JSON.parse(storage.getItem(AI_KEY) || 'null') || {}; } catch { return {}; } };
  const aiOn = () => /^sk-ant-/.test(aiCfg().key || '');
  const LEVEL_TONE = { bad: 'bad', warn: 'warn', info: 'info' };
  /** My department's alerts; timesheet periods only of people I may see (the Workshop never sees field technicians). */
  const myAlerts = () => C.alertsForDept(C.alerts(co(), data(), today()), dept()).filter((a) => a.kind !== 'tper' || (C.empById(data(), a.emp) && rvSees(C.empById(data(), a.emp))));
  function alertRow(a) {
    const act = a.kind === 'missing' && canEdit() ? `<button class="btn sm" data-action="alert-fill" data-emp="${esc(a.emp)}" data-from="${esc(a.dates[0])}" data-to="${esc(a.dates[a.dates.length - 1])}">✍ ${T('al.fill')}</button>`
      : a.kind === 'fleet' ? `<a class="btn sm" href="#/m/wbs" data-action="wbs-view" data-v="fleet">${T('al.open')}</a>`
        : a.kind === 'tper' ? `<button class="btn sm" data-action="rv-open" data-emp="${esc(a.emp)}" data-from="${esc(a.vars.from)}">${T('rv.open')}</button>`
        : a.kind === 'ccert' || a.kind === 'leave' ? `<button class="btn sm" data-action="crew-goto" data-v="${a.kind === 'ccert' ? 'certs' : 'leave'}">${T('al.open')}</button>`
        : a.kind === 'invoice' ? `<button class="btn sm" data-action="fin-goto" data-v="${a.job ? 'uninvoiced' : 'invoices'}">${T('al.open')}</button>`
        : a.kind === 'contract' || a.kind === 'crm' ? `<button class="btn sm" data-action="cl-goto" data-v="${a.kind === 'crm' ? 'activities' : 'contracts'}">${T('al.open')}</button>`
        : a.kind === 'cert' || a.kind === 'maint' ? `<button class="btn sm" data-action="eq-goto" data-v="${a.kind === 'cert' ? 'certs' : 'schedule'}">${T('al.open')}</button>`
        : `<a class="btn sm" href="#/m/people">${T('al.open')}</a>`;
    return `<li data-alert="${esc(a.id)}" data-kind="${a.kind}" data-level="${a.level}"><span class="badge ${LEVEL_TONE[a.level]}">${T(`al.k.${a.kind}`)}</span><span class="grow">${esc(C.alertText(a, lang()))}</span>${act}</li>`;
  }
  function alertsCard(list, max = 0) {
    const shown = max ? list.slice(0, max) : list;
    return `<div class="card" data-testid="alerts"><div class="card-head"><h2>🔔 ${T('al.title')} <span class="badge ${list.some((a) => a.level === 'bad') ? 'bad' : list.length ? 'warn' : 'good'}">${list.length}</span></h2>${max ? `<a class="small" href="#/m/smart">${T('nav.smart')} →</a>` : ''}</div>
      ${list.length ? `<ul class="alert-list">${shown.map(alertRow).join('')}</ul>${max && list.length > max ? `<p class="small muted">+${list.length - max}</p>` : ''}` : `<p class="muted small">${T('al.none')}</p>`}</div>`;
  }
  const reasonsText = (r) => r.reasons.map((x) => T(x.key, x.key === 'cp.skill' ? { ...x.vars, level: lvText(x.vars.level) } : x.vars)).join(' · ');
  function crewPlanCard() {
    const c = co(), d = data(), plan = C.crewPlan(c, d, today());
    const emp = (id) => d.employees.find((e) => e.id === id);
    return `<section class="card stack" data-testid="crew-plan"><h2>🧑‍🤝‍🧑 ${T('cp.title')}</h2><p class="small muted">${T('cp.hint')}</p>
      ${plan.length ? plan.map((p) => `<div class="plan" data-plan-site="${esc(p.site.id)}"><div class="row"><b class="grow">🛢 ${esc(L(p.site.name))}</b><span class="mono small">${esc(fmtDate(p.date))}</span>${p.size ? `<span class="badge">${sz(p.size)}</span>` : ''}${p.rec.target ? `<span class="badge ${FLAG_TONE[p.flag] || ''}">${T(`fl.${p.flag}`)}</span>` : ''}</div>
        ${p.assigned.length ? `<p class="small">✅ WBS <span class="mono">${esc(p.job.wbs)}</span>: ${p.assigned.map((id) => esc(empName(emp(id)) || id)).join(', ')}</p>`
          : p.suggest.rows.length ? `<ul class="cand-list">${p.suggest.rows.slice(0, 8).map((r) => `<li ${p.suggest.picks.includes(r.emp.id) ? 'class="pick"' : ''} data-cand="${esc(r.emp.id)}"><div><span aria-hidden="true">${p.suggest.picks.includes(r.emp.id) ? '✨' : '·'}</span> <b class="mono">${esc(r.emp.empNo)}</b> ${esc(empName(r.emp))} <span class="muted small">${esc(r.emp.position || r.emp.role)}</span></div><div class="small ${r.shortRest ? 'warn-text' : 'muted'}">${esc(reasonsText(r))}</div></li>`).join('')}</ul>
            ${canEdit() && p.suggest.picks.length ? `<div class="row" style="justify-content:flex-end"><button class="btn primary sm" data-action="plan-dispatch" data-site="${esc(p.site.id)}" data-date="${esc(p.date)}" data-size="${esc(p.size)}" data-crew="${esc(p.suggest.picks.join(','))}">🚀 ${T('cp.use')}</button></div>` : ''}`
            : `<p class="small muted">${T('cp.noReady')}</p>`}</div>`).join('') : `<p class="muted small">${T('cp.none')}</p>`}
    </section>`;
  }
  function aiPanel() {
    const s = ui.ai;
    if (!aiOn()) return `<section class="card stack" data-testid="ai-panel"><h2>🤖 ${T('ai.title')} <span class="badge">${T('ai.offShort')}</span></h2><p class="small">${T('ai.off')}</p><div><a class="btn" href="#/m/settings" data-action="goto-ai">⚙ ${T('ai.goSettings')}</a></div></section>`;
    const ctx = C.aiContext(co(), data(), today(), lang(), { anonymize: !!aiCfg().anon });
    return `<section class="card stack" data-testid="ai-panel"><h2>🤖 ${T('ai.title')} <span class="badge good">${T('ai.on')}</span></h2>
      <div class="row"><button class="btn primary" data-action="ai-report" ${s.busy ? 'disabled' : ''}>📝 ${T('ai.report')}</button></div>
      <div class="row"><input id="ai-q" class="grow" placeholder="${esc(T('ai.askPh'))}" value="${esc(s.q)}" aria-label="${esc(T('ai.ask'))}"><button class="btn" data-action="ai-ask" ${s.busy ? 'disabled' : ''}>💬 ${T('ai.send')}</button></div>
      <div id="ai-status" class="small" role="status" aria-live="polite">${s.busy ? `⏳ ${T('ai.thinking')}` : esc(s.error || '')}</div>
      ${s.answer ? `<div class="ai-answer" data-testid="ai-answer" dir="auto">${esc(s.answer)}</div><div class="row" style="justify-content:flex-end"><button class="btn sm" data-action="ai-copy">📋 ${T('ai.copy')}</button><button class="btn wa sm" data-action="ai-wa">🟢 WhatsApp</button></div>` : ''}
      <details><summary class="small">🔎 ${T('ai.sent')} (${Math.round(ctx.length / 100) / 10} KB)</summary><p class="small muted">${T('ai.sentHint')}</p><pre class="small mono ai-ctx" data-testid="ai-context">${esc(ctx)}</pre></details>
    </section>`;
  }
  function viewSmart() {
    const list = myAlerts();
    const opsSide = ['mgmt', 'ops'].includes(dept()); // crew planning and the assistant read rota / timesheet data
    return `${pageHead(`✨ ${T('nav.smart')}`, esc(fmtDate(today())))}${alertsCard(list)}${opsSide ? crewPlanCard() + aiPanel() : ''}`;
  }
  function aiCard() {
    const cfg = aiCfg(), on = aiOn(), dis = canEdit() ? '' : 'disabled';
    return `<section class="card stack" id="ai-settings" data-testid="ai-settings"><h2>🤖 ${T('ai.title')} <span class="badge ${on ? 'good' : ''}">${on ? T('ai.on') : T('ai.offShort')}</span></h2>
      <p class="small muted">${T('ai.keyNote')}</p>
      ${on ? `<div class="row"><span class="mono small grow">sk-ant-…${esc((cfg.key || '').slice(-4))} · ${esc(cfg.model || C.AI_MODEL)}</span><label class="check"><input type="checkbox" id="ai-anon" ${cfg.anon ? 'checked' : ''} ${dis}> ${T('ai.anon')}</label><button class="btn danger sm" data-action="ai-remove" ${dis}>🗑 ${T('ai.remove')}</button></div>`
        : `<div class="grid3"><label class="field span2"><span>${T('ai.key')}</span><input id="ai-key" type="password" autocomplete="off" spellcheck="false" class="mono" placeholder="${T('ai.keyPh')}" ${dis}></label>
          <label class="field"><span>${T('ai.model')}</span><input id="ai-model" class="mono" value="${esc(cfg.model || C.AI_MODEL)}" ${dis}></label></div>
          <div class="row"><label class="check grow"><input type="checkbox" id="ai-anon" ${cfg.anon ? 'checked' : ''} ${dis}> ${T('ai.anon')}</label><button class="btn primary" data-action="ai-save" ${dis}>🔑 ${T('ai.save')}</button></div>`}
    </section>`;
  }
  async function aiCall(question) {
    const cfg = aiCfg();
    if (!aiOn()) return; // never send anything without the user's own key
    ui.ai.busy = true; ui.ai.error = ''; ui.ai.answer = ''; render();
    try {
      const body = C.aiRequest(C.aiContext(co(), data(), today(), lang(), { anonymize: !!cfg.anon }), question, lang(), { model: cfg.model || C.AI_MODEL });
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST', credentials: 'omit', cache: 'no-store',
        headers: { 'content-type': 'application/json', 'x-api-key': cfg.key, 'anthropic-version': '2026-10-21', 'anthropic-beta': 'server-side-fallback-2026-07-01', 'anthropic-dangerous-direct-browser-access': 'true' },
        body: JSON.stringify(body),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j?.error?.message || `HTTP ${res.status}`);
      if (j.stop_reason === 'refusal') throw new Error(T('ai.refused'));
      ui.ai.answer = (j.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
      if (!ui.ai.answer) throw new Error(`${T('ai.err')} (${j.stop_reason || 'empty'})`);
    } catch (e) { ui.ai.error = `⛔ ${T('ai.err')}: ${e.message}`; }
    ui.ai.busy = false; render();
  }
  /** Smart fill-in: ranked WBS options for an employee and date (open jobs they are on, their past days, tickets). */
  function smartDatalist(emp, date) {
    const c = co(), list = C.fillSuggest(c, data(), { emp, date }).slice(0, 15);
    return `<datalist id="wbs-list">${list.map((x) => `<option value="${esc(x.wbs)}">${esc(x.site ? siteName(x.site) : '')}${x.uses ? ` · ${x.uses}×` : ''}</option>`).join('')}</datalist>`;
  }
  /** Suggestion chip: the WBS this person most likely worked that day + their usual code there. */
  function fillChip(emp, date, wbs, action) {
    const d = data(), c = co();
    const w = wbs || C.fillSuggest(c, d, { emp, date })[0]?.wbs || '';
    if (!w) return '';
    const s = C.fillCode(c, d, { emp, wbs: w });
    return `<div class="fill-chip" data-testid="fill-chip"><span>✨ ${T('sf.suggest')}: <b class="mono">${esc(s.code)}</b> · WBS <b class="mono">${esc(w)}</b>${s.site ? ` · ${esc(siteName(s.site))}` : ''}</span><button type="button" class="btn sm" data-action="${action}" data-wbs="${esc(w)}" data-code="${esc(s.code)}" data-site="${esc(s.site)}" title="${esc(T('sf.from'))}">${T('sf.apply')}</button></div>`;
  }
  // ---------------- Service tickets (CD): PDF text via pdf.js, scans via OCR (tesseract) — both loaded only when used,
  // from a pinned CDN version, and run only if the downloaded file matches its SHA-384 fingerprint.
  const CDN = 'https://cdn.jsdelivr.net/npm';
  const LIBS = {
    pdf: { url: `${CDN}/pdfjs-dist@6.5.438/build/pdf.min.mjs`, sri: 'sha384-6MTG6VynDVMfHzijur0VKc9BdrA6HaXHZd+pK6iGWh2acDj3CibR0CRwHizMoy1N' },
    pdfWorker: { url: `${CDN}/pdfjs-dist@6.5.438/build/pdf.worker.min.mjs`, sri: 'sha384-/+r9qqXFj/8aZJ0d2yiuf6sqAR9T1UyN6NdZoI8cMvzccicdUNx62wDS8JsPedce' },
    tess: { url: `${CDN}/tesseract.js@7.0.0/dist/tesseract.min.js`, sri: 'sha384-2BQ3U3OdKOb0Uczxqr41I9UvZkzr4V9Hv8uSzMMZAlmhsFClvdZX5wi5fDCzG+tM' },
    tessWorker: { url: `${CDN}/tesseract.js@7.0.0/dist/worker.min.js`, sri: 'sha384-iUyp1FxLBc4DYaSwxT1/G6elMdSh3vvQffNSmMiySoXDpk2XfS9ZcM4RjPSiqiw3' },
    tessCore: { url: `${CDN}/tesseract.js-core@7.0.0/tesseract-core-simd-lstm.wasm.js`, sri: 'sha384-1PHRxr8cs/w6IDh6HZYHEHS+Li9cfjahWYKnioD1xvjs7wZD20qpwhD2+ZvhDmHU' },
    // one-click PDF (html2canvas + jsPDF in one file), loaded the first time someone presses 📄 PDF
    h2p: { url: `${CDN}/html2pdf.js@0.14.0/dist/html2pdf.bundle.min.js`, sri: 'sha384-EaWTV/aVUkLz3tfwg3+5ycX7Q/d9ET9ruOKUgUuFIRUCfzHO1eo2J62a844iWPmY' },
  };
  const libCache = {};
  async function verifiedUrl(key) {
    if (libCache[key]) return libCache[key];
    const lib = LIBS[key];
    const r = await fetch(lib.url, { cache: 'force-cache', credentials: 'omit' });
    if (!r.ok) throw new Error(`${T('tk.libNet')} (${r.status})`);
    const buf = await r.arrayBuffer();
    const dig = `sha384-${btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-384', buf))))}`;
    if (dig !== lib.sri) throw new Error(T('tk.libBad'));
    return (libCache[key] = URL.createObjectURL(new Blob([buf], { type: 'text/javascript' })));
  }
  async function html2pdfLib() {
    if (window.html2pdf) return window.html2pdf;
    const src = await verifiedUrl('h2p');
    await new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error(T('tk.libNet'))); document.head.append(s); });
    if (typeof window.html2pdf !== 'function') throw new Error(T('tk.libBad'));
    return window.html2pdf;
  }
  /** Download the current page as an A4-landscape PDF: an off-screen copy styled like print (branded header and footer,
   *  the whole width of wide grids, light colours in dark mode), with "page n / N" on every page. Falls back to Print. */
  let pdfBusy = false;
  /** The PDF library reads only rgb / hex colours: colours that the browser computes as color(…) (from color-mix in the
   *  stylesheet, e.g. leave days) are written onto the copy as plain rgb, and gradients or shadows that use them are dropped. */
  function pdfSafeColors(root) {
    const cv = document.createElement('canvas'); cv.width = cv.height = 1;
    const cx = cv.getContext('2d', { willReadFrequently: true }), seen = new Map();
    // paint one pixel in the colour and read it back: always plain sRGB numbers
    const plain = (v) => { if (!seen.has(v)) { cx.clearRect(0, 0, 1, 1); cx.fillStyle = v; cx.fillRect(0, 0, 1, 1); const [r, g, b, a] = cx.getImageData(0, 0, 1, 1).data; seen.set(v, `rgba(${r}, ${g}, ${b}, ${Math.round((a / 255) * 1000) / 1000})`); } return seen.get(v); };
    const PROPS = ['color', 'background-color', 'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color', 'outline-color', 'text-decoration-color', 'column-rule-color', 'caret-color', 'fill', 'stroke'];
    for (const el of [root, ...root.querySelectorAll('*')]) {
      const cs = getComputedStyle(el);
      for (const p of PROPS) { const v = cs.getPropertyValue(p); if (v && v.includes('color(')) el.style.setProperty(p, plain(v), 'important'); }
      for (const p of ['background-image', 'box-shadow', 'text-shadow']) { const v = cs.getPropertyValue(p); if (v && v.includes('color(')) el.style.setProperty(p, 'none', 'important'); }
    }
  }
  async function savePdf() {
    const main = $('#main');
    if (!main || pdfBusy) return;
    pdfBusy = true;
    const page = (location.hash.split('/')[2] || 'page').replace(/\W+/g, '');
    const name = `${slug()}_${page}_${today()}.pdf`;
    let sheet = null, holder = null;
    toast(T('pdf.making'));
    try {
      const h2p = await html2pdfLib();
      sheet = document.createElement('div');
      sheet.className = 'pdf-sheet';
      sheet.dir = document.documentElement.dir || 'ltr';
      sheet.lang = document.documentElement.lang || lang();
      const clone = main.cloneNode(true);
      clone.removeAttribute('id');
      clone.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
      sheet.append(clone);
      // the holder keeps the copy off screen; html2pdf copies only the sheet itself into its own render area
      holder = document.createElement('div');
      holder.className = 'pdf-holder';
      holder.append(sheet);
      document.body.append(holder);
      const wide = [...clone.querySelectorAll('table')].reduce((a, t) => Math.max(a, t.scrollWidth), 0);
      const A4_INNER = 1062; // 297 mm − 16 mm margins, in CSS px
      const width = Math.min(Math.max(A4_INNER, wide + 32), 6000);
      sheet.style.width = `${width}px`;
      pdfSafeColors(sheet);
      await h2p().set({
        margin: [8, 8, 12, 8], filename: name, image: { type: 'jpeg', quality: 0.95 },
        html2canvas: { scale: width > 2400 ? 1.25 : 2, backgroundColor: '#ffffff', useCORS: true, logging: false, windowWidth: width, scrollX: 0, scrollY: 0 },
        // html2pdf lays the copy out at the page's inner width, so a wide grid gets a wider page (A4-landscape proportions):
        // it prints scaled down onto A4 instead of being cut off
        jsPDF: { unit: 'mm', format: width > A4_INNER ? [Math.round((width * 25.4) / 96 + 16), Math.round(((width * 25.4) / 96 + 16) * (210 / 297))] : 'a4', orientation: 'landscape', compress: true },
        pagebreak: { mode: ['css', 'legacy'], avoid: ['tr', '.kpi', '.card-head', '.print-header'] },
      }).from(sheet).toPdf().get('pdf').then((pdf) => {
        const n = pdf.internal.getNumberOfPages(), W = pdf.internal.pageSize.getWidth(), H = pdf.internal.pageSize.getHeight();
        for (let i = 1; i <= n; i++) { pdf.setPage(i); pdf.setFontSize(8); pdf.setTextColor(110); pdf.text(`${i} / ${n}`, W - 8, H - 5, { align: 'right' }); pdf.text(today(), 8, H - 5); }
      }).save();
      toast(T('pdf.done', { name }));
    } catch (e) {
      toast(T('pdf.fail', { err: e.message }), 'bad');
      setTimeout(() => window.print(), 300);
    } finally {
      holder?.remove();
      pdfBusy = false;
    }
  }
  async function pdfLib() {
    if (libCache.pdfMod) return libCache.pdfMod;
    const mod = await import(await verifiedUrl('pdf'));
    mod.GlobalWorkerOptions.workerSrc = await verifiedUrl('pdfWorker');
    return (libCache.pdfMod = mod);
  }
  async function pdfOpen(bytes) { return (await pdfLib()).getDocument({ data: bytes, isEvalSupported: false, disableFontFace: true, useSystemFonts: false }).promise; }
  async function pdfText(doc) {
    let text = '';
    for (let i = 1; i <= Math.min(doc.numPages, 10); i++) {
      const tc = await (await doc.getPage(i)).getTextContent();
      text += `${tc.items.map((it) => `${it.str}${it.hasEOL ? '\n' : ' '}`).join('')}\n`;
    }
    return text;
  }
  async function pdfPageImages(doc) {
    const out = [];
    for (let i = 1; i <= Math.min(doc.numPages, 4); i++) {
      const page = await doc.getPage(i), vp = page.getViewport({ scale: 2 });
      const cv = document.createElement('canvas'); cv.width = vp.width; cv.height = vp.height;
      await page.render({ canvasContext: cv.getContext('2d'), viewport: vp, canvas: cv }).promise;
      out.push(cv);
    }
    return out;
  }
  async function tesseract() {
    if (!window.Tesseract) {
      const src = await verifiedUrl('tess');
      await new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error(T('tk.libNet'))); document.head.append(s); });
    }
    return window.Tesseract;
  }
  async function ocrImages(images) {
    const Tess = await tesseract();
    const worker = await Tess.createWorker(lang() === 'ar' ? ['eng', 'ara'] : ['eng'], 1, {
      workerPath: await verifiedUrl('tessWorker'), workerBlobURL: false, corePath: `${await verifiedUrl('tessCore')}#core.js`,
      logger: (m) => { if (m.status) tkStatus(`🔍 ${m.status} ${m.progress ? `${Math.round(m.progress * 100)}%` : ''}`); },
    });
    try { let text = ''; for (const img of images) text += `${(await worker.recognize(img)).data.text}\n`; return text; } finally { await worker.terminate(); }
  }
  const tkStatus = (s) => { ui.ticket.status = s; const el = $('#ticket-status'); if (el) el.textContent = s; };
  async function ticketRead(mode) {
    const f = ui.ticket.file;
    if (!f) return toast(`⚠ ${T('tk.pick')}`, 'bad');
    ui.ticket.busy = true; ui.ticket.draft = null; render();
    try {
      let text = '';
      const isPdf = /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name);
      if (mode === 'text') {
        if (!isPdf) throw new Error(T('tk.notPdf'));
        tkStatus(`⏳ ${T('tk.loading')}`);
        text = await pdfText(await pdfOpen(new Uint8Array(await f.arrayBuffer())));
        if (text.replace(/\s/g, '').length < 20) throw new Error(T('tk.noText'));
      } else {
        tkStatus(`⏳ ${T('tk.loading')}`);
        const images = isPdf ? await pdfPageImages(await pdfOpen(new Uint8Array(await f.arrayBuffer()))) : [f];
        text = await ocrImages(images);
      }
      const t = C.parseTicket(co(), data(), text);
      const code = co().lists.combos?.find((x) => x.status === 'P' && x.allowances.length === 1 && x.allowances[0] === 'BONUS')?.symbol || C.statusSym(co(), 'P');
      ui.ticket.draft = { ...t, text, code, push: true };
      tkStatus(`✓ ${T('tk.found')}: ${t.found.length}`);
    } catch (e) { tkStatus(`⛔ ${e.message}`); }
    ui.ticket.busy = false; render();
  }
  function ticketCard() {
    const c = co(), d = data(), tk = ui.ticket, t = tk.draft;
    const ex = t && d.jobs.find((j) => t.wbs && String(j.wbs) === String(t.wbs) && !j.schedule);
    const mark = (k) => (t?.found.includes(k) ? ' ✓' : '');
    const f = (id, k, label, type = 'text') => `<label class="field"><span>${label}${mark(k)}</span><input id="tk-${id}" type="${type}" ${type === 'number' ? 'step="any"' : ''} value="${esc(t[k] ?? '')}" ${k === 'wbs' ? 'class="mono" list="wbs-list"' : ''}></label>`;
    return `<section class="card stack" data-testid="ticket-card"><h2>🧾 ${T('tk.title')}</h2><p class="small muted">${T('tk.hint')}</p>
      <div class="row"><input type="file" id="ticket-file" accept=".pdf,application/pdf,image/*" class="grow">
        <button class="btn primary" data-action="ticket-read" ${tk.busy ? 'disabled' : ''}>📄 ${T('tk.read')}</button>
        <button class="btn" data-action="ticket-ocr" ${tk.busy ? 'disabled' : ''} title="${esc(T('tk.ocrHint'))}">🔍 ${T('tk.ocr')}</button></div>
      <div class="small" id="ticket-status" role="status" aria-live="polite">${esc(tk.status || '')}</div>
      ${t ? `<div class="grid4">${f('no', 'ticketNo', T('tk.no'))}${f('date', 'date', T('f.date'), 'date')}${f('wbs', 'wbs', 'WBS')}
          <label class="field"><span>${T('f.site')}${mark('site')}</span><select id="tk-site">${opt('', '—', t.site)}${c.lists.sites.map((x) => opt(x.id, L(x.name), t.site)).join('')}</select></label>
          <label class="field"><span>${T('f.client')}${mark('client')}</span><select id="tk-client">${opt('', '—', t.client)}${c.lists.clients.map((x) => opt(x.code, x.code, t.client)).join('')}</select></label>
          ${f('joints', 'joints', T('f.joints'), 'number')}${f('hours', 'hours', T('tk.hours'), 'number')}${f('amount', 'amount', T('f.revenue'), 'number')}</div>
        <div class="field"><span>${T('f.size')}${mark('sizes')}</span><div class="bonus-grid">${c.lists.sizes.map((x) => `<button type="button" data-action="tk-size" data-size="${esc(x)}" aria-pressed="${t.sizes.includes(x)}"><bdi dir="ltr">${esc(x)}</bdi></button>`).join('')}</div></div>
        <div class="field"><span>${T('dp.crew')} (${t.crew.length})${mark('crew')}</span><div class="check-grid">${d.employees.filter((e) => e.active !== false).map((e) => `<label class="check"><input type="checkbox" data-tk-crew="${esc(e.id)}" ${t.crew.includes(e.id) ? 'checked' : ''}> <span class="mono">${esc(e.empNo)}</span> ${esc(empName(e))}</label>`).join('')}</div></div>
        <div class="row"><label class="check"><input type="checkbox" id="tk-push" ${t.push ? 'checked' : ''}> ${T('tk.push')}</label>
          <select id="tk-code" aria-label="${T('ci.code')}">${C.symbolColumns(c).map((x) => opt(x, x, t.code)).join('')}</select>
          <span class="grow"></span><span class="badge ${ex ? 'info' : 'good'}">${ex ? `${T('tk.existing')}: ${esc(ex.wbs)}` : T('tk.newJob')}</span>
          <button class="btn primary" data-action="ticket-save">💾 ${T('tk.save')}</button></div>
        <details><summary class="small">${T('tk.text')}</summary><pre class="small mono" style="white-space:pre-wrap;max-height:240px;overflow:auto">${esc(t.text)}</pre></details>${wbsDatalist()}` : ''}
    </section>`;
  }
  function exportFile(what, fmt) {
    const c = co(), d = data(), p = tsPeriod(), l = lang(), emps = tsEmployees();
    const base = `${slug()}_${what}_${p.from}_${p.to}`;
    const sheet = (name, title, rows) => ({ name, title: `${title} · ${p.from} → ${p.to}`, header: rows[0], rows: rows.slice(1) });
    const tsRows = () => (ui.io.layout === 'long' ? C.timesheetLong(c, d, p.days, l, emps) : C.timesheetMatrix(c, d, p.days, l, emps));
    const combined = () => { const er = C.employeesTable(c, d, l); const byNo = new Map(er.slice(1).map((r) => [r[0], r])); return [[...er[0], ...p.days], ...emps.map((e) => [...byNo.get(e.empNo), ...p.days.map((x) => C.encodeCell(d.ts[e.id]?.[x]))])]; };
    const tables = {
      employees: () => [sheet(T('io.employees'), T('io.employees'), C.employeesTable(c, d, l))],
      timesheet: () => [sheet(T('io.timesheet'), T('io.timesheet'), tsRows())],
      combined: () => (fmt === 'csv' ? [sheet('combined', T('io.combined'), combined())] : [sheet(T('io.employees'), T('io.employees'), C.employeesTable(c, d, l)), sheet(T('io.timesheet'), T('io.timesheet'), C.timesheetMatrix(c, d, p.days, l, emps))]),
      summary: () => { const pr = C.pobRange(c, d, p.days.filter((x) => x <= today())); return [sheet(T('io.summary'), T('sum.title'), C.summaryTable(c, d, p.days, l, emps)), sheet('POB', T('sum.pobTitle'), [['Date', ...Object.keys(pr.series[0]?.groups || {}), 'Total', 'In-Country', 'AL IN', 'AL OUT', 'UL IN', 'UL OUT'], ...pr.series.map((s) => [s.date, ...Object.values(s.groups), s.total, s.inCountry, s.leave.AL?.IN || 0, s.leave.AL?.OUT || 0, s.leave.UL?.IN || 0, s.leave.UL?.OUT || 0])])]; },
      jobs: () => [sheet(T('io.jobs'), T('io.jobs'), C.jobsTable(c, d, l))],
    };
    const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    if (what === 'workbook') {
      const y = Number(ui.io.year) || Number(today().slice(0, 4));
      const rows = C.companyWorkbook(c, d, y, emps, l);
      return download(`${slug()}_${y}_TimeSheet.xlsx`, C.Xlsx.write([{ name: `${slug().slice(0, 14)}-${y} TimeSheet`, rows, rtl: l === 'ar', freeze: { rows: 3, cols: 2 }, bold: [0, 1, 2] }]), XLSX_MIME);
    }
    if (what === 'fieldtime') return download(`${slug()}_fieldtime_${today()}.json`, JSON.stringify(C.toFieldTime(c, d), null, 2), 'application/json');
    if (what === 'snapshot') return download(`${slug()}_snapshot_${today()}.json`, JSON.stringify(C.snapshot(st(), st().activeId, { by: session?.name || me()?.empNo }), null, 2), 'application/json');
    const sheets = tables[what]();
    if (fmt === 'csv') {
      const rows = sheets[0];
      return download(`${base}.csv`, C.csv([rows.header, ...rows.rows]), 'text/csv;charset=utf-8');
    }
    if (fmt === 'xlsx') return download(`${base}.xlsx`, C.Xlsx.write(sheets.map((sh) => ({ name: sh.name, rows: [[sh.title], [], sh.header, ...sh.rows], rtl: l === 'ar', freeze: { rows: 3, cols: 2 }, bold: [0, 2] }))), XLSX_MIME);
    download(`${base}.xls`, C.xls({ company: c, lang: l, sheets }), 'application/vnd.ms-excel');
  }
  // read the old Field-Time-Sheet app's data (same origin) without creating or changing its database
  function readFtsLocal() {
    return new Promise((resolve, reject) => {
      let req;
      try { req = indexedDB.open(C.FTS_DB.name); } catch (e) { return reject(e); }
      req.onupgradeneeded = () => { req.transaction.abort(); }; // database does not exist: don't create it
      req.onerror = () => resolve(null);
      req.onsuccess = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(C.FTS_DB.store)) { db.close(); return resolve(null); }
        const tx = db.transaction(C.FTS_DB.store, 'readonly'), os = tx.objectStore(C.FTS_DB.store), out = {};
        for (const k of C.FTS_DB.keys) { const g = os.get(k); g.onsuccess = () => { out[k] = g.result ?? []; }; }
        tx.oncomplete = () => { db.close(); resolve(out); };
        tx.onerror = () => { db.close(); reject(tx.error); };
      };
    });
  }
  function ftsPreview(fts, source) {
    try {
      const r = C.fromFieldTime(co(), data(), fts);
      const n = r.counts;
      ui.io.preview = { ok: n.employees + n.entries + n.jobs + n.sites > 0, company: r.company, out: { employees: [...r.employees.add, ...r.employees.update], entries: r.entries, jobs: r.jobs },
        html: `<p class="small muted">${esc(source)}</p><p>👷 <span class="badge good">${T('io.add')}: ${r.employees.add.length}</span> <span class="badge info">${T('io.update')}: ${r.employees.update.length}</span>
          · 🗓 <span class="badge good">${n.entries}</span> · 🛠 ${T('io.jobsN')}: <b>${n.jobs}</b> · 🛢 ${T('io.newSites')}: <b>${n.sites}</b> · 🏢 ${T('io.newClients')}: <b>${n.clients}</b>
          ${r.errors.length ? `<span class="badge bad">${T('io.reject')}: ${r.errors.length}</span>` : ''}</p>${r.errors.slice(0, 10).map((x) => `<div class="small">${esc(x.date || '')} ${esc(x.reason)}</div>`).join('')}` };
    } catch (e) { ui.io.preview = { ok: false, html: `<p class="badge bad">⛔ ${esc(e.message)}</p>` }; }
    render();
  }
  async function fileSheets(f) {
    const buf = new Uint8Array(await f.arrayBuffer());
    if (buf[0] === 0x50 && buf[1] === 0x4b) return C.Xlsx.read(buf);
    if (buf[0] === 0xd0 && buf[1] === 0xcf) throw new Error('Old binary .xls (Excel 97-2003) is not supported: in Excel use "Save As → Excel Workbook (.xlsx)".');
    const text = new TextDecoder().decode(buf);
    return /<Workbook/i.test(text) ? C.parseXls(text) : [{ name: f.name, rows: C.parseCsv(text) }];
  }
  // jobs sheet → preview with a column-mapping grid (re-run on every mapping / option change)
  function jobsPreview() {
    const c = co(), d = data(), io = ui.io;
    const codes = C.symbolColumns(c);
    const tsCode = io.jobTs ? (io.jobTsCode && codes.includes(io.jobTsCode) ? io.jobTsCode : codes[0]) : '';
    const pv = C.importJobs(c, d, io.jobRows || [], io.jobMap || undefined, { canCreate: isAdmin(), tsCode });
    io.jobMap = { ...pv.map };
    const letter = (i) => { let s = ''; for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
    const colOpts = (k) => `${opt('', T('jm.none'), pv.map[k] >= 0 ? String(pv.map[k]) : '')}${pv.header.map((h, i) => opt(String(i), `${letter(i)} · ${h || '—'}`, pv.map[k] >= 0 ? String(pv.map[k]) : '')).join('')}`;
    const jobs = [...pv.add.map((j) => ({ j, isNew: true })), ...pv.update.map((j) => ({ j, isNew: false }))];
    const crewNames = (j) => (j.crew || []).map((x) => empName(C.empById(d, x.emp) || { name: { en: x.emp } })).join(', ');
    const siteNm = (j) => { const s = C.siteOf(c, j.site) || pv.company?.lists.sites.find((x) => x.id === j.site); return s ? L(s.name) : '—'; };
    const list = (arr, cls) => arr.slice(0, 12).map((x) => `<div class="small ${cls}">#${x.row} ${esc(x.reason)}</div>`).join('') + (arr.length > 12 ? `<div class="small muted">… +${arr.length - 12}</div>` : '');
    io.preview = {
      ok: jobs.length > 0, company: pv.company, out: { employees: [], jobs: jobs.map((x) => x.j), entries: pv.entries },
      html: `<div class="stack" data-testid="jobs-preview">
        <h3>🧭 ${T('jm.title')}</h3><p class="small muted">${T('jm.help')} ${T('jm.headerRow')}: <b>${pv.headerRow}</b> · ${T('jm.rows')}: <b>${pv.rows}</b></p>
        <div class="jobmap">${C.JOB_COLUMNS.map((f) => `<label class="field"><span class="${f.req ? 'req' : ''}">${T(`jm.${f.key}`)}</span><select data-jobmap="${f.key}" data-testid="jm-${f.key}">${colOpts(f.key)}</select></label>`).join('')}</div>
        <div class="row"><label class="check"><input type="checkbox" id="jobs-ts" ${io.jobTs ? 'checked' : ''}> ${T('jm.ts')}</label>
          <select id="jobs-ts-code" aria-label="${T('jm.jobCode')}" ${io.jobTs ? '' : 'disabled'}>${codes.map((x) => opt(x, x, tsCode || codes[0])).join('')}</select></div>
        <p class="small muted">${T('jm.tsNote')} ${T('jm.merge')}${isAdmin() ? '' : ` ${T('jm.adminOnly')}`}</p>
        <p>🛠 <span class="badge good">${T('io.add')}: ${pv.add.length}</span> <span class="badge info">${T('io.update')}: ${pv.update.length}</span>
          ${pv.newSites.length ? ` · 🛢 ${T('io.newSites')}: <b>${pv.newSites.length}</b>` : ''}${pv.newClients.length ? ` · 🏢 ${T('io.newClients')}: <b>${pv.newClients.length}</b>` : ''}
          ${tsCode ? ` · 🗓 ${T('jm.days')}: <b>${pv.entries.length}</b>${pv.skippedDays ? ` <span class="small muted">(${T('jm.kept')}: ${pv.skippedDays})</span>` : ''}` : ''}
          ${pv.errors.length ? ` <span class="badge bad">${T('io.reject')}: ${pv.errors.length}</span>` : ''}${pv.warnings.length ? ` <span class="badge warn">${T('jm.warn')}: ${pv.warnings.length}</span>` : ''}</p>
        ${list(pv.errors, '')}${list(pv.warnings, 'muted')}
        ${jobs.length ? `<div class="table-wrap"><table data-testid="jobs-preview-table"><thead><tr><th></th><th>WBS</th><th>${T('f.site')}</th><th>${T('f.client')}</th><th>${T('jm.sizes')}</th><th>${T('jm.status')}</th><th>${T('jm.start')}</th><th>${T('jm.end')}</th><th>${T('f.crew')}</th><th class="num">${T('f.revenue')}</th></tr></thead><tbody>
          ${jobs.slice(0, 15).map(({ j, isNew }) => `<tr><td><span class="badge ${isNew ? 'good' : 'info'}">${isNew ? T('io.add') : T('io.update')}</span></td><td class="mono"><b>${esc(j.wbs)}</b></td><td>${esc(siteNm(j))}</td><td>${esc(j.client || '—')}</td>
            <td><bdi dir="ltr">${esc((j.sizes || []).join(', ') || '—')}</bdi></td><td>${esc(T(`status.${j.status}`))}</td><td class="mono">${esc(j.start || '—')}</td><td class="mono">${esc(j.end || '—')}</td><td class="small">${esc(crewNames(j) || '—')}</td><td class="num">${j.revenue != null && j.revenue !== '' ? money(j.revenue) : '—'}</td></tr>`).join('')}
          </tbody></table></div>${jobs.length > 15 ? `<p class="small muted">… +${jobs.length - 15}</p>` : ''}` : ''}
      </div>`,
    };
  }
  async function importPreview() {
    const f = ui.io.file;
    if (!f) return toast('⚠ file', 'bad');
    const c = co(), d = data();
    let rows;
    try {
      if (['snapshot', 'fieldtime'].includes(ui.io.kind) || /\.json$/i.test(f.name)) {
        const snap = JSON.parse(await f.text());
        if (C.isFts(snap) || C.isFts(snap?.data)) { if (!isAdmin()) throw new Error(T('ci.forbidden')); return ftsPreview(C.isFts(snap) ? snap : snap.data, f.name); }
        if (snap.app !== 'ops') throw new Error('Not an ops snapshot');
        ui.io.preview = { ok: true, snap, html: `<p><b>${esc(C.L(snap.meta?.company?.name || snap.company?.name, lang()))}</b> · ${snap.data.employees.length} 👷 · ${snap.data.jobs.length} ${T('nav.wbs')} · ${Object.values(snap.data.ts).reduce((a, r) => a + Object.keys(r).length, 0)} ${T('io.timesheet')}</p><p class="small muted">${esc(snap.meta?.exportedAt || '')}</p>` };
        return render();
      }
      const sheets = await fileSheets(f);
      if (ui.io.kind === 'workbook') {
        const pv = C.parseCompanyWorkbook(c, d, sheets);
        ui.io.preview = { ok: pv.entries.length + pv.employees.add.length > 0, out: { employees: pv.employees.add, entries: pv.entries },
          html: `<p>📄 ${T('io.sheets')}: ${pv.sheets.map((x) => `<b>${esc(x.name)}</b> (${x.year}: ${x.entries})`).join(', ') || '—'}</p>
            <p>👷 <span class="badge good">${T('io.add')}: ${pv.employees.add.length}</span> · 🗓 <span class="badge good">${pv.entries.length}</span> <span class="badge bad">${T('io.reject')}: ${pv.errors.length}</span></p>${pv.errors.slice(0, 10).map((r) => `<div class="small">#${r.row} ${esc(r.date || '')}: ${esc(r.reason)}</div>`).join('')}` };
        return render();
      }
      if (ui.io.kind === 'vacation') {
        const pv = C.importVacation(c, d, sheets[0]?.rows || []);
        ui.io.preview = { ok: pv.entries.length > 0, out: { employees: [], entries: pv.entries },
          html: `<p>🏖 👷 <b>${pv.people}</b> · 🗓 <span class="badge good">${pv.entries.length}</span> <span class="badge bad">${T('io.reject')}: ${pv.errors.length}</span></p>${pv.errors.slice(0, 10).map((r) => `<div class="small">#${r.row}: ${esc(r.reason)}</div>`).join('')}` };
        return render();
      }
      rows = (sheets[0]?.rows || []).map((r) => r.map((x) => (x === '' || x == null ? '' : String(x))));
      if (ui.io.kind === 'jobs') { ui.io.jobRows = rows; ui.io.jobMap = null; jobsPreview(); return render(); }
    } catch (e) { ui.io.preview = { ok: false, html: `<p class="badge bad">⛔ ${esc(e.message)}</p>` }; return render(); }
    const out = { employees: [], entries: [] };
    let html = '';
    if (['employees', 'combined'].includes(ui.io.kind)) {
      const pv = C.importEmployees(c, d, rows);
      out.employees = [...pv.add, ...pv.update];
      html += `<p>👷 <span class="badge good">${T('io.add')}: ${pv.add.length}</span> <span class="badge info">${T('io.update')}: ${pv.update.length}</span> <span class="badge bad">${T('io.reject')}: ${pv.reject.length}</span></p>${pv.reject.slice(0, 10).map((r) => `<div class="small">#${r.row}: ${esc(r.reason)}</div>`).join('')}`;
    }
    if (['timesheet', 'combined'].includes(ui.io.kind)) {
      const merged = { ...d, employees: [...d.employees.filter((e) => !out.employees.some((x) => x.empNo === e.empNo)), ...out.employees] };
      const pv = C.importTimesheet(c, merged, rows);
      out.entries = pv.entries;
      html += `<p>🗓 <span class="badge good">${pv.entries.length}</span> <span class="badge bad">${T('io.reject')}: ${pv.errors.length}</span></p>${pv.errors.slice(0, 10).map((r) => `<div class="small">#${r.row} ${esc(r.date || '')}: ${esc(r.reason)}</div>`).join('')}`;
    }
    ui.io.preview = { ok: out.employees.length + out.entries.length > 0, out, html };
    render();
  }

  // ---------------- settings (white-label)
  function draft() { if (!ui.coDraft || ui.coDraft.id !== co().id) ui.coDraft = C.clone(co()); return ui.coDraft; }
  const clientsToText = (cls) => cls.map((x) => [x.code, x.name.en, x.name.ar, (x.contracts || []).map((k) => `${k.code}:${k.name}`).join(';')].join(' | ')).join('\n');
  const sitesToText = (ss) => ss.map((x) => [x.code, x.name.en, x.name.ar, x.kind, x.group, x.country, x.client || '', x.wbs || '', x.map || ''].join(' | ').replace(/( \| )+$/, '')).join('\n');
  function parseClients(text, prev) {
    return text.split('\n').map((l) => l.split('|').map((s) => s.trim())).filter((p) => p[0]).map(([code, en, ar, contracts]) => ({
      id: prev.find((x) => x.code === code)?.id || `cl_${code.toLowerCase().replace(/\W+/g, '')}`, code, name: { en: en || code, ar: ar || en || code },
      contracts: String(contracts || '').split(';').map((s) => s.trim()).filter(Boolean).map((s) => { const [k, ...n] = s.split(':'); return { id: `ct_${code}_${k}`.toLowerCase(), code: k.trim(), name: n.join(':').trim() || k.trim() }; }),
    }));
  }
  function parseSites(text, prev) {
    return text.split('\n').map((l) => l.split('|').map((s) => s.trim())).filter((p) => p[0]).map(([code, en, ar, kind, group, country, client, wbs, map]) => ({ client: client || '', wbs: wbs || '', ...(map ? { map } : {}),
      id: prev.find((x) => x.code === code)?.id || `st_${code.toLowerCase().replace(/\W+/g, '')}`, code, name: { en: en || code, ar: ar || en || code }, kind: kind || 'Site', group: group || kind || 'Site', country: (country || co().homeCountry || 'SA').toUpperCase(),
    }));
  }
  function viewSettings() {
    const c = co(), dr = draft(), d = data();
    const ro = !isAdmin();
    const dis = ro ? 'disabled' : '';
    const warn = !C.Brand.check(dr.colors).ok;
    const profiles = Object.values(st().companies);
    return `${pageHead(T('nav.settings'), ro ? T('ui.readonly') : '')}
      ${isAdmin() ? `<section class="card"><div class="card-head"><h2>🏢 ${T('set.profiles')}</h2><button class="btn" data-action="co-new">＋ ${T('set.newProfile')}</button></div>
        <div class="table-wrap"><table><tbody>${profiles.map((p) => `<tr><td><span class="logo-plate" style="width:28px;height:28px"><img src="${esc(C.Brand.logoSrc(p, lang()))}" alt=""></span></td><td><b>${esc(C.L(p.name, lang()))}</b> <span class="small muted">${esc(C.L(p.name, lang() === 'ar' ? 'en' : 'ar'))}</span></td>
          <td>${p.id === c.id ? `<span class="badge good">✓</span>` : `<button class="btn sm" data-action="co-activate" data-id="${esc(p.id)}">${T('set.activate')}</button> <button class="btn sm danger" data-action="co-delete" data-id="${esc(p.id)}">${T('ui.delete')}</button>`}</td></tr>`).join('')}</tbody></table></div></section>` : ''}
      ${isAdmin() ? `<section class="card stack" data-testid="reset-card"><h2>🧹 ${T('reset.title')}</h2><p class="small muted">${T('reset.body')}</p>
        <div><button class="btn danger" data-action="start-empty" data-testid="start-empty">${T('reset.btn')}</button></div></section>` : ''}
      <section class="card stack"><h2>🎨 ${T('set.company')}</h2>
        <div class="grid2">
          <label class="field"><span class="req">${T('set.nameEn')}</span><input id="co-name-en" data-d="name.en" value="${esc(dr.name.en)}" ${dis}></label>
          <label class="field"><span class="req">${T('set.nameAr')}</span><input id="co-name-ar" data-d="name.ar" dir="rtl" value="${esc(dr.name.ar)}" ${dis}></label>
          <label class="field"><span>${T('set.taglineEn')}</span><input id="co-tag-en" data-d="tagline.en" value="${esc(dr.tagline?.en)}" ${dis}></label>
          <label class="field"><span>${T('set.taglineAr')}</span><input id="co-tag-ar" data-d="tagline.ar" dir="rtl" value="${esc(dr.tagline?.ar)}" ${dis}></label>
        </div>
        <div class="row" style="align-items:flex-start;gap:16px">
          <span class="logo-plate" style="width:96px;height:96px"><img id="co-logo-preview" src="${esc(C.Brand.logoSrc(dr, lang()))}" alt="${T('set.logo')}"></span>
          ${ro ? '' : `<div class="grow stack" style="gap:8px">
            <label class="field"><span>${T('set.logoUpload')} (PNG / JPG / SVG)</span><input type="file" id="co-logo-file" accept="image/png,image/jpeg,image/svg+xml,image/webp"></label>
            <div class="row"><input id="co-logo-url" class="grow mono" placeholder="https://…/logo.png" value="${esc(dr.logo.kind === 'url' ? dr.logo.src : '')}"><button class="btn" data-action="logo-url">${T('set.logoUrl')}</button></div>
            <div class="row" style="align-items:flex-start"><textarea id="co-logo-svg" class="grow mono" style="min-height:60px" placeholder="<svg …>…</svg>">${esc(dr.logo.kind === 'svg' ? dr.logo.src : '')}</textarea><button class="btn" data-action="logo-svg">${T('set.logoSvg')}</button></div>
            <div><button class="btn ghost" data-action="logo-none">🔤 ${T('set.logoNone')}</button></div></div>`}
        </div>
        <div class="row">
          <label class="field"><span>${T('set.primary')}</span><input type="color" id="co-primary" value="${esc(dr.colors.primary)}" ${dis}></label>
          <label class="field"><span>${T('set.accent')}</span><input type="color" id="co-accent" value="${esc(dr.colors.accent)}" ${dis}></label>
          ${ro ? '' : `<button class="btn ghost" data-action="reset-colors" style="align-self:flex-end">↺ ${T('set.reset')}</button>`}
          <span class="badge warn ${warn ? '' : 'hidden'}" data-testid="contrast-warning" style="align-self:flex-end">⚠ ${T('set.contrast')}</span>
        </div>
        <div class="grid4">
          <label class="field"><span>${T('set.homeCountry')}</span><input data-d="homeCountry" class="mono" maxlength="2" value="${esc(dr.homeCountry)}" ${dis}></label>
          <label class="field"><span>Currency</span><input data-d="currency" class="mono" maxlength="3" value="${esc(dr.currency || 'SAR')}" ${dis}></label>
          <label class="field"><span>${T('set.wbsPattern')}</span><input data-d="wbsPattern" class="mono" value="${esc(dr.wbsPattern)}" ${dis}></label>
          <label class="field"><span>${T('set.techWindow')}</span><input data-d="techWindowDays" data-num type="number" min="0" max="31" value="${esc(dr.techWindowDays)}" ${dis}></label>
        </div>
      </section>
      ${financeSettings(dr, dis)}
      <section class="card stack"><h2>📋 ${T('set.lists')}</h2>
        <div class="grid2">
          <label class="field"><span>${T('set.clients')} — CODE | Name EN | Name AR | C01:Contract;C02:…</span><textarea data-list="clients" class="mono" ${dis}>${esc(clientsToText(dr.lists.clients))}</textarea></label>
          <label class="field"><span>${T('set.sites')} — CODE | Name EN | Name AR | Kind (Rig/Base/Yard/Office) | POB group | Country | Client | WBS | ${T('set.siteMap')}</span><textarea data-list="sites" class="mono" ${dis}>${esc(sitesToText(dr.lists.sites))}</textarea></label>
          <label class="field"><span>${T('set.roles')} (${T('set.onePerLine')})</span><textarea data-list="roles" ${dis}>${esc(dr.lists.roles.join('\n'))}</textarea></label>
          <label class="field"><span>${T('set.types')} (${T('set.onePerLine')})</span><textarea data-list="employmentTypes" ${dis}>${esc(dr.lists.employmentTypes.join('\n'))}</textarea></label>
          <label class="field span-all"><span>${T('set.sizes')} (${T('set.onePerLine')})</span><textarea data-list="sizes" class="mono" ${dis}>${esc(dr.lists.sizes.join('\n'))}</textarea></label>
          <label class="field span-all"><span>🪪 ${T('cc.kinds')} (${T('set.onePerLine')})</span><textarea data-list="crewCertKinds" id="set-ccert-kinds" ${dis}>${esc((dr.lists.crewCertKinds || []).join('\n'))}</textarea><span class="small muted">${T('cc.kindsHelp')}</span></label>
          <label class="field"><span>🌴 ${T('lv.daysDefault')}</span><input type="number" min="0" id="set-leave-days" value="${esc(dr.lists.leaveDays ?? 30)}" ${dis}></label>
          <label class="field span-all"><span>🌴 ${T('lv.types')}</span><textarea id="set-leave-types" class="mono" ${dis}>${esc(leaveTypesText(dr.lists.leaveTypes))}</textarea></label>
          <label class="field span-all"><span>🎯 ${T('sk.list')} (${T('set.onePerLine')})</span><textarea data-list="skills" id="set-skills" ${dis}>${esc((dr.lists.skills || []).join('\n'))}</textarea><span class="small muted">${T('sk.listHelp')}</span></label>
        </div>
        <h3>${T('set.periods')}</h3>
        <div class="grid4">${dr.lists.employmentTypes.map((tp) => `<label class="field"><span>${T('set.periodFor', { type: esc(tp) })}</span><select data-period="${esc(tp)}" ${dis}>${['semi-monthly-16-15', 'semi-monthly-1-15', 'monthly', 'weekly', 'daily'].map((x) => opt(x, T(`p.${x}`), dr.lists.periods.byType[tp] || dr.lists.periods.default)).join('')}</select></label>`).join('')}
          <label class="field"><span>${T('ui.period')} (default)</span><select data-period="__default" ${dis}>${['semi-monthly-16-15', 'semi-monthly-1-15', 'monthly', 'weekly', 'daily'].map((x) => opt(x, T(`p.${x}`), dr.lists.periods.default)).join('')}</select></label></div>
        <h3>✨ ${T('sm.title')}</h3>
        <div class="grid3" data-testid="smart-rules">${Object.keys(C.SMART_DEFAULTS).map((k) => `<label class="field"><span>${T(`sm.${k}`)}</span><input type="number" min="0" data-d="smart.${k}" data-num value="${esc(C.smartCfg(dr)[k])}" ${dis}></label>`).join('')}</div>
        <h3>🔣 ${T('set.codesTitle')}</h3>
        <p class="small muted">${T('set.codesHelp')}</p>
        ${(() => { const w = C.checkScheme(dr); return w.length ? `<div class="lock-banner" data-testid="scheme-warnings">⚠ ${w.map(esc).join(' · ')}</div>` : ''; })()}
        <div class="table-wrap"><table><thead><tr><th>${T('set.key')}</th><th>${T('set.symbol')}</th><th>${T('f.name')}</th><th>worked</th><th>paid</th><th>POB</th><th>🏠/✈</th></tr></thead><tbody>${dr.lists.attendanceCodes.map((x, i) => `<tr><td class="mono">${esc(x.code)}</td>
          <td><input data-codesym="${i}" class="mono" style="max-width:90px" value="${esc(x.symbol || x.code)}" ${dis}></td><td>${esc(codeT(x.code))}</td>${['worked', 'paid', 'pob', 'trackCountry'].map((k) => `<td><input type="checkbox" data-codeflag="${i}:${k}" ${x[k] ? 'checked' : ''} ${dis}></td>`).join('')}</tr>`).join('')}</tbody></table></div>
        <h3>💰 ${T('set.bonus')}</h3>
        <div class="table-wrap"><table><thead><tr><th>${T('set.key')}</th><th>${T('set.symbol')}</th><th>EN</th><th>AR</th><th>requires</th><th>${T('set.roles')}</th><th>site kinds</th><th>rate</th><th>max</th><th></th></tr></thead><tbody>${dr.lists.bonusCodes.map((b, i) => `<tr><td class="mono">${esc(b.code)}</td>
          <td><input data-bonusf="${i}:symbol" class="mono" style="max-width:90px" value="${esc(b.symbol)}" ${dis}></td>
          <td><input data-bonusf="${i}:name.en" value="${esc(b.name.en)}" ${dis}></td><td><input data-bonusf="${i}:name.ar" dir="rtl" value="${esc(b.name.ar)}" ${dis}></td>
          <td><input data-bonusf="${i}:requires" class="mono" value="${esc(b.requires.join(','))}" ${dis}></td><td><input data-bonusf="${i}:roles" value="${esc(b.roles.join(','))}" ${dis}></td><td><input data-bonusf="${i}:siteKinds" value="${esc(b.siteKinds.join(','))}" ${dis}></td>
          <td><input data-bonusf="${i}:rate" type="number" step="any" value="${esc(b.rate)}" ${dis}></td><td><input data-bonusf="${i}:maxPerPeriod" type="number" value="${esc(b.maxPerPeriod ?? '')}" ${dis}></td>
          <td>${ro || b.code === 'MOVE' ? '' : `<button class="btn ghost sm" data-action="allow-del" data-i="${i}" aria-label="${T('ui.delete')}">✕</button>`}</td></tr>`).join('')}</tbody></table></div>
        ${ro ? '' : `<div><button class="btn sm" data-action="allow-add" data-testid="allow-add">＋ ${T('set.addAllow')}</button></div>`}
        <h3>🧩 ${T('set.combos')}</h3>
        <div class="table-wrap"><table><thead><tr><th>${T('f.code')}</th>${dr.lists.bonusCodes.map((b) => `<th>+ ${esc(b.symbol)}</th>`).join('')}<th>= ${T('set.symbol')}</th><th></th></tr></thead><tbody>${(dr.lists.combos || []).map((x, i) => `<tr>
          <td><select data-combof="${i}:status" ${dis}>${dr.lists.attendanceCodes.map((cd) => opt(cd.code, `${cd.symbol || cd.code} · ${codeT(cd.code)}`, x.status)).join('')}</select></td>
          ${dr.lists.bonusCodes.map((b) => `<td><input type="checkbox" data-combof="${i}:allow:${esc(b.code)}" ${x.allowances.includes(b.code) ? 'checked' : ''} ${dis}></td>`).join('')}
          <td><input data-combof="${i}:symbol" class="mono" style="max-width:100px" value="${esc(x.symbol)}" ${dis}></td>
          <td>${ro ? '' : `<button class="btn ghost sm" data-action="combo-del" data-i="${i}">✕</button>`}</td></tr>`).join('')}</tbody></table></div>
        ${ro ? '' : `<div><button class="btn sm" data-action="combo-add">＋ ${T('set.addCombo')}</button></div>`}
        <label class="field"><span>${T('set.aliases')}</span><textarea data-aliases class="mono" style="min-height:70px" ${dis}>${esc(Object.entries(dr.lists.aliases || {}).map(([k, v]) => `${k} = ${v}`).join('\n'))}</textarea></label>
      </section>
      ${isAdmin() ? `<section class="card stack"><h2>🔐 ${T('set.users')}</h2><div class="table-wrap"><table><tbody>${dr.users.map((u, i) => `<tr><td><input data-userf="${i}:name" value="${esc(u.name)}"></td><td><select data-userf="${i}:level">${['admin', 'supervisor', 'viewer'].map((l) => opt(l, l, u.level)).join('')}</select></td><td><select data-userf="${i}:dept" aria-label="${T('f.dept')}">${C.DEPTS.map((x) => opt(x, T(`dept.${x}`), C.deptOf(u))).join('')}</select></td><td>${C.hasPin(u) ? `<span class="badge good">✓</span>` : `<span class="badge">—</span>`} <button class="btn sm" data-action="user-pin" data-i="${i}" data-testid="user-pin-${i}">🔑 ${T('pin.reset')}</button></td><td><select data-userf="${i}:emp" aria-label="${T('f.empLink')}">${opt('', '—', u.emp || '')}${data().employees.map((x) => opt(x.id, `${x.empNo} · ${empName(x)}`, u.emp || '')).join('')}</select></td><td><button class="btn ghost sm" data-action="user-del" data-i="${i}">✕</button></td></tr>`).join('')}</tbody></table></div>
        ${ui.pinOnce ? `<p class="badge warn" role="status" data-testid="pin-once">🔑 ${esc(ui.pinOnce.name)}: <b class="mono" data-pin="${esc(ui.pinOnce.pin)}">${esc(ui.pinOnce.pin)}</b> · ${T('pin.onceNote')} <button class="btn sm" data-action="pin-once-ok">✓</button></p>` : ''}
        <div><button class="btn" data-action="user-add">＋ ${T('ui.add')}</button></div>
        <h3>${T('wa.mgmtNumber')}</h3><div class="row"><input id="wa-mgmt" class="mono grow" value="${esc(d.settings.wa.mgmt)}"><button class="btn" data-action="wa-mgmt-save">💾</button></div>
        <p class="small muted">${T('set.storage', { kb: Math.round(storageKb()) })}</p></section>` : ''}
      ${isAdmin() && session.cloud ? cloudUsersPanel() : ''}
      ${aiCard()}
      ${isAdmin() ? `<div class="row no-print save-bar"><button class="btn" data-action="co-discard">${T('ui.cancel')}</button><button class="btn primary" data-action="save-company">💾 ${T('ui.save')}</button></div>` : ''}`;
  }
  function cloudUsersPanel() {
    const u = ui.cloud, d = data();
    if (!u.members && !u.membersLoading) { u.membersLoading = true; Cloud.fn('ops-admin', { action: 'members', companyId: co().id }).then((r) => { u.members = r.members; u.pins = r.pins || []; }).catch((e) => { u.error = e.message; u.members = []; }).finally(() => { u.membersLoading = false; render(); }); }
    const emps = d.employees.filter((e) => e.active !== false);
    return `<section class="card stack" data-testid="cloud-users"><h2>☁ ${T('cloud.users')}</h2>
      <label class="field"><span>${T('cloud.link')}</span><div class="row"><input id="connect-link" class="mono grow" readonly value="${esc(Cloud.link())}"><button class="btn" data-action="cloud-copy-link">📋</button><button class="btn wa" data-action="cloud-wa-link">🟢</button></div><span class="small muted">${T('cloud.linkHint')}</span></label>
      <div class="table-wrap"><table><thead><tr><th>${T('cloud.email')}</th><th>${T('f.role')}</th><th>${T('f.dept')}</th><th>${T('f.empNo')}</th><th></th></tr></thead><tbody>
        ${(u.members || []).map((m) => `<tr><td>${esc(m.email || m.display_name)}</td><td><span class="badge">${esc(m.role)}</span></td><td>${m.role === 'tech' ? '' : esc(T(`dept.${C.deptOf(m)}`))}</td><td class="mono">${esc(C.empById(d, m.emp_id)?.empNo || m.emp_id || '')}</td><td>${m.user_id === Cloud.auth()?.user?.id ? '' : `<button class="btn ghost sm" data-action="cloud-remove" data-id="${esc(m.user_id)}">✕ ${T('cloud.remove')}</button>`}</td></tr>`).join('') || `<tr><td colspan="5" class="muted">${u.membersLoading ? T('cloud.loading') : ''}</td></tr>`}
      </tbody></table></div>
      <h3>${T('cloud.invite')}</h3>
      <div class="grid4">
        <label class="field"><span>${T('cloud.email')}</span><input id="inv-email" type="email" value="${fv('inv-email')}"></label>
        <label class="field"><span>${T('cloud.tempPassword')}</span><input id="inv-password" type="text" autocomplete="off" value="${fv('inv-password')}"></label>
        <label class="field"><span>${T('f.role')}</span><select id="inv-role">${['tech', 'supervisor', 'viewer', 'admin'].map((r) => opt(r, r, ui.form['inv-role'] || 'tech')).join('')}</select></label>
        <label class="field"><span>${T('f.dept')}</span><select id="inv-dept">${C.DEPTS.map((x) => opt(x, T(`dept.${x}`), ui.form['inv-dept'] || 'mgmt')).join('')}</select></label>
        <label class="field"><span>${T('f.empLink')}</span><select id="inv-emp">${opt('', '—', ui.form['inv-emp'])}${emps.map((e) => opt(e.id, `${e.empNo} · ${empName(e)}`, ui.form['inv-emp'])).join('')}</select></label>
      </div>
      <div class="row"><button class="btn primary" data-action="cloud-invite">✉ ${T('cloud.invite')}</button></div>
    </section>`;
  }
  function storageKb() { let n = 0; try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); n += (k.length + (localStorage.getItem(k) || '').length) * 2; } } catch { /* ignore */ } return n / 1024; }
  async function readLogoFile(file) {
    if (/svg/i.test(file.type) || /\.svg$/i.test(file.name)) return { kind: 'svg', src: C.Brand.sanitizeSvg(await file.text()) };
    const url = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const scale = Math.min(1, 512 / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round((img.naturalWidth || 1) * scale)); cv.height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
    let out = cv.toDataURL('image/png');
    if (out.length > 300000) out = cv.toDataURL('image/jpeg', 0.85);
    return { kind: 'upload', src: out };
  }
  const refreshLogoPreview = () => { const p = $('#co-logo-preview'); if (p) p.src = C.Brand.logoSrc(ui.coDraft, lang()); };

  // ================================================================= TECHNICIAN PAGES
  function ciDraft() {
    const e = me(), en = data().ts[e.id]?.[ui.ci.date];
    if (!ui.ci.draft || ui.ci.forDate !== ui.ci.date) {
      const j = C.activeJobFor(data(), e.id, ui.ci.date);
      ui.ci.draft = en ? { c: en.c, cty: en.cty, site: en.site, wbs: en.wbs || '', b: [...(en.b || [])], note: en.note || '' } : { c: '', b: [], note: '', site: j?.site || e.site, wbs: j?.wbs || '' };
      ui.ci.forDate = ui.ci.date;
    }
    return ui.ci.draft;
  }
  function histPeriod() { const e = me(); return e ? C.periodForEmployee(co(), e, ui.hist.anchor) : C.period('monthly', today()); }
  const TECH_TEMPLATES = ['status', 'issue', 'request'];
  function waTechText() {
    const c = co(), d = data(), e = me(), w = ui.waT;
    const job = C.activeJobFor(d, e.id, w.date);
    const args = { company: c, data: d, emp: e, job, date: w.date, lang: lang() };
    if (w.template === 'issue') return C.WA.tech.issue({ ...args, hours: w.hours || 0, reason: w.reason });
    if (w.template === 'request') return C.WA.tech.request({ ...args, kind: w.kind, details: w.details });
    return C.WA.tech.status(args);
  }

  // ================================================================= ERP STAGE 1: EQUIPMENT, WORKSHOP, HSE
  const ST_TONE = { Available: 'good', 'On job': 'info', 'In maintenance': 'warn', Quarantine: 'bad', Retired: '' };
  const CS_TONE = { expired: 'bad', soon: 'warn', ok: 'good' };
  const FL_TONE_WS = { OVERDUE: 'bad', DUE_SOON: 'warn', OK: 'good', NONE: '' };
  const stBadge = (s) => `<span class="badge ${ST_TONE[s] || ''}" data-asset-status="${esc(s)}">${esc(T(`ws.st.${s}`))}</span>`;
  const issueText = (x) => T(x.key, { ...x.vars, status: x.vars.status ? T(`ws.st.${x.vars.status}`) : '', kind: x.vars.kind ? T(`ws.ck.${x.vars.kind}`) : '' });
  const issueBadges = (list) => list.map((x) => `<span class="badge ${x.level === 'block' ? 'bad' : 'warn'}" data-issue="${esc(x.level)}">${x.level === 'block' ? '⛔' : '⚠'} ${esc(issueText(x))}</span>`).join(' ');
  const filesLinks = (files) => (files || []).map((fl) => `<button class="btn sm ghost" data-file="${esc(fl.id)}" data-action="open-file">📎 ${esc(fl.name)}</button>`).join('');
  const assetLabel = (a) => (a ? `${a.assetNo}${a.type ? ` · ${a.type}` : ''}${a.size ? ` · ${a.size}` : ''}` : '—');
  function certSummary(a, t) {
    const list = C.currentCerts(data(), a.id);
    if (!list.length) return '<span class="muted small">—</span>';
    return list.map((c) => { const s = C.certState(c, t, C.smartCfg(co()).certWarnDays); return `<span class="badge ${CS_TONE[s]}" title="${esc(c.expires || '')}">${esc(T(`ws.ck.${c.kind}`))}</span>`; }).join(' ');
  }
  function viewEquipment() {
    const d = data(), t = today(), s = ui.eq, q = s.q.toLowerCase();
    const list = (d.assets || []).filter((a) => (!s.status || a.status === s.status) && (!q || [a.assetNo, a.name, a.type, a.serial, a.maker, a.model, a.location, a.size].some((x) => String(x || '').toLowerCase().includes(q))))
      .sort((a, b) => String(a.assetNo).localeCompare(String(b.assetNo), undefined, { numeric: true }));
    const count = (st) => (d.assets || []).filter((a) => a.status === st).length;
    const tabs = ['assets', 'certs', 'schedule'].map((k) => `<button type="button" data-action="eq-tab" data-v="${k}" aria-pressed="${s.tab === k}">${T(k === 'assets' ? 'ws.assets' : k === 'certs' ? 'ws.certs' : 'ws.schedule')}</button>`).join('');
    const sched = C.maintSchedule(co(), d, t);
    let body;
    if (s.tab === 'certs') {
      const rows = (d.assets || []).flatMap((a) => C.currentCerts(d, a.id).map((c) => ({ a, c, st: C.certState(c, t, C.smartCfg(co()).certWarnDays) }))).sort((x, y) => (x.c.expires || '9999').localeCompare(y.c.expires || '9999'));
      body = rows.length ? `<div class="table-wrap"><table data-testid="cert-table"><thead><tr><th>${T('ws.assetNo')}</th><th>${T('ws.kind')}</th><th>${T('ws.number')}</th><th>${T('ws.issuer')}</th><th>${T('ws.issued')}</th><th>${T('ws.expires')}</th><th>${T('ws.status')}</th><th>${T('ws.files')}</th></tr></thead><tbody>
        ${rows.map(({ a, c, st }) => `<tr class="click" data-action="eq-open" data-id="${esc(a.id)}" data-cert-row="${esc(c.id)}"><td class="mono">${esc(a.assetNo)}</td><td>${esc(T(`ws.ck.${c.kind}`))}</td><td class="mono">${esc(c.number || '')}</td><td>${esc(c.issuer || '')}</td><td class="mono">${esc(c.issued || '')}</td><td class="mono">${esc(c.expires || '—')}</td><td><span class="badge ${CS_TONE[st]}">${T(`ws.cs.${st}`)}</span></td><td data-action="noop">${filesLinks(c.files)}</td></tr>`).join('')}</tbody></table></div>` : `<div class="empty">${T('empty.none')}</div>`;
    } else if (s.tab === 'schedule') {
      body = sched.length ? `<div class="table-wrap"><table data-testid="pm-table"><thead><tr><th>${T('ws.assetNo')}</th><th>${T('ws.type')}</th><th>${T('ws.every')}</th><th>${T('ws.last')}</th><th>${T('ws.nextDue')}</th><th>${T('ws.status')}</th><th></th></tr></thead><tbody>
        ${sched.map((r) => `<tr data-pm="${esc(r.asset.id)}"><td class="mono">${esc(r.asset.assetNo)}</td><td>${esc(r.asset.type || '')}</td><td class="num">${esc(r.every || '—')}</td><td class="mono">${esc(r.lastPrev?.date || '—')}</td><td class="mono">${esc(r.due || '—')}</td><td><span class="badge ${FL_TONE_WS[r.flag]}">${T(`ws.fl.${r.flag}`)}${r.days !== null && r.flag !== 'OK' ? ` · ${Math.abs(r.days)}` : ''}</span></td>
          <td>${canEdit() ? `<button class="btn sm" data-action="maint-new" data-asset="${esc(r.asset.id)}">🔧 ${T('ws.addMaint')}</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : `<div class="empty">${T('empty.none')}</div>`;
    } else {
      body = list.length ? `<div class="table-wrap"><table data-testid="asset-table"><thead><tr><th>${T('ws.assetNo')}</th><th>${T('ws.type')}</th><th>${T('ws.serial')}</th><th>${T('ws.size')}</th><th>${T('ws.maker')}</th><th>${T('ws.location')}</th><th>${T('ws.status')}</th><th>${T('ws.certs')}</th><th>${T('ws.nextDue')}</th></tr></thead><tbody>
        ${list.map((a) => { const m = sched.find((r) => r.asset.id === a.id); const job = a.jobId ? d.jobs.find((j) => j.id === a.jobId) : null; return `<tr class="click" data-action="eq-open" data-id="${esc(a.id)}" data-asset="${esc(a.assetNo)}"><td class="mono"><b>${esc(a.assetNo)}</b>${a.name ? `<div class="small muted">${esc(a.name)}</div>` : ''}</td><td>${esc(a.type || '')}${a.model ? `<div class="small muted">${esc(a.model)}</div>` : ''}</td><td class="mono small">${esc(a.serial || '')}</td><td>${sz(a.size)}</td><td>${esc(a.maker || '')}</td><td>${esc(a.location || '')}</td><td>${stBadge(a.status)}${job ? `<div class="small mono">${esc(job.wbs)}</div>` : ''}</td><td>${certSummary(a, t)}</td><td class="mono small">${m?.due ? `<span class="badge ${FL_TONE_WS[m.flag]}">${esc(m.due)}</span>` : '—'}</td></tr>`; }).join('')}</tbody></table></div>`
        : `<div class="empty">${(d.assets || []).length ? T('empty.none') : T('ws.none')}</div>`;
    }
    return `${pageHead(`🧰 ${T('nav.equipment')}`, `${(d.assets || []).length} · ${C.ASSET_STATUSES.map((x) => `${T(`ws.st.${x}`)} ${count(x)}`).join(' · ')}`,
      `<input id="eq-q" type="search" placeholder="${T('ui.search')}" value="${esc(s.q)}"><select id="eq-status" aria-label="${T('ws.status')}">${opt('', T('ws.allStatus'), s.status)}${C.ASSET_STATUSES.map((x) => opt(x, T(`ws.st.${x}`), s.status)).join('')}</select>${canEdit() ? `<button class="btn primary" data-action="eq-new" data-testid="eq-new">＋ ${T('ws.newAsset')}</button>${can('eq/import') ? `<button class="btn" data-action="imp-open" data-what="equip" data-testid="eq-import">📥 ${T('ei.title')}</button>` : ''}` : ''}<button class="btn" data-action="pdf" title="${T('pdf.title')}">📄</button>`)}
      <div class="seg no-print" role="group">${tabs}</div>
      <section class="card flush">${body}</section>`;
  }
  function assetModal(m) {
    const c = co(), a = m.draft, ro = !canEdit(), dis = ro ? 'disabled' : '', d = data(), t = today();
    const f = (k, label, type = 'text', extra = '') => `<label class="field"><span>${label}</span><input type="${type}" id="as-${k}" data-m="${k}" value="${esc(a[k] ?? '')}" ${extra} ${dis}></label>`;
    const certs = m.isNew ? [] : (d.certs || []).filter((x) => x.assetId === a.id).sort((x, y) => (y.issued || '').localeCompare(x.issued || ''));
    const maint = m.isNew ? [] : (d.maint || []).filter((x) => x.assetId === a.id).sort((x, y) => (y.date || '').localeCompare(x.date || ''));
    const cur = new Set(m.isNew ? [] : C.currentCerts(d, a.id).map((x) => x.id));
    const editCert = can('cert/save'), editMaint = can('maint/save');
    return `<div class="modal wide" role="dialog" data-testid="asset-modal"><div class="card-head"><h2>🧰 ${esc(a.assetNo || T('ws.newAsset'))}</h2><button class="btn ghost icon" data-action="modal-close">✕</button></div>
      <div class="grid3">${f('assetNo', T('ws.assetNo'), 'text', 'class="mono" required')}${f('name', T('ws.name'))}${f('type', T('ws.type'), 'text', 'list="eq-types"')}${f('serial', T('ws.serial'), 'text', 'class="mono"')}
        <label class="field"><span>${T('ws.size')}</span><select id="as-size" data-m="size" ${dis}>${opt('', '—', a.size)}${[...c.lists.sizes, ...(a.size && !c.lists.sizes.includes(a.size) ? [a.size] : [])].map((x) => opt(x, x, a.size)).join('')}</select></label>
        ${f('maker', T('ws.maker'))}${f('model', T('ws.model'))}${f('location', T('ws.location'))}
        <label class="field"><span>${T('ws.status')}</span><select id="as-status" data-m="status" ${dis}>${C.ASSET_STATUSES.map((x) => opt(x, T(`ws.st.${x}`), a.status)).join('')}</select></label>
        ${f('maintIntervalDays', T('ws.every'), 'number', 'min="0" data-num')}${f('inService', T('ws.inService'), 'date')}</div>
      <datalist id="eq-types">${[...new Set((d.assets || []).map((x) => x.type).filter(Boolean))].map((x) => `<option value="${esc(x)}">`).join('')}</datalist>
      <label class="field"><span>${T('ui.notes')}</span><textarea data-m="notes" ${dis}>${esc(a.notes || '')}</textarea></label>
      ${m.isNew ? '' : `<h3>📜 ${T('ws.certs')}</h3>${certs.length ? `<ul class="crew-list" data-testid="asset-certs">${certs.map((x) => { const s = C.certState(x, t, C.smartCfg(c).certWarnDays); return `<li class="${cur.has(x.id) ? '' : 'muted'}"><span><b>${esc(T(`ws.ck.${x.kind}`))}</b> <span class="mono small">${esc(x.number || '')}</span> · ${esc(x.issued || '')} → <span class="mono">${esc(x.expires || '—')}</span> ${cur.has(x.id) ? `<span class="badge ${CS_TONE[s]}">${T(`ws.cs.${s}`)}</span>` : ''} ${filesLinks(x.files)}</span>${editCert ? `<span class="row"><button class="btn sm" data-action="cert-open" data-id="${esc(x.id)}">✎</button></span>` : ''}</li>`; }).join('')}</ul>` : `<p class="muted small">${T('ui.none')}</p>`}
        ${editCert ? `<div><button class="btn sm" data-action="cert-new" data-asset="${esc(a.id)}" data-testid="cert-new">＋ ${T('ws.addCert')}</button></div>` : ''}
        <h3>🔧 ${T('ws.maint')}</h3>${maint.length ? `<ul class="crew-list">${maint.map((x) => `<li><span><span class="mono small">${esc(x.date)}</span> <span class="badge">${esc(T(`ws.mk.${x.kind}`))}</span> ${esc(x.desc || '')}${x.by ? ` · ${esc(x.by)}` : ''}${x.nextDue ? ` · ${T('ws.nextDue')} <span class="mono">${esc(x.nextDue)}</span>` : ''} ${filesLinks(x.files)}</span>${editMaint ? `<button class="btn sm" data-action="maint-open" data-id="${esc(x.id)}">✎</button>` : ''}</li>`).join('')}</ul>` : `<p class="muted small">${T('ui.none')}</p>`}
        ${editMaint ? `<div><button class="btn sm" data-action="maint-new" data-asset="${esc(a.id)}">＋ ${T('ws.addMaint')}</button></div>` : ''}`}
      ${ro ? '' : `<div class="row" style="justify-content:space-between">${m.isNew || !can('eq/delete') ? '<span></span>' : `<button class="btn danger" data-action="eq-delete">${T('ui.delete')}</button>`}<div class="row"><button class="btn" data-action="modal-close">${T('ui.cancel')}</button><button class="btn primary" data-action="eq-save" data-testid="eq-save">${T('ui.save')}</button></div></div>`}</div>`;
  }
  function certModal(m) {
    const x = m.draft, a = C.assetById(data(), x.assetId);
    const f = (k, label, type = 'text', extra = '') => `<label class="field"><span>${label}</span><input type="${type}" id="cert-${k}" data-m="${k}" value="${esc(x[k] ?? '')}" ${extra}></label>`;
    return `<div class="modal" role="dialog" data-testid="cert-modal"><div class="card-head"><h2>📜 ${esc(assetLabel(a))}</h2><button class="btn ghost icon" data-action="modal-close">✕</button></div>
      <div class="grid3"><label class="field"><span>${T('ws.kind')}</span><select id="cert-kind" data-m="kind">${C.CERT_KINDS.map((k) => opt(k, T(`ws.ck.${k}`), x.kind)).join('')}</select></label>
        ${f('number', T('ws.number'), 'text', 'class="mono"')}${f('issuer', T('ws.issuer'))}${f('issued', T('ws.issued'), 'date')}${f('expires', T('ws.expires'), 'date')}
        <label class="field"><span>${T('ws.files')}</span><input type="file" id="cert-files" multiple accept=".pdf,image/*"></label></div>
      ${(x.files || []).length ? `<div class="row">${filesLinks(x.files)}</div>` : ''}
      <div class="row" style="justify-content:space-between">${m.isNew ? '<span></span>' : `<button class="btn danger" data-action="cert-delete">${T('ui.delete')}</button>`}<div class="row"><button class="btn" data-action="sub-back">${T('ui.cancel')}</button><button class="btn primary" data-action="cert-save" data-testid="cert-save">${T('ui.save')}</button></div></div></div>`;
  }
  function maintModal(m) {
    const x = m.draft, a = C.assetById(data(), x.assetId);
    const f = (k, label, type = 'text', extra = '') => `<label class="field"><span>${label}</span><input type="${type}" id="mt-${k}" data-m="${k}" value="${esc(x[k] ?? '')}" ${extra}></label>`;
    return `<div class="modal" role="dialog" data-testid="maint-modal"><div class="card-head"><h2>🔧 ${esc(assetLabel(a))}</h2><button class="btn ghost icon" data-action="modal-close">✕</button></div>
      <div class="grid3">${f('date', T('f.date'), 'date')}<label class="field"><span>${T('ws.kind')}</span><select id="mt-kind" data-m="kind">${C.MAINT_KINDS.map((k) => opt(k, T(`ws.mk.${k}`), x.kind)).join('')}</select></label>
        ${f('by', T('ws.by'))}${f('cost', T('ws.cost'), 'number', 'step="any" data-num')}${f('nextDue', T('ws.nextDue'), 'date')}
        <label class="field"><span>${T('ws.files')}</span><input type="file" id="mt-files" multiple accept=".pdf,image/*"></label></div>
      <label class="field"><span>${T('ws.desc')}</span><textarea id="mt-desc" data-m="desc">${esc(x.desc || '')}</textarea></label>
      ${(x.files || []).length ? `<div class="row">${filesLinks(x.files)}</div>` : ''}
      <div class="row" style="justify-content:space-between">${m.isNew ? '<span></span>' : `<button class="btn danger" data-action="maint-delete">${T('ui.delete')}</button>`}<div class="row"><button class="btn" data-action="sub-back">${T('ui.cancel')}</button><button class="btn primary" data-action="maint-save" data-testid="maint-save">${T('ui.save')}</button></div></div></div>`;
  }

  // ---------------- workshop prep board
  const jobLabel = (j) => (j ? `${j.wbs} · ${siteName(j.site)}` : '—');
  function viewWorkshop() {
    const d = data(), t = today(), preps = d.preps || [];
    const col = (st) => preps.filter((p) => p.status === st).sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'));
    const card = (p) => {
      const j = d.jobs.find((x) => x.id === p.jobId), iss = C.prepIssues(co(), d, p, t);
      const done = (p.checklist || []).filter((x) => x.done).length, all = (p.checklist || []).length;
      const nb = iss.filter((x) => x.level === 'block').length, nw = iss.filter((x) => x.level === 'warn').length;
      return `<button type="button" class="prep-card" data-action="prep-open" data-id="${esc(p.id)}" data-prep="${esc(j?.wbs || p.jobId)}">
        <b class="mono">${esc(j?.wbs || p.jobId)}</b><span class="small">${esc(j ? siteName(j.site) : '')}</span>
        <span class="small muted">${p.due ? `${T('ws.required')}: <bdi class="mono nowrap" dir="ltr">${esc(p.due)}</bdi>` : j?.start ? `<bdi class="mono nowrap" dir="ltr">${esc(j.start)}</bdi>` : ''}</span>
        <span class="row small"><span>🧰 ${(p.assets || []).length}</span><span>👷 ${(p.people || []).length}</span><span>☑ ${done}/${all}</span>${nb ? `<span class="badge bad">⛔ ${nb}</span>` : ''}${nw ? `<span class="badge warn">⚠ ${nw}</span>` : ''}</span></button>`;
    };
    return `${pageHead(`🛠 ${T('nav.workshop')}`, T('ws.preps'), `${canEdit() ? `<button class="btn primary" data-action="prep-new" data-testid="prep-new">＋ ${T('ws.newPrep')}</button>` : ''}<a class="btn" href="#/m/equipment">🧰 ${T('nav.equipment')}</a><button class="btn" data-action="pdf" title="${T('pdf.title')}">📄</button>`)}
      ${preps.length ? `<div class="prep-board" data-testid="prep-board">${C.PREP_STATUSES.map((st) => `<section class="card prep-col" data-col="${esc(st)}"><h3>${T(`ws.ps.${st}`)} <span class="badge">${col(st).length}</span></h3>${col(st).map(card).join('')}</section>`).join('')}</div>`
        : `<section class="card"><div class="empty">${T('ws.noPreps')}</div></section>`}`;
  }
  function prepModal(m) {
    const d = data(), p = m.draft, ro = !canEdit(), dis = ro ? 'disabled' : '', t = today();
    const jobs = d.jobs.filter((j) => isOpenJob(j) || j.id === p.jobId);
    const iss = C.prepIssues(co(), d, p, t);
    const avail = (d.assets || []).filter((a) => !(p.assets || []).includes(a.id) && a.status !== 'Retired');
    const emps = d.employees.filter((e) => e.active !== false && !(p.people || []).includes(e.id));
    return `<div class="modal wide" role="dialog" data-testid="prep-modal"><div class="card-head"><h2>🛠 ${esc(jobLabel(d.jobs.find((j) => j.id === p.jobId)))}</h2><button class="btn ghost icon" data-action="modal-close">✕</button></div>
      <div class="grid3"><label class="field"><span>${T('ws.job')}</span><select id="prep-job" data-m="jobId" data-rerender ${dis}>${jobs.map((j) => opt(j.id, jobLabel(j), p.jobId)).join('')}</select></label>
        <label class="field"><span>${T('ws.status')}</span><select id="prep-status" data-m="status" ${dis}>${C.PREP_STATUSES.map((x) => opt(x, T(`ws.ps.${x}`), p.status)).join('')}</select></label>
        <label class="field"><span>${T('ws.required')}</span><input type="date" id="prep-due" data-m="due" value="${esc(p.due || '')}" ${dis}></label></div>
      <h3>🧰 ${T('f.equipment')}</h3>
      <ul class="crew-list" data-testid="prep-assets">${(p.assets || []).map((id, i) => { const a = C.assetById(d, id); const mine = iss.filter((x) => x.assetId === id); return `<li data-prep-asset="${esc(a?.assetNo || id)}"><span>${esc(assetLabel(a))} ${a ? stBadge(a.status) : ''} ${mine.length ? issueBadges(mine) : `<span class="badge good">✓ ${T('ws.fit')}</span>`}</span>${ro ? '' : `<button class="btn ghost sm" data-action="prep-asset-del" data-i="${i}">✕</button>`}</li>`; }).join('') || `<li class="muted">${T('ui.none')}</li>`}</ul>
      ${ro ? '' : `<div class="row"><select id="prep-asset-add" class="grow" aria-label="${T('ws.addAsset')}">${opt('', T('ws.pick'), '')}${avail.map((a) => { const bad = C.assetIssues(co(), d, a, { ...C.prepWindow(d, p, t), prepId: p.id }).some((x) => x.level === 'block'); return opt(a.id, `${bad ? '⛔ ' : ''}${assetLabel(a)} · ${T(`ws.st.${a.status}`)}`, ''); }).join('')}</select><button class="btn" data-action="prep-asset-add" data-testid="prep-asset-add">＋ ${T('ws.addAsset')}</button></div>`}
      <h3>👷 ${T('ws.people')}</h3>
      <ul class="crew-list">${(p.people || []).map((id, i) => { const e = C.empById(d, id); return `<li><span>${esc(empName(e))} <span class="mono small muted">${esc(e?.empNo || '')}</span></span>${ro ? '' : `<button class="btn ghost sm" data-action="prep-person-del" data-i="${i}">✕</button>`}</li>`; }).join('') || `<li class="muted">${T('ui.none')}</li>`}</ul>
      ${ro ? '' : `<div class="row"><select id="prep-person-add" class="grow">${opt('', '—', '')}${emps.map((e) => opt(e.id, `${e.empNo} · ${empName(e)}`, '')).join('')}</select><button class="btn" data-action="prep-person-add">＋</button></div>`}
      <h3>☑ ${T('ws.checklist')}</h3>
      <div class="stack">${(p.checklist || []).map((x, i) => `<label class="row"><input type="checkbox" data-prep-check="${i}" ${x.done ? 'checked' : ''} ${dis}> <span class="grow">${esc(x.text)}</span>${ro ? '' : `<button class="btn ghost sm" data-action="prep-check-del" data-i="${i}">✕</button>`}</label>`).join('')}</div>
      ${ro ? '' : `<div class="row"><input id="prep-check-new" class="grow" placeholder="${esc(T('ws.addItem'))}"><button class="btn" data-action="prep-check-add">＋</button></div>`}
      <label class="field"><span>${T('ui.notes')}</span><textarea data-m="notes" ${dis}>${esc(p.notes || '')}</textarea></label>
      ${ro ? '' : `<div class="row" style="justify-content:space-between">${m.isNew ? '<span></span>' : `<button class="btn danger" data-action="prep-delete">${T('ui.delete')}</button>`}<div class="row"><button class="btn" data-action="modal-close">${T('ui.cancel')}</button><button class="btn primary" data-action="prep-save" data-testid="prep-save">${T('ui.save')}</button></div></div>`}</div>`;
  }

  // ---------------- HSE section
  // ---------------- Timesheet review: the technician's record vs the office record, per period
  // One row per person (period from the company settings, per employment type); open a person to compare both layers
  // day by day, decide each difference, then approve (values → office record, period locked for him) or return.
  /** A return reason is stored as "#key free text" so each side shows the preset in its own language. */
  const rvReason = (r) => { const m = /^#(\w+)\s?([\s\S]*)$/.exec(String(r || '')); return m ? [T(`rv.rs.${m[1]}`) !== `rv.rs.${m[1]}` ? T(`rv.rs.${m[1]}`) : m[1], m[2]].filter(Boolean).join(': ') : String(r || ''); };
  const rvTone = { draft: '', submitted: 'warn', approved: 'good', partial: 'info', returned: 'bad' };
  const rvBadge = (st) => `<span class="badge ${rvTone[st] || ''}" data-rv-status="${st}">${esc(T(`rv.st.${st}`))}</span>`;
  const rvCounts = (o) => (Object.keys(o).length ? Object.entries(o).sort().map(([k, n]) => `<span class="chip mono">${esc(k)} ${n}</span>`).join(' ') : '<span class="muted">—</span>');
  const rvRO = () => !isMgmt() || level() === 'viewer' || C.pageReadOnly(dept(), 'approvals');
  const rvSees = (e) => level() === 'admin' || C.seesPerson(actor(), e);
  function rvRows() {
    const c = co(), d = data(), f = ui.rv;
    const onSite = (e, per) => !f.site || d.jobs.some((j) => j.site === f.site && j.status !== 'Cancelled' && (j.crew || []).some((x) => x.emp === e.id) && j.start <= per.to && (j.end || '9999') >= per.from) || per.days.some((x) => d.ts[e.id]?.[x]?.site === f.site);
    return d.employees.filter((e) => e.active !== false && C.teamOf(e) !== 'office' && rvSees(e) && (!f.team || C.teamOf(e) === f.team))
      .map((e) => { const per = C.periodForEmployee(c, e, f.anchor); const cmp = C.tperCompare(c, d, e.id, per); return { e, per, cmp, st: C.tperStatus(cmp.rec) }; })
      .filter((x) => onSite(x.e, x.per) && (!f.onlyDiff || x.cmp.diffs) && (!f.notSent || !C.TPER_CLOSED.includes(x.st)))
      .sort((a, b) => (b.st === 'submitted') - (a.st === 'submitted') || b.cmp.diffs - a.cmp.diffs || String(empName(a.e)).localeCompare(String(empName(b.e))));
  }
  const rvReasonFields = (idp) => `<select id="${idp}-key" class="rv-inline" aria-label="${esc(T('rv.reasonPick'))}">${opt('', T('rv.reasonPick'), ui.rv.reasonKey)}${C.RETURN_REASONS.map((k) => opt(k, T(`rv.rs.${k}`), ui.rv.reasonKey)).join('')}</select>
    <input id="${idp}-text" class="rv-inline" value="${esc(ui.rv.reason)}" placeholder="${esc(T('rv.reason'))}" aria-label="${esc(T('rv.reason'))}" maxlength="250">`;
  /** The reason typed for a return (preset + text), or '' when nothing was chosen. */
  const rvReasonValue = () => { const k = ui.rv.reasonKey, t = String(ui.rv.reason || '').trim(); return k ? `#${k}${t ? ` ${t}` : ''}` : t; };
  function viewApprovals() {
    if (ui.rv.emp) return viewReviewPerson();
    const c = co(), f = ui.rv, rows = rvRows(), ro = rvRO();
    const selectable = (x) => !ro && C.canDecide(actor(), x.e) && !C.TPER_DONE.includes(x.st);
    const sel = new Set(f.sel.filter((id) => rows.some((x) => x.e.id === id && selectable(x))));
    const sites = c.lists.sites.filter((s) => s.kind !== 'Base');
    const per0 = C.period(c.lists.periods.default || 'monthly', f.anchor);
    const tools = `<button class="btn" data-action="rv-shift" data-d="-1" aria-label="${esc(T('rv.prev'))}">${lang() === 'ar' ? '→' : '←'}</button>
      <label class="small">${T('rv.period')} <input type="date" id="rv-anchor" value="${esc(f.anchor)}"></label>
      <button class="btn" data-action="rv-shift" data-d="1" aria-label="${esc(T('rv.next'))}">${lang() === 'ar' ? '←' : '→'}</button>
      <select id="rv-team" aria-label="${esc(T('rv.team'))}">${opt('', `${T('rv.team')}: ${T('rv.all')}`, f.team)}${['operations', 'workshop'].map((t) => opt(t, T(`team.${t}`), f.team)).join('')}</select>
      <select id="rv-site" aria-label="${esc(T('rv.rig'))}">${opt('', `${T('rv.rig')}: ${T('rv.all')}`, f.site)}${sites.map((s) => opt(s.id, L(s.name) || s.code, f.site)).join('')}</select>
      <label class="check"><input type="checkbox" id="rv-diff" ${f.onlyDiff ? 'checked' : ''} data-testid="rv-only-diff"> ${T('rv.onlyDiff')}</label>
      <label class="check"><input type="checkbox" id="rv-notsent" ${f.notSent ? 'checked' : ''} data-testid="rv-not-sent"> ${T('rv.notSent')}</label>`;
    const row = (x) => {
      const { e, per, cmp, st } = x, rec = cmp.rec, can = selectable(x);
      return `<tr data-rv-emp="${esc(e.id)}" data-status="${st}" class="${cmp.diffs ? 'rv-has-diff' : ''}">
        <td>${can ? `<input type="checkbox" data-rv-sel="${esc(e.id)}" ${sel.has(e.id) ? 'checked' : ''} aria-label="${esc(empName(e))}">` : ''}</td>
        <td><b>${esc(empName(e))}</b> <span class="mono small muted">${esc(e.empNo)}</span><div class="micro muted">${esc(T(`team.${C.teamOf(e)}`))}${e.approver ? ` · ${T('tr.approver')}: ${esc(empName(C.empById(data(), e.approver)) || e.approver)}` : ''}</div></td>
        <td class="mono nowrap small">${esc(per.from)}<br>${esc(per.to)}</td>
        <td>${rvBadge(st)}${rec?.reason && ['returned'].includes(st) ? `<div class="micro">${esc(rvReason(rec.reason))}</div>` : ''}${rec?.submittedAt ? `<div class="micro muted">${T('rv.sent')} ${esc(String(rec.submittedAt).replace('T', ' ').slice(0, 16))}</div>` : ''}</td>
        <td data-rv-office>${rvCounts(cmp.officeTotals)}</td><td data-rv-tech>${rvCounts(cmp.techTotals)}</td>
        <td data-rv-diffs>${cmp.diffs ? `<span class="badge warn">${cmp.diffs}</span>` : '<span class="muted">0</span>'}</td>
        <td><button class="btn sm ${st === 'submitted' ? 'primary' : ''}" data-action="rv-open" data-emp="${esc(e.id)}" data-testid="rv-open">${T('rv.open')}</button></td></tr>`;
    };
    const bulk = ro ? '' : `<div class="row wrap" data-testid="rv-bulk" style="padding:10px 16px;gap:8px;border-bottom:1px solid var(--line)">
      <label class="check"><input type="checkbox" id="rv-all" ${sel.size && sel.size === rows.filter(selectable).length ? 'checked' : ''} data-testid="rv-all"> ${T('rv.selAll')}</label><span class="small muted" data-testid="rv-sel-n">${T('rv.sel', { n: sel.size })}</span><span class="grow"></span>
      <button class="btn primary sm" data-action="rv-bulk-approve" data-testid="rv-bulk-approve" ${sel.size ? '' : 'disabled'} title="${esc(T('rv.bulkHelp'))}">✓ ${T('rv.bulkApprove')}</button>
      ${rvReasonFields('rv-bulk')}<button class="btn danger sm" data-action="rv-bulk-return" data-testid="rv-bulk-return" ${sel.size ? '' : 'disabled'}>↩ ${T('rv.bulkReturn')}</button></div><p class="micro muted" style="padding:4px 16px 0">${T('rv.bulkHelp')}</p>`;
    return `${pageHead(`📝 ${T('rv.title')}`, `${T('rv.sub')}<br><span class="mono small">${esc(per0.from)} → ${esc(per0.to)}</span>`, tools)}
      <section class="card flush" data-testid="rv-list">${bulk}
        ${rows.length ? `<div class="table-wrap"><table data-testid="rv-table"><thead><tr><th></th><th>${T('rv.person')}</th><th>${T('rv.range')}</th><th>${T('rv.status')}</th><th>${T('rv.office')}</th><th>${T('rv.tech')}</th><th>${T('rv.diffs')}</th><th></th></tr></thead><tbody>${rows.map(row).join('')}</tbody></table></div>` : `<div class="empty">${T('rv.none')}</div>`}</section>`;
  }
  /** The decisions for one person's differing days → the tper/decide day list (undecided: the office value stays). */
  function rvDays(cmp) {
    const out = [];
    for (const x of cmp.days.filter((y) => y.diff)) {
      const dd = ui.rv.dec[x.date] || {}, note = String(dd.note || '').trim();
      const c = dd.src === 'tech' ? x.tech.c : dd.src === 'other' ? dd.c || x.office?.c || '' : x.office?.c || '';
      if (x.locked) continue; // a company lock (closed payroll) keeps the official record as it is
      if (c !== (x.office?.c || '') || note) out.push({ date: x.date, c, ...(note ? { note } : {}) }); // undecided / kept without a note: nothing to send
    }
    return out;
  }
  function viewReviewPerson() {
    const c = co(), d = data(), e = C.empById(d, ui.rv.emp);
    if (!e || !rvSees(e)) { ui.rv.emp = null; return viewApprovals(); }
    const per = C.periodForEmployee(c, e, ui.rv.anchor), cmp = C.tperCompare(c, d, e.id, per), rec = cmp.rec, st = C.tperStatus(rec);
    const done = C.TPER_DONE.includes(st), may = !rvRO() && C.canDecide(actor(), e) && !done;
    const codes = c.lists.attendanceCodes.map((x) => x.code);
    const cell = (en, note) => (en?.c ? `<b class="mono">${esc(en.c)}</b>${en.wbs ? ` <span class="micro muted mono">${esc(en.wbs)}</span>` : ''}${note && en.note ? `<div class="micro">“${esc(en.note)}”</div>` : ''}` : '<span class="muted">—</span>');
    const undecided = cmp.days.filter((x) => x.diff && !x.locked && !ui.rv.dec[x.date]?.src).length;
    const decide = (x) => {
      if (!x.diff) return x.tech ? '<span class="muted" aria-label="=">＝</span>' : '';
      if (x.locked && may) return `<span class="small muted">🔒 ${T('rv.dayLocked')}</span>`;
      if (!may) { const ch = (rec?.changes || []).find((y) => y.date === x.date); return ch ? `<span class="mono">${esc(ch.final || '—')}</span>${ch.note ? `<div class="micro">${esc(ch.note)}</div>` : ''}` : ''; }
      const dd = ui.rv.dec[x.date] || {}, r = (v, label) => `<label class="check"><input type="radio" name="rvd-${x.date}" data-rvd="${x.date}" value="${v}" ${dd.src === v ? 'checked' : ''} data-testid="rvd-${v}-${x.date}"> ${label}</label>`;
      return `<div class="row wrap" style="gap:6px">${r('tech', `${T('rv.takeTech')} <b class="mono">${esc(x.tech.c)}</b>`)}${r('office', `${T('rv.keepOff')} <b class="mono">${esc(x.office?.c || '—')}</b>`)}${r('other', T('rv.other'))}
        ${dd.src === 'other' ? `<select data-rvc="${x.date}" aria-label="${esc(T('rv.other'))}" data-testid="rvc-${x.date}">${codes.map((k) => opt(k, k, dd.c || x.office?.c || x.tech.c)).join('')}</select>` : ''}</div>
        ${dd.src && dd.src !== 'tech' ? `<input data-rvn="${x.date}" value="${esc(dd.note || '')}" placeholder="${esc(T('rv.note'))}" aria-label="${esc(T('rv.note'))}" maxlength="250" style="width:100%;margin-top:4px" data-testid="rvn-${x.date}">` : ''}`;
    };
    const rowsH = cmp.days.map((x) => `<tr data-day="${x.date}" class="${x.diff ? 'rv-diff' : ''}"><td class="mono nowrap">${esc(x.date)} <span class="micro muted">${esc(new Intl.DateTimeFormat(lang() === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { weekday: 'short', timeZone: 'UTC' }).format(C.D.parse(x.date)))}</span></td>
      <td data-col="tech">${cell(x.tech, true)}${x.tech ? `<div class="micro muted">✎ ${T('rv.byMe')}</div>` : ''}</td><td data-col="office">${cell(x.office)}</td><td data-col="final">${decide(x)}</td></tr>`).join('');
    const log = (rec?.log || []).slice().reverse().map((l) => `<li><b>${esc(T(`rv.act.${l.act}`))}</b> · ${esc(l.by || '')} · <span class="mono">${esc(String(l.at || '').replace('T', ' ').slice(0, 16))}</span>${l.note ? ` — ${esc(rvReason(l.note))}` : ''}</li>`).join('');
    const isAdmin = level() === 'admin';
    const actions = may ? `<div class="row wrap" style="gap:8px" data-testid="rv-actions">
        <button class="btn" data-action="rv-accept-matching" data-testid="rv-accept-matching" title="${esc(T('rv.acceptMatchingHelp'))}">${T('rv.acceptMatching')}</button>
        <button class="btn" data-action="rv-accept-tech" data-testid="rv-accept-tech">${T('rv.acceptTech')}</button>
        <button class="btn" data-action="rv-keep-office" data-testid="rv-keep-office">${T('rv.keepOffice')}</button></div>
      ${undecided ? `<p class="small muted" data-testid="rv-undecided">${T('rv.undecided', { n: undecided })}</p>` : ''}
      <div class="row wrap" style="gap:8px;margin-top:8px"><button class="btn primary" data-action="rv-approve" data-testid="rv-approve">✓ ${T('rv.approve')}</button><span class="grow"></span>
        ${st === 'submitted' ? `${rvReasonFields('rv-ret')}<button class="btn danger" data-action="rv-return" data-testid="rv-return">↩ ${T('rv.return')}</button>` : ''}</div>`
      : done ? `<p class="small">🔒 ${T('rv.locked')}</p>${isAdmin && !rvRO() ? `<div class="row wrap" style="gap:8px"><input id="rv-reopen-text" class="rv-inline" value="${esc(ui.rv.reopen || '')}" placeholder="${esc(T('rv.reopenReason'))}" aria-label="${esc(T('rv.reopenReason'))}" maxlength="250" style="min-width:260px"><button class="btn" data-action="rv-reopen" data-testid="rv-reopen">🔓 ${T('rv.reopen')}</button></div>` : `<p class="micro muted">${T('rv.adminOnly')}</p>`}`
      : !C.canDecide(actor(), e) ? `<p class="small muted">${esc(T('rv.noRight'))}</p>` : '';
    return `${pageHead(`📝 ${esc(empName(e))} <span class="mono small muted">${esc(e.empNo)}</span>`, `${esc(T(`team.${C.teamOf(e)}`))} · <span class="mono">${esc(per.from)} → ${esc(per.to)}</span>`, `<button class="btn" data-action="rv-back" data-testid="rv-back">${lang() === 'ar' ? '→' : '←'} ${T('rv.back')}</button>
        <button class="btn" data-action="rv-shift" data-d="-1" aria-label="${esc(T('rv.prev'))}">${lang() === 'ar' ? '→' : '←'}</button><button class="btn" data-action="rv-shift" data-d="1" aria-label="${esc(T('rv.next'))}">${lang() === 'ar' ? '←' : '→'}</button>`)}
      <section class="card" data-testid="rv-person" data-status="${st}"><div class="row wrap" style="gap:12px;align-items:center">${rvBadge(st)}
        ${rec?.reason ? `<span class="small" data-testid="rv-reason">${esc(rvReason(rec.reason))}</span>` : ''}<span class="grow"></span>
        <span class="small">${T('rv.office')}: ${rvCounts(cmp.officeTotals)}</span><span class="small">${T('rv.tech')}: ${rvCounts(cmp.techTotals)}</span><span class="badge ${cmp.diffs ? 'warn' : 'good'}" data-testid="rv-diff-n">${T('rv.diffs')}: ${cmp.diffs}</span></div>
        <div style="margin-top:10px">${actions}</div></section>
      <section class="card flush"><div class="table-wrap"><table data-testid="rv-days"><thead><tr><th>${T('rv.day')}</th><th>${T('rv.tech')}</th><th>${T('rv.office')}</th><th>${T('rv.final')}</th></tr></thead><tbody>${rowsH}</tbody></table></div></section>
      ${log ? `<section class="card"><h2>${T('rv.log')}</h2><ul class="small" data-testid="rv-log">${log}</ul></section>` : ''}`;
  }
  const rvPerson = () => { const c = co(), e = ui.rv.emp && C.empById(data(), ui.rv.emp); if (!e) return null; const per = C.periodForEmployee(c, e, ui.rv.anchor); return { e, per, cmp: C.tperCompare(c, data(), e.id, per) }; };
  /** Decide every differing day at once: fn(day) → 'tech' | 'office' | null (leave as it is). */
  function rvDecideAll(fn) {
    const x = rvPerson();
    if (!x) return;
    for (const y of x.cmp.days.filter((z) => z.diff && !z.locked)) { const src = fn(y); if (src) ui.rv.dec[y.date] = { ...(ui.rv.dec[y.date] || {}), src }; }
    render();
  }
  /** Dashboard: periods waiting, people late to send, differing days this period (people I may see). */
  function tperCard() {
    if (!isMgmt() || !C.pageAllowed(dept(), 'approvals')) return '';
    const c = co(), d = data(), t = today();
    const vis = d.employees.filter((e) => e.active !== false && C.teamOf(e) !== 'office' && rvSees(e)), ids = new Set(vis.map((e) => e.id));
    const pend = C.pendingPeriods(d).filter((r) => ids.has(r.emp)).length;
    const late = C.lateSubmitters(c, d, t, vis).length;
    const diffs = vis.reduce((n, e) => n + C.tperCompare(c, d, e.id, C.periodForEmployee(c, e, t)).diffs, 0);
    const box = (k, n, label, tone) => `<a class="kpi" href="#/m/approvals" data-wid="${k}" data-action="rv-goto" data-v="${k}"><div class="kpi-label">${label}</div><div class="kpi-value ${n && tone ? tone : ''}">${n}</div></a>`;
    return `<div class="card" data-testid="tper-card"><div class="card-head"><h2>📝 ${T('wid.title')}</h2><a class="small" href="#/m/approvals">${T('al.open')}</a></div>
      <div class="kpis" style="grid-template-columns:repeat(3,minmax(0,1fr))">${box('pending', pend, T('wid.pending'), 'warn')}${box('late', late, T('wid.late'), 'bad')}${box('diffs', diffs, T('wid.diffs'), 'warn')}</div></div>`;
  }
  const SEV_TONE = { low: '', medium: 'warn', high: 'bad', critical: 'bad' };
  const HSR_TONE = { Open: 'bad', Reviewed: 'warn', Closed: 'good' };
  const hsrStatusBadge = (r) => `<span class="badge ${HSR_TONE[r.status || 'Open'] || ''}">${esc(T(`fu.st.${r.status || 'Open'}`))}</span>`;
  const hsrSiteName = (r) => (r.site ? siteName(r.site) : '');
  /** Equipment compliance: certificates expired or expiring, equipment out of service, toolbox talks on open jobs. */
  function hseCompliance() {
    const d = data(), t = today(), cfg = C.smartCfg(co());
    const rows = (d.assets || []).filter((a) => a.status !== 'Retired').flatMap((a) => C.currentCerts(d, a.id).map((c) => ({ a, c, st: C.certState(c, t, cfg.certWarnDays) }))).filter((x) => x.st !== 'ok').sort((x, y) => (x.c.expires || '').localeCompare(y.c.expires || ''));
    const out = (d.assets || []).filter((a) => ['In maintenance', 'Quarantine'].includes(a.status));
    const open = d.jobs.filter(isOpenJob);
    const canCert = can('cert/save');
    return { rows, out, html: `<section class="card flush"><div class="card-head" style="padding:12px 16px"><h2>📜 ${T('ws.certs')}</h2></div>${rows.length ? `<div class="table-wrap"><table data-testid="hse-certs"><thead><tr><th>${T('ws.assetNo')}</th><th>${T('ws.type')}</th><th>${T('ws.kind')}</th><th>${T('ws.number')}</th><th>${T('ws.expires')}</th><th>${T('ws.status')}</th><th>${T('ws.files')}</th><th></th></tr></thead><tbody>
        ${rows.map(({ a, c, st }) => `<tr data-hse-cert="${esc(c.id)}"><td class="mono">${esc(a.assetNo)}</td><td>${esc(a.type || '')}</td><td>${esc(T(`ws.ck.${c.kind}`))}</td><td class="mono">${esc(c.number || '')}</td><td class="mono">${esc(c.expires)}</td><td><span class="badge ${CS_TONE[st]}">${T(`ws.cs.${st}`)}</span></td><td>${filesLinks(c.files)}</td><td>${canCert ? `<button class="btn sm" data-action="cert-renew" data-id="${esc(c.id)}">↻ ${T('ws.addCert')}</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : `<p class="muted small" style="padding:0 16px 16px">${T('al.none')}</p>`}</section>
      <section class="card"><h2>⛔ ${T('hse.out')}</h2>${out.length ? `<ul class="crew-list">${out.map((a) => `<li><span class="mono">${esc(a.assetNo)}</span><span>${esc(a.type || '')}</span>${stBadge(a.status)}</li>`).join('')}</ul>` : `<p class="muted small">${T('ui.none')}</p>`}</section>
      <section class="card"><h2>🦺 ${T('hse.tbm')}</h2>${open.length ? `<ul class="crew-list">${open.map((j) => `<li><span class="mono">${esc(j.wbs)}</span><span>${esc(siteName(j.site))}</span><button class="btn sm" data-action="tbm-new" data-id="${esc(j.id)}">🦺 TBM${(j.tbm || []).length ? ` · ${j.tbm.length}` : ''}</button></li>`).join('')}</ul>` : `<p class="muted small">${T('ui.none')}</p>`}</section>` };
  }
  /** Open corrective actions, overdue first. */
  function hseActionsCard(t) {
    const list = C.hseOpenActions(data(), t);
    return `<section class="card" data-testid="hse-actions"><h2>🛠 ${T('hsx.openActions')}</h2>${list.length ? `<ul class="crew-list">${list.slice(0, 20).map(({ r, a, overdue, days }) => `<li data-hsa="${esc(a.id)}"><span><span class="mono">${esc(C.hsrRef(r))}</span> · ${esc(a.text)}<br><span class="small muted">${esc(a.owner || '—')}${a.due ? ` · <bdi dir="ltr">${esc(a.due)}</bdi>` : ''}</span></span>${overdue ? `<span class="badge bad">${T('hsx.overdue')} · ${days}</span>` : ''}<button class="btn sm" data-action="hsr-open" data-id="${esc(r.id)}">${T('al.open')}</button></li>`).join('')}</ul>` : `<p class="muted small">${T('hsx.noActions')}</p>`}</section>`;
  }
  function hseRegisterTable(list) {
    if (!list.length) return `<p class="muted small" style="padding:16px">${T('hsx.none')}</p>`;
    return `<div class="table-wrap"><table data-testid="hse-register"><thead><tr><th>${T('hsx.ref')}</th><th>${T('hsx.date')}</th><th>${T('hsx.type')}</th><th>${T('hsx.severity')}</th><th>${T('hsx.category')}</th><th>${T('hsx.site')}</th><th>${T('hsx.person')}</th><th>${T('hsx.actions')}</th><th>${T('hsx.status')}</th><th></th></tr></thead><tbody>
      ${list.map((r) => { const acts = r.actions || [], done = acts.filter((a) => a.done).length; return `<tr data-hsr-row="${esc(r.id)}"><td class="mono">${esc(C.hsrRef(r))}</td><td class="mono">${esc(C.hsrDate(r))}</td><td>${r.type === 'incident' ? '🚨' : r.type === 'nearMiss' ? '⚠️' : '👁'} ${esc(T(`fu.ht.${r.type}`))}${r.type === 'incident' && r.injury && r.injury !== 'none' ? `<br><span class="small muted">${esc(T(`hsx.inj.${r.injury}`))}</span>` : ''}</td><td>${r.severity ? `<span class="badge ${SEV_TONE[r.severity]}">${esc(T(`hsx.sev.${r.severity}`))}</span>` : '—'}</td><td>${r.category ? esc(T(`hsx.cat.${r.category}`)) : '—'}</td><td>${esc(hsrSiteName(r))}${r.wbs ? ` <span class="mono small muted">${esc(r.wbs)}</span>` : ''}</td><td>${esc(empName(C.empById(data(), r.emp)) || r.emp || '')}</td><td class="num">${acts.length ? `${done}/${acts.length}` : '—'}</td><td>${hsrStatusBadge(r)}</td><td><button class="btn sm" data-action="hsr-open" data-id="${esc(r.id)}">${T('al.open')}</button></td></tr>`; }).join('')}</tbody></table></div>`;
  }
  function viewHse() {
    const c = co(), d = data(), t = today(), s = ui.hse, readsR = readsCol('hseReports');
    const tabs = readsR ? ['overview', 'register', 'report'] : ['overview'];
    if (!tabs.includes(s.tab)) s.tab = 'overview';
    const reports = readsR ? (d.hseReports || []) : [];
    const newBtn = readsR && can('hsr/save') ? `<button class="btn primary" data-action="hsr-new" data-testid="hsr-new">＋ ${T('hsx.new')}</button>` : '';
    let body = '', tools = '';
    if (s.tab === 'overview') {
      const comp = hseCompliance();
      const month = t.slice(0, 7), ms = C.hseStats(c, d, `${month}-01`, t);
      const lti = C.daysSinceLti(d, t), acts = C.hseOpenActions(d, t);
      const hseAl = C.alertsForDept(C.alerts(c, d, t), dept()).filter((a) => a.kind === 'hse');
      tools = `${newBtn}<button class="btn" data-action="pdf" title="${T('pdf.title')}">📄</button>`;
      body = `<div class="kpis">${readsR ? `${kpi('daysLti', T('hsx.k.daysLti'), lti === null ? '—' : lti, lti === null ? T('hsx.noLti') : '')}${kpi('open', T('hsx.k.open'), reports.filter((r) => (r.status || 'Open') === 'Open').length)}${kpi('overdue', T('hsx.k.overdue'), acts.filter((x) => x.overdue).length, `${T('hsx.k.openActions')}: ${acts.length}`)}${kpi('month', T('hsx.k.month'), ms.total, C.HSE_TYPES.map((k) => `${T(`fu.ht.${k}`)} ${ms.byType[k]}`).join(' · '))}` : ''}${kpi('expired', T('ws.cs.expired'), comp.rows.filter((x) => x.st === 'expired').length)}${kpi('soon', T('ws.cs.soon'), comp.rows.filter((x) => x.st === 'soon').length)}${kpi('out', T('hse.out'), comp.out.length)}</div>
      ${hseAl.length ? `<section class="grid-cards">${alertsCard(hseAl, 6)}</section>` : ''}
      ${readsR ? `<section class="grid-cards">${hseReportsCard()}${hseActionsCard(t)}</section>` : ''}
      ${comp.html}`;
    } else if (s.tab === 'register') {
      const q = s.q.toLowerCase();
      const list = reports.filter((r) => (!s.type || r.type === s.type) && (!s.status || (r.status || 'Open') === s.status) && (!s.sev || r.severity === s.sev)
        && (!q || [C.hsrRef(r), r.wbs, r.title, r.description, r.location, r.reportedBy, hsrSiteName(r), empName(C.empById(d, r.emp))].some((x) => String(x || '').toLowerCase().includes(q))))
        .sort((a, b) => C.hsrDate(b).localeCompare(C.hsrDate(a)) || String(b.at || '').localeCompare(String(a.at || '')));
      tools = `<input id="hse-q" type="search" placeholder="${T('ui.search')}" value="${esc(s.q)}"><select id="hse-type" aria-label="${T('hsx.type')}">${opt('', T('hsx.all'), s.type)}${C.HSE_TYPES.map((k) => opt(k, T(`fu.ht.${k}`), s.type)).join('')}</select><select id="hse-status" aria-label="${T('hsx.status')}">${opt('', T('hsx.all'), s.status)}${C.HSR_STATUSES.map((k) => opt(k, T(`fu.st.${k}`), s.status)).join('')}</select><select id="hse-sev" aria-label="${T('hsx.severity')}">${opt('', T('hsx.all'), s.sev)}${C.HSE_SEVERITY.map((k) => opt(k, T(`hsx.sev.${k}`), s.sev)).join('')}</select>${newBtn}`;
      body = `<section class="card flush">${hseRegisterTable(list)}</section>`;
    } else {
      const month = /^\d{4}-\d{2}$/.test(s.month) ? s.month : t.slice(0, 7);
      const from = `${month}-01`, to = C.D.add(C.D.add(from, 32).slice(0, 8) + '01', -1), r = C.hseStats(c, d, from, to);
      const bars = (keys, counts, label) => { const max = Math.max(1, ...keys.map((k) => counts[k] || 0)); const rows = keys.filter((k) => counts[k]); return rows.length ? `<ul class="crew-list">${rows.map((k) => `<li><span>${esc(label(k))}</span><span style="flex:1;margin:0 8px;height:8px;border-radius:4px;background:var(--line,#ddd)"><span style="display:block;height:8px;border-radius:4px;background:var(--accent,#2563eb);width:${Math.round((counts[k] / max) * 100)}%"></span></span><b>${counts[k]}</b></li>`).join('')}</ul>` : `<p class="muted small">${T('ui.none')}</p>`; };
      const openList = C.hseOpenActions({ hseReports: r.list }, t);
      tools = `<label class="row small">${T('hsx.month')} <input type="month" id="hse-month" value="${esc(month)}"></label><button class="btn" data-action="hse-xlsx" data-testid="hse-xlsx">⬇ Excel</button><button class="btn" data-action="pdf" title="${T('pdf.title')}">📄 ${T('pdf.btn')}</button>`;
      body = `<div class="kpis" data-testid="hse-month-kpis">${kpi('manHours', T('hsx.k.manHours'), r.manHours.toLocaleString(), `${T('hsx.k.manDays')}: ${r.manDays}`)}${kpi('lti', T('hsx.k.lti'), r.lti)}${kpi('recordable', T('hsx.k.recordable'), r.recordable)}${kpi('firstAid', T('hsx.k.firstAid'), r.firstAid)}${kpi('lostDays', T('hsx.k.lostDays'), r.lostDays)}${kpi('ltif', T('hsx.k.ltif'), r.ltif ?? '—')}${kpi('trir', T('hsx.k.trir'), r.trir ?? '—')}${kpi('actions', T('hsx.k.actions'), r.actions ? `${r.actionsDone}/${r.actions}` : '—')}</div>
        <p class="small muted">${esc(T('hsx.manHelp', { h: C.smartCfg(c).shiftHours }))}</p>
        <section class="grid-cards"><section class="card"><h2>${T('hsx.byType')}</h2>${bars(C.HSE_TYPES, r.byType, (k) => T(`fu.ht.${k}`))}</section><section class="card"><h2>${T('hsx.bySev')}</h2>${bars(C.HSE_SEVERITY, r.bySeverity, (k) => T(`hsx.sev.${k}`))}</section>
        <section class="card"><h2>${T('hsx.byCat')}</h2>${bars(C.HSE_CATS, r.byCategory, (k) => T(`hsx.cat.${k}`))}</section><section class="card"><h2>${T('hsx.byInj')}</h2>${bars(C.HSE_INJURY, r.byInjury, (k) => T(`hsx.inj.${k}`))}</section></section>
        <section class="card flush"><div class="card-head" style="padding:12px 16px"><h2>${T('hsx.rep.title')} · ${esc(month)}</h2></div>${hseRegisterTable(r.list.slice().sort((a, b) => C.hsrDate(a).localeCompare(C.hsrDate(b))))}</section>
        <section class="card"><h2>🛠 ${T('hsx.openActions')}</h2>${openList.length ? `<ul class="crew-list">${openList.map(({ r: x, a, overdue }) => `<li><span><span class="mono">${esc(C.hsrRef(x))}</span> · ${esc(a.text)} <span class="small muted">${esc(a.owner || '')}${a.due ? ` · ${esc(a.due)}` : ''}</span></span>${overdue ? `<span class="badge bad">${T('hsx.overdue')}</span>` : ''}</li>`).join('')}</ul>` : `<p class="muted small">${T('hsx.noActions')}</p>`}</section>`;
    }
    const tabBtns = tabs.length > 1 ? `<div class="seg no-print" role="group">${tabs.map((k) => `<button type="button" data-action="hse-tab" data-v="${k}" aria-pressed="${s.tab === k}" data-testid="hse-tab-${k}">${T(`hsx.tab.${k}`)}</button>`).join('')}</div>` : '';
    return `${pageHead(`🦺 ${T('hse.title')}`, T('hse.sub'), tools)}${tabBtns}<div data-testid="hse-body">${body}</div>`;
  }
  function hsrModal(m) {
    const c = co(), d = data(), x = m.draft, ro = !can('hsr/save');
    const dis = ro ? 'disabled' : '';
    const f = (k, label, type = 'text', extra = '') => `<label class="field"><span>${label}</span><input type="${type}" id="hsr-${k}" data-m="${k}" value="${esc(x[k] ?? '')}" ${extra} ${dis}></label>`;
    const ta = (k, label, max) => `<label class="field span-all"><span>${label}</span><textarea id="hsr-${k}" data-m="${k}" maxlength="${max}" rows="3" ${dis}>${esc(x[k] || '')}</textarea></label>`;
    const sel = (k, label, keys, lab, extra = '') => `<label class="field"><span>${label}</span><select id="hsr-${k}" data-m="${k}" ${extra} ${dis}>${opt('', '—', x[k])}${keys.map((v) => opt(v, lab(v), x[k])).join('')}</select></label>`;
    const jobs = d.jobs.filter((j) => isOpenJob(j) || j.id === x.jobId).sort((a, b) => String(a.wbs).localeCompare(String(b.wbs)));
    const people = d.employees.filter((p) => p.active !== false || p.id === x.emp);
    const field = !!x.upd;
    const acts = x.actions || [];
    return `<div class="modal" role="dialog" data-testid="hsr-modal"><div class="card-head"><h2>🦺 ${esc(m.isNew ? T('hsx.new') : `${T('hsx.edit')} · ${C.hsrRef(x)}`)}</h2><button class="btn ghost icon" data-action="modal-close">✕</button></div>
      ${field ? `<p class="small muted">📲 ${T('hsx.src.field')} · ${esc(empName(C.empById(d, x.emp)) || x.emp || '')} · <bdi dir="ltr">${esc(String(x.at || '').replace('T', ' ').slice(0, 16))}</bdi></p>` : ''}
      ${x.photo ? `<img src="${esc(x.photo)}" alt="${esc(T('hsx.photo'))}" style="max-width:220px;max-height:220px;border-radius:8px" data-testid="hsr-modal-photo">` : ''}
      <div class="grid3">${sel('type', T('hsx.type'), C.HSE_TYPES, (k) => T(`fu.ht.${k}`), 'data-rerender')}${f('date', T('hsx.date'), 'date', 'required')}${f('time', T('hsx.time'), 'time')}
        ${x.type === 'observation' ? sel('obs', T('hsx.obs'), C.HSE_OBS, (k) => T(`hsx.obs.${k}`)) : ''}${sel('severity', T('hsx.severity'), C.HSE_SEVERITY, (k) => T(`hsx.sev.${k}`))}${sel('category', T('hsx.category'), C.HSE_CATS, (k) => T(`hsx.cat.${k}`))}
        <label class="field"><span>${T('hsx.job')}</span><select id="hsr-jobId" data-m="jobId" data-rerender ${dis}>${opt('', '—', x.jobId)}${jobs.map((j) => opt(j.id, `${j.wbs} · ${siteName(j.site)}`, x.jobId)).join('')}</select></label>
        ${x.jobId ? '' : `<label class="field"><span>${T('hsx.site')}</span><select id="hsr-site" data-m="site" ${dis}>${opt('', '—', x.site)}${(c.lists.sites || []).map((st) => opt(st.id || st.code, siteName(st.id || st.code), x.site)).join('')}</select></label>`}
        ${f('location', T('hsx.location'), 'text', 'maxlength="120"')}
        ${field ? '' : `<label class="field"><span>${T('hsx.person')}</span><select id="hsr-emp" data-m="emp" ${dis}>${opt('', '—', x.emp)}${people.map((p) => opt(p.id, `${p.empNo} · ${empName(p)}`, x.emp)).join('')}</select></label>`}
        ${f('reportedBy', T('hsx.reportedBy'), 'text', 'maxlength="80"')}
        ${x.type === 'incident' ? `${sel('injury', T('hsx.injury'), C.HSE_INJURY, (k) => T(`hsx.inj.${k}`))}${f('lostDays', T('hsx.lostDays'), 'number', 'min="0" max="3650" step="1" data-num')}` : ''}
        ${f('title', T('hsx.title'), 'text', 'maxlength="120"')}
        ${ta('description', T('hsx.desc'), 2000)}${ta('immediate', T('hsx.immediate'), 1000)}${ta('rootCause', T('hsx.rootCause'), 2000)}</div>
      <fieldset class="stack" data-testid="hsr-actions"><legend>🛠 ${T('hsx.actions')}</legend>
        <datalist id="hsr-people">${people.map((p) => `<option value="${esc(empName(p))}">`).join('')}</datalist>
        ${acts.map((a, i) => `<div class="row" data-hsa-row="${i}" style="align-items:flex-end;flex-wrap:wrap"><label class="field" style="flex:3;min-width:180px"><span>${T('hsx.action')}</span><input data-m="actions.${i}.text" maxlength="300" value="${esc(a.text || '')}" ${dis}></label><label class="field" style="flex:2;min-width:120px"><span>${T('hsx.owner')}</span><input data-m="actions.${i}.owner" list="hsr-people" maxlength="80" value="${esc(a.owner || '')}" ${dis}></label><label class="field"><span>${T('hsx.due')}</span><input type="date" data-m="actions.${i}.due" value="${esc(a.due || '')}" ${dis}></label><label class="check"><input type="checkbox" data-m="actions.${i}.done" ${a.done ? 'checked' : ''} ${dis}> ${T('hsx.done')}</label>${ro ? '' : `<button type="button" class="btn sm ghost" data-action="hsr-act-del" data-i="${i}" aria-label="${T('ui.delete')}">✕</button>`}</div>`).join('')}
        ${ro || acts.length >= 30 ? '' : `<div><button type="button" class="btn sm" data-action="hsr-act-add" data-testid="hsr-act-add">＋ ${T('hsx.addAction')}</button></div>`}</fieldset>
      <div class="grid3">${sel('status', T('hsx.status'), C.HSR_STATUSES, (k) => T(`fu.st.${k}`))}${f('note', T('hsx.note'), 'text', 'maxlength="500"')}</div>
      ${x.reviewedBy ? `<p class="small muted">${esc(T('hsx.reviewed', { by: x.reviewedBy, at: String(x.reviewedAt || '').replace('T', ' ').slice(0, 16) }))}${x.closedBy ? ` · ${esc(T('hsx.closedBy', { by: x.closedBy, at: String(x.closedAt || '').replace('T', ' ').slice(0, 16) }))}` : ''}</p>` : ''}
      <div class="row" style="justify-content:space-between">${!m.isNew && !field && can('hsr/delete') ? `<button class="btn danger" data-action="hsr-delete">${T('hsx.del')}</button>` : '<span></span>'}<div class="row"><button class="btn" data-action="modal-close">${T('ui.cancel')}</button>${ro ? '' : `<button class="btn primary" data-action="hsr-save" data-testid="hsr-save">${T('ui.save')}</button>`}</div></div></div>`;
  }


  // ---------------- technician: my month

  // ================================================================= MODALS
  function renderModal() {
    const root = $('#modal-root');
    const m = ui.modal;
    if (!m || !session) { root.innerHTML = ''; return; }
    const c = capture();
    const body = { job: jobModal, emp: empModal, fleet: fleetModal, tbm: tbmModal, report: reportModal, asset: assetModal, cert: certModal, maint: maintModal, prep: prepModal, imp: importModal, leave: leaveModal, ccert: ccertModal, hsr: hsrModal, contract: contractModal, contact: contactModal, activity: activityModal, invoice: invoiceModal, accounts: accountsModal }[m.kind] || empModal;
    root.innerHTML = `<div class="modal-bg" data-action="modal-bg">${body(m)}</div>`;
    if (Live.modalObj !== m) { Live.modalObj = m; Live.conflict = null; }
    const note = liveEditNote();
    if (note) (root.querySelector('.modal > .card-head') || root.querySelector('.modal'))?.insertAdjacentHTML(root.querySelector('.modal > .card-head') ? 'afterend' : 'afterbegin', note);
    restore(c);
  }

  // ================================================================= EVENTS
  const H = {
    'pick-role': (el) => { ui.loginRole = el.dataset.role; render(); setTimeout(() => $(ui.loginRole === 'mgmt' ? '#login-id' : '#f-empno')?.focus(), 0); },
    'login-mgmt': () => {
      const u = C.officeUserByLogin(co(), data(), $('#login-id').value);
      if (!u || !C.pinCheck(u, $('#login-pass').value)) { $('#login-pass').value = ''; return toast(T('role.badpin'), 'bad'); }
      if (u.pinMust) { ui.newPin = { user: u.id, err: '' }; render(); setTimeout(() => $('#np-1')?.focus(), 0); return; }
      setSession({ role: 'mgmt', level: u.level, name: u.name, userId: u.id, dept: C.deptOf(u), empId: u.emp || null });
      ui.loginRole = null; location.hash = `#/m/${homePage()}`; render();
    },
    logout: () => { keepSession(null); ui.f.done = null; ui.pinOnce = null; ui.newPin = null; if (Live.sharing) Live.h?.broadcast('follow-end', { key: Live.key }); liveStop(); if (session?.cloud) Cloud.signOut(); ui.cloud = { memberships: null, busy: false, members: null, membersLoading: false, error: '' }; setSession(null); ui.modal = null; ui.editor = null; ui.sel = null; ui.coDraft = null; history.replaceState(null, '', location.pathname + location.search); render(); },
    'toggle-lang': () => { ui.wa.dirty = false; ui.waT.dirty = false; act('prefs/set', { lang: lang() === 'ar' ? 'en' : 'ar' }); },
    'toggle-theme': () => act('prefs/set', { theme: st().prefs.theme === 'dark' ? 'light' : 'dark' }),
    drawer: () => { ui.drawer = !ui.drawer; render(); },
    print: () => window.print(),
    pdf: () => savePdf(),
    'pob-xlsx': () => {
      const c = co(), d = data(), l = lang();
      const days = C.period(c.lists.periods.default, ui.pobDate).days.filter((x) => x <= today());
      const sheets = C.pobWorkbook(c, d, ui.pobDate, days.length ? days : [ui.pobDate], l);
      download(`${slug()}_POB_${ui.pobDate}.xlsx`, C.Xlsx.write(sheets.map((sh) => ({ name: sh.name, rows: [[`${C.L(c.name, l)} · ${sh.title}`], [], ...sh.table], rtl: l === 'ar', freeze: { rows: 3, cols: 2 }, bold: [0, 2] }))), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    },
    'ts-jump-edge': (el) => { const p = tsPeriod(); jumpToDay(el.dataset.edge === 'last' ? p.days[p.days.length - 1] : p.days[0]); },
    'ts-jump-today': () => {
      const t = today();
      if (!tsPeriod().days.includes(t)) { ui.ts.anchor = t; if ((ui.ts.type || co().lists.periods.default) === 'custom') ui.ts.type = co().lists.periods.default; render(); }
      jumpToDay(t);
    },
    'jobs-template': () => {
      const H = ['WBS', 'Site', 'Client', 'Contract', 'Sizes', 'Status', 'Start', 'End', 'Crew', 'Code', 'Revenue', 'Hours', 'NPT', 'Joints', 'Notes'];
      const c = co(), d = data(), s = c.lists.sites[0], e = d.employees.slice(0, 2).map((x) => x.empNo).join('; ');
      const ex = ['', s?.code || '', s?.client || c.lists.clients[0]?.code || '', '', (c.lists.sizes || []).slice(0, 2).join(' / '), 'Planned', today(), '', e, C.symbolColumns(c)[0] || 'P', '', '', '', '', ''];
      download(`${slug()}_jobs_template.xlsx`, C.Xlsx.write([{ name: 'Jobs', rows: [H, ex], freeze: { rows: 1, cols: 1 }, bold: [0] }]), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    },
    'print-summary': () => { location.hash = '#/m/summary'; setTimeout(() => window.print(), 250); },
    'share-summary': () => {
      const c = co(), d = data(), t = today(), p = C.pob(c, d, t), k = C.kpis(c, d, C.period(c.lists.periods.default, t).days);
      const text = session?.role === 'tech' ? waTechText() : [`🏢 ${L(c.name)}`, `📊 ${T('nav.dashboard')} · ${t}`, `🔧 ${T('k.activeJobs')}: ${k.activeJobs}`, `👷 ${T('k.pobToday')}: ${p.total} (${Object.entries(p.groups).map(([g, v]) => `${grpT(g)} ${v}`).join(' · ')})`,
        `🏖 AL ${T('cty.IN')}/${T('cty.OUT')}: ${p.leave.AL?.IN || 0}/${p.leave.AL?.OUT || 0} · UL: ${p.leave.UL?.IN || 0}/${p.leave.UL?.OUT || 0}`, `⏱ ${T('k.npt')}: ${pct(k.nptPct)} · ${T('k.completion')}: ${pct(k.completion)}`].join('\n');
      copy(text);
      window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
    },
    // cloud
    'cloud-connect': () => {
      const url = String(ui.form['cloud-url'] || '').trim(), anonKey = String(ui.form['cloud-key'] || '').trim();
      if (!/^https:\/\/|^http:\/\/(localhost|127\.0\.0\.1)/.test(url) || !anonKey) return toast(`⚠ ${T('cloud.url')} / ${T('cloud.anon')}`, 'bad');
      act('prefs/set', { cloud: { url: url.replace(/\/+$/, ''), anonKey } });
    },
    'cloud-disconnect': () => { if (!confirm(`${T('cloud.disconnect')}?`)) return; Cloud.signOut(); setSession(null); ui.cloud.memberships = null; act('prefs/set', { cloud: null }); },
    'cloud-login': () => {
      const id = String(ui.form['cloud-email'] ?? $('#cloud-email').value).trim(), pw = String(ui.form['cloud-password'] ?? $('#cloud-password')?.value ?? '');
      if (id.includes('@')) return cloudLogin(async () => Cloud.signIn(id, pw));
      cloudOfficeLogin(id, pw);
    },
    'cloud-np-save': async () => {
      const a = $('#np-1').value, b = $('#np-2').value, np = ui.cloud.np;
      np.err = C.passWeak(a, np.empNo) ? 'pin.weak' : a !== b ? 'pin.mismatch' : '';
      if (np.err) return render();
      ui.cloud.busy = true; render();
      try {
        await Cloud.fn('ops-admin', { action: 'pin-change', companyId: np.m.company_id, password: a });
        ui.cloud.np = null; ui.cloud.busy = false;
        await enterCompany(np.m, np.user);
      } catch (e) { ui.cloud.busy = false; np.err = ''; ui.cloud.error = e.message === 'weak-password' ? T('pin.weak') : e.message; render(); }
    },
    'cloud-resume': () => cloudLogin(async () => Cloud.auth().user),
    'cloud-pick': () => { const m = ui.cloud.memberships.find((x) => x.company_id === $('#cloud-company').value); cloudLogin(async () => Cloud.auth().user, m); },
    'cloud-setup': () => cloudSetup(false),
    'cloud-signup': () => cloudSetup(true),
    'cloud-reload': async () => { act('sync/reset', { keepOutbox: true, cloudUser: data().cloudUser }); await runSync(true); },
    'cloud-copy-link': () => copy(Cloud.link()),
    'copy-text': (el) => copy(el.dataset.text),
    'cloud-wa-link': () => window.open(`https://wa.me/?text=${encodeURIComponent(`🏢 ${L(co().name)}\n☁ ${T('cloud.linkHint')}\n${Cloud.link()}`)}`, '_blank', 'noopener'),
    'cloud-invite': async () => {
      const f = ui.form;
      const body = { action: 'invite', companyId: co().id, email: String(f['inv-email'] || '').trim(), password: f['inv-password'] || '', role: f['inv-role'] || 'tech', empId: f['inv-emp'] || undefined, dept: f['inv-dept'] || 'mgmt' };
      if (body.role === 'tech') body.displayName = empName(C.empById(data(), body.empId));
      try { await Cloud.fn('ops-admin', body); toast(`✓ ${body.email}`); for (const k of ['inv-email', 'inv-password', 'inv-emp']) delete ui.form[k]; ui.cloud.members = null; render(); } catch (e) { toast(`⚠ ${e.message}`, 'bad'); }
    },
    'cloud-remove': async (el) => {
      if (!confirm(`${T('cloud.remove')}?`)) return;
      try { await Cloud.fn('ops-admin', { action: 'remove', companyId: co().id, userId: el.dataset.id }); ui.cloud.members = null; render(); } catch (e) { toast(`⚠ ${e.message}`, 'bad'); }
    },
    // WBS
    'wbs-view': (el) => { ui.wbsView = el.dataset.v; sess.setItem('ops:wbsView', ui.wbsView); render(); },
    'job-new': () => {
      const c = co(), cl = c.lists.clients[0], site = c.lists.sites[0];
      if (!cl || !site) { toast(T('setup.needLists'), 'warn'); if (isAdmin()) location.hash = '#/m/settings'; return; }
      const j = { id: C.uid('job'), client: cl?.code, contract: cl?.contracts?.[0]?.code, site: site?.id, sizes: [], status: 'Planned', start: today(), end: '', crew: [], equipment: [], notes: '', safety: '' };
      j.wbs = C.nextWbs(c, data(), j);
      ui.modal = { kind: 'job', isNew: true, draft: j }; renderModal();
    },

    'nf-day': (el) => {
      const cur = ui.nf.day || today();
      const v = el.dataset.v === 'today' ? today() : el.dataset.v === 'yesterday' ? C.D.add(today(), -1) : C.D.add(cur, Number(el.dataset.d) || 0);
      ui.nf.day = v > today() ? today() : v < C.D.add(today(), -ui.nf.keep) ? C.D.add(today(), -ui.nf.keep) : v;
      render(); nfLoad(ui.nf.day, { show: true });
    },
    'nf-group': (el) => { ui.nf.group = el.dataset.v; render(); },
    'nf-quick': (el) => { const v = el.dataset.v; Object.assign(ui.nf.f, { type: ['progress', 'delay', 'safety'].includes(v) ? v : '', decide: v === 'decide', unread: v === 'unread' }); render(); },
    'nf-read-all': () => { nfMark(nfFiltered(nfDay(ui.nf.day || today())).filter((a) => a.state === 'new').map((a) => a.id), 'read'); render(); },
    'nf-handled': (el) => { nfMark([el.dataset.id], 'handled'); render(); },
    'nf-open': (el) => { const a = nfDay(ui.nf.day || today()).find((x) => x.id === el.dataset.id); if (a) nfGo(a); },
    'nf-back': () => { ui.nf.back = false; ui.nf.hl = null; ui.modal = null; renderModal(); location.hash = '#/m/notif'; },
    'nf-csv': () => {
      const day = ui.nf.day || today(), list = nfFiltered(nfDay(day));
      const rows = [[T('nf.day'), T('nf.col.time'), T('nf.col.type'), T('nf.col.prio'), T('nf.col.emp'), T('nf.col.job'), T('nf.col.site'), T('nf.col.sum'), T('nf.col.state')],
        ...list.map((a) => [day, nfTime(a.at), T(`nf.t.${a.type}`), T(`nf.p.${a.prio}`), nfEmp(a), a.wbs || '', a.site ? siteName(a.site) : '', nfText(a), T(`nf.s.${a.state}`)])];
      download(`${slug()}_alerts_${day}.csv`, C.csv(rows), 'text/csv;charset=utf-8');
    },
    'job-open': (el) => { const j = data().jobs.find((x) => x.id === el.dataset.id); if (j) { ui.modal = { kind: 'job', draft: C.clone(j) }; renderModal(); } },
    'job-genwbs': () => { const j = ui.modal.draft; j.wbs = C.nextWbs(co(), { ...data(), jobs: data().jobs.filter((x) => x.id !== j.id) }, j); renderModal(); },
    'job-size': (el) => { const j = ui.modal.draft, z = el.dataset.size; j.sizes = j.sizes.includes(z) ? j.sizes.filter((x) => x !== z) : [...j.sizes, z]; renderModal(); },
    'crew-add': () => { const v = $('#crew-add')?.value; if (v) { ui.modal.draft.crew.push({ emp: v, role: C.empById(data(), v)?.role || '' }); renderModal(); } },
    'crew-del': (el) => { ui.modal.draft.crew.splice(Number(el.dataset.i), 1); renderModal(); },
    'job-save': () => {
      const j = ui.modal.draft;
      if (!j.wbs || !j.client || !j.site) return toast('⚠ WBS / client / site', 'bad');
      if (act('job/save', j).ok) { ui.modal = null; toast(T('ui.saved')); render(); }
    },
    'job-delete': () => { if (confirm(`${T('ui.delete')} ${ui.modal.draft.wbs}?`) && act('job/delete', { id: ui.modal.draft.id }).ok) { ui.modal = null; render(); } },
    'modal-close': () => { ui.modal = null; renderModal(); },
    // ERP stage 1 — equipment & workshop
    'eq-tab': (el) => { ui.eq.tab = el.dataset.v; render(); },
    'eq-goto': (el) => { ui.eq.tab = el.dataset.v; location.hash = '#/m/equipment'; },
    'eq-new': () => { ui.modal = { kind: 'asset', isNew: true, draft: { id: C.uid('ast'), assetNo: '', type: '', serial: '', size: '', maker: '', model: '', location: '', status: 'Available', notes: '' } }; renderModal(); setTimeout(() => $('#as-assetNo')?.focus(), 0); },
    'eq-open': (el) => { const a = C.assetById(data(), el.dataset.id); if (a) { ui.modal = { kind: 'asset', draft: C.clone(a) }; renderModal(); } },
    'eq-save': () => {
      const a = ui.modal.draft;
      if (!String(a.assetNo || '').trim()) return toast(`⚠ ${T('ws.assetNo')}`, 'bad');
      if (act('eq/save', a).ok) { ui.modal = null; toast(T('ui.saved')); render(); }
    },
    'eq-delete': () => { if (confirm(`${T('ui.delete')} ${ui.modal.draft.assetNo}?`) && act('eq/delete', { id: ui.modal.draft.id }).ok) { ui.modal = null; render(); } },
    'cert-new': (el) => { ui.modal = { kind: 'cert', isNew: true, back: ui.modal?.kind === 'asset' ? el.dataset.asset : null, draft: { id: C.uid('cert'), assetId: el.dataset.asset, kind: 'COC', number: '', issuer: '', issued: today(), expires: '', files: [] } }; renderModal(); },
    'cert-open': (el) => { const x = (data().certs || []).find((c) => c.id === el.dataset.id); if (x) { ui.modal = { kind: 'cert', back: x.assetId, draft: C.clone(x) }; renderModal(); } },
    'cert-renew': (el) => { const x = (data().certs || []).find((c) => c.id === el.dataset.id); if (x) { ui.modal = { kind: 'cert', isNew: true, back: null, draft: { id: C.uid('cert'), assetId: x.assetId, kind: x.kind, number: '', issuer: x.issuer || '', issued: today(), expires: '', files: [] } }; renderModal(); } },
    'cert-save': async () => {
      const m = ui.modal, x = m.draft;
      if (x.expires && x.issued && x.expires < x.issued) return toast(`⚠ ${T('ws.expires')}`, 'bad');
      const files = await saveFiles($('#cert-files')?.files);
      if (act('cert/save', { ...x, files: [...(x.files || []), ...files] }).ok) { toast(T('ui.saved')); subBack(m); }
    },
    'cert-delete': () => { const m = ui.modal; if (confirm(`${T('ui.delete')}?`) && act('cert/delete', { id: m.draft.id }).ok) subBack(m); },
    'maint-new': (el) => { const a = C.assetById(data(), el.dataset.asset); ui.modal = { kind: 'maint', isNew: true, back: ui.modal?.kind === 'asset' ? el.dataset.asset : null, draft: { id: C.uid('mnt'), assetId: el.dataset.asset, date: today(), kind: 'Preventive', desc: '', by: '', nextDue: a?.maintIntervalDays ? C.D.add(today(), Number(a.maintIntervalDays)) : '', files: [] } }; renderModal(); },
    'maint-open': (el) => { const x = (data().maint || []).find((c) => c.id === el.dataset.id); if (x) { ui.modal = { kind: 'maint', back: x.assetId, draft: C.clone(x) }; renderModal(); } },
    'maint-save': async () => {
      const m = ui.modal, x = m.draft;
      if (!x.date) return toast(`⚠ ${T('f.date')}`, 'bad');
      const files = await saveFiles($('#mt-files')?.files);
      if (act('maint/save', { ...x, files: [...(x.files || []), ...files] }).ok) { toast(T('ui.saved')); subBack(m); }
    },
    'maint-delete': () => { const m = ui.modal; if (confirm(`${T('ui.delete')}?`) && act('maint/delete', { id: m.draft.id }).ok) subBack(m); },
    'sub-back': () => subBack(ui.modal),
    'prep-new': () => {
      const jobs = data().jobs.filter(isOpenJob);
      if (!jobs.length) return toast(T('brief.none'), 'warn');
      ui.modal = { kind: 'prep', isNew: true, draft: { id: C.uid('prep'), jobId: jobs[0].id, status: 'Requested', due: jobs[0].start || '', assets: [], people: [], checklist: C.DEFAULT_PREP_CHECKLIST.map((text, i) => ({ text: T(`ws.cl.${i}`), done: false })), notes: '', createdAt: new Date().toISOString() } };
      renderModal();
    },
    'prep-open': (el) => { const p = (data().preps || []).find((x) => x.id === el.dataset.id); if (p) { ui.modal = { kind: 'prep', draft: C.clone(p) }; renderModal(); } },
    'prep-asset-add': () => {
      const id = $('#prep-asset-add')?.value, p = ui.modal.draft;
      if (!id) return;
      const iss = C.assetIssues(co(), data(), C.assetById(data(), id), { ...C.prepWindow(data(), p, today()), prepId: p.id });
      const block = iss.filter((x) => x.level === 'block');
      if (block.length) return toast(T('ws.blocked', { why: block.map(issueText).join(' · ') }), 'bad');
      p.assets = [...(p.assets || []), id];
      if (iss.length) toast(`⚠ ${iss.map(issueText).join(' · ')}`, 'warn');
      renderModal();
    },
    'prep-asset-del': (el) => { ui.modal.draft.assets.splice(Number(el.dataset.i), 1); renderModal(); },
    'prep-person-add': () => { const id = $('#prep-person-add')?.value; if (id) { ui.modal.draft.people = [...(ui.modal.draft.people || []), id]; renderModal(); } },
    'prep-person-del': (el) => { ui.modal.draft.people.splice(Number(el.dataset.i), 1); renderModal(); },
    'prep-check-add': () => { const v = $('#prep-check-new')?.value.trim(); if (v) { ui.modal.draft.checklist = [...(ui.modal.draft.checklist || []), { text: v, done: false }]; renderModal(); setTimeout(() => $('#prep-check-new')?.focus(), 0); } },
    'prep-check-del': (el) => { ui.modal.draft.checklist.splice(Number(el.dataset.i), 1); renderModal(); },
    'prep-save': () => {
      const r = act('prep/save', ui.modal.draft);
      if (r.ok) { if (r.issues?.length) toast(`⚠ ${r.issues.map(issueText).join(' · ')}`, 'warn'); else toast(T('ui.saved')); ui.modal = null; render(); }
    },
    'prep-delete': () => { if (confirm(`${T('ui.delete')}?`) && act('prep/delete', { id: ui.modal.draft.id }).ok) { ui.modal = null; render(); } },
    'tm-shift': (el) => { ui.tm.month = C.D.add(`${ui.tm.month}-${Number(el.dataset.dir) > 0 ? '28' : '01'}`, Number(el.dataset.dir) > 0 ? 7 : -1).slice(0, 7); render(); },
    'modal-bg': (el, e) => { if (e.target === el) { ui.modal = null; renderModal(); } },
    // people
    'emp-new': () => { const c = co(); ui.modal = { kind: 'emp', isNew: true, draft: { id: C.uid('emp'), empNo: '', name: { en: '', ar: '' }, role: c.lists.roles[c.lists.roles.length - 1], type: c.lists.employmentTypes[0], site: c.lists.sites[0]?.id, client: '', mobile: '', nationality: '', active: true } }; renderModal(); },
    'emp-open': (el) => { const e = C.empById(data(), el.dataset.id); if (e) { ui.modal = { kind: 'emp', draft: C.clone(e) }; renderModal(); } },
    'emp-save': () => {
      const e = ui.modal.draft;
      if (!e.empNo || !(e.name.en || e.name.ar)) return toast(`⚠ ${T('f.empNo')} / ${T('f.name')}`, 'bad');
      if (data().employees.some((x) => x.empNo === e.empNo && x.id !== e.id)) return toast(`⚠ ${T('f.empNo')} duplicate`, 'bad');
      e.skills = C.normSkills(co(), e.skills);
      if (e.leaveDays === '' || e.leaveDays == null || !Number.isFinite(Number(e.leaveDays))) delete e.leaveDays; else e.leaveDays = Number(e.leaveDays);
      for (const k of ['salary', 'dayRate', 'fixedAllow']) if (e[k] === '' || e[k] == null || !Number.isFinite(Number(e[k]))) delete e[k]; else e[k] = Math.max(0, Number(e[k]));
      if (e.iban) e.iban = String(e.iban).replace(/\s+/g, '');
      if (act('emp/save', e).ok) { ui.modal = null; render(); }
    },
    'crew-tab': (el) => { ui.crew.tab = el.dataset.v; ui.crew.status = ''; render(); },
    'crew-goto': (el) => { ui.crew.tab = el.dataset.v; ui.crew.status = ''; location.hash = '#/m/crew'; render(); },
    'lv-new': (el) => { const c = co(); ui.modal = { kind: 'leave', isNew: true, backEmp: el.dataset.emp && ui.modal?.kind === 'emp' ? el.dataset.emp : null, draft: { id: C.uid('lv'), emp: el.dataset.emp || '', type: c.lists.leaveTypes?.[0]?.key || 'Annual', from: today(), to: today(), note: '', status: 'Approved' } }; renderModal(); },
    'lv-new-me': () => { const c = co(); ui.modal = { kind: 'leave', isNew: true, draft: { id: C.uid('lv'), emp: session.empId, type: c.lists.leaveTypes?.[0]?.key || 'Annual', from: C.D.add(today(), 1), to: C.D.add(today(), 1), note: '' } }; renderModal(); },
    'lv-open': (el) => { const l = (data().leaves || []).find((x) => x.id === el.dataset.id); if (l) { ui.modal = { kind: 'leave', backEmp: ui.modal?.kind === 'emp' ? l.emp : null, draft: C.clone(l) }; renderModal(); } },
    'lv-save': () => {
      const m = ui.modal, x = m.draft;
      if (!x.emp) return toast(`⚠ ${T('cc.person')}`, 'bad');
      if (!(C.D.valid(x.from) && C.D.valid(x.to) && x.from <= x.to)) return toast(`⚠ ${T('lv.badDates')}`, 'bad');
      const r = isMgmt() ? act('leave/save', { ...x, note: String(x.note || '') }) : act('leave/request', { id: x.id, emp: x.emp, type: x.type, from: x.from, to: x.to, note: String(x.note || '') });
      if (r.ok) { toast(isMgmt() ? T('ui.saved') : T('lv.sent')); crewBack(m); }
    },
    'lv-delete': () => { const m = ui.modal; if (confirm(`${T('ui.delete')}?`) && act('leave/delete', { id: m.draft.id, emp: m.draft.emp }).ok) crewBack(m); },
    'lv-decide': (el) => {
      const l = (data().leaves || []).find((x) => x.id === el.dataset.id); if (!l) return;
      const note = el.dataset.v === 'Approved' ? '' : (prompt(T('lv.decisionNote'), '') ?? null);
      if (note === null) return;
      if (act('leave/decide', { id: l.id, emp: l.emp, status: el.dataset.v, note }).ok) { toast(T(`lv.st.${el.dataset.v}`)); ui.modal?.kind === 'emp' ? renderModal() : render(); }
    },
    'cc-new': (el) => { ui.modal = { kind: 'ccert', isNew: true, backEmp: el.dataset.emp && ui.modal?.kind === 'emp' ? el.dataset.emp : null, draft: { id: C.uid('cc'), emp: el.dataset.emp || '', kind: '', number: '', issuer: '', issued: '', expires: '', files: [] } }; renderModal(); },
    'cc-open': (el) => { const x = (data().crewCerts || []).find((c) => c.id === el.dataset.id); if (x) { ui.modal = { kind: 'ccert', backEmp: ui.modal?.kind === 'emp' ? x.emp : null, draft: C.clone(x) }; renderModal(); } },
    'cc-save': async () => {
      const m = ui.modal, x = m.draft;
      if (!x.emp || !String(x.kind || '').trim()) return toast(`⚠ ${T('cc.person')} / ${T('cc.kind')}`, 'bad');
      if (x.expires && x.issued && x.expires < x.issued) return toast(`⚠ ${T('cc.expires')}`, 'bad');
      const files = await saveFiles($('#cc-files')?.files);
      if (act('ccert/save', { ...x, kind: String(x.kind).trim(), files: [...(x.files || []), ...files] }).ok) { toast(T('ui.saved')); crewBack(m); }
    },
    'cc-photo-ok': () => { const m = ui.modal; m.draft = { ...m.draft, submitted: { ...m.draft.submitted, checked: new Date().toISOString(), checkedBy: session?.name || session?.email || '' } }; render(); },
    'cc-delete': () => { const m = ui.modal; if (confirm(`${T('ui.delete')}?`) && act('ccert/delete', { id: m.draft.id, emp: m.draft.emp }).ok) crewBack(m); },
    'sk-add': () => { const e = ui.modal.draft; e.skills = [...(e.skills || []), { skill: '', level: '', note: '' }]; renderModal(); $('#modal-root .sk-row:last-of-type input')?.focus(); },
    'sk-del': (el) => { const e = ui.modal.draft; e.skills = (e.skills || []).filter((_, i) => i !== Number(el.dataset.i)); renderModal(); },
    // ERP stage 3: clients & CRM
    'cl-tab': (el) => { ui.cl.tab = el.dataset.v; render(); },
    'cl-goto': (el) => { ui.cl.tab = el.dataset.v || 'contracts'; location.hash = '#/m/clients'; render(); },
    'cl-pick': (el) => { ui.cl.client = el.dataset.v; ui.cl.tab = 'contracts'; render(); },
    'ct-new': () => { const c = co(); ui.modal = { kind: 'contract', isNew: true, draft: { id: C.uid('ctr'), client: ui.cl.client || c.lists.clients[0]?.code || '', code: '', name: '', status: 'Active', start: today(), end: '', value: undefined, currency: currency(), rates: [{ item: T('ct.u.job'), unit: 'job', size: '', price: 0 }], notes: '' } }; renderModal(); },
    'ct-open': (el) => { const k = (data().contracts || []).find((x) => x.id === el.dataset.id); if (k) { ui.modal = { kind: 'contract', isNew: false, draft: C.clone(k) }; renderModal(); } },
    'ct-rate-add': () => { const x = ui.modal.draft; x.rates = [...(x.rates || []), { item: '', unit: 'job', size: '', price: 0 }]; renderModal(); },
    'ct-rate-del': (el) => { const x = ui.modal.draft; x.rates = (x.rates || []).filter((_, i) => i !== Number(el.dataset.i)); renderModal(); },
    'ct-save': () => { const x = ui.modal.draft; x.rates = (x.rates || []).filter((r) => String(r.item || '').trim()).map((r) => ({ ...r, price: Number(r.price) || 0 })); if (act('contract/save', x).ok) { ui.modal = null; render(); } },
    'ct-delete': () => { if (confirm(`${T('ui.delete')} ${ui.modal.draft.code}?`) && act('contract/delete', { id: ui.modal.draft.id }).ok) { ui.modal = null; render(); } },
    'ctc-new': () => { ui.modal = { kind: 'contact', isNew: true, draft: { id: C.uid('ctc'), client: ui.cl.client || co().lists.clients[0]?.code || '', name: '', role: '', phone: '', email: '', notes: '' } }; renderModal(); },
    'ctc-open': (el) => { const k = (data().contacts || []).find((x) => x.id === el.dataset.id); if (k) { ui.modal = { kind: 'contact', isNew: false, draft: C.clone(k) }; renderModal(); } },
    'ctc-save': () => { if (act('contact/save', ui.modal.draft).ok) { ui.modal = null; render(); } },
    'ctc-delete': () => { if (confirm(`${T('ui.delete')}?`) && act('contact/delete', { id: ui.modal.draft.id }).ok) { ui.modal = null; render(); } },
    'act-new': () => { ui.modal = { kind: 'activity', isNew: true, draft: { id: C.uid('act'), client: ui.cl.client || co().lists.clients[0]?.code || '', kind: 'Call', date: today(), next: '', subject: '', note: '', done: false } }; renderModal(); },
    'act-open': (el) => { const k = (data().activities || []).find((x) => x.id === el.dataset.id); if (k) { ui.modal = { kind: 'activity', isNew: false, draft: C.clone(k) }; renderModal(); } },
    'act-save': () => { if (act('activity/save', ui.modal.draft).ok) { ui.modal = null; render(); } },
    'act-delete': () => { if (confirm(`${T('ui.delete')}?`) && act('activity/delete', { id: ui.modal.draft.id }).ok) { ui.modal = null; render(); } },
    // finance & invoices
    'fin-tab': (el) => { ui.fin.tab = el.dataset.v; render(); },
    'fin-goto': (el) => { ui.fin.tab = el.dataset.v || 'invoices'; location.hash = '#/m/finance'; render(); },
    'fin-invoice': () => {
      const d = data(), jobs = ui.fin.sel.map((id) => d.jobs.find((j) => j.id === id)).filter(Boolean);
      if (!jobs.length) return;
      if (new Set(jobs.map((j) => j.client)).size > 1) return toast(`⚠ ${T('fin.oneClient')}`, 'bad');
      ui.modal = { kind: 'invoice', isNew: true, draft: C.invoiceDraft(co(), d, jobs, today()) }; renderModal();
    },
    'fin-export': () => erpExportInvoices(),
    'inv-new': () => { const c = co(), f = C.finCfg(c), td = today(), cl = c.lists.clients[0]?.code || ''; ui.modal = { kind: 'invoice', isNew: true, draft: { id: C.uid('inv'), no: C.nextInvoiceNo(c, data(), td), client: cl, contract: '', date: td, due: C.D.add(td, f.paymentDays), currency: f.currency, taxRate: f.taxRate, jobs: [], lines: [{ desc: '', qty: 1, unit: 'lump', price: 0 }], payments: [], status: 'Draft', notes: '' } }; renderModal(); },
    'inv-open': (el) => { const k = (data().invoices || []).find((x) => x.id === el.dataset.id); if (k) { ui.modal = { kind: 'invoice', isNew: false, draft: C.clone(k) }; renderModal(); } },
    'inv-line-add': () => { const x = ui.modal.draft; x.lines = [...(x.lines || []), { desc: '', qty: 1, unit: 'job', price: 0 }]; renderModal(); },
    'inv-line-del': (el) => { const x = ui.modal.draft; x.lines = (x.lines || []).filter((_, i) => i !== Number(el.dataset.i)); renderModal(); },
    'inv-save': () => { const x = ui.modal.draft; if (act('invoice/save', { ...x, lines: (x.lines || []).map((l) => ({ ...l, qty: Number(l.qty) || 0, price: Number(l.price) || 0 })) }).ok) { toast(`✓ ${x.no}`); ui.modal = null; render(); } },
    'inv-issue': () => {
      const x = ui.modal.draft;
      if (!(x.lines || []).length || !(C.invoiceTotals(x).total > 0)) return toast(`⚠ ${T('inv.empty')}`, 'bad');
      if (!confirm(T('inv.issueConfirm', { no: x.no }))) return;
      if (act('invoice/save', { ...x, status: 'Issued', lines: x.lines.map((l) => ({ ...l, qty: Number(l.qty) || 0, price: Number(l.price) || 0 })) }).ok) { toast(`✓ ${x.no}`); ui.modal = { kind: 'invoice', isNew: false, draft: C.clone(data().invoices.find((i) => i.id === x.id)) }; render(); renderModal(); }
    },
    'inv-cancel': () => { const x = ui.modal.draft; if (confirm(T('inv.cancelConfirm', { no: x.no })) && act('invoice/save', { ...x, status: 'Cancelled' }).ok) { ui.modal = null; render(); } },
    'inv-delete': () => { if (confirm(`${T('ui.delete')} ${ui.modal.draft.no}?`) && act('invoice/delete', { id: ui.modal.draft.id }).ok) { ui.modal = null; render(); } },
    'inv-pay': () => {
      const x = ui.modal.draft, payment = { id: C.uid('pay'), date: $('#inv-pay-date')?.value || today(), amount: Number($('#inv-pay-amount')?.value) || 0, ref: $('#inv-pay-ref')?.value || '' };
      if (!(payment.amount > 0)) return toast(`⚠ ${T('inv.amount')}`, 'bad');
      if (act('invoice/pay', { id: x.id, payment }).ok) { toast(`✓ ${T('inv.paidOk')}`); ui.modal = { kind: 'invoice', isNew: false, draft: C.clone(data().invoices.find((i) => i.id === x.id)) }; render(); renderModal(); }
    },
    'inv-download': () => { const x = ui.modal.draft; download(`${slug()}_${String(x.no).replace(/[^\w.-]+/g, '_')}.html`, invoiceHtml(x), 'text/html'); },
    // payroll
    'pr-pick': (el) => { ui.pr.run = el.dataset.v; render(); },
    'pr-prepare': () => {
      const s = ui.pr, d = data();
      if (!s.from || !s.to || s.from > s.to) return toast(`⚠ ${T('pr.from')} / ${T('pr.to')}`, 'bad');
      if (C.runsOverlap(d, { id: '', from: s.from, to: s.to }).length) return toast(`⚠ ${T('pr.overlap')}`, 'bad');
      const run = { id: C.uid('pr'), from: s.from, to: s.to, label: s.from.slice(0, 7) === s.to.slice(0, 7) ? s.from.slice(0, 7) : `${s.from} → ${s.to}`, lines: C.payrollLines(co(), d, s.from, s.to) };
      if (!run.lines.length) return toast(`⚠ ${T('pr.noPeople')}`, 'bad');
      if (act('payroll/save', run).ok) { s.run = run.id; toast(`✓ ${T('pr.prepared', { n: run.lines.length })}`); render(); }
    },
    'pr-recalc': () => {
      const r = (data().payroll || []).find((x) => x.id === ui.pr.run) || (data().payroll || []).slice().sort((a, b) => String(b.from).localeCompare(String(a.from)))[0];
      if (!r) return;
      const old = Object.fromEntries(r.lines.map((l) => [l.emp, l]));
      const lines = C.payrollLines(co(), data(), r.from, r.to).map((l) => ({ ...l, overtime: old[l.emp]?.overtime || 0, other: old[l.emp]?.other || 0, note: old[l.emp]?.note || '' }));
      if (act('payroll/save', { ...r, lines }).ok) toast(`✓ ${T('pr.recalc')}`);
    },
    'pr-status': (el) => {
      const r = curRun(); if (!r) return;
      const status = el.dataset.v;
      if (status === 'Paid' && !confirm(T('pr.paidConfirm', { n: r.lines.length }))) return;
      if (act('payroll/status', { id: r.id, status, run: { ...C.clone(r), status } }).ok) render();
    },
    'pr-delete': () => { const r = curRun(); if (r && confirm(`${T('ui.delete')} ${r.label || r.from}?`) && act('payroll/delete', { id: r.id }).ok) { ui.pr.run = ''; render(); } },
    'pr-export': () => { const r = curRun(); if (r) erpExportPayroll(r, false); },
    'pr-bank': () => { const r = curRun(); if (r) erpExportPayroll(r, true); },
    'pr-slip': (el) => { const r = (data().payroll || []).find((x) => x.id === el.dataset.run), l = r?.lines.find((x) => x.emp === el.dataset.emp); if (l) download(`${slug()}_payslip_${empOf(l.emp)?.empNo || l.emp}_${r.from}.html`, payslipHtml(r, l), 'text/html'); },
    'imp-open': (el) => { ui.modal = { kind: 'imp', what: el.dataset.what, rows: null, map: null, name: '' }; renderModal(); },
    'imp-template': () => {
      if (ERP_IMPORTS[ui.modal.what]) { const spec = ERP_IMPORTS[ui.modal.what]; download(`${slug()}_${spec.file}_template.xlsx`, C.Xlsx.write([{ name: spec.file.slice(0, 28), rows: C.erpTemplate(ui.modal.what, lang()), freeze: { rows: 1, cols: 1 }, bold: [0] }, { name: 'Lists', rows: [[T('cr.client'), T('ct.unit')], ...Array.from({ length: Math.max(co().lists.clients.length, C.RATE_UNITS.length) }, (_, i) => [co().lists.clients[i]?.code || '', C.RATE_UNITS[i] || ''])], bold: [0] }]), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); return; }
      const what = ui.modal.what, people = what === 'people', rows = people ? C.peopleTemplate(lang()) : what === 'ccert' ? C.crewCertTemplate(lang()) : C.equipmentTemplate(lang());
      const sheets = [{ name: people ? 'People' : what === 'ccert' ? 'Certificates' : 'Equipment', rows, freeze: { rows: 1, cols: 1 }, bold: [0] }];
      if (what === 'ccert') sheets.push({ name: 'Lists', rows: [[T('cc.kind')], ...(co().lists.crewCertKinds || []).map((k) => [k])], bold: [0] });
      else if (people) sheets.push({ name: 'Lists', rows: [[T('sk.skill'), T('sk.level')], ...Array.from({ length: Math.max(C.skillList(co(), data()).length, 3) }, (_, i) => [C.skillList(co(), data())[i] || '', C.SKILL_LEVELS[i] ? lvText(C.SKILL_LEVELS[i]) : ''])], bold: [0] });
      else sheets.push({ name: 'Lists', rows: [[T('ws.status'), `${T('ei.certs')} · ${T('ws.kind')}`], ...Array.from({ length: Math.max(C.ASSET_STATUSES.length, C.CERT_KINDS.length) }, (_, i) => [C.ASSET_STATUSES[i] || '', C.CERT_KINDS[i] || ''])], bold: [0] });
      download(`${slug()}_${people ? 'people' : what === 'ccert' ? 'crew_certificates' : 'equipment'}_template.xlsx`, C.Xlsx.write(sheets), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    },
    'imp-apply': () => {
      const m = ui.modal, pv = m?.pv;
      if (!pv) return;
      let r;
      if (ERP_IMPORTS[m.what]) r = erpImportApply(m.what, pv);
      else if (m.what === 'people') {
        if (pv.newSkills.length && isAdmin()) { const c = co(); act('company/save', { ...c, lists: { ...c.lists, skills: [...(c.lists.skills || []), ...pv.newSkills] } }); }
        r = act('import/apply', { employees: [...pv.add, ...pv.update] });
      } else if (m.what === 'ccert') {
        if (pv.newKinds.length && isAdmin()) { const c = co(); act('company/save', { ...c, lists: { ...c.lists, crewCertKinds: [...(c.lists.crewCertKinds || []), ...pv.newKinds] } }); }
        r = act('ccert/import', { certs: [...pv.add, ...pv.update] });
      } else r = act('eq/import', { assets: [...pv.add, ...pv.update], certs: [...pv.certs.add, ...pv.certs.update] });
      if (r.ok) { ui.modal = null; toast(T('io.done', { n: r.n ?? 0 })); render(); }
    },
    'emp-delete': () => { if (confirm(`${T('ui.delete')} ${ui.modal.draft.empNo}?`) && act('emp/delete', { id: ui.modal.draft.id }).ok) { ui.modal = null; render(); } },
    // timesheet
    'ts-shift': (el) => { if ((ui.ts.type || co().lists.periods.default) === 'all') return; { const p = C.shiftPeriod(tsPeriod(), Number(el.dataset.dir), { weekStart: co().lists.periods.weekStart }); ui.ts.anchor = p.from; if ((ui.ts.type || co().lists.periods.default) === 'custom') { ui.ts.from = p.from; ui.ts.to = p.to; } ui.sel = null; render(); } },
    'ts-lock': () => { const p = tsPeriod(); act('lock/add', { from: p.from, to: p.to }); },
    'ts-unlock': () => { const p = tsPeriod(); for (const l of data().locks.filter((x) => x.from <= p.to && x.to >= p.from)) act('lock/remove', { from: l.from, to: l.to }); },
    'ed-code': (el) => { const dr = ui.editor.draft; dr.c = el.dataset.setCode; const e = C.empById(data(), ui.editor.emp); dr.b = dr.b.filter((b) => C.bonusEligible(co(), e, { ...dr, site: dr.site || e?.site }, b).ok); renderEditor(); },
    'ed-cty': (el) => { ui.editor.draft.cty = el.dataset.setCty; renderEditor(); },
    'ed-bonus': (el) => { const dr = ui.editor.draft, b = el.dataset.setBonus; dr.b = dr.b.includes(b) ? dr.b.filter((x) => x !== b) : [...dr.b, b]; renderEditor(); },
    'range-save': () => {
      const r = ui.rng;
      if (!r.emp) return toast(`⚠ ${T('f.name')}`, 'bad');
      try {
        const items = C.rangeItems(co(), { emp: r.emp, from: r.from || today(), to: r.to || r.from || today(), code: r.code || 'P', wbs: r.wbs, size: r.size, revenue: r.rev, note: r.note });
        const e = C.empById(data(), r.emp);
        items.forEach((it) => { it.entry = cleanEntry(co(), e, { ...it.entry, b: it.entry.b || [] }); });
        if (act('ts/bulk', { items }).ok) { toast(`✓ ${T('rng.saved', { n: items.length, code: r.code || 'P' })}`); ui.rng.rev = ''; render(); }
      } catch (err) { toast(`⚠ ${err.message}`, 'bad'); }
    },
    'dispatch-open': async () => {
      const c = co(), f = ui.dp;
      if (!f.wbs.trim() || !f.crew.length) return toast(`⚠ WBS / ${T('dp.crew')}`, 'bad');
      const iss = dpIssues();
      if (iss.length && !confirm(`${T('dp.issues')}:\n${iss.map((x) => `• ${crewIssueText(x, x.e)}`).join('\n')}\n\n${T('dp.confirm')}`)) return;
      const site = f.site || C.siteByWbs(c, f.wbs)?.id || '';
      const schedule = f.schedule || `${today()}T06:00`;
      const code = f.code || $('#dp-code')?.value || 'P';
      const job = { id: C.uid('job'), wbs: f.wbs.trim(), client: C.siteOf(c, site)?.client || '', contract: '', site, sizes: f.size ? [f.size] : [], status: 'In Progress', start: schedule.slice(0, 10), end: f.end && f.end >= schedule.slice(0, 10) ? f.end : '', schedule, jobCode: code,
        crew: f.crew.map((id) => ({ emp: id, role: C.empById(data(), id)?.position || '' })), equipment: [], notes: f.note, safety: '', thread: [] };
      if (!act('job/save', job).ok) return;
      const files = await saveFiles(f.files);
      if (f.note || files.length) act('job/thread', { jobId: job.id, msg: { id: C.uid('msg'), text: f.note || T('dp.attach'), files } });
      if (f.push) act('ts/bulk', { items: C.jobPushItems(c, job, data()) });
      ui.dp = { wbs: '', site: '', size: '', schedule: '', end: '', code: f.code, crew: [], push: true, note: '', files: null, skills: [] };
      toast(`✓ ${T('dp.opened', { wbs: job.wbs })}`); render();
    },
    'thread-send': async (el) => {
      const id = el.dataset.id, ta = document.querySelector(`textarea[data-thread="${CSS.escape(id)}"]`), fi = document.querySelector(`input[data-thread-files="${CSS.escape(id)}"]`);
      const text = ta?.value.trim() || '';
      const files = await saveFiles(fi?.files);
      if (!text && !files.length) return;
      act('job/thread', { jobId: id, msg: { id: C.uid('msg'), text: text || T('dp.attach'), files } });
      render();
    },
    'open-file': async (el) => {
      const f = await FilesDB.get(el.dataset.file).catch(() => null);
      if (!f) return toast('⚠ file is on another device', 'bad');
      const url = URL.createObjectURL(f.blob); window.open(url, '_blank', 'noopener'); setTimeout(() => URL.revokeObjectURL(url), 60000);
    },
    'dp-wa': (el) => {
      const j = data().jobs.find((x) => x.id === el.dataset.id), e = C.empById(data(), el.dataset.emp);
      if (!j || !e) return;
      const l = C.WA.link(e.mobile || '', crewBrief(j, e));
      window.open(l.missing ? `https://wa.me/?text=${encodeURIComponent(crewBrief(j, e))}` : l.url, '_blank', 'noopener');
    },
    'rv-shift': (el) => {
      const c = co(), e = ui.rv.emp && C.empById(data(), ui.rv.emp);
      const per = e ? C.periodForEmployee(c, e, ui.rv.anchor) : C.period(c.lists.periods.default || 'monthly', ui.rv.anchor);
      Object.assign(ui.rv, { anchor: Number(el.dataset.d) > 0 ? C.D.add(per.to, 1) : C.D.add(per.from, -1), dec: {}, sel: [] });
      render();
    },
    'rv-open': (el) => {
      Object.assign(ui.rv, { emp: el.dataset.emp, dec: {}, reasonKey: '', reason: '', reopen: '' });
      if (el.dataset.from) ui.rv.anchor = el.dataset.from;
      if (route().page !== 'approvals') location.hash = '#/m/approvals'; else render();
      window.scrollTo?.(0, 0);
    },
    'rv-back': () => { Object.assign(ui.rv, { emp: null, dec: {}, reasonKey: '', reason: '' }); render(); },
    'rv-goto': (el) => {
      const c = co(), v = el.dataset.v;
      Object.assign(ui.rv, { emp: null, sel: [], notSent: v === 'late', onlyDiff: v === 'diffs', anchor: v === 'late' ? C.D.add(C.period(c.lists.periods.default || 'monthly', today()).from, -1) : today() });
    },
    'rv-accept-matching': () => rvDecideAll((x) => (!x.office ? 'tech' : null)),
    'rv-accept-tech': () => rvDecideAll(() => 'tech'),
    'rv-keep-office': () => rvDecideAll(() => 'office'),
    'rv-approve': () => {
      const x = rvPerson();
      if (!x) return;
      const r = act('tper/decide', { id: C.tperId(x.e.id, x.per.from), emp: x.e.id, from: x.per.from, to: x.per.to, decision: 'approve', days: rvDays(x.cmp) });
      if (r.ok) { ui.rv.dec = {}; toast(`✓ ${T('rv.approved')}`); render(); }
    },
    'rv-return': () => {
      const x = rvPerson(), reason = rvReasonValue();
      if (!x) return;
      if (!reason) { toast(T('rv.needReason'), 'bad'); $('#rv-ret-key')?.focus(); return; }
      const r = act('tper/decide', { id: C.tperId(x.e.id, x.per.from), emp: x.e.id, from: x.per.from, to: x.per.to, decision: 'return', reason });
      if (r.ok) { Object.assign(ui.rv, { dec: {}, reasonKey: '', reason: '' }); toast(`↩ ${T('rv.returned')}`); render(); }
    },
    'rv-reopen': () => {
      const x = rvPerson(), reason = String(ui.rv.reopen || '').trim();
      if (!x) return;
      if (!reason) { toast(T('rv.needReason'), 'bad'); $('#rv-reopen-text')?.focus(); return; }
      if (!window.confirm(T('rv.confirmReopen'))) return;
      const r = act('tper/reopen', { id: C.tperId(x.e.id, x.per.from), emp: x.e.id, from: x.per.from, to: x.per.to, reason });
      if (r.ok) { ui.rv.reopen = ''; toast(`🔓 ${T('rv.reopened')}`); render(); }
    },
    'rv-bulk-approve': () => {
      const rows = rvRows().filter((x) => ui.rv.sel.includes(x.e.id) && C.canDecide(actor(), x.e) && !C.TPER_DONE.includes(x.st));
      if (!rows.length || !window.confirm(T('rv.confirmBulk', { n: rows.length }))) return;
      let n = 0;
      for (const x of rows) if (act('tper/decide', { id: C.tperId(x.e.id, x.per.from), emp: x.e.id, from: x.per.from, to: x.per.to, decision: 'approve', days: C.tperQuickDays(x.cmp) }).ok) n++;
      ui.rv.sel = [];
      if (n) toast(`✓ ${T('rv.approved')} (${n})`);
      render();
    },
    'rv-bulk-return': () => {
      const reason = rvReasonValue();
      if (!reason) { toast(T('rv.needReason'), 'bad'); $('#rv-bulk-key')?.focus(); return; }
      const rows = rvRows().filter((x) => ui.rv.sel.includes(x.e.id) && x.st === 'submitted' && C.canDecide(actor(), x.e));
      let n = 0;
      for (const x of rows) if (act('tper/decide', { id: C.tperId(x.e.id, x.per.from), emp: x.e.id, from: x.per.from, to: x.per.to, decision: 'return', reason }).ok) n++;
      Object.assign(ui.rv, { sel: [], reasonKey: '', reason: '' });
      if (n) toast(`↩ ${T('rv.returned')} (${n})`);
      render();
    },
    'fu-done': (el) => { const u = (data().jobUpdates || []).find((x) => x.id === el.dataset.id); if (u) act('jobu/save', { ...u, status: 'Done' }); },
    'hsr-review': (el) => act('hsr/save', { id: el.dataset.id, status: 'Reviewed' }),
    'hse-tab': (el) => { ui.hse.tab = el.dataset.v; render(); },
    'hsr-new': () => { const t = today(); ui.modal = { kind: 'hsr', isNew: true, draft: { id: C.uid('hsr'), type: 'observation', date: t, time: new Date().toTimeString().slice(0, 5), status: 'Open', actions: [], reportedBy: session?.name || '' } }; renderModal(); },
    'hsr-open': (el) => { const r = (data().hseReports || []).find((x) => x.id === el.dataset.id); if (!r) return; const x = C.clone(r); x.date = C.hsrDate(r); x.status = x.status || 'Open'; x.actions = x.actions || []; if (x.type === 'incident' && !x.injury) x.injury = ''; ui.modal = { kind: 'hsr', draft: x }; renderModal(); },
    'hsr-act-add': () => { const x = ui.modal?.draft; if (!x) return; (x.actions ??= []).push({ id: C.uid('hsa'), text: '', owner: '', due: '', done: false }); renderModal(); },
    'hsr-act-del': (el) => { const x = ui.modal?.draft; if (!x) return; x.actions.splice(Number(el.dataset.i), 1); renderModal(); },
    'hsr-save': () => {
      const m = ui.modal, x = m.draft, d = data();
      if (!C.D.valid(x.date)) return toast(`⚠ ${T('hsx.date')}`, 'bad');
      // an emptied field is sent as null (text) or '' (lists), so the saved report loses it too
      const clean = (v) => { const s2 = String(v ?? '').trim(); return s2 || null; };
      const job = x.jobId ? d.jobs.find((j) => j.id === x.jobId) : null;
      const p = { id: x.id, type: x.type, date: x.date, status: x.status || 'Open' };
      for (const k of ['time', 'location', 'reportedBy', 'title', 'description', 'immediate', 'rootCause', 'note']) p[k] = clean(x[k]);
      for (const k of ['severity', 'category', 'obs', 'injury']) p[k] = x[k] || '';
      if (!x.upd) p.emp = clean(x.emp);
      if (job) Object.assign(p, { jobId: job.id, wbs: job.wbs || null, site: job.site || null }); else Object.assign(p, { jobId: null, wbs: x.upd ? x.wbs || null : null, site: clean(x.site) });
      p.lostDays = x.type === 'incident' && x.lostDays !== undefined && x.lostDays !== '' && x.lostDays !== null ? Math.min(3650, Math.max(0, Math.round(Number(x.lostDays) || 0))) : null;
      p.ref = x.ref || (x.upd ? null : C.nextHseRef(d, x.date));
      p.actions = (x.actions || []).filter((a) => String(a.text || '').trim()).map((a) => ({ id: a.id, text: String(a.text).trim().slice(0, 300), owner: String(a.owner || '').trim().slice(0, 80), due: a.due || '', done: !!a.done }));
      if (act('hsr/save', p).ok) { toast(T('hsx.saved')); ui.modal = null; render(); }
    },
    'hsr-delete': () => { const m = ui.modal; if (confirm(`${T('hsx.del')}?`) && act('hsr/delete', { id: m.draft.id }).ok) { ui.modal = null; render(); } },
    'hse-xlsx': () => { const l = lang(), month = /^\d{4}-\d{2}$/.test(ui.hse.month) ? ui.hse.month : today().slice(0, 7); download(`${slug()}_HSE_${month}.xlsx`, C.Xlsx.write(C.hseWorkbook(co(), data(), month, l, today()).map((sh) => ({ ...sh, rtl: l === 'ar' }))), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); },
    'dp-toggle': (el) => { const j = data().jobs.find((x) => x.id === el.dataset.id); if (j) act('job/save', { ...j, status: isOpenJob(j) ? 'Completed' : 'In Progress', end: isOpenJob(j) ? today() : '' }); },
    'rig-add': () => { rigDraft().push({ id: C.uid('st'), code: '', name: { en: '', ar: '' }, kind: 'Rig', group: 'Rig', country: co().homeCountry || 'SA', client: '', wbs: '' }); render(); },
    'rigs-save': () => {
      const list = rigDraft().filter((r) => r.code.trim());
      if (new Set(list.map((r) => r.code.trim().toUpperCase())).size !== list.length) return toast('⚠ duplicate code', 'bad');
      const sites = list.map((r) => ({ ...r, code: r.code.trim(), name: { en: r.name.en || r.code, ar: r.name.ar || r.name.en || r.code }, wbs: String(r.wbs || '').trim() }));
      if (act('company/save', { ...co(), lists: { ...co().lists, sites } }).ok) { ui.rigDraft = null; ui.coDraft = null; toast(`✓ ${T('ui.saved')}`); render(); }
    },
    'an-code': (el) => { const all = C.symbolColumns(co()); const cur = ui.an.codes || [...(co().lists.combos || []).map((x) => x.symbol), C.statusSym(co(), 'P'), C.statusSym(co(), 'AL')].filter((x) => all.includes(x)); const k = el.dataset.code; ui.an.codes = cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k]; render(); },
    'an-all': () => { ui.an.codes = C.symbolColumns(co()); render(); },
    'an-none': () => { ui.an.codes = []; render(); },
    'cell-save': () => {
      const ed = ui.editor; if (!ed.draft.c) return toast(`⚠ ${T('f.code')}`, 'bad');
      const e = C.empById(data(), ed.emp);
      const r = act('ts/set', { emp: ed.emp, date: ed.date, entry: cleanEntry(co(), e, ed.draft) });
      if (r.ok) { const k = { emp: ed.emp, date: ed.date }; ui.editor = null; render(); flash(k); }
    },
    'cell-clear': () => { const ed = ui.editor; if (act('ts/set', { emp: ed.emp, date: ed.date, entry: null }).ok) { ui.editor = null; render(); } },
    'cell-cancel': () => { ui.editor = null; renderEditor(); },
    fill: (el) => {
      const code = el.dataset.code;
      const c = co();
      const items = ui.sel.cells.map((x) => { const e = C.empById(data(), x.emp); return { emp: x.emp, date: x.date, entry: code ? cleanEntry(c, e, { c: code, b: [], site: e?.site }) : null }; });
      if (act('ts/bulk', { items }).ok) { ui.sel = null; render(); }
    },
    // whatsapp
    'wa-send': () => {
      const text = $('#wa-text').value;
      const to = $('#wa-to')?.value.trim() || (isMgmt() ? data().settings.wa.crew[ui.wa.job] : st().prefs.waMgmt || data().settings.wa.mgmt);
      sendWa(to, text);
    },
    'wa-copy': () => copy($('#wa-text').value),
    'wa-reset': () => { if (isMgmt()) ui.wa.dirty = false; else ui.waT.dirty = false; render(); },
    'wa-save-number': () => { if (act('wa/save', { crew: { [ui.wa.job]: $('#wa-to').value.trim() } }).ok) toast(T('ui.saved')); },
    'wa-mgmt-save': () => { if (act('wa/save', { mgmt: $('#wa-mgmt').value.trim() }).ok) toast(T('ui.saved')); },
    'wa-tech-number': () => { act('prefs/set', { waMgmt: $('#wa-to').value.trim() }); toast(T('ui.saved')); },
    // check-in
    'ci-code': (el) => { const dr = ciDraft(), e = me(); dr.c = el.dataset.code; const def = C.codeDef(co(), dr.c); if (!def?.trackCountry) delete dr.cty; dr.b = dr.b.filter((b) => C.bonusEligible(co(), e, { ...dr, site: dr.site || e.site }, b).ok); render(); },
    'ci-cty': (el) => { ciDraft().cty = el.dataset.cty; render(); },
    'ci-bonus': (el) => { const dr = ciDraft(), b = el.dataset.bonus; dr.b = dr.b.includes(b) ? dr.b.filter((x) => x !== b) : [...dr.b, b]; render(); },
    'checkin-save': () => {
      const dr = ciDraft(), e = me();
      if (!dr.c) return;
      dr.note = $('#ci-note')?.value || '';
      const r = act('ts/set', { emp: e.id, date: ui.ci.date, entry: cleanEntry(co(), e, dr) });
      if (r.ok) { ui.ci.draft = null; ui.waT.dirty = false; toast(`✓ ${T('ci.saved')}`); navigator.vibrate?.(15); }
    },
    'hist-shift': (el) => { const p = histPeriod(); ui.hist.anchor = Number(el.dataset.dir) > 0 ? C.D.add(p.to, 1) : C.D.add(p.from, -1); render(); },
    // io
    'io-layout': (el) => { ui.io.layout = el.dataset.v; render(); },
    'import-preview': () => importPreview(),
    'alert-fill': (el) => { ui.rng = { ...ui.rng, emp: el.dataset.emp, from: el.dataset.from, to: el.dataset.to, wbs: '' }; ui.rngOpen = true; location.hash = '#/m/timesheet'; },
    'plan-dispatch': (el) => {
      const st = C.siteOf(co(), el.dataset.site);
      ui.dp = { ...ui.dp, site: el.dataset.site, skills: [...(data().fleet?.[el.dataset.site]?.skills || [])], wbs: C.wbsList(st?.wbs)[0] || '', size: el.dataset.size || '', schedule: `${el.dataset.date}T06:00`, crew: el.dataset.crew.split(',').filter(Boolean) };
      ui.dpWhy = ''; ui.wbsView = 'dispatch'; sess.setItem('ops:wbsView', 'dispatch'); location.hash = '#/m/wbs'; render(); toast(T('cp.applied'));
    },
    'dp-suggest': () => {
      const f = ui.dp, date = String(f.schedule || today()).slice(0, 10) || today();
      const r = C.suggestCrew(co(), data(), { site: f.site, date, size: f.size, n: Math.max(3, f.crew.length, (f.skills || []).length), skills: f.skills || [] });
      if (!r.picks.length) { ui.dpWhy = esc(T('cp.noReady')); return render(); }
      f.crew = r.picks;
      ui.dpWhy = `✨ ${r.rows.filter((x) => r.picks.includes(x.emp.id)).map((x) => `<b class="mono">${esc(x.emp.empNo)}</b> ${esc(reasonsText(x))}`).join(' — ')}`;
      render(); toast(T('cp.applied'));
    },
    'ed-suggest': (el) => {
      const dr = ui.editor.draft, p = C.parseCompanyCode(co(), el.dataset.code);
      if (p) { dr.c = p.c; dr.b = p.b; }
      dr.wbs = el.dataset.wbs; if (el.dataset.site) dr.site = el.dataset.site;
      renderEditor();
    },
    'rng-suggest': (el) => { ui.rng.wbs = el.dataset.wbs; ui.rng.code = el.dataset.code; render(); },
    'goto-ai': () => { location.hash = '#/m/settings'; setTimeout(() => $('#ai-settings')?.scrollIntoView({ block: 'start' }), 60); },
    'ai-report': () => aiCall(T('ai.reportQ')),
    'ai-ask': () => { const q = ($('#ai-q')?.value || ui.ai.q || '').trim(); if (!q) return toast(`⚠ ${T('ai.ask')}`, 'bad'); ui.ai.q = q; aiCall(q); },
    'ai-copy': async () => { await copy(ui.ai.answer); toast(T('rep.copied')); },
    'ai-wa': () => { const l = C.WA.link(data().settings.wa?.mgmt || '', ui.ai.answer); if (l.copyFirst) copy(ui.ai.answer); window.open(l.missing ? `https://wa.me/?text=${encodeURIComponent(ui.ai.answer)}` : l.url, '_blank', 'noopener'); },
    'ai-save': () => {
      if (!canEdit()) return toast(`⛔ ${T('ci.forbidden')}`, 'bad');
      const key = ($('#ai-key')?.value || '').trim();
      if (!/^sk-ant-[\w-]{10,}$/.test(key)) return toast(`⚠ ${T('ai.badKey')}`, 'bad');
      storage.setItem(AI_KEY, JSON.stringify({ key, model: ($('#ai-model')?.value || '').trim() || C.AI_MODEL, anon: !!$('#ai-anon')?.checked }));
      render(); toast(T('ai.saved'));
    },
    'ai-remove': () => { storage.removeItem(AI_KEY); ui.ai = { busy: false, q: '', answer: '', error: '' }; render(); toast(T('ai.removed')); },
    'ticket-read': () => ticketRead('text'),
    'ticket-ocr': () => ticketRead('ocr'),
    'tk-size': (el) => { const t = ui.ticket.draft, z = el.dataset.size; t.sizes = t.sizes.includes(z) ? t.sizes.filter((x) => x !== z) : [...t.sizes, z]; render(); },
    'ticket-save': async () => {
      const c = co(), t = ui.ticket.draft;
      if (!t) return;
      if (!t.wbs && !t.ticketNo) return toast('⚠ WBS', 'bad');
      const [fileMeta] = await saveFiles(ui.ticket.file ? [ui.ticket.file] : []);
      const r = C.ticketToJob(c, data(), t, { code: t.push ? t.code : '', fileMeta });
      if (!act('job/save', r.job).ok) return;
      act('job/thread', { jobId: r.job.id, msg: { id: C.uid('msg'), text: `🧾 ${T('tk.title')} ${t.ticketNo || ''} · ${t.date || ''}`.trim(), files: fileMeta ? [fileMeta] : [] } });
      if (r.items.length) act('ts/bulk', { items: r.items });
      ui.ticket = { file: null, busy: false, status: '', draft: null };
      toast(`✓ ${T('tk.saved', { wbs: r.job.wbs })}`); render();
    },
    noop: () => {},
    'fleet-edit': (el) => { const id = el.dataset.site; ui.modal = { kind: 'fleet', site: id, draft: C.clone(data().fleet?.[id] || {}) }; renderModal(); },
    'fleet-save': () => { const r = ui.modal.draft; const rec = Object.fromEntries(['area', 'activity', 'size', 'nextSize', 'started', 'target', 'note'].map((k) => [k, String(r[k] || '').trim()]).filter(([, v]) => v)); if ((r.skills || []).length) rec.skills = [...r.skills]; if (act('fleet/set', { site: ui.modal.site, rec }).ok) { ui.modal = null; toast(T('ui.saved')); render(); } },
    'fleet-clear': () => { if (act('fleet/set', { site: ui.modal.site, rec: null }).ok) { ui.modal = null; render(); } },
    'tbm-new': (el) => { const j = data().jobs.find((x) => x.id === el.dataset.id); if (!j) return; ui.modal = { kind: 'tbm', draft: { id: C.uid('tbm'), jobId: j.id, date: today(), template: '', topic: '', hazards: '', controls: '', notes: '', conductedBy: session?.name || '', attendees: (j.crew || []).map((x) => x.emp) } }; renderModal(); },
    'tbm-edit': (el) => { const j = data().jobs.find((x) => x.id === ui.modal.draft.jobId); const x = j?.tbm?.find((t) => t.id === el.dataset.tbm); if (x) { ui.modal.draft = { ...C.clone(x), jobId: j.id }; renderModal(); } },
    'tbm-save': () => { const { jobId, ...tbm } = ui.modal.draft; if (!tbm.topic.trim()) return toast(`⚠ ${T('tbm.topic')}`, 'bad'); if (act('job/tbm', { jobId, tbm }).ok) { ui.modal = null; toast(T('ui.saved')); render(); } },
    'tbm-print': (el) => { const dr = ui.modal.draft, j = data().jobs.find((x) => x.id === dr.jobId); if (!j) return; const x = el.dataset.tbm ? j.tbm.find((t) => t.id === el.dataset.tbm) : dr; tbmPrint(j, x); },
    'report-open': () => { ui.modal = { kind: 'report', draft: {} }; renderModal(); },
    'report-copy': async () => { await copy($('#report-text').value); toast(T('rep.copied')); },
    'report-print': () => printDoc(`${T('rep.title')} · ${today()}`, `<pre>${esc($('#report-text').value)}</pre>`),
    'report-wa': () => { const l = C.WA.link(data().settings.wa?.mgmt || '', $('#report-text').value); if (l.copyFirst) copy($('#report-text').value); window.open(l.missing ? `https://wa.me/?text=${encodeURIComponent($('#report-text').value)}` : l.url, '_blank', 'noopener'); },
    'fts-local': async () => {
      const fts = await readFtsLocal().catch(() => null);
      if (!fts || !C.isFts(fts) || (!fts.employees.length && !fts.entries.length)) { ui.io.preview = { ok: false, html: `<p class="badge warn">ℹ ${T('io.ftsNone')}</p>` }; return render(); }
      ftsPreview(fts, T('io.ftsLocal'));
    },
    'import-apply': () => {
      const pv = ui.io.preview;
      if (!pv?.ok) return;
      if (pv.snap) {
        if (!isAdmin()) return toast(T('ci.forbidden'), 'bad');
        try { store.replace(C.importSnapshot(st(), pv.snap, ui.io.mode)); toast(T('io.done', { n: pv.snap.data.employees.length })); } catch (e) { toast(`⛔ ${e.message}`, 'bad'); }
      } else {
        if (pv.company && !act('company/save', { ...pv.company, lists: { ...co().lists, sites: pv.company.lists.sites, clients: pv.company.lists.clients } }).ok) return;
        const r = act('import/apply', pv.out);
        if (r.ok) toast(T('io.done', { n: r.n }));
      }
      ui.io.preview = null; ui.io.file = null; render();
    },
    'sync-save': () => { act('settings/save', { sync: { enabled: $('#sync-enabled').value === 'true', target: $('#sync-target').value, url: $('#sync-url').value.trim(), token: $('#sync-token').value } }); toast(T('ui.saved')); },
    'sync-now': () => runSync(true),
    // settings
    'start-empty': () => {
      if (!isAdmin() || !confirm(T('reset.confirm'))) return;
      store.reset(C.emptyState(st().prefs));
      H.logout();
      toast(T('reset.done'));
    },
    'co-new': () => {
      const c = C.defaultCompany({ name: { en: 'New Company', ar: 'شركة جديدة' } });
      act('company/save', c); act('company/activate', { id: c.id }); ui.coDraft = null; location.hash = '#/m/settings';
    },
    'co-activate': (el) => { act('company/activate', { id: el.dataset.id }); ui.coDraft = null; },
    'co-delete': (el) => { if (confirm(`${T('ui.delete')}?`)) { act('company/delete', { id: el.dataset.id }); ui.coDraft = null; } },
    'co-discard': () => { ui.coDraft = null; render(); },
    'logo-url': () => {
      const url = $('#co-logo-url').value.trim();
      if (!url) return;
      const img = new Image();
      const t0 = setTimeout(() => { img.src = ''; fail(); }, 6000);
      const fail = () => { clearTimeout(t0); draft().logo = { kind: 'monogram', src: '' }; refreshLogoPreview(); toast('⚠ Logo URL could not be loaded — using monogram', 'bad'); };
      img.onload = async () => {
        clearTimeout(t0);
        draft().logo = { kind: 'url', src: url };
        try { const b = await (await fetch(url, { mode: 'cors' })).blob(); const du = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); }); if (du.length < 400000) draft().logo = { kind: 'upload', src: du }; } catch { /* CORS: keep URL */ }
        refreshLogoPreview();
      };
      img.onerror = fail;
      img.src = url;
    },
    'logo-svg': () => { const s = C.Brand.sanitizeSvg($('#co-logo-svg').value); if (!/^<svg/i.test(s.trim())) return toast('⚠ SVG', 'bad'); draft().logo = { kind: 'svg', src: s }; refreshLogoPreview(); },
    'logo-none': () => { draft().logo = { kind: 'monogram', src: '' }; refreshLogoPreview(); },
    'reset-colors': () => { const dr = draft(); dr.colors = { ...C.DEFAULT_COLORS }; $('#co-primary').value = dr.colors.primary; $('#co-accent').value = dr.colors.accent; updateContrast(); },
    'user-add': () => { const pin = C.newPin(); draft().users.push({ id: C.uid('u'), name: 'User', level: 'supervisor', dept: 'mgmt', pinHash: C.pinHash(pin), pinMust: true }); ui.pinOnce = { name: 'User', pin }; render(); },
    'user-pin': (el) => { const u = draft().users[Number(el.dataset.i)], pin = C.newPin(); Reflect.deleteProperty(u, 'pin'); u.pinHash = C.pinHash(pin); u.pinMust = true; ui.pinOnce = { name: u.name, pin }; render(); },
    'pin-once-ok': () => { ui.pinOnce = null; render(); },
    'acc-open': () => { ui.modal = { kind: 'accounts', sel: data().employees.filter((e) => e.active !== false && C.accountRoleOf(e) === 'office' && !hasAccount(e)).map((e) => e.id) }; if (Cloud.cfg() && !ui.cloud.members) Cloud.fn('ops-admin', { action: 'members', companyId: co().id }).then((r) => { ui.cloud.members = r.members; ui.cloud.pins = r.pins || []; if (ui.modal?.kind === 'accounts') ui.modal.sel = ui.modal.sel.filter((id) => !hasAccount(C.empById(data(), id))); renderModal(); }).catch((e) => toast(`⚠ ${e.message}`, 'bad')); renderModal(); },
    'acc-all': (el) => { const v = el.dataset.v, list = data().employees.filter((e) => e.active !== false && C.accountRoleOf(e) === 'office'); ui.modal.sel = v === 'none' ? [] : list.filter((e) => v === 'all' || !hasAccount(e)).map((e) => e.id); renderModal(); },
    'acc-create': () => { const ids = ui.modal.sel.slice(); if (ids.some((id) => hasAccount(C.empById(data(), id))) && !confirm(T('acc.confirmReset'))) return; createAccounts(ids); },
    'pin-reset': () => { const e = ui.modal.draft; if (C.hasPin(e) && !confirm(T('acc.confirmReset'))) return; createAccounts([e.id]); },
    'inv-csv': () => inviteCsv(),
    'inv-wa-next': () => { setTimeout(() => { if (ui.invite) { ui.invite.next++; render(); } }, 50); return 'pass'; },
    'inv-close': () => { if (!confirm(T('ivt.closeAsk'))) return; ui.invite = null; render(); },
    'np-save': () => {
      const a = $('#np-1').value, b = $('#np-2').value, x = ui.newPin;
      const c = C.clone(co()), u = c.users.find((y) => y.id === x.user);
      x.err = C.passWeak(a, C.empById(data(), u?.emp)?.empNo) ? 'pin.weak' : a !== b ? 'pin.mismatch' : '';
      if (x.err) return render();
      Reflect.deleteProperty(u, 'pin'); u.pinHash = C.pinHash(a); u.pinMust = false;
      store.dispatch({ type: 'company/save', payload: c });
      ui.newPin = null;
      setSession({ role: 'mgmt', level: u.level, name: u.name, userId: u.id, dept: C.deptOf(u), empId: u.emp || null });
      queueSync();
      ui.loginRole = null; location.hash = `#/m/${homePage()}`; render();
    },
    'user-del': (el) => { const dr = draft(); if (dr.users.filter((u) => u.level === 'admin').length <= 1 && dr.users[el.dataset.i].level === 'admin') return toast('⚠ admin', 'bad'); dr.users.splice(Number(el.dataset.i), 1); render(); },
    'allow-add': () => {
      const L0 = draft().lists; let n = 1;
      while (L0.bonusCodes.some((b) => b.code === `A${n}`)) n++;
      const mv = L0.bonusCodes.findIndex((b) => b.code === 'MOVE');
      L0.bonusCodes.splice(mv < 0 ? L0.bonusCodes.length : mv, 0, C.newAllowance(`A${n}`));
      render();
    },
    'allow-del': (el) => {
      const L0 = draft().lists, b = L0.bonusCodes[Number(el.dataset.i)];
      if (!b || b.code === 'MOVE' || !confirm(`${T('ui.delete')} ${b.symbol || b.code}?`)) return;
      L0.bonusCodes.splice(Number(el.dataset.i), 1);
      L0.combos = (L0.combos || []).filter((x) => !x.allowances.includes(b.code));
      render();
    },
    'combo-add': () => { draft().lists.combos.push({ status: 'P', allowances: [], symbol: '' }); render(); },
    'combo-del': (el) => { draft().lists.combos.splice(Number(el.dataset.i), 1); render(); },
    'save-company': () => {
      const problems = C.checkScheme(draft());
      if (problems.length) { render(); return toast(`⚠ ${problems.join(' · ')}`, 'bad'); }
      const dr = draft();
      if (!dr.name.en && !dr.name.ar) return toast(`⚠ ${T('set.nameEn')}`, 'bad');
      dr.colors = { primary: dr.colors.primary.toUpperCase(), accent: dr.colors.accent.toUpperCase() };
      if (act('company/save', C.clone(dr)).ok) { ui.coDraft = null; toast(`✓ ${T('ui.saved')}`); render(); }
    },
  };
  function updateContrast() { const w = $('[data-testid=contrast-warning]'); if (w) w.classList.toggle('hidden', C.Brand.check(draft().colors).ok); }
  function flash({ emp, date }) { const td = document.querySelector(`td[data-emp="${CSS.escape(emp)}"][data-date="${date}"]`); if (td) { td.classList.add('flash'); setTimeout(() => td.classList.remove('flash'), 400); } }

  document.addEventListener('click', (e) => {
    const exp = e.target.closest('[data-export]');
    if (exp) { const [w, f] = exp.dataset.export.split(':'); exportFile(w, f); return; }
    const wcell = e.target.closest('table.matrix td.wcell');
    if (wcell && canEdit()) { openEditor(wcell.dataset.wbsEmp, wcell.dataset.wbsDate, wcell, true); return; }
    const cell = e.target.closest('table.matrix td.cell');
    if (cell && canEdit() && ui.ts.brush !== 'edit' && !e.shiftKey) { ui.editor = null; brushApply(cell.dataset.emp, cell.dataset.date); return; }
    if (cell && canEdit()) {
      const k = { emp: cell.dataset.emp, date: cell.dataset.date };
      if (e.shiftKey && ui.sel?.anchor) {
        const emps = tsEmployees().map((x) => x.id), days = tsPeriod().days;
        const [r1, r2] = [emps.indexOf(ui.sel.anchor.emp), emps.indexOf(k.emp)].sort((a, b) => a - b);
        const [c1, c2] = [days.indexOf(ui.sel.anchor.date), days.indexOf(k.date)].sort((a, b) => a - b);
        const cells = [];
        for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) if (!C.isLocked(data(), days[c])) cells.push({ emp: emps[r], date: days[c] });
        ui.sel = { anchor: ui.sel.anchor, cells }; ui.editor = null; render(); return;
      }
      ui.sel = { anchor: k, cells: [k] };
      render();
      const fresh = document.querySelector(`td[data-emp="${CSS.escape(k.emp)}"][data-date="${k.date}"]`);
      openEditor(k.emp, k.date, fresh || cell);
      return;
    }
    const a = e.target.closest('[data-action]');
    if (a && H[a.dataset.action]) {
      if (a.tagName === 'A' && a.getAttribute('href')?.startsWith('#')) return;
      if (a.dataset.action === 'noop') return; // a cell inside a clickable row: its checkbox, select or tel:/mailto: link keeps its own default
      if (a.dataset.action !== 'modal-bg') e.preventDefault();
      H[a.dataset.action](a, e);
      return;
    }
    if (ui.editor && !e.target.closest('.cell-editor') && !e.target.closest('td.wcell')) { ui.editor = null; renderEditor(); }
  });
  document.addEventListener('submit', (e) => e.preventDefault());

  const setPath = (obj, path, v) => { const ks = path.split('.'); let o = obj; ks.slice(0, -1).forEach((k) => { o = o[k] ??= {}; }); o[ks[ks.length - 1]] = v; };
  function onField(e) {
    const el = e.target;
    const id = el.id;
    const v = el.type === 'checkbox' ? el.checked : el.value;
    const live = e.type === 'input';
    if (el.dataset.acc !== undefined && ui.modal?.kind === 'accounts') { const sel = new Set(ui.modal.sel); if (v) sel.add(el.dataset.acc); else sel.delete(el.dataset.acc); ui.modal.sel = [...sel]; if (!live) renderModal(); return; }
    if (el.dataset.prepCheck !== undefined && ui.modal?.kind === 'prep') { ui.modal.draft.checklist[Number(el.dataset.prepCheck)].done = !!v; return; }
    // modal draft binding
    if (el.dataset.m && ui.modal) { let val = el.dataset.num !== undefined ? (v === '' ? undefined : Number(v)) : el.dataset.bool !== undefined ? v === 'true' : v; setPath(ui.modal.draft, el.dataset.m, val); if (el.dataset.m === 'client' && !ERP_MODALS.has(ui.modal.kind)) { const cl = co().lists.clients.find((x) => x.code === v); ui.modal.draft.contract = cl?.contracts?.[0]?.code || ''; } if (el.dataset.rerender !== undefined && !live) renderModal(); return; }
    if (el.dataset.mLines && ui.modal) { ui.modal.draft[el.dataset.mLines] = v.split('\n').map((s) => s.trim()).filter(Boolean).map((name) => ({ name, done: false })); return; }
    if (el.dataset.crewRole !== undefined && ui.modal) { ui.modal.draft.crew[Number(el.dataset.crewRole)].role = v; return; }
    if (el.dataset.move && !live) { const j = data().jobs.find((x) => x.id === el.dataset.move); if (j) act('job/save', { ...j, status: v }); return; }
    // settings draft binding
    if (el.dataset.d) { setPath(draft(), el.dataset.d, el.dataset.num !== undefined ? Number(v) : el.dataset.d === 'homeCountry' || el.dataset.d === 'currency' ? v.toUpperCase() : v); return; }
    if (el.dataset.list && !live) { const dr = draft(); dr.lists[el.dataset.list] = el.dataset.list === 'clients' ? parseClients(v, dr.lists.clients) : el.dataset.list === 'sites' ? parseSites(v, dr.lists.sites) : v.split('\n').map((s) => s.trim()).filter(Boolean); return; }
    if (el.dataset.period && !live) { const dr = draft(); if (el.dataset.period === '__default') dr.lists.periods.default = v; else dr.lists.periods.byType[el.dataset.period] = v; return; }
    if (el.dataset.tbmAtt && ui.modal?.kind === 'tbm') { const a = ui.modal.draft.attendees, id2 = el.dataset.tbmAtt; ui.modal.draft.attendees = el.checked ? [...new Set([...a, id2])] : a.filter((x) => x !== id2); return; }
    if (el.dataset.crewStatus && !live) { act('crew/status', { emp: el.dataset.crewStatus, status: v }); render(); return; }
    if (el.dataset.tkCrew && ui.ticket.draft) { const a = ui.ticket.draft.crew, id2 = el.dataset.tkCrew; ui.ticket.draft.crew = el.checked ? [...new Set([...a, id2])] : a.filter((x) => x !== id2); return; }
    if (el.dataset.dpSkill) { const k = el.dataset.dpSkill; ui.dp.skills = el.checked ? [...new Set([...(ui.dp.skills || []), k])] : (ui.dp.skills || []).filter((x) => x !== k); return render(); }
    if (el.dataset.flSkill && ui.modal?.kind === 'fleet') { const k = el.dataset.flSkill, r = ui.modal.draft; r.skills = el.checked ? [...new Set([...(r.skills || []), k])] : (r.skills || []).filter((x) => x !== k); return; }
    if (el.dataset.finJob) { const id2 = el.dataset.finJob; ui.fin.sel = el.checked ? [...new Set([...ui.fin.sel, id2])] : ui.fin.sel.filter((x) => x !== id2); return render(); }
    if (el.dataset.actDone && !live) { const a = (data().activities || []).find((x) => x.id === el.dataset.actDone); if (a) act('activity/save', { ...a, done: !!el.checked }); return render(); }
    if (el.dataset.pl && !live) { const r = curRun(); if (!r || r.status !== 'Draft') return; const [i, k] = el.dataset.pl.split('.'); const lines = r.lines.map((l, n) => (n === Number(i) ? { ...l, [k]: Math.max(0, Number(v) || 0) } : l)); act('payroll/save', { ...r, lines }); return render(); }
    if (el.dataset.impmap && ui.modal?.kind === 'imp' && !live) { const m = ui.modal; m.map = { ...(m.map || {}) }; if (v === '') delete m.map[el.dataset.impmap]; else m.map[el.dataset.impmap] = Number(v); m.mapOpen = true; renderModal(); return; }
    if (el.dataset.dpCrew) { const id2 = el.dataset.dpCrew; ui.dp.crew = el.checked ? [...new Set([...ui.dp.crew, id2])] : ui.dp.crew.filter((x) => x !== id2); const box = $('[data-testid=dp-issues]'), html = dpIssuesHtml(); if (box) box.outerHTML = html || '<span hidden></span>'; else if (html) render(); return; }
    if (el.dataset.rigf) { const [i, k] = el.dataset.rigf.split(':'); const r = rigDraft()[Number(i)]; if (k === 'name.en' || k === 'name.ar') r.name[k.slice(5)] = v; else r[k] = k === 'country' ? v.toUpperCase() : v; return; }
    if (el.dataset.codesym !== undefined) { draft().lists.attendanceCodes[Number(el.dataset.codesym)].symbol = v.trim().toUpperCase(); return; }
    if (el.dataset.combof) {
      const [i, k, key] = el.dataset.combof.split(':'); const x = draft().lists.combos[Number(i)];
      if (k === 'symbol') x.symbol = v.trim().toUpperCase(); else if (k === 'status') x.status = v; else if (k === 'allow') x.allowances = el.checked ? [...new Set([...x.allowances, key])] : x.allowances.filter((a) => a !== key);
      return;
    }
    if (el.dataset.aliases !== undefined && !live) { draft().lists.aliases = Object.fromEntries(v.split('\n').map((l) => l.split('=').map((t) => t.trim().toUpperCase())).filter((p) => p[0] && p[1])); return; }
    if (el.dataset.codeflag) { const [i, k] = el.dataset.codeflag.split(':'); draft().lists.attendanceCodes[Number(i)][k] = el.checked; return; }
    if (el.dataset.bonusf) { const [i, k] = el.dataset.bonusf.split(':'); const b = draft().lists.bonusCodes[Number(i)]; if (['requires', 'roles', 'siteKinds'].includes(k)) b[k] = v.split(',').map((s) => s.trim()).filter(Boolean); else if (k === 'symbol') b.symbol = v.trim().toUpperCase(); else if (k === 'rate') b.rate = Number(v) || 0; else if (k === 'maxPerPeriod') b.maxPerPeriod = v === '' ? null : Number(v); else setPath(b, k, v); return; }
    if (el.dataset.jobmap) { if (!live && ui.io.jobRows) { ui.io.jobMap = { ...(ui.io.jobMap || {}), [el.dataset.jobmap]: v === '' ? -1 : Number(v) }; jobsPreview(); render(); } return; }
    if (el.dataset.userf) { const [i, k] = el.dataset.userf.split(':'); draft().users[Number(i)][k] = v; return; }
    if (el.dataset.check && !live) { const [jid, i] = el.dataset.check.split(':'); const checks = C.clone(st().prefs.checks || {}); (checks[jid] ??= {})[i] = el.checked; act('prefs/set', { checks }); return; }
    if (/^(cloud-(email|password|url|key)|sync-(url|anon)|inv-(email|password|role|emp))$/.test(id)) { ui.form[id] = v; return; }
    if (el.dataset.rvSel !== undefined) { const sel = new Set(ui.rv.sel); if (v) sel.add(el.dataset.rvSel); else sel.delete(el.dataset.rvSel); ui.rv.sel = [...sel]; if (!live) render(); return; }
    if (el.dataset.rvd !== undefined) { if (!live && v) { ui.rv.dec[el.dataset.rvd] = { ...(ui.rv.dec[el.dataset.rvd] || {}), src: v }; render(); } return; }
    if (el.dataset.nf) { ui.nf.f[el.dataset.nf] = v; if (!live || el.tagName === 'SELECT') render(); return; }
    if (el.dataset.nfDay !== undefined) { if (!live && /^\d{4}-\d{2}-\d{2}$/.test(v)) { ui.nf.day = v > today() ? today() : v; render(); nfLoad(ui.nf.day, { show: true }); } return; }
    if (el.dataset.nfRecv) { if (!live) { const off = new Set(nfPrefs().off); if (v) off.delete(el.dataset.nfRecv); else off.add(el.dataset.nfRecv); nfSetPrefs({ off: [...off] }); toast(T('nf.saved')); } return; }
    if (el.dataset.nfPref) { if (!live) { nfSetPrefs({ [el.dataset.nfPref]: !!v }); if (el.dataset.nfPref === 'sound' && v) nfBeep(false); toast(T('nf.saved')); } return; }
    if (el.dataset.rvc !== undefined) { ui.rv.dec[el.dataset.rvc] = { ...(ui.rv.dec[el.dataset.rvc] || {}), c: v }; return; }
    if (el.dataset.rvn !== undefined) { ui.rv.dec[el.dataset.rvn] = { ...(ui.rv.dec[el.dataset.rvn] || {}), note: v }; return; }
    switch (id) {
      case 'rv-anchor': if (live || !v) return; ui.rv.anchor = v; ui.rv.sel = []; ui.rv.dec = {}; return render();
      case 'rv-team': case 'rv-site': if (live) return; ui.rv[id.slice(3)] = v; ui.rv.sel = []; return render();
      case 'rv-diff': if (live) return; ui.rv.onlyDiff = !!v; return render();
      case 'rv-notsent': if (live) return; ui.rv.notSent = !!v; return render();
      case 'rv-all': if (live) return; ui.rv.sel = v ? rvRows().filter((x) => !rvRO() && C.canDecide(actor(), x.e) && !C.TPER_DONE.includes(x.st)).map((x) => x.e.id) : []; return render();
      case 'rv-bulk-key': case 'rv-ret-key': ui.rv.reasonKey = v; return;
      case 'rv-bulk-text': case 'rv-ret-text': ui.rv.reason = v; return;
      case 'rv-reopen-text': ui.rv.reopen = v; return;
      case 'co-primary': case 'co-accent': draft().colors[id === 'co-primary' ? 'primary' : 'accent'] = v.toUpperCase(); updateContrast(); return;
      case 'co-logo-file': if (!live && el.files[0]) readLogoFile(el.files[0]).then((lg) => { draft().logo = lg; refreshLogoPreview(); }).catch(() => toast('⚠ image', 'bad')); return;
      case 'dash-scope': ui.dash.scope = v; return render();
      case 'ts-search': ui.ts.q = v; ui.sel = null; return render();
      case 'ts-type': if (live) return; ui.ts.type = v; ui.sel = null; return render();
      case 'ts-anchor': if (live || !v) return; ui.ts.anchor = v; return render();
      case 'ts-from': case 'ts-to': if (live || !v) return; ui.ts[id === 'ts-from' ? 'from' : 'to'] = v; return render();
      case 'ts-role': case 'ts-etype': case 'ts-site': case 'ts-client': if (live) return; ui.ts[id.slice(3)] = v; return render();
      case 'wbs-client': case 'wbs-site': if (live) return; ui.wbsF[id.slice(4)] = v; return render();
      case 'pob-date': if (!live && v) { ui.pobDate = v; render(); } return;
      case 'people-q': ui.peopleQ = v; return render();
      case 'import-file': if (!live) { ui.io.file = el.files[0] || null; ui.io.preview = null; ui.io.jobRows = null; ui.io.jobMap = null; } return;
      case 'import-kind': if (!live) { ui.io.kind = v; ui.io.preview = null; ui.io.jobRows = null; ui.io.jobMap = null; render(); } return;
      case 'import-mode': ui.io.mode = v; return;
      case 'ticket-file': if (!live) { ui.ticket.file = el.files[0] || null; ui.ticket.draft = null; ui.ticket.status = ''; } return;
      case 'tk-no': if (ui.ticket.draft) ui.ticket.draft.ticketNo = v; return;
      case 'tk-date': case 'tk-wbs': case 'tk-site': case 'tk-client': case 'tk-code': if (ui.ticket.draft) { ui.ticket.draft[id.slice(3)] = v; if (id === 'tk-wbs' && !live) { const st = C.siteByWbs(co(), v); if (st) { ui.ticket.draft.site = st.id; render(); } } } return;
      case 'tk-joints': case 'tk-hours': case 'tk-amount': if (ui.ticket.draft) ui.ticket.draft[id.slice(3)] = v === '' ? '' : Number(v); return;
      case 'tk-push': if (ui.ticket.draft) ui.ticket.draft.push = el.checked; return;
      case 'ai-q': ui.ai.q = v; return;
      case 'ai-anon': if (aiOn() && !live && canEdit()) { storage.setItem(AI_KEY, JSON.stringify({ ...aiCfg(), anon: el.checked })); render(); } return;
      case 'tbm-template': if (!live && ui.modal?.kind === 'tbm') { const tp = (co().lists.tbmTemplates || []).find((x) => x.id === v); Object.assign(ui.modal.draft, { template: v }, tp ? { topic: L(tp.topic), hazards: L(tp.hazards), controls: L(tp.controls) } : {}); renderModal(); } return;
      case 'wb-year': ui.io.year = v; return;
      case 'sync-target': if (!live) { ui.syncTarget = v; render(); } return;
      case 'ci-date': if (!live) { ui.ci.date = v; ui.ci.draft = null; render(); } return;
      case 'ci-site': ciDraft().site = v; if (!live) render(); return;
      case 'ci-note': ciDraft().note = v; return;
      case 'ci-wbs': ciDraft().wbs = v; return;
      case 'eq-q': ui.eq.q = v; if (!live) render(); else { clearTimeout(ui.eqT); ui.eqT = setTimeout(render, 250); } return;
      case 'eq-status': ui.eq.status = v; render(); return;
      case 'ed-site': if (ui.editor) { ui.editor.draft.site = v; if (!live) renderEditor(); } return;
      case 'ed-note': if (ui.editor) ui.editor.draft.note = v; return;
      case 'ed-wbs': if (ui.editor) { ui.editor.draft.wbs = v; const st = C.siteByWbs(co(), v); if (st) { ui.editor.draft.site = st.id; const sel = $('#ed-site'); if (sel) sel.value = st.id; } } return;
      case 'ed-size': if (ui.editor) ui.editor.draft.size = v; return;
      case 'ed-rev': if (ui.editor) ui.editor.draft.revenue = v; return;
      case 'ts-brush': if (!live) { ui.ts.brush = v; ui.editor = null; render(); } return;
      case 'ts-jump': if (!live && v) jumpToDay(v); return;
      case 'jobs-ts': if (!live) { ui.io.jobTs = el.checked; jobsPreview(); render(); } return;
      case 'jobs-ts-code': if (!live) { ui.io.jobTsCode = v; jobsPreview(); render(); } return;
      case 'ts-brush-wbs': ui.ts.brushWbs = v; return;
      case 'rng-emp': case 'rng-from': case 'rng-to': case 'rng-code': case 'rng-wbs': case 'rng-size': case 'rng-rev': case 'rng-note': ui.rng[id.slice(4)] = v; if (!live && ['rng-emp', 'rng-from'].includes(id)) render(); return;
      case 'dp-wbs': ui.dp.wbs = v; { const st = C.siteByWbs(co(), v); if (st && !live) { ui.dp.site = st.id; render(); } } return;
      case 'dp-site': ui.dp.site = v; if (!live && !(ui.dp.skills || []).length && (data().fleet?.[v]?.skills || []).length) { ui.dp.skills = [...data().fleet[v].skills]; render(); } return;
      case 'dp-schedule': ui.dp.schedule = v; if (!live) render(); return; // crew leave / certificate warnings follow the date
      case 'dp-size': case 'dp-code': case 'dp-note': ui.dp[id.slice(3)] = v; return;
      case 'people-skill': ui.peopleSkill = v; return render();
      case 'crew-q': ui.crew.q = v; return render();
      case 'cl-q': ui.cl.q = v; return render();
      case 'cl-client': ui.cl.client = v; return render();
      case 'fin-q': ui.fin.q = v; return render();
      case 'fin-status': ui.fin.status = v; return render();
      case 'pr-from': ui.pr.from = v; return;
      case 'pr-to': ui.pr.to = v; return;
      case 'inv-pay-date': case 'inv-pay-amount': case 'inv-pay-ref': if (ui.modal?.kind === 'invoice') { ui.modal.pay = { ...(ui.modal.pay || {}), [id.slice(8)]: v }; } return;
      case 'crew-status': ui.crew.status = v; return render();
      case 'hse-q': ui.hse.q = v; return render();
      case 'hse-type': ui.hse.type = v; return render();
      case 'hse-status': ui.hse.status = v; return render();
      case 'hse-sev': ui.hse.sev = v; return render();
      case 'hse-month': if (!live && /^\d{4}-\d{2}$/.test(v)) { ui.hse.month = v; render(); } return;
      case 'crew-year': if (!live) { ui.crew.year = v; render(); } return;
      case 'dp-end': ui.dp.end = v; if (!live) render(); return;
      case 'set-leave-days': if (!live) draft().lists.leaveDays = Math.max(0, Number(v) || 0); return;
      case 'set-leave-types': if (!live) draft().lists.leaveTypes = parseLeaveTypes(v, draft().lists.leaveTypes); return;
      case 'imp-file': if (!live && ui.modal?.kind === 'imp') {
        const m = ui.modal, file = el.files[0];
        if (!file) return;
        fileSheets(file).then((sheets) => {
          const sh = sheets.find((x) => (x.rows || []).some((r) => r.some((c) => String(c ?? '').trim()))) || sheets[0];
          Object.assign(m, { name: file.name, error: '', map: null, rows: (sh?.rows || []).map((r) => r.map((x) => (x == null ? '' : String(x)))) });
          renderModal();
        }).catch((err) => { Object.assign(m, { error: err.message, rows: null }); renderModal(); });
      } return;
      case 'dp-push': ui.dp.push = el.checked; return;
      case 'dp-files': if (!live) ui.dp.files = el.files; return;
      case 'wa-text': if (isMgmt()) { ui.wa.text = v; ui.wa.dirty = true; } else { ui.waT.text = v; ui.waT.dirty = true; } return;
      case 'wa-job': case 'wa-template': case 'wa-date': case 'wa-alert': case 'wa-hours': case 'wa-reason': case 'wa-kind': case 'wa-details': {
        if (live && !['wa-alert', 'wa-hours', 'wa-reason', 'wa-details'].includes(id)) return;
        const tgt = isMgmt() ? ui.wa : ui.waT;
        tgt[id.slice(3)] = v; tgt.dirty = false;
        if (live) { tgt.text = isMgmt() ? waMgmtText() : waTechText(); const ta = $('#wa-text'); if (ta) ta.value = tgt.text; return; }
        return render();
      }
      default:
    }
  }
  document.addEventListener('input', onField);
  document.addEventListener('change', onField);

  // keyboard: matrix navigation & quick codes, Esc closes overlays
  const KEYS = { p: 'P', l: 'AL', s: 'SL', o: 'OFF', b: 'AB', u: 'UL' };
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { if (ui.editor) { ui.editor = null; renderEditor(); } else if (ui.modal) { ui.modal = null; renderModal(); } else if (ui.drawer) { ui.drawer = false; render(); } return; }
    if (route().page !== 'timesheet' || !ui.sel || ui.editor || !canEdit() || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '')) return;
    const emps = tsEmployees().map((x) => x.id), days = tsPeriod().days;
    const cur = ui.sel.cells[ui.sel.cells.length - 1];
    let r = emps.indexOf(cur.emp), c = days.indexOf(cur.date);
    const rtl = document.documentElement.dir === 'rtl';
    const mv = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, rtl ? 1 : -1], ArrowRight: [0, rtl ? -1 : 1] }[e.key];
    if (mv) { e.preventDefault(); r = Math.max(0, Math.min(emps.length - 1, r + mv[0])); c = Math.max(0, Math.min(days.length - 1, c + mv[1])); ui.sel = { anchor: { emp: emps[r], date: days[c] }, cells: [{ emp: emps[r], date: days[c] }] }; render(); document.querySelector(`td[data-emp="${CSS.escape(emps[r])}"][data-date="${days[c]}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); return; }
    if (e.key === 'Enter') { const td = document.querySelector(`td[data-emp="${CSS.escape(cur.emp)}"][data-date="${cur.date}"]`); if (td) openEditor(cur.emp, cur.date, td); return; }
    const code = KEYS[e.key.toLowerCase()];
    if (code || e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      const items = ui.sel.cells.map((x) => { const em = C.empById(data(), x.emp); return { emp: x.emp, date: x.date, entry: code ? cleanEntry(co(), em, { c: code, b: [], site: em?.site }) : null }; });
      act('ts/bulk', { items });
    }
  });
  window.addEventListener('resize', () => { if (ui.editor) { ui.editor = null; renderEditor(); } });

  // ---------------------------------------------------------------- cloud flows
  const sessionFor = (m, user) => (m.role === 'tech' ? { role: 'tech', empId: m.emp_id, cloud: true, email: user.email } : { role: 'mgmt', level: m.role, dept: C.deptOf(m), name: m.display_name || user.email, empId: m.emp_id || null, cloud: true, email: user.email });
  async function enterCompany(m, user) {
    if (!store.get().companies[m.company_id]) store.dispatch({ type: 'company/save', payload: C.defaultCompany({ id: m.company_id, name: m.company_name || { en: m.company_id, ar: m.company_id } }) });
    store.dispatch({ type: 'company/activate', payload: { id: m.company_id } });
    if (data().cloudUser !== user.id) store.dispatch({ type: 'sync/reset', payload: { cloudUser: user.id } });
    store.dispatch({ type: 'settings/save', payload: { sync: { enabled: true, target: 'supabase', url: Cloud.cfg().url, token: '' } } });
    const r = await sync.flush({ force: true, online: navigator.onLine });
    if (!r.ok && data().syncCursor === null) throw new Error(r.error || r.reason);
    if (m.role === 'tech' && !C.empById(data(), m.emp_id)) throw new Error(T('cloud.empMissing', { id: m.emp_id }));
    ui.cloud = { memberships: null, busy: false, members: null, membersLoading: false, error: '' };
    delete ui.form['cloud-password'];
    setSession(sessionFor(m, user));
    if (m.role === 'tech') keepSession(session); // a technician's phone stays signed in (the server account is kept on it anyway)
    location.hash = m.role === 'tech' ? '#/t/home' : `#/m/${homePage()}`;
    render();
  }
  /** Office staff on a cloud company: employee number + own password (needs the company link on this device). */
  async function cloudOfficeLogin(no, password) {
    const cl = Cloud.cfg();
    if (!cl.pinJoin) { ui.cloud.error = T('cloud.needLink'); return render(); }
    ui.cloud.busy = true; ui.cloud.error = ''; render();
    try {
      const r = await Cloud.pub('ops-admin', { action: 'pin-login', companyId: cl.pinCo, join: cl.pinJoin, empNo: C.normNo(no), password });
      delete ui.form['cloud-password'];
      if (r.status === 423) throw new Error(T('cloud.locked'));
      if (r.status === 401) throw new Error(`${T('role.badpin')} · ${T('cloud.left', { n: r.body.left })}`);
      if (r.status === 404) throw new Error(T('role.badpin'));
      if (r.status === 403) throw new Error(r.body.error === 'use-number' ? T('cloud.useNumber') : r.body.error === 'bad-join' ? T('cloud.needLink') : T('cloud.noAccess'));
      if (r.status !== 200) throw new Error(r.body.error || `HTTP ${r.status}`);
      Cloud.saveAuth(r.body.session);
      if (r.body.mustChange) { ui.cloud.np = { m: r.body.membership, user: r.body.session.user, empNo: C.normNo(no), err: '' }; ui.cloud.busy = false; render(); setTimeout(() => $('#np-1')?.focus(), 0); return; }
      await enterCompany(r.body.membership, r.body.session.user);
    } catch (e) { ui.cloud.error = e instanceof TypeError ? F('login.offline') : e.message; }
    ui.cloud.busy = false; render();
  }
  async function cloudLogin(getUser, chosen) {
    ui.cloud.busy = true; ui.cloud.error = ''; render();
    try {
      const user = await getUser();
      const m = chosen || await (async () => {
        const me = await Cloud.fn('ops-admin', { action: 'me' });
        if (!me.memberships.length) throw new Error(T('cloud.noAccess'));
        if (me.memberships.length > 1) { ui.cloud.memberships = me.memberships; return null; }
        return me.memberships[0];
      })();
      if (m) await enterCompany(m, user);
    } catch (e) { ui.cloud.error = e.message === 'signed-out' ? T('cloud.reauth') : e.message; }
    ui.cloud.busy = false; render();
  }
  async function cloudSetup(signup) {
    const f = ui.form;
    const url = String(f['sync-url'] ?? $('#sync-url').value).trim().replace(/\/+$/, ''), anonKey = String(f['sync-anon'] ?? $('#sync-anon').value).trim();
    const email = String(f['cloud-email'] || '').trim(), password = String(f['cloud-password'] || '');
    if (!/^https:\/\/|^http:\/\/(localhost|127\.0\.0\.1)/.test(url) || !anonKey || !email || !password) return toast(`⚠ ${T('cloud.url')} · ${T('cloud.anon')} · ${T('cloud.email')} · ${T('cloud.password')}`, 'bad');
    Cloud.pending = { url, anonKey };
    const name = session.name;
    try {
      const user = signup ? await Cloud.signUp(email, password) : await Cloud.signIn(email, password);
      const c = co();
      const b = await Cloud.fn('ops-admin', { action: 'bootstrap', company: { id: c.id, name: c.name, settings: { techWindowDays: c.techWindowDays } }, displayName: name });
      store.dispatch({ type: 'settings/save', payload: { sync: { enabled: true, target: 'supabase', url, token: '' } } });
      if (!b.existing) {
        const up = await Cloud.fn('ops-sync', { kind: 'snapshot', companyId: c.id, deviceId, snapshot: C.snapshot(st(), c.id, { by: email }) });
        store.dispatch({ type: 'sync/reset', payload: { cloudUser: user.id, cursor: up.seq } });
      } else { store.dispatch({ type: 'sync/reset', payload: { cloudUser: user.id } }); await sync.flush({ force: true, online: navigator.onLine }); }
      setSession({ role: 'mgmt', level: 'admin', name, cloud: true, email: user.email });
      Cloud.pending = null;
      delete ui.form['cloud-password'];
      store.dispatch({ type: 'prefs/set', payload: { cloud: { url, anonKey } } });
      ui.syncTarget = 'supabase'; ui.syncMsg = T('cloud.connected');
      toast(`☁ ${T('cloud.connected')}`);
      render();
    } catch (e) { Cloud.pending = null; Cloud.signOut(); toast(`⚠ ${e.message}`, 'bad'); }
  }

  // technician app (ops/src/field.js, inlined by ops/build.mjs)
/*@FIELD*/

  // ---------------------------------------------------------------- sync loop
  async function runSync(force = false) {
    const s = data().settings.sync;
    if (!s.enabled || !s.url) { if (force) toast(T('sync.local')); return; }
    const r = await sync.flush({ force, online: navigator.onLine });
    if (r.reason === 'auth') { ui.syncMsg = T('cloud.reauth'); if (force) toast(T('cloud.reauth'), 'bad'); render(); return; }
    if (r.ok) liveRooms(r.rooms);
    if (r.ok && isMgmt()) nfLoad(today());
    if (r.ok && r.rejected?.length) toast(`⚠ ${T('cloud.rejected', { n: r.rejected.length })}`, 'bad');
    if (r.ok && session?.cloud && r.role) {
      const want = r.role === 'tech' ? 'tech' : 'mgmt';
      if (want !== session.role || (want === 'mgmt' && r.role !== session.level)) { setSession(null); toast(T('cloud.reauth'), 'bad'); }
      else if (want === 'mgmt' && r.dept && r.dept !== C.deptOf(session)) setSession({ ...session, dept: r.dept }); // department changed by an admin
    }
    ui.syncMsg = r.ok ? `${T('sync.ok')} · ↑${r.sent} ↓${r.received}${r.conflicts?.length ? ` · ⚠ ${r.conflicts.length}` : ''}` : r.reason === 'offline' ? T('sync.offline') : r.reason === 'error' ? T('sync.fail', { s: Math.round((r.retryInMs || 0) / 1000) }) : ui.syncMsg;
    if (force) toast(ui.syncMsg || r.reason, r.ok ? '' : 'bad');
    render();
  }
  let syncTimer = null;
  function queueSync() { clearTimeout(syncTimer); syncTimer = setTimeout(() => runSync(false), Live.status === 'live' ? 200 : 1500); } // quick send while live, so others see it within a second
  setInterval(() => runSync(false), 30000);
  window.addEventListener('online', () => runSync(true));

  // ---------------------------------------------------------------- live updates (PART A): signal → pull, presence, feed, follow-me, conflicts
  // The channel carries signals only. After a signal this device pulls through ops-sync (cloud) or its own storage
  // (local tabs), so it never shows anything its user may not read. Polling stays on as the fallback.
  const MODAL_MODULE = { job: 'jobs', emp: 'employees', asset: 'assets', cert: 'certs', maint: 'maint', prep: 'preps', leave: 'leaves', ccert: 'crewCerts', contract: 'contracts', contact: 'contacts', activity: 'activities', invoice: 'invoices' };
  const MODAL_OPEN = { job: 'job-open', emp: 'emp-open', asset: 'eq-open', cert: 'cert-open', maint: 'maint-open', prep: 'prep-open', leave: 'lv-open', ccert: 'cc-open', contract: 'ct-open', contact: 'ctc-open', activity: 'act-open', invoice: 'inv-open' };
  const FOLLOW_KEYS = ['ts', 'wbsF', 'wbsView', 'eq', 'crew', 'cl', 'fin', 'peopleQ', 'peopleSkill', 'pobDate', 'tm'];
  /** The record the open editor shows, as { module, id } (for conflict warnings and the "editing" presence hint). */
  function editingRef() {
    if (ui.modal && MODAL_MODULE[ui.modal.kind] && ui.modal.draft?.id && !ui.modal.isNew) return { module: MODAL_MODULE[ui.modal.kind], id: ui.modal.draft.id };
    if (ui.modal?.kind === 'fleet' && ui.modal.site) return { module: 'fleet', id: ui.modal.site };
    if (ui.editor?.emp) return { module: 'ts', id: `${ui.editor.emp}:${ui.editor.date}` };
    return null;
  }
  const sameRef = (a, b) => !!a && !!b && a.module === b.module && a.id === b.id;
  function liveCloud() { return !!(session?.cloud && Cloud.cfg() && data().settings.sync.enabled); }
  function liveStart() {
    const want = !session ? 'none' : liveCloud() ? 'cloud' : isMgmt() ? 'local' : 'none';
    if (Live.mode === want && Live.h) {
      if (want === 'cloud' && !Live.rooms) { const rr = sync.status().last?.rooms; if (rr) liveRooms(rr); else if (!Live.askT) Live.askT = setTimeout(() => { Live.askT = null; runSync(false); }, 100); }
      return;
    }
    liveStop();
    Live.mode = want;
    const cb = { presenceKey: Live.key, onSignal: (sigs) => liveSignals(sigs), onPresence: (p) => { Live.people = p; liveRefresh(); }, onEvent: liveEvent, onStatus: (s) => { Live.status = s; liveRefresh(); } };
    if (want === 'cloud') {
      const c = Cloud.cfg();
      Live.h = C.createLive({ url: c.url, apiKey: c.anonKey, token: () => Cloud.token(), ...cb });
      Live.rooms = Live.rooms || sync.status().last?.rooms || null;
      if (Live.rooms?.length) Live.h.setRooms(Live.rooms); else setTimeout(() => runSync(false), 100);
    } else if (want === 'local') {
      try { Live.h = C.createLocalLive(cb); } catch { Live.h = null; }
    }
    liveTrack(true);
  }
  function liveStop() { try { Live.h?.close(); } catch { /* ignore */ } Live.h = null; Live.rooms = null; Live.mode = 'none'; Live.people = []; Live.status = 'off'; Live.following = null; Live.sharing = false; }
  /** Rooms come from the server's sync reply (it knows the member's role and department). */
  function liveRooms(rooms) { if (!rooms) return; Live.rooms = rooms; if (Live.mode === 'cloud') Live.h?.setRooms(rooms); }
  function liveMeta() {
    if (!isMgmt()) return null;
    const ed = editingRef();
    return { name: String(session.name || session.email || '').slice(0, 60), role: level(), dept: dept(), page: route().page, edit: ed ? `${ed.module}:${ed.id}` : '', share: Live.sharing, at: new Date().toISOString() };
  }
  function liveTrack(force = false) {
    if (!Live.h) return;
    const m = liveMeta();
    if (!m) return;
    const k = JSON.stringify({ ...m, at: '' });
    if (!force && k === Live.lastMeta) return;
    Live.lastMeta = k;
    Live.h.track(m);
  }
  /** Signals from the server (cloud) or another tab (local): pull, then compare to find important events. */
  function liveSignals(sigs) {
    const al = sigs.filter((s) => s?.module === 'alerts');
    if (al.length) { const days = new Set(al.map((s) => s.day || today())); for (const dd of days) if (dd === today() || dd === ui.nf.day) nfLoad(dd); }
    const mine = sigs.filter((s) => s && s.module !== 'alerts' && s.dev !== deviceId);
    if (!mine.length) return;
    for (const s of mine) Live.pending.push({ sig: s, before: C.liveRecord(data(), s) });
    clearTimeout(Live.pullT);
    Live.pullT = setTimeout(livePull, 60);
  }
  async function livePull() {
    const batch = Live.pending.splice(0);
    if (!batch.length) return;
    if (Live.mode === 'cloud') { const r = await sync.flush({ force: true, online: navigator.onLine }); if (r.ok) liveRooms(r.rooms); }
    liveDigest(batch);
    render();
  }
  function liveDigest(batch) {
    const td = today();
    const ed = editingRef();
    for (const { sig, before } of batch) {
      const after = C.liveRecord(data(), sig);
      const ev = C.liveEvent(sig, before, after, td);
      Live.feed.unshift({ sig, ev, area: C.liveArea(sig) });
      if (ev && !isMgmt()) { if (ev.kind === 'tperd') toast(F(`per.toast.${ev.status}`), ['approved', 'partial'].includes(ev.status) ? '' : 'bad'); else if (ev.kind === 'leave' && ['Approved', 'Rejected'].includes(ev.status)) toast(F(`alert.leave.${ev.status}`), ev.status === 'Approved' ? '' : 'bad'); else if (ev.kind === 'cert') toast(F(ev.state === 'expired' ? 'alert.cert.expired' : 'alert.cert.soon', { kind: after?.kind || '', date: after?.expires || '' }), 'bad'); }
      else if (ev && liveShows({ sig, ev, area: C.liveArea(sig) }, 'important')) toast(T(`live.ev.${ev.kind}`, { ref: ev.ref || '', by: sig.by || '', status: ev.status ? T(ev.kind === 'tperd' ? `rv.st.${ev.status}` : `lv.st.${ev.status}`) : '' }), ev.kind === 'hse' ? 'bad' : '');
      if (ed && sameRef(ed, sig)) Live.conflict = { ...sig };
    }
    Live.feed.length = Math.min(Live.feed.length, 100);
  }
  /** Feed filter: everything I may see, my department, or the important events only. */
  function liveShows(f, filter = Live.filter) {
    if (filter === 'important') return !!f.ev;
    if (filter === 'mine') return dept() === 'mgmt' || f.area === dept();
    if (filter === 'all') return true;
    return f.area === filter;
  }
  function liveEvent(e) {
    if (e.event === 'follow-hello' && Live.sharing) { Live.lastShare = ''; liveShare(); return; }
    if (e.event === 'follow' && Live.following && e.payload?.key === Live.following.key) liveApplyFollow(e.payload);
    else if (e.event === 'follow-end' && Live.following && e.payload?.key === Live.following.key) { toast(T('live.ended', { name: Live.following.name })); Live.following = null; render(); }
  }
  // follow-me: the leader shares page, filters and the open record (ids only); followers mirror it until they stop
  function liveFollowState() {
    const f = {};
    for (const k of FOLLOW_KEYS) f[k] = C.clone(ui[k]);
    const sel = ui.modal && MODAL_OPEN[ui.modal.kind] && !ui.modal.isNew && ui.modal.draft?.id ? { kind: ui.modal.kind, id: ui.modal.draft.id } : null;
    return { key: Live.key, name: String(session?.name || ''), hash: location.hash, f, sel };
  }
  function liveShare() {
    if (!Live.sharing || !Live.h) return;
    const s = liveFollowState(), k = JSON.stringify(s);
    if (k === Live.lastShare) return;
    Live.lastShare = k;
    Live.h.broadcast('follow', s);
  }
  function liveApplyFollow(p) {
    if (!p || typeof p !== 'object') return;
    Live.applying = true;
    try {
      for (const k of FOLLOW_KEYS) if (p.f && k in p.f && p.f[k] != null && typeof p.f[k] === typeof ui[k]) ui[k] = p.f[k];
      if (typeof p.hash === 'string' && /^#\/m\/[\w-]+$/.test(p.hash) && location.hash !== p.hash) { history.replaceState(null, '', p.hash); ui.editor = null; ui.sel = null; }
      const curSel = ui.modal && !ui.modal.isNew ? `${ui.modal.kind}:${ui.modal.draft?.id}` : '';
      const want = p.sel && MODAL_OPEN[p.sel.kind] ? `${p.sel.kind}:${p.sel.id}` : '';
      if (want !== curSel) { ui.modal = null; if (want) H[MODAL_OPEN[p.sel.kind]]?.({ dataset: { id: String(p.sel.id) } }); }
      render();
    } finally { Live.applying = false; }
  }
  function liveRefresh() { clearTimeout(Live.refreshT); Live.refreshT = setTimeout(() => { if (!rendering) render(); }, 30); }
  // views
  function liveStatusText() {
    if (!navigator.onLine) return T('live.st.offline', { n: data().outbox.length });
    return T(`live.st.${Live.status in { live: 1, connecting: 1, down: 1 } ? Live.status : 'off'}`);
  }
  function liveButton() {
    if (!isMgmt()) return '';
    const others = Live.people.filter((p) => p.key !== Live.key).length;
    const dot = !navigator.onLine ? 'off' : Live.status === 'live' ? 'on' : Live.status === 'off' ? '' : 'wait';
    return `<button class="btn ghost live-btn" data-action="live-panel" data-testid="live-btn" aria-expanded="${Live.open}" aria-label="${esc(T('live.btn'))} · ${esc(liveStatusText())}" title="${esc(liveStatusText())}"><span class="live-dot ${dot}" aria-hidden="true"></span>👥 <span data-testid="live-count">${others}</span></button>`;
  }
  function livePanel() {
    if (!isMgmt() || !Live.open) return '';
    const people = Live.people.slice().sort((a, b) => (a.key === Live.key ? -1 : b.key === Live.key ? 1 : String(a.name).localeCompare(String(b.name))));
    const others = people.filter((p) => p.key !== Live.key);
    const row = (p) => `<li class="live-person" data-testid="live-person"><span class="live-dot on" aria-hidden="true"></span><span class="grow"><b>${esc(p.name || '—')}</b>${p.key === Live.key ? ` <span class="muted">(${T('live.you')})</span>` : ''}<span class="small muted"> · ${esc(p.dept && p.dept !== 'mgmt' ? T(`dept.${p.dept}`) : T('role.mgmt'))} · ${esc(T(`nav.${p.page}`))}</span>${p.share ? ` <span class="badge info">${T('live.sharingBadge')}</span>` : ''}</span>
      ${p.key !== Live.key && p.share ? (Live.following?.key === p.key ? `<button class="btn sm" data-action="live-unfollow">${T('live.stop')}</button>` : `<button class="btn sm primary" data-action="live-follow" data-key="${esc(p.key)}" data-name="${esc(p.name || '')}" data-testid="live-follow">👁 ${T('live.follow')}</button>`) : ''}</li>`;
    const feed = Live.feed.filter((f) => liveShows(f)).slice(0, 40);
    const verb = (a) => (/\/(save|set|bulk|status|request|decide|pay|thread|tbm|add)$/.test(a) ? T('live.saved') : /\/(delete|remove)$/.test(a) ? T('live.deleted') : T('live.changed'));
    const fl = (f) => `<li class="live-feed-item ${f.ev ? 'important' : ''}" data-testid="live-feed-item"><div>${f.ev ? `<b>${esc(T(`live.ev.${f.ev.kind}`, { ref: f.ev.ref || '', by: f.sig.by || '', status: f.ev.status ? T(`lv.st.${f.ev.status}`) : '' }))}</b>` : `<b>${esc(f.sig.by || '—')}</b> ${esc(verb(f.sig.action))} ${esc(T(`live.mod.${f.sig.module}`))}`}</div><div class="micro muted">${esc(String(f.sig.at || '').replace('T', ' ').slice(0, 16))} · ${esc(f.area === 'mgmt' ? T('role.mgmt') : T(`dept.${f.area}`))}</div></li>`;
    const areas = ['ops', 'workshop', 'hse', 'hr', 'finance'].filter((a) => dept() === 'mgmt' || a === dept());
    return `<aside class="live-panel card" role="complementary" aria-label="${esc(T('live.btn'))}" data-testid="live-panel">
      <div class="card-head"><h2>👥 ${T('live.title')}</h2><button class="btn ghost icon" data-action="live-panel" aria-label="✕">✕</button></div>
      <p class="small" data-testid="live-status"><span class="live-dot ${Live.status === 'live' && navigator.onLine ? 'on' : 'wait'}" aria-hidden="true"></span> ${esc(liveStatusText())}</p>
      <h3>${T('live.online')} · ${others.length}</h3>
      <ul class="live-people">${people.map(row).join('')}</ul>${others.length ? '' : `<p class="small muted">${T('live.none')}</p>`}
      <label class="check"><input type="checkbox" id="live-share" ${Live.sharing ? 'checked' : ''} data-testid="live-share"> ${T('live.share')}</label>
      <div class="row" style="margin-top:10px"><h3 class="grow">${T('live.feed')}</h3><select id="live-filter" aria-label="${esc(T('live.feed'))}" data-testid="live-filter">${opt('mine', T('live.f.mine'), Live.filter)}${opt('important', T('live.f.important'), Live.filter)}${dept() === 'mgmt' ? opt('all', T('live.f.all'), Live.filter) : ''}${areas.map((a) => opt(a, T(`dept.${a}`), Live.filter)).join('')}</select></div>
      <ul class="live-feed">${feed.map(fl).join('') || `<li class="small muted">${T('live.feedNone')}</li>`}</ul>
    </aside>`;
  }
  function liveBanner() {
    if (!isMgmt()) return '';
    const parts = [];
    if (Live.following) parts.push(`<div class="live-banner" data-testid="follow-banner">👁 ${esc(T('live.following', { name: Live.following.name }))} <button class="btn sm" data-action="live-unfollow" data-testid="follow-stop">${T('live.stop')}</button></div>`);
    if (Live.sharing) parts.push(`<div class="live-banner share" data-testid="share-banner">📡 ${T('live.sharing')} <button class="btn sm" data-action="live-share-stop">${T('live.shareStop')}</button></div>`);
    if (!navigator.onLine) parts.push(`<div class="live-banner warn" data-testid="offline-banner">📴 ${esc(T('live.st.offline', { n: data().outbox.length }))}</div>`);
    return parts.join('');
  }
  /** Inside an open editor: who else edits it, and whether someone changed it meanwhile. */
  function liveEditNote() {
    const ed = editingRef();
    if (!ed) return '';
    const key = `${ed.module}:${ed.id}`;
    const others = Live.people.filter((p) => p.key !== Live.key && p.edit === key);
    let h = others.length ? `<div class="live-note" data-testid="edit-also">👀 ${esc(T('live.editing', { name: others.map((p) => p.name).join(', ') }))}</div>` : '';
    if (Live.conflict && sameRef(Live.conflict, ed)) h += `<div class="live-note bad" role="alert" data-testid="edit-conflict">⚠ ${esc(T('live.conflict', { name: Live.conflict.by || '—', at: String(Live.conflict.at || '').replace('T', ' ').slice(11, 16) }))} ${ui.modal ? `<button class="btn sm" data-action="live-reload-rec">${T('live.reloadRec')}</button>` : ''}</div>`;
    return h;
  }
  Object.assign(H, {
    'live-panel': () => { Live.open = !Live.open; render(); },
    'live-follow': (el) => { Live.following = { key: el.dataset.key, name: el.dataset.name }; Live.open = false; Live.h?.broadcast('follow-hello', { key: Live.key }); render(); },
    'live-unfollow': () => { Live.following = null; render(); },
    'live-share-stop': () => { Live.sharing = false; Live.lastShare = ''; Live.h?.broadcast('follow-end', { key: Live.key }); liveTrack(true); render(); },
    'live-reload-rec': () => {
      const ed = editingRef(); Live.conflict = null;
      if (ed && ui.modal) { const k = ui.modal.kind; ui.modal = null; H[MODAL_OPEN[k]]?.({ dataset: { id: ed.id } }); } else renderModal();
    },
    'thread-hse': async (el) => {
      const id = el.dataset.id, ta = document.querySelector(`textarea[data-thread="${CSS.escape(id)}"]`);
      const text = ta?.value.trim() || T('live.hseBadge');
      act('job/thread', { jobId: id, msg: { id: C.uid('msg'), kind: 'hse', text, files: [] } });
      render();
    },
  });
  document.addEventListener('change', (e) => {
    if (e.target.id === 'live-filter') { Live.filter = e.target.value; render(); }
    if (e.target.id === 'live-share') { Live.sharing = e.target.checked; Live.lastShare = ''; if (!Live.sharing) Live.h?.broadcast('follow-end', { key: Live.key }); liveTrack(true); liveShare(); render(); }
  });
  // a manual navigation by the follower ends following
  document.addEventListener('click', (e) => { if (Live.following && !Live.applying && e.target.closest('.sidebar a, .bottom-nav a')) Live.following = null; }, true);
  // local tabs: the store channel delivers the signal with the reload
  store.subscribe((_, meta) => {
    if (meta?.reloaded && meta.sig && meta.before) {
      const bd = meta.before.data?.[meta.before.activeId];
      liveDigest([{ sig: meta.sig, before: C.liveRecord(bd, meta.sig) }]);
      liveRefresh();
    }
  });
  window.addEventListener('offline', () => render());
  window.addEventListener('online', () => render());
  window.addEventListener('pagehide', () => { if (Live.sharing) Live.h?.broadcast('follow-end', { key: Live.key }); Live.h?.close(); });
  // fallback polling: faster while the live channel is down
  setInterval(() => { if (liveCloud() && Live.status !== 'live') runSync(false); }, 10000);
  setInterval(async () => { if (Live.mode === 'cloud' && Live.h) { try { Live.h.refreshToken(await Cloud.token()); } catch { /* signed out */ } } }, 600000);
  window.__ops.live = Live;

  // ---------------------------------------------------------------- PWA (http/https only — skipped for file:// and works under WebView2 virtual hosts)
  if (/^https?:$/.test(location.protocol)) {
    const link = document.createElement('link'); link.rel = 'manifest'; link.href = 'manifest.webmanifest'; document.head.append(link);
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  }

  render();
})();
