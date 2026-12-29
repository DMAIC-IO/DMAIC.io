/**
 * Least-squares line of y on one x. Computed around the means, so a large
 * offset of x or y does not cost digits. Pure, no DOM.
 */

/** Fewest points for a line: two always fit exactly and say nothing. */
const MIN_POINTS = 3;

/**
 * @typedef {object} LinearFit
 * @property {'tooFew'|'constantX'|null} problem  why there is no line, `null` with one
 * @property {number} n  number of points
 * @property {number|null} intercept
 * @property {number|null} slope
 * @property {number|null} r2  share of the variation explained; `null` also when all y are equal
 * @property {number} xMean
 * @property {number} yMean
 * @property {number} xMin
 * @property {number} xMax
 */

/** @param {readonly number[]} v @returns {number} */
const mean = (v) => {
  const m = v.reduce((a, b) => a + b, 0) / v.length;
  return m + v.reduce((a, b) => a + (b - m), 0) / v.length;
};

/**
 * Fit a line through the points (x[i], y[i]).
 * @param {readonly number[]} x
 * @param {readonly number[]} y same length as x
 * @returns {LinearFit}
 */
export function linearFit(x, y) {
  const n = x.length;
  let xMin = Infinity, xMax = -Infinity, yMin = Infinity, yMax = -Infinity;
  for (let i = 0; i < n; i++) {
    xMin = Math.min(xMin, x[i]); xMax = Math.max(xMax, x[i]);
    yMin = Math.min(yMin, y[i]); yMax = Math.max(yMax, y[i]);
  }
  const base = { n, xMin, xMax, xMean: n ? mean(x) : NaN, yMean: n ? mean(y) : NaN };
  const none = { intercept: null, slope: null, r2: null };
  if (n < MIN_POINTS) return { ...base, ...none, problem: 'tooFew' };
  if (xMin === xMax) return { ...base, ...none, problem: 'constantX' };
  if (yMin === yMax) return { ...base, yMean: yMin, intercept: yMin, slope: 0, r2: null, problem: null };
  let sxx = 0, sxy = 0, syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = x[i] - base.xMean, dy = y[i] - base.yMean;
    sxx += dx * dx; sxy += dx * dy; syy += dy * dy;
  }
  const slope = sxy / sxx;
  const intercept = base.yMean - slope * base.xMean;
  // What the subtraction leaves of two equal terms is rounding, not an intercept.
  const isZero = Math.abs(intercept) <= 4 * Number.EPSILON * Math.abs(base.yMean);
  return { ...base, slope, intercept: isZero ? 0 : intercept, r2: Math.min(1, (sxy / sxx) * (sxy / syy)), problem: null };
}

/**
 * Height of a fitted line at x, computed from the means.
 * @param {{ slope: number|null, xMean: number, yMean: number }} fit
 * @param {number} x
 * @returns {number}
 */
export function fitValue(fit, x) {
  return fit.yMean + (fit.slope ?? 0) * (x - fit.xMean);
}
