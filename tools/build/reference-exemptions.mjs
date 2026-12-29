/**
 * Procedures without a reference case from an independent source yet. The list
 * only gets shorter: an entry whose procedure has evidence fails the gate, and
 * EXEMPTION_COUNT has to be lowered with it. Raising it needs a reason in the
 * commit message.
 */
export const EXEMPTION_COUNT = 1;

/** @type {Array<{ id: string, reason: string }>} */
export const REFERENCE_EXEMPTIONS = [
  // Measurement system analysis
  { id: 'q-ms-bi-vda5', reason: 'the generator repeats the formula; no worked example found in Minitab, R packages (r6qualitytools, SixSigma) or a web search; VDA 5 and ISO/TR 11462-4 not consulted (paid)' },
];
