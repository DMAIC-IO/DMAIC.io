/**
 * D.Mike — context help of the chart editor's side panel (editor-help.js)
 *
 * Every caption of the panel leads to its help text (ADR
 * design/help-anchor-on-every-label). The panel is built in JavaScript, so the
 * help keys are listed here: the browser test
 * `chart-editor-help-anchors.test.js` checks that each caption carries one of
 * them, and `test:build` (`BOUND_HELP_KEY_FAMILIES`) that each resolves in
 * German and English without structure jargon.
 *
 * A key lives next to the captions of its namespace in `i18n/<lang>.json`:
 * `chart.editor.help.<name>` for the shared rows, `chart.editor.<ns>.help.<name>`
 * for the rows of a chart type (`histogram`, `pie`, …) or a shared block
 * (`marker`, `scatter.fill`).
 *
 * Pure, no DOM: also imported by the build tools.
 */

/** Help names per namespace; `''` holds the rows every chart editor shares. */
export const EDITOR_HELP = {
  '': [
    'plotSize', 'sizeExportOnly', 'background', 'frame',
    'xAxisTitle', 'yAxisTitle',
    'ticks', 'gridLines', 'axisMin', 'axisMax', 'scaleType', 'decimals', 'exponent', 'tickLabels',
    'showLegend', 'legendFontSize',
    'refLineDirection', 'refLineValue', 'refAreaDirection', 'refAreaMin', 'refAreaMax',
  ],
  marker: ['symbol', 'size', 'color', 'stroke', 'strokeWidth'],
  histogram: ['binMethod', 'binCount', 'showNormalCurve', 'pareto', 'boxplotStrip', 'barGap', 'normal'],
  boxplot: ['showOutliers', 'showMean', 'boxHeight'],
  individualValuePlot: ['showMean', 'showMedian', 'connectMeans', 'showOverallMean', 'jitter'],
  pareto: ['thresholdValue', 'maxItems', 'otherBucket'],
  mosaic: ['showCellLabels', 'columnGap', 'segmentGap'],
  heatmap: ['colorScheme', 'showCellLabels', 'cellGap', 'valueDecimals'],
  contour: ['colorScheme', 'numLevels', 'gridRes', 'showLines', 'showLabels', 'showDataPoints', 'markerStrokeDash'],
  pie: [
    'showLabels', 'labelType', 'labelSize', 'innerRadius', 'padAngle', 'startAngle',
    'explode', 'strokeWidth', 'sort', 'centerLine1', 'centerLine2',
  ],
  'scatter.fill': ['between', 'and', 'value', 'xMin', 'xMax', 'zone'],
};

/**
 * Help key of an editor caption.
 * @param {string} ns - namespace from `EDITOR_HELP` (`''` for the shared rows)
 * @param {string} name - help name within the namespace
 * @returns {string} e.g. `chart.editor.help.plotSize`, `chart.editor.pie.help.explode`
 */
export function editorHelpKey(ns, name) {
  return ns ? `chart.editor.${ns}.help.${name}` : `chart.editor.help.${name}`;
}

/**
 * Every help key of the editor, in list order.
 * @returns {string[]}
 */
export function editorHelpKeys() {
  return Object.entries(EDITOR_HELP).flatMap(([ns, names]) => names.map((name) => editorHelpKey(ns, name)));
}

/**
 * Caption of an editor row with its context help, for the row builders of
 * `chart-editor.js` (`edCheckboxRow`, `edSelectRow`, …), which take it in
 * place of a plain label text.
 * @param {string} text - shown caption
 * @param {string} ns - namespace from `EDITOR_HELP`
 * @param {string} name - help name within the namespace
 * @returns {{ text: string, help: string }}
 */
export function edCaption(text, ns, name) {
  return { text, help: editorHelpKey(ns, name) };
}
