/** Verlaufsdiagramm (Typ `run-chart`): Werte in Reihenfolge mit Median. */
import { text, number, list, color } from '../../core/model.js';
import { chartWidget } from '../chart-parts.js';

const opt = { optional: true };
const ed = { optional: true, editable: true };

export default chartWidget({
  name: 'run-chart',
  type: 'run-chart',
  keys: {
    values: list(number(), opt), median: number(opt), labels: list(text(), opt),
    pointColor: color(ed), aboveColor: color(ed), pointStroke: color({ ...ed, nullable: true }),
    pointSize: number({ ...ed, min: 0 }), pointStrokeWidth: number({ ...ed, min: 0 }), pointSymbol: text(ed),
    lineColor: text(opt),
  },
});
