/**
 * D.Mike — DoE Planner: Design Evaluation & Analysis (doe-planner-analysis.js)
 *
 * Pure functions for:
 *   - Evaluating a design BEFORE running experiments (evaluation badges)
 *   - Analyzing results AFTER running experiments (analysis section)
 * No DOM, no side effects.
 *
 * Features:
 *   - Alias structure computation
 *   - Variance Inflation Factors (VIF)
 *   - Design efficiency metrics (D, A, G)
 *   - Power analysis
 *   - OLS regression model fitting
 *   - ANOVA table generation
 *   - Effect estimation and significance testing
 *   - Residual diagnostics
 */

import {
  buildModelMatrix,
  fDistQuantile,
  olsRegression, typeIIISS,
  normalOrderStatistics,
  estimableTerms,
} from '../../../engines/regression-engine.js';
import { noncentralFCDF, tInv } from '../../../engines/math-utils.js';
import { lenth } from '../../../engines/lenth-engine.js';
import { defaultActiveTerms, termValue, compareTermIds, parseTermId } from '../../../engines/doe-terms.js';

import { decimalOr } from '../../../core/parse-decimal.js';
import { computeVIF } from '../../../engines/vif-engine.js';
import { errorDegreesOfFreedom, coefficientVariances } from '../../../engines/split-plot-power-engine.js';
import { isBalancedSplitPlot } from '../../../engines/split-plot-engine.js';
import { computeDesignEfficiency } from '../../../engines/design-efficiency-engine.js';
import { GENERATORS } from './tables.js';
import { aliasesOf, definingWords, fractionGenerators } from './designs/fraction.js';

// ─── Alias Structure ────────────────────────────────────────────────

/** Interactions of up to this many factors are listed as aliases by name. */
const LISTED_ALIAS_ORDER = 3;

/**
 * Compute the alias structure for a fractional factorial design.
 * Shows which effects are confounded (aliased) with each other, over the
 * generators and all their products. Listed are the aliases of up to three
 * factors, for a main effect without one its shortest; `longer` counts the
 * others. A two-factor interaction without a listed alias is left out.
 *
 * @param {number} k - Total number of factors
 * @param {number} p - Number of generators
 * @param {string} designType - 'full', 'frac', 'pb', 'ccd'
 * @param {number[][]|null} [ownGenerators] - generators of an existing design; default those of new designs
 * @returns {{ aliases: { term: string, aliasedWith: string[], longer?: number }[], generatorStrings: string[], definingRelation: string[] }}
 */
export function computeAliasStructure(k, p, designType, ownGenerators = null) {
  // Full factorial: no aliases
  if (designType === 'full' || p === 0) {
    return { aliases: [], generatorStrings: [], definingRelation: [] };
  }

  const letters = Array.from({ length: k }, (_, i) => String.fromCharCode(65 + i));
  const base = k - p;
  const key = `${k}-${p}`;
  const gens = ownGenerators ?? GENERATORS[key];

  if (!gens) {
    return { aliases: [], generatorStrings: ['(unknown generators)'], definingRelation: [] };
  }

  // Build generator strings: e.g. "E = ABC" means column E is generated from A*B*C
  const generatorStrings = gens.map((cols, gi) => {
    const genLetter = letters[base + gi];
    const baseCols = cols.map(c => letters[c]).join('');
    return `${genLetter} = ${baseCols}`;
  });

  const words = definingWords(gens, k);
  const named = (/** @type {number[]} */ word) => word.map((f) => letters[f]).join('');
  const definingRelation = words.map(named);

  const mains = letters.map((_, i) => [i]);
  const pairs = mains.flatMap(([i]) => mains.slice(i + 1).map(([j]) => [i, j]));
  const aliases = [...mains, ...pairs].flatMap((term) => {
    const all = aliasesOf(term, words);
    const order = term.length === 1 ? Math.max(LISTED_ALIAS_ORDER, all[0].length) : LISTED_ALIAS_ORDER;
    const listed = all.filter((w) => w.length <= order);
    if (!listed.length) return [];
    const longer = all.length - listed.length;
    return [{ term: named(term), aliasedWith: listed.map(named), ...(longer > 0 ? { longer } : {}) }];
  });

  return { aliases, generatorStrings, definingRelation };
}

// ─── Variance Inflation Factors ─────────────────────────────────────
// Delegated to the shared engine (js/engines/vif-engine.js).
// Re-exported here for backwards compatibility.

export { computeVIF };

// ─── Design Efficiency Metrics ──────────────────────────────────────
// Delegated to the shared engine (js/engines/design-efficiency-engine.js).
// Re-exported here for backwards compatibility.

export { computeDesignEfficiency };

// ─── Power Analysis ─────────────────────────────────────────────────

/**
 * @typedef {object} PowerResult
 * @property {number|null} power - Statistical power (0–1); null when df_error ≤ 0 (saturated model)
 * @property {number} effectSize - Standardized effect size (delta/sigma)
 * @property {number} alpha - Significance level
 * @property {number} n - Number of runs
 * @property {number} dfEffect - Degrees of freedom for the effect
 * @property {number} dfError - Degrees of freedom for error
 */

/**
 * @typedef {object} PowerOptions
 * @property {string[]} [terms] - canonical model terms without the intercept
 * @property {Array<[number, number]>} [excludedInteractions]
 * @property {number} [dfError]
 * @property {number} [variance]
 */

