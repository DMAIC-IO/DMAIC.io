/**
 * D.Mike — Conjugate Bayes models (bayes-conjugate-engine.js)
 *
 * Normal-normal with known standard error, beta-binomial, gamma-Poisson, and the
 * difference of two independent beta or gamma posteriors. Closed formulas and one-dimensional
 * integration, no simulation. Pure functions, no DOM, no i18n; inputs are
 * assumed valid. Checked against the R package RBesT.
 *
 * Intervals are central: the same probability lies on both sides.
 */
import { betaIncomplete, lnBeta, lnGamma, lnGammaincTails } from './math-utils.js';
import { normalCdfPrecise, normalUpperTailPrecise, normalQuantilePrecise } from './normal-precise.js';

/**
 * A posterior read against a reference value.
 * @typedef {object} Posterior
 * @property {number} mean
 * @property {number} sd
 * @property {number} lower  lower limit of the credible interval
 * @property {number} upper
 * @property {number} pGreater  probability above the reference
 * @property {number} pLess
 */
/** @typedef {Posterior & { a: number, b: number }} BetaPosterior  a, b: shapes of the posterior */
/** @typedef {Posterior & { a: number, b: number }} GammaPosterior  a: shape, b: rate of the posterior */

/** Widest grid step in t: the integrand is analytic for |Im t| < π. */
const MAX_STEP = 0.4;
/** Log density, relative to the maximum, below which the grid ends. */
const LOG_CUT = -42;

/**
 * Normal prior N(0, τ²) and an estimate with known standard error.
 * @param {{ estimate: number, se: number, tau: number, level: number }} input
 * @returns {Posterior}
 */
export function normalPosterior({ estimate, se, tau, level }) {
  const weight = 1 / (1 + (se / tau) ** 2);
  const mean = weight * estimate;
  const sd = Math.sqrt(weight) * se;
  const half = normalQuantilePrecise(1 - (1 - level) / 2) * sd;
  return {
    mean, sd, lower: mean - half, upper: mean + half,
    pGreater: normalCdfPrecise(mean / sd), pLess: normalUpperTailPrecise(mean / sd),
  };
}

/**
 * Beta prior and x events in n trials.
 * @param {{ x: number, n: number, a: number, b: number, level: number, reference?: number }} input
 * @returns {BetaPosterior}
 */
export function betaPosterior({ x, n, a: priorA, b: priorB, level, reference = 0.5 }) {
  const a = priorA + x;
  const b = priorB + n - x;
  const tail = (1 - level) / 2;
  return {
    a, b, mean: a / (a + b), sd: Math.sqrt((a * b) / (a + b + 1)) / (a + b),
    lower: betaQuantile(tail, a, b), upper: 1 - betaQuantile(tail, b, a),
    pGreater: betaIncomplete(1 - reference, b, a), pLess: betaIncomplete(reference, a, b),
  };
}

/**
 * The proportion that is not exceeded with probability `level`.
 * @param {{ a: number, b: number }} p @param {number} level @returns {number}
 */
export function betaUpperLimit({ a, b }, level) {
  return 1 - betaQuantile(1 - level, b, a);
}

/**
 * Gamma prior with shape a and rate b, and x events in an exposure of n.
 * b = 0 is the flat (a = 1) or the Jeffreys (a = ½) prior on the rate.
 * @param {{ x: number, n: number, a: number, b: number, level: number, reference?: number }} input
 * @returns {GammaPosterior}
 */
export function gammaPosterior({ x, n, a: priorA, b: priorB, level, reference = 0 }) {
  const a = priorA + x;
  const b = priorB + n;
  const tail = (1 - level) / 2;
  const at = reference > 0 ? lnGammaincTails(a, reference * b) : { lower: -Infinity, upper: 0 };
  return {
    a, b, mean: a / b, sd: Math.sqrt(a) / b,
    lower: gammaQuantile(tail, a, 'lower') / b, upper: gammaQuantile(tail, a, 'upper') / b,
    pGreater: Math.exp(at.upper), pLess: Math.exp(at.lower),
  };
}

