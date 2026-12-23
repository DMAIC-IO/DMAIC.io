/** Balkendiagramm (Typ `bar`): Kategorien mit Gruppen, gestapelt oder gruppiert. */
import { text, number, boolean, list, object, color } from '../../core/model.js';
import { chartWidget } from '../chart-parts.js';

const opt = { optional: true };
const ed = { optional: true, editable: true };
/**
 * `colors` färbt je Balken (Index = Kategorie) und geht vor `color`.
 * `numericCategories: false` keeps categories categorical even if all are numbers.
 * `key`: stable identity of the group; editor settings of a group are stored under it.
 */
const groups = list(object({
  key: text(opt), name: text(), values: list(number()), color: color(ed), colors: list(text(), opt),
  visible: boolean(ed), stroke: color(ed), strokeWidth: number({ ...ed, min: 0 }),
}), opt);

export default chartWidget({
  name: 'bar-chart',
  type: 'bar',
  items: 'groups',
  keys: { categories: list(text(), opt), groups, stacked: boolean(opt), barGap: number(opt), categoryGap: number(opt), numericCategories: boolean(opt) },
});
