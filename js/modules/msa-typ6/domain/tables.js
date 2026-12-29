/**
 * D.Mike — MSA type 6: the result tables (domain/tables.js)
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

/** @param {unknown} v @returns {number|string|null} a time as in the data */
const timeOf = (v) => (v == null || typeof v === 'number' ? finiteOrNull(v) : String(v));

/**
 * One row per point that breaks a rule; the time as in the data, a number or text.
 * @param {any} r result, `null` without one
 * @param {T} t also translates the shared rule names
 * @returns {TableDescriptor|null} `null` without a violation
 */
export function violationsTable(r, t) {
  const list = r?.ruleViolations ?? [];
  if (!list.length) return null;
  const times = list.map((/** @type {any} */ v) => timeOf(v.time));
  return {
    title: t('violations.title'),
    columns: [
      { key: 'time', label: t('violations.time'), type: times.some((/** @type {unknown} */ v) => typeof v === 'string') ? 'text' : 'numeric' },
      { key: 'value', label: t('violations.value'), type: 'numeric' },
      { key: 'rules', label: t('violations.rules'), type: 'text' },
      { key: 'description', label: t('violations.description'), type: 'text' },
    ],
    rows: list.map((/** @type {any} */ v, /** @type {number} */ i) => [
      times[i], finiteOrNull(v.value), v.ruleIds.join(', '),
      v.ruleIds.map((/** @type {number} */ id) => t(`common.nelson.${id}.short`)).join('; '),
    ]),
  };
}

/** The linkable tables. */
export default {
  /** @param {TableContext} c */
  violations: ({ d, t }) => violationsTable(resultOf(d('result')), t),
};
