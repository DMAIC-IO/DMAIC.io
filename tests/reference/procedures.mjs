/**
 * Procedures outside the Algorithm Lab, for the reference evidence gate
 * (tools/build/reference-evidence.test.mjs). Every Lab entry is a procedure of
 * its own and is not listed here. An engine that appears neither in the Lab, nor
 * in PROCEDURES, nor in HELPER_ENGINES fails the gate.
 *
 * Fixture paths are relative to tests/fixtures.
 */

const fx = (...names) => names.map((name) => `${name}.fixtures.json`);

/** @type {import('../../tools/build/reference-evidence.mjs').Procedure[]} */
export const PROCEDURES = [
  { id: 'mean-and-standard-deviation', engine: 'stats-utils', fixtures: fx('nist-strd/univariate') },
  { id: 'model-from-specification', engine: 'regression-engine', fixtures: fx('nist-strd/linear-regression') },
  { id: 'regression-centered-tests', engine: 'regression-engine', fixtures: fx('regression/centered-tests') },
  { id: 'regression-standardized-residuals', engine: 'regression-engine', fixtures: fx('regression/standardized-residuals') },
  { id: 'cross-correlation', engine: 'cross-correlation-engine', fixtures: fx('regression/cross-correlation') },
  { id: 'least-squares-line', engine: 'linear-fit', fixtures: fx('regression/least-squares-line') },
  { id: 'area-between-edges', engine: 'area-between', fixtures: fx('regression/area-between') },
  { id: 'split-plot', engine: 'split-plot-engine', fixtures: fx('doe/split-plot') },
  { id: 'split-plot-reml', engine: 'split-plot-reml-engine', fixtures: fx('doe/split-plot-reml') },
  { id: 'split-plot-power', engine: 'split-plot-power-engine', fixtures: fx('doe/split-plot-power') },
  { id: 'block-confounding', engine: 'block-confounding-engine', fixtures: fx('doe/block-confounding', 'doe/block-splits') },
  { id: 'response-surface-blocks', engine: 'response-surface-blocks-engine', fixtures: fx('doe/response-surface-blocks') },
  { id: 'grouped-optimal', engine: 'grouped-optimal-engine', fixtures: fx('doe/grouped-optimal') },
  { id: 'fraction-catalogue', engine: null, fixtures: fx('doe/fraction-catalogue') }, // table in doe-planner/domain/tables.js
  { id: 'fraction-aliases', engine: null, fixtures: fx('doe/fraction-aliases') }, // computed in doe-planner/domain/analysis.js
  { id: 'nested-reml', engine: 'nested-reml-engine', fixtures: fx('doe/nested-reml') },
  { id: 'evop-effects', engine: null, fixtures: fx('doe/evop') }, // computed in doe-planner/domain/analysis.js
  { id: 'lenth-limit', engine: 'lenth-engine', fixtures: fx('doe/lenth', 'doe/dispersion-lenth') },

  { id: 'one-way-model-summary', engine: 'anova-engine', fixtures: fx('hypothesis/one-way-anova') },
  { id: 'studentized-range', engine: 'math-utils', fixtures: fx('hypothesis/studentized-range') },
  { id: 'sample-size-t-test', engine: 'hypothesis-test-engine', fixtures: fx('hypothesis/sample-size') },
  { id: 'sample-size-variance', engine: 'hypothesis-test-engine', fixtures: fx('hypothesis/sample-size-variance') },
  { id: 'sample-size-designs', engine: 'design-power-engine', fixtures: fx('hypothesis/sample-size-designs') },
  { id: 'sample-size-attribute', engine: 'attribute-power-engine', fixtures: fx('attribute/sample-size-attribute') },
  { id: 'power-of-a-finished-test', engine: 'hypothesis-test-engine', fixtures: fx('hypothesis/test-power') },
  { id: 'power-of-bonett-tests', engine: 'bonett-engine', fixtures: fx('hypothesis/bonett-power') },

  { id: 'normal-distribution-precise', engine: 'normal-precise', fixtures: fx('distributions/normal-precise') },
  { id: 'distribution-fit', engine: 'distribution-fit-engine', fixtures: fx('distributions/distribution-fit') },
  { id: 'box-cox', engine: 'box-cox-engine', fixtures: fx('distributions/data-transformation') },
  { id: 'johnson-fit', engine: null, fixtures: fx('distributions/johnson-fit') },

  { id: 'nonnormal-capability', engine: 'nonnormal-capability-engine', fixtures: fx('capability/nonnormal') },
  { id: 'sigma-within', engine: 'sigma-within-engine', fixtures: fx('capability/cp') },
  { id: 'unbiasing-constants', engine: 'spc-unbiasing-constants', fixtures: fx('control-charts/unbiasing-constants') },

  { id: 'gauge-rr-without-operator', engine: 'msa-typ2-engine', fixtures: fx('msa/grr-typ3') },

  { id: 'gage-linearity-line', engine: 'msa-typ4-engine', fixtures: fx('msa/msa-typ4') },

  { id: 'bootstrap-intervals', engine: 'resampling-intervals', fixtures: ['resampling/intervals.json'] },
  { id: 'resampling-statistics', engine: 'resampling-statistics', fixtures: ['resampling/statistics.json'] },
  { id: 'permutation-tests', engine: 'resampling-engine', fixtures: ['resampling/permutation.json', 'resampling/stochastic.json', ...fx('resampling/permutation-studentized')] },

  { id: 'bayes-conjugate', engine: 'bayes-conjugate-engine', fixtures: fx('bayes/conjugate') },

  { id: 'kano-classification', engine: 'kano-engine', fixtures: ['kano/classification.json'] },
  { id: 'kano-aggregation', engine: 'kano-engine', fixtures: ['kano/aggregation.json', ...fx('kano/aggregation-published')] },

  { id: 'survey-comparison', engine: null, fixtures: fx('survey/comparison') },
];

