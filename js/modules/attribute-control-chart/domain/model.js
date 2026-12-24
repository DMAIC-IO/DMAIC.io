/**
 * D.Mike — Attributive Regelkarte: Model.
 *
 * Gespeichert wird die Konfiguration und die Anmerkungen je Punkt (je
 * Spaltenpaar, `annotations.js`); Grenzen und Verletzungen rechnet
 * die Ableitung `analysis` aus Model und Arbeitsblatt. Ob die
 * Stichprobenspalte (p, u) und das konstante n (np) gelten, entscheidet der
 * Kartentyp in der Ansicht; gespeichert werden beide immer. Die Kartentypen
 * und Regeln entsprechen der Engine (attribute-control-chart-engine.js).
 */
import { defineModel, command, number, boolean, oneOf, list, columnRef, text, map, object, date } from '../../../core/model.js';
import { getAttributeChartType } from '../../../engines/attribute-control-chart-engine.js';
import { requireKnownId } from '../../../core/validate.js';
import { analyzeState, resultOf, pointsOf, uniqueViolations, pointCount, HISTORICAL_FIELD } from './analyze.js';
import { annotationsOf, storedAnnotationsOf, rowOfPoint, withAnnotation } from './annotations.js';
import { mergeAnnotation, signalLogOf, isPositionKey, storedKeyAt, requireRowKey } from '../../../core/point-annotations.js';
import { from0, from10, from11, from12, from13 } from './migrations.js';
import { readColumn, columnRowIds } from '../../../core/source-columns.js';
import controlChart from '../../../widgets/control-chart/schema.js';

/** @typedef {import('./analyze.js').Analysis} Analysis */
/** @typedef {import('./analyze.js').Result} Result */
/** @typedef {import('./analyze.js').Point} Point */

/**
 * The analysis for the state of the model.
 * @param {any} m
 * @param {import('../../../core/source-reader.js').Source} src
 * @returns {Analysis|null}
 */
const analysisOf = (m, src) => analyzeState(m, (ref) => readColumn(src, /** @type {any} */ (ref))?.values ?? null,
  (ref) => columnRowIds(src, /** @type {any} */ (ref)));

/**
 * The row key a model command writes under (`requireRowKey`), with the rows of
 * the worksheet reader (`reads: true`, given by the instances service). When
 * the engine fails there are no points and no rows.
 * @param {any} m the model
 * @param {number} index point, from 0
 * @param {string|undefined} row the row the caller named
 * @param {import('../../../core/source-reader.js').Source|null} src reader of the worksheet, or `null`
 * @returns {string|null}
 */
function rowKeyOf(m, index, row, src) {
  /** @type {string[]|null} */
  let rows = null;
  try { rows = src ? analysisOf(m, src)?.rows ?? null : null; } catch { /* no result, no rows */ }
  return requireRowKey(storedAnnotationsOf(m), rows, index, row);
}

