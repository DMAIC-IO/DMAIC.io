/**
 * D.Mike — XY plot: the result tables (domain/tables.js)
 *
 * Table descriptor with raw values, for the table menu and for linked tables.
 * An update of a linked table matches columns by `key`: keys never change.
 */
import { finiteOrNull } from '../../../core/api/api-results.js';
import { areaName } from './areas.js';
import { seriesStatsTable } from '../../../core/table-export/stats-descriptor.js';

/**
 * @typedef {import('../../../core/table-export/descriptor.js').TableDescriptor} TableDescriptor
 * @typedef {import('../../../core/table-export/descriptor.js').TableColumn} TableColumn
 * @typedef {import('../../../core/table-link/linkable.js').TableContext} TableContext
 * @typedef {(key: string, params?: object) => string} T
 */

/** @param {string} key @param {string} label @returns {TableColumn} */
const numeric = (key, label) => ({ key, label, type: 'numeric' });

/**
 * The fitted line per visible series, unrounded; a series without a line has
 * only its name and count.
 * @param {readonly import('./model.js').SeriesFit[]|null} fits derived `fits`
 * @param {T} t
 * @returns {TableDescriptor|null} `null` while the line is switched off
 */
export function fitTable(fits, t) {
  if (!Array.isArray(fits)) return null;
  return {
    title: t('fitTitle'),
    columns: [
      { key: 'series', label: t('fitColSeries'), type: 'text' },
      numeric('intercept', t('fitColIntercept')), numeric('slope', t('fitColSlope')), numeric('r2', 'R²'), numeric('n', 'n'),
    ],
    rows: fits.map((f) => [f.name, ...[f.intercept, f.slope, f.r2, f.n].map(finiteOrNull)]),
  };
}

/**
 * The size of the filled areas, unrounded; an area without a number has only its name.
 * @param {readonly import('./model.js').AreaValue[]|null} areas derived `areas`
 * @param {T} t
 * @returns {TableDescriptor|null} `null` without areas
 */
export function areaTable(areas, t) {
  if (!Array.isArray(areas)) return null;
  const columns = /** @type {const} */ (['area', 'above', 'below', 'net', 'xFrom', 'xTo']);
  return {
    title: t('areaTitle'),
    columns: [{ key: 'name', label: t('areaTitle'), type: 'text' }, ...columns.map((key) => numeric(key, t(`areaCol.${key}`)))],
    rows: areas.map((a) => [areaName(a, t), ...columns.map((key) => finiteOrNull(a[key]))]),
  };
}

/** The linkable tables. */
export default {
  /** @param {TableContext} c */
  fit: ({ d, t }) => fitTable(d('fits'), t),
  /** @param {TableContext} c */
  areas: ({ d, t }) => areaTable(d('areas'), t),
  /** @param {TableContext} c */
  stats: ({ d, t }) => seriesStatsTable(d('stats'), t),
};
