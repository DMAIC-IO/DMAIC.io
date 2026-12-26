/**
 * D.Mike — Pie chart: the result table (domain/tables.js)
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

/**
 * One row per slice and the total; the share as a fraction (0–1).
 * @param {import('./model.js').PieStats|null} stats derived `stats`
 * @param {T} t
 * @returns {TableDescriptor|null} `null` without a slice
 */
export function statsTable(stats, t) {
  if (!stats?.slices) return null;
  return {
    title: t('statsTitle'),
    columns: [
      { key: 'name', label: t('statName'), type: 'text' },
      { key: 'value', label: t('statValue'), type: 'numeric' },
      { key: 'share', label: t('statPercent'), type: 'numeric' },
    ],
    ...withTotals(
      stats.slices.map((s) => [s.name, finiteOrNull(s.value), finiteOrNull(s.share)]),
      [[t('statTotal'), finiteOrNull(stats.total), 1]],
    ),
  };
}

/** The linkable tables. */
export default {
  /** @param {TableContext} c */
  stats: ({ d, t }) => statsTable(d('stats'), t),
};
