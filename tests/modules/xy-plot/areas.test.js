/**
 * XY plot: size of the filled areas (domain/areas.js) and the derivation
 * `areas`: parts per zone, reasons, names, independence from the axes.
 */
import { suite, test, assertClose, assertDeepEqual, assertEqual } from '../../test-utils.js';
import { areaName, areaValues } from '../../../js/modules/xy-plot/domain/areas.js';
import tables, { areaTable } from '../../../js/modules/xy-plot/domain/tables.js';
import { State } from '../../../js/modules/xy-plot/domain/model.js';
import { checkLinkable } from '../../helpers/row-names.js';
import { derivedReader } from '../../../js/core/derived.js';
import { sheetSource } from '../../helpers/sheet-source.js';

const t = (key, p) => (p ? `${key}:${Object.values(p).join()}` : key);
const SERIES = [
  { key: 'a', name: 'A', x: [0, 2, 4], y: [-1, 1, 1] },
  { key: 'b', name: 'B', x: [4, 0], y: [3, 3] },
  { key: 'z', name: 'Z', x: [0, 2, 1], y: [1, 2, 3] },
  { key: 'h', name: 'H', x: [0, 1], y: [1, 2], visible: false },
  { key: 'far', name: 'Far', x: [10, 11], y: [1, 2] },
];
const fill = (over = {}) => ({ series: 'a', to: 'value', value: 0, zone: 'all', color: 'red', ...over });
const one = (over) => areaValues([fill(over)], SERIES)[0];
const numbers = ({ area, above, below, net }) => ({ area, above, below, net });

suite('xy-plot areas', () => {
  test('parts per zone: only what is coloured counts', () => {
    assertDeepEqual(numbers(one()), { area: 3, above: 2.5, below: 0.5, net: 2 });
    assertDeepEqual(numbers(one({ zone: 'split' })), { area: 3, above: 2.5, below: 0.5, net: 2 });
    assertDeepEqual(numbers(one({ zone: 'above' })), { area: 2.5, above: 2.5, below: null, net: null });
    assertDeepEqual(numbers(one({ zone: 'below' })), { area: 0.5, above: null, below: 0.5, net: null });
  });

  test('two series, one of them descending: positive sizes, sign only in the difference', () => {
    const r = one({ to: 'series', toSeries: 'b' });
    assertDeepEqual(numbers(r), { area: 10, above: 0, below: 10, net: -10 });
    assertDeepEqual([r.series, r.toSeries, r.value], ['A', 'B', null]);
  });

  test('x limits, also reversed, and the range they leave', () => {
    const r = one({ xMin: 9, xMax: 2 });
    assertDeepEqual([r.area, r.xFrom, r.xTo], [2, 2, 4]);
  });

  test('without a number the reason', () => {
    const reason = (over) => { const r = one(over); assertEqual(r.area, null); return r.problem; };
    assertEqual(reason({ series: 'gone' }), 'missing');
    assertEqual(reason({ series: 'h' }), 'hidden');
    assertEqual(reason({ series: 'z' }), 'order');
    assertEqual(reason({ to: 'series', toSeries: 'far' }), 'noOverlap');
    assertEqual(reason({ to: 'top' }), 'plotEdge');
    assertEqual(reason({ to: 'bottom' }), 'plotEdge');
    assertEqual(one().problem, null);
  });

  test('an area switched off is left out, the others keep their number', () => {
    assertDeepEqual(areaValues([fill({ hidden: true }), fill()], SERIES).map((r) => r.number), [2]);
    assertDeepEqual(areaValues(undefined, SERIES), []);
  });

  test('name: the given one, else the edges', () => {
    const name = (over) => areaName(one(over), t);
    assertEqual(name({ label: 'Work' }), 'Work');
    assertEqual(name({ value: 2.5 }), 'A – 2.5');
    assertEqual(name({ to: 'series', toSeries: 'b' }), 'A – B');
    assertEqual(name({ to: 'top' }), 'A – areaTop');
    assertEqual(name({ series: 'gone' }), 'areaNumber:1');
    assertEqual(name({ to: 'series', toSeries: 'gone' }), 'areaNumber:1');
  });

  test('linkable table: raw numbers, only the name without one, no table without areas', () => {
    const table = checkLinkable('xy-plot', 'areas', areaTable(areaValues([fill({ label: 'W' }), fill({ to: 'top' })], SERIES), t));
    assertDeepEqual(table.columns.map((c) => c.key), ['name', 'area', 'above', 'below', 'net', 'xFrom', 'xTo']);
    assertDeepEqual(table.rows, [['W', 3, 2.5, 0.5, 2, 0, 4], ['A – areaTop', null, null, null, null, null, null]]);
    assertEqual(areaTable(null, t), null);
  });
});

suite('xy-plot derivation areas', () => {
  const src = sheetSource({ cx: [1, 2, null, 4], cy: [10, 100, 7, 1000] });
  const ref = (c) => ({ instanceId: 'ws1', sheetId: 's1', columnId: c });
  const read = (chart, name = 'areas') => {
    const base = new State().toJSON();
    const model = State.fromJSON({ ...base, datasets: [{ ...base.datasets[0], id: 'r1', x: ref('cx'), y: ref('cy') }], chart });
    const d = derivedReader(model, src, t);
    return name === 'table' ? tables.areas({ model, d, src, t, params: {} }) : d(name);
  };
  const area = fill({ series: 'r1' });

  test('a row without x is bridged like the line', () => {
    assertClose(read({ fills: [area] })[0].area, 55 + 1100, 1e-9);
  });

  test('axis range and log scale do not change the number', () => {
    const plain = read({ fills: [area] });
    assertDeepEqual(read({ fills: [area], axisFormat: { yScale: 'log10' }, axisRange: { xMin: 2, xMax: 3 } }), plain);
  });

  test('a series renamed or hidden in the editor', () => {
    const at = (row) => read({ fills: [area], series: [{ key: 'r1', name: 'x', ...row }] })[0];
    assertEqual(at({ label: 'Force' }).series, 'Force');
    assertEqual(at({ visible: false }).problem, 'hidden');
  });

  test('null without an area that is switched on; the link gives no table then', () => {
    assertEqual(read({}), null);
    assertEqual(read({ fills: [{ ...area, hidden: true }] }), null);
    assertEqual(read({}, 'table'), null);
    assertEqual(read({ fills: [area] }, 'table').rows.length, 1);
  });
});
