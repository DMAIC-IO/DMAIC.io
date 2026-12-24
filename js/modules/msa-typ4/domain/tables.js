/**
 * D.Mike — MSA type 4: the result tables (domain/tables.js)
 *
 * Table descriptors with raw values, for the table menu and for linked tables.
 * An update of a linked table matches columns by `key`: keys never change.
 */
import { finiteOrNull } from '../../../core/api/api-results.js';

/**
 * @typedef {import('../../../core/table-export/descriptor.js').TableDescriptor} TableDescriptor
 * @typedef {import('../../../core/table-link/linkable.js').TableContext} TableContext
 * @typedef {(key: string, params?: object) => string} T
 */

/**
 * The result of an analysis, `null` for missing or refused inputs.
 * @param {any} a value of the derived analysis
 * @returns {any}
 */
export const resultOf = (a) => (a && !a.invalid && a.error == null ? a : null);

/**
 * Column key, also the key of its heading → field of a reference.
 * @type {[string, string][]}
 */
const COLUMNS = [
  ['reference', 'xRef'], ['n', 'n'], ['mean', 'mean'], ['bias', 'bias'],
  ['percentBias', 'percentBias'], ['tStat', 'tStat'], ['pValue', 'pValue'],
];

/**
 * One row per reference; %bias in percent like in the view.
 * @param {any} r result, `null` without one
 * @param {T} t
 * @returns {TableDescriptor|null}
 */
export function resultsTable(r, t) {
  if (!r) return null;
  return {
    title: t('sections.results'),
    columns: COLUMNS.map(([key]) => ({ key, label: t(`table.${key}`), type: /** @type {'numeric'} */ ('numeric') })),
    rows: r.perReference.map((/** @type {any} */ p) => COLUMNS.map(([, field]) => finiteOrNull(p[field]))),
  };
}

/** The linkable tables. */
export default {
  /** @param {TableContext} c */
  results: ({ d, t }) => resultsTable(resultOf(d('result')), t),
};