/**
 * Compute the statistical power to detect an effect of a given size.
 *
 * Exact noncentral F (matches Minitab):
 *   λ = (delta/sigma)^2 / 4 / v   (v = variance of the coefficient in units of the error)
 *   In a two-level design with orthogonal columns v = 1/n, so λ = n × (delta/sigma)^2 / 4.
 *   F_crit = F⁻¹(1 − α; 1, df_error)
 *   Power = P(F > F_crit | F ~ F(1, df_error, λ))
 * A saturated model (df_error ≤ 0) has no error term; power is then null.
 *
 * @param {number} n - Number of runs
 * @param {number} k - Number of factors
 * @param {number[]} effectSizes - Array of effect sizes (delta/sigma) to evaluate
 * @param {number} [alpha=0.05] - Significance level
 * @param {Array<[number, number]>|PowerOptions} [excludedOrOpts] - Legacy: 2FI pairs
 *   to omit from the mains + 2FI model. Options form: `{ terms }` — canonical
 *   model terms without the intercept; p = terms.length + 1. `dfError` replaces n − p
 *   where whole plots or blocks take part of it; `variance` is the variance of the
 *   coefficient in units of the error, default 1/n as in a two-level design
 * @returns {PowerResult[]}
 */
export function computePowerAnalysis(n, k, effectSizes = [0.5, 1.0, 1.5, 2.0], alpha = 0.05, excludedOrOpts) {
  // For a main effect in a 2^k design:
  // SS_effect = n × effect^2 / 4
  // df_effect = 1 (for each main effect)
  // df_error = n - p (where p = number of model terms)
  // F = MS_effect / MS_error

  const opts = /** @type {PowerOptions} */ ((excludedOrOpts && !Array.isArray(excludedOrOpts))
    ? excludedOrOpts
    : { excludedInteractions: excludedOrOpts });
  const p = Array.isArray(opts.terms)
    ? opts.terms.length + 1
    : buildModelMatrix(
      Array.from({ length: n }, () => new Array(k).fill(0)),
      { interactions: true, excludedInteractions: opts.excludedInteractions },
    ).termNames.length;
  const dfEffect = 1;
  const dfError = opts.dfError ?? n - p;

  // Saturated model: no residual df, so no F-test and no power.
  const fCrit = dfError > 0 ? fDistQuantile(1 - alpha, dfEffect, dfError) : null;

  return effectSizes.map(es => {
    const lambda = opts.variance === undefined ? n * es * es / 4 : es * es / 4 / opts.variance;
    const power = fCrit === null
      ? null
      : 1 - noncentralFCDF(fCrit, dfEffect, dfError, lambda);

    return {
      power,
      effectSize: es,
      alpha,
      n,
      dfEffect,
      dfError,
    };
  });
}

/**
 * Display values for one power table row.
 * @param {number|null} power - Power (0–1), or null for a saturated model
 * @returns {{ text: string, width: number, rating: string }} Percent label,
 *   bar width in percent, and row class
 */
export function powerDisplay(power) {
  if (power === null) return { text: '—', width: 0, rating: '' };
  const pct = Math.round(power * 100);
  const rating = power >= 0.8 ? 'doe__power-good' : power >= 0.5 ? 'doe__power-ok' : 'doe__power-low';
  return { text: `${pct}%`, width: pct, rating };
}

// ─── Full Evaluation Facade ─────────────────────────────────────────

/**
 * @typedef {object} DesignEvaluation
 * @property {{ aliases: object[], generatorStrings: string[], definingRelation: string[] }} aliasStructure
 * @property {{ term: string, vif: number }[]} vif
 * @property {import('../../../engines/design-efficiency-engine.js').DesignEfficiency} efficiency
 * @property {PowerResult[]} power - for a main effect tested against the error between runs
 * @property {PowerGroup[]} [powerGroups] - all kinds of terms and errors, only if their power differs
 * @property {Array<{ id: string, with: string[] }>} aliasedTerms - Model terms the design cannot estimate
 */

/**
 * Power of the terms that share one error and one precision.
 * @typedef {object} PowerGroup
 * @property {'run'|'wholePlot'} error - what the terms are tested against
 * @property {Array<'main'|'interaction'|'quadratic'>} kinds - kinds of terms with this power
 * @property {string[]} terms - canonical ids
 * @property {number} [varianceRatio] - assumed variance between whole plots over the one between runs; whole plots only
 * @property {boolean} [approximate] - the whole plots are unbalanced and few, see `APPROXIMATE_DF`
 * @property {PowerResult[]} rows - for the least precise term of a kind; the effect is twice the coefficient
 */

/** Effect sizes of the power table, in multiples of the standard deviation between runs. */
const POWER_EFFECTS = Object.freeze([0.5, 1.0, 1.5, 2.0, 3.0]);

/** Kinds of terms in the order of the power table, with the tag of `parseTermId`. */
const POWER_KINDS = Object.freeze(/** @type {const} */ ([['main', 'main'], ['interaction', 'ix'], ['quadratic', 'quad']]));

/** Relative difference below which two variances or powers count as equal. */
const SAME = 1e-9;

/**
 * Up to this many degrees of freedom between whole plots the power of an unbalanced design is approximate only. The
 * mixed model then tests with a level that is not 5 %, mostly below it, and no formula gives its power. Simulated with
 * the analysis of the Regression at variance ratio 0.25: up to 27 points lower with 2 to 5 degrees of freedom, up to
 * 12 with 6, at most 6 from 7 on. Balanced designs are exact.
 */
const APPROXIMATE_DF = 6;

/**
 * Power per error and kind of terms, from the model matrix the design really has. Runs in the middle carry nothing
 * for a main effect, so the number of runs alone would promise too much. Terms that are constant within every whole
 * plot are tested against the whole plot error. Kinds with equal power share a group.
 * @param {number[][]} codedMatrix
 * @param {string[]} terms - estimable canonical terms
 * @param {number} alpha
 * @param {{ wholePlotIds?: number[]|null, blockIds?: number[]|null, varianceRatio?: number }} runs
 * @returns {PowerGroup[]} whole plots first; empty for a singular model
 */
