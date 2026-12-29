/**
 * Modules whose results depend on `includeTotals` (core/include-totals.js):
 * their examples are new analyses, and every place that creates an instance
 * with a ready state is known. A stored state of an older version without the
 * field counts the total rows, so an example or a creator that writes such a
 * form would show another number than the same analysis made by hand.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { evaluateDerived } from '../../js/core/derived.js';
import { rewriteColumnRefs } from '../../js/core/model.js';
import { storedSource } from '../../tests/helpers/stored-source.js';

const APP = new URL('../../', import.meta.url);
const MODULES = new URL('js/modules/', APP);
const read = (/** @type {URL} */ url) => readFileSync(url, 'utf8');
const json = (/** @type {URL} */ url) => JSON.parse(read(url));
const plain = (/** @type {any} */ v) => JSON.parse(JSON.stringify(v));

/** The modules with the field. */
const IDS = readdirSync(MODULES).filter((id) => {
  const model = new URL(`${id}/domain/model.js`, MODULES);
  return existsSync(model) && /^\s*includeTotals: boolean\(/m.test(read(model));
}).sort();

/** The version before the field came, for comparing an example with its older form. */
const VERSION_BEFORE = {
  'attribute-capability': '1.0', 'attribute-test': '1.0', boxplot: '1.1', 'contour-plot': '1.2', correlation: '1.0', 'distribution-fit': '1.0', 'dot-plot': '1.0',
  'glm-regression': '1.0', histogram: '2.1', 'hypothesis-test': '1.1', 'individual-value-plot': '1.1', 'multi-vari': '1.0', 'outlier-test': '1.0',
  'probability-plot': '1.1', 'process-capability': '1.1', regression: '1.0', resampling: '1.1',
};

test('the modules with the field are the ones compared here', () => {
  assert.deepEqual(IDS, Object.keys(VERSION_BEFORE).sort());
});

/** The examples of a module: its own and those of the shared catalog. @param {string} id @returns {{ example: string, file: string, examples: URL }[]} */
function examplesOf(id) {
  const own = new URL(`${id}/resources/examples/`, MODULES);
  const shared = new URL('examples/', APP);
  const list = existsSync(own) ? json(new URL('examples.json', own)).examples.map((/** @type {any} */ e) => ({ example: e.id, file: e.file, examples: own })) : [];
  for (const e of json(new URL('index.json', shared)).examples) {
    // Values of a CSV file or a generator have a test of their own below.
    if (e.modules?.[0] === id && e.file?.endsWith('.json')) list.push({ example: e.id, file: e.file, examples: shared });
  }
  assert.ok(list.length > 0, `${id}: has an example`);
  return list;
}

/** The translation of an example file into the state of the model, as the module does it. @param {string} id */
async function exampleForm(id) {
  const file = new URL(`${id}/io/example.js`, MODULES);
  return existsSync(file) ? (await import(file.href)).fromExample : (/** @type {any} */ data) => data;
}

/** Results that are no derivation of the model: the run of multi-vari. @param {string} id */
async function runOf(id) {
  if (id !== 'multi-vari') return () => null;
  const { analyze } = await import(new URL(`${id}/domain/analysis.js`, MODULES).href);
  const { readInputs, inputColumns } = await import(new URL(`${id}/domain/inputs.js`, MODULES).href);
  return (/** @type {any} */ m, /** @type {any} */ src) => analyze(readInputs(m, inputColumns(m, src)));
}

// The histogram has no example of its own, it opens those of other modules (test below).
for (const id of IDS.filter((i) => i !== 'histogram')) {
  for (const { example, file, examples } of examplesOf(id)) {
    test(`${id}: example ${example} is a new analysis with the numbers of its older form`, async () => {
      const { State } = await import(new URL(`${id}/domain/model.js`, MODULES).href);
      const { sourceWorksheetFile, ...data } = json(new URL(file, examples));
      // An example with typed numbers has no worksheet and no column: it counts as new in every form.
      const sheet = sourceWorksheetFile?.startsWith('shared/') ? new URL(`examples/${sourceWorksheetFile}`, APP) : new URL(sourceWorksheetFile ?? file, examples);
      const src = storedSource(sourceWorksheetFile ? { ws1: json(sheet) } : {});
      const formOf = await exampleForm(id);
      const load = (/** @type {any} */ state) => State.fromJSON(rewriteColumnRefs(State, formOf(plain(state)), '__source__', 'ws1'));
      const run = await runOf(id);
      const results = (/** @type {any} */ m) => plain([evaluateDerived(m, src, undefined, (/** @type {string} */ k) => k), run(m, src)]);

      const now = load(data);
      assert.equal(now.includeTotals, false);

      const { includeTotals: _new, ...older } = data;
      // A file without a version has the oldest form and goes through the whole chain.
      const before = load(data._schema ? { ...older, _schema: { ...data._schema, version: /** @type {any} */ (VERSION_BEFORE)[id] } } : older);
      assert.equal(before.includeTotals, Boolean(sourceWorksheetFile), 'the older form with columns is an existing analysis');
      assert.deepEqual(results(now), results(before));
    });
  }
}

test('histogram: the examples of other modules open as new charts with the numbers of their older form', async () => {
  const { State } = await import(new URL('histogram/domain/model.js', MODULES).href);
  const formOf = await exampleForm('histogram');
  const shared = new URL('examples/', APP);
  let checked = 0;
  for (const e of json(new URL('index.json', shared)).examples) {
    if (!e.modules?.includes('histogram') || !e.file?.endsWith('.json')) continue;
    const { sourceWorksheetFile, ...data } = json(new URL(e.file, shared));
    const src = storedSource(sourceWorksheetFile ? { ws1: json(new URL(sourceWorksheetFile, shared)) } : {});
    const form = formOf(plain(data), e, { csvToWorksheet: () => null });
    const load = (/** @type {any} */ state) => State.fromJSON(rewriteColumnRefs(State, plain(state), '__source__', 'ws1'));
    const results = (/** @type {any} */ m) => plain(evaluateDerived(m, src, undefined, (/** @type {string} */ k) => k));
    const { includeTotals, ...older } = form;
    assert.equal(includeTotals, false, e.id);
    assert.equal(load(form).includeTotals, false, e.id);
    assert.deepEqual(results(load(form)), results(load(older)), e.id);
    checked += form.datasets ? 1 : 0;
  }
  assert.ok(checked > 0, 'an example with a column');
});

test('process-capability: values of a CSV file are a new analysis', async () => {
  const { State } = await import(new URL('process-capability/domain/model.js', MODULES).href);
  const data = (await exampleForm('process-capability'))({ columns: [{ values: [1, 2, 3] }] }, { title: { en: 'CSV' } });
  const m = State.fromJSON(data);
  assert.deepEqual([m.includeTotals, plain(m.embeddedValues)], [false, [1, 2, 3]]);
});

/**
 * Files that create an instance with a ready state, and the modules they
 * create. A new file or target fails here until it is clear whether its states
 * are new analyses (`includeTotals: false`) or need no field.
 */
const CREATORS = {
  // The worksheet of an example; the caller names the module.
  'core/examples-registry.js': ['worksheet'],
  'modules/control-plan/viewmodel/example.js': ['control-chart'],
  // Saved models without a chosen column: off, because no column is chosen (test below).
  'modules/response-optimization/viewmodel/viewmodel.js': ['regression'],
  // `module.add` and `instance.set`: new by itself, no stored state.
  'modules/chart-suggestion/viewmodel/viewmodel.js': 'fillInstance',
  'modules/worksheet/viewmodel/suggestion.js': 'fillInstance',
};

test('every caller of provisionInstance and fillInstance is known', () => {
  /** @type {Record<string, any>} */
  const found = {};
  for (const dir of ['core', 'dialogs', 'modules', 'pages', 'startup', 'ui', 'widgets']) {
    const root = new URL(`js/${dir}/`, APP);
    if (!existsSync(root)) continue;
    for (const name of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
      if (!name.endsWith('.js')) continue;
      const code = read(new URL(name, root)).replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');
      const file = `${dir}/${name.replaceAll('\\', '/')}`;
      const created = [...code.matchAll(/(?<!function )\bprovisionInstance\(\s*\w+,\s*\{\s*moduleId: ('[\w-]+'|\w+)/g)].map((m) => m[1].replaceAll("'", ''));
      const calls = [...code.matchAll(/(?<!function )\bprovisionInstance\(/g)].length;
      assert.equal(created.length, calls, `${file}: name the module in the call of provisionInstance`);
      if (calls > 0) found[file] = [...new Set(created)];
      else if (/(?<!function )\bfillInstance\(/.test(code)) found[file] = 'fillInstance';
    }
  }
  assert.deepEqual(found, CREATORS);
});

test('a saved model of a response optimization example is a regression without column: totals off, nothing else changes', async () => {
  const { exampleParts } = await import(new URL('response-optimization/domain/example.js', MODULES).href);
  const { State } = await import(new URL('regression/domain/model.js', MODULES).href);
  const examples = new URL('response-optimization/resources/examples/', MODULES);
  let owners = 0;
  for (const { file } of json(new URL('examples.json', examples)).examples) {
    for (const owner of exampleParts(json(new URL(file, examples))).owners) {
      const m = State.fromJSON(plain(owner.state));
      assert.equal(m.includeTotals, false);
      assert.deepEqual(plain(m.modelRecord), owner.state.modelRecord);
      owners += 1;
    }
  }
  assert.ok(owners > 0, 'an example with saved models');
});
