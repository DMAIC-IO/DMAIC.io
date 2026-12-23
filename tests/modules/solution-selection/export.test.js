/** Solution selection: the matrix and the sensitivity as tables, the content as a tree. */
import { suite, test, assertDeepEqual, assertEqual } from '../../test-utils.js';
import { State } from '../../../js/modules/solution-selection/domain/model.js';
import { matrixTable, sensitivityTable, toRows, toTree } from '../../../js/modules/solution-selection/io/export.js';
import { checkTableDescriptor } from '../../../js/core/table-export/descriptor.js';
import { evaluate } from '../../../js/modules/solution-selection/domain/results.js';
import { sensitivity } from '../../../js/modules/solution-selection/domain/sensitivity.js';
import { W, P } from './fixtures.js';

const t = (/** @type {string} */ key, /** @type {any} */ p) => (p?.n ? `${key} ${p.n}` : key);
const model = (/** @type {any} */ m) => State.fromJSON(structuredClone(m));

suite('Solution selection — exports', () => {
  test('weighted sum: a row per criterion, then sum, share and rank as numbers', () => {
    const rows = toRows(model(W), t);
    assertDeepEqual(rows?.slice(0, 5), [
      ['criterion', 'kind', 'weight', 'Solution A', 'Solution B', 'Solution C'],
      ['Cost', 'kind_weighted', 8, 5, 7, 8],
      ['Time', 'kind_weighted', 10, 6, 9, 4],
      ['Effort', 'kind_weighted', 5, 8, 2, 6],
      ['rowSum', null, null, 140, 156, 134],
    ]);
    assertDeepEqual(rows?.[5], ['rowShare', null, null, 140 / 230, 156 / 230, 134 / 230]);
    assertDeepEqual(rows?.[6], ['rowRank', null, null, 2, 1, 3]);
  });

  test('Pugh: signs as numbers, must checks as text, counts in rows of their own', () => {
    assertDeepEqual(toRows(model(P), t)?.slice(1), [
      ['Safety', 'kind_must', null, 'check_met', 'check_met', 'check_failed'],
      ['Cost', 'kind_weighted', 8, null, 1, -1],
      ['Time', 'kind_weighted', 10, null, 1, 1],
      ['exportPlus', null, null, 0, 2, null],
      ['exportSame', null, null, 2, 0, null],
      ['exportMinus', null, null, 0, 0, null],
      ['rowNet', null, null, 0, 2, null],
      ['rowWeightedNet', null, null, 0, 18, null],
      ['rowRank', null, null, 2, 1, null],
    ]);
  });

  test('open ratings are empty, unnamed entries get their placeholder', () => {
    const rows = toRows(model({ ...W, criteria: [{ ...W.criteria[0], name: '' }], alternatives: [{ ...W.alternatives[0], name: '' }], scores: {} }), t);
    assertDeepEqual(rows?.[0].slice(3), ['unnamedAlternative 1']);
    assertDeepEqual(rows?.[1], ['unnamedCriterion 1', 'kind_weighted', 8, null]);
  });

  test('without criteria or solutions there is nothing to export', () => {
    assertEqual(toRows(new State(), t), null);
    assertEqual(matrixTable(new State(), t), null);
  });

  test('both table descriptors are valid', () => {
    for (const m of [W, P]) checkTableDescriptor(matrixTable(model(m), t));
    checkTableDescriptor(sensitivityTable(model(W), t));
    assertEqual(sensitivityTable(model(P), t), null);
  });

  test('sensitivity: weight and leaders in columns of their own', () => {
    assertDeepEqual(sensitivityTable(model(W), t)?.rows, [
      ['Cost', 8, ...rowOf('cost')],
      ['Time', 10, 5, 'Solution C', null, null],
      ['Effort', 5, null, null, 8, 'Solution A'],
    ]);
  });

  test('the tree holds the content and the result', () => {
    const m = model(W);
    const tree = /** @type {any} */ (toTree(m));
    assertEqual(tree._schema, undefined);
    assertDeepEqual(tree.scores, W.scores);
    assertDeepEqual(tree.result, JSON.parse(JSON.stringify(evaluate(m))));
    assertEqual(tree.sensitivity.length, 3);
  });
});

/** The flips of a criterion of fixture W as export cells. @param {string} id */
function rowOf(id) {
  const r = sensitivity(model(W))?.find((/** @type {any} */ x) => x.criterionId === id);
  return [r?.lower, r?.higher].flatMap((f) => (f ? [f.weight, f.leaderIds.map((/** @type {string} */ a) => `Solution ${a}`).join(', ')] : [null, null]));
}
