/**
 * D.Mike — value groups (value-groups.js)
 *
 * Turns the rows of a `datasets` field (value column, up to three group
 * columns) into named groups of numbers for charts that draw one item per
 * group. Pure.
 */
import { rowsReader } from './include-totals.js';
import { sourceColumns } from './source-columns.js';

/** Group slots of a row in nesting order. */
const GROUP_SLOTS = /** @type {const} */ (['group', 'group2', 'group3']);

/** @param {unknown} v @returns {v is number} */
const isNum = (v) => typeof v === 'number' && !Number.isNaN(v);

/**
 * @typedef {{ id?: string, value: object|null, group: object|null, group2: object|null, group3: object|null }} DatasetRow
 * @typedef {{ values: (ref: object) => any[]|null, name: (ref: object) => string|null }} ColumnReader
 * @typedef {(refs: (object|null)[]) => ColumnReader} RowReader  the reader for the columns of one row
 * @typedef {{ key?: string, name: string, values: number[], visible?: boolean }} Group
 */

/**
 * The reader for the rows of a `datasets` field. Every row is a sample of its
 * own: a total row of a linked table in one of its columns is empty in all of
 * them, unless `includeTotals`; the other rows of the field are not affected.
 * @param {{ includeTotals: boolean }} model
 * @param {import('./source-reader.js').Source} src
 * @returns {RowReader}
 */
export const rowReader = (model, src) => (refs) => sourceColumns(rowsReader(src, refs, model.includeTotals));

/**
 * The groups of all rows. Without a group column a row is one group; with group
 * columns there is one per tuple of levels ("Column — A | X"), in order of first
 * occurrence. Reading stops at the shortest column; lines with a missing level
 * and rows without a value column are left out.
 *
 * Rows without usable values are named in `omitted`, the other groups stay.
 * Without a group column such a row keeps its place (`visible: false`), so the
 * colours of the following groups do not change.
 *
 * Stable key: a group of a row with an `id` carries `key` = the row id, a group
 * of a split `<row id>|<level>[|<level>…]`. Rows without an id give no key.
 *
 * @param {readonly DatasetRow[]} datasets
 * @param {RowReader} readRow
 * @returns {{ groups: Group[], omitted: string[] }}
 */
export function buildGroups(datasets, readRow) {
  const rows = datasets.filter((ds) => ds.value);
  /** @type {Group[]} */
  const groups = [];
  /** @type {string[]} */
  const omitted = [];
  for (const ds of rows) {
    const read = readRow([ds.value, ...GROUP_SLOTS.map((k) => ds[k])]);
    const raw = read.values(/** @type {object} */ (ds.value)) ?? [];
    const col = read.name(/** @type {object} */ (ds.value)) ?? '?';
    const groupRefs = GROUP_SLOTS.map((k) => ds[k]).filter(Boolean);
    /** @param {string} [level] */
    const keyOf = (level) => (ds.id ? { key: level === undefined ? ds.id : `${ds.id}|${level}` } : {});
    if (groupRefs.length === 0) {
      const values = raw.filter(isNum);
      if (values.length === 0) {
        omitted.push(col);
        groups.push({ ...keyOf(), name: col, values, visible: false });
      } else groups.push({ ...keyOf(), name: col, values });
      continue;
    }
    const groupCols = groupRefs.map((g) => read.values(/** @type {object} */ (g)) ?? []);
    const len = Math.min(raw.length, ...groupCols.map((arr) => arr.length));
    /** @type {Map<string, { levels: string[], values: number[] }>} */
    const buckets = new Map();
    for (let j = 0; j < len; j++) {
      const v = raw[j];
      if (!isNum(v)) continue;
      const tuple = groupCols.map((arr) => arr[j]);
      if (tuple.some((x) => x == null)) continue;
      const levels = tuple.map(String);
      const label = levels.join(' | ');
      if (!buckets.has(label)) buckets.set(label, { levels, values: [] });
      /** @type {{ values: number[] }} */ (buckets.get(label)).values.push(v);
    }
    if (buckets.size === 0) omitted.push(col);
    for (const [label, { levels, values }] of buckets) groups.push({ ...keyOf(levels.join('|')), name: `${col} — ${label}`, values });
  }
  return { groups, omitted };
}

/**
 * The groups that are drawn.
 * @param {readonly Group[]} groups
 * @returns {Group[]}
 */
export const drawn = (groups) => groups.filter((g) => g.visible !== false);
