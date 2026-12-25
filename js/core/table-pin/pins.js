/**
 * D.Mike — Pinned tables (table-pin/pins.js)
 *
 * A pin puts a result table, or a single value of it, on the dashboard. It is
 * a reference like a link: `dashboard.tables` maps a tile id to a pin, and the
 * tile evaluates the table each time it is drawn.
 *
 * A single value is found again by what the user saw: the cells that name its
 * row, and key and heading of its column, all in the language of the pin. If
 * exactly that is not there any more, there is no value; never another one.
 * Pure.
 */
import { uid } from '../uid.js';

/**
 * @typedef {import('../table-export/descriptor.js').TableDescriptor} TableDescriptor
 * @typedef {import('../table-export/descriptor.js').TableColumn} TableColumn
 * @typedef {import('../table-export/descriptor.js').TableCell} TableCell
 * @typedef {{ column: string, label: string, row: Record<string, TableCell> }} PinnedValue
 *   `column`: key, `label`: heading, `row`: cells that name the row, by column key
 * @typedef {{ source: string, table: string, params: object, suffix?: string, lang: string, title: string, value: PinnedValue|null,
 *   compare?: { id: string, date: string } }} Pin
 *   `title`: name of the source when pinned, for the time after its deletion; `value`: null is the whole table;
 *   `compare`: the remembered state to compare with (table-snapshot/), `lang` is then the language of that state
 * @typedef {{ row: Record<string, TableCell>, column: string }} ValueChoice cells that name the row by column key, and the key of the column
 */

/** Where the pins are stored. */
export const PINS_PATH = 'dashboard.tables';

/** @returns {string} id of a new pin and its tile */
export const pinId = () => `table:${uid()}`;

/**
 * The pins of the project.
 * @param {{ get: (path: string) => any }} stateManager
 * @returns {Record<string, Pin>}
 */
export const pinsOf = (stateManager) => stateManager.get(PINS_PATH) ?? {};

/**
 * Keys of the columns that name a row: what the table declares (`rowId`), else
 * the text columns at the left edge, else the first column.
 * @param {TableDescriptor} descriptor
 * @returns {string[]} empty for a table that always has one row
 */
export function rowKeys({ columns, rowId }) {
  if (rowId) return rowId;
  const end = columns.findIndex((c) => c.type !== 'text');
  return columns.slice(0, end === -1 ? columns.length : Math.max(1, end)).map((c) => String(c.key));
}

/** @param {TableDescriptor} d @param {string[]} keys @param {TableCell[]} row @returns {TableCell[]} the cells that name the row */
const nameCells = ({ columns }, keys, row) => keys.map((k) => row[columns.findIndex((c) => c.key === k)] ?? null);

/** @param {TableCell[]} a @param {TableCell[]} b @returns {boolean} */
const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

/** @param {unknown} v @returns {boolean} whether a cell can name a row */
export const filled = (v) => v !== null && v !== '';

/**
 * The cells that name a row in one text.
 * @param {Record<string, TableCell>} row
 * @param {(v: TableCell) => string} [text]
 * @returns {string} empty for the row of a table that always has one
 */
export const rowName = (row, text = String) => Object.values(row).filter(filled).map(text).join(' · ');

/**
 * The values that can be pinned: rows with a unique name and columns of
 * numbers that are not part of that name.
 * @param {TableDescriptor} descriptor
 * @returns {{ rows: Record<string, TableCell>[], columns: TableColumn[] }|null} null when there is none
 */
export function valueChoices(descriptor) {
  const keys = rowKeys(descriptor);
  const names = descriptor.rows.map((row) => nameCells(descriptor, keys, row));
  const rows = names
    .filter((cells) => (keys.length === 0 || cells.some(filled)) && names.filter((other) => equal(other, cells)).length === 1)
    .map((cells) => Object.fromEntries(keys.map((k, i) => [k, cells[i]])));
  const columns = descriptor.columns.filter((c, i) => c.type !== 'text' && !keys.includes(String(c.key))
    && descriptor.rows.some((row) => typeof row[i] === 'number'));
  return rows.length && columns.length ? { rows, columns } : null;
}