/**
 * The rate that is not exceeded with probability `level`.
 * @param {{ a: number, b: number }} g @param {number} level @returns {number}
 */
export function gammaUpperLimit({ a, b }, level) {
  return gammaQuantile(1 - level, a, 'upper') / b;
}

/**
 * The difference p − q of two independent beta posteriors.
 * @param {{ a: number, b: number }} p @param {{ a: number, b: number }} q @param {number} level
 * @returns {Posterior}
 */
export function betaDifference(p, q, level) {
  const mean = p.a / (p.a + p.b) - q.a / (q.a + q.b);
  const sd = Math.hypot(betaSd(p), betaSd(q));
  const tail = (1 - level) / 2;
  const pGreater = differenceAbove(p, q, 0);
  return {
    mean, sd,
    lower: differenceLimit(p, q, 1 - tail, mean, sd),
    upper: differenceLimit(p, q, tail, mean, sd),
    pGreater, pLess: 1 - pGreater,
  };
}

/**
 * The difference p − q of two independent gamma posteriors.
 * @param {{ a: number, b: number }} p @param {{ a: number, b: number }} q @param {number} level
 * @param {number} [reference]
 * @returns {Posterior}
 */
export function gammaDifference(p, q, level, reference = 0) {
  const mean = p.a / p.b - q.a / q.b;
  const sd = Math.hypot(gammaSd(p), gammaSd(q));
  const tail = (1 - level) / 2;
  const above = (/** @type {number} */ d) => gammaDifferenceAbove(p, q, d);
  const pGreater = above(reference);
  return {
    mean, sd,
    lower: rootOfTail(above, 1 - tail, mean, sd, RATE_RANGE),
    upper: rootOfTail(above, tail, mean, sd, RATE_RANGE),
    pGreater, pLess: 1 - pGreater,
  };
}

/**
 * Density of N(mean, sd²).
 * @param {number} x @param {number} mean @param {number} sd @returns {number}
 */
export function normalPdf(x, mean, sd) {
  return Math.exp(-0.5 * ((x - mean) / sd) ** 2) / (sd * Math.sqrt(2 * Math.PI));
}

/**
 * Density of Beta(a, b) for 0 < x < 1.
 * @param {number} x @param {number} a @param {number} b @returns {number}
 */
export function betaPdf(x, a, b) {
  return Math.exp((a - 1) * Math.log(x) + (b - 1) * Math.log1p(-x) - lnBeta(a, b));
}

/**
 * Density of Gamma(a, b) with rate b for x > 0.
 * @param {number} x @param {number} a @param {number} b @returns {number}
 */
export function gammaPdf(x, a, b) {
  return Math.exp(a * Math.log(b) + (a - 1) * Math.log(x) - b * x - lnGamma(a));
}

/**
 * Points of a density curve; the ends of the range are left out, because a beta
 * density can be infinite there.
 * @param {(x: number) => number} pdf @param {number} lo @param {number} hi @param {number} [count=201]
 * @returns {{ x: number[], y: number[] }}
 */
export function densityCurve(pdf, lo, hi, count = 201) {
  const x = Array.from({ length: count }, (_, i) => lo + ((hi - lo) * (i + 0.5)) / count);
  return { x, y: x.map(pdf) };
}

/**
 * Whether the posteriors under several priors tell the same story: the
 * probabilities above the reference differ by less than 5 percentage points,
 * and the reference lies inside all intervals or outside all.
 * @param {Pick<Posterior, 'lower'|'upper'|'pGreater'>[]} rows @param {number} reference
 * @returns {boolean}
 */
export function priorsAgree(rows, reference) {
  const p = rows.map((r) => r.pGreater);
  const inside = rows.filter((r) => r.lower <= reference && reference <= r.upper).length;
  return Math.max(...p) - Math.min(...p) < 0.05 && (inside === 0 || inside === rows.length);
}

/** @param {{ a: number, b: number }} s @returns {number} */
const betaSd = ({ a, b }) => Math.sqrt((a * b) / (a + b + 1)) / (a + b);

/** @param {{ a: number, b: number }} g @returns {number} */
const gammaSd = ({ a, b }) => Math.sqrt(a) / b;

