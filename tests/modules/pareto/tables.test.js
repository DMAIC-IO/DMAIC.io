/**
 * Pareto chart: the linkable table (domain/tables.js) — keys, raw values, no
 * table without data.
 */
import { suite, test, assertDeepEqual, assertEqual } from '../../test-utils.js';
import tables from '../../../js/modules/pareto/domain/tables.js';
import { State } from '../../../js/modules/pareto/domain/model.js';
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

suite('pareto linkable tables', () => {
  test('sums in descending order, cumulative percent, total', () => {
    const table = build({ x: ref('cx'), y: ref('cy'), g: null }, { aggregation: 'sum' });
    assertDeepEqual(keys(table), ['category', 'sum', 'cumPct']);
    assertDeepEqual(table.rows, [['A', 34, (34 / 42.5) * 100], ['B', 7.5, (41.5 / 42.5) * 100], ['C', 1, 100], ['statTotal', 42.5, 100]]);
  });

  test('frequencies and means have a key of their own; the total of means says so', () => {
    const count = build({ x: ref('cx'), y: null, g: null });
    assertDeepEqual(keys(count), ['category', 'count', 'cumPct']);
    assertDeepEqual(count.rows.at(-1), ['statTotal', 6, 100]);
    const mean = build({ x: ref('cx'), y: ref('cy'), g: null }, { aggregation: 'mean' });
    assertDeepEqual(keys(mean), ['category', 'mean', 'cumPct']);
    assertEqual(mean.rows.at(-1)[0], 'statTotalMean');
  });

  test('no column or a removed one gives no table', () => {
    for (const x of [null, ref('gone')]) assertEqual(build({ x, y: null, g: null }), null);
  });
});
