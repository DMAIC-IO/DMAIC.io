/**
 * D.Mike — Heatmap: the result table (domain/tables.js)
 *
 * Table descriptor with raw values, for the table menu and for linked tables.
 * An update of a linked table matches columns by `key`: keys never change.
 */
import { finiteOrNull } from '../../../core/api/api-results.js';
import { columnName } from '../../../core/source-columns.js';
import { withTotals } from '../../../core/table-export/descriptor.js';

/**
 * @typedef {import('../../../core/source-reader.js').Source} Source
 * @typedef {import('../../../core/table-export/descriptor.js').TableDescriptor} TableDescriptor
 * @typedef {import('../../../core/table-export/descriptor.js').TableColumn} TableColumn
 * @typedef {import('../../../core/table-link/linkable.js').TableContext} TableContext
 * @typedef {(key: string, params?: object) => string} T
 */

/**
 * The corner of the cross table: `G column \ X column`.
 * @param {import('./model.types.js').StateModel} model
 * @param {Source} src
 * @param {T} t
 * @returns {string}
 */
export function cornerLabel({ datasets: [row] }, src, t) {
  const nameOf = (/** @type {any} */ ref) => (ref ? columnName(src, ref) : null);
  return `${nameOf(row?.g) || t('statG')} \\ ${nameOf(row?.x) || t('statX')}`;
}

/**
 * The cross table: a row per level of G, a column per level of X; totals where
 * the cells add up. A column belongs to its level, whatever order the data have.
 * @param {import('./model.js').HeatmapStats|null} stats derived `stats`
 * @param {string} corner
 * @param {T} t
 * @returns {TableDescriptor|null} `null` without data
 */
export function statsTable(stats, corner, t) {
  if (!stats?.cells) return null;
  const { xCategories, yCategories, cells, rowTotals, colTotals, total } = stats;
  const numeric = (/** @type {string} */ key, /** @type {string} */ label) => /** @type {TableColumn} */ ({ key, label, type: 'numeric' });
  return {
    title: t('statsTitle'),
    columns: [
      { key: 'level', label: corner, type: 'text' },
      ...xCategories.map((x) => numeric(`x:${x}`, x)),
      ...(rowTotals ? [numeric('total', t('statTotal'))] : []),
    ],
    ...withTotals(
      yCategories.map((y, i) => [y, ...[...cells[i], ...(rowTotals ? [rowTotals[i]] : [])].map(finiteOrNull)]),
      colTotals ? [[t('statTotal'), ...[...colTotals, total].map(finiteOrNull)]] : [],
    ),
  };
}

/** The linkable tables. */
export default {
  /** @param {TableContext} c */
  stats: ({ model, d, src, t }) => statsTable(d('stats'), cornerLabel(model, src, t), t),
};
