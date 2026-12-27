/**
 * D.Mike — Dot plot: model.
 *
 * Stored are the datasets (per row one value column and up to three group
 * columns), the confidence level and the editor settings of the chart. View:
 * the statistics switch. The statistics come from the derivation `stats`.
 */
import { defineModel, text, number, boolean, columnRef, datasets } from '../../../core/model.js';
import { CHART_COLORS } from '../../../core/chart/chart-colors.js';
import { computeSeriesStats } from '../../../core/stats-panel.js';
import { totalRowCount } from '../../../core/include-totals.js';
import { buildGroups, drawn, rowReader } from '../../../core/value-groups.js';
import dotPlotChart from '../../../widgets/dot-plot-chart/schema.js';
import { from0, from1_0 } from './migrations.js';

/**
 * Statistics of one drawn group (`computeSeriesStats`). Sentences shared under
 * `modules.shared.types.SeriesStats.*`.
 *
 * @typedef {object} SeriesStats
 * @property {string} name  name of the group
 * @property {Stats|null} stats  statistics, empty without values
 * @property {StatsCi} ci  confidence intervals
 */

/**
 * @typedef {object} Stats
 * @property {number} n  number of values
 * @property {number} mean  mean
 * @property {number|null} stddev  standard deviation
 * @property {number|null} variance  variance
 * @property {number|null} seMean  standard error of the mean
 * @property {number} median  median
 * @property {number} min  smallest value
 * @property {number} max  largest value
 * @property {number} range  range
 * @property {number} q1  first quartile
 * @property {number} q3  third quartile
 * @property {number|null} skewness  skewness
 * @property {number|null} kurtosis  kurtosis
 */

/**
 * @typedef {object} StatsCi
 * @property {Array<number|null>} [mean]  interval of the mean
 * @property {Array<number|null>} [variance]  interval of the variance
 * @property {Array<number|null>} [stddev]  interval of the standard deviation
 */

/**
 * Numbers that are not finite (group with one value: variance, spread) → `null`.
 * @param {any} v
 * @returns {any}
 */
function finiteOrNull(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (Array.isArray(v)) return v.map(finiteOrNull);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, finiteOrNull(x)]));
  return v;
}

/** Model of the dot plot: datasets, confidence level and chart settings. */
export const State = defineModel({
  version: '1.1',
  migrations: { '0→1.0': from0, '1.0→1.1': from1_0 },
  fields: {
    datasets: datasets({
      value: columnRef({ types: ['numeric'], minCount: 1, required: true }),
      group: columnRef({ group: true }),
      group2: columnRef({ group: true }),
      group3: columnRef({ group: true }),
    }, { multi: true, colors: CHART_COLORS }),
    /** Total rows of a linked table count as well; off for a new chart, on for one stored before the field existed. */
    includeTotals: boolean({ default: false }),
    confLevel: number({ exclusiveMin: 0, exclusiveMax: 100, step: 0.1, default: (c) => Math.min(99.9, Math.max(0.1, c.confidenceLevel)) }),
    chart: dotPlotChart.edits(),
  },
  view: {
    exampleWorksheetId: text({ nullable: true }),
    showStats: boolean({ default: true }),
  },
  derived: {
    /**
     * How many total rows of linked tables the drawn columns hold; the chart
     * leaves them out unless `includeTotals` is set.
     *
     * @param {import('../../../core/source-reader.js').Source} src
     * @this {import('./model.types.js').StateModel}
     * @returns {number}
     */
    totalRows(src) { return totalRowCount(src, this.datasets.filter((d) => d.value).flatMap((d) => [d.value, d.group, d.group2, d.group3])); },
    /**
     * Statistics per drawn group (confidence level in percent). `null` while
     * nothing can be computed.
     *
     * @param {import('../../../core/source-reader.js').Source} src reader of the worksheet
     * @this {import('./model.types.js').StateModel}
     * @returns {SeriesStats[]|null}
     */
    stats(src) {
      const groups = drawn(buildGroups(this.datasets, rowReader(this, src)).groups);
      if (groups.length === 0) return null;
      return computeSeriesStats(groups.map((g, i) => ({ name: g.name, values: g.values, color: CHART_COLORS[i % CHART_COLORS.length] })), this.confLevel / 100)
        .map(({ name, stats, ci }) => finiteOrNull({ name, stats, ci }));
    },
    /**
     * Names of the rows not drawn for lack of usable values; empty when all
     * are drawn.
     *
     * @param {import('../../../core/source-reader.js').Source} src reader of the worksheet
     * @this {import('./model.types.js').StateModel}
     * @returns {string[]}
     */
    omitted(src) { return buildGroups(this.datasets, rowReader(this, src)).omitted; },
    /**
     * The writable options.
     * @returns {string[]}
     */
    activeParams() { return ['confLevel']; },
    /**
     * The slots of a dataset row.
     * @returns {string[]}
     */
    activeColumnSlots() { return ['value', 'group', 'group2', 'group3']; },
  },
});
