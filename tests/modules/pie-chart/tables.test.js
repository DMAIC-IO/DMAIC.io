/**
 * Pie chart: the linkable table (domain/tables.js) — keys, raw values, no
 * table without data.
 */
import { suite, test, assertDeepEqual, assertEqual } from '../../test-utils.js';
import tables from '../../../js/modules/pie-chart/domain/tables.js';
import { State } from '../../../js/modules/pie-chart/domain/model.js';
import { checkTableDescriptor } from '../../../js/core/table-export/descriptor.js';
import { derivedReader } from '../../../js/core/derived.js';
import { sheetSource } from '../../helpers/sheet-source.js';

const ref = (c) => ({ instanceId: 'ws1', sheetId: 's1', columnId: c });
const SRC = sheetSource({ cl: ['Scratch', 'Crack', 'Scratch', 'Other'], cv: [30, 15, 10.5, 4.5] }, { types: { cl: 'text' } });
const t = (key) => key;

const build = (row, over = {}, src = SRC) => {
  const model = State.fromJSON({ ...new State().toJSON(), datasets: [row], ...over });
  const table = tables.stats({ model, d: derivedReader(model, src, t), src, t, params: {} });
  return table && checkTableDescriptor(table);
};
const keys = (table) => table.columns.map((c) => c.key);

suite('pie-chart linkable tables', () => {
  test('slices with their share as a fraction, and the total', () => {
    const table = build({ value: ref('cv'), label: ref('cl') });
    assertDeepEqual(keys(table), ['name', 'value', 'share']);
    assertDeepEqual(table.rows, [['Scratch', 40.5, 40.5 / 60], ['Crack', 15, 15 / 60], ['Other', 4.5, 4.5 / 60], ['statTotal', 60, 1]]);
  });

  test('no column or a removed one gives no table', () => {
    for (const value of [null, ref('gone')]) assertEqual(build({ value, label: null }), null);
  });
});
