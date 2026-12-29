/**
 * D.Mike — Attributive Regelkarte: Rechnung.
 *
 * Rein: vom Model und einem Spaltenleser zu Grenzen, Verletzungen und der
 * Lesefläche als Zahlen. Kein DOM, keine Texte.
 */

import { getAttributeChartType, computeStaged, evaluateStagedRules } from '../../../engines/attribute-control-chart-engine.js';
import { activeStages, stagesOfCells } from '../../../engines/stage-boundaries.js';
import { finiteOrNull, zipPoints } from '../../../core/api/api-results.js';

/**
 * A violated rule at a point.
 * @typedef {object} Violation
 * @property {number} index  point, counted from 0
 * @property {number} ruleId  the rule
 */

/**
 * The raw analysis.
 * @typedef {object} Analysis
 * @property {any} result  result of the engine over all points
 * @property {any} last  result of the last stage; the same as result without stages
 * @property {number[]} stages  stage boundaries in use
 * @property {string[]} stageNames  one name per stage from the stage column, empty without one or without stages
 * @property {boolean} stageColumn  the stage column is in use
 * @property {boolean} fixed  a historical value is in use
 * @property {any} ct  definition of the chart type
 * @property {Violation[]} violations  violated rules
 * @property {number[]|number|null} n  sample sizes
 * @property {number} valid  usable points
 * @property {string[]|null} rows  worksheet row id of each point, null without row ids
 * @property {number[]} positions  worksheet row of each point, counted from 0
 */

/**
 * The result as numbers.
 * @typedef {object} Result
 * @property {string} chartType  chart type
 * @property {string} statistic  plotted quantity
 * @property {number} valid  usable points
 * @property {number[]} stages  stage boundaries in use
 * @property {string[]} stageNames  one name per stage from the stage column, empty without one or without stages
 * @property {boolean} fixed  center line from the historical value
 * @property {number|null} cl  center line
 * @property {number|null} ucl  upper limit, null when it varies per point
 * @property {number|null} lcl  lower limit, null when it varies per point
 * @property {number|null} sigma  spread, null when it varies per point
 * @property {boolean} variableLimits  limits vary per point
 * @property {Violation[]} violations  violated rules, once per point and rule
 * @property {number[]} signals  violating points
 */

/**
 * A plotted point.
 * @typedef {object} Point
 * @property {number|null} value  plotted value
 * @property {number|null} n  sample size
 * @property {number|null} cl  center line at this point
 * @property {number|null} ucl  upper limit at this point
 * @property {number|null} lcl  lower limit at this point
 * @property {boolean} signal  violates a rule
 * @property {string|null} row  worksheet row id of the point
 */

/** Raw column → numbers, everything else null (keeps positions for pairing). */
function numericColumn(readColumn, ref) {
  return (readColumn(ref) ?? []).map(v => (typeof v === 'number' && !isNaN(v)) ? v : null);
}

/** The model field with the historical value of each chart type; np shares the fraction with p. */
export const HISTORICAL_FIELD = Object.freeze({ p: 'historicalP', np: 'historicalP', c: 'historicalC', u: 'historicalU' });

/**
 * Run the attribute control chart analysis for a model state.
 * @param {{ chartTypeId: string, defectsRef: object|null, sizeRef: object|null, constantN: number, baselineCount: number|null, enabledRules: readonly number[], stagesText?: string, stageRef?: object|null, historicalP?: number|null, historicalC?: number|null, historicalU?: number|null }} state
 * @param {(ref: object) => any[]|null} readColumn - raw worksheet column values, null for a column that cannot be read
 * @param {(ref: object) => string[]|null} [readRowIds] - row ids of the sheet of a column, one per row
 * @returns {Analysis|null}
 *   null without a defects column, without a size column (p, u) or with
 *   fewer than two usable points
 * @throws {Error} when the engine fails; the derived field then reads `{ error }`
 */
