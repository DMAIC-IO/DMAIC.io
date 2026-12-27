/**
 * D.Mike — Total rows of linked tables in analyses (include-totals.js)
 *
 * An analysis has the field `includeTotals`: off for a new one, on for one
 * stored before the field existed, so that its results do not change. Pure:
 * works on the reader `Source` and on stored states.
 */
import { sourceColumns, totalRowsOf } from './source-columns.js';

/** @typedef {import('./source-reader.js').Source} Source */

/**
 * Number of total rows of linked tables in the chosen columns. A row counts
 * once per sheet, however many of the columns it is in.
 * @param {Source} src
 * @param {readonly (import('./source-columns.js').ColumnRef|null|undefined)[]} refs
 * @returns {number}
 */
export function totalRowCount(src, refs) {
  const { totals } = sourceColumns(src);
  return new Set(refs.flatMap((ref) => (ref ? totals(ref).map((row) => `${ref.instanceId}|${ref.sheetId}|${row}`) : []))).size;
}

/**
 * The reader for columns whose rows belong together: a total row in any of
 * them is empty in every column read through it, unless `includeTotals`. Rows
 * keep their place, so row numbers stay those of the worksheet.
 * @param {Source} src
 * @param {readonly (object|null|undefined)[]} refs the columns read together
 * @param {boolean} includeTotals the field of the model; required, because leaving it out would change stored results
 * @returns {Source}
 * @throws {TypeError} without a boolean `includeTotals`
 */
export function rowsReader(src, refs, includeTotals) {
  if (typeof includeTotals !== 'boolean') throw new TypeError('rowsReader: includeTotals must be a boolean');
  if (includeTotals) return src;
  const totals = totalRowsOf(sourceColumns(src), [...refs]);
  if (totals.size === 0) return src;
  const blank = (/** @type {any} */ col) => (Array.isArray(col?.values)
    ? { ...col, values: col.values.map((/** @type {any} */ v, /** @type {number} */ i) => (totals.has(i) ? null : v)) } : col);
  return Object.freeze({
    ...src,
    read: (/** @type {string} */ id, /** @type {any} */ options) => {
      const out = /** @type {any} */ (src.read(id, options));
      return Array.isArray(out?.columns) ? { ...out, columns: out.columns.map(blank) } : out;
    },
  });
}

/**
 * Migration step for states without the field: an analysis with a chosen
 * column keeps counting the totals, one without counts as new. A stored
 * choice stays.
 * @param {Record<string, any>} json
 * @param {readonly unknown[]} refs the column references in `json`
 * @returns {Record<string, any>}
 */
export function keepIncludedTotals(json, refs) {
  if (typeof json.includeTotals === 'boolean' || !refs.some(Boolean)) return json;
  return { ...json, includeTotals: true };
}
