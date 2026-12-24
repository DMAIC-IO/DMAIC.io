import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  columnRef, date, datasets, idOf, index, list, map, number, object, oneOf, record, richText, text, time, unchecked,
} from '../../js/core/model.js';
import { API_REGISTRY } from '../../js/core/api/api-registry.generated.js';
import {
  acceptedForm, checkCompat, compareSurfaces, packSurface, parseBaseline, readApiSurface, renderBaseline, unpackSurface,
} from './api-compat.mjs';
import { API_COMPAT_EXEMPTIONS } from './api-compat-exemptions.mjs';
import { BASELINE_FILE, readBaseline, renewBaseline, withoutExemptions } from './api-baseline.mjs';

const APP = fileURLToPath(new URL('../../', import.meta.url));

/** A surface with one module `m`; fields and command params as specs. */
const surface = ({ fields = {}, commands = {}, invariants = {}, ops = {}, version = '1.0.0' } = {}) => ({
  version,
  ops,
  modules: {
    m: {
      fields: Object.fromEntries(Object.entries(fields).map(([k, s]) => [k, acceptedForm(s)])),
      commands: Object.fromEntries(Object.entries(commands).map(([k, ps]) => [k,
        Object.fromEntries(Object.entries(ps).map(([p, s]) => [p, acceptedForm(s)]))])),
      invariants,
    },
  },
});
const ids = (old, now) => compareSurfaces(old, now).map((f) => f.id);
/** Findings for one field `f` that changes from `a` to `b`. */
const change = (a, b) => ids(surface({ fields: { f: a } }), surface({ fields: { f: b } }));

test('the same surface has no findings', () => {
  const s = surface({ fields: { f: list(object({ a: text(), b: number({ min: 0 }) })) }, commands: { c: { x: text() } } });
  assert.deepEqual(ids(s, structuredClone(s)), []);
});

test('a new key of a row must be optional or filled', () => {
  const old = list(object({ a: text() }));
  assert.deepEqual(change(old, list(object({ a: text(), b: text() }))), ['m/f[].b: new required key']);
  assert.deepEqual(change(old, list(object({ a: text(), b: text({ optional: true }) }))), []);
  assert.deepEqual(change(old, list(object({ a: text(), b: text({ fill: true }) }))), []);
});

test('a key that becomes required or disappears is a finding', () => {
  assert.deepEqual(change(object({ a: text({ optional: true }) }), object({ a: text() })), ['m/f.a: now required']);
  assert.deepEqual(change(object({ a: text(), b: text() }), object({ a: text() })), ['m/f.b: removed']);
});

test('removed modules, fields and commands are findings, new ones are not', () => {
  const old = surface({ fields: { f: text() }, commands: { c: {} } });
  assert.deepEqual(ids(old, { ...old, modules: {} }), ['m: removed']);
  assert.deepEqual(ids(old, surface()), ['m/f: removed', 'm!c: removed']);
  assert.deepEqual(ids(surface(), old), []);
  assert.deepEqual(ids({ ...old, modules: {} }, old), []);
});

test('the parameters of a command follow the same rules', () => {
  const run = (a, b) => ids(surface({ commands: { c: a } }), surface({ commands: { c: b } }));
  assert.deepEqual(run({ x: text() }, { x: text(), y: text() }), ['m!c.y: new required param']);
  assert.deepEqual(run({ x: text() }, { x: text(), y: text({ optional: true }) }), []);
  assert.deepEqual(run({ x: text(), y: text() }, { x: text() }), ['m!c.y: removed']);
  assert.deepEqual(run({ x: text({ optional: true }) }, { x: text() }), ['m!c.x: now required']);
  assert.deepEqual(run({ x: oneOf(['a', 'b']) }, { x: oneOf(['a']) }), ['m!c.x: value removed: "b"']);
});

test('kind, null and enum values', () => {
  assert.deepEqual(change(text(), number()), ['m/f: kind text → number']);
  assert.deepEqual(change(text(), unchecked()), []);
  assert.deepEqual(change(number({ nullable: true }), number()), ['m/f: null no longer accepted']);
  assert.deepEqual(change(number(), number({ nullable: true })), []);
  assert.deepEqual(change(oneOf(['a', 'b', 'c']), oneOf(['c', 'd'])), ['m/f: value removed: "a"', 'm/f: value removed: "b"']);
});

