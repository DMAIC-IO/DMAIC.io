/**
 * D.Mike — Data collection plan: model.
 *
 * The plan (one row per metric) and a check sheet: categories, columns and the
 * marks per cell. A cell without marks has no entry, so "none" is stored in one
 * way only. Removing a category or column removes its marks. No DOM, no i18n.
 *
 * Stored: `{ _schema, items, sheetTitle, categories, columns, counts, tab }`.
 */
import {
  defineModel, command, list, object, map, text, number, oneOf, idOf, index,
} from '../../../core/model.js';
import { requireForm } from '../../../core/validate.js';
import { uid } from '../../../core/uid.js';
import { cellKey, countOf, handoverProblem, totals } from './tally.js';

/** Most rows of the plan. */
export const MAX_ITEMS = 50;
/** Most categories of the check sheet. */
export const MAX_CATEGORIES = 30;
/** Most columns of the check sheet. */
export const MAX_COLUMNS = 14;
/** Most marks of a cell. */
export const MAX_COUNT = 9999;

/**
 * Lists the types the derived values use, so the description shows their shape.
 * @typedef {import('./tally.js').Totals} Totals
 * @typedef {import('./tally.js').HandoverProblem} HandoverProblem
 */

/**
 * Reject with `param` and the hint `hintKey` for the user interface.
 * @param {string} param @param {unknown} value @param {boolean} ok @param {string} allowed @param {string} hintKey
 */
function requireHinted(param, value, ok, allowed, hintKey) {
  try {
    requireForm(param, value, ok, allowed);
  } catch (err) {
    throw Object.assign(/** @type {Error} */ (err), { hintKey });
  }
}

/** @param {string} id @returns {boolean} usable as part of a map key */
const validId = (id) => id !== '' && !id.includes(':');

/** @param {ReadonlyArray<{ id: string }>} items @returns {boolean} */
function distinctIds(items) {
  return items.every((x) => validId(x.id)) && new Set(items.map((x) => x.id)).size === items.length;
}

/**
 * Later duplicates go, unusable ids are renewed.
 * @template {{ id: string }} T
 * @param {T[]} items @returns {T[]}
 */
function repairIds(items) {
  const seen = new Set();
  return items.filter((x) => {
    if (!validId(x.id)) x.id = uid();
    if (seen.has(x.id)) return false;
    seen.add(x.id);
    return true;
  });
}

/**
 * The counts whose cell exists.
 * @param {{ categories: ReadonlyArray<{ id: string }>, columns: ReadonlyArray<{ id: string }>, counts: Readonly<Record<string, number>> }} m
 * @returns {Record<string, number>}
 */
function knownCounts(m) {
  const keys = new Set(m.categories.flatMap((r) => m.columns.map((c) => cellKey(r.id, c.id))));
  return Object.fromEntries(Object.entries(m.counts).filter(([k]) => keys.has(k)));
}

/**
 * Move the element with an id to its end index.
 * @template {{ id: string }} T
 * @param {ReadonlyArray<T>} items @param {string} id @param {number} to @returns {T[]}
 */
function moved(items, id, to) {
  const out = items.slice();
  const [item] = out.splice(out.findIndex((x) => x.id === id), 1);
  out.splice(to, 0, item);
  return out;
}