function powerGroups(codedMatrix, terms, alpha, { wholePlotIds = null, blockIds = null, varianceRatio = 1 }) {
  const n = codedMatrix.length;
  const X = codedMatrix.map((row) => [1, ...terms.map((id) => termValue(id, row))]);
  const df = errorDegreesOfFreedom(X, { wholePlots: wholePlotIds, blocks: blockIds });
  const variances = coefficientVariances(X, wholePlotIds, varianceRatio, blockIds);
  if (!variances) return [];
  /** @type {Map<number, number>} */
  const first = new Map();
  wholePlotIds?.forEach((w, i) => { if (!first.has(w)) first.set(w, i); });
  const between = terms.map((_, j) => wholePlotIds !== null
    && X.every((row, i) => row[j + 1] === X[/** @type {number} */ (first.get(wholePlotIds[i]))][j + 1]));

  const plotDf = df.wholePlot ?? 0;
  const withBlocks = () => X.map((row, i) => [...row, ...[...new Set(blockIds)].map((b) => (blockIds?.[i] === b ? 1 : 0))]);
  const approximate = wholePlotIds !== null && plotDf > 0 && plotDf <= APPROXIMATE_DF && !isBalancedSplitPlot(withBlocks(), wholePlotIds);

  /** @type {PowerGroup[]} */
  const groups = [];
  for (const error of /** @type {const} */ (['wholePlot', 'run'])) {
    const dfError = error === 'run' ? df.within : df.wholePlot ?? 0;
    for (const [kind, tag] of POWER_KINDS) {
      const own = terms.flatMap((id, j) => (between[j] === (error === 'wholePlot') && parseTermId(id)?.kind === tag ? [j] : []));
      if (!own.length) continue;
      const variance = Math.max(...own.map((j) => variances[j + 1]));
      // Two orthogonal levels: the closed form n·δ²/4, free of the rounding of the inverse.
      const exact = Math.abs(variance * n - 1) < SAME ? {} : { variance };
      const rows = computePowerAnalysis(n, codedMatrix[0].length, [...POWER_EFFECTS], alpha, { terms, dfError, ...exact });
      const ids = own.map((j) => terms[j]);
      const same = groups.find((g) => g.error === error && g.rows.every((r, i) => Math.abs((r.power ?? 0) - (rows[i].power ?? 0)) < SAME));
      if (same) {
        same.kinds.push(kind);
        same.terms.push(...ids);
      } else groups.push({ error, kinds: [kind], terms: ids, ...(error === 'wholePlot' ? { varianceRatio, ...(approximate ? { approximate } : {}) } : {}), rows });
    }
  }
  return groups;
}

/** Two-sided significance level of the EVOP error limit, per effect. */
const EVOP_ALPHA = 0.05;

/** Block ids of the levels of phases and of blocks in `estimableModel`. */
const PHASES = 'Phases';
const BLOCKS = 'Blocks';

/**
 * Splits model terms into those the design can estimate and those aliased
 * with earlier ones, in hierarchical order (mains, quadratics, interactions).
 *
 * @param {number[][]} codedMatrix - n×k coded design matrix
 * @param {string[]} [terms] - Canonical term ids; default mains + all 2FI
 * @param {number[][]} [phaseColumns] - indicator columns of the phases after the first; checked before the terms
 * @param {number[][]} [blockColumns] - columns of the blocks within the phases; checked after the phases
 * @returns {{ terms: string[], aliased: Array<{ id: string, with: string[] }> }}
 */
function estimableModel(codedMatrix, terms, phaseColumns = [], blockColumns = []) {
  const requested = [...(terms?.length ? terms : defaultActiveTerms(codedMatrix[0].length))].sort(compareTermIds);
  const blocks = [
    { id: 'Intercept', columns: [codedMatrix.map(() => 1)] },
    ...(phaseColumns.length ? [{ id: PHASES, columns: phaseColumns }] : []),
    ...(blockColumns.length ? [{ id: BLOCKS, columns: blockColumns }] : []),
    ...requested.map(id => ({ id, columns: [codedMatrix.map(row => termValue(id, row))] })),
  ];
  const { kept, aliased } = estimableTerms(blocks, codedMatrix.length);
  return { terms: kept.filter(id => id !== 'Intercept' && id !== PHASES && id !== BLOCKS), aliased };
}

/**
 * Run the complete design evaluation.
 *
 * @param {number[][]} codedMatrix - Coded design matrix
 * @param {number} k - Number of factors
 * @param {number} p - Number of generators (for alias computation)
 * @param {string} designType - 'full', 'frac', 'pb', 'ccd'
 * @param {number} [alpha=0.05] - Significance level for power analysis
 * @param {object} [opts]
 * @param {string[]} [opts.terms] - Canonical model terms (designModelTerms);
 *   default mains + all 2FI. Only the estimable subset (estimableTerms) enters
 *   VIF / efficiency / power; the rest is reported as `aliasedTerms`.
 * @param {number[]|null} [opts.wholePlotIds] - whole plot of each run; the power then has two errors
 * @param {number[]|null} [opts.blockIds] - block of each run; blocks cost degrees of freedom
 * @param {number} [opts.varianceRatio] - assumed variance between whole plots over the one between runs, default 1
 * @returns {DesignEvaluation}
 */
export function evaluateDesign(codedMatrix, k, p, designType, alpha = 0.05, opts = {}) {
  const { terms, aliased } = estimableModel(codedMatrix, opts.terms);

  const aliasStructure = computeAliasStructure(k, p, designType, designType === 'frac' ? fractionGenerators(codedMatrix, p) : null);
  const vif = computeVIF(codedMatrix, { terms });
  const efficiency = computeDesignEfficiency(codedMatrix, { terms });
  const groups = powerGroups(codedMatrix, terms, alpha, opts);

  return {
    aliasStructure,
    vif,
    efficiency,
    power: groups.find((g) => g.error === 'run')?.rows ?? [],
    ...(groups.length > 1 ? { powerGroups: groups } : {}),
    aliasedTerms: aliased,
  };
}

// ═══════════════════════════════════════════════════════════════════════
// Post-Experiment Analysis
// ═══════════════════════════════════════════════════════════════════════

// ─── ANOVA Table ──────────────────────────────────────────────────────