test('a tighter bound is a finding, a wider one is not', () => {
  const cases = [
    [number(), number({ min: 0 }), 'min none → 0'],
    [number({ min: 0 }), number({ min: 1 }), 'min 0 → 1'],
    [number({ max: 10 }), number({ max: 9 }), 'max 10 → 9'],
    [number({ min: 0 }), number({ exclusiveMin: 0 }), 'exclusiveMin none → 0'],
    [number({ max: 1 }), number({ exclusiveMax: 1 }), 'exclusiveMax none → 1'],
    [number(), number({ integer: true }), 'integer none → true'],
    [list(text()), list(text(), { minCount: 1 }), 'minCount none → 1'],
    [list(text(), { maxCount: 5 }), list(text(), { maxCount: 4 }), 'maxCount 5 → 4'],
    [richText(), richText({ maxLength: 10 }), 'maxLength none → 10'],
    [text(), text({ nonEmpty: true }), 'nonEmpty none → true'],
    [text(), text({ format: 'color' }), 'format none → color'],
    [date({ empty: true }), date(), 'empty true → none'],
    [time(), time({ step: 15 }), 'step none → 15'],
    [time({ step: 15 }), time({ step: 30 }), 'step 15 → 30'],
    [datasets({ y: columnRef() }, { multi: true }), datasets({ y: columnRef() }), 'multi true → none'],
  ];
  for (const [a, b, what] of cases) {
    assert.deepEqual(change(a, b), [`m/f: ${what}`], what);
    assert.deepEqual(change(b, a), [], `${what}, reversed`);
  }
  assert.deepEqual(change(number({ min: 0 }), number({ exclusiveMin: -1 })), [], '> -1 includes ≥ 0');
  assert.deepEqual(change(number({ exclusiveMin: 0 }), number({ min: 0 })), [], '≥ 0 includes > 0');
  assert.deepEqual(change(number({ integer: true }), number({ integer: true, step: 2 })), [], 'step of a number is for the input only');
});

test('references into other fields: path, key and existing', () => {
  assert.deepEqual(change(idOf('rows'), idOf('cols')), ['m/f: path rows → cols']);
  assert.deepEqual(change(idOf('rows'), idOf('rows', { key: 'uid' })), ['m/f: key id → uid']);
  assert.deepEqual(change(index('rows'), index('rows', { existing: true })), ['m/f: existing none → true']);
});

test('record, map, object rule and variants', () => {
  assert.deepEqual(change(record(['a'], text()), record(['a', 'b'], text())), ['m/f.b: new required key']);
  assert.deepEqual(change(record(['a', 'b'], text()), record(['a'], text())), ['m/f.b: removed']);
  assert.deepEqual(change(map(text(), number()), map(text({ nonEmpty: true }), number({ min: 0 }))),
    ['m/f{key}: nonEmpty none → true', 'm/f{}: min none → 0']);
  const check = { test: () => true, allowed: 'x' };
  assert.deepEqual(change(object({ a: text() }), object({ a: text() }, { check })), ['m/f: new rule (check)']);
  const shape = { mode: oneOf(['a', 'b']), a: text({ optional: true }) };
  assert.deepEqual(change(object(shape), object(shape, { variantKey: 'mode' })), ['m/f: variantKey none → mode']);
});

test('datasets: a new slot or extension key passes, a removed one is a finding', () => {
  const y = columnRef();
  const one = { extension: object({ w: number({ default: 1 }) }) };
  const two = { extension: object({ w: number({ default: 1 }), v: number({ default: 1 }) }) };
  assert.deepEqual(change(datasets({ y }), datasets({ y, x: y })), []);
  assert.deepEqual(change(datasets({ y, x: y }), datasets({ y })), ['m/f[].x: removed']);
  assert.deepEqual(change(datasets({ y }, one), datasets({ y }, two)), []);
  assert.deepEqual(change(datasets({ y }, two), datasets({ y }, one)), ['m/f[].v: removed']);
});

