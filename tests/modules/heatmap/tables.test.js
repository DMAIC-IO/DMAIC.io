/**
 * Heatmap: the linkable table (domain/tables.js) — keys, raw values, no
 * table without data.
 */
import { suite, test, assertDeepEqual, assertEqual } from '../../test-utils.js';
import tables from '../../../js/modules/heatmap/domain/tables.js';
import { State } from '../../../js/modules/heatmap/domain/model.js';
import { checkTableDescriptor } from '../../../js/core/table-export/descriptor.js';
import { derivedReader } from '../../../js/core/derived.js';
import { sheetSource } from '../../helpers/sheet-source.js';

const ref = (c) => ({ instanceId: 'ws1', sheetId: 's1', columnId: c });
const SRC = sheetSource({
  cx: ['A', 'B', 'A', 'C', 'B', 'A'],
  cy: [10, 5, 20, 1, 2.5, 4],
  cg: ['W1', 'W2', 'W1', 'W2', 'W1', 'W2'],
}, { types: { cx: 'text', cg: 'text' } });
const t = (key) => key;

const build = (row, over = {}, src = SRC) => {
  const model = State.fromJSON({ ...new State().toJSON(), datasets: [row], ...over });
  const table = tables.stats({ model, d: derivedReader(model, src, t), src, t, params: {} });
  return table && checkTableDescriptor(table);
};
const keys = (table) => table.columns.map((c) => c.key);

suite('heatmap linkable tables', () => {
  test('counts per level with totals; the corner names both columns', () => {
    const table = build({ x: ref('cx'), g: ref('cg'), v: null });
    assertDeepEqual(keys(table), ['level', 'x:A', 'x:B', 'x:C', 'total']);
    assertEqual(table.columns[0].label, 'cg \\ cx');
    assertDeepEqual(table.rows, [['W1', 2, 1, 0, 3], ['W2', 1, 1, 1, 3], ['statTotal', 3, 2, 1, 6]]);
  });

  test('means have no totals; an empty cell stays empty', () => {
    const table = build({ x: ref('cx'), g: ref('cg'), v: ref('cy') }, { aggregation: 'mean' });
    assertDeepEqual(keys(table), ['level', 'x:A', 'x:B', 'x:C']);
    assertDeepEqual(table.rows, [['W1', 15, 2.5, null], ['W2', 4, 5, 1]]);
  });

  test('a level named like the total keeps a key of its own', () => {
    const src = sheetSource({ cx: ['total', 'level'], cg: ['W1', 'W1'] }, { types: { cx: 'text', cg: 'text' } });
    const all = keys(build({ x: ref('cx'), g: ref('cg'), v: null }, {}, src));
    assertEqual(new Set(all).size, 4);
  });

  test('a missing or removed column gives no table', () => {
    for (const g of [null, ref('gone')]) assertEqual(build({ x: ref('cx'), g, v: null }), null);
  });
});
