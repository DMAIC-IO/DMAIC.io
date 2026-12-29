/**
 * D.Mike — Attribute capability: analysis (domain/analyze.js)
 *
 * Pure: from the model and a column reader to totals, figures, stability and
 * judgement. Reasons for a missing result are i18n keys with parameters.
 */
import { attributeCapability, judgeTarget } from '../../../engines/attribute-capability-engine.js';
import { computeP, computeU, evaluateAttributeRules } from '../../../engines/attribute-control-chart-engine.js';
import { finiteOrNull } from '../../../core/api/api-results.js';
import { parseNumeric } from '../../../core/datagrid/datagrid-utils.js';
import { rowsLeftOut } from '../../../core/include-totals.js';
import { sourceColumns } from '../../../core/source-columns.js';

/** @typedef {import('./model.js').Result} Result */
/** @typedef {import('./model.js').Point} Point */
/** @typedef {{ key: string, params: Record<string, number> }} Hint */
/** @typedef {{ row: number, count: number, size: number }} Row  row: worksheet row, from 1 */

/**
 * @typedef {object} FullAnalysis
 * @property {Result|null} result
 * @property {Point[]} points
 * @property {number} skipped
 * @property {'stable'|'unstable'|'unknown'} stability
 * @property {number[]} signals  worksheet rows of the points beyond the limits
 * @property {'met'|'missed'|'undecided'|null} judgement
 * @property {Hint|null} hint
 * @property {boolean} empty  nothing chosen yet
 */

/** Points a control chart needs. */
const MIN_POINTS = 2;

/** @param {any} v @returns {boolean} */
const isBlank = (v) => v === null || v === undefined || v === '';

/** @param {any[]} values @returns {number} length without the blank cells at the end */
function filledLength(values) {
  let n = values.length;
  while (n > 0 && isBlank(values[n - 1])) n--;
  return n;
}

/** @param {any} v @returns {number|null} the number as the worksheet reads it */
function toNumber(v) {
  if (typeof v === 'boolean') return null;
  return finiteOrNull(parseNumeric(v));
}

/**
 * Usable rows of the two columns; incomplete rows and rows with size 0 are
 * skipped and counted, rows without any entry are not counted. With a constant
 * size a gap in the counts is a missing entry; only the empty rows below the
 * last count are not. Total rows left out are no gap and not counted.
 * @param {any[]} counts
 * @param {any[]|number} sizes  a column or the constant size
 * @param {Set<number>} leftOut  indices of the total rows to leave out
 * @returns {{ rows: Row[], skipped: number }}
 */
function pairRows(counts, sizes, leftOut) {
  const constant = typeof sizes === 'number';
  const length = constant ? filledLength(counts.map((v, i) => (leftOut.has(i) ? null : v))) : Math.max(counts.length, sizes.length);
  /** @type {Row[]} */
  const rows = [];
  let skipped = 0;
  for (let i = 0; i < length; i++) {
    if (leftOut.has(i)) continue;
    if (!constant && isBlank(counts[i]) && isBlank(sizes[i])) continue;
    const count = toNumber(counts[i]);
    const size = constant ? sizes : toNumber(sizes[i]);
    if (count === null || size === null || size === 0) skipped++;
    else rows.push({ row: i + 1, count, size });
  }
  return { rows, skipped };
}

/**
 * Why a row cannot come from an inspection.
 * @param {Row} r @param {'defectives'|'defects'} kind
 * @returns {string|null} hint key
 */
function defectOf({ count, size }, kind) {
  if (count < 0 || size < 0) return 'badNegative';
  if (!Number.isInteger(count)) return 'badCountInteger';
  if (kind === 'defects') return null;
  if (!Number.isInteger(size)) return 'badSizeInteger';
  return count > size ? 'badMoreThanUnits' : null;
}

/**
 * The first impossible row with the number of all of them.
 * @param {Row[]} rows @param {'defectives'|'defects'} kind
 * @returns {Hint|null}
 */
function badRows(rows, kind) {
  const bad = rows.filter((r) => defectOf(r, kind) !== null);
  if (bad.length === 0) return null;
  return { key: String(defectOf(bad[0], kind)), params: { row: bad[0].row, count: bad.length } };
}

/** @param {number|number[]} limit @param {number} i @returns {number} */
const at = (limit, i) => (Array.isArray(limit) ? limit[i] : limit);

/**
 * One point per row with control limits (p or u chart, rule 1) and the rate
 * accumulated so far.
 * @param {Row[]} rows @param {'defectives'|'defects'} kind
 * @returns {Point[]}
 */
