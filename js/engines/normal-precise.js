/**
 * D.Mike — High-precision normal distribution (normal-precise.js)
 *
 * Φ and Φ⁻¹ to ~1e-16, used where results must match R to 1e-10 (bootstrap
 * BCa / percentile interpolation). The faster ~1e-7 approximations in
 * math-utils.js stay in use everywhere else.
 *
 * - normalCdfPrecise: G. Marsaglia (2004), "Evaluating the Normal
 *   Distribution", J. Stat. Software 11(4) — Taylor series of Φ around 0.
 * - normalQuantilePrecise: Wichura (1988), Algorithm AS 241 (PPND16), with the
 *   coefficients of R's src/nmath/qnorm.c.
 */

/**
 * Standard normal CDF Φ(x).
 * @param {number} x
 * @returns {number} probability in [0, 1]; NaN for NaN input
 */
export function normalCdfPrecise(x) {
  if (Number.isNaN(x)) return NaN;
  if (x < -37) return 0;
  if (x > 37) return 1;
  let s = x;
  let t = 0;
  let b = x;
  const q = x * x;
  let i = 1;
  while (s !== t) {
    t = s;
    i += 2;
    b *= q / i;
    s = t + b;
  }
  // eslint-disable-next-line no-loss-of-precision -- ln(sqrt(2*pi)) as in Marsaglia (2004)
  const p = 0.5 + s * Math.exp(-0.5 * q - 0.9189385332046728);
  return Math.min(1, Math.max(0, p));
}

/**
 * Upper tail Q(x) = 1 − Φ(x) with full relative precision in the far tail,
 * where Φ(−x) from the Taylor series loses digits to cancellation against 0.5.
 * For x > 3 a Laplace continued fraction (modified Lentz) is used.
 * @param {number} x
 * @returns {number} probability in [0, 1]; NaN for NaN input
 */
export function normalUpperTailPrecise(x) {
  if (Number.isNaN(x)) return NaN;
  if (x <= 3) return normalCdfPrecise(-x);
  if (x > 40) return 0;
  return Math.exp(-0.5 * x * x - LN_SQRT_2PI) / hazard(x);
}

/** ln √(2π), as in Marsaglia (2004). */
const LN_SQRT_2PI = 0.9189385332046728;

/**
 * φ(x)/Q(x) = x + 1/(x + 2/(x + 3/(x + …))) for x > 3. Finite where Q(x) itself is 0.
 * @param {number} x
 * @returns {number}
 */
function hazard(x) {
  const tiny = 1e-300;
  let f = x, c = x, d = 0;
  for (let k = 1; k < 500; k++) {
    d = x + k * d; d = d === 0 ? tiny : 1 / d;
    c = x + k / c; if (c === 0) c = tiny;
    const delta = c * d;
    f *= delta;
    if (Math.abs(delta - 1) < 1e-16) break;
  }
  return f;
}

/**
 * ln Q(x), also where Q(x) falls below the number range.
 * @param {number} x
 * @returns {number}
 */
export function lnNormalUpperTail(x) {
  return x > 3 ? -0.5 * x * x - LN_SQRT_2PI - Math.log(hazard(x)) : Math.log(normalUpperTailPrecise(x));
}

/**
 * The z with ln Q(z) = lnP, for tails that a probability cannot hold.
 * @param {number} lnP at most ln Q(4) ≈ −10.4
 * @returns {number} Infinity for −Infinity
 */
export function normalUpperQuantileFromLn(lnP) {
  if (lnP === -Infinity) return Infinity;
  // Newton from above: ln Q is concave and its slope is −φ/Q.
  let z = Math.sqrt(-2 * lnP);
  for (let i = 0; i < 50; i++) {
    const step = (lnNormalUpperTail(z) - lnP) / hazard(z);
    z += step;
    if (Math.abs(step) <= 1e-14 * z) break;
  }
  return z;
}

/**
 * Standard normal quantile Φ⁻¹(p) (AS 241, as R qnorm).
 * @param {number} p
 * @returns {number} -Infinity for p = 0, Infinity for p = 1, NaN outside [0, 1]
 */
export function normalQuantilePrecise(p) {
  if (Number.isNaN(p) || p < 0 || p > 1) return NaN;
  if (p === 0) return -Infinity;
  if (p === 1) return Infinity;
  const q = p - 0.5;
  let r;
  let val;
  /* AS 241 coefficients quoted at the precision of R's qnorm.c. Digits beyond
     double precision are intentional: they parse to the same IEEE-754 values and
     keep the constants comparable with the published source. */
  /* eslint-disable no-loss-of-precision */
  if (Math.abs(q) <= 0.425) {
    r = 0.180625 - q * q;
    return q * (((((((r * 2509.0809287301226727 +
      33430.575583588128105) * r + 67265.770927008700853) * r +
      45921.953931549871457) * r + 13731.693765509461125) * r +
      1971.5909503065514427) * r + 133.14166789178437745) * r +
      3.387132872796366608) /
      (((((((r * 5226.495278852545925 +
        28729.085735721942674) * r + 39307.89580009271061) * r +
        21213.794301586595867) * r + 5394.1960214247511077) * r +
        687.1870074920579083) * r + 42.313330701600911252) * r + 1);
  }
  r = q < 0 ? p : 1 - p;
  r = Math.sqrt(-Math.log(r));
  if (r <= 5) {
    r -= 1.6;
    val = (((((((r * 7.7454501427834140764e-4 +
      0.0227238449892691845833) * r + 0.24178072517745061177) * r +
      1.27045825245236838258) * r + 3.64784832476320460504) * r +
      5.7694972214606914055) * r + 4.6303378461565452959) * r +
      1.42343711074968357734) /
      (((((((r * 1.05075007164441684324e-9 +
        5.475938084995344946e-4) * r + 0.0151986665636164571966) * r +
        0.14810397642748007459) * r + 0.68976733498510000455) * r +
        1.6763848301838038494) * r + 2.05319162663775882187) * r + 1);
  } else {
    r -= 5;
    val = (((((((r * 2.01033439929228813265e-7 +
      2.71155556874348757815e-5) * r + 0.0012426609473880784386) * r +
      0.026532189526576123093) * r + 0.29656057182850489123) * r +
      1.7848265399172913358) * r + 5.4637849111641143699) * r +
      6.6579046435011037772) /
      (((((((r * 2.04426310338993978564e-15 +
        1.4215117583164458887e-7) * r + 1.8463183175100546818e-5) * r +
        7.868691311456132591e-4) * r + 0.0148753612908506148525) * r +
        0.13692988092273580531) * r + 0.59983220655588793769) * r + 1);
  }
  /* eslint-enable no-loss-of-precision */
  return q < 0 ? -val : val;
}
