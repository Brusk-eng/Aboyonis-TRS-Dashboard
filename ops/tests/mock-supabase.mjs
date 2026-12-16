// Local stand-in for a Supabase project: GoTrue auth endpoints + the two Edge Functions (real handler code)
// backed by the in-memory adapter. Lets the browser tests exercise the real HTTP/CORS/auth flow end to end.
import http from 'node:http';
import { handleSync, handleAdmin, CORS } from '../../supabase/functions/_shared/handler.js';
import { memoryAdapter } from './memory-adapter.mjs';
import { attachRealtime } from './mock-realtime.mjs';

export async function startMockSupabase({ anonKey = 'anon-test-key', now } = {}) {
  const db = memoryAdapter();
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks).toString('utf8');
    const send = (status, body, headers = {}) => { res.writeHead(status, { ...CORS, 'Content-Type': 'application/json', ...headers }); res.end(body === null ? '' : JSON.stringify(body)); };
    if (req.method === 'OPTIONS') { res.writeHead(204, CORS); return res.end(); }
    if (req.headers.apikey !== anonKey) return send(401, { message: 'Invalid API key' });
    const session = (u) => ({ access_token: u.token, refresh_token: u.refresh, token_type: 'bearer', expires_in: 3600, user: { id: u.id, email: u.email } });
    try {
      if (url.pathname === '/auth/v1/token') {
        const b = JSON.parse(raw || '{}');
        if (url.searchParams.get('grant_type') === 'password') { const u = db.signIn(b.email || '', b.password || ''); return u ? send(200, session(u)) : send(400, { error: 'invalid_grant', error_description: 'Invalid login credentials' }); }
        if (url.searchParams.get('grant_type') === 'refresh_token') { const u = db.refresh(b.refresh_token); return u ? send(200, session(u)) : send(400, { error_description: 'Invalid Refresh Token' }); }
      }
      if (url.pathname === '/auth/v1/signup') {
        const b = JSON.parse(raw || '{}');
        if (db.signIn(b.email, b.password) || (await db.findOrCreateUser(b.email))) return send(422, { msg: 'User already registered' });
        return send(200, session(db.addUser(b.email, b.password)));
      }
      const fn = { '/functions/v1/ops-sync': handleSync, '/functions/v1/ops-admin': handleAdmin }[url.pathname];
      if (fn) {
        const r = await fn(db, new Request(`http://edge${url.pathname}`, { method: req.method, headers: req.headers, body: raw || undefined }), now ? { now } : undefined);
        res.writeHead(r.status, Object.fromEntries(r.headers));
        return res.end(await r.text());
      }
      send(404, { error: 'not-found' });
    } catch (e) { send(500, { error: String(e) }); }
  });
  const realtime = attachRealtime(server, db, { anonKey });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { db, anonKey, realtime, url: `http://127.0.0.1:${server.address().port}`, close: () => { realtime.dropAll(); server.close(); } };
}
