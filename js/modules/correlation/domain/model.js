/**
 * D.Mike — Korrelation: Model.
 *
 * Gespeichert werden die gewählten Spalten in Klickfolge (die erste ist X, die
 * zweite Y), das Konfidenzniveau als Anteil und der Koeffizient der Matrix.
 * Inhalt sind auch die Editor-Einstellungen der Streudiagramme. Ansicht: die
 * Filter der Matrix und das Beispielblatt. Ergebnis, Matrix, Rohpaare und
 * Fehlergrund liefern die Ableitungen aus Model und Arbeitsblatt; die Engine
 * läuft je Änderung einmal (Merker in `analyze.js`).
 */
import { defineModel, text, number, boolean, oneOf, list, map, columnRef, hasChartSettings } from '../../../core/model.js';
import scatterChart from '../../../widgets/scatter-chart/schema.js';
import { analyze, errorMessage } from './analyze.js';
import { confFromSetting } from './confidence.js';
import { lagResult } from './lag.js';
import { totalRowCount } from '../../../core/include-totals.js';
import { from0, from1_0 } from './migrations.js';

/** @typedef {import('./analyze.js').PairResult} PairResult */
/** @typedef {import('./analyze.js').MatrixResult} MatrixResult */
/** @typedef {import('./analyze.js').MatrixPair} MatrixPair */
/** @typedef {import('./analyze.js').CorrError} CorrError */
/** @typedef {import('./lag.js').CrossCorrelation} CrossCorrelation */

/**
 * Schlüssel eines Spaltenbezugs zum Vergleich.
 * @param {{ instanceId: string, sheetId?: string, columnId: string }} r
 * @returns {string}
 */
export const refKey = (r) => `${r.instanceId}|${r.sheetId ?? ''}|${r.columnId}`;

