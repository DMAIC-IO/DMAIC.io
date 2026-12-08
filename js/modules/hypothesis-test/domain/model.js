/**
 * D.Mike — Hypothesentest: Model.
 *
 * Gespeichert wird nur die Konfiguration; das Ergebnis rechnet die Ableitung
 * `result` aus Model und Arbeitsblatt.
 */
import { defineModel, command, text, number, boolean, oneOf, list, columnRef } from '../../../core/model.js';
import { parseNumber, roundTo } from '../../../core/number-format.js';
import { from0, from1_0 } from './migrations.js';
import { analyze } from './analyze.js';
import { readColumn, columnLabel, numericValues } from '../../../core/source-columns.js';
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
  version: '1.1',
  migrations: { '0→1.0': from0, '1.0→1.1': from1_0 },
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
    equalVariances: boolean(),
    equivHypothesis: oneOf(['interval', 'greater', 'less'], { default: 'interval' }),
    equivSymmetric: boolean({ default: true }),
    equivDelta: number({ nullable: true, exclusiveMin: 0 }),
    equivLower: number({ nullable: true }),
    equivUpper: number({ nullable: true }),
  },
  view: {
    exampleWorksheetId: text({ nullable: true }),
    residFittedChart: scatterChart.edits(),
    residProbChart: probabilityPlotChart.edits(),
    residHistChart: histogramChart.edits(),
    residOrderChart: scatterChart.edits(),
    equivChart: intervalStackChart.edits(),
  },
  derived: {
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
      const refs = m.testType === 'k' ? m.colRefsK
        : (m.testType === 'one' ? [m.colRef1] : [m.colRef1, m.colRef2]);
      const samples = refs.map((/** @type {any} */ ref) => {
        if (!ref) return { name: '', values: null };
        const col = readColumn(src, ref);
        if (!col) return { name: '', values: null };
        const name = columnLabel(col);
        return { name, values: m.testType === 'paired' ? [...col.values] : numericValues(col.values) };
      });
      return analyze({
        category: m.category, testType: m.testType, direction: m.direction,
        alpha: m.alpha, powerGoal: m.powerGoal, target: resolveTarget(m), targetType: m.targetType,
        equalVariances: m.equalVariances, samples,
        hypothesis: m.equivHypothesis, bounds: resolveBounds(m),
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
    equivBoundsOrdered: {
      fields: ['equivLower', 'equivUpper'],
      // Only an edit of L/U in separate interval mode is ordered; switching the hypothesis
      // or the mode never rejects (a stale L ≥ U then resolves to no bounds).
      test(m) {
        if (m.equivHypothesis !== 'interval' || m.equivSymmetric) return true;
        return m.equivLower === null || m.equivUpper === null || m.equivLower < m.equivUpper;
      },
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
  },
});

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
 * benötigter Wert fehlt.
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
