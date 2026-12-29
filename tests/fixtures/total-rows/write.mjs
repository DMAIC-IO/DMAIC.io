/**
 * Writes `v2.15.0-c1.json` (correlation, regression, glm-regression),
 * `v2.15.0-c2.json` (hypothesis-test, outlier-test, attribute-test,
 * resampling), `v2.15.0-c3.json` (process-capability, attribute-capability,
 * multi-vari, contour-plot, distribution-fit) and `v2.15.0-b.json` (boxplot,
 * histogram, dot-plot, individual-value-plot, probability-plot): states and
 * results on a linked table with a total row, by the code of 2.15.0.
 * Not part of the app or of a test run.
 *
 *   mkdir /tmp/v215 && git archive v2.15.0 js package.json | tar -x -C /tmp/v215
 *   node tests/fixtures/total-rows/write.mjs /tmp/v215
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { resultsOf } from './results-of.js';

const root = resolve(process.argv[2]);
const load = (/** @type {string} */ file) => import(pathToFileURL(resolve(root, 'js', file)).href);
const { linkMeta } = await load('core/table-link/link-meta.js');
const { evaluateDerived } = await load('core/derived.js');
const regression = {
  ...await load('modules/regression/domain/analyze.js'), ...await load('modules/regression/domain/record.js'),
  ...await load('modules/regression/domain/design-preset.js'),
};
const glm = { ...await load('modules/glm-regression/domain/analyze.js'), ...await load('modules/glm-regression/domain/record.js') };
const permutation = {
  ...await load('modules/hypothesis-test/domain/permutation.js'),
  permutationInput: (await load('modules/hypothesis-test/domain/model.js')).permutationInput,
};
const resampling = await load('modules/resampling/domain/analyze.js');
const { columnValues } = await load('core/source-columns.js');
const capability = await load('modules/process-capability/domain/analyze.js');
const multiVari = { ...await load('modules/multi-vari/domain/analysis.js'), ...await load('modules/multi-vari/domain/inputs.js') };
const { sourceColumns } = await load('core/source-columns.js');
const charts = {
  ...await load('core/chart/histogram-series.js'), ...await load('core/chart/histogram-series-draw.js'), ...await load('core/chart/dot-stacks.js'),
  ...await load('core/chart/types/probability-plot.js'),
  boxplot: await load('modules/boxplot/domain/groups.js'), values: await load('core/value-groups.js'),
  histogram: await load('modules/histogram/domain/analyze.js'), probability: await load('modules/probability-plot/domain/series.js'),
};
const { runJobSync } = await load('engines/resampling-engine.js');
const MODELS = {
  correlation: (await load('modules/correlation/domain/model.js')).State,
  regression: (await load('modules/regression/domain/model.js')).State,
  'glm-regression': (await load('modules/glm-regression/domain/model.js')).State,
  'hypothesis-test': (await load('modules/hypothesis-test/domain/model.js')).State,
  'outlier-test': (await load('modules/outlier-test/domain/model.js')).State,
  'attribute-test': (await load('modules/attribute-test/domain/model.js')).State,
  resampling: (await load('modules/resampling/domain/model.js')).State,
  'process-capability': (await load('modules/process-capability/domain/model.js')).State,
  'attribute-capability': (await load('modules/attribute-capability/domain/model.js')).State,
  'multi-vari': (await load('modules/multi-vari/domain/model.js')).State,
  'contour-plot': (await load('modules/contour-plot/domain/model.js')).State,
  'distribution-fit': (await load('modules/distribution-fit/domain/model.js')).State,
  boxplot: (await load('modules/boxplot/domain/model.js')).State,
  histogram: (await load('modules/histogram/domain/model.js')).State,
  'dot-plot': (await load('modules/dot-plot/domain/model.js')).State,
  'individual-value-plot': (await load('modules/individual-value-plot/domain/model.js')).State,
  'probability-plot': (await load('modules/probability-plot/domain/model.js')).State,
};

