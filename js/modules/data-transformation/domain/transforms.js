/**
 * D.Mike — Datentransformation: die Transformationen.
 *
 * Register `TRANSFORMS` (Kennung, Namens- und Beschreibungsschlüssel,
 * Parameter mit Vorgabe, Bereich und Schrittweite des Schiebers) und die
 * reine Rechnung (`applyTransform`, Schätzung der Parameter). `PARAMS_SHAPE` ist die
 * Form des Felds `params` (Regel M6: je Transformation mit Parametern ein
 * Objekt); sie steht als Literal hier, die Gleichheit mit dem Register prüft
 * ein Unit-Test. Jeder Parameter ist nullbar: leer heißt
 * „geschätzt“.
 */
import { object, number } from '../../../core/model.js';
import { andersonDarling } from '../../../engines/normality-test-engine.js';
import { std } from '../../../engines/distribution-fit-engine.js';
import { normalUpperTailPrecise } from '../../../engines/normal-precise.js';

/**
 * @typedef {object} TransformParam
 * @property {string} key  Schlüssel des Parameters
 * @property {string} labelKey  Schlüssel der Beschriftung
 * @property {number} default  Wert vor der ersten Schätzung bzw. Vorgabe
 * @property {number} min  kleinster Wert (ξ und λ von Johnson: nur des Schiebers)
 * @property {number} max  größter Wert (ebenso)
 * @property {number} step  Schrittweite des Schiebers
 */

/**
 * @typedef {object} TransformDef
 * @property {string} id  Kennung
 * @property {string} nameKey  Schlüssel des Namens
 * @property {string} descKey  Schlüssel der Beschreibung
 * @property {TransformParam[]} params  Parameter in Anzeigereihenfolge
 */

/** Die Parameter der Johnson-Transformationen. */
const JOHNSON_PARAMS = Object.freeze([
  { key: 'gamma', labelKey: 'paramGamma', default: 0, min: -5, max: 5, step: 0.1 },
  { key: 'delta', labelKey: 'paramDelta', default: 1, min: 0.1, max: 10, step: 0.1 },
  { key: 'xi', labelKey: 'paramXi', default: 0, min: -100, max: 100, step: 0.5 },
  { key: 'lambdaJ', labelKey: 'paramLambdaJ', default: 1, min: 0.1, max: 100, step: 0.5 },
]);

/** @type {ReadonlyArray<TransformDef>} */
export const TRANSFORMS = Object.freeze([
  {
    id: 'boxcox', nameKey: 'tfBoxCox', descKey: 'tfBoxCoxDesc',
    params: [{ key: 'lambda', labelKey: 'paramLambda', default: 0, min: -5, max: 5, step: 0.1 }],
  },
  {
    id: 'yeojohnson', nameKey: 'tfYeoJohnson', descKey: 'tfYeoJohnsonDesc',
    params: [{ key: 'lambda', labelKey: 'paramLambda', default: 1, min: -5, max: 5, step: 0.1 }],
  },
  { id: 'johnson_su', nameKey: 'tfJohnsonSU', descKey: 'tfJohnsonSUDesc', params: [...JOHNSON_PARAMS] },
  { id: 'johnson_sb', nameKey: 'tfJohnsonSB', descKey: 'tfJohnsonSBDesc', params: [...JOHNSON_PARAMS] },
  { id: 'log', nameKey: 'tfLog', descKey: 'tfLogDesc', params: [] },
  { id: 'log10', nameKey: 'tfLog10', descKey: 'tfLog10Desc', params: [] },
  { id: 'sqrt', nameKey: 'tfSqrt', descKey: 'tfSqrtDesc', params: [] },
  { id: 'inverse', nameKey: 'tfInverse', descKey: 'tfInverseDesc', params: [] },
  { id: 'square', nameKey: 'tfSquare', descKey: 'tfSquareDesc', params: [] },
]);

/** Alle Kennungen in Registerreihenfolge. */
export const TRANSFORM_IDS = Object.freeze(TRANSFORMS.map((t) => t.id));

/** Kennungen der Transformationen mit geschätztem λ. */
export const LAMBDA_TRANSFORMS = Object.freeze(['boxcox', 'yeojohnson']);

/**
 * Die Parameter je Transformation mit Parametern: Bereich wie im
 * Register, alle nullbar (leer heißt geschätzt).
 * ξ und λ von Johnson tragen die Einheit der Daten und haben keine Obergrenze.
 */
export const PARAMS_SHAPE = Object.freeze({
  boxcox: object({
    lambda: number({ nullable: true, default: null, min: -5, max: 5 }),
  }),
  yeojohnson: object({
    lambda: number({ nullable: true, default: null, min: -5, max: 5 }),
  }),
  johnson_su: object({
    gamma: number({ nullable: true, default: null, min: -5, max: 5 }),
    delta: number({ nullable: true, default: null, min: 0.1, max: 10 }),
    xi: number({ nullable: true, default: null }),
    lambdaJ: number({ nullable: true, default: null, exclusiveMin: 0 }),
  }),
  johnson_sb: object({
    gamma: number({ nullable: true, default: null, min: -5, max: 5 }),
    delta: number({ nullable: true, default: null, min: 0.1, max: 10 }),
    xi: number({ nullable: true, default: null }),
    lambdaJ: number({ nullable: true, default: null, exclusiveMin: 0 }),
  }),
});

