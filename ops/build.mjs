// Developer-only bundler: inlines ops/src/{styles.css,core.js,ui.js} into ops/src/shell.html → ops/ops.html.
// The shipped artifact is the single self-contained ops/ops.html (no build needed to deploy or run it).
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const dir = path.dirname(fileURLToPath(import.meta.url));
const read = (f) => readFileSync(path.join(dir, 'src', f), 'utf8');
const html = read('shell.html')
  .replace('/*@STYLES*/', () => read('styles.css'))
  .replace('/*@CORE*/', () => read('core.js'))
  .replace('/*@UI*/', () => read('ui.js'));
for (const s of ['/*@STYLES*/', '/*@CORE*/', '/*@UI*/']) if (html.includes(s)) throw new Error(`placeholder ${s} not replaced`);
writeFileSync(path.join(dir, 'ops.html'), html);
console.log(`ops/ops.html written (${(Buffer.byteLength(html) / 1024).toFixed(1)} KB)`);
