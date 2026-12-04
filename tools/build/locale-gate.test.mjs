import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { localeErrors } from './locale-gate.mjs';
import { APP_DIR } from './build.mjs';

/** @param {string} code @param {Record<string, number>} [allowed] */
function errorsOf(code, allowed = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'locale-gate-'));
  mkdirSync(join(dir, 'js'));
  writeFileSync(join(dir, 'js', 'a.js'), code);
  return localeErrors(dir, allowed);
}

test('a fixed locale and a date in the browser language are errors', () => {
  assert.equal(errorsOf("d.toLocaleDateString(lang === 'de' ? 'de-DE' : 'en-GB');").length, 1);
  assert.equal(errorsOf('d.toLocaleDateString();').length, 1);
  assert.equal(errorsOf('d.toLocaleTimeString(undefined, {});').length, 1);
});

test('localeOf, comments and allowed hits are no errors', () => {
  assert.deepEqual(errorsOf("// 'de-DE'\n * 'en-US'\nd.toLocaleDateString(localeOf(lang));"), []);
  assert.deepEqual(errorsOf("new Intl.DateTimeFormat('en-US');", { 'js/a.js': 1 }), []);
});

test('the source tree names no locale outside core/locale.js', () => {
  assert.deepEqual(localeErrors(APP_DIR), []);
});