/**
 * @typedef {object} ANOVARow
 * @property {string} term - Term name (e.g. 'A', 'B', 'A×B')
 * @property {number} SS - Sum of squares
 * @property {number} df - Degrees of freedom
 * @property {number} MS - Mean square
 * @property {number} F - F-statistic
 * @property {number} p - p-value
 * @property {boolean} significant - p < alpha
 */

/**
 * @typedef {object} CoefficientRow
 * @property {string} id - Canonical term id ('Intercept', 'M0', 'Q0', 'I0_1')
 * @property {string} term - Term name
 * @property {number} coefficient - Regression coefficient (half-effect for coded ±1)
 * @property {number} effect - Full effect (2 × coefficient for main effects)
 * @property {number} se - Standard error
 * @property {number} t - t-statistic
 * @property {number} p - p-value
 * @property {boolean} significant - p < alpha
 */

/**
 * @typedef {object} AnalysisResult
 * @property {ANOVARow[]} anova - ANOVA table rows (one per term, excluding intercept)
 * @property {{ SS: number, df: number, MS: number }} anovaError - Error (residual) row
 * @property {{ SS: number, df: number }} anovaTotal - Total row
 * @property {CoefficientRow[]} coefficients - Coefficient table (including intercept)
 * @property {number} rSquared - R²
 * @property {number} rSquaredAdj - Adjusted R²
 * @property {number} sigma - Root MSE
 * @property {number} fStatistic - Overall F
 * @property {number} fPValue - Overall F p-value
 * @property {number[]} predicted - Fitted values
 * @property {number[]} residuals - Residuals
 * @property {number[]} stdResiduals - Standardized residuals
 * @property {string[]} termNames - Term names (including intercept)
 * @property {Array<{ term: string, with: string[] }>} aliasedTerms - Terms left out because the
 *   design points cannot separate them from the terms in `with`
 * @property {string[]} saturatedTerms - Estimable terms left out to keep one error degree of freedom
 */

/**
 * Display name of a canonical term id ('A', 'A²', 'A×B').
 * @param {string} id
 * @param {string[]} [factorNames] - default: A, B, C, ...
 * @returns {string}
 */
function termName(id, factorNames) {
  const t = parseTermId(id);
  if (!t) return id;
  const parts = t.factors.map(f => factorNames?.[f] || String.fromCharCode(65 + f));
  return t.kind === 'quad' ? `${parts[0]}²` : parts.join('×');
}

/**
 * Fit a regression model and produce the full analysis for a DoE.
 *
 * Aliased terms are left out by rank. A model that would leave no degree of
 * freedom for the error loses its last terms in hierarchical order until one
 * is left — the same rule as the hand-over to the Regression. Both are
 * reported, never dropped silently.
 *
 * @param {number[][]} codedMatrix - n×k coded design matrix
 * @param {number[]} y - Response values (length n)
 * @param {string[]} [factorNames] - Factor names (default: A, B, C, ...)
 * @param {number} [alpha=0.05] - Significance level
 * @param {object} [opts]
 * @param {string[]} [opts.terms] - Canonical model terms (designModelTerms);
 *   default mains + all 2FI
 * @returns {AnalysisResult|null} null if no term can be tested
 */
export function analyzeResponse(codedMatrix, y, factorNames, alpha = 0.05, opts = {}) {
  const n = codedMatrix.length;
  const { terms: estimable, aliased } = estimableModel(codedMatrix, opts.terms);
  const terms = estimable.slice(0, Math.max(0, n - 2)); // intercept + terms + 1 error df ≤ n
  if (terms.length === 0) return null;

  // Fit OLS
  const ols = olsRegression(buildModelMatrix(codedMatrix, { terms }).X, y);
  if (!ols) return null;

  // Type III SS for ANOVA
  const t3 = typeIIISS(ols);

  const ids = ['Intercept', ...terms];
  const termNames = ids.map(id => termName(id, factorNames));

  // ANOVA rows (skip intercept)
  const anova = [];
  for (let j = 0; j < t3.termSS.length; j++) {
    anova.push({
      term: termNames[j + 1],
      SS: t3.termSS[j],
      df: t3.termDF[j],
      MS: t3.termMS[j],
      F: t3.termF[j],
      p: t3.termP[j],
      significant: t3.termP[j] < alpha,
    });
  }

  const anovaError = {
    SS: ols.SSE,
    df: ols.dfError,
    MS: ols.MSE,
  };

  const anovaTotal = {
    SS: ols.SST,
    df: n - 1,
  };

  // Coefficient table
  const coefficients = ids.map((id, j) => {
    const isIntercept = j === 0;
    const coeff = ols.beta[j];
    // For coded ±1 designs, effect = 2 × coefficient (except intercept)
    const effect = isIntercept ? coeff : 2 * coeff;
    return {
      id,
      term: termNames[j],
      coefficient: coeff,
      effect,
      se: ols.seBeta[j],
      t: ols.tValues[j],
      p: ols.pValues[j],
      significant: !isIntercept && ols.pValues[j] < alpha,
    };
  });

  // Standardized residuals
  const stdResiduals = ols.residuals.map(r =>
    ols.sigma > 0 ? r / ols.sigma : 0
  );

  return {
    anova,
    anovaError,
    anovaTotal,
    coefficients,
    rSquared: ols.rSquared,
    rSquaredAdj: ols.rSquaredAdj,
    sigma: ols.sigma,
    fStatistic: ols.fStatistic,
    fPValue: ols.fPValue,
    predicted: ols.predicted,
    residuals: ols.residuals,
    stdResiduals,
    termNames,
    aliasedTerms: aliased.map(a => ({
      term: termName(a.id, factorNames),
      with: a.with.map(id => termName(id, factorNames)),
    })),
    saturatedTerms: estimable.slice(terms.length).map(id => termName(id, factorNames)),
  };
}

// ─── Normal Order Statistics ──────────────────────────────────────────
// Re-exported from regression-engine via import above.
export { normalOrderStatistics };

// ─── EVOP Cumulative Effect Tracking ─────────────────────────────

