/**
 * D.Mike — Hypothesentest: Model.
 *
 * Gespeichert wird nur die Konfiguration; das Ergebnis rechnet die Ableitung
 * `result` aus Model und Arbeitsblatt.
 */
import { defineModel, command, text, number, boolean, oneOf, list, object, columnRef } from '../../../core/model.js';
import { parseNumber, roundTo } from '../../../core/number-format.js';
import { from0, from1_0, from1_1 } from './migrations.js';
import { analyze } from './analyze.js';
import { permutationHash, readPermutation } from './permutation.js';
import { analyzeBayes } from './bayes.js';
import { readColumn, columnLabel, numericValues } from '../../../core/source-columns.js';
import { rowsReader, samplesReader, totalRowCount } from '../../../core/include-totals.js';
import histogramChart from '../../../widgets/histogram-chart/schema.js';
import probabilityPlotChart from '../../../widgets/probability-plot-chart/schema.js';
import scatterChart from '../../../widgets/scatter-chart/schema.js';
import intervalStackChart from '../../../widgets/interval-stack-chart/schema.js';

/** @type {readonly ('variance'|'mean'|'equivalence')[]} */
export const CATEGORIES = Object.freeze(['variance', 'mean', 'equivalence']);
/** @type {readonly ('one'|'two'|'paired'|'k')[]} */
export const TEST_TYPES = Object.freeze(['one', 'two', 'paired', 'k']);
/** @type {readonly ('two-sided'|'greater'|'less')[]} */
export const DIRECTIONS = Object.freeze(['two-sided', 'greater', 'less']);
/** @type {readonly ('variance'|'stddev')[]} */
export const TARGET_TYPES = Object.freeze(['variance', 'stddev']);

