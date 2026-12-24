/**
 * Mosaic plot: the linkable table (domain/tables.js) — keys, raw values, no
 * table without data.
 */
import { suite, test, assertDeepEqual, assertEqual } from '../../test-utils.js';
import tables from '../../../js/modules/mosaic/domain/tables.js';
import { State } from '../../../js/modules/mosaic/domain/model.js';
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

suite('mosaic linkable tables', () => {
  test('counts per group with totals; the corner names both columns', () => {
    const table = build({ x: ref('cx'), g: ref('cg') });
    assertDeepEqual(keys(table), ['category', 'group:W1', 'group:W2', 'total']);
    assertEqual(table.columns[0].label, 'cx \\ cg');
    assertDeepEqual(table.rows, [['A', 2, 1, 3], ['B', 1, 1, 2], ['C', 0, 1, 1], ['statTotal', 3, 3, 6]]);
  });

  test('a missing or removed column gives no table', () => {
    for (const g of [null, ref('gone')]) assertEqual(build({ x: ref('cx'), g }), null);
  });
});
