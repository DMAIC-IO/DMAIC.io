/**
 * D.Mike — Multivariate Regelkarte (Hotelling T²): Model.
 *
 * Gespeichert werden die gemeinsam überwachten Zahlenspalten (`columnRefs`), die
 * Fehlalarmrate α und die Länge der Phase I (`baselineCount`, `null` für alle
 * Zeilen) und das Schätzverfahren der Kovarianz (`covarianceMethod`). Inhalt sind auch die Editor-Einstellungen des Diagramms. Ansicht: das
 * Beispielblatt. Ergebnis, Punkte und Fehlergrund liefern die Ableitungen aus
 * Model und Arbeitsblatt; die Engine läuft je Änderung einmal (Merker in
 * `analyze.js`).
 */
import { defineModel, command, text, number, boolean, date, oneOf, list, object, map, columnRef } from '../../../core/model.js';
import { sourceColumns } from '../../../core/source-columns.js';
import { signalNotes } from '../../../core/signal-notes.js';
import controlChart from '../../../widgets/control-chart/schema.js';
import { inputRows, optionsOf, analyze, resultOf, pointsOf, errorOf, isPointRow, signalsOf } from './analyze.js';
import { messageOf } from './format.js';
import { from0, from1_0, from1_1 } from './migrations.js';

/** @typedef {import('./analyze.js').Result} Result */
/** @typedef {import('./analyze.js').Point} Point */
/** @typedef {import('./analyze.js').Reason} Reason */

/** Vorgabe für α: die 3σ-Konvention (gleich dem Literal im Schema und der Engine). */
export const ALPHA_DEFAULT = 0.0027;

/**
 * Schlüssel eines Spaltenbezugs zum Vergleich.
 * @param {{ instanceId: string, sheetId?: string, columnId: string }} r
 * @returns {string}
 */
const refKey = (r) => `${r.instanceId}|${r.sheetId ?? ''}|${r.columnId}`;

/**
 * Die Rechnung zum Stand des Models.
 * @param {import('./model.types.js').StateModel} m
 * @param {import('../../../core/source-reader.js').Source} src
 * @returns {import('./analyze.js').Analysis|null}
 */
const analysisOf = (m, src) => analyze(inputRows(m, sourceColumns(src)), optionsOf(m));

/** The annotations on the signalling points: signal log and commands. */
export const NOTES = signalNotes({
  refsOf: (m) => [...m.columnRefs],
  keep: isPointRow,
  signalsOf: (m, src) => signalsOf(analysisOf(m, src)),
}, sourceColumns);

export const State = defineModel({
  version: '1.2',
  migrations: { '0→1.0': from0, '1.0→1.1': from1_0, '1.1→1.2': from1_1 },
  fields: {
    columnRefs: list(columnRef({ types: ['numeric'], minCount: 4, nullable: false })),
    alpha: number({ exclusiveMin: 0, exclusiveMax: 1, default: 0.0027 }),
    baselineCount: number({ integer: true, min: 1, nullable: true }),
    covarianceMethod: oneOf(['sample', 'successive'], { default: 'sample' }),
    chart: controlChart.edits(),
    annotationSets: list(object({
      refs: list(columnRef({ nullable: false })),
      annotations: map(text(), object({ comment: text(), excluded: boolean(), date: text(), user: text() })),
    }), { apiWrite: false }),
  },
  view: {
    exampleWorksheetId: text({ nullable: true }),
  },
  invariants: {
    uniqueColumnRefs: {
      fields: ['columnRefs'],
      test(m) {
        const keys = m.columnRefs.map(refKey);
        return new Set(keys).size === keys.length;
      },
      repair(m) {
        const seen = new Set();
        m._v.columnRefs = m._v.columnRefs.filter((/** @type {any} */ r) => {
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
     * T²-Grenzen, Mittelwert und Kovarianz der Phase I und die Signalzeilen;
     * `null` unter zwei Variablen, bei einer nicht lesbaren Spalte, mit zu
     * wenigen vollständigen Zeilen oder bei einem Fehler.
     *
     * @param {import('../../../core/source-reader.js').Source} src Leser des Arbeitsblatts
     * @this {import('./model.types.js').StateModel}
     * @returns {Result|null}
     */
    result(src) {
      return resultOf(analysisOf(this, src));
    },
    /**
     * Je vollständiger Zeile der T²-Wert und ob sie über der Grenze ihrer Phase liegt;
     * leer ohne Ergebnis.
     *
     * @param {import('../../../core/source-reader.js').Source} src Leser des Arbeitsblatts
     * @this {import('./model.types.js').StateModel}
     * @returns {Point[]}
     */
    points(src) {
      return pointsOf(analysisOf(this, src));
    },
    /**
     * Der Grund, warum nicht gerechnet wurde (Schlüssel), oder `null`.
     *
     * @param {import('../../../core/source-reader.js').Source} src Leser des Arbeitsblatts
     * @this {import('./model.types.js').StateModel}
     * @returns {Reason|null}
     */
    error(src) {
      return errorOf(analysisOf(this, src));
    },
    /**
     * Der Text zum Grund in der aktiven Sprache, wie ihn der Fehlerkasten
     * zeigt; `null` ohne Grund.
     *
     * @param {import('../../../core/source-reader.js').Source} src Leser des Arbeitsblatts
     * @param {any} _d
     * @param {(key: string, params?: object) => string} t Übersetzer des Moduls
     * @this {import('./model.types.js').StateModel}
     * @returns {string|null}
     */
    message(src, _d, t) {
      return messageOf(analysisOf(this, src), t);
    },
    /**
     * The signal log: one entry per signalling point with the check that
     * signalled, in the app language, and the annotation of the point.
     * Empty without a result.
     *
     * @param {import('../../../core/source-reader.js').Source} src reader of the worksheets
     * @param {any} _d
     * @param {(key: string, params?: object) => string} t translator of the module
     * @this {import('./model.types.js').StateModel}
     * @returns {Array<{ index: number, rules: number[], signal: string, comment: string, date: string, user: string, excluded: boolean, acknowledged: boolean, row: string|null }>}
     */
    signalLog(src, _d, t) {
      return NOTES.log(this, src, t) ?? [];
    },
    /**
     * Die Parameterfelder, die im aktuellen Stand wirken.
     * @returns {string[]}
     */
    activeParams() { return ['alpha', 'baselineCount', 'covarianceMethod']; },
    /**
     * Die Spaltenfelder mit mehreren Bezügen, die im aktuellen Stand wirken.
     * @returns {string[]}
     */
    activeMultiSlots() { return ['columnRefs']; },
  },
  derivedBulk: ['points'],
  commands: {
    removeAnnotation: command({
      params: { index: number({ integer: true, min: 0 }), row: text({ optional: true }) },
      reads: true,
      run(params, src) { NOTES.remove(this, params, src); },
    }),
    annotate: command({
      params: {
        index: number({ integer: true, min: 0 }),
        row: text({ optional: true }),
        comment: text({ optional: true }),
        date: date({ empty: true, optional: true }),
        user: text({ optional: true }),
      },
      reads: true,
      run(params, src) { NOTES.annotate(this, params, src); },
    }),
  },
});