/**
 * Die Definition einer Transformation.
 * @param {string} id @returns {TransformDef|undefined}
 */
export function transformOf(id) {
  return TRANSFORMS.find((t) => t.id === id);
}

/**
 * Smallest and largest value of a series.
 * @param {ReadonlyArray<number>} data @returns {{ min: number, max: number }}
 */
function range(data) {
  let min = Infinity, max = -Infinity;
  for (const x of data) { if (x < min) min = x; if (x > max) max = x; }
  return { min, max };
}

/** Steps of the number format that a series must span for its values to be distinguishable. */
const MIN_STEPS = 1000;

/**
 * Why a transformed series cannot be used, as a text key; `null` if it can.
 * `errOverflow`: a value or the standard deviation exceeds the number range.
 * `errPrecision`: the input differs, but rounding leaves fewer than
 * `MIN_STEPS` steps between the smallest and the largest result, e.g.
 * Box-Cox with λ = −3 on values around 100,000.
 * @param {ReadonlyArray<number>} data @param {ReadonlyArray<number>} transformed
 * @param {string} tfId @returns {'errOverflow'|'errPrecision'|null}
 */
export function numericProblem(data, transformed, tfId) {
  const sd = std([...transformed]);
  if (!transformed.every(Number.isFinite) || !Number.isFinite(sd)) return 'errOverflow';
  // Squares of ±x are equal by definition.
  const input = range(tfId === 'square' ? data.map(Math.abs) : data);
  if (input.min === input.max) return null;
  const { min, max } = range(transformed);
  const step = Number.EPSILON * Math.max(Math.abs(min), Math.abs(max));
  return sd === 0 || max - min < MIN_STEPS * step ? 'errPrecision' : null;
}

/**
 * Box-Cox eines Werts.
 * @param {number} x @param {number} lam @returns {number}
 */
function boxCox(x, lam) {
  return Math.abs(lam) < 1e-8 ? Math.log(x) : (Math.pow(x, lam) - 1) / lam;
}

/**
 * Yeo-Johnson eines Werts.
 * @param {number} x @param {number} lam @returns {number}
 */
function yeoJohnson(x, lam) {
  if (x >= 0) return Math.abs(lam) < 1e-8 ? Math.log(x + 1) : (Math.pow(x + 1, lam) - 1) / lam;
  return Math.abs(lam - 2) < 1e-8 ? -Math.log(-x + 1) : -(Math.pow(-x + 1, 2 - lam) - 1) / (2 - lam);
}

/**
 * Eine Transformation auf eine Reihe anwenden. Daten außerhalb des
 * Definitionsbereichs werfen einen Fehler, dessen Meldung ein Textschlüssel
 * ist (`errBoxCoxPositive`, `errLogPositive`, …); Zahlen für den Text stehen
 * in `params`.
 * @param {ReadonlyArray<number>} data
 * @param {string} tfId
 * @param {(key: string) => number} paramFn liefert einen Parameter als Zahl
 * @returns {number[]}
 */
export function applyTransform(data, tfId, paramFn) {
  const lam = paramFn('lambda');
  switch (tfId) {
    case 'boxcox':
      if (data.some((x) => x <= 0)) throw new Error('errBoxCoxPositive');
      return data.map((x) => boxCox(x, lam));
    case 'yeojohnson':
      return data.map((x) => yeoJohnson(x, lam));
    case 'johnson_su': {
      const g = paramFn('gamma'), d = paramFn('delta'), xi = paramFn('xi'), la = paramFn('lambdaJ');
      return data.map((x) => g + d * Math.asinh((x - xi) / la));
    }
    case 'johnson_sb': {
      const g = paramFn('gamma'), d = paramFn('delta'), xi = paramFn('xi'), la = paramFn('lambdaJ');
      return data.map((x) => {
        const z = (x - xi) / la;
        if (z <= 0 || z >= 1) throw Object.assign(new Error('errJohnsonSBRange'), { params: range(data) });
        return g + d * Math.log(z / (1 - z));
      });
    }
    case 'log':
      if (data.some((x) => x <= 0)) throw new Error('errLogPositive');
      return data.map((x) => Math.log(x));
    case 'log10':
      if (data.some((x) => x <= 0)) throw new Error('errLog10Positive');
      return data.map((x) => Math.log10(x));
    case 'sqrt':
      if (data.some((x) => x < 0)) throw new Error('errSqrtNonNeg');
      return data.map((x) => Math.sqrt(x));
    case 'inverse':
      if (data.some((x) => x === 0)) throw new Error('errInverseZero');
      return data.map((x) => 1 / x);
    case 'square':
      return data.map((x) => x * x);
    default:
      throw new Error('Unknown transform');
  }
}

