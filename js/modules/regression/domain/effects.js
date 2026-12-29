/**
 * D.Mike — Regression: the effects of a polynomial (domain/effects.js). Pure.
 *
 * Which effects stand out from the noise, per error of the model. A value is
 * the t of a term where the model leaves error degrees of freedom, otherwise
 * its effect in units of Y with the limit of Lenth's method
 * (`engines/lenth-engine.js`). Continuous factors are centered at the middle
 * of their range, as in the tables of planned designs: in original units the main
 * effect of a factor with an interaction would be its slope where the other
 * factor is 0. Where no limit holds there is a reason instead.
 */
import { compileModelSpec, olsRegression, blockTypeIIISS } from '../../../engines/regression-engine.js';
import { lenth, MIN_EFFECTS } from '../../../engines/lenth-engine.js';
import { tInv } from '../../../engines/math-utils.js';
import { centeredColumns, missingLowerTerms } from './centering.js';
import { splitPlotOf } from './split-plot.js';

/** Share of the total sum of squares below which the error counts as zero. */
const NO_NOISE = 1e-12;
/** Cosine between two columns below which they count as orthogonal. */
const ORTHOGONAL = 1e-8;

/**
 * One effect of the model.
 * @typedef {object} Effect
 * @property {string} term
 * @property {number} value  t or, with Lenth's method, the effect in units of Y, both signed; with `p` −log₁₀ of the p-value
 * @property {boolean|null} significant  `null` without a limit
 */

/**
 * The effects judged against one error.
 * @typedef {object} EffectGroup
 * @property {'residual'|'wholePlot'|'subplot'|'block'|'mixed'} error  `mixed`: every term has the error of its own
 * @property {'t'|'lenth'|'p'} method
 * @property {'tooFewEffects'|'lenthDesign'|'noNoise'|null} reason  why there is no limit
 * @property {number|null} df  degrees of freedom of the error; with Lenth's method a third of the number of effects, `null` with `p`
 * @property {number|null} limit
 * @property {number|null} pse  pseudo standard error, only with Lenth's method
 * @property {Effect[]} effects  by descending size; empty with `lenthDesign` and `noNoise`
 */

/**
 * @typedef {object} Effects
 * @property {'unbalanced'|import('./split-plot.js').Reason|null} reason  why there are no groups
 * @property {string[]} missing  terms the model needs, only with `hierarchy`
 * @property {string[]} omitted  terms that are not one single effect of one error
 * @property {EffectGroup[]} groups
 */

/**
 * A term with one column: `q` is its estimate scaled so that its variance is
 * that of its error.
 * @typedef {{ term: string, q: number }} Contrast
 */

/** @typedef {{ ss: number, df: number, ms: number|null }} ErrorTerm */

/** @param {number[]} a @param {number[]} b @returns {number} */
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);

/**
 * Whether Lenth's method holds: every factor of the model at two values, all
 * columns (with the intercept) orthogonal to each other.
 * @param {any} spec @param {Record<string, any[]>} columns @param {number[][]} X centered model matrix
 * @returns {boolean}
 */
function isTwoLevelOrthogonal(spec, columns, X) {
  const used = new Set(spec.terms.flatMap((/** @type {any} */ t) => t.factors.map((/** @type {any} */ f) => f.id)));
  if ([...used].some((id) => new Set(columns[/** @type {string} */ (id)]).size !== 2)) return false;
  const cols = X[0].map((_, j) => X.map((row) => row[j]));
  const norms = cols.map((c) => Math.sqrt(dot(c, c)));
  return cols.every((a, i) => cols.every((b, j) => j <= i || Math.abs(dot(a, b)) <= ORTHOGONAL * norms[i] * norms[j]));
}

/**
 * The effects of one error with their limit.
 * @param {EffectGroup['error']} error @param {ErrorTerm} own @param {Contrast[]} contrasts
 * @param {{ alpha: number, n: number, ssTotal: number, orthogonal: () => boolean }} o
 * @returns {EffectGroup}
 */
function groupOf(error, own, contrasts, { alpha, n, ssTotal, orthogonal }) {
  const method = own.df > 0 ? 't' : 'lenth';
  /** @param {EffectGroup['reason']} reason @returns {EffectGroup} */
  const without = (reason) => ({ error, method, reason, df: method === 't' ? own.df : null, limit: null, pse: null, effects: [] });
  /** @param {number} scale @param {number|null} limit @returns {Effect[]} */
  const scaled = (scale, limit) => contrasts
    .map(({ term, q }) => ({ term, value: q * scale, significant: limit === null ? null : Math.abs(q * scale) > limit }))
    .sort((a, b) => Math.abs(b.value) - Math.abs(a.value));

  if (method === 't') {
    if (!(own.ss > NO_NOISE * ssTotal)) return without('noNoise');
    const limit = tInv(1 - alpha / 2, own.df);
    return { error, method, reason: null, df: own.df, limit, pse: null, effects: scaled(1 / Math.sqrt(own.ss / own.df), limit) };
  }
  if (!orthogonal()) return without('lenthDesign');
  // High minus low: twice the coefficient of the column with values ±1.
  const scale = 2 / Math.sqrt(n);
  if (contrasts.length < MIN_EFFECTS) return { ...without('tooFewEffects'), effects: scaled(scale, null) };
  const l = lenth(contrasts.map((c) => c.q * scale), alpha);
  if (!l) return without('noNoise');
  return { error, method, reason: null, df: l.df, limit: l.me, pse: l.pse, effects: scaled(scale, l.me) };
}

