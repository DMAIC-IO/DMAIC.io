/**
 * D.Mike — Mosaic plot: the result table (domain/tables.js)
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
 * The corner of the cross table: `X column \ G column`.
 * @param {import('./model.types.js').StateModel} model
 * @param {Source} src
 * @param {T} t
 * @returns {string}
 */
export function cornerLabel({ datasets: [row] }, src, t) {
  const nameOf = (/** @type {any} */ ref) => (ref ? columnName(src, ref) : null);
  return `${nameOf(row?.x) || t('statX')} \\ ${nameOf(row?.g) || t('statG')}`;
}

/**
 * The cross table: a row per category, a column per group, with totals. A
 * column belongs to its group, whatever order the data have.
 * @param {import('./model.js').MosaicStats|null} stats derived `stats`
 * @param {string} corner
 * @param {T} t
 * @returns {TableDescriptor|null} `null` without data
 */
export function statsTable(stats, corner, t) {
  if (!stats?.groups) return null;
  const { categories, groups, rowTotals, colTotals, total } = stats;
  const numeric = (/** @type {string} */ key, /** @type {string} */ label) => /** @type {TableColumn} */ ({ key, label, type: 'numeric' });
  return {
    title: t('statsTitle'),
    columns: [
      { key: 'category', label: corner, type: 'text' },
      ...groups.map((g) => numeric(`group:${g.name}`, g.name)),
      numeric('total', t('statTotal')),
    ],
    ...withTotals(
      categories.map((name, i) => [name, ...[...groups.map((g) => g.counts[i]), rowTotals[i]].map(finiteOrNull)]),
      [[t('statTotal'), ...[...colTotals, total].map(finiteOrNull)]],
    ),
  };
}

/** The linkable tables. */
export default {
  /** @param {TableContext} c */
  stats: ({ model, d, src, t }) => statsTable(d('stats'), cornerLabel(model, src, t), t),
};