/**
 * λ mit dem kleinsten korrigierten Anderson-Darling-A² im Raster −3…3
 * (Schritt 0,05), auf 0,01 gerundet; 1 ohne gültigen Rasterpunkt. Rasterpunkte
 * mit Überlauf oder zu wenig Genauigkeit (`numericProblem`) zählen nicht.
 * @param {ReadonlyArray<number>} data @param {(x: number, l: number) => number} fn
 * @param {string} tfId
 * @returns {number}
 */
function gridLambda(data, fn, tfId) {
  let bestLam = 1, bestAD = Infinity;
  for (let l = -3; l <= 3; l += 0.05) {
    const t = data.map((x) => fn(x, l));
    if (numericProblem(data, t, tfId)) continue;
    try {
      const ad = andersonDarling(t);
      if (ad.statisticAdj < bestAD) { bestAD = ad.statisticAdj; bestLam = l; }
    } catch { /* ungültiger Rasterpunkt */ }
  }
  return Math.round(bestLam * 100) / 100;
}

/**
 * Das geschätzte λ von Box-Cox; 1, wenn ein Wert ≤ 0 ist.
 * @param {ReadonlyArray<number>} data @returns {number}
 */
export function optimizeBoxCox(data) {
  if (data.some((x) => x <= 0)) return 1;
  return gridLambda(data, boxCox, 'boxcox');
}

/**
 * Das geschätzte λ von Yeo-Johnson.
 * @param {ReadonlyArray<number>} data @returns {number}
 */
export function optimizeYeoJohnson(data) {
  return gridLambda(data, yeoJohnson, 'yeojohnson');
}

/** @typedef {{ gamma: number, delta: number, xi: number, lambdaJ: number }} JohnsonParams */

/**
 * The Johnson function whose percentiles at −3z, −z, z and 3z match the data
 * (Slifker and Shapiro 1980); `null` if their distances belong to another family.
 * @param {ReadonlyArray<number>} sorted ascending @param {number} z @param {string} tfId
 * @returns {JohnsonParams|null}
 */
function johnsonFromPercentiles(sorted, z, tfId) {
  const n = sorted.length;
  const [x1, x2, x3, x4] = [-3, -1, 1, 3].map((m) => {
    const pos = Math.min(n - 1, Math.max(0, n * normalUpperTailPrecise(-m * z) - 0.5));
    const i = Math.floor(pos);
    return sorted[i] + (pos - i) * ((sorted[i + 1] ?? sorted[i]) - sorted[i]);
  });
  const lower = x2 - x1, p = x3 - x2, upper = x4 - x3, center = (x2 + x3) / 2;
  if (!(lower > 0 && p > 0 && upper > 0)) return null;
  if (tfId === 'johnson_su') {
    const a = upper / p, b = lower / p, excess = a * b - 1, sum = a + b - 2;
    if (!(excess > 0)) return null;
    const delta = 2 * z / Math.acosh((a + b) / 2);
    return {
      gamma: delta * Math.asinh((b - a) / (2 * Math.sqrt(excess))),
      delta,
      xi: center + p * (b - a) / (2 * sum),
      lambdaJ: 2 * p * Math.sqrt(excess) / (sum * Math.sqrt(sum + 4)),
    };
  }
  const a = p / upper, b = p / lower, excess = a * b - 1, prod = (1 + a) * (1 + b);
  if (!(excess > 0)) return null;
  const delta = z / Math.acosh(Math.sqrt(prod) / 2);
  const lambdaJ = p * Math.sqrt((prod - 2) ** 2 - 4) / excess;
  return {
    gamma: delta * Math.asinh((b - a) * Math.sqrt(prod - 4) / (2 * excess)),
    delta,
    xi: center - lambdaJ / 2 + p * (b - a) / (2 * excess),
    lambdaJ,
  };
}

/**
 * The estimated parameters of a Johnson transformation: of the functions for
 * z = 0.25 to 1.25 (step 0.01) the one with the smallest corrected
 * Anderson-Darling A², as in Minitab (Chou, Polansky and Mason 1998). `null` if
 * no function of this family fits the data.
 * @param {ReadonlyArray<number>} data @param {string} tfId `johnson_su` or `johnson_sb`
 * @returns {JohnsonParams|null}
 */
export function estimateJohnson(data, tfId) {
  const sorted = [...data].sort((a, b) => a - b);
  /** @type {JohnsonParams|null} */
  let best = null;
  let bestAD = Infinity;
  for (let step = 25; step <= 125; step++) {
    const params = johnsonFromPercentiles(sorted, step / 100, tfId);
    if (!params) continue;
    try {
      const t = applyTransform(sorted, tfId, (k) => /** @type {Record<string, number>} */ (params)[k]);
      if (numericProblem(sorted, t, tfId)) continue;
      const ad = andersonDarling(t).statisticAdj;
      if (ad < bestAD) { bestAD = ad; best = params; }
    } catch { /* a value outside (ξ, ξ+λ) */ }
  }
  return best;
}
