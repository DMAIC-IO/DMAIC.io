/**
 * D.Mike — Transformierte I-MR-Karte: Model.
 *
 * Gespeichert werden die Messwertspalte, die Art, λ zu bestimmen (`lambdaMode`),
 * und das vorgegebene λ (`lambdaManual`, wirkt nur im Modus `manual`). Inhalt
 * sind auch die Editor-Einstellungen der Einzelwertkarte (`chart`) und der
 * MR-Karte (`mrChart`). Ansicht: das Beispielblatt. Gerechnet wird nicht hier:
 * Ergebnis und Punkte liefert der auto-Task `analysis` des Viewmodels
 * (`analyze.js`, die Schätzung von λ ist zu teuer für eine Ableitung). Only the
 * derived `signalLog` computes here, so that other modules read the signals of a
 * chart that is not open; `analyze` keeps its last input.
 */
import { defineModel, command, text, number, boolean, date, oneOf, list, object, map, columnRef } from '../../../core/model.js';
import { signalNotes } from '../../../core/signal-notes.js';
import { sourceColumns } from '../../../core/source-columns.js';
import controlChart from '../../../widgets/control-chart/schema.js';
import { inputValues, lambdaOf, analyze, isPointRow, signalsOf } from './analyze.js';
import { from0, from1_0 } from './migrations.js';

/** Die Arten, λ zu bestimmen: aus den Daten geschätzt oder von Hand gesetzt (gleich dem Literal im Schema). */
export const LAMBDA_MODES = Object.freeze(['auto', 'manual']);

/**
 * The calculation for the state of the model.
 * @param {any} m
 * @param {import('../../../core/source-reader.js').Source} src
 * @returns {import('./analyze.js').Analysis|null}
 */
const analysisOf = (m, src) => analyze(inputValues(m, sourceColumns(src)), lambdaOf(m));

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
    columnRef: columnRef({ types: ['numeric'], minCount: 5 }),
    lambdaMode: oneOf(['auto', 'manual'], { default: 'auto' }),
    lambdaManual: number({ default: 0 }),
    chart: controlChart.edits({ label: 'chartI' }),
    mrChart: controlChart.edits({ label: 'chartMr' }),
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
     * The signal log: one entry per signalling point with the check that
     * signalled, in the app language, and the annotation of the point.
     * `null` without a result.
     *
     * @param {import('../../../core/source-reader.js').Source} src reader of the worksheets
     * @param {any} _d
     * @param {(key: string, params?: object) => string} t translator of the module
     * @this {import('./model.types.js').StateModel}
     * @returns {Array<{ index: number, rules: number[], signal: string, comment: string, date: string, user: string, excluded: boolean, acknowledged: boolean, row: string|null }>|null}
     */
    signalLog(src, _d, t) {
      return NOTES.log(this, src, t);
    },
    /**
     * Die Parameterfelder, die im aktuellen Stand wirken: im Modus `manual`
     * auch `lambdaManual`.
     * @this {import('./model.types.js').StateModel}
     * @returns {string[]}
     */
    activeParams() { return this.lambdaMode === 'manual' ? ['lambdaMode', 'lambdaManual'] : ['lambdaMode']; },
    /**
     * Die Spaltenfelder, die im aktuellen Stand wirken.
     * @returns {string[]}
     */
    activeColumnSlots() { return ['columnRef']; },
  },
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
    /**
     * Wechselt die Art, λ zu bestimmen. Beim Wechsel auf `manual` übernimmt
     * es ein mitgegebenes λ (das geschätzte des letzten Ergebnisses) nach
     * `lambdaManual`; ohne λ bleibt der gespeicherte Wert. Ein Schritt.
     */
    setLambdaMode: command({
      params: { mode: oneOf(['auto', 'manual']), lambda: number({ nullable: true, optional: true }) },
      run({ mode, lambda }) {
        this.lambdaMode = mode;
        if (mode === 'manual' && lambda != null) this.lambdaManual = lambda;
      },
    }),
  },
});