/** Row 4 is the total of the linked table; it stands between the items on purpose. */
const VALUES = {
  line: ['A', 'B', 'A', 'B', 'Total', 'A', 'B', 'A', 'B', 'A', 'B', 'A'],
  x: [1, 2, 3, 4, 66, 5, 6, 7, 8, 9, 10, 11],
  z: [4, 9, 2, 7, 60, 5, 8, 1, 6, 3, 10, 5],
  y: [2.1, 4.3, 5.8, 8.4, 131.2, 9.7, 12.5, 13.6, 16.4, 17.7, 20.9, 19.8],
  defects: [1, 2, 2, 4, 58, 3, 6, 5, 8, 7, 11, 9],
  ok: [0, 0, 1, 0, 1, 0, 1, 0, 1, 1, 1, 1],
};
/** More columns for the tests on two and more samples, on counts and on pass/fail values. */
const MORE_VALUES = {
  shift: ['early', 'early', 'late', 'late', 'early', 'early', 'late', 'late', 'early', 'late', 'early', 'late'],
  after: [0, 1, 1, 1, 1, 0, 1, 1, 0, 1, 1, 1],
};
const link = { id: 'link-1', source: 'src-1', table: 'stats', params: {}, lang: 'en' };
const columnsOf = (/** @type {Record<string, any[]>} */ table) => Object.entries(table).map(([id, values]) => ({
  id, name: id, shortName: id, type: ['line', 'shift'].includes(id) ? 'text' : 'numeric', unit: null, role: null, roleConfirmed: false,
  format: {}, meta: linkMeta(link, id, 'Source', 'ok'), values, valueCount: values.length,
}));
const sourceOf = (/** @type {any[]} */ columns) => ({
  read: (/** @type {string} */ _id, /** @type {any} */ o = {}) => ({
    sheetId: 'sheet-1', sheets: [{ id: 'sheet-1', name: 'Linked' }], rowCount: 12,
    columns: columns.filter((c) => !o.columns || o.columns.includes(c.id)),
  }),
  list: () => [{ instanceId: 'ws-1', moduleId: 'worksheet', phase: 'data' }],
});
const ref = (/** @type {string} */ columnId) => ({ instanceId: 'ws-1', sheetId: 'sheet-1', columnId });
const key = (/** @type {string} */ id) => `ws-1|sheet-1|${id}`;

/** @type {[string, string, Record<string, any>][]} name, module, fields */
const C1 = [
  ['pair', 'correlation', { colRefs: [ref('x'), ref('y')] }],
  ['pair with time lag', 'correlation', { colRefs: [ref('x'), ref('y')], lagAnalysis: true, maxLag: 3 }],
  ['matrix', 'correlation', { colRefs: [ref('x'), ref('z'), ref('y')], matrixMethod: 'spearman' }],
  ['linear', 'regression', { colRefs: [ref('x')], yRef: ref('y') }],
  ['quadratic, two factors', 'regression', { colRefs: [ref('x'), ref('z')], yRef: ref('y'), polyDegree: 2, excludedTerms: ['x²'] }],
  ['text factor, centred', 'regression', { colRefs: [ref('x'), ref('line')], yRef: ref('y'), centerPredictors: 'mean' }],
  ['power, two single models', 'regression', { colRefs: [ref('x'), ref('z')], yRef: ref('y'), regType: 'power', activeXKey: key('z') }],
  ['open design preset', 'regression', { colRefs: [ref('x'), ref('z')], yRef: ref('y'), pendingDesignTerms: ['M0', 'M1', 'I0_1'], activeImportSource: { experimentId: 'p1', sourceColumn: 'y', transform: 'identity' } }],
  ['poisson with text factor', 'glm-regression', { colRefs: [ref('x'), ref('line')], yRef: ref('defects'), method: 'poisson' }],
  ['logistic', 'glm-regression', { colRefs: [ref('z')], yRef: ref('ok') }],
];

