/**
 * D.Mike — Process capability: what the charts show of an evaluation
 * (domain/charts.js). Pure.
 */
import { distributionFunctions } from '../../../engines/distribution-fit-engine.js';
import { boxCox, boxCoxDerivative, boxCoxInverse } from '../../../engines/box-cox-engine.js';
import { normalQuantilePrecise } from '../../../engines/normal-precise.js';
import { isDistribution } from './evaluate.js';

/** Points of the density curve across data and limits, and again across its core if that is much narrower. */
const POINTS = 200;

/** @param {number} x @param {number} mean @param {number} s @returns {number} */
const normalDensity = (x, mean, s) => Math.exp(-0.5 * ((x - mean) / s) ** 2) / (s * Math.sqrt(2 * Math.PI));

/** @param {number} from @param {number} to @returns {number[]} evenly spaced, with both ends */
const spread = (from, to) => Array.from({ length: POINTS }, (_, i) => (i === POINTS - 1 ? to : from + ((to - from) * i) / (POINTS - 1)));

/**
 * Where nearly all of the density lies: the reach of ±3 σ and half of it on either side.
 * @param {any} result
 * @returns {[number, number]}
 */
function coreOf({ quantiles, transformed: tr }) {
  const back = (/** @type {number} */ z) => boxCoxInverse(tr.xbar + z * tr.s, tr.lambda);
  const [low, high] = tr ? [back(-3), back(3)] : [quantiles.low, quantiles.high];
  return [low - (high - low) / 2, high + (high - low) / 2];
}

/**
 * Places of the curve. A limit far from the data, or an outlier, stretches the
 * range until a few points are left for the whole peak: then the core gets its own.
 * @param {any} result @param {number} from @param {number} to
 * @returns {number[]} ascending
 */
function places(result, from, to) {
  const [low, high] = coreOf(result);
  const start = Math.max(from, low), end = Math.min(to, high);
  const all = spread(from, to);
  if (!(end > start) || (end - start) * 3 > to - from) return all;
  return [...new Set([...all, ...spread(start, end)])].sort((a, b) => a - b);
}

/**
 * Places of the curve on a log axis: evenly spaced there, and across the core
 * of the density. Without a positive start the data hold values the density
 * has none for; it then starts where nearly all of it does.
 * @param {any} result @param {number} from @param {number} to
 * @returns {number[]} ascending
 */
function logPlaces(result, from, to) {
  const [low, high] = coreOf(result);
  const first = from > 0 ? from : result.quantiles?.low ?? 0;
  if (!(first > 0 && to > first)) return [];
  const start = Math.max(first, low), end = Math.min(to, high);
  const all = spread(Math.log10(first), Math.log10(to)).map((u) => 10 ** u);
  all[0] = first;
  all[all.length - 1] = to;
  return [...new Set(end > start ? [...all, ...spread(start, end)] : all)].sort((a, b) => a - b);
}

/**
 * Density of the evaluation in the original unit across data and limits: the
 * fitted distribution, or the normal density of the Box-Cox scale turned back.
 * A limit at or below 0 is outside of both and does not widen the curve. Below
 * shape 1 the density has no bound towards 0, so the axis follows the bars.
 * @param {any} result result of the analysis
 * @param {string} label name of the curve in the legend
 * @returns {{ points: number[][], logPoints: number[][], color: string, label: string, clipAboveBars: boolean }|null} `null` for `normal`, which has its own curve
 */
export function densityCurve(result, label) {
  if (!result || result.evaluation === 'normal') return null;
  const { xmin, xmax, lsl, usl, transformed: tr } = result;
  const from = lsl !== null && lsl > 0 ? Math.min(xmin, lsl) : xmin;
  const to = usl !== null ? Math.max(xmax, usl) : xmax;
  const density = tr
    ? (/** @type {number} */ x) => normalDensity(boxCox(x, tr.lambda), tr.xbar, tr.s) * boxCoxDerivative(x, tr.lambda)
    : distributionFunctions(result.evaluation, result.fitParams).pdf;
  const curve = (/** @type {number[]} */ xs) => xs.map((x) => [x, density(x)]).filter((p) => p.every(Number.isFinite));
  return { points: curve(places(result, from, to)), logPoints: curve(logPlaces(result, from, to)), color: 'var(--color-info)', label, clipAboveBars: true };
}

/**
 * The values on the scale on which they are normal if the evaluation fits: as
 * they are, after Box-Cox, or Φ⁻¹(F(x)) for a distribution.
 * @param {number[]} values
 * @param {any} result result of the analysis
 * @returns {number[]} one per value, infinite where the scale ends
 */
export function scaleValues(values, result) {
  if (result.transformed) return values.map((v) => boxCox(v, result.transformed.lambda));
  if (!isDistribution(result.evaluation)) return values;
  const f = distributionFunctions(result.evaluation, result.fitParams);
  // From the nearer tail: 1 − F loses its digits far above the median.
  return values.map((v) => {
    const below = f.lower(v);
    return below < 0.5 ? normalQuantilePrecise(below) : -normalQuantilePrecise(f.upper(v));
  });
}

/**
 * The values of the probability plot, see {@link scaleValues}.
 * @param {number[]} values
 * @param {any} result result of the analysis
 * @returns {number[]} finite values only
 */
export function probabilityValues(values, result) {
  return result ? scaleValues(values, result).filter(Number.isFinite) : [];
}
