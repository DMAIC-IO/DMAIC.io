/**
 * D.Mike — Bar chart: the result table (domain/tables.js)
 *
 * Table descriptor with raw values, for the table menu and for linked tables.
 * An update of a linked table matches columns by `key`: keys never change.
 */
import { finiteOrNull } from '../../../core/api/api-results.js';
import { withTotals } from '../../../core/table-export/descriptor.js';

/**
 * @typedef {import('../../../core/table-export/descriptor.js').TableDescriptor} TableDescriptor
 * @typedef {import('../../../core/table-link/linkable.js').TableContext} TableContext
 * @typedef {(key: string, params?: object) => string} T
 */

/** Text key per quantity. */
const QUANTITY_LABELS = Object.freeze({ count: 'statCount', sum: 'statSum', mean: 'statMean' });

/**
 * One row per series and category; frequencies also have a total. Count, sum
 * and mean have a key each: a linked column keeps its heading, so another
 * quantity must not land in it.
 * @param {import('./model.types.js').StateModel} model
 * @param {import('./model.js').BarStats|null} stats derived `stats`
 * @param {T} t
 * @returns {TableDescriptor|null} `null` without data
 */
export function statsTable({ datasets: [row], aggregation }, stats, t) {
  if (!stats?.groups) return null;
  const grouped = !!row?.g;
  const quantity = row?.y ? aggregation : 'count';
  const cells = (/** @type {string} */ name, /** @type {string|null} */ group, /** @type {unknown} */ value) => (
    grouped ? [name, group, finiteOrNull(value)] : [name, finiteOrNull(value)]);
  return {
    title: t('statsTitle'),
    columns: [
      { key: 'category', label: t('statCategory'), type: 'text' },
      ...(grouped ? [{ key: 'group', label: t('statGroup'), type: /** @type {const} */ ('text') }] : []),
      { key: quantity, label: t(QUANTITY_LABELS[quantity]), type: 'numeric' },
    ],
    ...withTotals(
      stats.groups.flatMap((g) => stats.categories.map((name, i) => cells(name, g.name, g.values[i]))),
      stats.total === null ? [] : [cells(t('statTotal'), null, stats.total)],
    ),
  };
}

/** The linkable tables. */
export default {
  /** @param {TableContext} c */
  stats: ({ model, d, t }) => statsTable(model, d('stats'), t),
};
