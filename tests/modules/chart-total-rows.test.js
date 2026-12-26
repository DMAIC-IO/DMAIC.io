/**
 * bar, pareto and xy-plot leave out the total rows of a linked table, also in
 * stored projects; `showTotals` draws them.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../test-utils.js';
import { derivedReader } from '../../js/core/derived.js';
import { setFields } from '../../js/core/model.js';
import { linkMeta } from '../../js/core/table-link/link-meta.js';
import { sourceColumns } from '../../js/core/source-columns.js';
import { State as Bar } from '../../js/modules/bar/domain/model.js';
import { State as Pareto } from '../../js/modules/pareto/domain/model.js';
import { State as XyPlot } from '../../js/modules/xy-plot/domain/model.js';
import { buildSeries } from '../../js/modules/xy-plot/domain/series.js';
import { chartDataOf as barData } from '../../js/modules/bar/domain/chart-data.js';
import { chartDataOf as paretoData } from '../../js/modules/pareto/domain/chart-data.js';

/** The total stands between the items: its place must not matter. */
const meta = (key) => linkMeta({ id: 'l', source: 's', table: 'stats', params: {}, lang: 'en', totals: [1] }, key, 'Source', 'ok');
const SHEET = {
  name: { meta: meta('name'), values: ['A', 'Total', 'B', 'C'] },
  n: { meta: meta('n'), values: [6, 10, 3, 1] },
  k: { meta: meta('k'), values: [1, 6, 2, 3] },
  own: { meta: null, values: ['x', 'y', 'x', 'y'] },
};
const src = { read: (_, { columns: [id] }) => ({ columns: [{ id, name: id, ...SHEET[id] }] }), list: () => [] };
const ref = (columnId) => ({ instanceId: 'w', sheetId: 's', columnId });
const model = (Model, row, extra) => Model.fromJSON({ ...new Model().toJSON(), datasets: [row], ...extra });
const stats = (m) => derivedReader(m, src, (k) => k)('stats');
const ROW = { x: ref('name'), y: ref('n'), g: null };

suite('charts without the total rows', () => {
  test('bar: no bar for the total, also with the category from another column', () => {
    assertDeepEqual(stats(model(Bar, ROW, { showTotals: true })).categories, ['A', 'Total', 'B', 'C']);
    assertDeepEqual(stats(model(Bar, ROW)), { categories: ['A', 'B', 'C'], groups: [{ name: 'n', values: [6, 3, 1] }], total: null });
    const own = model(Bar, { ...ROW, x: ref('own') }, { aggregation: 'sum' });
    assertDeepEqual(stats(own), { categories: ['x', 'y'], groups: [{ name: 'n', values: [9, 1] }], total: null });
    assertDeepEqual(barData(own, src).groups[0].values, [9, 1], 'the view reads the same');
  });

  test('pareto: shares refer to the items', () => {
    assertEqual(stats(model(Pareto, ROW, { showTotals: true })).total, 20);
    const m = model(Pareto, ROW);
    assertDeepEqual(stats(m), {
      rows: [{ name: 'A', value: 6, cumPct: 60 }, { name: 'B', value: 3, cumPct: 90 }, { name: 'C', value: 1, cumPct: 100 }], total: 10,
    });
    assertDeepEqual(paretoData(m, src).items.map((i) => i.name), ['A', 'B', 'C']);
  });

  test('xy-plot: no point for the total, each data row by its own columns', () => {
    const row = { x: ref('k'), y: ref('n'), group: null, size: null };
    const points = (m) => buildSeries(m, sourceColumns(src)).series.map((s) => s.y);
    assertDeepEqual(points(model(XyPlot, row, { showTotals: true })), [[6, 10, 3, 1]]);
    assertDeepEqual(points(model(XyPlot, row)), [[6, 3, 1]]);
  });

  test('the number of total rows is known, drawn or not', () => {
    for (const showTotals of [false, true]) {
      assertEqual(derivedReader(model(Bar, ROW, { showTotals }), src)('totalRows'), 1);
      assertEqual(derivedReader(model(Pareto, ROW, { showTotals }), src)('totalRows'), 1);
    }
    assertEqual(derivedReader(model(Bar, { x: ref('own'), y: null, g: null }), src)('totalRows'), 0);
    assertEqual(derivedReader(new XyPlot(), src)('totalRows'), 0);
  });

  test('a stored state without the field leaves totals out; the choice survives a round trip', () => {
    for (const Model of [Bar, Pareto, XyPlot]) {
      const { showTotals, ...stored } = new Model().toJSON();
      assertEqual(showTotals, false);
      assertEqual(Model.fromJSON(stored).showTotals, false);
      assertEqual(Model.fromJSON({ ...stored, showTotals: true }).toJSON().showTotals, true);
    }
  });

  test('a call of 2.15.0, which does not know the field, stays valid and keeps the choice', () => {
    for (const Model of [Bar, Pareto]) {
      for (const showTotals of [false, true]) {
        const m = model(Model, { x: null, y: null, g: null }, { showTotals });
        setFields(m, { datasets: [ROW], aggregation: 'sum' });
        assertEqual(m.showTotals, showTotals);
        assertEqual(JSON.stringify(stats(m)).includes('"Total"'), showTotals);
      }
    }
    const xy = new XyPlot();
    setFields(xy, { datasets: [{ x: ref('k'), y: ref('n'), group: null, size: null }], fitLine: true });
    assertEqual(xy.showTotals, false);
  });
});
