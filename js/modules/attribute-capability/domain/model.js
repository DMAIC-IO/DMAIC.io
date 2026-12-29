/**
 * D.Mike — Attribute capability: model (domain/model.js)
 *
 * Stores what is counted, where the counts come from and the target. Values
 * that only fit one kind of data (constant size, totals, target) are kept per
 * kind, so switching loses nothing. The figures are derived from the model
 * and the worksheet.
 */
import { defineModel, object, text, number, boolean, oneOf, columnRef } from '../../../core/model.js';
import { listColumns, columnOption } from '../../../core/source-columns.js';
import { totalRowCount } from '../../../core/include-totals.js';
import { from0, from1_0 } from './migrations.js';
import controlChart from '../../../widgets/control-chart/schema.js';
import scatterChart from '../../../widgets/scatter-chart/schema.js';
import histogramChart from '../../../widgets/histogram-chart/schema.js';
import { analyze, columnsOf } from './analyze.js';
import { analyzeBayes } from './bayes.js';

/**
 * A figure with its confidence interval. A bound without a finite value is empty.
 *
 * @typedef {object} Estimate
 * @property {number|null} value  the figure
 * @property {number|null} lower  lower bound
 * @property {number|null} upper  upper bound
 */

/**
 * The capability figures.
 *
 * @typedef {object} Result
 * @property {number} count  defective units or defects
 * @property {number} units  inspected units
 * @property {number|null} samples  usable rows, empty with typed totals
 * @property {number} confidence  confidence level in percent
 * @property {Estimate} rate  share defective (0 to 1) or defects per unit
 * @property {Estimate} ppm  defective units per million
 * @property {Estimate} yield  share of units without a defect
 * @property {Estimate} z  process Z
 * @property {Estimate} sigmaLevelShifted  Z with the shift of 1.5
 */

/**
 * A usable worksheet row.
 *
 * @typedef {object} Point
 * @property {number} row  worksheet row, from 1
 * @property {number} count  defective units or defects
 * @property {number} size  sample size
 * @property {number} rate  rate of this row
 * @property {number} ucl  upper control limit
 * @property {number} lcl  lower control limit
 * @property {boolean} signal  beyond a control limit
 * @property {number} cumulative  rate of all rows up to this one
 */

/**
 * The analysis for the state of model and worksheet.
 *
 * @typedef {object} Analysis
 * @property {Result|null} result  the figures, empty while the input is incomplete or invalid
 * @property {number} skipped  incomplete rows left out
 * @property {'stable'|'unstable'|'unknown'} stability  whether the process is in control
 * @property {number[]} signals  worksheet rows beyond the control limits
 * @property {'met'|'missed'|'undecided'|null} judgement  target met, missed or undecided; empty without a target
 * @property {string|null} hint  reason for a missing result
 * @property {boolean} empty  no data chosen yet
 */

/** The settings of the chart editor are content, one field per chart. */
export const State = defineModel({
  version: '1.1',
  migrations: { '0→1.0': from0, '1.0→1.1': from1_0 },
  fields: {
    kind: oneOf(['defectives', 'defects']),
    source: oneOf(['columns', 'totals']),
    name: text(),
    unitName: text(),
    countRef: columnRef({ types: ['numeric'] }),
    sizeMode: oneOf(['column', 'constant']),
    sizeRef: columnRef({ types: ['numeric'] }),
    /** Total rows of a linked table count as well; off for a new analysis, on for one stored before the field existed. */
    includeTotals: boolean({ default: false }),
    constantSize: object({
      defectives: number({ integer: true, min: 1, nullable: true }),
      defects: number({ exclusiveMin: 0, nullable: true }),
    }),
    totals: object({
      defectives: object({
        count: number({ integer: true, min: 0, nullable: true }),
        units: number({ integer: true, min: 1, nullable: true }),
      }),
      defects: object({
        count: number({ integer: true, min: 0, nullable: true }),
        units: number({ exclusiveMin: 0, nullable: true }),
      }),
    }),
    target: object({
      defectives: number({ min: 0, max: 100, nullable: true }),
      defects: number({ min: 0, nullable: true }),
    }),
    confidence: number({ exclusiveMin: 0, exclusiveMax: 100, default: (c) => c.confidenceLevel }),
    controlChart: controlChart.edits({ label: 'chartControl' }),
    cumulativeChart: scatterChart.edits({ label: 'chartCumulative' }),
    sizeChart: scatterChart.edits({ label: 'chartSize' }),
    histogramChart: histogramChart.edits({ label: 'chartHistogram' }),
    bayesView: boolean(),
    bayesPrior: oneOf(['uniform', 'jeffreys', 'evenOdds'], { default: 'uniform' }),
    bayesChart: scatterChart.edits({ label: 'bayesChartTitle' }),
  },
  invariants: {
    defectivesWithinUnits: {
      fields: ['totals'],
      test(m) {
        const { count, units } = m.totals.defectives;
        return count === null || units === null || count <= units;
      },
      repair(m) {
        const { defectives, defects } = m._v.totals;
        m._v.totals = { defectives: { ...defectives, count: null }, defects };
      },
    },
  },
  derived: {
    /**
     * How many total rows of linked tables the chosen columns hold; the
     * analysis leaves them out unless `includeTotals` is set.
     *
     * @param {import('../../../core/source-reader.js').Source} src
     * @this {import('./model.types.js').StateModel}
     * @returns {number}
     */
    totalRows(src) { return totalRowCount(src, columnsOf(this)); },
    /**
     * Figures, stability, judgement and the reason for a missing result.
     *
     * @param {import('../../../core/source-reader.js').Source} src
     * @param {any} _d
     * @param {(key: string, params?: object) => string} t
     * @this {import('./model.types.js').StateModel}
     * @returns {Analysis}
     */
    analysis(src, _d, t) {
      const { points: _points, hint, ...rest } = analyze(this, src);
      return { ...rest, hint: hint ? t(hint.key, hint.params) : null };
    },
    /**
     * One entry per usable worksheet row.
     *
     * @param {import('../../../core/source-reader.js').Source} src
     * @this {import('./model.types.js').StateModel}
     * @returns {Point[]}
     */
    points(src) { return analyze(this, src).points; },
    /**
     * The Bayes view: posterior of the rate, the limit it does not exceed with
     * the chosen probability, and the probability that the target is met.
     *
     * @param {import('../../../core/source-reader.js').Source} _src
     * @param {{ analysis: Analysis }} d
     * @this {import('./model.types.js').StateModel}
     * @returns {import('./bayes.js').BayesResult}
     */
    bayes(_src, d) { return analyzeBayes(this, this.bayesView ? d.analysis : null); },
    /**
     * The settings that count in the current state.
     *
     * @this {import('./model.types.js').StateModel}
     * @returns {string[]}
     */
    activeParams() {
      const general = ['kind', 'source', 'name', 'unitName', 'confidence', `target.${this.kind}`];
      const bayes = this.bayesView ? ['bayesView', 'bayesPrior'] : [];
      if (this.source === 'totals') return [...general, `totals.${this.kind}`, ...bayes];
      return [...general, 'countRef', 'sizeMode', this.sizeMode === 'constant' ? `constantSize.${this.kind}` : 'sizeRef', ...bayes];
    },
    /**
     * The columns that can be chosen for count and size.
     *
     * @param {import('../../../core/source-reader.js').Source} src
     * @returns {{ key: string, name: string }[]}
     */
    pickableColumns(src) { return listColumns(src, { types: ['numeric'] }).map(columnOption); },
  },
  derivedBulk: ['points'],
});
