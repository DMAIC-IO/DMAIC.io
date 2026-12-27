/**
 * D.Mike — Total rows of linked tables in analyses (include-totals.js)
 *
 * An analysis has the field `includeTotals`: off for a new one, on for one
 * stored before the field existed, so that its results do not change. Pure:
 * works on the reader `Source` and on stored states.
 */
import { sourceColumns, totalRowsOf } from './source-columns.js';
import { linkTotals } from './table-link/link-meta.js';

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
 * The indices of the rows to leave out of columns whose rows belong together.
 * @param {Source} src
 * @param {readonly (object|null|undefined)[]} refs the columns read together
 * @param {boolean} includeTotals the field of the model; required, because leaving it out would change stored results
 * @returns {Set<number>}
 * @throws {TypeError} without a boolean `includeTotals`
 */
export function rowsLeftOut(src, refs, includeTotals) {
  if (typeof includeTotals !== 'boolean') throw new TypeError('includeTotals must be a boolean');
  return includeTotals ? new Set() : totalRowsOf(sourceColumns(src), [...refs]);
}

/**
 * The reader for columns whose rows belong together: a total row in any of
 * them is empty in every column read through it, unless `includeTotals`. Rows
 * keep their place, so row numbers stay those of the worksheet.
 * @param {Source} src
 * @param {readonly (object|null|undefined)[]} refs the columns read together
 * @param {boolean} includeTotals the field of the model
 * @returns {Source}
 * @throws {TypeError} without a boolean `includeTotals`
 */
export function rowsReader(src, refs, includeTotals) {
  const totals = rowsLeftOut(src, refs, includeTotals);
  return totals.size === 0 ? src : emptying(src, () => totals);
}

/**
 * The reader for independent samples in separate columns: each column leaves
 * out only its own total rows, unless `includeTotals`. The same row of another
 * column is a measured value.
 * @param {Source} src
 * @param {boolean} includeTotals the field of the model
 * @returns {Source}
 * @throws {TypeError} without a boolean `includeTotals`
 */
export function samplesReader(src, includeTotals) {
  if (typeof includeTotals !== 'boolean') throw new TypeError('includeTotals must be a boolean');
  return includeTotals ? src : emptying(src, (col) => new Set(linkTotals(col)));
}

/**
 * A reader with the given rows of each column empty.
 * @param {Source} src
 * @param {(col: any) => Set<number>} rowsOf
 * @returns {Source}
 */
function emptying(src, rowsOf) {
  const blank = (/** @type {any} */ col) => {
    const rows = Array.isArray(col?.values) ? rowsOf(col) : null;
    return rows?.size ? { ...col, values: col.values.map((/** @type {any} */ v, /** @type {number} */ i) => (rows.has(i) ? null : v)) } : col;
  };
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
