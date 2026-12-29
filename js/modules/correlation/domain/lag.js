/**
 * D.Mike — Correlation: time lag of two columns (domain/lag.js). Pure.
 *
 * Rows stay in place: a missing value must not move the values below it,
 * otherwise every later lag would be wrong.
 */
import { rowsReader } from '../../../core/include-totals.js';
import { crossCorrelation } from '../../../engines/cross-correlation-engine.js';
import { numericColumn } from './values.js';

/**
 * The correlation of two columns per time lag.
 *
 * @typedef {object} CrossCorrelation
 * @property {number} n  rows with both values
 * @property {number} maxLag  largest lag calculated
 * @property {number} limit  limit for |r|
 * @property {number[]} lags  the lags
 * @property {Array<number|null>} r  correlation per lag
 * @property {StrongestLag} strongest  lag with the largest |r|
 */

/**
 * @typedef {object} StrongestLag
 * @property {number} lag  the lag
 * @property {number} r  its correlation
 * @property {boolean} beyondLimit  |r| is beyond the limit
 */

/**
 * The cross-correlation of the two chosen columns.
 * @param {{ colRefs: readonly object[], confidenceLevel: number, maxLag: number|null, includeTotals: boolean }} m
 * @param {import('../../../core/source-reader.js').Source} src
 * @returns {CrossCorrelation|null}
 */
export function lagResult(m, src) {
  const rows = rowsReader(src, m.colRefs, m.includeTotals);
  const [x, y] = m.colRefs.map((ref) => numericColumn(rows, /** @type {any} */ (ref)));
  if (!x || !y) return null;
  return crossCorrelation(x.values, y.values, { maxLag: m.maxLag, confidenceLevel: m.confidenceLevel });
}
