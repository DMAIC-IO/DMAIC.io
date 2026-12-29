/** Pareto-Diagramm (Typ `pareto`): Einträge oder Kategorien mit Gruppen, Sammelposten, Summenlinie (abschaltbar). */
import { text, number, boolean, list, object, color } from '../../core/model.js';
import { chartWidget } from '../chart-parts.js';

const opt = { optional: true };
const ed = { optional: true, editable: true };
/** `key`: stable identity of the group; its legend place and eye are stored under it. */
const groups = list(object({ key: text(opt), name: text(), values: list(number()), color: text(opt) }), opt);

export default chartWidget({
  name: 'pareto-chart',
  type: 'pareto',
  keys: {
    items: list(object({ name: text(), value: number(), color: text(opt) }), opt),
    categories: list(text(), opt), groups,
    rightYLabel: text(opt),
    // The module decides: false draws the bars without the cumulative line and the threshold.
    showCumulative: boolean(opt),
    valueDecimals: number({ ...opt, integer: true, min: 0 }),
    otherLabel: text(opt), otherCountTemplate: text(opt),
    refLineValue: number({ ...ed, min: 0 }), maxItems: number({ ...ed, integer: true, min: 1 }), otherBucket: boolean(ed),
    cumDotSymbol: text(ed), cumDotSize: number({ ...ed, min: 0 }), cumDotFill: color(ed),
    cumDotStroke: color(ed), cumDotStrokeWidth: number({ ...ed, min: 0 }),
  },
});
