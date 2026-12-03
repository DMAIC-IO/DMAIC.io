/** Einzelwertdiagramm (Typ `individual-value-plot`): Gruppen mit Werten, Mittel- und Medianmarken. */
import { text, number, boolean, list, object } from '../../core/model.js';
import { chartWidget } from '../chart-parts.js';

const opt = { optional: true };
const ed = { optional: true, editable: true };

export default chartWidget({
  name: 'individual-value-plot-chart',
  type: 'individual-value-plot',
  keys: {
    groups: list(object({ name: text(), values: list(number()), color: text(opt), visible: boolean(opt) }), opt),
    showMean: boolean(ed), showMedian: boolean(ed), connectMeans: boolean(ed), showOverallMean: boolean(ed),
    jitter: number({ ...ed, min: 0, max: 1 }),
    pointColors: list(text({ nullable: true }), ed), pointStrokes: list(text({ nullable: true }), ed),
    pointSize: number({ ...ed, min: 0 }), pointStrokeWidth: number({ ...ed, min: 0 }), pointSymbol: text(ed),
  },
});
