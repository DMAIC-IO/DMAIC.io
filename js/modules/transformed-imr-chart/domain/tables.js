/**
 * D.Mike — Transformed I-MR chart: the result table (domain/tables.js)
 *
 * Table descriptor with raw values, for the table menu and for linked tables.
 * An update of a linked table matches columns by `key`: keys never change.
 */
import { sourceColumns } from '../../../core/source-columns.js';
import { analyze, inputValues, lambdaOf, resultOf } from './analyze.js';

/**
 * @typedef {import('../../../core/table-export/descriptor.js').TableDescriptor} TableDescriptor
 * @typedef {import('../../../core/table-export/descriptor.js').TableColumn} TableColumn
 * @typedef {import('../../../core/table-link/linkable.js').TableContext} TableContext
 * @typedef {(key: string, params?: object) => string} T
 */

/** @param {string} key @param {string} label @returns {TableColumn} */
const numeric = (key, label) => ({ key, label, type: 'numeric' });

/** Label key and field per limit, in the order of the rows. */
const LIMITS = Object.freeze(/** @type {const} */ ([['limitUcl', 'ucl'], ['limitCl', 'cl'], ['limitLcl', 'lcl']]));

/**
 * UCL, CL and LCL on both scales. The table has no heading of its own: the
 * title is the module name.
 * @param {import('./analyze.js').Result|null} result
 * @param {T} t
 * @returns {TableDescriptor|null} `null` without a result
 */
export function limitsTable(result, t) {
  if (!result) return null;
  return {
    title: t('name'),
    columns: [
      { key: 'limit', label: t('thLimit'), type: 'text' },
      numeric('transformed', t('thTransformed')), numeric('original', t('thOriginal')),
    ],
    rows: LIMITS.map(([label, k]) => [t(label), result.i[k], result.iOriginal[k]]),
  };
}

/** The linkable tables. The view computes in a task, the link does so itself. */
export default {
  /** @param {TableContext} c */
  limits: ({ model, src, t }) => limitsTable(resultOf(analyze(inputValues(model, sourceColumns(src)), lambdaOf(model))), t),
};
