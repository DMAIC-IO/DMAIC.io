/** Wahrscheinlichkeitsnetz (Typ `probability-plot`). */
import { text, number, boolean, list, color } from '../../core/model.js';
import { chartWidget } from '../chart-parts.js';

const opt = { optional: true };
const ed = { optional: true, editable: true };

export default chartWidget({
  name: 'probability-plot-chart',
  type: 'probability-plot',
  keys: { data: list(number(), opt), distribution: text(opt), markerColor: text(opt) },
  series: {
    // `key`: stable series key from the module (a role or a row id), outlives renaming.
    name: text(), key: text(opt), values: list(number()),
    color: color(ed), visible: boolean(ed), markerSymbol: text(ed), markerSize: number({ ...ed, min: 0 }),
    markerStroke: color(ed), markerStrokeWidth: number({ ...ed, min: 0 }), lineColor: color(ed),
  },
});