/**
 * Where a pinned value is now.
 * @param {TableDescriptor} descriptor the table in the language of the pin
 * @param {PinnedValue} value
 * @returns {{ row: number, column: number } | { problem: 'row'|'ambiguous'|'column' }}
 *   `problem`: the row or column is missing, or the row is no longer unique
 */
export function findValue(descriptor, value) {
  const keys = rowKeys(descriptor);
  const stored = Object.keys(value.row);
  if (stored.length !== keys.length || stored.some((k) => !keys.includes(k))) return { problem: 'row' };
  const wanted = keys.map((k) => value.row[k]);
  const hits = descriptor.rows.flatMap((row, i) => (equal(nameCells(descriptor, keys, row), wanted) ? [i] : []));
  if (hits.length !== 1) return { problem: hits.length ? 'ambiguous' : 'row' };
  const column = descriptor.columns.findIndex((c) => c.key === value.column && c.label === value.label);
  return column === -1 ? { problem: 'column' } : { row: hits[0], column };
}

/**
 * Whether two evaluations of a table in different languages have the same
 * rows and columns in the same places, judged by keys and numbers.
 * @param {TableDescriptor|null} a
 * @param {TableDescriptor|null} b
 * @param {string} column key of the column that matters
 * @returns {boolean}
 */
export function samePlaces(a, b, column) {
  if (!a || !b || a.rows.length !== b.rows.length) return false;
  if (a.columns.findIndex((c) => c.key === column) !== b.columns.findIndex((c) => c.key === column)) return false;
  return b.rows.every((row, r) => row.every((v, c) => typeof v !== 'number' || v === a.rows[r][c]));
}

/**
 * The same value under its names in another language.
 * @param {PinnedValue} value names as in `from`
 * @param {TableDescriptor} from
 * @param {TableDescriptor|null} to the table in the other language
 * @returns {PinnedValue|null} null when it is not certain to be the same
 */
export function translateValue(value, from, to) {
  const at = findValue(from, value);
  if (!to || 'problem' in at || !samePlaces(from, to, value.column)) return null;
  const keys = Object.keys(value.row);
  const cells = nameCells(to, keys, to.rows[at.row]);
  const out = { column: value.column, label: to.columns[at.column].label, row: Object.fromEntries(keys.map((k, i) => [k, cells[i]])) };
  return 'problem' in findValue(to, out) ? null : out;
}

/**
 * A new pin.
 * @param {{ source: string, link: import('../table-link/linkable.js').TableLink, lang: string, title: string,
 *   descriptor: TableDescriptor, choice?: ValueChoice|null }} opts
 *   `descriptor`: the table in the language `lang`; `choice`: a single value of it, without it the whole table
 * @returns {Pin|null} null when the table does not have the chosen value (any more)
 */
export function createPin({ source, link, lang, title, descriptor, choice }) {
  /** @type {PinnedValue|null} */
  let value = null;
  if (choice) {
    const column = descriptor.columns.find((c) => c.key === choice.column);
    if (!column) return null;
    value = { column: choice.column, label: column.label, row: { ...choice.row } };
    if ('problem' in findValue(descriptor, value)) return null;
  }
  return {
    source, table: link.table, params: link.params ?? {},
    ...(link.suffix ? { suffix: link.suffix } : {}), lang, title, value,
  };
}

/** @param {any} v @returns {any} the same data with sorted keys */
const sorted = (v) => (v && typeof v === 'object' && !Array.isArray(v)
  ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);

/**
 * Data as a text that does not depend on the order of its keys.
 * @param {any} v
 * @returns {string}
 */
export const stableText = (v) => JSON.stringify(sorted(v));

/**
 * Whether two pins show the same.
 * @param {Pin} a @param {Pin} b
 * @returns {boolean}
 */
export function samePin(a, b) {
  const text = (/** @type {Pin} */ { source, table, params, lang, value, compare }) => (
    stableText({ source, table, params, lang, value, compare: compare?.id }));
  return text(a) === text(b);
}
