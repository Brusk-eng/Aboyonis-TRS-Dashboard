// Postgres adapter for the Edge Functions (service role). Implements the interface documented in handler.js.
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are injected by Supabase into every Edge Function.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

export function pgAdapter(env = Deno.env) {
  const sb = createClient(env.get('SUPABASE_URL'), env.get('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false, autoRefreshToken: false } });
  const must = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
  return {
    async getUser(jwt) {
      const { data, error } = await sb.auth.getUser(jwt);
      return error || !data?.user ? null : { id: data.user.id, email: data.user.email };
    },
    getMember: async (cid, uid) => must(await sb.from('ops_members').select('*').eq('company_id', cid).eq('user_id', uid).maybeSingle()),
    getMemberships: async (uid) => (must(await sb.from('ops_members').select('*, ops_companies(name)').eq('user_id', uid)) || [])
      .map(({ ops_companies, ...m }) => ({ ...m, company_name: ops_companies?.name ?? null })),
    getCompany: async (cid) => must(await sb.from('ops_companies').select('*').eq('id', cid).maybeSingle()),
    createCompany: async (c) => must(await sb.from('ops_companies').insert(c)),
    updateCompany: async (cid, patch) => must(await sb.from('ops_companies').update(Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined))).eq('id', cid)),
    upsertMember: async (m) => must(await sb.from('ops_members').upsert(m, { onConflict: 'company_id,user_id' })),
    listMembers: async (cid) => must(await sb.from('ops_members').select('*').eq('company_id', cid).order('created_at')),
    removeMember: async (cid, uid) => must(await sb.from('ops_members').delete().eq('company_id', cid).eq('user_id', uid)),
    async findOrCreateUser(email, password) {
      const existing = must(await sb.rpc('ops_user_id_by_email', { p_email: email }));
      if (existing) return { id: existing, created: false };
      if (!password) return null;
      const { data, error } = await sb.auth.admin.createUser({ email, password, email_confirm: true });
      if (error) throw new Error(error.message);
      return { id: data.user.id, created: true };
    },
    getPin: async (cid, emp) => must(await sb.from('ops_pins').select('*').eq('company_id', cid).eq('emp_id', emp).maybeSingle()),
    listPins: async (cid) => must(await sb.from('ops_pins').select('*').eq('company_id', cid).order('emp_no')) || [],
    putPin: async (row) => must(await sb.from('ops_pins').upsert(row, { onConflict: 'company_id,emp_id' })),
    deletePin: async (cid, emp) => must(await sb.from('ops_pins').delete().eq('company_id', cid).eq('emp_id', emp)),
    pinAttempt: async (cid, emp) => (must(await sb.rpc('ops_pin_attempt', { p_company: cid, p_emp: emp })) || [])[0] || null,
    /** A fresh session for a PIN account: a new random password (never stored or shown), then a normal password sign-in. */
    async pinSession(uid) {
      const pw = `${Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, '0')).join('')}Aa1!`;
      const { data: u, error: e1 } = await sb.auth.admin.updateUserById(uid, { password: pw });
      if (e1) throw new Error(e1.message);
      const anon = createClient(env.get('SUPABASE_URL'), env.get('SUPABASE_ANON_KEY'), { auth: { persistSession: false, autoRefreshToken: false } });
      const { data, error } = await anon.auth.signInWithPassword({ email: u.user.email, password: pw });
      if (error) throw new Error(error.message);
      const ss = data.session;
      return { access_token: ss.access_token, refresh_token: ss.refresh_token, token_type: 'bearer', expires_in: ss.expires_in, user: { id: ss.user.id, email: ss.user.email } };
    },
    getLocks: async (cid) => (must(await sb.from('ops_locks').select('from_date,to_date').eq('company_id', cid)) || []).map((l) => ({ from: l.from_date, to: l.to_date })),
    setLocks: async (cid, locks) => must(await sb.rpc('ops_set_locks', { p_company: cid, p_locks: locks })),
    insertActions: async (cid, rows) => must(await sb.rpc('ops_insert_actions', { p_company: cid, p_rows: rows })),
    listActions: async (cid, after, limit) => must(await sb.from('ops_actions').select('seq,id,device_id,type,payload,at,by_name').eq('company_id', cid).gt('seq', after).order('seq').limit(limit)) || [],
    async maxSeq(cid) {
      const rows = must(await sb.from('ops_actions').select('seq').eq('company_id', cid).order('seq', { ascending: false }).limit(1));
      return rows?.[0]?.seq ?? 0;
    },
    getSnapshot: async (cid) => must(await sb.from('ops_snapshots').select('seq,snapshot').eq('company_id', cid).maybeSingle()),
    putSnapshot: async (cid, seq, snapshot, uid) => must(await sb.from('ops_snapshots').upsert({ company_id: cid, seq, snapshot, updated_by: uid, updated_at: new Date().toISOString() })),
    // daily alerts (ops_alerts / ops_alert_states; migration 20261218120000_ops_alerts.sql)
    insertAlerts: async (cid, rows) => must(await sb.from('ops_alerts').upsert(rows, { onConflict: 'company_id,id', ignoreDuplicates: true })),
    listAlerts: async (cid, from, to) => must(await sb.from('ops_alerts').select('id,day,at,body').eq('company_id', cid).gte('day', from).lte('day', to).order('at').limit(2000)) || [],
    getAlerts: async (cid, ids) => must(await sb.from('ops_alerts').select('id,body').eq('company_id', cid).in('id', ids)) || [],
    pruneAlerts: async (cid, before) => must(await sb.from('ops_alerts').delete().eq('company_id', cid).lt('day', before)),
    listAlertStates: async (cid, uid, ids) => must(await sb.from('ops_alert_states').select('alert_id,state').eq('company_id', cid).eq('user_id', uid).in('alert_id', ids)) || [],
    putAlertStates: async (rows) => must(await sb.rpc('ops_alert_set_states', { p_rows: rows })),
    /** Supabase Realtime REST broadcast to private topics (server key; clients may only read these topics, see ops_rt_can). */
    async broadcast(messages) {
      if (!messages?.length) return;
      const key = env.get('SUPABASE_SERVICE_ROLE_KEY');
      const res = await fetch(`${String(env.get('SUPABASE_URL')).replace(/\/+$/, '')}/realtime/v1/api/broadcast`, { method: 'POST', headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ messages }) });
      if (!res.ok) throw new Error(`realtime ${res.status}`);
    },
  };
}