test('a new rule over fields that existed is a finding, one with a new field is not', () => {
  const a = surface({ fields: { f: text() } });
  assert.deepEqual(ids(a, surface({ fields: { f: text() }, invariants: { r: ['f'] } })), ['m: new rule r (f)']);
  assert.deepEqual(ids(a, surface({ fields: { f: text(), g: text() }, invariants: { r: ['f', 'g'] } })), []);
});

test('the actions of the contract follow the same rules', () => {
  const op = (params) => surface({ ops: { 'module.add': params } });
  const module = { type: 'string', required: true };
  assert.deepEqual(ids(op({ module }), op({ module, phase: { type: 'string', required: true } })), ['op module.add.phase: new required param']);
  assert.deepEqual(ids(op({ module }), op({ module, phase: { type: 'string', required: false } })), []);
  assert.deepEqual(ids(op({ module }), op({ module: { type: 'object', required: true } })), ['op module.add.module: kind string → object']);
  assert.deepEqual(ids(op({ module: { type: 'string', required: false } }), op({ module })), ['op module.add.module: now required']);
  assert.deepEqual(ids(op({ module }), op({})), ['op module.add.module: removed']);
  assert.deepEqual(ids(op({ module }), surface()), ['op module.add: removed']);
});

test('an option or kind the gate does not know is an error, not a gap', () => {
  assert.throws(() => acceptedForm(number({ multipleOf: 3 })), /number.*multipleOf/);
  assert.throws(() => acceptedForm({ kind: 'tensor' }), /tensor/);
});

test('exemptions: needed, with a reason, and only for findings', () => {
  const baseline = surface({ fields: { f: text() } });
  const current = surface();
  const run = (exemptions, now = current) => checkCompat({ baseline, current: now, exemptions });
  assert.match(run([]).join(), /^m\/f: removed — /);
  assert.deepEqual(run([{ id: 'm/f: removed', reason: 'replaced by g' }]), []);
  assert.match(run([{ id: 'm/f: removed', reason: ' ' }]).join(), /exempt without a reason/);
  assert.match(run([{ id: 'm/f: removed', reason: 'x' }], baseline).join(), /exempt, but no finding/);
});

test('the snapshot belongs to the version of the app', () => {
  const found = checkCompat({ baseline: surface(), current: surface({ version: '1.1.0' }), exemptions: [] });
  assert.equal(found.length, 1);
  assert.match(found[0], /1\.0\.0.*1\.1\.0.*npm run api:baseline/);
});

test('the file stores repeated shapes once and reads back the same', () => {
  const shape = object({ title: text({ optional: true }), size: number({ min: 1 }) });
  const s = surface({ fields: { a: shape, b: list(shape), c: text() }, commands: { set: { v: shape } } });
  assert.equal(Object.keys(packSurface(s).defs).length, 1);
  assert.deepEqual(unpackSurface(packSurface(s)), s);
  const file = renderBaseline(s);
  assert.deepEqual(parseBaseline(file), s);
  assert.equal(file.split('\n').filter((l) => l.startsWith('"m":')).length, 1, 'one line per module');
});

/** A small app dir; files as { path: text }. */
function appDir(t, files) {
  const dir = mkdtempSync(join(tmpdir(), 'api-compat-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const core = (f) => JSON.stringify(pathToFileURL(join(APP, 'js/core', f)).href);
  const all = {
    'js/core/version.js': "export const VERSION = '9.9.9';\n",
    'js/core/api/api-contract.js': "export const OPS = { 'a.b': { params: { x: { type: 'string', required: true } }, result: {} } };\n",
    'js/core/model.js': `export * from ${core('model.js')};\n`,
    'package.json': '{"type":"module"}',
    ...files,
  };
  for (const [p, body] of Object.entries(all)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), body);
  }
  return dir;
}
/** From a module folder to `js/core`, for the sources written below. */
const CORE = '../../../core';
const MODEL = `import { defineModel, command, text, table, number } from '${CORE}/model.js';
export const SHARED = { w: number({ min: 1 }) };
export const M = defineModel({
  fields: { a: text(), hidden: text({ apiWrite: false }), t: table() },
  commands: { go: command({ params: { x: text() }, run() {} }), ui: command({ api: false, run() {} }) },
  invariants: { live: { fields: ['a'], test: () => true }, load: { fields: ['a'], test: () => true, onLoad: true } },
});
`;

