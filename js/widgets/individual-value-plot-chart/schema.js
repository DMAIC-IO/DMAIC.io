/** Einzelwertdiagramm (Typ `individual-value-plot`): Gruppen mit Werten, Mittel- und Medianmarken. */
import { text, number, boolean, list, object, color } from '../../core/model.js';
import { chartWidget } from '../chart-parts.js';

const opt = { optional: true };
const ed = { optional: true, editable: true };

export default chartWidget({
  name: 'individual-value-plot-chart',
  type: 'individual-value-plot',
  items: 'groups',
  keys: {
    // `key`: stable identity of the group; editor settings of a group (colour, stroke, eye) are stored under it.
    // The positional lists `pointColors` etc. are read-only fallbacks for projects saved before.
    groups: list(object({ key: text(opt), name: text(), values: list(number()), color: color(ed), stroke: color(ed), visible: boolean(ed),
      // Confidence interval of the mean [lower, upper], given by the module; drawn with `showMeanCI`.
      meanCI: list(number(), opt) }), opt),
    showMean: boolean(ed), showMedian: boolean(ed), connectMeans: boolean(ed), showOverallMean: boolean(ed), showMeanCI: boolean(ed),
    jitter: number({ ...ed, min: 0, max: 1 }),
    pointColors: list(text({ nullable: true }), ed), pointStrokes: list(text({ nullable: true }), ed),
    pointSize: number({ ...ed, min: 0 }), pointStrokeWidth: number({ ...ed, min: 0 }), pointSymbol: text(ed),
  },
});
