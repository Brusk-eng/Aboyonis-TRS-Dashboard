// Stand-in for Supabase Realtime (private channels, Phoenix protocol v2) for tests. Written from scratch on node:http:
// RFC 6455 handshake and frames, phx_join with the same room rule the database enforces (rtCanJoin = ops_rt_can),
// presence (track → presence_state / presence_diff), client broadcast in the office room, and server broadcast
// (the memory adapter's broadcast() → every joined socket of that topic). It records what each socket received so
// tests can prove a lower-permission user never gets a message for a room they may not join.
import { createHash } from 'node:crypto';
import { rtCanJoin } from '../../supabase/functions/_shared/sync-logic.js';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
function frame(text) {
  const data = Buffer.from(text, 'utf8');
  const n = data.length;
  const head = n < 126 ? Buffer.from([0x81, n]) : n < 65536 ? Buffer.from([0x81, 126, n >> 8, n & 255]) : (() => { const b = Buffer.alloc(10); b[0] = 0x81; b[1] = 127; b.writeBigUInt64BE(BigInt(n), 2); return b; })();
  return Buffer.concat([head, data]);
}
/** Parse as many complete client frames as the buffer holds → { frames: [{op, data}], rest }. */
function parse(buf) {
  const frames = [];
  let off = 0;
  while (buf.length - off >= 2) {
    const b0 = buf[off], b1 = buf[off + 1];
    let len = b1 & 127, p = off + 2;
    if (len === 126) { if (buf.length - p < 2) break; len = buf.readUInt16BE(p); p += 2; } else if (len === 127) { if (buf.length - p < 8) break; len = Number(buf.readBigUInt64BE(p)); p += 8; }
    const masked = (b1 & 128) !== 0;
    const need = p + (masked ? 4 : 0) + len;
    if (buf.length < need) break;
    let data = buf.subarray(p + (masked ? 4 : 0), need);
    if (masked) { const mask = buf.subarray(p, p + 4); data = Buffer.from(data.map((x, i) => x ^ mask[i & 3])); }
    frames.push({ op: b0 & 15, data });
    off = need;
  }
  return { frames, rest: buf.subarray(off) };
}

