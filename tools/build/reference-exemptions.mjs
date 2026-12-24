/**
 * Procedures without a reference case from an independent source yet. The list
 * only gets shorter: an entry whose procedure has evidence fails the gate, and
 * EXEMPTION_COUNT has to be lowered with it. Raising it needs a reason in the
 * commit message.
 */
export const EXEMPTION_COUNT = 7;

/** @type {Array<{ id: string, reason: string }>} */
export const REFERENCE_EXEMPTIONS = [
  // Measurement system analysis
  { id: 'percent-linearity-aiag', reason: 'differs from Minitab and R (r6qualitytools gageLin): both give 100 * |slope|, the app multiplies by reference range / PV; decision pending' },
  { id: 'q-ms-bi-vda5', reason: 'the generator repeats the formula; no worked example found in Minitab, R packages (r6qualitytools, SixSigma) or a web search; VDA 5 and ISO/TR 11462-4 not consulted (paid)' },

  // Design of experiments
  { id: 'box-behnken-with-categorical', reason: 'values from our own engine' },
  { id: 'ccd-with-categorical', reason: 'values from our own engine' },
  { id: 'd-optimal-mixed-level', reason: 'values from our own engine' },
  { id: 'taguchi-l18-mixed', reason: 'orthogonal, but six runs differ from the published array; under review' },
  { id: 'doe-planner', reason: 'the generator mirrors the engine line by line' },
];
