/** @typedef {ReturnType<import('../import-limits.js').createImportBudget>} ImportBudget */

/**
 * Check a sheet's dimensions and charge its whole output rectangle, including
 * padding. Rows and columns apply per sheet; cells accumulate across sheets.
 * @param {ImportBudget|undefined} budget
 * @param {number} rows
 * @param {number} columns
 */
export function addTableShape(budget, rows, columns) {
  budget?.check('rows', rows);
  budget?.check('columns', columns);
  budget?.add('cells', rows * columns);
}

/**
 * Check a textual header, metadata field or value before keeping it.
 * @param {ImportBudget|undefined} budget
 * @param {unknown} value
 */
export function checkFieldChars(budget, value) {
  if (typeof value === 'string') budget?.check('fieldChars', value.length);
}
