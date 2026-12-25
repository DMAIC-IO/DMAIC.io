/**
 * D.Mike — A comparison as a table of its own (table-snapshot/compare-export.js)
 *
 * What the table menu of the comparison copies and exports: raw values, with
 * the earlier value and the difference in columns of their own. Pure.
 */
import { rowKeys } from '../table-pin/pins.js';
import { compareTables } from './compare.js';

/**
 * @typedef {import('../table-export/descriptor.js').TableDescriptor} TableDescriptor
 * @typedef {import('../table-export/descriptor.js').TableColumn} TableColumn
 * @typedef {import('./compare.js').ComparedRow} ComparedRow
 */

/**
 * Today's columns; behind each its earlier value where a cell changed or a row
 * is gone, and the difference where a number changed; at the end what happened
 * to the row.
 * @param {{ snapshot: import('./snapshots.js').TableSnapshot, now: TableDescriptor, title: string,
 *   t: (key: string, params?: object) => string }} opts
 *   `now`: the table of today in the language of the state; `t`: texts below `common.tableExport.snapshot`
 * @returns {TableDescriptor|null} null when nothing can be compared
 */
export function comparisonTable({ snapshot, now, title, t }) {
  const names = rowKeys(now);
  const out = compareTables(snapshot, { ...now, rowId: names });
  if (!out || out.rows.length === 0) return null;

  /** @type {{ column: TableColumn, value: (row: ComparedRow) => import('../table-export/descriptor.js').TableCell }[]} */
  const parts = [];
  const add = (/** @type {string} */ label, /** @type {'numeric'|'text'} */ type, /** @type {(row: ComparedRow) => any} */ value) => parts.push({ column: { label, type }, value });
  const isGone = (/** @type {ComparedRow} */ row) => row.state === 'removed';

  out.columns.forEach(({ key, label, was, type, state }, i) => {
    // The name of a row stands in one column, also for a row that is gone.
    if (names.includes(key)) { add(label, type, (row) => (isGone(row) ? row.cells[i].before : row.cells[i].after)); return; }
    const before = (/** @type {ComparedRow} */ row) => row.cells[i].before;
    const earlier = t('export.before', { name: was ?? label });
    if (state === 'removed') { add(earlier, type, before); return; }
    add(label, type, (row) => row.cells[i].after);
    if (state === 'added') return;
    const changed = out.rows.filter((row) => row.cells[i].changed);
    if (changed.length || out.rows.some((row) => isGone(row) && before(row) !== null)) add(earlier, type, before);
    const differs = (/** @type {ComparedRow} */ { cells }) => cells[i].changed && typeof cells[i].before === 'number' && typeof cells[i].after === 'number';
    if (changed.some(differs)) {
      add(t('export.diff', { name: label }), 'numeric', (row) => (differs(row) ? Number(row.cells[i].after) - Number(row.cells[i].before) : null));
    }
  });
  add(t('export.change'), 'text', (row) => {
    if (row.state !== 'same') return t(`state.${row.state}`);
    return row.cells.some((c) => c.changed) ? t('state.changed') : null;
  });
  return { title, columns: parts.map((p) => p.column), rows: out.rows.map((row) => parts.map((p) => p.value(row))) };
}
