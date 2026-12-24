/**
 * D.Mike — Cross-correlation Engine (cross-correlation-engine.js)
 *
 * Correlation of two series in time order for each lag:
 * r(k) = Σ (x_t − x̄)(y_{t+k} − ȳ) / √(Σ(x − x̄)² · Σ(y − ȳ)²).
 * A positive k means that X runs ahead of Y by k rows.
 *
 * Box, Jenkins, Reinsel, Ljung: Time Series Analysis, chapter 12. Gaps as in R
 * (`ccf` with `na.action = na.pass`): a missing value only removes the products
 * it is part of; the sum at lag k is divided by (number of products + |k|), the
 * squares by the number of values. Without gaps this is the formula above.
 *
 * No DOM, no state — all functions are stateless and testable.
 */
import { normalQuantile } from './math-utils.js';

/**
 * @typedef {object} CrossCorrelation
 * @property {number} n  rows with both values
 * @property {number} maxLag  largest lag calculated
 * @property {number} limit  limit for |r| without correlation, z(1 − α/2) / √n
 * @property {number[]} lags  −maxLag … maxLag
 * @property {(number|null)[]} r  value per lag, `null` where no pair of rows is left
 * @property {{ lag: number, r: number, beyondLimit: boolean }} strongest  largest |r|, on a tie the smaller lag
 */

/**
 * Largest lag by default: ⌊10 · log₁₀(n / 2)⌋ as in R, at least 1.
 * @param {number} n rows @returns {number}
 */
export function defaultMaxLag(n) {
  return Math.max(1, Math.floor(10 * Math.log10(n / 2)));
}

/**
 * Deviations from the mean and the mean square; gaps stay `null`.
 * @param {ReadonlyArray<number|null>} a
 * @returns {{ dev: (number|null)[], meanSquare: number }}
 */
function centered(a) {
  const values = /** @type {number[]} */ (a.filter((v) => v !== null));
  if (values.every((v) => v === values[0])) return { dev: [], meanSquare: 0 };
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  return {
    dev: a.map((v) => (v === null ? null : v - mean)),
    meanSquare: values.reduce((s, v) => s + (v - mean) ** 2, 0) / values.length,
  };
}

/**
 * The cross-correlation of two columns whose rows are in time order. `null`
 * without a row with both values or without spread.
 * @param {ReadonlyArray<number|null>} x @param {ReadonlyArray<number|null>} y
 * @param {{ maxLag?: number|null, confidenceLevel?: number }} [opts] `maxLag` empty: `defaultMaxLag`
 * @returns {CrossCorrelation|null}
 */
export function crossCorrelation(x, y, { maxLag = null, confidenceLevel = 0.95 } = {}) {
  let rows = Math.min(x.length, y.length);
  while (rows > 0 && x[rows - 1] === null && y[rows - 1] === null) rows--;
  const a = centered(x.slice(0, rows));
  const b = centered(y.slice(0, rows));
  let n = 0;
  for (let i = 0; i < rows; i++) if (x[i] !== null && y[i] !== null) n++;
  const scale = Math.sqrt(a.meanSquare) * Math.sqrt(b.meanSquare);
  if (n === 0 || !(scale > 0) || !Number.isFinite(scale)) return null;

  const top = Math.min(maxLag ?? defaultMaxLag(rows), rows - 1);
  /** @param {number} k @returns {number|null} */
  const valueAt = (k) => {
    let sum = 0;
    let count = 0;
    for (let i = Math.max(0, -k); i < Math.min(rows, rows - k); i++) {
      const u = a.dev[i];
      const v = b.dev[i + k];
      if (u === null || v === null) continue;
      sum += u * v;
      count++;
    }
    return count === 0 ? null : Math.max(-1, Math.min(1, sum / (count + Math.abs(k)) / scale));
  };
  const lags = Array.from({ length: 2 * top + 1 }, (_, i) => i - top);
  const r = lags.map(valueAt);
  const limit = normalQuantile(1 - (1 - confidenceLevel) / 2) / Math.sqrt(n);

  // n > 0: lag 0 always has a value.
  let best = top;
  r.forEach((v, i) => {
    if (v === null) return;
    const gain = Math.abs(v) - Math.abs(/** @type {number} */ (r[best]));
    if (gain > 0 || (gain === 0 && Math.abs(lags[i]) < Math.abs(lags[best]))) best = i;
  });
  const peak = /** @type {number} */ (r[best]);
  return { n, maxLag: top, limit, lags, r, strongest: { lag: lags[best], r: peak, beyondLimit: Math.abs(peak) > limit } };
}
