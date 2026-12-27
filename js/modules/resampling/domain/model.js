/**
 * D.Mike — Resampling: Model.
 *
 * Gespeichert werden Einstellungen und das zuletzt gerechnete Ergebnis;
 * gerechnet wird im Viewmodel über einen asynchronen Ablauf. Die Ableitungen
 * `validation` und `decision` prüfen die Eingaben und urteilen über das Ergebnis.
 */
import { defineModel, command, text, number, boolean, oneOf, list, object, columnRef } from '../../../core/model.js';
import histogramChart from '../../../widgets/histogram-chart/schema.js';
import { from0, from1_0, from1_1 } from './migrations.js';
import { MODES, CONTRASTS, DIRECTIONS, CI_METHODS, SEED_MAX, STATISTIC_IDS, STATS_BY_MODE } from './constants.js';
import { inputsOf, refsOf, validateInputs } from './analyze.js';
import { bootDecision } from './format.js';
import { totalRowCount } from '../../../core/include-totals.js';

export { MODES, CONTRASTS, DIRECTIONS, CI_METHODS, SEED_MAX, STATISTIC_IDS, STATS_BY_MODE };

export const State = defineModel({
  version: '1.2',
  migrations: { '0→1.0': from0, '1.0→1.1': from1_0, '1.1→1.2': from1_1 },
  fields: {
    mode: oneOf(['one', 'two', 'paired', 'k']),
    statisticId: oneOf(['mean', 'median', 'stddev', 'variance', 'trimmedMean', 'quantile', 'cv', 'ppk']),
    statParams: object({
      trim: number({ min: 0, exclusiveMax: 0.5, default: 0.1 }),
      p: number({ exclusiveMin: 0, exclusiveMax: 1, default: 0.95 }),
      lsl: text(),
      usl: text(),
    }),
    contrast: oneOf(['difference', 'ratio']),
    direction: oneOf(['two-sided', 'greater', 'less']),
    target: text(),
    colRef1: columnRef({ types: ['numeric'], minCount: 2 }),
    colRef2: columnRef({ types: ['numeric'], minCount: 2 }),
    colRefsK: list(columnRef({ types: ['numeric'], minCount: 2, nullable: false })),
    /** Total rows of a linked table count as well; off for a new analysis, on for one stored before the field existed. */
    includeTotals: boolean({ default: false }),
    B: number({ integer: true, min: 1000, max: 100000, default: 10000 }),
    seed: number({ integer: true, min: 0, max: 2147483647, default: 42 }),
    confidence: number({ exclusiveMin: 0, exclusiveMax: 1, default: 0.95 }),
    ciMethod: oneOf(['bca', 'percentile']),
    result: object({
      inputsHash: text(),
      mode: oneOf(['one', 'two', 'paired', 'k']),
      statisticId: oneOf(['mean', 'median', 'stddev', 'variance', 'trimmedMean', 'quantile', 'cv', 'ppk']),
      contrast: oneOf(['difference', 'ratio']),
      direction: oneOf(['two-sided', 'greater', 'less']),
      confidence: number(),
      B: number(),
      seed: number(),
      labels: list(text()),
      n: list(number()),
      boot: object({
        estimate: number({ nullable: true }),
        se: number({ nullable: true }),
        bias: number({ nullable: true }),
        ci: object({ percentile: list(number({ nullable: true }), { nullable: true }), bca: list(number({ nullable: true }), { nullable: true }), bcaFallback: boolean() }, { keysOf: 'Intervals' }),
        bins: list(object({ x0: number(), x1: number(), count: number() }, { keysOf: 'Bin' })),
      }, { nullable: true, keysOf: 'Boot' }),
      perm: object({
        observed: number({ nullable: true }),
        pValue: number({ nullable: true }),
        exact: boolean(),
        permutations: number(),
        bins: list(object({ x0: number(), x1: number(), count: number() }, { keysOf: 'Bin' })),
      }, { nullable: true, keysOf: 'Perm' }),
      k: object({
        estimate: number({ nullable: true }),
        observed: number({ nullable: true }),
        pValue: number({ nullable: true }),
        exact: boolean(),
        permutations: number(),
        bins: list(object({ x0: number(), x1: number(), count: number() }, { keysOf: 'Bin' })),
        groups: list(object({ estimate: number({ nullable: true }), ci: object({ percentile: list(number({ nullable: true }), { nullable: true }), bca: list(number({ nullable: true }), { nullable: true }), bcaFallback: boolean() }, { keysOf: 'Intervals' }) }, { keysOf: 'KGroup' })),
        posthoc: list(object({ i: number(), j: number(), contrast: number({ nullable: true }), ci: object({ percentile: list(number({ nullable: true }), { nullable: true }), bca: list(number({ nullable: true }), { nullable: true }), bcaFallback: boolean() }, { keysOf: 'Intervals' }), pRaw: number({ nullable: true }), pHolm: number({ nullable: true }), exact: boolean() }, { keysOf: 'PostHoc' })),
      }, { nullable: true, keysOf: 'KResult' }),
    }, { nullable: true, keysOf: 'Result' }),
    bootChartEdits: histogramChart.edits({ label: 'sectionBootChart' }),
    permChartEdits: histogramChart.edits({ label: 'sectionPermChart' }),
  },
  view: {
    exampleWorksheetId: text({ nullable: true }),
  },
  derived: {
    /**
     * How many total rows of linked tables the chosen columns hold; the
     * analysis leaves them out unless `includeTotals` is set.
     *
     * @param {import('../../../core/source-reader.js').Source} src Leser des Arbeitsblatts
     * @this {any}
     * @returns {number}
     */
    totalRows(src) { return totalRowCount(src, refsOf(this)); },
    /**
     * Erster Grund, warum nicht gerechnet werden kann (Textschlüssel), sonst null.
     *
     * @param {import('../../../core/source-reader.js').Source} src Leser des Arbeitsblatts
     * @this {import('./model.types.js').StateModel}
     * @returns {string|null}
     */
    validation(src) { return validateInputs(this, inputsOf(this, src)); },
    /**
     * Urteil des Einstichproben-Bootstraps gegen den Sollwert, sonst null.
     *
     * @this {import('./model.types.js').StateModel}
     * @returns {'reject'|'retain'|null}
     */
    decision() { return bootDecision(this.result, { ciMethod: this.ciMethod, target: this.target }); },
  },
  invariants: {
    statisticForMode: {
      fields: ['statisticId', 'mode'],
      test(m) { return STATS_BY_MODE[m.mode].includes(m.statisticId); },
    },
  },
  commands: {
    setMode: command({
      params: { mode: oneOf(['one', 'two', 'paired', 'k']) },
      run({ mode }) {
        if (!STATS_BY_MODE[mode].includes(this.statisticId)) this.statisticId = 'mean';
        this.mode = mode;
      },
    }),
    rollSeed: command({
      params: {},
      returns: number({ integer: true }),
      run() {
        this.seed = Math.floor(Math.random() * 2147483648);
        return this.seed;
      },
    }),
  },
});
