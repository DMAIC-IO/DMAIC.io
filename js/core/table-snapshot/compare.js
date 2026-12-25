/**
 * D.Mike — Compare two states of a table (table-snapshot/compare.js)
 *
 * Rows are matched by the cells that name them (`rowId`), columns by `key`,
 * never by position. What cannot be matched for certain is not compared.
 * Raw values decide what changed; the texts only show it. Pure.
 */
import { formatNumber } from '../number-format.js';
import { filled } from '../table-pin/pins.js';

/**
 * @typedef {import('../table-export/descriptor.js').TableDescriptor} TableDescriptor
 * @typedef {import('../table-export/descriptor.js').TableCell} TableCell
 * @typedef {TableDescriptor & { rowId: string[] }} NamedTable
 * @typedef {'same'|'added'|'removed'} MatchState
 * @typedef {{ key: string, label: string, was: string|null, type: 'numeric'|'text', state: MatchState }} ComparedColumn
 *   `was`: the earlier heading if it has changed
 * @typedef {{ before: TableCell, after: TableCell, changed: boolean }} ComparedCell
 *   `changed` only in rows and columns that both states have
 * @typedef {{ state: MatchState, cells: ComparedCell[] }} ComparedRow
 * @typedef {{ values: number, rowsAdded: number, rowsRemoved: number, columnsAdded: number, columnsRemoved: number }} ChangeCounts
 * @typedef {{ columns: ComparedColumn[], rows: ComparedRow[], ambiguous: TableCell[][], counts: ChangeCounts }} Comparison
 *   `ambiguous`: names that several rows share and names without any text, whose rows are therefore left out
 */

/** Up to this relative difference two numbers are the same: rounding noise of a sum in another order. */
const NOISE = 1e-9;

/**
 * Whether two cells count as unchanged.
 * @param {TableCell} a @param {TableCell} b
 * @returns {boolean}
 */
export function sameCell(a, b) {
  if (a === b) return true;
  if (typeof a !== 'number' || typeof b !== 'number') return false;
  return Math.abs(a - b) <= NOISE * Math.max(Math.abs(a), Math.abs(b));
}

/**
 * The rows of a table by name.
 * @param {NamedTable} table
 * @returns {Map<string, { name: TableCell[], rows: TableCell[][] }>}
 */
function rowsByName({ columns, rows, rowId }) {
  const at = rowId.map((k) => columns.findIndex((c) => c.key === k));
  const out = new Map();
  for (const row of rows) {
    const name = at.map((i) => row[i]);
    const id = JSON.stringify(name);
    const entry = out.get(id);
    if (entry) entry.rows.push(row);
    else out.set(id, { name, rows: [row] });
  }
  return out;
}

/**
 * Whether the rows of one name cannot be told apart: several share it, or it
 * is empty and may belong to another row in the other state. A table that
 * always has one row names it by no cells at all.
 * @param {{ name: TableCell[], rows: TableCell[][] }} entry
 * @returns {boolean}
 */
const unclear = ({ name, rows }) => rows.length > 1 || (name.length > 0 && !name.some(filled));

/**
 * What has changed between two states of a table.
 * @param {NamedTable} before
 * @param {NamedTable} after
 * @returns {Comparison|null} null when the two name their rows by different columns
 */
export function compareTables(before, after) {
  if (JSON.stringify(before.rowId) !== JSON.stringify(after.rowId)) return null;
  const position = (/** @type {NamedTable} */ t, /** @type {string|undefined} */ key) => t.columns.findIndex((c) => c.key === key);
  /** @type {(ComparedColumn & { from: number, to: number })[]} */
  const matched = after.columns.map((c, to) => {
    const from = position(before, c.key);
    const old = before.columns[from];
    return {
      key: String(c.key), label: c.label, type: c.type, from, to,
      was: old && old.label !== c.label ? old.label : null, state: old ? 'same' : 'added',
    };
  });
  before.columns.forEach((c, from) => {
    if (position(after, c.key) === -1) matched.push({ key: String(c.key), label: c.label, was: null, type: c.type, state: 'removed', from, to: -1 });
  });

  const counts = {
    values: 0, rowsAdded: 0, rowsRemoved: 0,
    columnsAdded: matched.filter((c) => c.state === 'added').length,
    columnsRemoved: matched.filter((c) => c.state === 'removed').length,
  };
  /** @param {TableCell[]|undefined} old @param {TableCell[]|undefined} now @returns {ComparedRow} */
  const compareRow = (old, now) => {
    const state = !old ? 'added' : now ? 'same' : 'removed';
    const cells = matched.map(({ from, to, state: column }) => {
      const a = old && from !== -1 ? old[from] : null;
      const b = now && to !== -1 ? now[to] : null;
      const changed = state === 'same' && column === 'same' && !sameCell(a, b);
      if (changed) counts.values += 1;
      return { before: a, after: b, changed };
    });
    return { state, cells };
  };

  const old = rowsByName(before);
  const now = rowsByName(after);
  /** @type {TableCell[][]} */
  const ambiguous = [];
  /** @type {ComparedRow[]} */
  const rows = [];
  for (const [id, entry] of now) {
    const match = old.get(id);
    if (unclear(entry) || (match && unclear(match))) { ambiguous.push(entry.name); continue; }
    if (!match) counts.rowsAdded += 1;
    rows.push(compareRow(match?.rows[0], entry.rows[0]));
  }
  for (const [id, entry] of old) {
    if (now.has(id)) continue;
    if (unclear(entry)) { ambiguous.push(entry.name); continue; }
    counts.rowsRemoved += 1;
    rows.push(compareRow(entry.rows[0], undefined));
  }
  const columns = matched.map(({ key, label, was, type, state }) => ({ key, label, was, type, state }));
  return { columns, rows, ambiguous, counts };
}

/**
 * A number with a number of significant digits; the integer part is always complete.
 * @param {number} v
 * @param {string} lang
 * @param {number} [digits]
 * @returns {string}
 */
export function numberText(v, lang, digits = 4) {
  const whole = Math.abs(v) >= 1 ? Math.floor(Math.log10(Math.abs(v))) + 1 : 1;
  return whole > digits ? formatNumber(Math.round(v), lang) : formatNumber(Number(v.toPrecision(digits)), lang);
}

/**
 * The texts of a changed number, with as many digits as it takes to tell both apart.
 * @param {number} before
 * @param {number} after
 * @param {string} lang
 * @returns {{ before: string, after: string, diff: string }}
 */
export function changeTexts(before, after, lang) {
  let digits = 4;
  while (digits < 15 && numberText(before, lang, digits) === numberText(after, lang, digits)) digits += 1;
  const diff = after - before;
  return {
    before: numberText(before, lang, digits),
    after: numberText(after, lang, digits),
    diff: `${diff > 0 ? '+' : ''}${numberText(diff, lang)}`,
  };
}
