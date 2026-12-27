/**
 * Writes `v2.15.0-c1.json`: states and results of correlation, regression and
 * glm-regression on a linked table with a total row, by the code of 2.15.0.
 * Not part of the app or of a test run.
 *
 *   mkdir /tmp/v215 && git archive v2.15.0 js package.json | tar -x -C /tmp/v215
 *   node tests/fixtures/total-rows/write-c1.mjs /tmp/v215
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
const MODELS = {
  correlation: (await load('modules/correlation/domain/model.js')).State,
  regression: (await load('modules/regression/domain/model.js')).State,
  'glm-regression': (await load('modules/glm-regression/domain/model.js')).State,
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
const link = { id: 'link-1', source: 'src-1', table: 'stats', params: {}, lang: 'en' };
const columns = Object.entries(VALUES).map(([id, values]) => ({
  id, name: id, shortName: id, type: id === 'line' ? 'text' : 'numeric', unit: null, role: null, roleConfirmed: false,
  format: {}, meta: linkMeta(link, id, 'Source', 'ok'), values, valueCount: values.length,
}));
const src = {
  read: (/** @type {string} */ _id, /** @type {any} */ o = {}) => ({
    sheetId: 'sheet-1', sheets: [{ id: 'sheet-1', name: 'Linked' }], rowCount: 12,
    columns: columns.filter((c) => !o.columns || o.columns.includes(c.id)),
  }),
  list: () => [{ instanceId: 'ws-1', moduleId: 'worksheet', phase: 'data' }],
};
const ref = (/** @type {string} */ columnId) => ({ instanceId: 'ws-1', sheetId: 'sheet-1', columnId });
const key = (/** @type {string} */ id) => `ws-1|sheet-1|${id}`;

/** @type {[string, string, Record<string, any>][]} name, module, fields */
const CASES = [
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

const cases = CASES.map(([name, moduleId, fields]) => {
  const Model = /** @type {any} */ (MODELS)[moduleId];
  const model = Model.fromJSON({ ...new Model().toJSON(), ...fields });
  return { name, moduleId, state: model.toJSON(), results: resultsOf(moduleId, { evaluateDerived, regression, glm }, model, src) };
});
const out = resolve(import.meta.dirname, 'v2.15.0-c1.json');
writeFileSync(out, `${JSON.stringify({ writtenBy: 'v2.15.0', totalRow: 4, columns, cases }, null, 1)}\n`);
console.log(out);