/**
 * @typedef {object} EVOPCycleData
 * @property {number} cycleNumber - 1-based cycle number
 * @property {number[][]} codedMatrix - Coded design matrix for this cycle
 * @property {number[]} y - Response values for this cycle
 * @property {string[]} factorNames - Factor names
 * @property {string[]} [terms] - Canonical model terms of the cycle's design (modelTerms);
 *   default mains + all 2FI
 * @property {number[]} [blocks] - Block of each run, for a phase in blocks
 * @property {string} [setting] - Factors and levels of the cycle (evopSetting); cycles without one count as run at the same levels
 */

/**
 * @typedef {object} EVOPEffectEntry
 * @property {string} term - Effect name (e.g. 'A', 'B', 'A×B')
 * @property {number} cumulativeEffect - Running cumulative effect estimate
 * @property {number|null} errorLimit - t quantile (two-sided 5 %) times the standard error of the effect; null without a residual degree of freedom
 * @property {boolean|null} significant - Whether |effect| > errorLimit; null without an error limit
 */

/**
 * @typedef {object} EVOPResult
 * @property {EVOPEffectEntry[]} effects - Cumulative effects of the estimable main effects and interactions
 * @property {Array<{ term: string, with: string[], withPhases: boolean, withBlocks?: true }>} aliasedTerms - Terms
 *   left out because the pooled runs cannot separate them from the terms in `with` or from the differences between
 *   the phases or, within them, between the blocks
 * @property {number} residualDf - Degrees of freedom left for the error; 0 gives no error limit and no verdict
 * @property {number} cycleMean - Overall mean of all cycles
 * @property {number} cycleCount - Number of cycles processed
 * @property {number} totalRuns - Total number of runs across all cycles
 * @property {string} overallRecommendation - 'repeat' | 'recenter' | 'stop'
 * @property {string} bestPointDescription - Description of the best operating point; empty without one
 * @property {number[]} bestPointCoded - Coded coordinates of the best point at the levels of the setting asked for; [] without one
 */

/**
 * The factors and levels a phase was run at, as a comparable key. Coded points of two phases
 * mean the same settings only if their keys are equal.
 * @param {Array<{ name?: string, levels?: Array<string|number> }>} factors
 * @returns {string}
 */
export function evopSetting(factors) {
  return JSON.stringify(factors.map(f => [f.name ?? '', (f.levels ?? []).map(l => decimalOr(l, String(l)))]));
}

/**
 * Columns of the blocks within their phases: one for every block of a phase but its first, 1 in the block and
 * centered over the phase. Centered, they say nothing about the level of the phase.
 * @param {number[]} phaseOf - phase of each run
 * @param {Array<number|undefined>} blockOf - block of each run within its phase; undefined without blocks
 * @returns {number[][]}
 */
function blockColumnsOf(phaseOf, blockOf) {
  return [...new Set(phaseOf)].flatMap(phase => {
    const inPhase = phaseOf.map(p => p === phase);
    const size = inPhase.filter(Boolean).length;
    return [...new Set(blockOf.filter((_b, i) => inPhase[i]))].slice(1).map(block => {
      const share = blockOf.filter((b, i) => inPhase[i] && b === block).length / size;
      return blockOf.map((b, i) => (inPhase[i] ? (b === block ? 1 : 0) - share : 0));
    });
  });
}

/**
 * Compute cumulative EVOP effect table from multiple cycles.
 * All cycles pooled. The error limit is the t quantile (two-sided 5 %, residual degrees of
 * freedom) times the standard error of the effect. Effects and error come from one
 * least-squares fit with an intercept per phase, in a phase in blocks per block, and the terms the pooled runs
 * can separate, by the same rank rule as `analyzeResponse`: a level shift between
 * the phases or blocks enters neither. Aliased terms are reported, never dropped silently.
 *
 * The best operating point is the highest run among the phases at one setting, the lowest one with
 * the goal `min`, after the level of its phase and block is taken out. Phases at other levels do not compete: their coded points mean
 * other settings.
 *
 * @param {EVOPCycleData[]} cycles - Array of completed cycles
 * @param {string} [setting] - Setting of the best point (evopSetting); by default that of the last phase with a value
 * @param {'max'|'min'} [goal] - Whether the response should be large or small; only the best point depends on it
 * @returns {EVOPResult}
 */
