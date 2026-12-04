/**
 * check-csp-sinks — no DOM from HTML strings: NO write to innerHTML/outerHTML,
 * no insertAdjacentHTML/setHTML/document.write, and parseFromString for XML
 * only, anywhere in `js/`, without exemptions. The app builds DOM via `h()`/textContent, Alpine
 * templates and chart widgets; there is no HTML-string sink and no Trusted
 * Types policy for one. The only policy is the one the CSP names
 * (`trusted-types dmaic-sw`), in js/core/service-worker.js.
 *
 * Gate: `build/csp-sinks.test.mjs` (`npm run test:build`). By hand, from any
 * directory: `node tools/check-csp-sinks.mjs`.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const APP_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const SINK = /\.(innerHTML|outerHTML)\s*\+?=(?!=)|insertAdjacentHTML\s*\(|setHTML\s*\(|document\.write(ln)?\s*\(|parseFromString\s*\((?!.*'application\/xml'\))|\bcreatePolicy\s*\(/;
const SW_FILE = 'js/core/service-worker.js';
const SW_POLICY = /\bcreatePolicy\s*\(\s*'dmaic-sw'/;
/** Build output: the bundle and its chunks. */
const GENERATED = /\.min\.js$|^js\/chunks\//;

/** @returns {string[]} the app sources, relative to app/dev, with `/` */
export function sinkFiles() {
  return readdirSync(join(APP_DIR, 'js'), { recursive: true })
    .map((f) => `js/${String(f).replaceAll('\\', '/')}`)
    .filter((f) => f.endsWith('.js') && !GENERATED.test(f));
}

/**
 * @param {string[]} files relative to app/dev
 * @param {(file: string) => string} [read]
 * @returns {string[]} one line `<file>:<line>: <source>` per sink
 */
export function findSinks(files, read = (f) => readFileSync(join(APP_DIR, f), 'utf8')) {
  return files.flatMap((f) => read(f).split('\n')
    .flatMap((line, i) => (SINK.test(line) && !(f === SW_FILE && SW_POLICY.test(line))
      ? [`${f}:${i + 1}: ${line.trim()}`] : [])));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const bad = findSinks(sinkFiles());
  if (bad.length) { console.error(`Raw HTML sinks (build DOM instead):\n${bad.join('\n')}`); process.exit(1); }
  console.log('CSP sink check clean');
}