/** Persisted state of the data collection plan: plan rows and the check sheet. */
export class State extends defineModel({
  version: '1.0',
  fields: {
    /** the rows of the plan in display order, one per metric; an empty data type is not chosen yet */
    items: list(object({
      id: text(),
      metric: text(),
      definition: text(),
      dataType: oneOf(['', 'continuous', 'discrete', 'attribute']),
      source: text(),
      sample: text(),
      owner: text(),
      period: text(),
      msaStatus: oneOf(['open', 'checked', 'exempt']),
    }), { maxCount: 50 }),
    /** what the check sheet counts; names the worksheet of a hand-over */
    sheetTitle: text(),
    /** the categories (rows) of the check sheet in display order */
    categories: list(object({ id: text(), name: text() }), { maxCount: 30 }),
    /** the columns of the check sheet, such as days or shifts */
    columns: list(object({ id: text(), name: text() }), { maxCount: 14, default: [{ id: 'column-1', name: '' }] }),
    /** `<category>:<column>` → number of marks; no entry means none */
    counts: map(text(), number({ integer: true, min: 1, max: 9999 })),
  },
  view: {
    /** the visible tab */
    tab: oneOf(['plan', 'checksheet']),
  },
  invariants: {
    uniqueIds: {
      fields: ['items', 'categories', 'columns'],
      test(m) { return distinctIds(m.items) && distinctIds(m.categories) && distinctIds(m.columns); },
      repair(m) {
        m._v.items = repairIds(m._v.items);
        m._v.categories = repairIds(m._v.categories);
        m._v.columns = repairIds(m._v.columns);
      },
    },
    hasColumn: {
      fields: ['columns'],
      test(m) { return m.columns.length > 0; },
      repair(m) { m._v.columns = [{ id: uid(), name: '' }]; },
    },
    knownCells: {
      fields: ['counts', 'categories', 'columns'],
      test(m) { return Object.keys(knownCounts(m)).length === Object.keys(m.counts).length; },
      repair(m) { m._v.counts = knownCounts(m._v); },
    },
  },
  commands: {
    addItem: command({
      returns: text(),
      run() {
        requireHinted('command', 'addItem', this.items.length < MAX_ITEMS, `at most ${MAX_ITEMS} rows`, 'maxItems');
        const id = uid();
        this.items.push({ id, metric: '', definition: '', dataType: '', source: '', sample: '', owner: '', period: '', msaStatus: 'open' });
        return id;
      },
    }),
    removeItem: command({
      params: { itemId: idOf('items') },
      run({ itemId }) { this.items = this.items.filter((x) => x.id !== itemId); },
    }),
    moveItem: command({
      params: { itemId: idOf('items'), to: index('items', { existing: true }) },
      run({ itemId, to }) { this.items = moved(this.items, itemId, to); },
    }),
    addCategory: command({
      returns: text(),
      run() {
        requireHinted('command', 'addCategory', this.categories.length < MAX_CATEGORIES, `at most ${MAX_CATEGORIES} categories`, 'maxCategories');
        const id = uid();
        this.categories.push({ id, name: '' });
        return id;
      },
    }),
    removeCategory: command({
      params: { categoryId: idOf('categories') },
      run({ categoryId }) {
        this.categories = this.categories.filter((x) => x.id !== categoryId);
        this.counts = knownCounts(this);
      },
    }),
    moveCategory: command({
      params: { categoryId: idOf('categories'), to: index('categories', { existing: true }) },
      run({ categoryId, to }) { this.categories = moved(this.categories, categoryId, to); },
    }),
    addColumn: command({
      returns: text(),
      run() {
        requireHinted('command', 'addColumn', this.columns.length < MAX_COLUMNS, `at most ${MAX_COLUMNS} columns`, 'maxColumns');
        const id = uid();
        this.columns.push({ id, name: '' });
        return id;
      },
    }),
    removeColumn: command({
      params: { columnId: idOf('columns') },
      run({ columnId }) {
        requireHinted('columnId', columnId, this.columns.length > 1, 'a column beside which another one stays', 'lastColumn');
        this.columns = this.columns.filter((x) => x.id !== columnId);
        this.counts = knownCounts(this);
      },
    }),
    addMark: command({
      params: { categoryId: idOf('categories'), columnId: idOf('columns') },
      run({ categoryId, columnId }) {
        const n = countOf(this, categoryId, columnId);
        requireHinted('command', 'addMark', n < MAX_COUNT, `a cell with fewer than ${MAX_COUNT} marks`, 'countRejected');
        this.counts = { ...this.counts, [cellKey(categoryId, columnId)]: n + 1 };
      },
    }),
    removeMark: command({
      params: { categoryId: idOf('categories'), columnId: idOf('columns') },
      run({ categoryId, columnId }) {
        const n = countOf(this, categoryId, columnId);
        requireHinted('command', 'removeMark', n > 0, 'a cell with at least one mark', 'noMarkHere');
        this.writeCount(categoryId, columnId, n - 1);
      },
    }),
    setCount: command({
      params: { categoryId: idOf('categories'), columnId: idOf('columns'), count: number({ integer: true, min: 0, max: 9999 }) },
      run({ categoryId, columnId, count }) { this.writeCount(categoryId, columnId, count); },
    }),
    clearMarks: command({
      run() { this.counts = {}; },
    }),
  },
  derived: {
    /**
     * Marks per category, per column and overall.
     * @this {import('./model.types.js').StateModel}
     * @returns {Totals}
     */
    totals() { return totals(this); },
    /**
     * Why the check sheet cannot be handed over yet; null when it can.
     * @this {import('./model.types.js').StateModel}
     * @returns {HandoverProblem|null}
     */
    handoverProblem() { return handoverProblem(this); },
  },
}) {
  /**
   * Write the marks of a cell; 0 removes the entry.
   * @param {string} categoryId @param {string} columnId @param {number} count
   */
  writeCount(categoryId, columnId, count) {
    const { [cellKey(categoryId, columnId)]: _old, ...rest } = this.counts;
    this.counts = count === 0 ? rest : { ...rest, [cellKey(categoryId, columnId)]: count };
  }
}