/** Quantile of Beta(a, b) by bisection, down to the resolution of a double. */
function betaQuantile(p, a, b) {
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 1100; i++) {
    const mid = (lo + hi) / 2;
    if (mid === lo || mid === hi) break;
    if (betaIncomplete(mid, a, b) < p) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

/**
 * The x at which the given tail of Gamma(a, 1) has probability p; bisection
 * down to the resolution of a double.
 * @param {number} p @param {number} a @param {'lower'|'upper'} tail @returns {number}
 */
function gammaQuantile(p, a, tail) {
  const lnP = Math.log(p);
  /** Whether x lies below the quantile. @param {number} x */
  const below = (x) => {
    const lnTail = lnGammaincTails(a, x)[tail];
    return tail === 'lower' ? lnTail < lnP : lnTail > lnP;
  };
  let lo = 0;
  let hi = a + 1;
  while (below(hi)) { lo = hi; hi *= 2; }
  for (let i = 0; i < 1100; i++) {
    const mid = (lo + hi) / 2;
    if (mid === lo || mid === hi) break;
    if (below(mid)) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

/** log(1 + eᵗ) without overflow. @param {number} t */
const softplus = (t) => (t > 0 ? t + Math.log1p(Math.exp(-t)) : Math.log1p(Math.exp(t)));

/**
 * P(P − Q > d) for independent P ~ Beta(p), Q ~ Beta(q).
 * The density of the narrower one is integrated: the other distribution
 * function is smooth on its scale.
 */
function differenceAbove(p, q, d) {
  if (d < 0) return 1 - differenceAbove(q, p, -d);
  if (d >= 1) return 0;
  // Mirrored, P − Q > d reads (1 − Q) − (1 − P) > d: the same integral with
  // the density of P instead of Q.
  if (betaSd(p) < betaSd(q)) return integrateAbove({ a: q.b, b: q.a }, { a: p.b, b: p.a }, d);
  return integrateAbove(p, q, d);
}

/**
 * ∫ f_q(x) · P(P > x + d) dx over 0 < x < 1 − d with x = (1 − d) · logistic(t),
 * by the trapezoidal rule: the integrand decays exponentially on both sides,
 * so the rule converges geometrically.
 */
function integrateAbove(p, q, d) {
  const width = 1 - d;
  const lnB = lnBeta(q.a, q.b);
  /** Log of the density in t. @param {number} t */
  const logDensity = (t) => {
    const lnS = -softplus(-t);
    const lnC = -softplus(t);
    // 1 − x = d + (1 − d)(1 − s), without cancellation near x = 1.
    const lnRest = d === 0 ? lnC : Math.log(d + width * Math.exp(lnC));
    return q.a * (Math.log(width) + lnS) + (q.b - 1) * lnRest + lnC - lnB;
  };
  const x0 = Math.min(q.a / (q.a + q.b), width * (1 - 1e-9)) / width;
  const start = Math.log(x0 / (1 - x0));
  // Spread of the density on the t axis around its centre.
  const step = Math.min(MAX_STEP, betaSd(q) / (width * x0 * (1 - x0)) / 5);
  /** P(P > x + d). @param {number} t */
  const above = (t) => {
    const x = d + width / (1 + Math.exp(-t));
    // From the side with the smaller argument: near 0, 1 − x would lose x^a.
    return x < 0.5 ? 1 - betaIncomplete(x, p.a, p.b) : betaIncomplete(width / (1 + Math.exp(t)), p.b, p.a);
  };
  return Math.min(1, Math.max(0, trapezoid(logDensity, above, start, step)));
}

/**
 * P(P − Q > d) for independent P ~ Gamma(p), Q ~ Gamma(q). As for beta, the
 * density of the narrower one is integrated.
 */
function gammaDifferenceAbove(p, q, d) {
  if (d < 0) return 1 - gammaDifferenceAbove(q, p, -d);
  const lnGa = lnGamma(p.a);
  const lnGb = lnGamma(q.a);
  /** Log density of a gamma distribution. @param {number} x @param {{ a: number, b: number }} g @param {number} ln */
  const logPdf = (x, g, ln) => g.a * Math.log(g.b) + (g.a - 1) * Math.log(x) - g.b * x - ln;
  // ∫ f_Q(x) · P(P > x + d) dx, or with y = x + d: ∫ f_P(x + d) · P(Q < x) dx; both over x > 0 with x = eᵗ.
  const overQ = gammaSd(q) <= gammaSd(p);
  const [centre, sd] = overQ ? [q.a / q.b, gammaSd(q)] : [Math.max(p.a / p.b - d, gammaSd(p)), gammaSd(p)];
  const logDensity = overQ
    ? (/** @type {number} */ t) => logPdf(Math.exp(t), q, lnGb) + t
    : (/** @type {number} */ t) => logPdf(Math.exp(t) + d, p, lnGa) + t;
  const tail = overQ
    ? (/** @type {number} */ x) => Math.exp(lnGammaincTails(p.a, (x + d) * p.b).upper)
    : (/** @type {number} */ x) => Math.exp(lnGammaincTails(q.a, x * q.b).lower);
  const sum = trapezoid(logDensity, (t) => tail(Math.exp(t)), Math.log(centre), Math.min(MAX_STEP, sd / centre / 5));
  return Math.min(1, Math.max(0, sum));
}

/**
 * Trapezoidal rule over the whole t axis for exp(logDensity) · factor, from
 * `start` to both sides until the density has died out.
 * @param {(t: number) => number} logDensity @param {(t: number) => number} factor
 * @param {number} start @param {number} step @returns {number}
 */
function trapezoid(logDensity, factor, start, step) {
  let peak = logDensity(start);
  let sum = Math.exp(peak) * factor(start);
  for (const dir of [-1, 1]) {
    for (let k = 1; k < 1e6; k++) {
      const t = start + dir * k * step;
      const lnF = logDensity(t);
      if (lnF > peak) peak = lnF;
      else if (lnF < peak + LOG_CUT) break;
      sum += Math.exp(lnF) * factor(t);
    }
  }
  return sum * step;
}

/** The limit of the difference of two proportions. */
function differenceLimit(p, q, tail, mean, sd) {
  return rootOfTail((d) => differenceAbove(p, q, d), tail, mean, sd, { min: -1, max: 1, relative: false });
}

/** Range of a difference of rates; their unit is free, so the precision follows the spread. */
const RATE_RANGE = Object.freeze({ min: -Infinity, max: Infinity, relative: true });

/**
 * The d with above(d) = tail: a bracket around the normal value, then regula falsi (Illinois).
 * @param {(d: number) => number} above P(P − Q > d), falling in d
 * @param {number} tail @param {number} mean @param {number} sd
 * @param {{ min: number, max: number, relative: boolean }} range
 * @returns {number}
 */
function rootOfTail(above, tail, mean, sd, { min, max, relative }) {
  const g = (/** @type {number} */ d) => above(d) - tail;
  const width = relative ? 1e-13 * sd : 1e-13;
  const guess = mean + normalQuantilePrecise(1 - tail) * sd;
  let lo = Math.max(min, guess - sd / 4);
  let hi = Math.min(max, guess + sd / 4);
  let gLo = g(lo);
  let gHi = g(hi);
  while (gLo < 0 && lo > min) { hi = lo; gHi = gLo; lo = Math.max(min, lo - sd / 2); gLo = g(lo); }
  while (gHi > 0 && hi < max) { lo = hi; gLo = gHi; hi = Math.min(max, hi + sd / 2); gHi = g(hi); }
  for (let i = 0, side = 0; i < 100 && hi - lo > width; i++) {
    const mid = gLo === gHi ? (lo + hi) / 2 : (lo * gHi - hi * gLo) / (gHi - gLo);
    const gMid = g(mid);
    if (Math.abs(gMid) < 1e-13) return mid;
    if (gMid > 0) { lo = mid; gLo = gMid; if (side === 1) gHi /= 2; side = 1; }
    else { hi = mid; gHi = gMid; if (side === -1) gLo /= 2; side = -1; }
  }
  return (lo + hi) / 2;
}
