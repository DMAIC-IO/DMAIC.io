/**
 * D.Mike — Pareto chart: the result table (domain/tables.js)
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
 * The categories in descending order and their total; the cumulative share in
 * percent, as its heading says. Count, sum and mean have a key each: a linked
 * column keeps its heading, so another quantity must not land in it.
 * @param {import('./model.types.js').StateModel} model
 * @param {import('./model.js').ParetoStats|null} stats derived `stats`
 * @param {T} t
 * @returns {TableDescriptor|null} `null` without data
 */
export function statsTable({ datasets: [row], aggregation }, stats, t) {
  if (!stats?.rows) return null;
  const quantity = row?.y ? aggregation : 'count';
  return {
    title: t('statsTitle'),
    columns: [
      { key: 'category', label: t('statCategory'), type: 'text' },
      { key: quantity, label: t(QUANTITY_LABELS[quantity]), type: 'numeric' },
      { key: 'cumPct', label: t('statCumPct'), type: 'numeric' },
    ],
    ...withTotals(
      stats.rows.map((r) => [r.name, finiteOrNull(r.value), finiteOrNull(r.cumPct)]),
      [[t(quantity === 'mean' ? 'statTotalMean' : 'statTotal'), finiteOrNull(stats.total), stats.total > 0 ? 100 : 0]],
    ),
  };
}

/** The linkable tables. */
export default {
  /** @param {TableContext} c */
  stats: ({ model, d, t }) => statsTable(model, d('stats'), t),
};
