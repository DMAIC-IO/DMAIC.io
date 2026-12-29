/**
 * D.Mike — Capability of non-normal data (nonnormal-capability-engine.js)
 *
 * Two ways to capability figures when the data are not normally distributed:
 * the quantile method for a fitted distribution (ISO 22514) and the normal
 * calculation after a Box-Cox transformation. Both return every key of the
 * normal result; what a method does not have is null. Pure.
 */
import { analyze, capabilityVerdict } from './process-capability-engine.js';
import { distributionFunctions } from './distribution-fit-engine.js';
import { boxCox } from './box-cox-engine.js';
import { normalCdfPrecise, normalQuantilePrecise, normalUpperQuantileFromLn } from './normal-precise.js';
import { mean, stddev } from './stats-utils.js';

/** Φ(−3) and Φ(3), not 0.135 %: a normal distribution then gives exactly Pp and Ppk. */
const P_LOW = normalCdfPrecise(-3);
const P_HIGH = normalCdfPrecise(3);

/**
 * Whether the lower limit cannot be violated: distributions for values above 0
 * and Box-Cox have nothing at or below 0.
 * @param {string} evaluation
 * @param {number|null} lsl
 * @returns {boolean}
 */
export function naturalLowerBound(evaluation, lsl) {
  return evaluation !== 'normal' && lsl !== null && lsl <= 0;
}

/** @param {number|null} v @returns {number|null} */
const finite = (v) => (Number.isFinite(v) ? v : null);

/** The smaller of the sides that exist. @param {Array<number|null>} sides @returns {number|null} */
function smallest(sides) {
  const given = sides.filter((v) => v !== null);
  return given.length ? Math.min(...given) : null;
}

/** Below this, a probability loses digits or is 0; then only its logarithm tells the tail. */
const SMALLEST_P = 1e-300;

/** ln(e^a + e^b). @param {number} a @param {number} b @returns {number} */
function lnSum(a, b) {
  const large = Math.max(a, b);
  return large === -Infinity ? large : large + Math.log1p(Math.exp(Math.min(a, b) - large));
}

/** Everything that describes the raw values and the limits, in the original unit. */
function describe(values, lsl, usl, target) {
  const n = values.length;
  const twoSided = lsl !== null && usl !== null;
  const mid = twoSided ? (usl + lsl) / 2 : null;
  const share = (outside) => (values.filter(outside).length / n) * 1e6;
  const below = lsl === null ? null : share((v) => v < lsl);
  const above = usl === null ? null : share((v) => v > usl);
  const s = stddev(values);
  return {
    n, xbar: mean(values), s, sigmaOverall: s,
    xmin: values.reduce((a, b) => Math.min(a, b)), xmax: values.reduce((a, b) => Math.max(a, b)),
    T: twoSided ? usl - lsl : null, mid, targetVal: target ?? mid,
    hasLsl: lsl !== null, hasUsl: usl !== null, twoSided, lsl, usl,
    ppmObservedBelowLsl: below, ppmObservedAboveUsl: above, ppmObservedTotal: (below ?? 0) + (above ?? 0),
  };
}

/**
 * Capability from the quantiles of a distribution. The reach from the median to
 * the 99.865 % and 0.135 % quantiles takes the place of 3 s.
 * @param {{ lsl: number|null, usl: number|null, target: number|null, confidence?: number,
 *   distribution: string, params: Record<string, number> }} input
 * @param {number[]} values
 * @returns {Record<string, any>} the keys of `analyze` plus evaluation, basis, lslNatural, quantiles, fitParams, transformed
 */
export function quantileCapability({ lsl, usl, target, confidence = 0.95, distribution, params }, values) {
  const f = distributionFunctions(distribution, params);
  const low = f.quantile(P_LOW), median = f.quantile(0.5), high = f.quantile(P_HIGH);
  const lslNatural = naturalLowerBound(distribution, lsl);
  const lower = lslNatural ? null : lsl;

  const PPU = usl === null ? null : finite((usl - median) / (high - median));
  const PPL = lower === null ? null : finite((median - lower) / (median - low));
  const Pp = usl === null || lower === null ? null : finite((usl - lower) / (high - low));
  const Ppk = smallest([PPU, PPL]);

  const below = lsl === null ? null : f.lower(lsl);
  const above = usl === null ? null : f.upper(usl);
  const outside = (below ?? 0) + (above ?? 0);
  const zBenchOverall = finite(outside > SMALLEST_P ? -normalQuantilePrecise(Math.min(1, outside))
    : normalUpperQuantileFromLn(lnSum(lower === null ? -Infinity : f.lnLower(lower), usl === null ? -Infinity : f.lnUpper(usl))));
  const ppm = (p) => (p === null ? null : p * 1e6);

  return {
    ...describe(values, lsl, usl, target),
    sigmaWithin: null, withinMethod: null, withinDf: null, subgroupSize: null, subgroupCount: null, nBar: null,
    unbiased: null, mrSpan: null,
    Cp: null, CPU: null, CPL: null, Cpk: null, CpCI: null, CpkCI: null,
    Pp, PPU, PPL, Ppk, PpCI: null, PpkCI: null, confidence,
    ppmBelowLsl: ppm(below), ppmAboveUsl: ppm(above), ppmTotal: outside * 1e6,
    ppmWithinBelowLsl: null, ppmWithinAboveUsl: null, ppmWithinTotal: null,
    zBenchWithin: null, zBenchOverall, sigmaLevel: null,
    sigmaLevelShifted: zBenchOverall === null ? null : zBenchOverall + 1.5,
    cpkStatus: null, cpStatus: null, overall: Ppk === null ? null : capabilityVerdict(Ppk),
    evaluation: distribution, basis: 'ppk', lslNatural,
    quantiles: { low, median, high }, fitParams: { ...params }, transformed: null,
  };
}

/**
 * Capability after a Box-Cox transformation of the values and the limits, which
 * keeps their order for every λ. Location, spread and limits of the result are
 * in the original unit, those of the calculation in `transformed`.
 * @param {Record<string, any>} params as for `analyze`; USL above 0 or null
 * @param {number} lambda
 * @param {number[]} values greater than 0, in production order
 * @returns {Record<string, any>} the same keys as {@link quantileCapability}
 */
export function boxCoxCapability(params, lambda, values) {
  const { lsl, usl, target } = params;
  const lslNatural = naturalLowerBound('boxcox', lsl);
  const limit = (v) => (v === null ? null : boxCox(v, lambda));
  const r = analyze({ ...params, lsl: lslNatural ? null : limit(lsl), usl: limit(usl), target: null },
    values.map((v) => boxCox(v, lambda)));
  return {
    ...r,
    ...describe(values, lsl, usl, target),
    sigmaWithin: null,
    // Nothing lies below a natural bound.
    ...(lslNatural ? { ppmBelowLsl: 0, ppmWithinBelowLsl: 0 } : {}),
    evaluation: 'boxcox', basis: 'cpk', lslNatural,
    quantiles: null, fitParams: null,
    transformed: { lambda, xbar: r.xbar, s: r.s, sigmaWithin: r.sigmaWithin, lsl: r.lsl, usl: r.usl },
  };
}