export const State = defineModel({
  version: '1.2',
  migrations: { '0→1.0': from0, '1.0→1.1': from1_0, '1.1→1.2': from1_1 },
  fields: {
    category: oneOf(['variance', 'mean', 'equivalence']),
    testType: oneOf(['one', 'two', 'paired', 'k']),
    direction: oneOf(['two-sided', 'greater', 'less']),
    alpha: number({
      exclusiveMin: 0, exclusiveMax: 1,
      // Aus dem Konfidenzniveau; auf den erlaubten Bereich geklemmt (Kontext erlaubt 0 < Wert < 100).
      default: (c) => Math.min(0.9999, Math.max(0.0001, roundTo(1 - c.confidenceLevel / 100, 4))),
    }),
    powerGoal: number({
      min: 0.5, max: 0.99,
      // Aus der Teststärke; auf den erlaubten Bereich geklemmt.
      default: (c) => Math.min(0.99, Math.max(0.5, c.power / 100)),
    }),
    targetValue: text(),
    targetType: oneOf(['variance', 'stddev']),
    colRef1: columnRef({ types: ['numeric'], minCount: 3 }),
    colRef2: columnRef({ types: ['numeric'], minCount: 3 }),
    colRefsK: list(columnRef({ types: ['numeric'], minCount: 3, nullable: false })),
    /** Total rows of a linked table count as well; off for a new analysis, on for one stored before the field existed. */
    includeTotals: boolean({ default: false }),
    equalVariances: boolean(),
    equivHypothesis: oneOf(['interval', 'greater', 'less'], { default: 'interval' }),
    equivSymmetric: boolean({ default: true }),
    equivDelta: number({ nullable: true, exclusiveMin: 0 }),
    equivLower: number({ nullable: true }),
    equivUpper: number({ nullable: true }),
    permutationCheck: boolean(),
    permutationB: number({ integer: true, min: 1000, max: 100000, default: 10000 }),
    permutationSeed: number({ integer: true, min: 0, max: 2147483647, default: 42 }),
    permutationResult: object({
      inputsHash: text(),
      pValue: number(),
      exact: boolean(),
      permutations: number(),
      smallestP: number({ nullable: true }),
      studentized: boolean(),
    }, { nullable: true, keysOf: 'PermutationSummary', apiWrite: false }),
    bayesView: boolean(),
    bayesPrior: oneOf(['sceptical', 'weak', 'wide'], { default: 'weak' }),
    bayesSigma: number({ nullable: true, exclusiveMin: 0 }),
    bayesChart: scatterChart.edits({ label: 'bayesChartTitle' }),
    residFittedChart: scatterChart.edits({ label: 'residualsVsFitted' }),
    residProbChart: probabilityPlotChart.edits({ label: 'residualsNormalPlot' }),
    residHistChart: histogramChart.edits({ label: 'residualsHistogram' }),
    residOrderChart: scatterChart.edits({ label: 'residualsVsOrder' }),
    equivChart: intervalStackChart.edits({ label: 'equivChartTitle' }),
    spreadChart: intervalStackChart.edits({ label: 'spreadChartTitle' }),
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
     * Die Analyse als Zahlen; `{ status: 'insufficient', reason }`, solange Eingaben fehlen.
     * Gepaart kommen die Spalten ungefiltert (die Paarbildung dünnt sie aus), sonst nur Zahlen.
     *
     * @param {import('../../../core/source-reader.js').Source} src Leser des Arbeitsblatts
     * @this {import('./model.types.js').StateModel}
     * @returns {import('./analyze.js').Analysis}
     */
    result(src) {
      const m = this;
      return analyze({
        category: m.category, testType: m.testType, direction: m.direction,
        alpha: m.alpha, powerGoal: m.powerGoal, target: resolveTarget(m), targetType: m.targetType,
        equalVariances: m.equalVariances, samples: samplesOf(m, src),
        hypothesis: m.equivHypothesis, bounds: resolveBounds(m),
      });
    },
    /**
     * The permutation check next to the main test: p-value, how it was
     * computed, and whether it leads to the same decision.
     *
     * @param {import('../../../core/source-reader.js').Source} src Leser des Arbeitsblatts
     * @param {{ result: import('./analyze.js').Analysis }} d
     * @this {import('./model.types.js').StateModel}
     * @returns {import('./permutation.js').PermutationCheck}
     */
    permutation(src, d) {
      const on = this.permutationCheck && this.category === 'mean';
      const main = on && d.result?.status === 'ok' && 'main' in d.result ? d.result.main : null;
      return readPermutation(this.permutationResult, {
        on, alpha: this.alpha,
        hash: main ? permutationHash(permutationInput(this, src)) : null,
        mainDecision: main ? main.decision : null,
      });
    },
    /**
     * The Bayes view of the mean tests: posterior, credible interval and the
     * probabilities on both sides of the reference, under every prior.
     *
     * @param {import('../../../core/source-reader.js').Source} src Leser des Arbeitsblatts
     * @param {{ result: import('./analyze.js').Analysis }} d
     * @this {import('./model.types.js').StateModel}
     * @returns {import('./bayes.js').BayesResult}
     */
    bayes(src, d) {
      const on = this.bayesView;
      return analyzeBayes({
        on, category: this.category, testType: this.testType, equalVariances: this.equalVariances,
        alpha: this.alpha, target: resolveTarget(this), prior: this.bayesPrior, sigma: this.bayesSigma,
        samples: on && d.result?.status === 'ok' ? samplesOf(this, src) : null,
      });
    },
  },
  invariants: {
    pairedMeansOnly: {
      fields: ['category', 'testType'],
      test(m) { return !(m.category === 'variance' && m.testType === 'paired'); },
    },
    equivalenceNoK: {
      fields: ['category', 'testType'],
      test(m) { return !(m.category === 'equivalence' && m.testType === 'k'); },
    },
  },
  commands: {
    setCategory: command({
      params: { category: oneOf(['variance', 'mean', 'equivalence']) },
      run({ category }) {
        if (category === 'equivalence' && this.testType === 'k') this.testType = 'two';
        this.category = category;
        if (category === 'variance' && this.testType === 'paired') this.testType = 'two';
      },
    }),
    setTestType: command({
      params: { testType: oneOf(['one', 'two', 'paired', 'k']) },
      run({ testType }) {
        if ((testType === 'paired') !== (this.testType === 'paired')) this.targetValue = '';
        this.testType = testType;
      },
    }),
    checkEquivalence: command({
      run() { this.category = 'equivalence'; },
    }),
    rollPermutationSeed: command({
      params: {},
      returns: number({ integer: true }),
      run() {
        this.permutationSeed = Math.floor(Math.random() * 2147483648);
        return this.permutationSeed;
      },
    }),
  },
});

