/**
 * Response optimization: the linkable tables (domain/tables.js) — keys, raw
 * values and the note while the optimum does not belong to the inputs.
 */
import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import tables from '../../../js/modules/response-optimization/domain/tables.js';
import { State } from '../../../js/modules/response-optimization/domain/model.js';
import { optimize } from '../../../js/modules/response-optimization/domain/optimize.js';
import { readOwners } from '../../../js/modules/response-optimization/domain/models.js';
import { checkLinkable } from '../../helpers/row-names.js';
import { derivedReader } from '../../../js/core/derived.js';
import { setFields } from '../../../js/core/model.js';
import { ownersSource, docWithModels } from './owners.js';

const CTX = { cycle: 'dmaic', confidenceLevel: 95, power: 80 };
const t = (key) => key;
const NAMES = ['optimum', 'predictions'];

const rec = (id) => ({
  id, name: `Model ${id}`, termSet: ['Intercept', 'A', 'B'], coef: [1, 2, 3], df: 5, rSqAdj: 0.9, lofPValue: null,
  factorSpec: [{ name: 'A', low: 0, high: 1 }, { name: 'B', low: 0, high: 2 }],
  spec: {
    predictors: [{ id: 'A', kind: 'continuous' }, { id: 'B', kind: 'continuous' }],
    terms: [{ id: 'A', factors: [{ id: 'A', degree: 1 }] }, { id: 'B', factors: [{ id: 'B', degree: 1 }] }],
  },
  dataSnapshot: { X: [[0, 0], [1, 2]], y: [4, 10, 7], factorSpec: [{ name: 'A', low: 0, high: 1 }, { name: 'B', low: 0, high: 2 }], termSet: ['Intercept', 'A', 'B'] },
});
const SRC = ownersSource(docWithModels([rec('m1')]));

const make = (json = {}) => State.fromJSON({ _schema: { version: '1.0' }, specs: { m1: { selected: true } }, ...json }, { context: CTX });
const run = (m, src = SRC) => {
  const { records } = readOwners(src);
  setFields(m, { optimization: JSON.parse(JSON.stringify(optimize(records, derivedReader(m, src, t)('effectiveSpecs')))) });
};
const build = (m, name, src = SRC) => {
  const d = tables[name]({ model: m, d: derivedReader(m, src, t), src, t, params: {} });
  return d && checkLinkable('response-optimization', name, d);
};
const notes = (m, src) => NAMES.map((name) => [...new Set(build(m, name, src).rows.map((r) => r.at(-1)))]);

suite('response-optimization linkable tables', () => {
  test('no result before the first run', () => {
    for (const name of NAMES) assertEqual(build(make(), name), null, name);
  });

  test('raw values of the run, the note last and empty', () => {
    const m = make();
    run(m);
    const r = m.optimization.result;
    const optimum = build(m, 'optimum');
    assertDeepEqual(optimum.columns.map((c) => [c.key, c.type]), [['factor', 'text'], ['value', 'numeric'], ['note', 'text']]);
    assertDeepEqual(optimum.rows, [['A', r.xOpt[0], null], ['B', r.xOpt[1], null]]);
    const predictions = build(m, 'predictions');
    assertDeepEqual(predictions.columns.map((c) => c.key), ['model', 'prediction', 'desirability', 'note']);
    assertDeepEqual(predictions.rows, [['Model m1', r.yPredictions[0], r.dPerResponse[0], null]]);
  });

  test('a changed specification fills the note and keeps numbers and title; a new run empties it', () => {
    const m = make();
    run(m);
    const before = NAMES.map((name) => build(m, name));
    m.setSpec({ modelId: 'm1', key: 'upper', value: 20 });
    assertDeepEqual(notes(m), [['resultStaleSpecs'], ['resultStaleSpecs']]);
    NAMES.forEach((name, i) => {
      const d = build(m, name);
      // The title names the sheet for good, so it does not say "outdated".
      assertEqual(d.title, before[i].title, name);
      assertDeepEqual(d.columns, before[i].columns, name);
      assertDeepEqual(d.rows.map((r) => r.slice(0, -1)), before[i].rows.map((r) => r.slice(0, -1)), name);
    });
    run(m);
    assertDeepEqual(notes(m), [[null], [null]]);
  });

  test('a model that is gone or has changed is named in the note', () => {
    const m = make();
    run(m);
    assertDeepEqual(notes(m, ownersSource(docWithModels([]))), [['resultStale'], ['resultStale']]);
    assertDeepEqual(notes(m, ownersSource(docWithModels([{ ...rec('m1'), coef: [1, 2, 4] }]))), [['resultStaleModels'], ['resultStaleModels']]);
  });

  test('a level among the settings makes the value column text, a missing number is null', () => {
    const result = { xOpt: [1.23456789, 'high'], yPredictions: [null], dPerResponse: [0.5], D: 0.5, factorNames: ['A', 'B'], modelNames: ['Model m1'], iter: 2 };
    const m = make({ optimization: { modelRefs: ['m1'], result } });
    const d = build(m, 'optimum');
    assertEqual(d.columns[1].type, 'text');
    assertDeepEqual(d.rows.map((r) => r[1]), [1.23456789, 'high']);
    assertEqual(build(m, 'predictions').rows[0][1], null);
  });
});