/**
 * The effects of a mixed model. Every term has an error and degrees of freedom
 * of its own, so there is no common limit for t; the p-values have one, α.
 * @param {Array<{ id: string, p: number|null }>} terms @param {number} alpha
 * @returns {Effects}
 */
function mixedEffects(terms, alpha) {
  /** @type {Effect[]} */
  const effects = [];
  /** @type {string[]} */
  const omitted = [];
  for (const { id, p } of terms) {
    if (p === null || !Number.isFinite(p)) omitted.push(id);
    // A p-value below the smallest number is 0; its bar stays finite.
    else effects.push({ term: id, value: Math.max(0, -Math.log10(Math.max(p, Number.MIN_VALUE))), significant: p < alpha });
  }
  effects.sort((a, b) => b.value - a.value);
  return { reason: null, missing: [], omitted, groups: [{ error: 'mixed', method: 'p', reason: null, df: null, limit: -Math.log10(alpha), pse: null, effects }] };
}

/**
 * The effects of a fitted polynomial.
 * @param {any} r full result of the fit @param {number} alpha significance level
 * @returns {Effects|null} `null` without a polynomial or without terms
 */
export function effectsOf(r, alpha) {
  if (!r?.spec || !r.data || r.spec.terms.length === 0) return null;
  const { spec, data, splitPlot } = r;
  /** @param {any} reason @param {string[]} [missing] @returns {Effects} */
  const none = (reason, missing = []) => ({ reason, missing: [...missing], omitted: [], groups: [] });
  if (splitPlot?.reason) return none(splitPlot.reason, splitPlot.missing);
  if (splitPlot?.mixed) return mixedEffects(splitPlot.mixed.terms, alpha);
  const missing = missingLowerTerms(spec.terms, r.generatedTerms, spec.predictors);
  if (missing.length > 0) return none('hierarchy', missing);

  const { X, blockMap } = compileModelSpec(spec, { columns: centeredColumns(spec.predictors, data.columns, r.centering?.reference) });
  const ols = olsRegression(X, data.y);
  if (!ols) return none('singular');
  const columnOf = new Map(blockMap.filter((/** @type {any} */ b) => b.id !== 'Intercept')
    .map((/** @type {any} */ b) => [b.id, b.columnIndices]));
  const strata = new Map((splitPlot?.anova.terms ?? []).map((/** @type {any} */ t) => [t.id, t.stratum]));

  /** @type {Record<string, Contrast[]>} */
  const contrasts = { residual: [], wp: [], sp: [] };
  /** @type {string[]} */
  const omitted = [];
  for (const [term, indices] of columnOf) {
    const stratum = splitPlot ? strata.get(term) : 'residual';
    if (indices.length !== 1 || stratum === 'mixed') { omitted.push(term); continue; }
    contrasts[stratum].push({ term, q: Math.sign(ols.beta[indices[0]]) * Math.sqrt(blockTypeIIISS(ols, indices).ss) });
  }

  /** @type {boolean|undefined} */
  let checked;
  const o = {
    alpha, n: data.y.length, ssTotal: ols.SST,
    orthogonal: () => (checked ??= isTwoLevelOrthogonal(spec, data.columns, X)),
  };
  /** @type {Array<[EffectGroup['error'], ErrorTerm, Contrast[]]>} */
  const errors = splitPlot
    ? [[splitPlot.blocks ? 'block' : 'wholePlot', splitPlot.anova.wholePlotError, contrasts.wp],
      [splitPlot.blocks ? 'residual' : 'subplot', splitPlot.anova.subplotError, contrasts.sp]]
    : [['residual', { ss: r.SSE, df: r.dfRes, ms: r.MSE }, contrasts.residual]];
  const groups = errors.filter(([, , own]) => own.length > 0).map(([error, own, list]) => groupOf(error, own, list, o));
  return { reason: null, missing: [], omitted, groups };
}

/**
 * Whether Lenth's method gives a limit for at least one error.
 * @param {Effects|null} effects @returns {boolean}
 */
export const hasLenthLimit = (effects) => Boolean(effects?.groups.some((g) => g.method === 'lenth' && g.limit !== null));

/**
 * Whether a saturated model can be judged by Lenth's method, before it is
 * chosen: at least one of its errors gets a limit.
 * @param {any} spec @param {any[]} generatedTerms terms of the degree
 * @param {{ columns: Record<string, any[]>, y: number[] }} data used rows
 * @param {Array<string|number|null>|null} wholePlots whole plot of each used row, `null` without split-plot
 * @param {Array<string|number|null>|null} [blocks] block of each used row, `null` without blocks
 * @returns {boolean}
 */
export function lenthApplies(spec, generatedTerms, data, wholePlots, blocks = null) {
  const splitPlot = wholePlots || blocks ? splitPlotOf(spec, generatedTerms, data, wholePlots, blocks) : undefined;
  // The level does not matter: a limit exists for every one or for none.
  return hasLenthLimit(effectsOf({ spec, generatedTerms, data, splitPlot, SSE: 0, dfRes: 0, MSE: null }, 0.05));
}
