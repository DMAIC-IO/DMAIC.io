/**
 * D.Mike — labels of the plotted points from a worksheet column. Pure; shared
 * by the control chart and the run chart.
 */
import { readColumn, columnLabel } from './source-columns.js';
import { formatCellValue } from './datagrid/datagrid-utils.js';

/** @typedef {import('./source-columns.js').ColumnRef} ColumnRef */

/**
 * The label of every plotted value: the cell of the label column in the same
 * row, in the format of its column. Rows without a number in the value column
 * are not plotted and drop out.
 * @param {import('./source-reader.js').Source} src
 * @param {ColumnRef|null} valueRef
 * @param {ColumnRef|null} labelRef
 * @param {string} lang app language
 * @returns {{ name: string, labels: string[] }|null} column name and one text per
 *   value; `null` without a label column, when it cannot be read or when it has no text
 */
export function pointLabels(src, valueRef, labelRef, lang) {
  const column = readColumn(src, labelRef);
  const values = column && readColumn(src, valueRef)?.values;
  if (!column || !values) return null;
  const labels = values
    .map((v, i) => (typeof v === 'number' && !Number.isNaN(v)
      ? formatCellValue(/** @type {any} */ ({ type: column.type, format: column.format ?? {} }), column.values[i], lang).trim()
      : null))
    .filter((l) => l !== null);
  return labels.some((l) => l !== '') ? { name: columnLabel(column), labels: /** @type {string[]} */ (labels) } : null;
}
