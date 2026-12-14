/** Boxplot (Typ `boxplot`): Gruppen mit Werten, Ausrichtung und Ausreißerdarstellung. */
import { text, number, boolean, oneOf, list, object } from '../../core/model.js';
import { chartWidget } from '../chart-parts.js';

const opt = { optional: true };
const ed = { optional: true, editable: true };

export default chartWidget({
  name: 'boxplot-chart',
  type: 'boxplot',
  items: 'groups',
  keys: {
    // `key`: stable identity of the group; editor settings of a group are stored under it.
    groups: list(object({ key: text(opt), name: text(), values: list(number()), color: text(opt), visible: boolean(ed) }), opt),
    orientation: oneOf(['horizontal', 'vertical'], opt),
    showOutliers: boolean(ed), showMean: boolean(ed), boxHeight: number({ ...ed, min: 0 }),
    outlierSymbol: text(ed), outlierSize: number({ ...ed, min: 0 }), outlierColor: text({ ...ed, nullable: true }),
    outlierStroke: text({ ...ed, nullable: true }), outlierStrokeWidth: number({ ...ed, min: 0 }),
    boxColors: list(text({ nullable: true }), ed), boxStrokes: list(text({ nullable: true }), ed),
    boxStrokeWidths: list(number({ nullable: true, min: 0 }), ed),
  },
});
