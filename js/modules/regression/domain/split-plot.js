/**
 * D.Mike — Regression: the split-plot analysis of a polynomial (domain/split-plot.js). Pure.
 *
 * With a whole plot column the fit stays the same, only its tests change:
 * every term is tested against the error its contrast lives in
 * (`engines/split-plot-engine.js`). The ANOVA centers continuous factors at
 * the middle of their range; in original units the main effect of a factor
 * with an interaction would be its slope where the other factor is 0. The
 * coefficients stay in original units, with the standard errors of both parts.
 */
import { compileModelSpec } from '../../../engines/regression-engine.js';
import { analyzeSplitPlot } from '../../../engines/split-plot-engine.js';
import { tInv } from '../../../engines/math-utils.js';

/** @typedef {import('../../../engines/regression-engine.js').Term} Term */

/**
 * The analysis, or why there is none.
 * @typedef {object} SplitPlot
 * @property {'missingWholePlot'|'singleRunPlots'|'unbalanced'|'singular'|'hierarchy'|null} reason  null with an analysis
 * @property {string[]} missing  terms the model needs for the ANOVA, only with `hierarchy`
 * @property {boolean} centered  centering changes what a main effect says
 * @property {import('../../../engines/split-plot-engine.js').SplitPlotResult|null} anova  in centered units
 * @property {import('../../../engines/split-plot-engine.js').SplitPlotResult|null} original  in original units
 */

/** @param {Term['factors']} factors @returns {string} key of a term, independent of the factor order */
const keyOf = (factors) => JSON.stringify(factors.map((f) => [f.id, f.degree ?? 1]).sort());

/**
 * The terms next below a term: one degree less in one continuous factor.
 * Categorical factors are not shifted by centering and do not count.
 * @param {Term['factors']} factors @param {Set<string>} continuous
 * @returns {Array<Term['factors']>} without the intercept
 */
function lowerTerms(factors, continuous) {
  return factors
    .filter((f) => continuous.has(f.id))
    .map((f) => factors.map((x) => (x === f ? { ...x, degree: (x.degree ?? 1) - 1 } : x)).filter((x) => x.degree !== 0))
    .filter((rest) => rest.length > 0);
}

/**
 * The terms that are not in the model although centering would need them: the
 * lower-order terms of its interactions and powers.
 * @param {Term[]} active terms of the model
 * @param {Term[]} all terms of the degree, for the names
 * @param {Array<{ id: string, kind: string }>} predictors
 * @returns {string[]} in the order of `all`
 */
export function missingLowerTerms(active, all, predictors) {
  const continuous = new Set(predictors.filter((p) => p.kind === 'continuous').map((p) => p.id));
  const present = new Set(active.map((t) => keyOf(t.factors)));
  /** @type {Set<string>} */
  const missing = new Set();
  const open = active.map((t) => t.factors);
  while (open.length > 0) {
    for (const rest of lowerTerms(/** @type {Term['factors']} */ (open.pop()), continuous)) {
      const key = keyOf(rest);
      if (present.has(key) || missing.has(key)) continue;
      missing.add(key);
      open.push(rest);
    }
  }
  return all.filter((t) => missing.has(keyOf(t.factors))).map((t) => t.id);
}

/**
 * Continuous columns moved to the middle of their range.
 * @param {Array<{ id: string, kind: string }>} predictors @param {Record<string, any[]>} columns
 * @returns {Record<string, any[]>}
 */
export function centeredColumns(predictors, columns) {
  return Object.fromEntries(predictors.map(({ id, kind }) => {
    if (kind !== 'continuous') return [id, columns[id]];
    const mid = (Math.min(...columns[id]) + Math.max(...columns[id])) / 2;
    return [id, columns[id].map((v) => v - mid)];
  }));
}

/**
 * The split-plot analysis of a model.
 * @param {{ predictors: any[], terms: Term[] }} spec the fitted model
 * @param {Term[]} allTerms terms of the degree
 * @param {{ columns: Record<string, any[]>, y: number[] }} data used rows
 * @param {Array<string|number|null>} wholePlots whole plot of each used row
 * @returns {SplitPlot}
 */
export function splitPlotOf(spec, allTerms, data, wholePlots) {
  const none = { missing: [], centered: false, anova: null, original: null };
  if (wholePlots.some((w) => w === null)) return { ...none, reason: 'missingWholePlot' };
  const plots = /** @type {Array<string|number>} */ (wholePlots);
  const missing = missingLowerTerms(spec.terms, allTerms, spec.predictors);
  if (missing.length > 0) return { ...none, reason: 'hierarchy', missing };

  const run = (/** @type {Record<string, any[]>} */ columns) => {
    const { X, blockMap } = compileModelSpec(spec, { columns });
    return analyzeSplitPlot({ X, y: data.y, blocks: blockMap, wholePlots: plots });
  };
  const anova = run(centeredColumns(spec.predictors, data.columns));
  if (anova.ok === false) return { ...none, reason: anova.reason };
  const original = run(data.columns);
  if (original.ok === false) return { ...none, reason: original.reason };
  const continuous = new Set(spec.predictors.filter((p) => p.kind === 'continuous').map((p) => p.id));
  const centered = spec.terms.some((t) => lowerTerms(t.factors, continuous).length > 0);
  return { reason: null, missing: [], centered, anova, original };
}

/**
 * A polynomial result with the tests of its split-plot analysis. There is no
 * overall F test and no single error variance; without an analysis there are
 * no tests at all, because those of the ordinary fit would be wrong.
 * @param {any} poly result of the ordinary fit @param {SplitPlot} splitPlot
 * @returns {any}
 */
export function withSplitPlot(poly, splitPlot) {
  const { original } = splitPlot;
  return {
    ...poly,
    splitPlot,
    Se: null, Fstat: null, fPVal: null, df: null,
    coefDetails: poly.coefDetails.map((/** @type {any} */ c, /** @type {number} */ i) => {
      const own = original?.coefficients[i];
      if (!own || own.se === null || own.df === null) return { ...c, se: own?.se ?? null, t: null, pval: null, ciLow: null, ciHigh: null };
      const half = tInv((1 + poly.confLevel) / 2, own.df) * own.se;
      return { ...c, se: own.se, t: own.t, pval: own.p, ciLow: c.coeff - half, ciHigh: c.coeff + half };
    }),
    blocks: original
      ? original.terms.map((t) => ({ id: t.id, df: t.df, ss: t.ss, ms: t.ms, fStat: t.f, pValue: t.p }))
      : poly.blocks.map((/** @type {any} */ b) => ({ ...b, fStat: null, pValue: null })),
  };
}
