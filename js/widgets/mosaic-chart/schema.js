/** Mosaikdiagramm (Typ `mosaic`): Kategorien mit Gruppen als Anteile. */
import { text, number, boolean, list, object, color } from '../../core/model.js';
import { chartWidget } from '../chart-parts.js';

const opt = { optional: true };
const ed = { optional: true, editable: true };
/** `key`: stable identity of the group; editor settings of a group are stored under it. */
const groups = list(object({ key: text(opt), name: text(), values: list(number()), color: color(ed), visible: boolean(ed) }), opt);

export default chartWidget({
  name: 'mosaic-chart',
  type: 'mosaic',
  items: 'groups',
  keys: {
    categories: list(text(), opt), groups,
    showCellLabels: boolean(ed), columnGap: number({ ...ed, min: 0 }), segmentGap: number({ ...ed, min: 0 }),
  },
});
