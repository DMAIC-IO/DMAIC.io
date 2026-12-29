/**
 * D.Mike — Benefit tracking: exports.
 *
 * The tables of domain/tables.js as rows and sheets, the content with its
 * results as a tree. Pure; `t` is the translator of the module.
 */
import { summarize } from '../domain/summary.js';
import { computePayback } from '../domain/payback.js';
import { monthlyResults } from '../domain/monthly.js';
import { benefitTable, bookingTable, cautiousTable, costTable } from '../domain/tables.js';

/**
 * @typedef {import('../domain/model.types.js').StateModel} Model
 * @typedef {import('../domain/cautious.js').Cautious} Cautious
 * @typedef {import('../../../core/table-export/descriptor.js').TableDescriptor} TableDescriptor
 * @typedef {(key: string, params?: Record<string, any>) => string} Translate
 */

/** A table as rows with a header; null without one. @param {TableDescriptor|null} table @returns {(string|number|null)[][]|null} */
const withHeader = (table) => table && [table.columns.map((c) => c.label), .../** @type {(string|number|null)[][]} */ (table.rows)];

/**
 * The benefits as rows with a header for the CSV export.
 * @param {Model} m @param {Translate} t @returns {(string|number|null)[][]|null}
 */
export function toRows(m, t) { return withHeader(benefitTable(m, t)); }

/**
 * Benefits, bookings, cautious values and costs as one sheet each; null without any line.
 * @param {Model} m @param {Cautious} cautious @param {Translate} t @returns {Record<string, (string|number|null)[][]>|null}
 */
export function toSheets(m, cautious, t) {
  /** @type {Record<string, (string|number|null)[][]>} */
  const sheets = {};
  for (const table of [benefitTable(m, t), bookingTable(m, t), cautiousTable(m, cautious, t), costTable(m, t)]) {
    const rows = withHeader(table);
    if (table && rows) sheets[table.title ?? ''] = rows;
  }
  return Object.keys(sheets).length > 0 ? sheets : null;
}

/**
 * Content and results for the JSON export.
 * @param {Model} m @param {Cautious} cautious @returns {object}
 */
export function toTree(m, cautious) {
  const { currency, benefits, costs } = m;
  return JSON.parse(JSON.stringify({
    currency, benefits, costs, summary: summarize(benefits), payback: computePayback(benefits, costs), monthly: monthlyResults(benefits), cautious,
  }));
}