function pointsOf(rows, kind) {
  const chart = (kind === 'defectives' ? computeP : computeU)(rows.map((r) => r.count), rows.map((r) => r.size));
  const signals = new Set(evaluateAttributeRules(chart.values, chart.cl, chart.ucl, chart.lcl, chart.sigma, [1]).map((v) => v.index));
  let count = 0;
  let units = 0;
  return rows.map((r, i) => {
    count += r.count;
    units += r.size;
    return {
      ...r,
      rate: r.count / r.size,
      ucl: at(chart.ucl, i),
      lcl: at(chart.lcl, i),
      signal: signals.has(i),
      cumulative: count / units,
    };
  });
}

/**
 * Figures for the read surface: bounds that are not finite become empty.
 * @param {any} model @param {number} count @param {number} units @param {number|null} samples
 * @returns {Result}
 */
function resultOf(model, count, units, samples) {
  const r = attributeCapability({ kind: model.kind, count, units, confidence: model.confidence / 100 });
  const est = (/** @type {import('../../../engines/attribute-capability-engine.js').Estimate} */ e) => (
    { value: finiteOrNull(e.value), lower: finiteOrNull(e.lower), upper: finiteOrNull(e.upper) });
  return {
    count, units, samples, confidence: model.confidence,
    rate: est(r.rate), ppm: est(r.ppm), yield: est(r.yield), z: est(r.z), sigmaLevelShifted: est(r.sigmaLevelShifted),
  };
}

/**
 * The target of the chosen kind in the unit of the rate.
 * @param {any} model
 * @returns {number|null}
 */
export function targetRate(model) {
  const target = model.target[model.kind];
  if (target === null || target === undefined) return null;
  return model.kind === 'defectives' ? target / 100 : target;
}

/**
 * Judgement of a result against the target; empty without one.
 * @param {any} model @param {Result} result
 * @returns {'met'|'missed'|'undecided'|null}
 */
function judgementOf(model, result) {
  const target = targetRate(model);
  return target === null ? null : judgeTarget(/** @type {any} */ (result.rate), target);
}

/**
 * @param {string} key @param {Partial<FullAnalysis>} [extra]
 * @returns {FullAnalysis}
 */
const none = (key, extra = {}) => ({
  result: null, points: [], skipped: 0, stability: 'unknown', signals: [], judgement: null,
  hint: { key, params: {} }, empty: false, ...extra,
});

/** @param {any} model @returns {FullAnalysis} */
function analyzeTotals(model) {
  const { count, units } = model.totals[model.kind];
  if (count === null || units === null) return none('needTotals', { empty: count === null && units === null });
  const result = resultOf(model, count, units, null);
  return { ...none(''), hint: null, result, judgement: judgementOf(model, result) };
}

/**
 * The chosen columns the analysis reads; none with typed totals.
 * @param {any} model
 * @returns {any[]} column references, `null` for an open choice
 */
export function columnsOf(model) {
  if (model.source === 'totals') return [];
  return model.sizeMode === 'constant' ? [model.countRef] : [model.countRef, model.sizeRef];
}

/**
 * The capability analysis of a model. Count and size share the row: a total
 * row of a linked table in one of them is left out, unless `includeTotals`.
 * @param {any} model
 * @param {import('../../../core/source-reader.js').Source} src
 * @returns {FullAnalysis}
 */
export function analyze(model, src) {
  if (model.source === 'totals') return analyzeTotals(model);
  if (!model.countRef) return none('needCount', { empty: true });
  const constant = model.sizeMode === 'constant';
  const constantSize = model.constantSize[model.kind];
  if (constant ? constantSize === null : !model.sizeRef) return none('needSize');
  const read = sourceColumns(src);
  const counts = read.values(model.countRef);
  const sizes = constant ? constantSize : read.values(model.sizeRef);
  if (counts === null || sizes === null) return none('columnMissing');

  const { rows, skipped } = pairRows(counts, sizes, rowsLeftOut(src, columnsOf(model), model.includeTotals));
  if (rows.length === 0) return none('noRows', { skipped });
  const bad = badRows(rows, model.kind);
  if (bad) return { ...none(''), hint: bad, skipped };

  const points = pointsOf(rows, model.kind);
  const signals = points.filter((p) => p.signal).map((p) => p.row);
  const sum = (/** @type {'count'|'size'} */ key) => rows.reduce((s, r) => s + r[key], 0);
  const result = resultOf(model, sum('count'), sum('size'), rows.length);
  const checked = signals.length > 0 ? 'unstable' : 'stable';
  return {
    result,
    points,
    skipped,
    stability: points.length < MIN_POINTS ? 'unknown' : checked,
    signals,
    judgement: judgementOf(model, result),
    hint: null,
    empty: false,
  };
}
