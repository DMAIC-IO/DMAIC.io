/**
 * D.Mike — Data transformation: shift a column by rows.
 *
 * Unlike the other transformations this one works on rows, not on a list of
 * numbers: an empty cell keeps its row, so the shifted column still lines up
 * with the other columns of the sheet.
 */
import { describe, MIN_VALUES } from './analyze.js';

/** @typedef {import('./analyze.js').Result} Result */

/**
 * The cells moved by `rows` (positive: down, negative: up). The length stays;
 * freed rows are empty, cells moved past the end are dropped.
 * @param {ReadonlyArray<number|null>} cells @param {number} rows
 * @returns {(number|null)[]}
 */
export function shiftValues(cells, rows) {
  return cells.map((_, i) => cells[i - rows] ?? null);
}

/** @param {ReadonlyArray<number|null>} cells @returns {number[]} */
const numbersOf = (cells) => /** @type {number[]} */ (cells.filter((v) => v !== null));

/**
 * The result of a shift. `null` below three values; an error whose message is
 * a text key when no value is left.
 * @param {ReadonlyArray<number|null>} cells one entry per row @param {number} rows
 * @returns {{ result: Result, transformed: (number|null)[] }|null}
 */
export function analyzeShift(cells, rows) {
  const values = numbersOf(cells);
  if (values.length < MIN_VALUES) return null;
  const transformed = shiftValues(cells, rows);
  const left = numbersOf(transformed);
  if (!left.length) throw Object.assign(new Error('errShiftTooFar'), { params: { n: cells.length } });
  return {
    result: { n: values.length, transform: 'shift', params: { rows }, original: describe(values), transformed: describe(left) },
    transformed,
  };
}
