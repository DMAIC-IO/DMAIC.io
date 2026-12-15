/**
 * D.Mike — Regelkarte für Variablen (I-MR, X̄-R, X̄-S): Model.
 *
 * Gespeichert werden Kartentyp, Untergruppengröße, Messwertspalte, Phase I,
 * Stufen, Spezifikationsgrenzen, die angehakten Nelson-Regeln, die
 * Anmerkungen je Punkt (je Spalte und Untergruppengröße, `annotations.js`) und die für
 * Phase II eingefrorenen Grenzen. Ansicht:
 * die Editor-Einstellungen je Teilkarte (`charts`) und das Beispielblatt.
 * Ergebnis und Punkte liefern die Ableitungen aus Model und Arbeitsblatt; die
 * Engine läuft je wirksamer Änderung einmal (Merker in `analyze.js`).
 *
 * Anmerkungen und eingefrorene Grenzen schreibt der Agent nur über Kommandos:
 * das Setzen einer Anmerkung prüft den Punkt, das Einfrieren braucht die
 * gerechneten Grenzen, beides sieht nur die Ansicht über das Arbeitsblatt.
 * Kartentypen, Regeln und Untergruppenbereiche entsprechen der Engine
 * (`engines/control-chart-engine.js`); die Gleichheit sichert ein Unit-Test.
 */
import {
  defineModel, command, text, number, boolean, oneOf, list, map, object, columnRef, date,
} from '../../../core/model.js';
import { requireKnownId, requireForm } from '../../../core/validate.js';
import { sourceColumns } from '../../../core/source-columns.js';
import { commandSource } from '../../../core/source-reader.js';
import controlChart from '../../../widgets/control-chart/schema.js';
import { inputsOf, analyze, resultOf, pointsOf, allViolations, pointCount } from './analyze.js';
import { annotationsOf, withAnnotation, storedAnnotationsOf, storedKeyAt, isPositionKey, rowOfPoint } from './annotations.js';
import { mergeAnnotation, signalLogOf } from '../../../core/point-annotations.js';
import { from0, from10, from11, from12, from13 } from './migrations.js';

/** @typedef {import('./analyze.js').Result} Result */

/**
 * Erlaubte Untergruppengröße je Kartentyp (kleinste, größte): 1 bei I-MR,
 * 2 bis 10 bei X̄-R, 2 bis 25 bei X̄-S.
 * @type {Readonly<Record<'i-mr'|'xbar-r'|'xbar-s', readonly number[]>>}
 */
export const SUBGROUP_RANGE = Object.freeze({
  'i-mr': Object.freeze([1, 1]),
  'xbar-r': Object.freeze([2, 10]),
  'xbar-s': Object.freeze([2, 25]),
});

/**
 * Die Teilkarten mit eigenen Editor-Einstellungen (Schlüssel von `charts`):
 * I und MR (I-MR), X̄ und R (X̄-R), X̄ und S (X̄-S); X̄-R und X̄-S teilen `xbar`.
 */
export const CHART_KEYS = Object.freeze(['i', 'mr', 'xbar', 'r', 's']);

/**
 * Die Untergruppengröße `n`, geklemmt in den Bereich des Kartentyps.
 * @param {'i-mr'|'xbar-r'|'xbar-s'} chartTypeId
 * @param {number} n
 * @returns {number}
 */
export function clampSubgroup(chartTypeId, n) {
  const [lo, hi] = SUBGROUP_RANGE[chartTypeId];
  return Math.max(lo, Math.min(hi, n));
}

/**
 * The row key a model command writes under. A row of digits would read as a
 * position and is rejected. Without a row the point's row at call time is used
 * (`rowAtCall`, through the instances service); without one either the write
 * is positional, which is rejected once the set holds row-keyed entries (a
 * position entry could hide behind them).
 * @param {Record<string, unknown>} stored the stored annotations of the set
 * @param {string|undefined} row the row the caller named
 * @param {string|null} resolved the point's row at call time, or `null`
 * @returns {string|null}
 */
