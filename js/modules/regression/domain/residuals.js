/**
 * D.Mike — Regression: standardized residuals (domain/residuals.js). Pure.
 *
 * A residual has the variance σ²(1 − h): rows far out in X (high leverage h)
 * pull the model towards themselves and look inconspicuous. Dividing by
 * s·√(1 − h) makes the rows comparable, as Minitab's standardized residuals.
 */
import { compileModelSpec } from '../../../engines/regression-engine.js';

/** Below this 1 − h the model passes through the row; its residual says nothing. */
const FULL_LEVERAGE = 1e-9;

/**
 * Whether standardized residuals apply: one error variance, estimated.
 * @param {any} r full result of the fit
 * @returns {boolean}
 */
export function canStandardize(r) {
  return Boolean(r && !r.splitPlot && !r.saturated && r.dfRes > 0 && r.SSE > 0 && (r.spec ? r.invXtX : r.sxx > 0));
}

/** @param {any} r @returns {number[]} leverage of each used row */
function leverages(r) {
  if (!r.spec) return r.us.map((/** @type {number} */ u) => 1 / r.n + (u - r.uMean) ** 2 / r.sxx);
  const { X } = compileModelSpec(r.spec, r.data);
  return X.map((row) => row.reduce((sum, a, i) => sum + a * row.reduce((s, b, j) => s + r.invXtX[i][j] * b, 0), 0));
}

/**
 * The standardized residual of each used row; `null` for a row with leverage 1.
 * @param {any} r full result of the fit
 * @returns {Array<number|null>|null} `null` where they do not apply
 */
export function standardizedResiduals(r) {
  if (!canStandardize(r)) return null;
  const s = Math.sqrt(r.SSE / r.dfRes);
  const h = leverages(r);
  return r.residuals.map((/** @type {number} */ e, /** @type {number} */ i) => (1 - h[i] > FULL_LEVERAGE ? e / (s * Math.sqrt(1 - h[i])) : null));
}
