/**
 * Dot plot: migrations (domain/migrations.js).
 */
import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { State } from '../../../js/modules/dot-plot/domain/model.js';

const ref = (columnId) => ({ instanceId: 'ws', sheetId: 's', columnId });
const row = (value, group = null) => ({ value, group, group2: null, group3: null });
const plain = (v) => JSON.parse(JSON.stringify(v));

suite('dot-plot: migrations', () => {
  test('stored by the chart suggestion up to 2.15.0, without a version: the rows stay and the chart counts as existing', () => {
    const datasets = [row(ref('a'), ref('g')), row(ref('b'))];
    const m = State.fromJSON({ datasets });
    assertDeepEqual(plain(m.datasets), datasets);
    assertEqual(m.includeTotals, true);
  });

  test('1.0 → 1.1: with a column the totals go on counting, without one the chart is new', () => {
    const stored = (value) => State.fromJSON({ _schema: { version: '1.0' }, datasets: [row(value)] });
    assertEqual(stored(ref('a')).includeTotals, true);
    assertEqual(stored(null).includeTotals, false);
  });
});
