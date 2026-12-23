/**
 * Procedures without a reference case from an independent source yet. The list
 * only gets shorter: an entry whose procedure has evidence fails the gate, and
 * EXEMPTION_COUNT has to be lowered with it. Raising it needs a reason in the
 * commit message.
 */
export const EXEMPTION_COUNT = 45;

/** @type {Array<{ id: string, reason: string }>} */
export const REFERENCE_EXEMPTIONS = [
  // Capability and control charts
  { id: 'ppk', reason: 'the generator repeats the formula' },
  { id: 'attribute-control-chart', reason: 'computed by hand, no published example' },
  { id: 'control-chart', reason: 'the generator copies formulas and constants; books are named without page or value' },
  { id: 'rare-event-chart', reason: 'computed by hand, no published example' },
  { id: 'run-chart', reason: 'computed by hand, no published example' },
  { id: 'short-run-chart', reason: 'computed by hand, no published example' },
  { id: 'time-weighted-chart', reason: 'computed by hand; the NIST handbook has examples for EWMA and CUSUM' },
  { id: 'transformed-imr-chart', reason: 'computed by hand, no published example' },
  { id: 'unbiasing-constants', reason: 'Minitab tables, checked without a fixture file' },

  // Measurement system analysis
  { id: 'cg', reason: 'the generator repeats the formula; Bosch and VDA are named without an example' },
  { id: 'cgk', reason: 'the generator repeats the formula; VDA is named without an example' },
  { id: 'grr', reason: 'the generator repeats the engine; AIAG is named, the data are made up' },
  { id: 'gauge-rr-without-operator', reason: 'computed by hand, no published example' },
  { id: 'msa-typ6-stability', reason: 'the generator repeats limits and Nelson rules; only the trend comes from SciPy' },
  { id: 'percent-linearity-aiag', reason: 'the generator repeats the formula' },
  { id: 'q-ms-bi-vda5', reason: 'the generator repeats the formula' },
  { id: 'signal-detection', reason: 'the generator repeats the formula' },

  // Design of experiments
  { id: 'box-behnken-with-categorical', reason: 'values from our own engine' },
  { id: 'ccd-with-categorical', reason: 'values from our own engine' },
  { id: 'd-optimal-mixed-level', reason: 'values from our own engine' },
  { id: 'mixed-level-full-factorial', reason: 'values from our own engine' },
  { id: 'taguchi-l18-mixed', reason: 'values from our own engine' },
  { id: 'doe-planner', reason: 'the generator mirrors the engine line by line' },
  { id: 'd-efficiency', reason: 'the generator mirrors the engine' },
  { id: 'lenth-limit', reason: 'the book example is in the test, without a fixture file' },

  // Optimization
  { id: 'desirability-individual', reason: 'values from our own engine; the Minitab run of 2026-12-23 has an example' },
  { id: 'desirability-geometric-mean', reason: 'values from our own engine; the Minitab run of 2026-12-23 has an example' },
  { id: 'hybrid-categorical-search', reason: 'values from our own engine' },
  { id: 'pareto-front-2d', reason: 'values from our own engine' },

  // Hypothesis tests and sample sizes
  { id: 'chi-square-variance', reason: 'the generator repeats the formula; SciPy and base R have no such test' },
  { id: 'sample-size-variance', reason: 'own power formula on SciPy distributions' },
  { id: 'sample-size-attribute', reason: 'own power formula on SciPy distributions' },

  // Outliers
  { id: 'dixon-q-test', reason: 'books are named, their values are not verified' },
  { id: 'hampel-identifier', reason: 'values from our own engine' },
  { id: 'modified-z-score', reason: 'values from our own engine' },
  { id: 'tukey-iqr', reason: 'values from our own engine' },
  { id: 'z-score-outlier', reason: 'values from our own engine' },

  // Regression
  { id: 'anova-block-significance', reason: 'values from our own engine' },
  { id: 'hosmer-lemeshow', reason: 'values from our own engine; the Python copy repeats the grouping' },
  { id: 'lack-of-fit-test', reason: 'values from our own engine' },
  { id: 'overdispersion-check', reason: 'values from our own engine' },
  { id: 'least-squares-line', reason: 'NumPy values are in the test, without a fixture file' },

  // Other
  { id: 'random-variates', reason: 'seeded sequences of our own generator' },
  { id: 'normal-distribution-precise', reason: 'reference values are in the test, without a fixture file' },
  { id: 'kano-aggregation', reason: 'computed by hand from the formulas of Berger et al. (1993)' },
];
