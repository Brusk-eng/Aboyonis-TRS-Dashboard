// Loads the exact production core from ops/ops.html (the <script id="ops-core"> block) into a Node VM,
// so unit tests exercise the shipped code rather than a copy.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const OPS_HTML = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'ops.html');

export function loadCore() {
  const html = readFileSync(OPS_HTML, 'utf8');
  const m = html.match(/<script id="ops-core">([\s\S]*?)<\/script>/);
  if (!m) throw new Error('ops-core script block not found in ops.html');
  // Same realm as the tests (so deepStrictEqual compares prototypes correctly); no window/document exposed.
  const mod = { exports: {} };
  new Function('module', 'window', 'document', `${m[1]}\n//# sourceURL=ops-core.js`)(mod, undefined, undefined);
  return mod.exports;
}

export function memoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    keys: () => [...m.keys()],
  };
}
