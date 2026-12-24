/**
 * D.Mike — labels of the plotted points from a worksheet column. Pure; shared
 * by the control charts and the run chart.
 */
import { readColumn, columnLabel } from './source-columns.js';
import { formatCellValue } from './datagrid/datagrid-utils.js';

/** @typedef {import('./source-columns.js').ColumnRef} ColumnRef */

/**
 * The label of every plotted value: the cell of the label column in the same
 * row, in the format of its column. Rows without a number in the value column
 * are not plotted and drop out; a chart that drops more rows names the ones it plots.
 * @param {import('./source-reader.js').Source} src
 * @param {ColumnRef|null} valueRef
 * @param {ColumnRef|null} labelRef
 * @param {string} lang app language
 * @param {readonly number[]} [positions] worksheet row (from 0) of every plotted point; without them all rows with a number
 * @returns {{ name: string, labels: string[] }|null} column name and one text per
 *   value; `null` without a label column, when it cannot be read or when it has no text
 */
export function pointLabels(src, valueRef, labelRef, lang, positions) {
  const column = readColumn(src, labelRef);
  const values = column && readColumn(src, valueRef)?.values;
  if (!column || !values) return null;
  const plotted = positions ?? values.flatMap((v, i) => (typeof v === 'number' && !Number.isNaN(v) ? [i] : []));
  const format = /** @type {any} */ ({ type: column.type, format: column.format ?? {} });
  const labels = plotted.map((i) => formatCellValue(format, column.values[i], lang).trim());
  return labels.some((l) => l !== '') ? { name: columnLabel(column), labels } : null;
}