export function attachRealtime(server, db, { anonKey }) {
  const sockets = new Set();
  const topics = new Map(); // topic -> Set(conn)
  const presence = new Map(); // topic -> Map(key -> { conn, meta })
  const stats = { joins: 0, denied: 0, messages: 0 };
  const sendTo = (conn, msg) => { if (conn.open) { conn.sock.write(frame(JSON.stringify(msg))); conn.received.push(msg); stats.messages++; } };
  const toTopic = (topic, event, payload, except = null) => { for (const c of topics.get(topic) || []) if (c !== except) sendTo(c, [null, null, `realtime:${topic}`, event, payload]); };
  const leave = (conn, topic) => {
    topics.get(topic)?.delete(conn);
    const pm = presence.get(topic);
    if (pm) for (const [key, v] of pm) if (v.conn === conn) { pm.delete(key); toTopic(topic, 'presence_diff', { joins: {}, leaves: { [key]: { metas: [v.meta] } } }); }
  };
  async function memberFor(conn, topic) {
    const user = conn.token ? await db.getUser(conn.token) : null;
    if (!user) return null;
    const cid = String(topic).split(':')[1];
    const m = await db.getMember(cid, user.id);
    return m ? { ...m, company_id: cid } : null;
  }
  async function onMessage(conn, text) {
    let msg; try { msg = JSON.parse(text); } catch { return; }
    const [joinRef, ref, full, event, payload] = msg;
    const topic = String(full || '').replace(/^realtime:/, '');
    const reply = (status, response = {}) => sendTo(conn, [joinRef, ref, full, 'phx_reply', { status, response }]);
    if (full === 'phoenix' && event === 'heartbeat') return sendTo(conn, [null, ref, 'phoenix', 'phx_reply', { status: 'ok', response: {} }]);
    if (event === 'phx_join') {
      if (payload?.access_token) conn.token = payload.access_token;
      const m = await memberFor(conn, topic);
      if (!payload?.config?.private || !rtCanJoin(m, topic)) { stats.denied++; return reply('error', { reason: 'Unauthorized: You do not have permissions to read from this Channel topic' }); }
      stats.joins++;
      conn.joined.set(topic, { joinRef, key: payload.config.presence?.key || '' });
      if (!topics.has(topic)) topics.set(topic, new Set());
      topics.get(topic).add(conn);
      reply('ok');
      if (payload.config.presence?.enabled) { const pm = presence.get(topic) || new Map(); sendTo(conn, [joinRef, null, full, 'presence_state', Object.fromEntries([...pm].map(([k, v]) => [k, { metas: [v.meta] }]))]); }
      return;
    }
    const j = conn.joined.get(topic);
    if (!j) return;
    if (event === 'access_token') { conn.token = payload?.access_token || conn.token; return; }
    if (event === 'phx_leave') { conn.joined.delete(topic); leave(conn, topic); return reply('ok'); }
    if (event === 'presence' && payload?.event === 'track') {
      if (!rtCanJoin(await memberFor(conn, topic), topic, true)) return;
      const pm = presence.get(topic) || new Map(); presence.set(topic, pm);
      const meta = { ...payload.payload, phx_ref: String(ref) };
      pm.set(j.key, { conn, meta });
      toTopic(topic, 'presence_diff', { joins: { [j.key]: { metas: [meta] } }, leaves: {} });
      return;
    }
    if (event === 'broadcast') {
      if (!rtCanJoin(await memberFor(conn, topic), topic, true)) return; // only the office room takes client messages
      toTopic(topic, 'broadcast', { type: 'broadcast', event: payload?.event, payload: payload?.payload }, conn);
    }
  }
  server.on('upgrade', (req, sock) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname !== '/realtime/v1/websocket' || url.searchParams.get('apikey') !== anonKey || !req.headers['sec-websocket-key']) { sock.end('HTTP/1.1 401 Unauthorized\r\n\r\n'); return; }
    const accept = createHash('sha1').update(req.headers['sec-websocket-key'] + GUID).digest('base64');
    sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    sock.setNoDelay(true);
    const conn = { sock, open: true, token: null, joined: new Map(), received: [], buf: Buffer.alloc(0) };
    sockets.add(conn);
    let chain = Promise.resolve();
    const close = () => { if (!conn.open) return; conn.open = false; sockets.delete(conn); for (const t of conn.joined.keys()) leave(conn, t); try { sock.end(); } catch { /* gone */ } };
    sock.on('data', (chunk) => {
      const { frames, rest } = parse(Buffer.concat([conn.buf, chunk]));
      conn.buf = rest;
      for (const f of frames) {
        if (f.op === 8) { try { sock.write(Buffer.from([0x88, 0])); } catch { /* gone */ } close(); return; }
        if (f.op === 9) { sock.write(Buffer.concat([Buffer.from([0x8a, f.data.length]), f.data])); continue; }
        if (f.op === 1) { const text = f.data.toString('utf8'); chain = chain.then(() => onMessage(conn, text)).catch(() => {}); }
      }
    });
    sock.on('close', close);
    sock.on('error', close);
  });
  // server-side broadcasts from ops-sync (memory adapter) → subscribers of each topic
  db.onBroadcast((messages) => { for (const m of messages) if (m.private) toTopic(m.topic, 'broadcast', { type: 'broadcast', event: m.event, payload: m.payload }); });
  return {
    stats, sockets,
    /** Everything delivered to sockets of users whose token resolves to this email. */
    receivedBy: async (email) => { const out = []; for (const c of sockets) { const u = c.token && (await db.getUser(c.token)); if (u?.email === email) out.push(...c.received); } return out; },
    dropAll: () => { for (const c of [...sockets]) { c.open = false; try { c.sock.destroy(); } catch { /* gone */ } } },
  };
}
