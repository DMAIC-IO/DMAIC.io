/** Streudiagramm (Typ `scatter`). */
import { text, number, boolean, list, object, oneOf, color } from '../../core/model.js';
import { HATCH_PATTERNS } from '../../core/chart/hatch-patterns.js';
import { chartWidget } from '../chart-parts.js';

const opt = { optional: true };
const ed = { optional: true, editable: true };

/**
 * Filled area between a series and a second edge, as the chart editor writes
 * it. `series` and `toSeries` hold a series `key`.
 */
const FILL = object({
  series: text(), to: oneOf(['value', 'series', 'top', 'bottom']), value: number(), toSeries: text(opt),
  xMin: number({ ...opt, nullable: true }), xMax: number({ ...opt, nullable: true }),
  zone: oneOf(['all', 'above', 'below', 'split']),
  color: color(), colorBelow: color(opt), label: text(opt), hidden: boolean(opt),
  // Hatching over the colour; `patternBelow` for the lower part of zone 'split'.
  pattern: oneOf(HATCH_PATTERNS, opt), patternBelow: oneOf(HATCH_PATTERNS, opt),
});

export default chartWidget({
  name: 'scatter-chart',
  type: 'scatter',
  keys: { xTicks: list(number(), opt), xTickLabels: list(text(), opt), xAxis: oneOf(['number', 'date'], opt), xDateFormat: oneOf(['iso', 'short'], opt), editConnectLine: boolean(opt),
    fills: list(FILL, ed), editFills: boolean(opt),
    // Nachkommastellen der Achsen und des Fadenkreuzes (ChartBase); nicht im Editor.
    xDec: number({ optional: true, nullable: true, integer: true, min: 0 }), yDec: number({ optional: true, nullable: true, integer: true, min: 0 }) },
  series: {
    // `key`: name in the module configuration; filled areas refer to it, it outlives renaming.
    // `legacyKeys`: keys an older version gave the series; settings stored under them still apply.
    name: text(), key: text(opt), legacyKeys: list(text(), opt), x: list(number()), y: list(number({ nullable: true })), labels: list(text(), opt),
    connectLine: object({ show: boolean(), dash: text(opt), width: number(opt), color: color(opt), foreground: boolean(opt) }, ed),
    // Fitted line, given by the module: y = yMean + slope · (x − xMean) from xMin to xMax.
    fitLine: object({ slope: number(), xMean: number(), yMean: number(), xMin: number(), xMax: number() }, opt),
    sizes: list(number({ nullable: true }), opt), sizeValues: list(number(), opt), sizeLabel: text(opt),
    errorBars: object({
      show: boolean(),
      xMode: oneOf(['none', 'absolute', 'relative', 'percent'], opt),
      xPlus: list(number({ nullable: true }), opt),
      xMinus: list(number({ nullable: true }), opt),
      yMode: oneOf(['none', 'absolute', 'relative', 'percent'], opt),
      yPlus: list(number({ nullable: true }), opt),
      yMinus: list(number({ nullable: true }), opt),
      bandShow: boolean(opt),
      bandColor: text(opt),
    }, opt),
    color: color(ed), visible: boolean(ed), symbol: text(ed), markerSize: number({ ...ed, min: 0 }),
    stroke: color(ed), strokeWidth: number({ ...ed, min: 0 }),
  },
});
