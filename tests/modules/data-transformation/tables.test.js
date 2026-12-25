/**
 * Data transformation: the linkable tables (domain/tables.js) — evaluated from
 * model and worksheet alone, with the numbers of the module's calculation.
 */
import { suite, test, assertDeepEqual, assertEqual } from '../../test-utils.js';
import tables, { shiftTable, statsExport } from '../../../js/modules/data-transformation/domain/tables.js';
import { State } from '../../../js/modules/data-transformation/domain/model.js';
import { analyze } from '../../../js/modules/data-transformation/domain/analyze.js';
import { derivedReader } from '../../../js/core/derived.js';
import { checkLinkable } from '../../helpers/row-names.js';
import { sheetSource } from '../../helpers/sheet-source.js';

const t = (/** @type {string} */ key) => key;
const REF = { instanceId: 'ws1', sheetId: 's1', columnId: 'c1' };
/** @param {'stats'|'shifted'} name @param {any[]} values @param {object} [over] fields of the model */
function build(name, values, over = {}) {
  const src = sheetSource({ c1: values });
  const model = Object.assign(new State(), { columnRef: REF, ...over });
  const table = tables[name]({ model, d: derivedReader(model, src, t), src, t, params: {} });
  return table && checkLinkable('data-transformation', name, table);
}
const plain = (/** @type {any} */ v) => JSON.parse(JSON.stringify(v));

suite('data-transformation — linkable tables', () => {
  test('statistics: one row per series, the transformation named, numbers of the calculation', () => {
    const table = build('stats', [1, 2, null, 3, 6], { currentTF: 'square' });
    assertDeepEqual(table?.columns.map((c) => c.key), ['series', 'transformation', 'n', 'mean', 'std', 'median', 'skewness', 'kurtosis', 'min', 'max']);
    const { result } = /** @type {any} */ (analyze([1, 2, null, 3, 6], { currentTF: 'square', params: plain(new State().params) }));
    const { original: o, transformed: s } = result;
    assertDeepEqual(table?.rows, [
      ['original', null, 4, 3, o.std, 2.5, o.skewness, o.kurtosis, 1, 6],
      ['transformed', 'tfSquare', 4, 12.5, s.std, 6.5, s.skewness, s.kurtosis, 1, 36],
    ]);
  });

  test('statistics name the transformation in effect when Box-Cox falls back', () => {
    assertEqual(build('stats', [0, 1, 2, 5, 9])?.rows[1][1], 'tfYeoJohnson');
  });

  test('shifted column: every row with its number', () => {
    const table = build('shifted', [5, null, 7, 9], { currentTF: 'shift', shiftRows: 1 });
    assertDeepEqual(table?.columns.map((c) => c.key), ['row', 'original', 'shifted']);
    assertDeepEqual(table?.rows, [[1, 5, null], [2, null, 5], [3, 7, null], [4, 9, 7]]);
  });

  test('each table exists for its own transformations only', () => {
    assertEqual(build('stats', [1, 2, 3], { currentTF: 'shift' }), null);
    assertEqual(build('shifted', [1, 2, 3], { currentTF: 'log' }), null);
  });

  test('no column, too few values and data outside the domain give no table', () => {
    assertEqual(build('stats', [1, 2, 3], { columnRef: null }), null);
    assertEqual(build('stats', [1, 2]), null);
    assertEqual(build('stats', [-1, 2, 3], { currentTF: 'log' }), null);
    assertEqual(build('shifted', [1, 2, 3], { currentTF: 'shift', shiftRows: 5 }), null);
  });

  test('the export keeps one row per statistic; without a result there is none', () => {
    const { result } = /** @type {any} */ (analyze([1, 2, 3, 6], { currentTF: 'square', params: plain(new State().params) }));
    const table = statsExport(result, t);
    assertDeepEqual(table?.columns.map((c) => c.label), ['statistic', 'original', 'transformed']);
    assertDeepEqual(table?.rows.map((r) => r[0]), ['common.sym.n', 'statMean', 'statStd', 'statMedian', 'statSkewness', 'statKurtosis', 'common.sym.min', 'common.sym.max']);
    assertDeepEqual(table?.rows.slice(0, 2), [['common.sym.n', 4, 4], ['statMean', 3, 12.5]]);
    assertEqual(statsExport(null, t), null);
    assertEqual(shiftTable(null, t), null);
  });
});
