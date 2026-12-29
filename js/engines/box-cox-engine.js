/**
 * D.Mike — Box-Cox transformation (box-cox-engine.js)
 *
 * The transformation, its slope and the estimated lambda, shared by the
 * modules data-transformation and process-capability. Pure.
 */
import { andersonDarlingOrdered } from './normality-test-engine.js';
import { stddev } from './stats-utils.js';

/** Steps of the number format that a series must span for its values to be distinguishable. */
const MIN_STEPS = 1000;

/**
 * Smallest and largest value of a series.
 * @param {ReadonlyArray<number>} data
 * @returns {{ min: number, max: number }}
 */
function range(data) {
  let min = Infinity, max = -Infinity;
  for (const x of data) { if (x < min) min = x; if (x > max) max = x; }
  return { min, max };
}

/**
 * Box-Cox of one value.
 * @param {number} x greater than 0
 * @param {number} lam
 * @returns {number}
 */
export function boxCox(x, lam) {
  return Math.abs(lam) < 1e-8 ? Math.log(x) : (Math.pow(x, lam) - 1) / lam;
}

/**
 * Slope of {@link boxCox} at x; positive for every lambda.
 * @param {number} x greater than 0
 * @param {number} lam
 * @returns {number}
 */
export function boxCoxDerivative(x, lam) {
  return Math.pow(x, lam - 1);
}

/**
 * The value that {@link boxCox} turns into y; a y outside its range gives the
 * end of the range, 0 or Infinity.
 * @param {number} y
 * @param {number} lam
 * @returns {number}
 */
export function boxCoxInverse(y, lam) {
  return Math.abs(lam) < 1e-8 ? Math.exp(y) : Math.pow(Math.max(0, lam * y + 1), 1 / lam);
}

/**
 * Why a transformed series cannot be used, as a text key; `null` if it can.
 * `errOverflow`: a value or the standard deviation exceeds the number range.
 * `errPrecision`: the input differs, but rounding leaves fewer than
 * `MIN_STEPS` steps between the smallest and the largest result, e.g.
 * Box-Cox with λ = −3 on values around 100,000.
 * @param {ReadonlyArray<number>} data
 * @param {ReadonlyArray<number>} transformed
 * @returns {'errOverflow'|'errPrecision'|null}
 */
export function numericProblem(data, transformed) {
  const sd = stddev([...transformed]);
  if (!transformed.every(Number.isFinite) || !Number.isFinite(sd)) return 'errOverflow';
  const input = range(data);
  if (input.min === input.max) return null;
  const { min, max } = range(transformed);
  const step = Number.EPSILON * Math.max(Math.abs(min), Math.abs(max));
  return sd === 0 || max - min < MIN_STEPS * step ? 'errPrecision' : null;
}

/**
 * The λ with the smallest corrected Anderson-Darling A² in the grid −3 to 3
 * (step 0.05), rounded to 0.01; 1 without a usable grid point. Grid points with
 * overflow or too little precision (`numericProblem`) do not count.
 * @param {ReadonlyArray<number>} data
 * @param {(x: number, l: number) => number} fn increasing in x
 * @returns {number}
 */
export function gridLambda(data, fn) {
  // fn keeps the order of the values: sorted once, not per grid point.
  const order = data.map((_, i) => i).sort((a, b) => data[a] - data[b]);
  let bestLam = 1, bestAD = Infinity;
  for (let l = -3; l <= 3; l += 0.05) {
    const t = data.map((x) => fn(x, l));
    if (numericProblem(data, t)) continue;
    const ad = andersonDarlingOrdered(t, order);
    if (ad < bestAD) { bestAD = ad; bestLam = l; }
  }
  return Math.round(bestLam * 100) / 100;
}

/**
 * The estimated λ of Box-Cox; 1 if a value is ≤ 0.
 * @param {ReadonlyArray<number>} data
 * @returns {number}
 */
export function estimateBoxCoxLambda(data) {
  if (data.some((x) => x <= 0)) return 1;
  return gridLambda(data, boxCox);
}
