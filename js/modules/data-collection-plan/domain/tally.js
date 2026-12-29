/**
 * D.Mike — Data collection plan: arithmetic of the check sheet.
 *
 * Totals, the bundles of five a cell draws, and why a check sheet cannot be
 * handed over yet. Pure.
 */

/** Most marks a cell draws; above it only shows the number. */
export const MAX_DRAWN = 50;

/**
 * @typedef {{ id: string, name: string }} Named
 * @typedef {{ categories: ReadonlyArray<Named>, columns: ReadonlyArray<Named>, counts: Readonly<Record<string, number>> }} Sheet
 */

/**
 * Sums of the check sheet.
 *
 * @typedef {object} Totals
 * @property {Record<string, number>} rows  marks per category id
 * @property {Record<string, number>} columns  marks per column id
 * @property {number} grand  all marks
 */

/** @typedef {'noCategories'|'noMarks'|'unnamedCategory'|'duplicateCategory'|'unnamedColumn'|'duplicateColumn'} HandoverProblem */

/**
 * Key of a cell in `counts`.
 * @param {string} categoryId @param {string} columnId @returns {string}
 */
export const cellKey = (categoryId, columnId) => `${categoryId}:${columnId}`;

/**
 * Marks of a cell; a cell without entry has none.
 * @param {Pick<Sheet, 'counts'>} sheet @param {string} categoryId @param {string} columnId @returns {number}
 */
export const countOf = (sheet, categoryId, columnId) => sheet.counts[cellKey(categoryId, columnId)] ?? 0;

/**
 * Sums per category, per column and overall.
 * @param {Sheet} sheet @returns {Totals}
 */
export function totals(sheet) {
  const { categories, columns } = sheet;
  const sum = (/** @type {number[]} */ values) => values.reduce((a, b) => a + b, 0);
  const rows = Object.fromEntries(categories.map((r) => [r.id, sum(columns.map((c) => countOf(sheet, r.id, c.id)))]));
  return {
    rows,
    columns: Object.fromEntries(columns.map((c) => [c.id, sum(categories.map((r) => countOf(sheet, r.id, c.id)))])),
    grand: sum(Object.values(rows)),
  };
}

/**
 * Sizes of the bundles a cell draws: full fives, then the rest; empty for no
 * marks and above `MAX_DRAWN`.
 * @param {number} count @returns {number[]}
 */
export function bundles(count) {
  if (count > MAX_DRAWN) return [];
  const rest = count % 5;
  return [...Array(Math.floor(count / 5)).fill(5), ...(rest ? [rest] : [])];
}

/**
 * Why the check sheet cannot be handed over; null when it can. Two categories
 * of one name would merge into one bar.
 * @param {Sheet} sheet @returns {HandoverProblem|null}
 */
export function handoverProblem(sheet) {
  const names = (/** @type {ReadonlyArray<Named>} */ items) => items.map((x) => x.name.trim());
  const twice = (/** @type {string[]} */ list) => new Set(list).size < list.length;
  const rows = names(sheet.categories);
  const columns = names(sheet.columns);
  if (rows.length === 0) return 'noCategories';
  if (totals(sheet).grand === 0) return 'noMarks';
  if (rows.includes('')) return 'unnamedCategory';
  if (twice(rows)) return 'duplicateCategory';
  if (columns.length > 1 && columns.includes('')) return 'unnamedColumn';
  return twice(columns) ? 'duplicateColumn' : null;
}