test('the surface holds what a caller may write or call', async (t) => {
  const dir = appDir(t, {
    'js/modules/m/domain/model.js': MODEL,
    'js/modules/m/viewmodel/viewmodel.js': `import Alpine from 'no-such-package';
import { command, text, oneOf } from '${CORE}/model.js';
import { SHARED } from '../domain/model.js';
const optional = { optional: true };
const MODES = ['a', 'b'];
export default createModule({
  commands: {
    show: command({ params: { mode: oneOf(MODES), id: text(optional), w: SHARED.w }, run() { Alpine.x(); } }),
    ui: command({ api: false, params: { id: text() }, run() {} }),
    plain: command({ run() {} }),
  },
  asyncTasks: {
    load: asyncTask({ params: { url: text() }, async run() {} }),
    auto: asyncTask({ auto: true, async run() {} }),
  },
});
`,
  });
  const s = await readApiSurface(dir);
  assert.equal(s.version, '9.9.9');
  assert.deepEqual(s.ops, { 'a.b': { x: { type: 'string', required: true } } });
  assert.deepEqual(s.modules.m, {
    fields: { a: { kind: 'text' } },
    commands: {
      go: { x: { kind: 'text' } },
      load: { url: { kind: 'text' } },
      plain: {},
      show: { mode: { kind: 'oneOf', values: ['a', 'b'] }, id: { kind: 'text', optional: true }, w: { kind: 'number', min: 1 } },
    },
    invariants: { live: ['a'] },
  });
});

test('parameters that cannot be read are an error that names the command', async (t) => {
  const dir = appDir(t, {
    'js/modules/m/domain/model.js': MODEL,
    'js/modules/m/viewmodel/viewmodel.js': "export default createModule({ commands: { show: command({ params: { a: unknownThing() }, run() {} }) } });\n",
  });
  await assert.rejects(readApiSurface(dir), /m!show.*unknownThing/);
});

test('renewing compares first, needs a new version and empties the exemptions', () => {
  const old = surface({ fields: { f: text() } });
  const next = surface({ version: '1.1.0' });
  assert.throws(() => renewBaseline({ baseline: old, current: next, exemptions: [] }), /m\/f: removed/);
  assert.throws(() => renewBaseline({ baseline: old, current: surface(), exemptions: [] }), /VERSION/);
  const reason = [{ id: 'm/f: removed', reason: 'replaced' }];
  assert.deepEqual(parseBaseline(renewBaseline({ baseline: old, current: next, exemptions: reason })), next);
  const file = "/** Doc. */\nexport const API_COMPAT_EXEMPTIONS = [\n  { id: 'a', reason: 'b' },\n];\n";
  assert.equal(withoutExemptions(file), '/** Doc. */\nexport const API_COMPAT_EXEMPTIONS = [];\n');
  assert.throws(() => withoutExemptions('nothing'), /API_COMPAT_EXEMPTIONS/);
});

test('the app: every callable action of the registry is in the surface', async () => {
  const { modules } = await readApiSurface(APP);
  for (const [id, m] of Object.entries(modules)) {
    // The surface may hold more: the registry misses tasks that a viewmodel imports from another file.
    const missing = Object.keys(API_REGISTRY[id].actions).filter((n) => n !== 'read' && !n.endsWith('.cancel') && !m.commands[n]);
    assert.deepEqual(missing, [], id);
    assert.deepEqual(Object.keys(m.fields).sort(), [...API_REGISTRY[id].settable].sort(), id);
  }
});

test('the app: a call that was valid in the last release is still valid', async () => {
  const found = checkCompat({ baseline: readBaseline(BASELINE_FILE), current: await readApiSurface(APP), exemptions: API_COMPAT_EXEMPTIONS });
  assert.deepEqual(found, [], `\n${found.join('\n')}\n`);
});
