/** Dot plot (type `dot-plot`): groups with values, class width of the stacks and dot style. */
import { text, number, boolean, list, object, color } from '../../core/model.js';
import { chartWidget } from '../chart-parts.js';

const opt = { optional: true };
const ed = { optional: true, editable: true };

export default chartWidget({
  name: 'dot-plot-chart',
  type: 'dot-plot',
  items: 'groups',
  keys: {
    // `key`: stable identity of the group; editor settings of a group (colour, stroke, eye) are stored under it.
    groups: list(object({ key: text(opt), name: text(), values: list(number()), color: color(ed), stroke: color(ed), visible: boolean(ed) }), opt),
    // Empty = automatic.
    binWidth: number({ ...ed, nullable: true, exclusiveMin: 0 }),
    pointSize: number({ ...ed, min: 0 }), pointStrokeWidth: number({ ...ed, min: 0 }), pointSymbol: text(ed),
  },
});
