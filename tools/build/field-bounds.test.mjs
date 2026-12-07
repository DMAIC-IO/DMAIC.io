import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanTemplate, scanHandlers, scanFallbacks, scanModules, specAt } from './field-bounds.mjs';
import { defineModel, number, object, time } from '../../js/core/model.js';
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

const Demo = defineModel({
  version: '1.0',
  fields: {
    runs: number({ integer: true, min: 1, max: 10, default: 3 }),
    rate: number({ exclusiveMin: 0, exclusiveMax: 1, default: 0.5 }),
    gap: number({ nullable: true, default: 2 }),
    style: object({ width: number({ min: 1, max: 8, default: 2 }) }),
  },
});
const specOf = (path) => specAt(Demo.schema, null, path);

test('specAt resolves model paths through objects and ignores the rest', () => {
  assert.equal(specOf('model.style.width').max, 8);
  assert.equal(specOf('model.nope'), null);
  assert.equal(specOf('row.width'), null);
});

test('a literal bound on a schema-bound input that repeats or widens the schema is reported', () => {
  const hits = scanTemplate('<input type="range" min="1" max="10" x-field="model.runs">\n<input type="range" min="0" x-field="model.rate">', specOf);
  assert.deepEqual(hits.map((h) => h.found.split(':')[0]), ['min="1" repeats the schema', 'max="10" repeats the schema', 'min="0" reaches the excluded schema bound']);
  assert.deepEqual(hits.map((h) => h.line), [1, 1, 2]);
});

test('a literal bound that narrows the schema, or a field without schema bound, is fine', () => {
  assert.deepEqual(scanTemplate('<input type="range" min="2" max="5" step="1" x-field="model.runs">', specOf), []);
  assert.deepEqual(scanTemplate('<input type="range" min="0.1" max="0.9" x-field="model.rate">', specOf), []);
  assert.deepEqual(scanTemplate('<input type="range" min="0" max="9" x-field="model.gap">', specOf), []);
  assert.deepEqual(scanTemplate('<input type="range" min="0" max="9" x-field="row.width">', specOf), []);
});

test('a literal step is reported where the schema has a step', () => {
  const Times = defineModel({ version: '1.0', fields: { start: time({ step: 15 }) } });
  const hits = scanTemplate('<input step="900" x-field="model.start">', (p) => specAt(Times.schema, null, p));
  assert.equal(hits.length, 1);
});

test('a handler that compares the read value with a literal or falls back to one is reported', () => {
  const hits = scanHandlers(`export default {
    runsChanged($event) {
      const n = parseInt($event.target.value, 10);
      if (n < 1) return;
      this.model.setRuns({ value: n });
    },
    sizeChanged(e) {
      this.model.setSize({ value: Number(e.target.value.trim()) || 50 });
    },
  };`);
  assert.deepEqual(hits.map((h) => h.line), [4, 8]);
});

test('comparisons and fallbacks on other values in a handler are fine', () => {
  assert.deepEqual(scanHandlers(`function f(e) {
    const v = e.target.value;
    const cut = v.indexOf('::');
    const ref = { id: v.slice(0, cut) };
    set(ref, read(ref)?.rowCount ?? 0, this.model.betas[1] ?? 0);
    if (v === '') return;
  }`), []);
});

test('a fallback to the schema default of a field that always has a value is reported', () => {
  const defaults = new Map([['runs', new Set([3])], ['width', new Set([2])]]);
  const hits = scanFallbacks('const a = model.runs || 3;\nconst b = m.style.width ?? 2;\nconst c = m.runs || 4;\nconst d = gap ?? 3;\nconst e = n.width || m.style.width || 2;', defaults);
  assert.deepEqual(hits.map((h) => h.line), [1, 2, 5]);
});

test('no module has literal bounds outside the schema', async () => {
  const matches = (e, hit) => hit.file === e.file && hit.found.includes(e.match);
  const hits = await scanModules(APP_DIR);
  const open = hits.filter((hit) => !FIELD_BOUNDS_EXEMPTIONS.some((e) => matches(e, hit)));
  assert.deepEqual(open.map((h) => `js/modules/${h.file}:${h.line}: ${h.found}`), [],
    'Literal bounds on a hand-wired field. Declare the bound in the schema and bind the field with x-field.');
  const unused = FIELD_BOUNDS_EXEMPTIONS.filter((e) => !hits.some((hit) => matches(e, hit)));
  assert.deepEqual(unused, [], 'These exemptions match nothing any more. Remove them from field-bounds-exemptions.mjs.');
});
