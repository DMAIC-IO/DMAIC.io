/** Histogramm (Chart-Framework-Typ `histogram`). */
import { text, number, boolean, oneOf, list, object, color } from '../../core/model.js';
import { chartWidget } from '../chart-parts.js';

const opt = { optional: true };
const ed = { optional: true, editable: true };

export default chartWidget({
  name: 'histogram-chart',
  type: 'histogram',
  keys: {
    data: list(number(), opt), bins: list(object({ x0: number(), x1: number(), count: number() }), opt),
    orientation: oneOf(['vertical', 'horizontal'], opt), binWidth: number({ ...opt, nullable: true, exclusiveMin: 0 }),
    binMethod: oneOf(['sturges', 'scott', 'freedman-diaconis', 'manual'], ed), binCount: number({ ...ed, nullable: true, integer: true, min: 1 }),
    // Offers a log10 x axis for `data`.
    allowLogX: boolean(opt),
    // Density curves of the module, points as [x, density]; logPoints: places for a log axis.
    densityCurves: list(object({ points: list(list(number())), logPoints: list(list(number()), opt), color: text(opt), label: text(opt), clipAboveBars: boolean(opt) }), opt),
    showNormalCurve: boolean(ed), pareto: boolean(ed), boxplotStrip: boolean(ed), barGap: number({ ...ed, min: 0 }),
    barColor: color({ ...ed, nullable: true }), barBorderColor: color({ ...ed, nullable: true }), normalCurveColor: color({ ...ed, nullable: true }),
  },
  series: {
    name: text(), values: list(number()),
    fillColor: color(ed), borderColor: color(ed), borderWidth: number({ ...ed, min: 0 }),
    borderStyle: oneOf(['solid', 'dash', 'dot', 'none'], ed), pattern: text(ed), patternColor: color(ed),
    patternSolidity: number({ ...ed, min: 0, max: 1 }), visible: boolean(ed), showNormalCurve: boolean(ed),
  },
});
