import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { findUndocumentedExports, undocumentedInSource } from './jsdoc-gate.mjs';
import { APP_DIR } from './build.mjs';

function fixture(files) {
  const dir = mkdtempSync(join(tmpdir(), 'jsdocgate-'));
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
  }
  return dir;
}

const names = (src) => undocumentedInSource(src).map((f) => f.name);

test('exported function, class and arrow without /** */ are findings', () => {
  const src = [
    'export function a() {}',
    'export async function b() {}',
    'export default class C {}',
    'export class D extends E {}',
    'export const f = (x) => x;',
    'export const g = async (x) => x;',
    'export const h = x => x;',
    'export const i = function () {};',
    'export const j = (',
    '  x,',
    ') => x;',
    'export function* k() {}',
  ].join('\n\n');
  assert.deepEqual(names(src), ['a', 'b', 'C', 'D', 'f', 'g', 'h', 'i', 'j', 'k']);
});

test('a /** */ block directly above (blank lines allowed) documents the export', () => {
  const src = [
    '/** One line. */',
    'export function a() {}',
    '/**',
    ' * Several lines.',
    ' * @param {number} x',
    ' */',
    '',
    'export const b = (x) => x;',
  ].join('\n');
  assert.deepEqual(names(src), []);
});

test('plain comments, type-only blocks and code in between do not document', () => {
  const src = [
    '/* ── Chart Type ── */',
    'export class A {}',
    '// line comment',
    'export function b() {}',
    '/** @typedef {object} T */',
    'export function c() {}',
    '/**',
    ' * Shape of a thing.',
    ' * @typedef {object} U',
    ' */',
    'export class D {}',
    '/** @import { X } from "./x.js" */',
    'export function e() {}',
    '/** Doc of something else. */',
    'const z = 1;',
    'export function f() {}',
    '/** */',
    'export function g() {}',
  ].join('\n');
  assert.deepEqual(names(src), ['A', 'b', 'c', 'D', 'e', 'f', 'g']);
});

test('non-function exports and indented code are out of scope', () => {
  const src = [
    'export const LIMIT = 5;',
    'export const families = { a, b };',
    'export const x = memo(() => 1);',
    'export { a, b };',
    'export default foo;',
    'export * from "./x.js";',
    '  export function notTopLevel() {}',
    'const s = `',
    'export function inTemplate() {}`;',
  ].join('\n');
  assert.deepEqual(names(src).filter((n) => n !== 'inTemplate'), []);
});

test('tree walk: subdirectories of js/ only; vendor, chunks, min and generated files are skipped', () => {
  const bad = 'export function x() {}\n';
  const dir = fixture({
    'js/core/a.js': bad,
    'js/modules/m/domain/model.js': bad,
    'js/mod-a.js': bad,
    'js/app.js': bad,
    'js/core/vendor/v.js': bad,
    'js/chunks/c.js': bad,
    'js/core/a.min.js': bad,
    'js/modules/catalog.generated.js': bad,
    'js/core/ok.js': '/** Fine. */\nexport function y() {}\n',
  });
  assert.deepEqual(findUndocumentedExports(dir).map((f) => `${f.file}:${f.line}`), [
    'js/core/a.js:1',
    'js/modules/m/domain/model.js:1',
  ]);
});

test('every exported function and class under js/*/ has a JSDoc block', () => {
  const findings = findUndocumentedExports(APP_DIR).map((f) => `${f.file}:${f.line} ${f.name}`);
  assert.deepEqual(findings, [], 'add a /** … */ block above each listed export');
});