export function computeEVOPEffects(cycles, setting, goal = 'max') {
  if (!cycles || cycles.length === 0) {
    return { effects: [], aliasedTerms: [], residualDf: 0, cycleMean: 0, cycleCount: 0, totalRuns: 0,
             overallRecommendation: 'repeat', bestPointDescription: '', bestPointCoded: [] };
  }

  const allY = [];
  const allCoded = [];
  /** @type {number[]} index of the phase of each run */
  const phaseOf = [];
  /** @type {Array<number|undefined>} block of each run within its phase */
  const blockOf = [];
  for (const [phase, cycle] of cycles.entries()) {
    for (let i = 0; i < cycle.y.length; i++) {
      if (cycle.y[i] != null && !isNaN(cycle.y[i])) {
        allY.push(cycle.y[i]);
        allCoded.push(cycle.codedMatrix[i]);
        phaseOf.push(phase);
        blockOf.push(cycle.blocks?.[i]);
      }
    }
  }

  const n = allY.length;
  if (n === 0) {
    return { effects: [], aliasedTerms: [], residualDf: 0, cycleMean: 0, cycleCount: cycles.length, totalRuns: 0,
             overallRecommendation: 'repeat', bestPointDescription: '', bestPointCoded: [] };
  }

  const cycleMean = allY.reduce((s, v) => s + v, 0) / n;
  const factorNames = cycles[0].factorNames;
  const k = allCoded[0].length;
  // A phase with fewer factors counts as run at the center of the others.
  const runs = allCoded.map(row => Array.from({ length: k }, (_, i) => row[i] ?? 0));

  // One least-squares fit with an intercept per phase and block and the terms that the pooled runs
  // can separate from these and from each other, main effects first.
  const requested = [...new Set(cycles.flatMap(c => c.terms ?? defaultActiveTerms(k)))]
    .filter(id => parseTermId(id)?.factors.every(f => f < k));
  const phases = [...new Set(phaseOf)].slice(1);
  const phaseColumns = phases.map(p => phaseOf.map(q => (q === p ? 1 : 0)));
  const blockColumns = blockColumnsOf(phaseOf, blockOf);
  const { terms, aliased } = estimableModel(runs, requested, phaseColumns, blockColumns);
  const levels = [...phaseColumns, ...blockColumns];
  const first = 1 + levels.length;
  const residualDf = n - first - terms.length;
  const X = buildModelMatrix(runs, { terms }).X.map((row, i) => [row[0], ...levels.map(c => c[i]), ...row.slice(1)]);
  const ols = terms.length > 0 ? olsRegression(X, allY) : null;
  const sigma = ols && residualDf > 0 ? Math.sqrt(ols.SSE / residualDf) : null;
  const tQuantile = residualDf > 0 ? tInv(1 - EVOP_ALPHA / 2, residualDf) : 0;
  // Below this an effect is rounding noise of the fit.
  const noise = 1e-12 * allY.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  const listed = (/** @type {string} */ id) => parseTermId(id)?.kind !== 'quad';

  const effects = [];
  terms.forEach((id, j) => {
    if (!ols || !listed(id)) return;
    const effect = 2 * ols.beta[first + j];
    // The standard error of the effect is twice that of its coefficient.
    const errorLimit = sigma === null ? null : tQuantile * 2 * sigma * Math.sqrt(ols.XtXinv[first + j][first + j]);
    effects.push({
      term: termName(id, factorNames),
      cumulativeEffect: effect,
      errorLimit,
      significant: errorLimit === null ? null : Math.abs(effect) > Math.max(errorLimit, noise),
    });
  });
  const aliasedTerms = aliased.filter(a => listed(a.id)).map(a => {
    const [withPhases, withBlocks] = [a.with.includes(PHASES), a.with.includes(BLOCKS)];
    return {
      term: termName(a.id, factorNames),
      with: a.with.filter(id => id !== PHASES && id !== BLOCKS && !(id === 'Intercept' && (withPhases || withBlocks))).map(id => termName(id, factorNames)),
      withPhases,
      ...(withBlocks ? { withBlocks } : {}),
    };
  });

  // Best operating point. The first of equal runs wins, rounding noise does not decide.
  const wanted = setting ?? cycles[phaseOf[n - 1]].setting;
  const candidates = allY.map((_v, i) => i).filter(i => cycles[phaseOf[i]].setting === wanted);
  /** @type {(run: number) => number} level of the phase and block of a run relative to the first phase */
  const levelOf = run => (ols ? levels.reduce((sum, c, j) => sum + c[run] * ols.beta[1 + j], 0) : 0);
  // Without any term the runs of several phases or blocks cannot be told from the levels of these.
  const comparable = ols !== null || new Set(candidates.map(i => `${phaseOf[i]}|${blockOf[i] ?? ''}`)).size === 1;
  let bestIdx = -1;
  let bestVal = -Infinity;
  const sign = goal === 'min' ? -1 : 1;
  for (const i of comparable ? candidates : []) {
    const value = sign * (allY[i] - levelOf(i));
    if (value > bestVal + noise) { bestVal = value; bestIdx = i; }
  }
  const bestPointCoded = bestIdx < 0 ? [] : [...allCoded[bestIdx]];
  const bestParts = bestPointCoded.map((v, fi) => {
    const name = factorNames[fi] || String.fromCharCode(65 + fi);
    return `${name}=${v > 0 ? '+' : v < 0 ? '\u2212' : '0'}`;
  });

  // Overall recommendation
  // Without an error limit nothing speaks for moving or stopping: repeating gives one.
  const anySignificant = effects.some(e => e.significant);
  let overallRecommendation = 'repeat';
  if (anySignificant) {
    overallRecommendation = 'recenter';
  } else if (cycles.length >= 3 && residualDf > 0) {
    overallRecommendation = 'stop';
  }

  return {
    effects,
    aliasedTerms,
    residualDf,
    cycleMean,
    cycleCount: cycles.length,
    totalRuns: n,
    overallRecommendation,
    bestPointDescription: bestParts.join(', '),
    bestPointCoded,
  };
}

/**
 * Compute re-centered factor levels for the next EVOP cycle.
 * The best point becomes the new center; step sizes remain the same.
 *
 * @param {object[]} currentFactors - Factor definitions [{name, unit, levels}]
 * @param {number[]} bestPointCoded - Coded coordinates of the best point
 * @returns {object[]} New factor definitions with re-centered levels
 */
export function recenteredFactors(currentFactors, bestPointCoded) {
  return currentFactors.map((f, fi) => {
    const lo = decimalOr(f.levels[0], -1);
    const hi = decimalOr(f.levels[f.levels.length - 1], 1);
    const halfRange = (hi - lo) / 2;
    const oldCenter = (lo + hi) / 2;
    const coded = bestPointCoded[fi] ?? 0;
    const newCenter = oldCenter + coded * halfRange;
    const newLo = newCenter - halfRange;
    const newHi = newCenter + halfRange;

    const newLevels = [...f.levels];
    newLevels[0] = String(Number(newLo.toFixed(4)));
    newLevels[newLevels.length - 1] = String(Number(newHi.toFixed(4)));
    for (let i = 1; i < newLevels.length - 1; i++) {
      const frac = i / (newLevels.length - 1);
      newLevels[i] = String(Number((newLo + frac * (newHi - newLo)).toFixed(4)));
    }

    return { ...f, levels: newLevels };
  });
}

// ─── Dispersion Analysis (Dual Response) ────────────────────────────

/** Effects on ln(s²) up to this size are rounding: every point has the same variance. */
const NO_EFFECT = 1e-9;
/** Largest scalar product per point of two columns that count as orthogonal. */
const ORTHOGONAL = 1e-9;

