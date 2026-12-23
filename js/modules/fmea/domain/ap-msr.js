/**
 * D.Mike — FMEA Action Priority for FMEA-MSR (domain/ap-msr.js)
 *
 * AIAG & VDA FMEA Handbook (2019), table for Monitoring and System Response:
 * severity S, frequency F and monitoring M. Its M bands differ per row, so
 * the table is a list of rows. Pure lookup: no DOM, no i18n. Verified cell by
 * cell against tests/fixtures/fmea/fmea-msr-ap-table.fixtures.json (sources
 * noted there).
 */
import { toRating } from './ap.js';

/**
 * @typedef {object} MsrRow
 * @property {[number, number]} s Severity band
 * @property {[number, number]} f Frequency band
 * @property {ReadonlyArray<{ m: [number, number], ap: 'H'|'M'|'L' }>} cells M bands, highest first
 */

/**
 * @param {[number, number]} s @param {[number, number]} f
 * @param {...[number, number, 'H'|'M'|'L']} cells
 * @returns {MsrRow}
 */
const row = (s, f, ...cells) => Object.freeze({
  s, f, cells: Object.freeze(cells.map(([lo, hi, ap]) => ({ m: /** @type {[number, number]} */ ([lo, hi]), ap }))),
});

/** The table, highest severity and frequency first. @type {ReadonlyArray<MsrRow>} */
export const MSR_ROWS = Object.freeze([
  row([10, 10], [5, 10], [1, 10, 'H']),
  row([10, 10], [4, 4], [2, 10, 'H'], [1, 1, 'M']),
  row([10, 10], [3, 3], [4, 10, 'H'], [2, 3, 'M'], [1, 1, 'L']),
  row([10, 10], [2, 2], [4, 10, 'M'], [1, 3, 'L']),
  row([10, 10], [1, 1], [1, 10, 'L']),
  row([9, 9], [4, 10], [1, 10, 'H']),
  row([9, 9], [2, 3], [2, 10, 'H'], [1, 1, 'L']),
  row([9, 9], [1, 1], [1, 10, 'L']),
  row([7, 8], [6, 10], [1, 10, 'H']),
  row([7, 8], [5, 5], [5, 10, 'H'], [1, 4, 'M']),
  row([7, 8], [4, 4], [7, 10, 'H'], [4, 6, 'M'], [1, 3, 'L']),
  row([7, 8], [3, 3], [9, 10, 'H'], [7, 8, 'M'], [1, 6, 'L']),
  row([7, 8], [2, 2], [7, 10, 'M'], [1, 6, 'L']),
  row([7, 8], [1, 1], [1, 10, 'L']),
  row([4, 6], [7, 10], [1, 10, 'H']),
  row([4, 6], [5, 6], [6, 10, 'H'], [1, 5, 'M']),
  row([4, 6], [2, 4], [7, 10, 'M'], [1, 6, 'L']),
  row([4, 6], [1, 1], [1, 10, 'L']),
  row([2, 3], [7, 10], [1, 10, 'H']),
  row([2, 3], [5, 6], [7, 10, 'M'], [1, 6, 'L']),
  row([2, 3], [1, 4], [1, 10, 'L']),
  row([1, 1], [1, 10], [1, 10, 'L']),
]);

/** @param {[number, number]} band @param {number} v @returns {boolean} */
const inBand = ([lo, hi], v) => v >= lo && v <= hi;

/**
 * Action Priority for one S/F/M combination.
 * @param {number|string} s Severity 1–10
 * @param {number|string} f Frequency 1–10
 * @param {number|string} m Monitoring 1–10
 * @returns {'H'|'M'|'L'|null} null if any value is missing or out of range
 */
export function msrActionPriority(s, f, m) {
  const S = toRating(s), F = toRating(f), M = toRating(m);
  if (S == null || F == null || M == null) return null;
  const hit = MSR_ROWS.find((r) => inBand(r.s, S) && inBand(r.f, F));
  return hit?.cells.find((c) => inBand(c.m, M))?.ap ?? null;
}