function checkedRow(stored, row, resolved) {
  if (row === undefined) {
    if (resolved !== null) return resolved;
    requireForm('row', row, Object.keys(stored).every(isPositionKey),
      "the row of the point as read() reports it in points[index].row or signalLog[].row (this chart's annotations follow worksheet rows)");
    return null;
  }
  requireForm('row', row, row !== '' && !isPositionKey(row), 'a worksheet row id as read() reports it in points[index].row');
  return row;
}

/**
 * The worksheet row of point `index` at call time, read through the reader the
 * instances service lends a model command (as the dialog resolves it); `null`
 * without a reader, without an ok analysis or without row ids.
 * @param {any} m the model
 * @param {number} index point, from 0
 * @param {string|undefined} row the row the caller named; when given nothing is read
 * @returns {string|null}
 */
function rowAtCall(m, index, row) {
  const src = row === undefined ? commandSource() : null;
  if (!src) return null;
  let a;
  try { a = analysisOf(m, src); } catch { return null; }
  return a?.status === 'ok' ? rowOfPoint(m, a.rows, index) : null;
}

/**
 * Die Rechnung zum Stand des Models.
 * @param {import('./model.types.js').StateModel} m
 * @param {import('../../../core/source-reader.js').Source} src
 * @returns {import('./analyze.js').Analysis|null}
 */
const analysisOf = (m, src) => analyze(inputsOf(m, sourceColumns(src)));

