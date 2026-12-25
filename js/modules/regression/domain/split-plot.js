/**
 * D.Mike — Regression: the split-plot analysis of a polynomial (domain/split-plot.js). Pure.
 *
 * With a whole plot column every term is tested against the error its contrast
 * lives in, in centered units where they matter (`centering.js`). Balanced data
 * keeps the ordinary fit and has exact tests (`engines/split-plot-engine.js`).
 * Unbalanced data is fitted by a mixed model (`engines/split-plot-reml-engine.js`);
 * then coefficients, equation and prediction come from it too.
 *
 * Blocks are a random factor as well. Alone they take the place of the whole
 * plots in the same two engines; together with whole plots there are three
 * errors and always a mixed model (`engines/nested-reml-engine.js`).
 */
import { compileModelSpec, fitFromSpec } from '../../../engines/regression-engine.js';
import { analyzeSplitPlot } from '../../../engines/split-plot-engine.js';
import { analyzeSplitPlotReml } from '../../../engines/split-plot-reml-engine.js';
import { analyzeNestedReml } from '../../../engines/nested-reml-engine.js';
import { tInv } from '../../../engines/math-utils.js';
import { centeredColumns, centeringOf } from './centering.js';

/** @typedef {import('../../../engines/regression-engine.js').Term} Term */

/** @typedef {'missingWholePlot'|'missingBlock'|'singleRunPlots'|'singleRunBlocks'|'tooFewBlocks'|'blocksAreWholePlots'|'singular'|'noSubplotError'|'noErrorDf'|'notEstimable'|'hierarchy'} Reason */

/**
 * The analysis, or why there is none. `anova` and `mixed` name the block variance and error
 * `wholePlot` when there are blocks only.
 * @typedef {object} SplitPlot
 * @property {Reason|null} reason  null with an analysis
 * @property {'only'|'nested'} [blocks]  random blocks, without or with whole plots; missing without blocks
 * @property {string[]} missing  terms the model needs for the ANOVA, only with `hierarchy`
 * @property {import('../../../engines/split-plot-engine.js').SplitPlotResult|null} anova  exact analysis of balanced data, in the units of the coefficient table
 * @property {import('../../../engines/split-plot-reml-engine.js').SplitPlotRemlResult|import('../../../engines/nested-reml-engine.js').NestedRemlResult|null} mixed  mixed model of unbalanced data, and of blocks with whole plots, in the same units
 */

/** What a reason of the engines means when the groups are blocks. @type {Record<string, Reason>} */
const BLOCK_REASONS = Object.freeze({ singleRunPlots: 'singleRunBlocks', noSubplotError: 'noErrorDf' });

/**
 * The split-plot analysis of a model.
 * @param {{ predictors: any[], terms: Term[] }} spec the fitted model
 * @param {Term[]} allTerms terms of the degree
 * @param {{ columns: Record<string, any[]>, y: number[] }} data used rows
 * @param {Array<string|number|null>|null} wholePlots whole plot of each used row, `null` with blocks only
 * @param {Array<string|number|null>|null} [blocks] block of each used row, `null` without blocks
 * @returns {SplitPlot}
 */