export function analyzeState(state, readColumn, readRowIds = () => null) {
  if (!state.defectsRef) return null;
  const ct = getAttributeChartType(state.chartTypeId);
  if (!ct) return null;

  const defectsRaw = numericColumn(readColumn, state.defectsRef);
  const typeId = state.chartTypeId;
  const baselineEnd = state.baselineCount;
  const given = state[HISTORICAL_FIELD[typeId]] ?? null;
  // The row behind each point: the points follow the defects column, also when
  // the sizes come from another sheet. Filtered below exactly like the points.
  const allIds = readRowIds(state.defectsRef);
  const ids = allIds?.length === defectsRaw.length ? allIds : null;
  /** @type {number[]} */
  let kept = defectsRaw.flatMap((v, i) => (v == null ? [] : [i]));

  /** @type {{ defects: number[], n?: number[]|number }} */
  let inputs;
  let n = null;
  if (typeId === 'p' || typeId === 'u') {
    if (!state.sizeRef) return null;
    const sizesRaw = numericColumn(readColumn, state.sizeRef);
    const pairs = [];
    kept = [];
    const len = Math.min(defectsRaw.length, sizesRaw.length);
    for (let i = 0; i < len; i++) {
      if (defectsRaw[i] != null && sizesRaw[i] != null && sizesRaw[i] > 0) {
        pairs.push([defectsRaw[i], sizesRaw[i]]);
        kept.push(i);
      }
    }
    if (pairs.length < 2) return null;
    const defects = pairs.map(p => p[0]);
    const sizes = pairs.map(p => p[1]);
    inputs = { defects, n: sizes };
    n = sizes;
  } else if (typeId === 'np') {
    const defects = defectsRaw.filter(v => v != null);
    if (defects.length < 2) return null;
    inputs = { defects, n: state.constantN };
    n = defects.map(() => state.constantN);
  } else { // c
    const defects = defectsRaw.filter(v => v != null);
    if (defects.length < 2) return null;
    inputs = { defects };
  }

  const valid = inputs.defects.length;
  // The stage column wins over the typed boundaries while it can be read.
  const cells = state.stageRef ? readColumn(state.stageRef) : null;
  const named = cells ? stagesOfCells(kept.map((i) => cells[i]), valid) : null;
  const stages = named ? named.boundaries : activeStages(state.stagesText, valid);
  const { result, last, parts } = computeStaged(ct, { ...inputs, baselineEnd, given }, stages);
  const violations = evaluateStagedRules(parts, [...state.enabledRules]);
  return {
    result, last, stages, stageNames: named && stages.length ? named.names : [], stageColumn: Boolean(named),
    fixed: given !== null, ct, violations, n, valid, rows: ids ? kept.map((i) => ids[i]) : null, positions: kept,
  };
}

/**
 * Eindeutige Paare (Punkt, Regel), nach Punkt sortiert.
 * @param {{ index: number, ruleId: number }[]} violations
 * @returns {{ index: number, ruleId: number }[]}
 */
export function uniqueViolations(violations) {
  const seen = new Set();
  const out = [];
  for (const v of violations) {
    const k = `${v.index}-${v.ruleId}`;
    if (!seen.has(k)) { seen.add(k); out.push({ index: v.index, ruleId: v.ruleId }); }
  }
  return out.sort((a, b) => a.index - b.index);
}

/**
 * Number of plotted points; 0 without an analysis.
 * @param {Analysis|null} analysis
 * @returns {number}
 */
export function pointCount(analysis) {
  return analysis?.result ? analysis.result.values.length : 0;
}

/**
 * Die verletzenden Punkte: Indizes ohne Doppelte, aufsteigend.
 * @param {{ index: number }[]} violations rohe oder entdoppelte Verletzungen
 * @returns {number[]}
 */
export function signalIndices(violations) {
  return [...new Set(violations.map((v) => v.index))].sort((a, b) => a - b);
}

/**
 * Ende der Basisphase im Diagramm: `baselineCount`, solange es kleiner als
 * die Punktzahl ist, sonst `null` (keine Basisphase markieren).
 * @param {number|null|undefined} baselineCount
 * @param {number} length Zahl der gezeichneten Punkte
 * @returns {number|null}
 */
export function baselineEndOf(baselineCount, length) {
  return baselineCount && baselineCount < length ? baselineCount : null;
}

/** Einzelwert oder `null`, wenn die Größe je Punkt wechselt. */
const scalar = (v) => (Array.isArray(v) ? null : finiteOrNull(v));

/**
 * Das Ergebnis als Zahlen: Kartentyp, Größe, verwertete Punkte, Mittellinie
 * und Grenzen der letzten Stufe
 * (`null`, wenn sie je Punkt wechseln), Verletzungen und verletzende Punkte.
 * @param {Analysis|null} analysis
 * @param {string} chartTypeId
 * @returns {Result|null}
 */
export function resultOf(analysis, chartTypeId) {
  if (!analysis?.result) return null;
  const r = analysis.last;
  const violations = uniqueViolations(analysis.violations);
  return {
    chartType: chartTypeId,
    statistic: r.statistic,
    valid: analysis.valid,
    stages: [...analysis.stages],
    stageNames: [...analysis.stageNames],
    fixed: analysis.fixed,
    cl: finiteOrNull(r.cl),
    ucl: scalar(r.ucl),
    lcl: scalar(r.lcl),
    sigma: scalar(r.sigma),
    variableLimits: Boolean(r.variableLimits),
    violations,
    signals: signalIndices(violations),
  };
}

/**
 * The historical value that keeps the current center line: the one of the last
 * stage, for np as fraction p, rounded to 10 significant digits.
 * @param {Analysis} analysis
 * @param {string} chartTypeId
 * @returns {number}
 */
export function historicalOf(analysis, chartTypeId) {
  const { cl, n } = analysis.last;
  return Number((chartTypeId === 'np' ? cl / n[0] : cl).toPrecision(10));
}

/**
 * Je gezeichnetem Punkt eine Zeile `{ value, n, cl, ucl, lcl, signal, row }`.
 * @param {Analysis|null} analysis
 * @returns {Point[]}
 */
export function pointsOf(analysis) {
  if (!analysis?.result) return [];
  const r = analysis.result;
  return /** @type {Point[]} */ (zipPoints({ value: r.values, n: analysis.n, cl: r.cl, ucl: r.ucl, lcl: r.lcl },
    { signal: signalIndices(analysis.violations) }).rows.map((p, i) => ({ ...p, row: analysis.rows?.[i] ?? null })));
}
