// Developer-only bundler: inlines ops/src/{styles.css,core.js,ui.js} into ops/src/shell.html → ops/ops.html.
// The technician app (field.js) and its single translations file (field-i18n.json) are inlined into ui.js.
// The shipped artifact is the single self-contained ops/ops.html (no build needed to deploy or run it).
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const dir = path.dirname(fileURLToPath(import.meta.url));
const read = (f) => readFileSync(path.join(dir, 'src', f), 'utf8');
const html = read('shell.html')
  .replace('/*@STYLES*/', () => read('styles.css'))
  .replace('/*@CORE*/', () => read('core.js'))
  .replace('/*@UI*/', () => read('ui.js').replace('/*@FIELD*/', () => read('field.js').replace('/*@FIELD_I18N*/', () => JSON.stringify(JSON.parse(read('field-i18n.json'))))));
for (const s of ['/*@STYLES*/', '/*@CORE*/', '/*@UI*/', '/*@FIELD*/', '/*@FIELD_I18N*/']) if (html.includes(s)) throw new Error(`placeholder ${s} not replaced`);
writeFileSync(path.join(dir, 'ops.html'), html);
console.log(`ops/ops.html written (${(Buffer.byteLength(html) / 1024).toFixed(1)} KB)`);
