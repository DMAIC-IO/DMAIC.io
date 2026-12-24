/**
 * Chart from a linked table (core/table-link/chart-stack.js): which charts and
 * columns a table offers, and the actions that add the chart.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../test-utils.js';
import { chartActions, chartChoices, isChartOf } from '../../js/core/table-link/chart-stack.js';

const col = (key, type) => ({ key, label: key.toUpperCase(), type });
const TABLE = {
  title: 'T',
  columns: [col('name', 'text'), col('n', 'numeric'), col('mean', 'numeric'), col('note', 'text'), col('gone', 'numeric')],
  rows: [['A', 3, 1.5, null, null], ['B', 4, null, null, null]],
};
const keys = (columns) => columns.map((c) => c.key);

suite('chart from table', () => {
  test('offers columns with cells: any as label, numbers as value', () => {
    const [bar, pareto, xy] = chartChoices(TABLE);
    assertDeepEqual([bar.module, pareto.module, xy.module], ['bar', 'pareto', 'xy-plot']);
    assertDeepEqual(keys(bar.x), ['name', 'n', 'mean']);
    assertDeepEqual(keys(bar.y), ['n', 'mean']);
    assertDeepEqual(keys(xy.x), ['n', 'mean']);
  });

  test('a chart needs two different columns, one of them with numbers', () => {
    const only = (...columns) => ({ title: 'T', columns, rows: [columns.map((c) => (c.type === 'numeric' ? 1 : 'a'))] });
    assertDeepEqual(chartChoices(only(col('a', 'text'), col('b', 'text'))), []);
    assertDeepEqual(chartChoices(only(col('a', 'numeric'))), []);
    assertDeepEqual(chartChoices(only(col('a', 'text'), col('b', 'numeric'))).map((c) => c.module), ['bar', 'pareto']);
    assertDeepEqual(chartChoices(null), []);
  });

  test('the only column with numbers is no label: it would leave no value', () => {
    const d = { title: 'T', columns: [col('a', 'text'), col('b', 'text'), col('v', 'numeric')], rows: [['x', 'y', 1]] };
    for (const offer of chartChoices(d)) assertDeepEqual(keys(offer.x), ['a', 'b'], offer.module);
    assertTrue(!isChartOf(d, { module: 'bar', x: 'v', y: 'v' }));
  });

  test('yes/no columns are labels, not values', () => {
    const d = { title: 'T', columns: [col('flag', 'text'), col('v', 'numeric')], rows: [[true, 1], [false, 2]] };
    assertDeepEqual(keys(chartChoices(d)[0].x), ['flag']);
    assertDeepEqual(keys(chartChoices(d)[0].y), ['v']);
  });

  test('knows whether a choice still fits the table', () => {
    assertTrue(isChartOf(TABLE, { module: 'bar', x: 'name', y: 'mean' }));
    assertTrue(!isChartOf(TABLE, { module: 'bar', x: 'name', y: 'gone' }), 'empty by now');
    assertTrue(!isChartOf(TABLE, { module: 'bar', x: 'n', y: 'n' }), 'same column');
    assertTrue(!isChartOf(TABLE, { module: 'pie-chart', x: 'name', y: 'n' }), 'other module');
  });

  test('adds the chart and binds it to the written columns', () => {
    const ws = { $from: 'ws', path: 'instanceId' };
    const [add, set] = chartActions(TABLE, { module: 'bar', x: 'name', y: 'mean' }, { instanceId: ws, sheetId: 'sheet_1' });
    assertDeepEqual(add, { op: 'module.add', id: 'chart', module: 'bar' });
    assertEqual(set.op, 'instance.set');
    assertEqual(set.module, 'bar');
    assertDeepEqual(set.instance, { $from: 'chart', path: 'instanceId' });
    assertDeepEqual(set.values, {
      datasets: [{
        x: { instanceId: ws, sheetId: 'sheet_1', columnId: { $from: 'write', path: 'value.0' } },
        y: { instanceId: ws, sheetId: 'sheet_1', columnId: { $from: 'write', path: 'value.2' } },
        g: null,
      }],
    });
    const [, xy] = chartActions(TABLE, { module: 'xy-plot', x: 'n', y: 'mean' }, { instanceId: 'w', sheetId: 's' });
    assertDeepEqual(Object.keys(xy.values.datasets[0]), ['x', 'y', 'group', 'size']);
  });
});
