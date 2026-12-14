/**
 * D.Mike — Ids for datasets rows (core/dataset-ids.js)
 *
 * A `datasets` row carries an optional `id` that keys its series. Old projects
 * have rows without one; nothing is invented on read. The model assigns the
 * missing ids on the user's first write to the datasets field or to the chart
 * edits (a field spec with `seriesEdits: true`), in the same write — so one
 * undo takes edit and ids back together. See `core/model.js` (property setter).
 */
import { uid } from './uid.js';

/** @param {any} row @returns {boolean} does the row carry a usable id? */
const hasId = (row) => typeof row?.id === 'string' && row.id !== '';

/**
 * The rows with an id on every row.
 * @param {object[]} rows datasets rows
 * @param {() => string} [makeId] id source for a row without id (default `uid`)
 * @returns {object[]} `rows` itself when every row has an id, else a copy in
 *   which only the id-less rows are replaced by copies with `id: makeId()`
 */
export function withRowIds(rows, makeId = uid) {
  if (!Array.isArray(rows) || rows.every(hasId)) return rows;
  return rows.map((row) => (hasId(row) ? row : { ...row, id: makeId() }));
}