export function splitPlotOf(spec, allTerms, data, wholePlots, blocks = null) {
  /** @type {Omit<SplitPlot, 'reason'>} */
  const none = { missing: [], anova: null, mixed: null, ...(blocks ? { blocks: wholePlots ? 'nested' : 'only' } : {}) };
  if (blocks?.some((b) => b === null)) return { ...none, reason: 'missingBlock' };
  if (wholePlots?.some((w) => w === null)) return { ...none, reason: 'missingWholePlot' };
  if (blocks && new Set(blocks).size < 2) return { ...none, reason: 'tooFewBlocks' };
  const groups = /** @type {Array<string|number>} */ (wholePlots ?? blocks);
  const centering = centeringOf(spec, allTerms, data.columns);
  if (centering && centering.missing.length > 0) return { ...none, reason: 'hierarchy', missing: centering.missing };

  const columns = centering ? centeredColumns(spec.predictors, data.columns) : data.columns;
  const { X, blockMap } = compileModelSpec(spec, { columns });
  if (blocks && wholePlots) {
    const nested = analyzeNestedReml({ X, y: data.y, terms: blockMap, blocks: /** @type {Array<string|number>} */ (blocks), wholePlots: groups });
    return nested.ok === false ? { ...none, reason: nested.reason } : { ...none, reason: null, mixed: nested };
  }
  /** @param {Reason} reason @returns {SplitPlot} the engines know one group of runs, here it is a block */
  const failed = (reason) => ({ ...none, reason: (blocks && BLOCK_REASONS[reason]) || reason });
  const input = { X, y: data.y, blocks: blockMap, wholePlots: groups };
  const anova = analyzeSplitPlot(input);
  if (anova.ok !== false) return { ...none, reason: null, anova };
  if (anova.reason !== 'unbalanced') return failed(anova.reason);
  const mixed = analyzeSplitPlotReml(input);
  return mixed.ok === false ? failed(mixed.reason) : { ...none, reason: null, mixed };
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
  const { anova, mixed } = splitPlot;
  const own = anova ?? mixed;
  /** @type {any[]} */
  let blocks = poly.blocks.map((/** @type {any} */ b) => ({ ...b, fStat: null, pValue: null }));
  if (anova) blocks = anova.terms.map((t) => ({ id: t.id, df: t.df, ss: t.ss, ms: t.ms, fStat: t.f, pValue: t.p }));
  if (mixed) blocks = mixed.terms.map((t) => ({ id: t.id, df: t.df, ss: null, ms: null, fStat: t.f, pValue: t.p }));
  return {
    ...poly,
    ...(mixed ? mixedFit(poly, mixed) : {}),
    splitPlot,
    Se: null, Fstat: null, fPVal: null, df: null,
    coefDetails: poly.coefDetails.map((/** @type {any} */ c, /** @type {number} */ i) => {
      const test = own?.coefficients[i];
      const coeff = mixed ? mixed.coefficients[i].coeff : c.coeff;
      if (!test || test.se === null || test.df === null) return { ...c, coeff, se: test?.se ?? null, t: null, pval: null, ciLow: null, ciHigh: null };
      const half = tInv((1 + poly.confLevel) / 2, test.df) * test.se;
      return { ...c, coeff, se: test.se, t: test.t, pval: test.p, ciLow: coeff - half, ciHigh: coeff + half };
    }),
    blocks,
  };
}

/**
 * What a result takes from the mixed model besides the tests: coefficients in
 * original units, equation, prediction, fitted values, residuals and R². What
 * assumes a single error variance is empty.
 * @param {any} poly result of the ordinary fit
 * @param {{ fitted: number[] }} mixed
 * @returns {Record<string, any>}
 */
function mixedFit(poly, mixed) {
  // The fitted values lie in the space of the model: fitting them gives the coefficients in original units.
  const fit = fitFromSpec(poly.spec, { columns: poly.data.columns, y: mixed.fitted }, { confLevel: poly.confLevel });
  const { beta } = fit.ols;
  const residuals = poly.data.y.map((/** @type {number} */ y, /** @type {number} */ i) => y - mixed.fitted[i]);
  const SSE = residuals.reduce((/** @type {number} */ s, /** @type {number} */ e) => s + e * e, 0);
  const predict = (/** @type {number[]} */ xVals) => fit.predict(Object.fromEntries(
    poly.spec.predictors.map((/** @type {any} */ p, /** @type {number} */ i) => [p.id, xVals[i]])));
  return {
    fit, _coefficients: beta, equation: fit.equation,
    yHat: [...mixed.fitted], residuals,
    SSE, SSR: poly.SST - SSE, R2: poly.SST > 0 ? 1 - SSE / poly.SST : 0,
    MSR: null, MSE: null, adjR2: null, R2pred: null, PRESS: null, dw: null, invXtX: null,
    reg: { ...poly.reg, coeffs: [...beta], predict: poly.reg.predict ? predict : null },
  };
}