/**
 * Fewest effects with which Lenth's method judges the whole model of ln(s²). With fewer its limit is so wide
 * that the t-test with one error degree of freedom finds more.
 */
const LENTH_MODEL_EFFECTS = 7;

/**
 * The verdict by Lenth's method on a dispersion model without error degrees of freedom.
 * @typedef {object} LenthVerdict
 * @property {'lenthDesign'|'noNoise'|null} reason  why there is no limit: the method does not hold for these points, or
 *   the effects show no noise
 * @property {number|null} limit  margin of error; an effect beyond it counts as real
 * @property {number|null} pse  pseudo standard error
 * @property {number|null} df  a third of the number of effects
 * @property {Array<{ id: string, term: string, effect: number, significant: boolean }>} effects  the terms judged: all from
 *   seven effects on, with fewer only the one without a p-value
 */

/**
 * The full model of ln(s²), judged by Lenth's method: same shape as an AnalysisResult, null where only an error
 * estimate would give a number.
 * @typedef {object} LenthModel
 * @property {Array<{ term: string, SS: number, df: number, MS: number, F: null, p: null, significant: boolean }>} anova
 * @property {{ SS: number, df: number, MS: null }} anovaError
 * @property {{ SS: number, df: number }} anovaTotal
 * @property {Array<{ id: string, term: string, coefficient: number, effect: number, se: null, t: null, p: null, significant: boolean }>} coefficients
 * @property {null} rSquared
 * @property {null} rSquaredAdj
 * @property {null} sigma
 * @property {null} fStatistic
 * @property {null} fPValue
 * @property {number[]} predicted
 * @property {number[]} residuals
 * @property {null} stdResiduals
 * @property {string[]} termNames
 * @property {Array<{ term: string, with: string[] }>} aliasedTerms
 * @property {string[]} saturatedTerms
 */

/**
 * All effects of the full model of ln(s²) with Lenth's limit. Valid only for points at the corners (±1) with
 * orthogonal columns and equal numbers of replicates: then all effects have the same variance.
 * @param {Array<{ coded: number[], n: number, variance: number }>} points - design points with a variance above 0
 * @param {string[]} factorNames
 * @param {number} alpha
 * @param {string[]} [requested] - model terms, see analyzeResponse
 * @returns {LenthVerdict}
 */
function lenthVerdictOf(points, factorNames, alpha, requested) {
  /** @param {LenthVerdict['reason']} reason @returns {LenthVerdict} */
  const without = (reason) => ({ reason, limit: null, pse: null, df: null, effects: [] });
  const matrix = points.map(p => p.coded);
  const { terms } = estimableModel(matrix, requested);
  const { X } = buildModelMatrix(matrix, { terms });
  const orthogonal = X[0].every((_a, i) => X[0].every((_b, j) => j <= i
    || Math.abs(X.reduce((s, row) => s + row[i] * row[j], 0)) <= ORTHOGONAL * X.length));
  if (!orthogonal || !X.every(row => row.every(v => Math.abs(v) === 1)) || points.some(p => p.n !== points[0].n)) {
    return without('lenthDesign');
  }
  // Orthogonal columns at ±1: the least-squares effect is the contrast, high minus low.
  const effects = terms.map((id, j) => ({
    id, effect: (2 / X.length) * X.reduce((s, row, i) => s + row[j + 1] * Math.log(points[i].variance), 0),
  }));
  const l = effects.some(e => Math.abs(e.effect) > NO_EFFECT) ? lenth(effects.map(e => e.effect), alpha) : null;
  if (!l) return without('noNoise');
  return {
    reason: null, limit: l.me, pse: l.pse, df: l.df,
    effects: effects.map(e => ({ id: e.id, term: termName(e.id, factorNames), effect: e.effect, significant: Math.abs(e.effect) > l.me })),
  };
}

/**
 * The full model from its judged effects. It meets every point, so error, R² and p-values do not exist.
 * @param {LenthVerdict} verdict - with all effects
 * @param {number[]} y - ln(s²) per point
 * @param {Array<{ term: string, with: string[] }>} aliasedTerms
 * @returns {LenthModel}
 */
function lenthModelOf(verdict, y, aliasedTerms) {
  const n = y.length;
  const mean = y.reduce((s, v) => s + v, 0) / n;
  const untested = /** @type {const} */ ({ se: null, t: null, p: null });
  return {
    anova: verdict.effects.map(({ term, effect, significant }) => {
      const SS = n * (effect / 2) ** 2;
      return { term, SS, df: 1, MS: SS, F: null, p: null, significant };
    }),
    anovaError: { SS: 0, df: 0, MS: null },
    anovaTotal: { SS: y.reduce((s, v) => s + (v - mean) ** 2, 0), df: n - 1 },
    coefficients: [
      { id: 'Intercept', term: 'Intercept', coefficient: mean, effect: mean, ...untested, significant: false },
      ...verdict.effects.map(({ id, term, effect, significant }) => ({ id, term, coefficient: effect / 2, effect, ...untested, significant })),
    ],
    rSquared: null, rSquaredAdj: null, sigma: null, fStatistic: null, fPValue: null,
    predicted: [...y], residuals: y.map(() => 0), stdResiduals: null,
    termNames: ['Intercept', ...verdict.effects.map(e => e.term)],
    aliasedTerms, saturatedTerms: [],
  };
}

