/**
 * D.Mike — Regelkarte seltener Ereignisse (g-Karte, t-Karte): Model.
 *
 * Gespeichert werden der Kartentyp und die Spalte der Zählwerte bzw. Zeiten
 * zwischen Ereignissen. Inhalt sind auch die Editor-Einstellungen des Diagramms.
 * Ansicht: das Beispielblatt. Ergebnis und Punkte liefern die Ableitungen aus
 * Model und Arbeitsblatt; die Engine läuft je Änderung einmal (Merker in
 * `analyze.js`).
 */
import { defineModel, command, text, number, boolean, date, oneOf, list, object, map, columnRef } from '../../../core/model.js';
import { sourceColumns } from '../../../core/source-columns.js';
import { signalNotes } from '../../../core/signal-notes.js';
import controlChart from '../../../widgets/control-chart/schema.js';
import { inputValues, inputsOf, analyze, resultOf, pointsOf, isPointRow, signalsOf } from './analyze.js';
import { from0, from1_0 } from './migrations.js';

/** @typedef {import('./analyze.js').Result} Result */
/** @typedef {import('./analyze.js').Point} Point */

/** Die Kartentypen (gleich dem Literal im Schema und den Schlüsseln von `ENGINES`). */
export const CHART_TYPE_IDS = Object.freeze(['g', 't']);

/**
 * Die Rechnung zum Stand des Models.
 * @param {import('./model.types.js').StateModel} m
 * @param {import('../../../core/source-reader.js').Source} src
 * @returns {import('./analyze.js').Analysis|null}
 */
const analysisOf = (m, src) => analyze(inputsOf(inputValues(m, sourceColumns(src)), m));

/** The annotations on the signalling points: signal log and commands. */
export const NOTES = signalNotes({
  refsOf: (m) => (m.columnRef ? [m.columnRef] : []),
  keep: isPointRow,
  signalsOf: (m, src) => signalsOf(analysisOf(m, src)),
}, sourceColumns);

export const State = defineModel({
  version: '1.1',
  migrations: { '0→1.0': from0, '1.0→1.1': from1_0 },
  fields: {
    chartTypeId: oneOf(['g', 't'], { default: 'g' }),
    columnRef: columnRef({ types: ['numeric'], minCount: 2, nullable: true }),
    chart: controlChart.edits(),
    annotationSets: list(object({
      refs: list(columnRef({ nullable: false })),
      annotations: map(text(), object({ comment: text(), excluded: boolean(), date: text(), user: text() })),
    }), { apiWrite: false }),
  },
  view: {
    exampleWorksheetId: text({ nullable: true }),
  },
  derived: {
    /**
     * Grenzen, Mittellinie, Streuung und Signalpunkte; bei der t-Karte die
     * Kennzahlen auf der Originalskala, `plotted` auf der gezeichneten.
     * `null` ohne Spalte, bei einer nicht lesbaren Spalte, unter zwei
     * verwertbaren Werten (t: positiven) oder bei einem Rechenfehler.
     *
     * @param {import('../../../core/source-reader.js').Source} src Leser des Arbeitsblatts
     * @this {import('./model.types.js').StateModel}
     * @returns {Result|null}
     */
    result(src) {
      return resultOf(analysisOf(this, src));
    },
    /**
     * Je gezeichnetem Platz der Wert auf der gezeichneten Skala und ob er
     * außerhalb der Grenzen liegt; an den Lücken der t-Karte ohne Wert. Leer
     * ohne Ergebnis.
     *
     * @param {import('../../../core/source-reader.js').Source} src Leser des Arbeitsblatts
     * @this {import('./model.types.js').StateModel}
     * @returns {Point[]}
     */
    points(src) {
      return pointsOf(analysisOf(this, src));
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
    activeParams() { return ['chartTypeId']; },
    /**
     * Die Spaltenfelder, die im aktuellen Stand wirken.
     * @returns {string[]}
     */
    activeColumnSlots() { return ['columnRef']; },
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