/**
 * Further fixture files of Lab entries, besides the one of the same name.
 * @type {Record<string, string[]>}
 */
export const LAB_FIXTURES = {
  // Cp and Cpk come from the same analysis; the qcc example of the cp file states both.
  cpk: fx('capability/cp'),
  'one-way-anova': fx('nist-strd/one-way-anova'),
  'dixon-q-test': fx('outliers/dixon-critical-values'),
  'short-run-chart': fx('control-charts/short-run-published'),
  'random-variates': fx('distributions/random-variates-scipy'),
  'time-weighted-chart': fx('control-charts/time-weighted-nist'),
  'logistic-regression': fx('glm/glm-logistic-solder'),
  'poisson-regression': fx('glm/glm-poisson-defects'),
};

/**
 * The engine behind Lab entries that call a wrapper.
 * @type {Record<string, string>}
 */
export const LAB_ENGINES = {
  'cohen-kappa': 'msa-typ5-engine',
  'msa-typ6-stability': 'msa-typ6-engine',
  'variance-components-reml': 'variance-components-engine',
};

/**
 * Engines without a result that a reference could state.
 * @type {Array<{ engine: string, reason: string }>}
 */
export const HELPER_ENGINES = [
  { engine: 'doe-terms', reason: 'names and orders model terms' },
  { engine: 'expression-eval', reason: 'evaluates a formula the user typed' },
  { engine: 'factorial', reason: 'n! of an integer' },
  { engine: 'gage-run-chart-engine', reason: 'groups and averages values for a chart' },
  { engine: 'grouped-aggregations', reason: 'means per factor level for chart previews' },
  { engine: 'matrix-utils', reason: 'linear algebra, checked through the regressions that use it' },
  { engine: 'multi-vari-engine', reason: 'sorts values for a chart, computes no statistics' },
  { engine: 'resampling-runner', reason: 'runs the jobs of resampling-engine' },
  { engine: 'resampling-worker', reason: 'runs the jobs of resampling-engine in a web worker' },
  { engine: 'stage-boundaries', reason: 'reads stage boundaries from text' },
];

/**
 * Fixture files that prove no procedure of their own. Every other
 * `*.fixtures.json` must be named by a procedure, or nothing would notice that
 * its evidence is missing.
 * @type {Array<{ path: string, reason: string }>}
 */
export const FURTHER_FIXTURES = [
  { path: 'fmea/fmea-ap-table.fixtures.json', reason: 'published table, source and date in the head of the file' },
  { path: 'fmea/fmea-msr-ap-table.fixtures.json', reason: 'published table, source and date in the head of the file' },
  { path: 'glm/glm-binomial-weighted.fixtures.json', reason: 'further data for the procedure logistic-regression' },
  { path: 'glm/glm-negbin-complaints.fixtures.json', reason: 'further data for the procedure negbin-regression' },
  { path: 'glm/glm-negbin-near-poisson.fixtures.json', reason: 'further data for the procedure negbin-regression' },
  { path: 'glm/glm-probability.fixtures.json', reason: 'derived from the fits of the GLM procedures' },
  { path: 'glm/glm-quasipoisson-overdispersed.fixtures.json', reason: 'further data for the procedure poisson-regression' },
  { path: 'msa/consensus-fallback.fixtures.json', reason: 'majority and median of a few values, worked by hand' },
  { path: 'msa/gage-run-chart.fixtures.json', reason: 'grouping and means of a few values, worked by hand' },
  { path: 'variance/variance-components.fixtures.json', reason: 'further data for the variance-components procedures' },
];
