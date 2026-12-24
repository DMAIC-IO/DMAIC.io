/**
 * D.Mike — Resampling: the result table (domain/tables.js)
 *
 * Table descriptor with raw values, for the table menu and for linked tables.
 * An update of a linked table matches columns by `key`: keys never change.
 */
import { finiteOrNull } from '../../../core/api/api-results.js';
import { columnValues } from '../../../core/source-columns.js';
import { computeInputsHash, pickCI, readInputs } from './analyze.js';
import { bootDecision, CI_METHOD_LABEL_KEYS, DECISION_KEYS } from './format.js';

/**
 * @typedef {import('../../../core/table-export/descriptor.js').TableDescriptor} TableDescriptor
 * @typedef {import('../../../core/table-export/descriptor.js').TableColumn} TableColumn
 * @typedef {import('../../../core/table-export/descriptor.js').TableCell} TableCell
 * @typedef {import('../../../core/table-link/linkable.js').TableContext} TableContext
 * @typedef {(key: string, params?: object) => string} T
 */

/**
 * The result in one row: the interval as two columns, the test with method and
 * count. The bounds of the two interval methods have keys of their own: a
 * linked column keeps its heading, which names the method. The last column
 * says that the inputs have changed since the run; it is empty otherwise.
 * @param {{ result: any, ciMethod: 'bca'|'percentile', target: string }} model
 * @param {boolean} stale
 * @param {T} t
 * @returns {TableDescriptor|null} `null` before the first run
 */
export function resultTable({ result: summary, ciMethod, target }, stale, t) {
  if (!summary) return null;
  const boot = summary.boot;
  const test = summary.perm || summary.k;
  const decision = bootDecision(summary, { ciMethod, target });
  /** @type {[TableColumn, TableCell][]} */
  const cells = [];
  const numeric = (/** @type {string} */ key, /** @type {string} */ label, /** @type {unknown} */ v) => cells.push([{ key, label, type: 'numeric' }, finiteOrNull(v)]);
  const text = (/** @type {string} */ key, /** @type {string} */ label, /** @type {string|null} */ v) => cells.push([{ key, label, type: 'text' }, v]);

  numeric('estimate', t('estimate'), boot ? boot.estimate : summary.k?.estimate);
  if (boot) {
    const ci = pickCI(boot.ci, ciMethod);
    const method = t(CI_METHOD_LABEL_KEYS[ciMethod]);
    numeric('se', t('se'), boot.se);
    numeric('bias', t('bias'), boot.bias);
    numeric(`${ciMethod}CiLow`, `${t('common.tableExport.ciLow')} (${method})`, ci?.[0]);
    numeric(`${ciMethod}CiHigh`, `${t('common.tableExport.ciHigh')} (${method})`, ci?.[1]);
  }
  if (decision) text('decision', t('decision'), t(DECISION_KEYS[decision]));
  if (test) {
    numeric('observed', t('observedT'), test.observed);
    numeric('p', t('pValue'), test.pValue);
    text('method', t('pMethod'), t(test.exact ? 'exact' : 'monteCarlo'));
    numeric('permutations', t('permutations'), test.permutations);
  }
  text('note', t('common.tableExport.note'), stale ? t('stale') : null);
  return { title: t('sectionResult'), rowId: [], columns: cells.map(([c]) => c), rows: [cells.map(([, v]) => v)] };
}

/** The linkable tables. They hold the last run; a new run updates them. */
export default {
  /** @param {TableContext} c */
  result: ({ model, src, t }) => {
    if (!model.result) return null;
    const inputs = readInputs(model, (ref) => columnValues(src, ref));
    return resultTable(model, model.result.inputsHash !== computeInputsHash(model, inputs), t);
  },
};
