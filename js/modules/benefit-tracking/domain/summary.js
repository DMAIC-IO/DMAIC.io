/**
 * D.Mike — Benefit tracking: amounts and totals.
 *
 * Amount = quantity per year × value per unit, planned and realised. Hard and
 * soft benefits have totals of their own and are never added together. A
 * missing entry stays missing: it is counted as incomplete, never as 0. The
 * realised quantity is the one in use: from the bookings, else the yearly entry.
 * Pure, no DOM, no i18n.
 */
import { realizedQuantityOf } from './monthly.js';

/** @typedef {import('./model.types.js').StateFields['benefits'][number]} Benefit */

/**
 * The amounts of one line.
 *
 * @typedef {object} LineResult
 * @property {string} id  id of the line
 * @property {number|null} planned  planned amount per year
 * @property {number|null} realized  realised amount per year
 * @property {number|null} share  realised quantity divided by the planned one
 */

/**
 * The totals of one kind of benefit.
 *
 * @typedef {object} Totals
 * @property {number} count  number of lines
 * @property {number|null} planned  sum of the planned amounts
 * @property {number|null} realized  sum of the realised amounts
 * @property {number|null} share  realised divided by planned
 * @property {number} incomplete  lines missing a quantity
 * @property {number} unvalued  lines without a value per unit
 */

/**
 * Amounts per line and totals per kind.
 *
 * @typedef {object} Summary
 * @property {LineResult[]} lines  one entry per line, in display order
 * @property {Totals} hard  totals of the hard benefits
 * @property {Totals} soft  totals of the soft benefits
 */

/** @param {number|null} quantity @param {number|null} value @returns {number|null} */
const amount = (quantity, value) => (quantity === null || value === null ? null : quantity * value);

/** @param {number|null} realized @param {number|null} planned @returns {number|null} */
const ratio = (realized, planned) => (realized === null || planned === null || planned <= 0 ? null : realized / planned);

/** Sum of the numbers that exist; null without any. @param {(number|null)[]} values @returns {number|null} */
function sum(values) {
  const known = values.filter((v) => v !== null);
  return known.length === 0 ? null : known.reduce((a, b) => a + b, 0);
}

/** @param {Benefit} b @returns {boolean} the planned or the realised quantity is missing */
const isIncomplete = (b) => b.plannedQuantity === null || realizedQuantityOf(b) === null;

/** @param {Benefit} b @returns {LineResult} */
const lineOf = (b) => {
  const realized = realizedQuantityOf(b);
  return {
    id: b.id,
    planned: amount(b.plannedQuantity, b.unitValue),
    realized: amount(realized, b.unitValue),
    share: ratio(realized, b.plannedQuantity),
  };
};

/** @param {ReadonlyArray<Benefit>} benefits lines of one kind @returns {Totals} */
function totalsOf(benefits) {
  const lines = benefits.map(lineOf);
  const planned = sum(lines.map((l) => l.planned));
  const realized = sum(lines.map((l) => l.realized));
  const open = benefits.some((b) => b.unitValue !== null && isIncomplete(b));
  return {
    count: benefits.length,
    planned,
    realized,
    share: open ? null : ratio(realized, planned),
    incomplete: benefits.filter(isIncomplete).length,
    unvalued: benefits.filter((b) => b.unitValue === null).length,
  };
}

/**
 * Amounts of every line and the totals of both kinds.
 * @param {ReadonlyArray<Benefit>} benefits @returns {Summary}
 */
export function summarize(benefits) {
  return {
    lines: benefits.map(lineOf),
    hard: totalsOf(benefits.filter((b) => b.kind === 'hard')),
    soft: totalsOf(benefits.filter((b) => b.kind === 'soft')),
  };
}