export const State = defineModel({
  version: '1.4',
  migrations: { '0→1.0': from0, '1.0→1.1': from10, '1.1→1.2': from11, '1.2→1.3': from12, '1.3→1.4': from13 },
  fields: {
    chartTypeId: oneOf(['p', 'np', 'c', 'u']),
    defectsRef: columnRef({ types: ['numeric'], minCount: 2 }),
    sizeRef: columnRef({ types: ['numeric'], minCount: 2 }),
    constantN: number({ integer: true, min: 1, default: 50 }),
    baselineCount: number({ integer: true, min: 1, nullable: true }),
    stagesText: text(),
    stageRef: columnRef({ types: ['text', 'numeric', 'date', 'time'], nullable: true }),
    labelRef: columnRef({ types: ['text', 'numeric', 'date', 'time'], nullable: true }),
    // One historical value per plotted quantity (p and np share the fraction).
    historicalP: number({ min: 0, max: 1, nullable: true }),
    historicalC: number({ min: 0, nullable: true }),
    historicalU: number({ min: 0, nullable: true }),
    enabledRules: list(oneOf([1, 2, 3, 5, 6]), { unique: true, sorted: true, default: [1] }),
    annotations: map(text(), object({ comment: text(), excluded: boolean(), date: text(), user: text() }), { apiWrite: false }),
    annotationPair: object({ defectsRef: columnRef({ nullable: true }), sizeRef: columnRef({ nullable: true }) }, { nullable: true, apiWrite: false }),
    pairAnnotations: list(object({
      defectsRef: columnRef({ nullable: true }),
      sizeRef: columnRef({ nullable: true }),
      annotations: map(text(), object({ comment: text(), excluded: boolean(), date: text(), user: text() })),
    }), { apiWrite: false }),
    controlChartEdits: controlChart.edits(),
  },
  view: {
    exampleWorksheetId: text({ nullable: true }),
  },
  derived: {
    /**
     * Grenzen und Verletzungen; null ohne die nötigen Spalten oder mit weniger als 2 Punkten.
     *
     * @param {import('../../../core/source-reader.js').Source} src Leser der Arbeitsblätter
     * @this {import('./model.types.js').StateModel}
     * @returns {Analysis|null}
     */
    analysis(src) { return analysisOf(this, src); },
    /**
     * Das Ergebnis als Zahlen.
     *
     * @param {import('../../../core/source-reader.js').Source} _src Leser der Arbeitsblätter
     * @param {{ analysis: any }} d
     * @this {import('./model.types.js').StateModel}
     * @returns {Result|null}
     */
    result(_src, d) { return resultOf(d.analysis, this.chartTypeId); },
    /**
     * Je Punkt eine Zeile.
     *
     * @param {import('../../../core/source-reader.js').Source} _src Leser der Arbeitsblätter
     * @param {{ analysis: any }} d
     * @returns {Point[]}
     */
    points(_src, d) { return pointsOf(d.analysis); },
    /**
     * The signal log: one entry per signalling point with its rules and the
     * annotation (comment, date, user, acknowledged). Empty without an
     * analysis; annotations beyond the point count are ignored.
     *
     * @param {import('../../../core/source-reader.js').Source} _src
     * @param {{ analysis: any }} d
     * @this {import('./model.types.js').StateModel}
     * @returns {Array<{ index: number, rules: number[], comment: string, date: string, user: string, excluded: boolean, acknowledged: boolean, row: string|null }>}
     */
    signalLog(_src, d) {
      if (!d.analysis?.result) return [];
      const { rows } = d.analysis;
      return signalLogOf(uniqueViolations(d.analysis.violations), annotationsOf(this, rows), pointCount(d.analysis))
        .map((e) => ({ ...e, row: rowOfPoint(this, rows, e.index) }));
    },
    /**
     * Die Spaltenfelder des Kartentyps.
     *
     * @this {import('./model.types.js').StateModel}
     * @returns {('defectsRef'|'sizeRef'|'stageRef'|'labelRef')[]}
     */
    activeColumnSlots() {
      const sized = Boolean(getAttributeChartType(this.chartTypeId)?.requiresSampleSize);
      return ['defectsRef', ...(sized ? /** @type {const} */ (['sizeRef']) : []), 'stageRef', 'labelRef'];
    },
    /**
     * Die Einstellungen des Kartentyps.
     *
     * @this {import('./model.types.js').StateModel}
     * @returns {string[]}
     */
    activeParams() {
      const np = Boolean(getAttributeChartType(this.chartTypeId)?.requiresConstantN);
      return ['chartTypeId', ...(np ? ['constantN'] : []), 'baselineCount', 'stagesText', HISTORICAL_FIELD[this.chartTypeId], 'enabledRules'];
    },
  },
  derivedBulk: ['points'],
  commands: {
    toggleRule: command({
      params: { ruleId: oneOf([1, 2, 3, 5, 6]), on: boolean() },
      run({ ruleId, on }) {
        this.enabledRules = on ? [...this.enabledRules, ruleId] : this.enabledRules.filter((r) => r !== ruleId);
      },
    }),
    removeAnnotation: command({
      params: { index: number({ integer: true, min: 0 }), row: text({ optional: true }) },
      reads: true,
      run({ index, row }, src) {
        const stored = storedAnnotationsOf(this);
        const key = rowKeyOf(this, index, row, src);
        if (storedKeyAt(stored, index, key) === null) {
          requireKnownId('index', index, Object.keys(stored).filter(isPositionKey).map(Number));
        }
        Object.assign(this, withAnnotation(this, index, null, key));
      },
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
      run({ index, row, comment, date: day, user }, src) {
        const stored = storedAnnotationsOf(this);
        const key = rowKeyOf(this, index, row, src);
        const prev = storedKeyAt(stored, index, key);
        const merged = mergeAnnotation(prev === null ? undefined : stored[prev], { comment, date: day, user });
        Object.assign(this, withAnnotation(this, index, merged, key));
      },
    }),
  },
});
