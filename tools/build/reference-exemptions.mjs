/**
 * Procedures without a reference case from an independent source yet. The list
 * only gets shorter: an entry whose procedure has evidence fails the gate, and
 * EXEMPTION_COUNT has to be lowered with it. Raising it needs a reason in the
 * commit message.
 */
export const EXEMPTION_COUNT = 18;

/** @type {Array<{ id: string, reason: string }>} */
export const REFERENCE_EXEMPTIONS = [
  // Capability and control charts
  { id: 'short-run-chart', reason: 'computed by hand, no published example' },
  { id: 'transformed-imr-chart', reason: 'computed by hand, no published example' },

  // Measurement system analysis
  { id: 'cg', reason: 'the generator repeats the formula; Bosch and VDA are named without an example' },
  { id: 'cgk', reason: 'the generator repeats the formula; VDA is named without an example' },
  { id: 'gauge-rr-without-operator', reason: 'computed by hand, no published example' },
  { id: 'msa-typ6-stability', reason: 'the generator repeats limits and Nelson rules; only the trend comes from SciPy' },
  { id: 'percent-linearity-aiag', reason: 'the generator repeats the formula' },
  { id: 'q-ms-bi-vda5', reason: 'the generator repeats the formula' },

  // Design of experiments
  { id: 'box-behnken-with-categorical', reason: 'values from our own engine' },
  { id: 'ccd-with-categorical', reason: 'values from our own engine' },
  { id: 'd-optimal-mixed-level', reason: 'values from our own engine' },
  { id: 'taguchi-l18-mixed', reason: 'orthogonal, but six runs differ from the published array; under review' },
  { id: 'doe-planner', reason: 'the generator mirrors the engine line by line' },

  // Optimization
  { id: 'hybrid-categorical-search', reason: 'values from our own engine' },

  // Hypothesis tests and sample sizes
  { id: 'sample-size-variance', reason: 'own power formula on SciPy distributions' },

  // Outliers
  { id: 'dixon-q-test', reason: 'the critical values are one-sided, the table is labelled two-sided; under review' },

  // Other
  { id: 'random-variates', reason: 'seeded sequences of our own generator' },
  { id: 'kano-aggregation', reason: 'computed by hand from the formulas of Berger et al. (1993)' },
];
