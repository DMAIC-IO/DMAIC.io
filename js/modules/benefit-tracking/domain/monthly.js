/**
 * D.Mike — Benefit tracking: bookings per month.
 *
 * The realised quantity of a line is a rate per year. Once a month is booked it
 * comes from the bookings instead of the yearly entry; the two are never added.
 * Rate = mean of the booked months × 12, over the 12 calendar months that end
 * with the latest one. A month without a quantity is a gap, never 0.
 * Pure, no DOM, no i18n.
 */

/** Months in the window, and in a year. */
export const YEAR = 12;

/** @typedef {import('./model.types.js').StateFields['benefits'][number]} Benefit */
/** @typedef {{ id: string, year: number, month: number, quantity: number|null }} Booking */

/**
 * What the bookings of one line give.
 *
 * @typedef {object} MonthlyResult
 * @property {string} id  id of the line
 * @property {number} months  booked months in use, 1 to 12
 * @property {string} from  first month in use, YYYY-MM
 * @property {string} to  latest month, YYYY-MM
 * @property {number} booked  sum of the quantities in use
 * @property {number} perYear  the quantity projected to 12 months
 */

/** Months since year 0, so that months can be compared and counted. @param {{ year: number, month: number }} b @returns {number} */
export const monthIndex = (b) => b.year * YEAR + b.month - 1;

/** @param {number} index @returns {{ year: number, month: number }} */
export const monthOf = (index) => ({ year: Math.floor(index / YEAR), month: (index % YEAR) + 1 });

/** @param {{ year: number, month: number }} b @returns {string} `YYYY-MM` */
const isoMonth = (b) => `${String(b.year).padStart(4, '0')}-${String(b.month).padStart(2, '0')}`;

/**
 * The result of the bookings of one line; null without a booked quantity.
 * @param {Pick<Benefit, 'id'|'bookings'>} benefit @returns {MonthlyResult|null}
 */
export function monthlyOf(benefit) {
  const booked = (benefit.bookings ?? []).filter((b) => b.quantity !== null).sort((a, b) => monthIndex(a) - monthIndex(b));
  const latest = booked.at(-1);
  if (!latest) return null;
  const used = booked.filter((b) => monthIndex(b) > monthIndex(latest) - YEAR);
  const sum = used.reduce((total, b) => total + /** @type {number} */ (b.quantity), 0);
  return {
    id: benefit.id,
    months: used.length,
    from: isoMonth(used[0]),
    to: isoMonth(latest),
    booked: sum,
    perYear: used.length === YEAR ? sum : (sum / used.length) * YEAR,
  };
}

/**
 * The results of all lines with a booked quantity.
 * @param {ReadonlyArray<Benefit>} benefits @returns {MonthlyResult[]}
 */
export const monthlyResults = (benefits) => benefits.map(monthlyOf).filter((m) => m !== null);

/**
 * The realised quantity per year in use: from the bookings, else the yearly entry.
 * @param {Benefit} benefit @returns {number|null}
 */
export function realizedQuantityOf(benefit) {
  const monthly = monthlyOf(benefit);
  return monthly === null ? benefit.realizedQuantity : monthly.perYear;
}
