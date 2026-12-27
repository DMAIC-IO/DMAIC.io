/**
 * Everything a stored analysis shows or hands on, computed with the modules
 * given, so that the code of an older version and today's run the same calls.
 * @param {string} moduleId
 * @param {{ evaluateDerived: Function, regression: any, glm: any, resampling?: any, columnValues?: Function,
 *   capability: any, multiVari: any, sourceColumns: Function, charts: any }} code
 *   `regression`: exports of domain/analyze, record, design-preset; `glm`: of domain/analyze, record;
 *   `capability`: of domain/analyze of process-capability; `multiVari`: of domain/analysis, inputs;
 *   `charts`: of core/chart/histogram-series, histogram-series-draw, dot-stacks, types/probability-plot, and
 *   by name the files that build the groups: `boxplot`, `values`, `histogram`, `probability`
 * @param {any} model
 * @param {any} src reader of the worksheet
 * @returns {Record<string, any>} plain data
 */
export function resultsOf(moduleId, { evaluateDerived, regression, glm, resampling, columnValues, capability, multiVari, sourceColumns, charts }, model, src) {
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
  if (DRAWN[moduleId]) {
    // One reader per row of the datasets since `includeTotals`, one for all before.
    out.drawn = DRAWN[moduleId](charts, model, charts.values.rowReader ? charts.values.rowReader(model, src) : sourceColumns(src));
  }
  return JSON.parse(JSON.stringify(out));
}

/**
 * What the charts draw, next to the figures under them: the groups as handed to
 * the chart, and what it computes from them.
 * @type {Record<string, (c: any, model: any, read: any) => any>}
 */
const DRAWN = {
  boxplot(c, m, read) {
    const { groups } = c.boxplot.buildGroups(m.datasets, read);
    return { groups, boxes: groups.map((/** @type {any} */ g) => c.computeBoxStats(g.values)) };
  },
  histogram(c, m, read) {
    const { series } = c.histogram.buildSeries(m, read);
    const values = series.map((/** @type {any} */ s) => s.values);
    const classes = c.binAll(series, m.binWidth);
    const logClasses = c.binAllLog(series);
    return {
      series, classes, logClasses,
      pareto: classes.bins.map(c.cumulativePercent),
      peaks: values.map((/** @type {number[]} */ v) => c.normalPeak(v, classes.binWidth)),
      moments: values.map(c.seriesMoments),
      logCurves: values.map((/** @type {number[]} */ v) => c.normalCurveLog(v, logClasses.logWidth, logClasses.globalMin, logClasses.globalMax)),
      boxStrip: values.map(c.computeBoxStats),
    };
  },
  'dot-plot'(c, m, read) {
    const { groups } = c.values.buildGroups(m.datasets, read);
    return { groups, stacks: c.stackColumns(groups, m.chart?.binWidth ?? null), logStacks: c.logStackColumns(groups) };
  },
  'individual-value-plot': (c, m, read) => c.values.buildGroups(m.datasets, read),
  'probability-plot'(c, m, read) {
    const { series } = c.probability.buildSeries(m, read);
    return { series, lines: series.map((/** @type {any} */ s) => c.referenceLineOf(s.values)) };
  },
};
