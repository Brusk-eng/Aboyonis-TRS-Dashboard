#!/usr/bin/env node
// Deploy the ops.html cloud sync backend to a Supabase project.
//   SUPABASE_ACCESS_TOKEN=sbp_… npm run deploy:supabase -- <project-ref> [--autoconfirm]
// 1. applies supabase/migrations/*_ops_cloud_sync.sql through the Management API (no DB password needed)
// 2. deploys the Edge Functions ops-sync and ops-admin (bundled server-side, no Docker)
// 3. prints the project URL + public anon key to paste into ops.html → Import/Export → Sync → Supabase
// --autoconfirm turns off e-mail confirmation so the first admin can sign up from inside ops.html.
import { readFileSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [ref, ...flags] = process.argv.slice(2);
const token = process.env.SUPABASE_ACCESS_TOKEN;
if (!ref || !/^[a-z0-9]{20}$/.test(ref)) {
  console.error('Usage: SUPABASE_ACCESS_TOKEN=… npm run deploy:supabase -- <project-ref> [--autoconfirm]\n(the ref is the 20-letter id in https://<ref>.supabase.co)');
  process.exit(1);
}
if (!token) { console.error('Set SUPABASE_ACCESS_TOKEN (Supabase dashboard → Account → Access Tokens).'); process.exit(1); }
const api = async (method, p, body) => {
  const res = await fetch(`https://api.supabase.com/v1/projects/${ref}${p}`, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${p} → HTTP ${res.status}: ${text.slice(0, 400)}`);
  return text ? JSON.parse(text) : null;
};

const migDir = path.join(root, 'supabase/migrations');
for (const f of readdirSync(migDir).filter((x) => x.endsWith('_ops_cloud_sync.sql')).sort()) {
  process.stdout.write(`• applying ${f} … `);
  await api('POST', '/database/query', { query: readFileSync(path.join(migDir, f), 'utf8') });
  console.log('ok');
}
if (flags.includes('--autoconfirm')) {
  process.stdout.write('• disabling e-mail confirmation … ');
  await api('PATCH', '/config/auth', { mailer_autoconfirm: true });
  console.log('ok');
}
console.log('• deploying Edge Functions ops-sync, ops-admin …');
const r = spawnSync('npx', ['--yes', 'supabase@3.5.0', 'functions', 'deploy', 'ops-sync', 'ops-admin', `--remote=${ref}`, '--use-api', '--no-verify-jwt', '--yes'], { cwd: root, stdio: 'inherit', env: process.env });
if (r.status !== 0) process.exit(r.status || 1);
const keys = await api('GET', '/api-keys');
const anon = (keys || []).find((k) => k.name === 'anon' || k.type === 'publishable');
console.log(`\n✅ Cloud backend deployed.\n   Project URL : https://${ref}.supabase.co\n   Public key  : ${anon?.api_key || '(see dashboard → Project Settings → API)'}\n\nNext: open ops.html as the admin → Import / Export → Sync → target “Supabase”, paste both values,\nthen “Create admin account & connect” (or create the admin user in the dashboard and use “Sign in & connect company”).`);
