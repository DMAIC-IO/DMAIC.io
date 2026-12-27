/**
 * Everything a stored analysis shows or hands on, computed with the modules
 * given, so that the code of an older version and today's run the same calls.
 * @param {string} moduleId
 * @param {{ evaluateDerived: Function, regression: any, glm: any, resampling?: any, columnValues?: Function,
 *   capability: any, multiVari: any, sourceColumns: Function }} code
 *   `regression`: exports of domain/analyze, record, design-preset; `glm`: of domain/analyze, record;
 *   `capability`: of domain/analyze of process-capability; `multiVari`: of domain/analysis, inputs
 * @param {any} model
 * @param {any} src reader of the worksheet
 * @returns {Record<string, any>} plain data
 */
export function resultsOf(moduleId, { evaluateDerived, regression, glm, resampling, columnValues, capability, multiVari, sourceColumns }, model, src) {
  /** @type {Record<string, any>} */
  const out = { ...evaluateDerived(model, src, undefined, (/** @type {string} */ k, /** @type {any} */ p) => (p ? `${k} ${JSON.stringify(p)}` : k)) };
  delete out.totalRows;
  const now = '2026-12-25T00:00:00.000Z';
  if (moduleId === 'regression') {
    const a = regression.analyze(model, src);
    const fit = regression.activeResultOf(a, model.activeXKey);
    out.degrees = regression.degreeAvailability(model, src);
    out.fitsWithTerms = regression.fitsWith(model, src, model.excludedTerms);
    out.pendingPreset = regression.pendingPresetFields(model, src);
    out.savedModel = a.kind === 'poly' ? regression.buildRecord(model, src, fit, [], now) : null;
  }
  if (moduleId === 'glm-regression') out.savedModel = glm.buildRecord(model, glm.analyze(model, src), now);
  // A stored run is up to date as long as its fingerprint is that of the inputs.
  if (moduleId === 'resampling') {
    const inputs = resampling.inputsOf ? resampling.inputsOf(model, src) : resampling.readInputs(model, (/** @type {any} */ ref) => columnValues?.(src, ref));
    out.inputs = inputs;
    out.upToDate = model.result.inputsHash === resampling.computeInputsHash(model, inputs);
  }
  if (moduleId === 'process-capability') {
    const read = capability.readerOf ? capability.readerOf(model, src) : sourceColumns(src);
    out.values = capability.inputValues(model, read);
    out.charts = capability.chartsOf(model, read, capability.analyze(model, read).result);
  }
  if (moduleId === 'multi-vari') {
    const column = multiVari.inputColumns ? multiVari.inputColumns(model, src) : (/** @type {any} */ ref) => multiVari.readSourceColumn(src, ref);
    out.analysis = multiVari.analyze(multiVari.readInputs(model, column));
  }
  return JSON.parse(JSON.stringify(out));
}
