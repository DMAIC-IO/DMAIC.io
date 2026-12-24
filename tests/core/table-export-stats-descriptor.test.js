/**
 * Stats table descriptor (core/table-export/stats-descriptor.js): the
 * descriptive statistics of the stats-table widget as a table descriptor.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../test-utils.js';
import { statsTableDescriptor, seriesStatsTable } from '../../js/core/table-export/stats-descriptor.js';
import { computeSeriesStats } from '../../js/core/stats-panel.js';
import { checkTableDescriptor } from '../../js/core/table-export/descriptor.js';

const DE = {
  'common.tableExport.statsTitle': 'Deskriptive Statistik',
  'common.tableExport.statsMetric': 'Kennzahl',
  'common.tableExport.ciLow': 'KI unten',
  'common.tableExport.ciHigh': 'KI oben',
  'common.statsPanel.mean': 'Mittelwert',
  'common.statsPanel.n': 'N',
};
const t = (k) => DE[k] ?? k;

const twoSeries = () => computeSeriesStats([
  { name: 'A', values: [1.1, 2.2, 3.3, 4.4, 5.5], color: '#f00', visible: true },
  { name: 'B', values: [10, 12, 9, 14, 11, 13], color: '#0f0', visible: true },
], 0.95);

suite('Stats table descriptor', () => {
  test('two series with CI give metric column plus 3 columns each', () => {
    const d = statsTableDescriptor(twoSeries(), { t, confLevel: 95 });
    assertEqual(d.title, 'Deskriptive Statistik');
    assertDeepEqual(d.columns.map((c) => c.label),
      ['Kennzahl', 'A', 'A – KI unten', 'A – KI oben', 'B', 'B – KI unten', 'B – KI oben']);
    assertEqual(d.columns[0].type, 'text');
    assertTrue(d.columns.slice(1).every((c) => c.type === 'numeric'), 'series columns are numeric');
  });

  test('values are raw', () => {
    const rows = twoSeries();
    const d = statsTableDescriptor(rows, { t, confLevel: 95 });
    const mean = d.rows.find((r) => r[0] === 'Mittelwert');
    assertEqual(mean[1], rows[0].stats.mean, 'no rounding');
    assertEqual(mean[2], rows[0].ci.mean[0]);
    assertEqual(mean[3], rows[0].ci.mean[1]);
    const n = d.rows.find((r) => r[0] === 'N');
    assertEqual(n[1], 5);
    assertEqual(n[2], null, 'CI columns are empty on rows without CI');
    assertEqual(n[3], null);
  });

  test('one row per stats column in screen order', () => {
    const d = statsTableDescriptor(twoSeries(), { t, confLevel: 95 });
    assertDeepEqual(d.rows.map((r) => r[0]), ['N', 'Mittelwert', 'common.statsPanel.seMean', 'common.statsPanel.stddev', 'common.statsPanel.min',
      'common.statsPanel.max', 'common.statsPanel.q1', 'common.statsPanel.median', 'common.statsPanel.q3', 'common.statsPanel.variance', 'common.statsPanel.range',
      'common.statsPanel.skewness', 'common.statsPanel.kurtosis']);
  });

  test('series without stats gives nulls', () => {
    const d = statsTableDescriptor([{ name: 'B', stats: null, ci: {} }], { t, confLevel: 95 });
    assertDeepEqual(d.columns.map((c) => c.label), ['Kennzahl', 'B']);
    assertTrue(d.rows.every((r) => r[1] === null), 'every value null');
    checkTableDescriptor(d);
  });

  test('non-finite statistics become null', () => {
    const rows = computeSeriesStats([{ name: 'C', values: [7], color: '#00f', visible: true }], 0.95);
    const d = statsTableDescriptor(rows, { t, confLevel: 95 });
    checkTableDescriptor(d);
  });

  test('empty rows gives null', () => {
    assertEqual(statsTableDescriptor([], { t, confLevel: 95 }), null);
    assertEqual(statsTableDescriptor(undefined, { t, confLevel: 95 }), null);
  });
});

suite('Linkable stats table', () => {
  const KEYS = ['series', 'n', 'mean', 'meanLow', 'meanHigh', 'seMean', 'stddev', 'stddevLow', 'stddevHigh',
    'min', 'max', 'q1', 'median', 'q3', 'variance', 'varianceLow', 'varianceHigh', 'range', 'skewness', 'kurtosis'];

  test('one row per series with raw values; the keys never depend on the data', () => {
    const rows = twoSeries();
    const d = checkTableDescriptor(seriesStatsTable(rows, t));
    assertDeepEqual(d.columns.map((c) => c.key), KEYS);
    assertDeepEqual(d.rows.map((r) => r[0]), ['A', 'B']);
    assertDeepEqual(d.rows[0].slice(1, 5), [5, rows[0].stats.mean, rows[0].ci.mean[0], rows[0].ci.mean[1]]);
    const single = checkTableDescriptor(seriesStatsTable(computeSeriesStats([{ name: 'C', values: [7] }], 0.95), t));
    assertDeepEqual(single.columns.map((c) => c.key), KEYS);
    assertDeepEqual(single.rows[0].slice(0, 6), ['C', 1, 7, null, null, null]);
  });

  test('headings name the statistic and the bound', () => {
    const labels = seriesStatsTable(twoSeries(), t).columns.map((c) => c.label);
    assertDeepEqual(labels.slice(1, 5), ['N', 'Mittelwert', 'Mittelwert – KI unten', 'Mittelwert – KI oben']);
  });

  test('a series without statistics keeps its row; no series gives null', () => {
    assertTrue(seriesStatsTable([{ name: 'B', stats: null, ci: {} }], t).rows[0].slice(1).every((v) => v === null), 'all empty');
    assertEqual(seriesStatsTable([], t), null);
    assertEqual(seriesStatsTable(null, t), null);
  });
});
