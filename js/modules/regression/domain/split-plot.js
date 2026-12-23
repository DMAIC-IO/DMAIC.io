/**
 * D.Mike — Regression: the split-plot analysis of a polynomial (domain/split-plot.js). Pure.
 *
 * With a whole plot column the fit stays the same, only its tests change:
 * every term is tested against the error its contrast lives in
 * (`engines/split-plot-engine.js`), in centered units where they matter
 * (`centering.js`).
 */
import { compileModelSpec } from '../../../engines/regression-engine.js';
import { analyzeSplitPlot } from '../../../engines/split-plot-engine.js';
import { tInv } from '../../../engines/math-utils.js';
import { centeredColumns, centeringOf } from './centering.js';

/** @typedef {import('../../../engines/regression-engine.js').Term} Term */

/**
 * The analysis, or why there is none.
 * @typedef {object} SplitPlot
 * @property {'missingWholePlot'|'singleRunPlots'|'unbalanced'|'singular'|'hierarchy'|null} reason  null with an analysis
 * @property {string[]} missing  terms the model needs for the ANOVA, only with `hierarchy`
 * @property {import('../../../engines/split-plot-engine.js').SplitPlotResult|null} anova  in the units of the coefficient table
 */

/**
 * The split-plot analysis of a model.
 * @param {{ predictors: any[], terms: Term[] }} spec the fitted model
 * @param {Term[]} allTerms terms of the degree
 * @param {{ columns: Record<string, any[]>, y: number[] }} data used rows
 * @param {Array<string|number|null>} wholePlots whole plot of each used row
 * @returns {SplitPlot}
 */
export function splitPlotOf(spec, allTerms, data, wholePlots) {
  const none = { missing: [], anova: null };
  if (wholePlots.some((w) => w === null)) return { ...none, reason: 'missingWholePlot' };
  const plots = /** @type {Array<string|number>} */ (wholePlots);
  const centering = centeringOf(spec, allTerms, data.columns);
  if (centering && centering.missing.length > 0) return { ...none, reason: 'hierarchy', missing: centering.missing };

  const columns = centering ? centeredColumns(spec.predictors, data.columns) : data.columns;
  const { X, blockMap } = compileModelSpec(spec, { columns });
  const anova = analyzeSplitPlot({ X, y: data.y, blocks: blockMap, wholePlots: plots });
  return anova.ok === false ? { ...none, reason: anova.reason } : { reason: null, missing: [], anova };
}

/**
 * A polynomial result with the tests of its split-plot analysis. There is no
 * overall F test and no single error variance; without an analysis there are
 * no tests at all, because those of the ordinary fit would be wrong.
 * @param {any} poly result of the ordinary fit, its coefficients in the units of the analysis
 * @param {SplitPlot} splitPlot
 * @returns {any}
 */
export function withSplitPlot(poly, splitPlot) {
  const { anova } = splitPlot;
  return {
    ...poly,
    splitPlot,
    Se: null, Fstat: null, fPVal: null, df: null,
    coefDetails: poly.coefDetails.map((/** @type {any} */ c, /** @type {number} */ i) => {
      const own = anova?.coefficients[i];
      if (!own || own.se === null || own.df === null) return { ...c, se: own?.se ?? null, t: null, pval: null, ciLow: null, ciHigh: null };
      const half = tInv((1 + poly.confLevel) / 2, own.df) * own.se;
      return { ...c, se: own.se, t: own.t, pval: own.p, ciLow: c.coeff - half, ciHigh: c.coeff + half };
    }),
    blocks: anova
      ? anova.terms.map((t) => ({ id: t.id, df: t.df, ss: t.ss, ms: t.ms, fStat: t.f, pValue: t.p }))
      : poly.blocks.map((/** @type {any} */ b) => ({ ...b, fStat: null, pValue: null })),
  };
}