/**
 * Dispersion DoE: groups replicated runs by design point, computes
 * mean (ȳ) and ln(s²) per group, then fits an OLS model on each.
 *
 * Identifies factor settings that minimize variability independently
 * of the mean — the dual-response approach (Vining & Myers 1990,
 * Bartlett & Kendall 1946 for log-variance).
 *
 * Requires at least 2 replicates per design point. When the terms use up all points, the model of ln(s²)
 * has no error of its own: from seven effects on it is judged as a whole by Lenth's method. With fewer
 * effects, or where the method does not hold, the last term serves as the error of a t-test; that term
 * itself is judged by Lenth's method if possible.
 *
 * @param {object} design - Design with codedMatrix and stdOrder
 * @param {number[]} y - Response values aligned with codedMatrix rows
 * @param {string[]} factorNames
 * @param {number} [alpha=0.05]
 * @param {{ terms?: string[] }} [opts] - Model terms, see analyzeResponse
 * @returns {{
 *   ok: true,
 *   groups: { point: number, n: number, mean: number, sd: number, variance: number, lnVariance: number|null }[],
 *   meanModel: ReturnType<typeof analyzeResponse>|null,
 *   dispersionModel: AnalysisResult|LenthModel|null,
 *   lenth: LenthVerdict|null,
 *   minReplicates: number,
 *   maxReplicates: number,
 *   zeroVarPoints: number,
 *   significantDispersion: { term: string, coefficient: number, effect: number, p: number|null, kind: 'main'|'quad'|'ix', prefer: 'low'|'high'|'mid' }[]
 * } | { ok: false, reason: 'no-replicates'|'invalid-input'|'insufficient-data', details?: object }}
 */
export function computeDispersionAnalysis(design, y, factorNames, alpha = 0.05, opts = {}) {
  if (!design || !Array.isArray(y) || y.length === 0) {
    return { ok: false, reason: 'invalid-input' };
  }
  const { codedMatrix, stdOrder } = design;
  if (!Array.isArray(codedMatrix) || !Array.isArray(stdOrder)) {
    return { ok: false, reason: 'invalid-input' };
  }
  if (codedMatrix.length !== stdOrder.length || codedMatrix.length !== y.length) {
    return { ok: false, reason: 'invalid-input' };
  }

  // Group by std order — replicates of the same design point share a stdOrder
  /** @type {Map<number, { coded: number[], y: number[] }>} */
  const groups = new Map();
  for (let i = 0; i < y.length; i++) {
    const v = y[i];
    if (v == null || typeof v !== 'number' || !isFinite(v)) continue;
    const key = stdOrder[i];
    if (!groups.has(key)) groups.set(key, { coded: codedMatrix[i], y: [] });
    groups.get(key).y.push(v);
  }

  if (groups.size < 2) {
    return { ok: false, reason: 'insufficient-data' };
  }

  // Per-group statistics
  const allGroups = [];
  let minN = Infinity;
  let maxN = 0;
  for (const [point, g] of groups) {
    const n = g.y.length;
    if (n < minN) minN = n;
    if (n > maxN) maxN = n;
    if (n < 2) {
      return {
        ok: false,
        reason: 'no-replicates',
        details: { point, n },
      };
    }
    const mean = g.y.reduce((s, v) => s + v, 0) / n;
    const variance = g.y.reduce((s, v) => s + (v - mean) ** 2, 0) / (n - 1);
    allGroups.push({
      point,
      n,
      mean,
      variance,
      sd: Math.sqrt(variance),
      coded: g.coded,
    });
  }

  allGroups.sort((a, b) => a.point - b.point);

  // Fit mean model on all unique design points
  const meanMatrix = allGroups.map(g => g.coded);
  const meanY = allGroups.map(g => g.mean);
  const meanModel = analyzeResponse(meanMatrix, meanY, factorNames, alpha, opts);

  // Fit dispersion model only on points with non-zero variance
  const usable = allGroups.filter(g => g.variance > 0);
  /** @type {AnalysisResult|LenthModel|null} */
  let dispersionModel = null;
  /** @type {LenthVerdict|null} */
  let lenthVerdict = null;
  if (usable.length >= 2) {
    const dispMatrix = usable.map(g => g.coded);
    const dispY = usable.map(g => Math.log(g.variance));
    const tested = analyzeResponse(dispMatrix, dispY, factorNames, alpha, opts);
    dispersionModel = tested;
    if (tested && tested.saturatedTerms.length > 0) {
      lenthVerdict = lenthVerdictOf(usable, factorNames, alpha, opts.terms);
      if (lenthVerdict.effects.length >= LENTH_MODEL_EFFECTS) {
        dispersionModel = lenthModelOf(lenthVerdict, dispY, tested.aliasedTerms);
      } else {
        const withP = new Set(tested.coefficients.map(c => c.id));
        lenthVerdict.effects = lenthVerdict.effects.filter(e => !withP.has(e.id));
      }
    }
  }

  // Identify significant dispersion drivers and the preferred level
  const significantDispersion = [];
  if (dispersionModel?.coefficients) {
    const inModel = new Set(dispersionModel.coefficients.map(c => c.id));
    const judged = (lenthVerdict?.effects ?? []).filter(e => !inModel.has(e.id)).map(e => ({ ...e, coefficient: e.effect / 2, p: null }));
    for (const c of [...dispersionModel.coefficients, ...judged]) {
      const kind = parseTermId(c.id)?.kind;
      if (!c.significant || !kind) continue;
      // Negative coefficient on ln(s²) means raising that term reduces variance.
      // For a main effect the sign maps to a level; a quadratic term or an
      // interaction has no single better level.
      /** @type {'low'|'high'|'mid'} */
      let prefer = 'mid';
      if (kind === 'main') {
        prefer = c.coefficient < 0 ? 'high' : 'low';
      }
      significantDispersion.push({
        term: c.term,
        coefficient: c.coefficient,
        effect: c.effect,
        p: c.p,
        kind,
        prefer,
      });
    }
  }

  return {
    ok: true,
    groups: allGroups.map(g => ({
      point: g.point,
      n: g.n,
      mean: g.mean,
      sd: g.sd,
      variance: g.variance,
      lnVariance: g.variance > 0 ? Math.log(g.variance) : null,
    })),
    meanModel,
    dispersionModel,
    lenth: lenthVerdict,
    minReplicates: minN === Infinity ? 0 : minN,
    maxReplicates: maxN,
    zeroVarPoints: allGroups.length - usable.length,
    significantDispersion,
  };
}