export const State = defineModel({
  version: '1.4',
  migrations: { '0→1.0': from0, '1.0→1.1': from10, '1.1→1.2': from11, '1.2→1.3': from12, '1.3→1.4': from13 },
  fields: {
    chartTypeId: oneOf(['i-mr', 'xbar-r', 'xbar-s']),
    subgroupSize: number({ integer: true, min: 1, max: 25, default: 1 }),
    columnRef: columnRef({ types: ['numeric'], minCount: 2, nullable: true }),
    baselineCount: number({ integer: true, min: 1, nullable: true }),
    stagesText: text(),
    usl: number({ nullable: true }),
    lsl: number({ nullable: true }),
    enabledRules: list(oneOf([1, 2, 3, 4, 5, 6, 7, 8]), { unique: true, sorted: true, default: [1] }),
    annotations: map(text(), object({ comment: text(), excluded: boolean(), date: text(), user: text() }), { agentWrite: false }),
    subgroupAnnotations: map(number({ integer: true, min: 2 }), map(text(), object({ comment: text(), excluded: boolean(), date: text(), user: text() })), { agentWrite: false }),
    annotationColumn: columnRef({ nullable: true, agentWrite: false }),
    columnAnnotations: list(object({
      columnRef: columnRef({ nullable: false }),
      annotations: map(text(), object({ comment: text(), excluded: boolean(), date: text(), user: text() })),
      subgroupAnnotations: map(number({ integer: true, min: 2 }), map(text(), object({ comment: text(), excluded: boolean(), date: text(), user: text() }))),
    }), { agentWrite: false }),
    frozenLimits: object({
      chartTypeId: oneOf(['i-mr', 'xbar-r', 'xbar-s']),
      subgroupSize: number({ integer: true, min: 1 }),
      columnRef: columnRef({ nullable: true }),
      baselineEnd: number({ nullable: true }),
      primary: object({
        cl: number({ nullable: true }),
        ucl: number({ nullable: true }),
        lcl: number({ nullable: true }),
        sigma: number({ nullable: true }),
      }),
      secondary: object({
        cl: number({ nullable: true }),
        ucl: number({ nullable: true }),
        lcl: number({ nullable: true }),
        sigma: number({ nullable: true }),
      }),
      excludedIndices: list(number({ integer: true, min: 0 })),
    }, { nullable: true, agentWrite: false }),
  },
  view: {
    exampleWorksheetId: text({ nullable: true }),
    charts: map(text(), controlChart.edits()),
  },
  invariants: {
    subgroupRange: {
      fields: ['subgroupSize', 'chartTypeId'],
      test(m) { return clampSubgroup(m.chartTypeId, m.subgroupSize) === m.subgroupSize; },
      repair(m) { m._v.subgroupSize = clampSubgroup(m._v.chartTypeId, m._v.subgroupSize); },
    },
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
     * Grenzen je Teilkarte (bei Stufen die der letzten Stufe), Fähigkeit,
     * Regelverletzungen der ersten Teilkarte und ob eingefrorene Grenzen
     * gelten; `null` ohne Spalte, bei einer nicht lesbaren Spalte, unter zwei
     * Werten oder bei einem Rechenfehler.
     *
     * @param {import('../../../core/source-reader.js').Source} src Leser des Arbeitsblatts
     * @this {import('./model.types.js').StateModel}
     * @returns {Result|null}
     */
    result(src) {
      return resultOf(analysisOf(this, src));
    },
    /**
     * Je gezeichnetem Punkt der ersten Teilkarte die Werte und Grenzen beider
     * Teilkarten und ob der Punkt eine Regel verletzt. Leer ohne Ergebnis.
     *
     * @param {import('../../../core/source-reader.js').Source} src Leser des Arbeitsblatts
     * @this {import('./model.types.js').StateModel}
     * @returns {Array<Object<string, number|boolean|string|null>>}
     */
    points(src) {
      const a = analysisOf(this, src);
      const rows = a?.status === 'ok' ? a.rows : null;
      return pointsOf(a).map((p, i) => ({ ...p, row: rowOfPoint(this, rows, i) }));
    },
    /**
     * The signal log: one entry per signalling point with its rules and the
     * annotation (comment, date, user, acknowledged). Empty without an ok
     * analysis; annotations beyond the point count are ignored.
     *
     * @param {import('../../../core/source-reader.js').Source} src
     * @this {import('./model.types.js').StateModel}
     * @returns {Array<{ index: number, rules: number[], comment: string, date: string, user: string, excluded: boolean, acknowledged: boolean, row: string|null }>}
     */
    signalLog(src) {
      const a = analysisOf(this, src);
      if (a?.status !== 'ok') return [];
      return signalLogOf(allViolations(a), annotationsOf(this, a.rows), pointCount(a))
        .map((e) => ({ ...e, row: rowOfPoint(this, a.rows, e.index) }));
    },
    /**
     * Die Spaltenfelder, die im aktuellen Stand wirken.
     * @returns {string[]}
     */
    activeColumnSlots() { return ['columnRef']; },
    /**
     * Die Einstellungen, die im aktuellen Stand wirken: die
     * Untergruppengröße nur bei X̄-R und X̄-S.
     *
     * @this {import('./model.types.js').StateModel}
     * @returns {string[]}
     */
    activeParams() {
      const xbar = this.chartTypeId !== 'i-mr';
      return ['chartTypeId', ...(xbar ? ['subgroupSize'] : []), 'baselineCount', 'stagesText', 'usl', 'lsl', 'enabledRules'];
    },
  },
  derivedBulk: ['points'],
  commands: {
    setChartType: command({
      params: { chartTypeId: oneOf(['i-mr', 'xbar-r', 'xbar-s']) },
      run({ chartTypeId }) {
        this.subgroupSize = clampSubgroup(chartTypeId, this.subgroupSize);
        this.chartTypeId = chartTypeId;
      },
    }),
    toggleRule: command({
      params: { ruleId: oneOf([1, 2, 3, 4, 5, 6, 7, 8]), on: boolean() },
      run({ ruleId, on }) {
        this.enabledRules = on ? [...this.enabledRules, ruleId] : this.enabledRules.filter((r) => r !== ruleId);
      },
    }),
    removeAnnotation: command({
      params: { index: number({ integer: true, min: 0 }), row: text({ optional: true }) },
      run({ index, row }) {
        const stored = storedAnnotationsOf(this);
        const key = checkedRow(stored, row, rowAtCall(this, index, row));
        if (key === null || !Object.hasOwn(stored, key)) {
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
        excluded: boolean({ optional: true }),
        date: date({ empty: true, optional: true }),
        user: text({ optional: true }),
      },
      run({ index, row, comment, excluded, date: day, user }) {
        const stored = storedAnnotationsOf(this);
        const key = checkedRow(stored, row, rowAtCall(this, index, row));
        const prev = storedKeyAt(stored, index, key);
        const merged = mergeAnnotation(prev === null ? undefined : stored[prev], { comment, excluded, date: day, user });
        Object.assign(this, withAnnotation(this, index, merged, key));
      },
    }),
  },
});
