import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanTemplate, scanHandlers, scanModules } from './field-bounds.mjs';
import { FIELD_BOUNDS_EXEMPTIONS } from './field-bounds-exemptions.mjs';

const APP_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

test('a literal min or max on a hand-wired input is reported with its line', () => {
  const hits = scanTemplate('<div>\n<input type="number" max="200"\n  :value="runs" @change="runsChanged($event)"></div>');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].line, 2);
  assert.equal(scanTemplate('<input min="1e-4" x-model="model.alpha">').length, 1);
});

test('schema-bound inputs, bound limits and comments are fine', () => {
  assert.deepEqual(scanTemplate('<input type="range" min="0" max="1" x-field="model.cutoff">'), []);
  assert.deepEqual(scanTemplate('<input type="range" min="1" max="5" x-param="power">'), []);
  assert.deepEqual(scanTemplate('<input :min="lowest" :max="highest" @change="changed($event)">'), []);
  assert.deepEqual(scanTemplate('<input :title="a ? \' min=\' : b" @change="changed($event)">'), []);
  assert.deepEqual(scanTemplate('<!-- <input max="9"> -->'), []);
});

test('a handler that clamps the input with a literal is reported', () => {
  const hits = scanHandlers(`export default {
    ratingChanged($event) {
      const input = $event.target;
      const n = parseInt(input.value, 10);
      this.model.setRating({ value: Math.max(0, Math.min(9, n)) });
    },
  };`);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].line, 5);
});

test('clamps without an input or without a literal are fine', () => {
  assert.deepEqual(scanHandlers('const pct = (v) => Math.min(100, v.value);'), []);
  assert.deepEqual(scanHandlers('function f(e) { set(Math.max(lowest, Number(e.target.value))); }'), []);
  // The outer function reads the input, the inner one clamps something else.
  assert.deepEqual(scanHandlers('function f(e) { set(e.target.value); return () => Math.max(0, x); }'), []);
});

test('no module has literal bounds outside the schema', () => {
  const matches = (e, hit) => hit.file === e.file && hit.found.includes(e.match);
  const hits = scanModules(APP_DIR);
  const open = hits.filter((hit) => !FIELD_BOUNDS_EXEMPTIONS.some((e) => matches(e, hit)));
  assert.deepEqual(open.map((h) => `js/modules/${h.file}:${h.line}: ${h.found}`), [],
    'Literal bounds on a hand-wired field. Declare the bound in the schema and bind the field with x-field.');
  const unused = FIELD_BOUNDS_EXEMPTIONS.filter((e) => !hits.some((hit) => matches(e, hit)));
  assert.deepEqual(unused, [], 'These exemptions match nothing any more. Remove them from field-bounds-exemptions.mjs.');
});
