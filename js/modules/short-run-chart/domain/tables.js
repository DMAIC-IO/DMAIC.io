/**
 * D.Mike — Short-run chart: the result table (domain/tables.js)
 *
 * Table descriptor with raw values, for the table menu and for linked tables.
 * An update of a linked table matches columns by `key`: keys never change.
 */

/**
 * @typedef {import('../../../core/table-export/descriptor.js').TableDescriptor} TableDescriptor
 * @typedef {import('../../../core/table-export/descriptor.js').TableColumn} TableColumn
 * @typedef {import('../../../core/table-link/linkable.js').TableContext} TableContext
 * @typedef {(key: string, params?: object) => string} T
 */

/** @param {string} key @param {string} label @returns {TableColumn} */
const numeric = (key, label) => ({ key, label, type: 'numeric' });

/**
 * The statistics per part. The table has no heading of its own: the title is
 * the parts label of the KPI strip.
 * @param {import('./analyze.js').Result|null} result
 * @param {T} t
 * @returns {TableDescriptor|null} `null` without a result
 */
export function groupsTable(result, t) {
  if (!result?.groups) return null;
  return {
    title: t('statGroups'),
    columns: [
      { key: 'group', label: t('thGroup'), type: 'text' },
      numeric('count', t('thCount')), numeric('mean', t('thMean')), numeric('sigma', t('thSigma')), numeric('mrBar', t('thMrBar')),
    ],
    rows: result.groups.map((g) => [g.group, g.count, g.mean, g.sigma, g.mrBar]),
  };
}

/** The linkable tables. */
export default {
  /** @param {TableContext} c */
  groups: ({ d, t }) => groupsTable(d('result'), t),
};