/**
 * The columns of the chosen kind of test.
 * @param {any} m state of the model
 * @returns {any[]} column references, `null` for an open choice
 */
const refsOf = (m) => (m.testType === 'k' ? m.colRefsK : (m.testType === 'one' ? [m.colRef1] : [m.colRef1, m.colRef2]));

/**
 * The chosen samples. Paired columns come unfiltered (forming the pairs thins
 * them out), otherwise only numbers. Pairs share their rows, so a total row in
 * one column takes the pair out; other samples lose only their own.
 * @param {any} m state of the model @param {any} src reader of the worksheet
 * @returns {{ name: string, values: Array<number|null>|null }[]}
 */
function samplesOf(m, src) {
  const refs = refsOf(m);
  const rows = m.testType === 'paired' ? rowsReader(src, refs, m.includeTotals) : samplesReader(src, m.includeTotals);
  return refs.map((/** @type {any} */ ref) => {
    if (!ref) return { name: '', values: null };
    const col = readColumn(rows, ref);
    if (!col) return { name: '', values: null };
    const name = columnLabel(col);
    return { name, values: m.testType === 'paired' ? [...col.values] : numericValues(col.values) };
  });
}

/**
 * Settings and samples for the permutation check.
 * @param {any} m state of the model @param {any} src reader of the worksheet
 * @returns {import('./permutation.js').PermutationInput}
 */
export function permutationInput(m, src) {
  return {
    testType: m.testType, direction: m.direction, equalVariances: m.equalVariances, target: resolveTarget(m),
    samples: samplesOf(m, src), B: m.permutationB, seed: m.permutationSeed,
  };
}

/**
 * Der Zielwert als Zahl: gepaart und leer → 0; Varianz > 0 (`stddev`
 * quadriert); Mittelwert endlich; sonst `null`.
 * @param {{ category: string, testType: string, targetType: string, targetValue: string }} m
 * @returns {number|null}
 */
export function resolveTarget(m) {
  if (m.testType === 'paired' && m.targetValue.trim() === '') return 0;
  const tv = parseNumber(m.targetValue);
  if (m.category === 'variance') {
    if (tv === null || isNaN(tv) || tv <= 0) return null;
    return m.targetType === 'stddev' ? tv * tv : tv;
  }
  if (tv === null || isNaN(tv)) return null;
  return tv;
}

/**
 * Die Äquivalenzgrenzen als Zahlen. Intervall: symmetrisch ±δ, sonst [L, U];
 * `greater`: nur die untere Grenze, `less`: nur die obere. `null`, solange ein
 * benötigter Wert fehlt oder getrennte Grenzen nicht L < U erfüllen. L ≥ U ist
 * bewusst keine Invariante: der Zustand wird gespeichert und nur angezeigt
 * (ADR heal-on-read), sonst setzte das Laden beide Grenzen zurück.
 * @param {{ equivHypothesis: string, equivSymmetric: boolean, equivDelta: number|null, equivLower: number|null, equivUpper: number|null }} m
 * @returns {{ lower: number|null, upper: number|null }|null}
 */
export function resolveBounds(m) {
  if (m.equivHypothesis === 'greater') return m.equivLower === null ? null : { lower: m.equivLower, upper: null };
  if (m.equivHypothesis === 'less') return m.equivUpper === null ? null : { lower: null, upper: m.equivUpper };
  if (m.equivSymmetric) return m.equivDelta === null ? null : { lower: -m.equivDelta, upper: m.equivDelta };
  if (m.equivLower === null || m.equivUpper === null || m.equivLower >= m.equivUpper) return null;
  return { lower: m.equivLower, upper: m.equivUpper };
}