const two = { colRef1: ref('x'), colRef2: ref('y') };
/** Limits, a target and a seed, so that every kind has a result. */
const mean = { category: 'mean', testType: 'two', ...two };
const boot = { B: 1000, colRef1: ref('x'), colRef2: ref('y') };
const attribute = (/** @type {string} */ testKind, /** @type {any} */ refs, more = {}) => ({ testKind, inputMode: 'columns', colRefs: refs, ...more });
/** @type {typeof C1} */
const C2 = [
  ['mean, one sample', 'hypothesis-test', { ...mean, testType: 'one', targetValue: '5', permutationCheck: true, permutationB: 1000, bayesView: true }],
  ['mean, two samples', 'hypothesis-test', { ...mean, permutationCheck: true, permutationB: 1000, targetValue: '0', bayesView: true }],
  ['mean, paired', 'hypothesis-test', { ...mean, testType: 'paired', permutationCheck: true, permutationB: 1000, bayesView: true }],
  ['mean, three samples', 'hypothesis-test', { ...mean, testType: 'k', colRefsK: [ref('x'), ref('y'), ref('z')], permutationCheck: true, permutationB: 1000 }],
  ['variance, two samples', 'hypothesis-test', { ...two, category: 'variance', testType: 'two' }],
  ['variance, three samples', 'hypothesis-test', { category: 'variance', testType: 'k', colRefsK: [ref('x'), ref('y'), ref('z')] }],
  ['equivalence, two samples', 'hypothesis-test', { ...two, category: 'equivalence', testType: 'two', targetValue: '0', equivDelta: 5 }],
  ['equivalence, paired', 'hypothesis-test', { ...two, category: 'equivalence', testType: 'paired', equivDelta: 8 }],
  ['all methods', 'outlier-test', { colRef: ref('y') }],
  ['one proportion', 'attribute-test', attribute('one', { response: ref('ok') })],
  ['two proportions', 'attribute-test', attribute('two', { response: ref('ok'), group: ref('shift') }, { bayesView: true })],
  ['equivalence of two proportions', 'attribute-test', attribute('equiv', { response: ref('ok'), group: ref('shift') }, { equiv: { samples: 2, symmetric: true, delta: 0.3, lower: null, upper: null } })],
  ['McNemar', 'attribute-test', attribute('mcnemar', { before: ref('ok'), after: ref('after') })],
  ['one rate', 'attribute-test', attribute('rate1', { counts: ref('defects') }, { rate: 4 })],
  ['two rates', 'attribute-test', attribute('rate2', { counts: ref('defects'), group: ref('shift') })],
  ['association', 'attribute-test', attribute('assoc', { rowVar: ref('ok'), colVar: ref('shift') })],
  ['one sample', 'resampling', { ...boot, mode: 'one' }],
  ['two samples', 'resampling', { ...boot, mode: 'two' }],
  ['paired', 'resampling', { ...boot, mode: 'paired' }],
  ['three samples', 'resampling', { ...boot, mode: 'k', colRefsK: [ref('x'), ref('y'), ref('z')] }],
];

const factors = (/** @type {string[]} */ ...ids) => ids.map((id, i) => ({ id: `f${i + 1}`, ref: ref(id) }));
const limits = { lsl: 0, usl: 150, target: 60 };
/** @type {typeof C1} */
const C3 = [
  ['individual values', 'process-capability', { columnRef: ref('y'), params: limits }],
  ['subgroups of three', 'process-capability', { columnRef: ref('y'), params: { ...limits, subgroupSize: 3 } }],
  ['subgroups by column', 'process-capability', { columnRef: ref('y'), subgroupColumnRef: ref('shift'), params: { ...limits, subgroupMode: 'column' } }],
  ['Weibull distribution', 'process-capability', { columnRef: ref('y'), params: { ...limits, target: null, evaluation: 'weibull' } }],
  ['Box-Cox', 'process-capability', { columnRef: ref('y'), params: { ...limits, lsl: 1, evaluation: 'boxcox', boxcoxLambda: 0.5 } }],
  ['defects, size by column', 'attribute-capability', { kind: 'defects', countRef: ref('defects'), sizeRef: ref('x'), target: { defectives: null, defects: 1 } }],
  ['defects, constant size', 'attribute-capability', { kind: 'defects', countRef: ref('defects'), sizeMode: 'constant', constantSize: { defectives: null, defects: 2.5 } }],
  ['defectives, constant size, Bayes view', 'attribute-capability', { countRef: ref('defects'), sizeMode: 'constant', constantSize: { defectives: 100, defects: null }, bayesView: true }],
  ['nested', 'multi-vari', { measurement: ref('y'), factors: factors('line', 'shift') }],
  ['crossed', 'multi-vari', { measurement: ref('y'), factors: factors('shift', 'ok'), modelForm: 'crossed' }],
  ['nested, REML', 'multi-vari', { measurement: ref('y'), factors: factors('shift', 'line'), estimator: 'reml' }],
  ['measured points', 'contour-plot', { datasets: [{ x: ref('x'), y: ref('z'), z: ref('y') }] }],
  ['continuous', 'distribution-fit', { columnRef: ref('y'), dataType: 'continuous' }],
  ['discrete', 'distribution-fit', { columnRef: ref('defects'), dataType: 'discrete' }],
];

