/**
 * D.Mike — Process capability: what the charts show of an evaluation
 * (domain/charts.js). Pure.
 */
import { distributionFunctions } from '../../../engines/distribution-fit-engine.js';
import { boxCox, boxCoxDerivative } from '../../../engines/box-cox-engine.js';
import { normalQuantilePrecise } from '../../../engines/normal-precise.js';
import { isDistribution } from './evaluate.js';

/** Points of the density curve. */
const POINTS = 200;

/** @param {number} x @param {number} mean @param {number} s @returns {number} */
const normalDensity = (x, mean, s) => Math.exp(-0.5 * ((x - mean) / s) ** 2) / (s * Math.sqrt(2 * Math.PI));

/**
 * Density of the evaluation in the original unit across data and limits: the
 * fitted distribution, or the normal density of the Box-Cox scale turned back.
 * A limit at or below 0 is outside of both and does not widen the curve. Below
 * shape 1 the density has no bound towards 0, so the axis follows the bars.
 * @param {any} result result of the analysis
 * @param {string} label name of the curve in the legend
 * @returns {{ points: number[][], color: string, label: string, clipAboveBars: boolean }|null} `null` for `normal`, which has its own curve
 */
export function densityCurve(result, label) {
  if (!result || result.evaluation === 'normal') return null;
  const { xmin, xmax, lsl, usl, transformed: tr } = result;
  const from = lsl !== null && lsl > 0 ? Math.min(xmin, lsl) : xmin;
  const to = usl !== null ? Math.max(xmax, usl) : xmax;
  const density = tr
    ? (/** @type {number} */ x) => normalDensity(boxCox(x, tr.lambda), tr.xbar, tr.s) * boxCoxDerivative(x, tr.lambda)
    : distributionFunctions(result.evaluation, result.fitParams).pdf;
  const points = Array.from({ length: POINTS }, (_, i) => {
    const x = i === POINTS - 1 ? to : from + ((to - from) * i) / (POINTS - 1);
    return [x, density(x)];
  }).filter((p) => p.every(Number.isFinite));
  return { points, color: 'var(--color-info)', label, clipAboveBars: true };
}

/**
 * The values on the scale on which they are normal if the evaluation fits: as
 * they are, after Box-Cox, or Φ⁻¹(F(x)) for a distribution.
 * @param {number[]} values
 * @param {any} result result of the analysis
 * @returns {number[]} finite values only
 */
export function probabilityValues(values, result) {
  if (!result) return [];
  if (result.transformed) return values.map((v) => boxCox(v, result.transformed.lambda)).filter(Number.isFinite);
  if (!isDistribution(result.evaluation)) return values;
  const f = distributionFunctions(result.evaluation, result.fitParams);
  // From the nearer tail: 1 − F loses its digits far above the median.
  return values.map((v) => {
    const below = f.lower(v);
    return below < 0.5 ? normalQuantilePrecise(below) : -normalQuantilePrecise(f.upper(v));
  }).filter(Number.isFinite);
}
