/**
 * Bar chart: the linkable table (domain/tables.js) — keys, raw values, no
 * table without data.
 */
import { suite, test, assertDeepEqual, assertEqual } from '../../test-utils.js';
import tables from '../../../js/modules/bar/domain/tables.js';
import { State } from '../../../js/modules/bar/domain/model.js';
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

suite('bar linkable tables', () => {
  test('frequencies per group with a total', () => {
    const table = build({ x: ref('cx'), y: null, g: ref('cg') });
    assertDeepEqual(keys(table), ['category', 'group', 'count']);
    assertDeepEqual(table.rows, [['A', 'W1', 2], ['B', 'W1', 1], ['C', 'W1', 0], ['A', 'W2', 1], ['B', 'W2', 1], ['C', 'W2', 1], ['statTotal', null, 6]]);
  });

  test('sum and mean have a key each and no total', () => {
    const row = { x: ref('cx'), y: ref('cy'), g: null };
    const sum = build(row, { aggregation: 'sum' });
    assertDeepEqual(sum.columns.map((c) => [c.key, c.label]), [['category', 'statCategory'], ['sum', 'statSum']]);
    assertDeepEqual(sum.rows, [['A', 34], ['B', 7.5], ['C', 1]]);
    const mean = build(row, { aggregation: 'mean' });
    assertDeepEqual(mean.columns.map((c) => [c.key, c.label]), [['category', 'statCategory'], ['mean', 'statMean']]);
    assertDeepEqual(mean.rows, [['A', 34 / 3], ['B', 3.75], ['C', 1]]);
  });

  test('no column or a removed one gives no table', () => {
    for (const x of [null, ref('gone')]) assertEqual(build({ x, y: null, g: null }), null);
  });
});
