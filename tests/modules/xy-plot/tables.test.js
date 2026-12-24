/**
 * XY plot: the linkable table of the fitted lines (domain/tables.js) — keys,
 * raw values, no table while the line is switched off.
 */
import { suite, test, assertDeepEqual, assertEqual } from '../../test-utils.js';
import tables, { fitTable } from '../../../js/modules/xy-plot/domain/tables.js';
import { State } from '../../../js/modules/xy-plot/domain/model.js';
import { checkTableDescriptor } from '../../../js/core/table-export/descriptor.js';
import { derivedReader } from '../../../js/core/derived.js';
import { sheetSource } from '../../helpers/sheet-source.js';

const t = (key) => key;
const fit = (over) => ({ name: 'S', intercept: 1.23456789, slope: 2, r2: 0.5, n: 4, problem: null, ...over });

suite('xy-plot linkable tables', () => {
  test('one row per line, unrounded; without a line only name and count', () => {
    const table = checkTableDescriptor(fitTable([fit(), fit({ name: 'T', intercept: null, slope: null, r2: null, n: 1 })], t));
    assertDeepEqual(table.columns.map((c) => c.key), ['series', 'intercept', 'slope', 'r2', 'n']);
    assertDeepEqual(table.rows, [['S', 1.23456789, 2, 0.5, 4], ['T', null, null, null, 1]]);
  });

  test('the link reads the lines of the model and gives no table while they are off', () => {
    const src = sheetSource({ cx: [1, 2, 3], cy: [3, 5, 7] });
    const ref = (c) => ({ instanceId: 'ws1', sheetId: 's1', columnId: c });
    const base = new State().toJSON();
    const build = (fitLine) => {
      const model = State.fromJSON({ ...base, datasets: [{ ...base.datasets[0], x: ref('cx'), y: ref('cy') }], fitLine });
      return tables.fit({ model, d: derivedReader(model, src, t), src, t, params: {} });
    };
    assertEqual(build(false), null);
    const [, intercept, slope, r2, n] = build(true).rows[0];
    assertDeepEqual([intercept, slope, r2, n].map((v) => Math.round(v * 1e9) / 1e9), [1, 2, 1, 3]);
  });
});
