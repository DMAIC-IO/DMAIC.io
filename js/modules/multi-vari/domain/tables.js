/**
 * D.Mike — Multi-vari: the result table (domain/tables.js)
 *
 * Table descriptor with raw values, for the table menu and for linked tables.
 * An update of a linked table matches columns by `key`: keys never change.
 */
import { finiteOrNull } from '../../../core/api/api-results.js';
import { withTotals } from '../../../core/table-export/descriptor.js';
import { analyze, vcTermRows, totalSdValue, totalPercentValue } from './analysis.js';
import { readInputs, readSourceColumn } from './inputs.js';

/**
 * @typedef {import('../../../core/table-export/descriptor.js').TableDescriptor} TableDescriptor
 * @typedef {import('../../../core/table-export/descriptor.js').TableColumn} TableColumn
 * @typedef {import('../../../core/table-link/linkable.js').TableContext} TableContext
 * @typedef {(key: string, params?: object) => string} T
 */

/** @param {{ id: string, label: string }} term @param {T} t @returns {string} */
export const termLabel = (term, t) => (term.id === 'Error' ? t('termError') : term.label);

/** @param {string} key @param {string} label @returns {TableColumn} */
const numeric = (key, label) => ({ key, label, type: 'numeric' });

/**
 * The variance components: one row per term and the total, percent on the
 * scale 0–100 as shown.
 * @param {{ vc?: any }|null} result
 * @param {T} t
 * @returns {TableDescriptor|null} `null` without a decomposition
 */
export function varianceTable(result, t) {
  const vc = result?.vc;
  const terms = /** @type {any[]} */ (vcTermRows(result));
  if (!vc || !terms.length) return null;
  return {
    title: t('vcTitle'),
    columns: [
      { key: 'term', label: t('tableTerm'), type: 'text' },
      numeric('df', t('tableDf')), numeric('ss', t('tableSs')), numeric('ms', t('tableMs')),
      numeric('variance', t('tableVariance')), numeric('sd', t('tableSd')), numeric('percent', t('tablePercent')),
    ],
    ...withTotals(
      terms.map((x) => [termLabel(x, t), ...[x.df, x.ss, x.ms, x.variance, x.sd, x.percent].map(finiteOrNull)]),
      [[t('tableTotal'), null, null, null, ...[vc.totalVariance, totalSdValue(vc), totalPercentValue(vc)].map(finiteOrNull)]],
    ),
  };
}

/** The linkable tables. */
export default {
  /** @param {TableContext} c */
  varianceComponents: ({ model, src, t }) => (
    varianceTable(analyze(readInputs(model, (ref) => readSourceColumn(src, ref))).result, t)),
};
