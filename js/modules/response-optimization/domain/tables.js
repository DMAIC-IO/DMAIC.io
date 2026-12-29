/**
 * D.Mike — Response optimization: the result tables (domain/tables.js)
 *
 * Table descriptors with raw values, for the table menu and for linked tables.
 * An update of a linked table matches columns by `key`: keys never change.
 */
import { finiteOrNull } from '../../../core/api/api-results.js';

/**
 * @typedef {import('../../../core/table-export/descriptor.js').TableDescriptor} TableDescriptor
 * @typedef {import('../../../core/table-export/descriptor.js').TableColumn} TableColumn
 * @typedef {import('../../../core/table-link/linkable.js').TableContext} TableContext
 * @typedef {import('./stale.js').StaleReason} StaleReason
 * @typedef {(key: string, params?: object) => string} T
 */

/** Text key per reason of an outdated optimum. @type {Readonly<Record<StaleReason, string>>} */
const STALE_TEXTS = Object.freeze({ modelMissing: 'resultStale', modelsChanged: 'resultStaleModels', specsChanged: 'resultStaleSpecs' });

/**
 * Why the optimum is outdated, as a text.
 * @param {StaleReason|null|undefined} reason
 * @param {T} t
 * @returns {string} empty when it is current
 */
export const staleText = (reason, t) => (reason && STALE_TEXTS[reason] ? t(STALE_TEXTS[reason]) : '');

/**
 * Raw cell of a factor setting: a level as text, a missing one as `null`.
 * @param {unknown} v @returns {number|string|null}
 */
const settingCell = (v) => (typeof v === 'number' ? finiteOrNull(v) : v == null ? null : String(v));

/**
 * The last column: why the optimum is outdated, empty when it is current.
 * @param {T} t @returns {TableColumn}
 */
const noteColumn = (t) => ({ key: 'note', label: t('common.tableExport.note'), type: 'text' });

/**
 * The optimal setting per factor; the values are text once a level is among them.
 * @param {any} r the stored optimum, `null` without one
 * @param {StaleReason|null} reason why it is outdated
 * @param {T} t
 * @returns {TableDescriptor|null}
 */
export function optimumTable(r, reason, t) {
  if (!r) return null;
  const note = staleText(reason, t) || null;
  const values = (r.factorNames ?? []).map((/** @type {string} */ _, /** @type {number} */ i) => settingCell(r.xOpt[i]));
  return {
    title: t('optimumPoint'),
    rowId: ['factor'],
    columns: [
      { key: 'factor', label: t('factor'), type: 'text' },
      { key: 'value', label: t('value'), type: values.some((/** @type {unknown} */ v) => typeof v === 'string') ? 'text' : 'numeric' },
      noteColumn(t),
    ],
    rows: values.map((/** @type {number|string|null} */ v, /** @type {number} */ i) => [r.factorNames[i], v, note]),
  };
}

/**
 * Prediction and individual desirability per model at the optimum.
 * @param {any} r the stored optimum, `null` without one
 * @param {StaleReason|null} reason why it is outdated
 * @param {T} t
 * @returns {TableDescriptor|null}
 */
export function predictionTable(r, reason, t) {
  if (!r) return null;
  const note = staleText(reason, t) || null;
  return {
    title: t('predictions'),
    columns: [
      { key: 'model', label: t('model'), type: 'text' },
      { key: 'prediction', label: t('prediction'), type: 'numeric' },
      { key: 'desirability', label: t('individualD'), type: 'numeric' },
      noteColumn(t),
    ],
    rows: (r.modelNames ?? []).map((/** @type {string} */ model, /** @type {number} */ i) => [
      model, finiteOrNull(r.yPredictions?.[i]), finiteOrNull(r.dPerResponse?.[i]), note,
    ]),
  };
}

/** The linkable tables. They hold the last run; a new run updates them. */
export default {
  /** @param {TableContext} c */
  optimum: ({ d, t }) => optimumTable(d('result'), d('resultStaleReason'), t),
  /** @param {TableContext} c */
  predictions: ({ d, t }) => predictionTable(d('result'), d('resultStaleReason'), t),
};