/** Persisted state of the correlation module: the selected columns in click order, the confidence level and the matrix coefficient. */
export class State extends defineModel({
  version: '1.1',
  migrations: { '0→1.0': from0, '1.0→1.1': from1_0 },
  fields: {
    colRefs: list(columnRef({ nullable: false, types: ['numeric', 'currency', 'percent', 'date', 'time'], minCount: 5 }), { default: [] }),
    /** Total rows of a linked table count as well; off for a new analysis, on for one stored before the field existed. */
    includeTotals: boolean({ default: false }),
    confidenceLevel: number({ min: 0.5, max: 0.9999, default: (c) => confFromSetting(c.confidenceLevel) }),
    matrixMethod: oneOf(['pearson', 'spearman', 'kendall'], { default: 'pearson' }),
    /** calculate the time lag of two columns; the rows must be in time order */
    lagAnalysis: boolean({ default: false }),
    /** largest lag; empty: a rule of the engine */
    maxLag: number({ nullable: true, default: null, integer: true, min: 1 }),
    ccfEdits: scatterChart.edits({ label: 'sectionLag' }),
    pairEdits: scatterChart.edits({ label: 'sectionScatter' }),
    matrixEdits: map(text(), scatterChart.edits({ label: 'sectionScatterMatrix' })),
  },
  view: {
    filterMinR: number({ nullable: true, min: 0, max: 1 }),
    filterMaxP: number({ nullable: true, min: 0, max: 1 }),
    exampleWorksheetId: text({ nullable: true }),
  },
  invariants: {
    uniqueColumnRefs: {
      fields: ['colRefs'],
      test(m) {
        const keys = m.colRefs.map(refKey);
        return new Set(keys).size === keys.length;
      },
      repair(m) {
        const seen = new Set();
        m._v.colRefs = m._v.colRefs.filter((/** @type {any} */ r) => {
          const k = refKey(r);
          if (seen.has(k)) return false;
          seen.add(k);
          return true;
        });
      },
    },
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
    totalRows(src) { return totalRowCount(src, this.colRefs); },
    /**
     * Die Parameterfelder, die im aktuellen Stand wirken: das
     * Konfidenzniveau, in der Matrix dazu der Koeffizient, bei zwei Spalten
     * der Schalter für den Zeitversatz und, wenn er an ist, der größte Versatz.
     *
     * @param {import('../../../core/source-reader.js').Source} src Leser des Arbeitsblatts
     * @this {import('./model.types.js').StateModel}
     * @returns {string[]}
     */
    activeParams(src) {
      const { mode } = analyze(this, src);
      if (mode === 'matrix') return ['confidenceLevel', 'matrixMethod'];
      if (mode === 'pairwise') return ['confidenceLevel', 'lagAnalysis', ...(this.lagAnalysis ? ['maxLag'] : [])];
      return ['confidenceLevel'];
    },
    /**
     * Die Spaltenfelder mit mehreren Bezügen, die im aktuellen Stand wirken.
     * @returns {string[]}
     */
    activeMultiSlots() { return ['colRefs']; },
    /**
     * `'pairwise'` bei zwei Spalten mit Ergebnis, `'matrix'` ab drei
     * lesbaren Spalten, sonst `'none'`.
     *
     * @param {import('../../../core/source-reader.js').Source} src Leser des Arbeitsblatts
     * @this {import('./model.types.js').StateModel}
     * @returns {'pairwise'|'matrix'|'none'}
     */
    mode(src) {
      return analyze(this, src).mode;
    },
    /**
     * Die paarweise Auswertung (genau zwei Spalten); `null` sonst oder ohne
     * Ergebnis.
     *
     * @param {import('../../../core/source-reader.js').Source} src Leser des Arbeitsblatts
     * @this {import('./model.types.js').StateModel}
     * @returns {PairResult|null}
     */
    result(src) {
      return analyze(this, src).result;
    },
    /**
     * Die Korrelationsmatrix (ab drei Spalten); `null` sonst.
     *
     * @param {import('../../../core/source-reader.js').Source} src Leser des Arbeitsblatts
     * @this {import('./model.types.js').StateModel}
     * @returns {MatrixResult|null}
     */
    matrixResult(src) {
      return analyze(this, src).matrixResult;
    },
    /**
     * The correlation per time lag of two columns; `null` unless switched on,
     * and without a pairwise result.
     *
     * @param {import('../../../core/source-reader.js').Source} src Leser des Arbeitsblatts
     * @this {import('./model.types.js').StateModel}
     * @returns {CrossCorrelation|null}
     */
    crossCorrelation(src) {
      return this.lagAnalysis && analyze(this, src).mode === 'pairwise' ? lagResult(this, src) : null;
    },
    /**
     * Die gepaarten Rohwerte je Spaltenpaar mit Ergebnis.
     *
     * @param {import('../../../core/source-reader.js').Source} src Leser des Arbeitsblatts
     * @this {import('./model.types.js').StateModel}
     * @returns {MatrixPair[]}
     */
    pairs(src) {
      return analyze(this, src).pairs;
    },
    /**
     * Warum es kein Ergebnis gibt, mit dem Text in der aktiven Sprache;
     * `null` mit Ergebnis oder unter zwei Spalten.
     *
     * @param {import('../../../core/source-reader.js').Source} src Leser des Arbeitsblatts
     * @param {unknown} _d
     * @param {(key: string, params?: object) => string} t Übersetzer des Moduls
     * @this {import('./model.types.js').StateModel}
     * @returns {CorrError|null}
     */
    error(src, _d, t) {
      const e = analyze(this, src).error;
      if (!e) return null;
      return { ...e, message: errorMessage(e, t) };
    },
  },
  derivedBulk: ['pairs'],
}) {
  /**
   * Inhalt hat die Instanz, sobald eine Spalte gewählt oder ein Diagramm eingestellt ist.
   * @returns {boolean}
   */
  hasContent() {
    return this.colRefs.length > 0 || hasChartSettings(this);
  }
}
