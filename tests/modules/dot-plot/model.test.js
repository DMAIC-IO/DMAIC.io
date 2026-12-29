/**
 * Dot plot: model (domain/model.js) — schema, defaults and derivations.
 */
import { suite, test, assertEqual, assertDeepEqual, assertThrows, assertTrue } from '../../test-utils.js';
import { State } from '../../../js/modules/dot-plot/domain/model.js';
import { evaluateDerived } from '../../../js/core/derived.js';
import { storedSource } from '../../helpers/stored-source.js';

const ref = (c) => ({ instanceId: 'w', sheetId: 's', columnId: c });
const row = (value, group = null) => ({ value, group, group2: null, group3: null });
const ctx = (confidenceLevel) => ({ cycle: 'dmaic', confidenceLevel, power: 80 });

const SRC = storedSource({ w: { sheets: [{ id: 's', name: 'S', state: {
  rowCount: 5,
  columns: [
    { id: 'a', name: 'A', type: 'numeric', values: [10, 12, 8, 15, 25] },
    { id: 'one', name: 'One', type: 'numeric', values: [7] },
    { id: 'g', name: 'G', type: 'text', values: ['x', 'x', 'x', 'y', 'y'] },
  ],
} }] } });
const stored = (over = {}) => State.fromJSON({ ...new State().toJSON(), datasets: [row(ref('a'))], ...over });

suite('dot-plot: model', () => {
  test('defaults: confidence level from the context within its bounds, statistics on, chart empty', () => {
    assertDeepEqual([new State().confLevel, new State(ctx(90)).confLevel, new State(ctx(99.95)).confLevel, new State(ctx(0.05)).confLevel], [95, 90, 99.9, 0.1]);
    assertEqual(new State().showStats, true);
    assertDeepEqual(JSON.parse(JSON.stringify(new State().chart)), {});
  });

  test('the bin width is stored with the chart settings; 0 is rejected', () => {
    const json = stored({ chart: { binWidth: 0.5 } }).toJSON();
    assertEqual(State.fromJSON(json).chart.binWidth, 0.5);
    assertThrows(() => { new State().chart = { binWidth: 0 }; }, /binWidth/);
  });

  test('confidence level only in (0, 100)', () => {
    for (const bad of [0, 100, 150]) assertThrows(() => { new State().confLevel = bad; }, /confLevel/);
  });

  test('stats: one entry per drawn group, null instead of NaN for a single value', () => {
    const { stats } = evaluateDerived(stored({ datasets: [row(ref('a'), ref('g')), row(ref('one'))] }), SRC);
    assertDeepEqual(stats.map((s) => [s.name, s.stats.n]), [['A — x', 3], ['A — y', 2], ['One', 1]]);
    assertEqual(stats[2].stats.stddev, null);
    assertTrue(!JSON.stringify(stats).includes('NaN'), 'NaN');
  });

  test('stats null and the row named without rows, values or after deleting the column', () => {
    assertEqual(evaluateDerived(new State(), SRC).stats, null);
    const gone = evaluateDerived(stored({ datasets: [row(ref('gone'))] }), SRC);
    assertEqual(gone.stats, null);
    assertDeepEqual(gone.omitted, ['?']);
  });

  test('writable options and slots for agents', () => {
    const d = evaluateDerived(new State(), SRC);
    assertDeepEqual([d.activeParams, d.activeColumnSlots], [['confLevel'], ['value', 'group', 'group2', 'group3']]);
  });
});