const pick = (/** @type {string|undefined} */ id) => (id ? ref(id) : null);
/** Rows of `datasets`: a value column and an optional group column; the second row carries an id, as after a chart edit. */
const rows = (/** @type {string[][]} */ ...list) => ({ datasets: list.map(([value, group], i) => ({ value: ref(value), group: pick(group), ...(i === 1 && { id: 'row-2' }) })) });
const rows3 = (/** @type {string[][]} */ ...list) => ({ datasets: list.map(([value, ...g], i) => ({ value: ref(value), group: pick(g[0]), group2: pick(g[1]), group3: pick(g[2]), ...(i === 1 && { id: 'row-2' }) })) });
const refs = (/** @type {string[][]} */ ...list) => ({ datasets: list.map(([value, group], i) => ({ valueRef: ref(value), groupRef: pick(group), ...(i === 1 && { id: 'row-2' }) })) });
/** @type {typeof C1} */
const B = [
  ['one column', 'boxplot', rows(['y'])],
  ['two columns', 'boxplot', rows(['y'], ['z'])],
  ['group column with a level only the total has', 'boxplot', rows(['y', 'line'])],
  ['group column', 'boxplot', { ...rows(['y', 'shift'], ['x']), confLevel: 90 }],
  ['one column', 'histogram', refs(['y'])],
  ['two columns, own class width', 'histogram', { ...refs(['y'], ['z']), binMode: 'manual', binWidth: 8 }],
  ['two columns, log axis', 'histogram', { ...refs(['y'], ['z']), histogramChart: { axisFormat: { xScale: 'log10' } } }],
  ['group column with a level only the total has', 'histogram', refs(['y', 'line'])],
  ['group column', 'histogram', refs(['y', 'shift'], ['x'])],
  ['one column', 'dot-plot', rows3(['y'])],
  ['two columns, own class width', 'dot-plot', { ...rows3(['y'], ['z']), chart: { binWidth: 5 } }],
  ['group column', 'dot-plot', rows3(['y', 'line'])],
  ['two group columns', 'dot-plot', rows3(['y', 'shift', 'ok'], ['x'])],
  ['one column', 'individual-value-plot', rows3(['y'])],
  ['two columns', 'individual-value-plot', rows3(['y'], ['z'])],
  ['group column', 'individual-value-plot', rows3(['y', 'line'])],
  ['three group columns', 'individual-value-plot', rows3(['y', 'shift', 'ok', 'after'], ['x'])],
  ['one column', 'probability-plot', refs(['y'])],
  ['two columns', 'probability-plot', refs(['y'], ['z'])],
  ['group column with a level only the total has', 'probability-plot', refs(['y', 'line'])],
  ['group column', 'probability-plot', refs(['y', 'shift'], ['x'])],
];

/** The run a user starts: its result is stored and must stay valid. @param {any} model @param {any} src @param {string} moduleId */
function run(model, src, moduleId) {
  const state = model.toJSON();
  if (moduleId === 'hypothesis-test' && state.permutationCheck) {
    const input = permutation.permutationInput(model, src);
    const job = permutation.permutationJob(input);
    state.permutationResult = permutation.summarizePermutation(job, runJobSync(job), permutation.permutationHash(input));
  }
  if (moduleId === 'resampling') {
    const inputs = resampling.readInputs(model, (/** @type {any} */ r) => columnValues(src, r));
    const outcomes = resampling.buildJobs(state, inputs).map((/** @type {any} */ { role, job }) => ({ role, result: runJobSync(job) }));
    const labels = (state.mode === 'k' ? state.colRefsK : [state.colRef1, state.colRef2]).map((/** @type {any} */ r) => r.columnId);
    state.result = resampling.summarize(state, inputs, outcomes, resampling.computeInputsHash(state, inputs), labels);
  }
  return JSON.parse(JSON.stringify(state));
}

for (const [part, CASES, columns] of /** @type {[string, typeof C1, any[]][]} */ ([
  ['c1', C1, columnsOf(VALUES)], ['c2', C2, columnsOf({ ...VALUES, ...MORE_VALUES })], ['c3', C3, columnsOf({ ...VALUES, ...MORE_VALUES })],
  ['b', B, columnsOf({ ...VALUES, ...MORE_VALUES })],
])) {
  const src = sourceOf(columns);
  const code = { evaluateDerived, regression, glm, resampling, columnValues, capability, multiVari, sourceColumns, charts };
  const cases = CASES.map(([name, moduleId, fields]) => {
    const Model = /** @type {any} */ (MODELS)[moduleId];
    const base = new Model().toJSON();
    const colRefs = moduleId === 'attribute-test' ? { colRefs: { ...base.colRefs, ...fields.colRefs } } : {};
    const { rate, ...rest } = fields;
    if (rest.params) rest.params = { ...base.params, ...rest.params };
    const summary = rate ? { summary: { ...base.summary, lambda0: rate } } : {};
    const model = Model.fromJSON(run(Model.fromJSON({ ...base, ...rest, ...colRefs, ...summary }), src, moduleId));
    return { name, moduleId, state: model.toJSON(), results: resultsOf(moduleId, code, model, src) };
  });
  const out = resolve(import.meta.dirname, `v2.15.0-${part}.json`);
  writeFileSync(out, `${JSON.stringify({ writtenBy: 'v2.15.0', totalRow: 4, columns, cases }, null, 1)}\n`);
  console.log(out);
}
