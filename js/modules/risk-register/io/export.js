/**
 * D.Mike — Risk register: exports.
 *
 * The risk list of domain/tables.js as rows, the content with its assessment as
 * a tree. Pure; `t` is the translator of the module.
 */
import { assess } from '../domain/assessment.js';
import { riskTable } from '../domain/tables.js';

/**
 * @typedef {import('../domain/model.types.js').StateModel} Model
 * @typedef {(key: string, params?: Record<string, any>) => string} Translate
 */

/**
 * The table as rows with a header for the file export.
 * @param {Model} m @param {Translate} t @returns {(string|number|null)[][]|null}
 */
export function toRows(m, t) {
  const table = riskTable(m, t);
  return table && [table.columns.map((c) => c.label), .../** @type {(string|number|null)[][]} */ (table.rows)];
}

/**
 * Content and assessment for the JSON export.
 * @param {Model} m @returns {object}
 */
export function toTree(m) {
  const { risks } = m;
  return JSON.parse(JSON.stringify({ risks, assessment: assess(risks) }));
}
