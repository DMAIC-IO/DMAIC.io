/**
 * Short-run chart: the linkable table (domain/tables.js) — keys, raw values, no table
 * without a result.
 */
import { suite, test, assertDeepEqual, assertEqual } from '../../test-utils.js';
import tables from '../../../js/modules/short-run-chart/domain/tables.js';
import { State } from '../../../js/modules/short-run-chart/domain/model.js';
import { checkTableDescriptor } from '../../../js/core/table-export/descriptor.js';
import { derivedReader } from '../../../js/core/derived.js';
import { sheetSource } from '../../helpers/sheet-source.js';
import { setFields } from '../../../js/core/model.js';

const ref = (c) => ({ instanceId: 'ws1', sheetId: 's1', columnId: c });
const SRC = sheetSource({ part: ['A', 'A', 'A', 'B', 'B', 'B', 'C'], value: [10, 12, 11, 20, 24, 22, 7], few: [1, 2, 3] });

const t = (key) => key;
/** @param {any} model @param {any} [src] */
const build = (model, src = SRC) => {
  const table = tables.groups({ model, d: derivedReader(model, src, t), src, t, params: {} });
  return table && checkTableDescriptor(table);
};
const keys = (table) => table.columns.map((c) => c.key);
const model = (values, groups) => { const m = new State(); setFields(m, { valuesRef: values && ref(values), groupsRef: groups && ref(groups) }); return m; };

suite('short-run-chart linkable tables', () => {
  test('one row per part in order of appearance, the numbers of the result', () => {
    const m = model('value', 'part');
    const table = build(m);
    assertDeepEqual(keys(table), ['group', 'count', 'mean', 'sigma', 'mrBar']);
    assertDeepEqual(table.rows.map((r) => r.slice(0, 3)), [['A', 3, 11], ['B', 3, 22], ['C', 1, 7]]);
    assertDeepEqual(table.rows.map((r) => r[4]).slice(0, 2), [1.5, 3]);
    const { groups } = derivedReader(m, SRC, t)('result');
    assertDeepEqual(table.rows.map((r) => r[3]), groups.map((g) => g.sigma));
  });

  test('a missing or removed column or too few pairs give no table', () => {
    for (const [v, g] of [[null, 'part'], ['value', null], ['gone', 'part'], ['few', 'part']]) assertEqual(build(model(v, g)), null, `${v}/${g}`);
  });
});
