/**
 * D.Mike — Table descriptor (table-export/descriptor.js)
 *
 * The neutral form of a result table, as a viewmodel provides it, and its
 * mappings to the file formats (CSV, JSON, XLSX) and to worksheet rows.
 * Pure: no DOM, no i18n — callers pass translated texts in.
 */
import { sheetName } from '../exporter.js';

/**
 * @typedef {number|string|boolean|null} TableCell
 * @typedef {{ label: string, type: 'numeric'|'text', key?: string, role?: string }} TableColumn
 * @typedef {{ title: string, columns: TableColumn[], rows: TableCell[][], rowId?: string[],
 *   totalRows?: number[] }} TableDescriptor
 *   `rowId`: keys of the columns that name a row, `[]` for a table that always has one row; for a
 *   single value on the dashboard, only needed where the default is wrong (table-pin/pins.js `rowKeys`);
 *   `totalRows`: indices of the rows that sum up others or are no item of the list, see `withTotals`
 */

/** @param {string} reason @returns {never} */
const fail = (reason) => { throw new TypeError(`table descriptor: ${reason}`); };

/** @param {unknown} v @returns {boolean} */
const isCell = (v) => v === null || typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean';

/**
 * The rows of a table that ends with totals, which are marked: a chart made
 * from the table leaves them out.
 * @param {TableCell[][]} rows
 * @param {TableCell[][]} totals
 * @returns {{ rows: TableCell[][], totalRows?: number[] }}
 */
export function withTotals(rows, totals) {
  return { rows: [...rows, ...totals], ...(totals.length > 0 ? { totalRows: totals.map((_, i) => rows.length + i) } : {}) };
}

/**
 * Validate a descriptor and return a normalised copy in which every column
 * has a `type`: given, else `numeric` when all non-null values are finite
 * numbers, else `text`. `key` (stable name for links, unique) and `role`
 * (worksheet column role) are kept when given, `totalRows` when there are any.
 * @param {any} d
 * @returns {TableDescriptor}
 * @throws {TypeError} on any structural fault
 */
export function checkTableDescriptor(d) {
  if (!d || typeof d !== 'object') fail('not an object');
  if (typeof d.title !== 'string') fail('title must be a string');
  if (!Array.isArray(d.columns) || d.columns.length === 0) fail('columns must be a non-empty array');
  if (!Array.isArray(d.rows)) fail('rows must be an array');
  const width = d.columns.length;
  d.columns.forEach((c, i) => {
    if (!c || typeof c.label !== 'string') fail(`column ${i} needs a string label`);
    if (c.type !== undefined && c.type !== 'numeric' && c.type !== 'text') fail(`column ${i} has unknown type ${c.type}`);
  });
  const keys = d.columns.map((c) => c.key).filter((k) => k !== undefined);
  const twice = keys.find((k, i) => keys.indexOf(k) !== i);
  if (twice !== undefined) fail(`duplicate column key ${twice}`);
  const rows = d.rows.map((row, r) => {
    if (!Array.isArray(row)) fail(`row ${r} is not an array`);
    if (row.length !== width) fail(`row ${r} has ${row.length} cells, expected ${width}`);
    return row.map((v, c) => {
      if (!isCell(v)) fail(`row ${r} cell ${c} is not number, string, boolean or null`);
      if (typeof v === 'number' && !Number.isFinite(v)) fail(`row ${r} cell ${c} is a non-finite number`);
      return v;
    });
  });
  const columns = d.columns.map((c, i) => ({
    label: c.label,
    type: c.type ?? (rows.every((row) => row[i] === null || typeof row[i] === 'number') ? 'numeric' : 'text'),
    ...(c.key === undefined ? {} : { key: c.key }),
    ...(c.role === undefined ? {} : { role: c.role }),
  }));
  const { totalRows = [] } = d;
  if (!Array.isArray(totalRows) || new Set(totalRows).size !== totalRows.length || totalRows.some((i) => !Number.isInteger(i) || !(i in rows))) {
    fail('totalRows must be distinct row indices');
  }
  const out = { title: d.title, columns, rows, ...(totalRows.length > 0 ? { totalRows: [...totalRows] } : {}) };
  if (d.rowId === undefined) return out;
  if (!Array.isArray(d.rowId)) fail('rowId must be an array');
  const unknown = d.rowId.find((k) => !keys.includes(k));
  if (unknown !== undefined) fail(`rowId names the unknown column ${unknown}`);
  return { ...out, rowId: [...d.rowId] };
}

/**
 * Whether there is anything to export. Never throws.
 * @param {any} d
 * @returns {boolean}
 */
export function hasRows(d) {
  return Array.isArray(d?.rows) && d.rows.length > 0;
}

/**
 * Header labels first, then the rows; booleans become `'true'`/`'false'`
 * unless `yesNo` translates them.
 * @param {TableDescriptor} d
 * @param {[string, string]} [yesNo]
 * @returns {(string|number|null)[][]}
 */
export function descriptorRows(d, yesNo = ['true', 'false']) {
  const cell = (v) => (typeof v === 'boolean' ? (v ? yesNo[0] : yesNo[1]) : v);
  return [d.columns.map((c) => c.label), ...d.rows.map((row) => row.map(cell))];
}

/**
 * One object per row, keyed by unique labels (`A`, `A (2)`, …). An empty
 * label becomes `emptyLabel(n)` (n counts from 1). Booleans stay booleans.
 * @param {TableDescriptor} d
 * @param {(n: number) => string} emptyLabel
 * @returns {object[]}
 */
export function descriptorJson(d, emptyLabel) {
  const seen = new Map();
  const keys = d.columns.map((c, i) => {
    const base = c.label.trim() === '' ? emptyLabel(i + 1) : c.label;
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    return count === 1 ? base : `${base} (${count})`;
  });
  return d.rows.map((row) => Object.fromEntries(keys.map((k, i) => [k, row[i]])));
}

/**
 * The `exports` shape `runExport` consumes: table rows for CSV, one sheet for
 * XLSX (numbers stay numbers), and the JSON tree.
 * @param {any} d descriptor, checked here
 * @param {{ fileName: string, yesNo: [string, string], emptyLabel: (n: number) => string }} opts
 * @returns {{ fileName: string, table: () => (string|number|null)[][],
 *   tables: () => Record<string, (string|number|null)[][]>, tree: () => object[] }}
 */
export function descriptorExports(d, { fileName, yesNo, emptyLabel }) {
  const desc = checkTableDescriptor(d);
  const rows = () => descriptorRows(desc, yesNo);
  return {
    fileName,
    table: rows,
    tables: () => ({ [sheetName(desc.title)]: rows() }),
    tree: () => descriptorJson(desc, emptyLabel),
  };
}

/** Characters no file name may carry, control characters included. */
// eslint-disable-next-line no-control-regex
const FORBIDDEN = /[\\/:*?"<>|\u0000-\u001f\u007f]/g;

/**
 * File name `"<moduleTitle> – <tableTitle>"`, cleaned for every OS.
 * @param {string} moduleTitle
 * @param {string} tableTitle
 * @returns {string} at most 120 characters
 */
export function exportFileName(moduleTitle, tableTitle) {
  const clean = (s) => String(s ?? '').replace(FORBIDDEN, '').replace(/\s+/g, ' ').trim();
  return [clean(moduleTitle), clean(tableTitle)].filter(Boolean).join(' – ').slice(0, 120).trim();
}
