/**
 * D.Mike — Data collection plan: the check sheet as worksheet columns, and the
 * actions that add a Pareto chart of them. Pure.
 */
import { countOf } from './tally.js';

/**
 * @typedef {import('./tally.js').Sheet} Sheet
 * @typedef {{ category: string, column: string, count: string }} Headings names of the worksheet columns
 */

/**
 * The check sheet in long form: one row per category and column, in display
 * order, cells without marks as 0. A single unnamed column is left out.
 * @param {Sheet} sheet @param {Headings} headings
 * @returns {Array<{ name: string, type: 'text'|'numeric', values: Array<string|number> }>} the category first, the count last
 */
export function worksheetColumns(sheet, headings) {
  const cells = sheet.categories.flatMap((r) => sheet.columns.map((c) => ({
    category: r.name.trim(), column: c.name.trim(), count: countOf(sheet, r.id, c.id),
  })));
  const hasColumns = sheet.columns.length > 1 || sheet.columns[0].name.trim() !== '';
  return [
    { name: headings.category, type: /** @type {const} */ ('text'), values: cells.map((x) => x.category) },
    ...(hasColumns ? [{ name: headings.column, type: /** @type {const} */ ('text'), values: cells.map((x) => x.column) }] : []),
    { name: headings.count, type: /** @type {const} */ ('numeric'), values: cells.map((x) => x.count) },
  ];
}

/**
 * Actions after the worksheet stack: a Pareto chart of the counts per
 * category. They refer to the results of its actions `ws` and `write`.
 * The chart gets no phase: a Pareto only exists in its own one.
 * @param {{ sheetId: string, countIndex: number }} at
 *   `countIndex` the position of the count among the written columns
 * @returns {object[]}
 */
export function paretoActions({ sheetId, countIndex }) {
  /** @param {number} i */
  const column = (i) => ({ instanceId: { $from: 'ws', path: 'instanceId' }, sheetId, columnId: { $from: 'write', path: `value.${i}` } });
  return [
    { op: 'module.add', id: 'pareto', module: 'pareto' },
    {
      op: 'instance.set', module: 'pareto', instance: { $from: 'pareto', path: 'instanceId' },
      values: { datasets: [{ x: column(0), y: column(countIndex), g: null }], aggregation: 'sum' },
    },
  ];
}
