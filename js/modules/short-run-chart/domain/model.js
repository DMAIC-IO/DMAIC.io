/**
 * D.Mike — Kurzserien-Regelkarte (Z-MR): Model.
 *
 * Gespeichert werden die Messwert- und die Teilespalte. Inhalt sind auch die
 * Editor-Einstellungen je Teilkarte (`charts`, Schlüssel `z` und `mr`). Ansicht:
 * das Beispielblatt. Ergebnis, Punkte und Hinweis liefern die Ableitungen aus
 * Model und Arbeitsblatt; die Engine läuft je Änderung einmal (Merker in
 * `analyze.js`).
 */
import { defineModel, command, text, number, boolean, date, list, object, map, columnRef } from '../../../core/model.js';
import { sourceColumns } from '../../../core/source-columns.js';
import { signalNotes } from '../../../core/signal-notes.js';
import controlChart from '../../../widgets/control-chart/schema.js';
import { inputPairs, inputsOf, analyze, resultOf, pointsOf, skippedOf, isPointRow, signalsOf } from './analyze.js';
import { from0, from1_0 } from './migrations.js';

/** @typedef {import('./analyze.js').Result} Result */
/** @typedef {import('./analyze.js').Point} Point */

/**
 * Die Teilkarten mit eigenen Editor-Einstellungen (Schlüssel von `charts`):
 * z-Karte und MR-Karte der z-Werte.
 */
export const CHART_KEYS = Object.freeze(['z', 'mr']);

/**
 * Die Rechnung zum Stand des Models.
 * @param {import('./model.types.js').StateModel} m
 * @param {import('../../../core/source-reader.js').Source} src
 * @returns {import('./analyze.js').Analysis|null}
 */
const analysisOf = (m, src) => analyze(inputsOf(inputPairs(m, sourceColumns(src))));

/** The annotations on the signalling points: signal log and commands. */
export const NOTES = signalNotes({
  refsOf: (m) => (m.valuesRef && m.groupsRef ? [m.valuesRef, m.groupsRef] : []),
  keep: isPointRow,
  signalsOf: (m, src) => signalsOf(analysisOf(m, src)),
}, sourceColumns);

export const State = defineModel({
  version: '1.1',
  migrations: { '0→1.0': from0, '1.0→1.1': from1_0 },
  fields: {
    valuesRef: columnRef({ types: ['numeric'], minCount: 4, nullable: true }),
    groupsRef: columnRef({ types: ['numeric', 'text'], minCount: 4, nullable: true }),
    charts: map(text(), controlChart.edits()),
    annotationSets: list(object({
      refs: list(columnRef({ nullable: false })),
      annotations: map(text(), object({ comment: text(), excluded: boolean(), date: text(), user: text() })),
    }), { apiWrite: false }),
  },
  view: {
    exampleWorksheetId: text({ nullable: true }),
  },
  invariants: {
    chartKeys: {
      fields: ['charts'],
      test(m) { return Object.keys(m.charts).every((k) => CHART_KEYS.includes(k)); },
      repair(m) {
        const charts = /** @type {Record<string, unknown>} */ (m._v.charts);
        m._v.charts = Object.fromEntries(Object.entries(charts).filter(([k]) => CHART_KEYS.includes(k)));
      },
    },
  },
  derived: {
    /**
     * Kennzahlen je Teil, Grenzen der z- und der MR-Karte und die
     * Signalpunkte beider Karten; `null` ohne eine der Spalten, bei einer
     * nicht lesbaren Spalte, unter vier verwertbaren Paaren oder bei einem
     * Rechenfehler.
     *
     * @param {import('../../../core/source-reader.js').Source} src Leser des Arbeitsblatts
     * @this {import('./model.types.js').StateModel}
     * @returns {Result|null}
     */
    result(src) {
      return resultOf(analysisOf(this, src));
    },
    /**
     * Je verwertetem Paar der z-Wert, die gleitende Spannweite (in der
     * ersten Zeile und an Teilen ohne Streuung ohne Wert) und ob einer davon ein Signal ist. Leer ohne
     * Ergebnis.
     *
     * @param {import('../../../core/source-reader.js').Source} src Leser des Arbeitsblatts
     * @this {import('./model.types.js').StateModel}
     * @returns {Point[]}
     */
    points(src) {
      return pointsOf(analysisOf(this, src));
    },
    /**
     * Der Hinweis auf Werte aus Teilen ohne Streuung (als z = 0 gezeichnet) in
     * der aktiven Sprache, wie ihn die Oberfläche zeigt; `null` ohne Hinweis.
     *
     * @param {import('../../../core/source-reader.js').Source} src Leser des Arbeitsblatts
     * @param {any} _d
     * @param {(key: string, params?: object) => string} t Übersetzer des Moduls
     * @this {import('./model.types.js').StateModel}
     * @returns {string|null}
     */
    warningMsg(src, _d, t) {
      const count = skippedOf(analysisOf(this, src));
      return count > 0 ? t('warningSkipped', { count }) : null;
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
     * Die Spaltenfelder, die im aktuellen Stand wirken.
     * @returns {string[]}
     */
    activeColumnSlots() { return ['valuesRef', 'groupsRef']; },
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
