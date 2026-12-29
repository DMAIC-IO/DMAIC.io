/**
 * D.Mike — Benefit tracking: bookings per month (view part).
 *
 * The bookings of one chosen benefit as a table, what they give for the year,
 * and the marks in the benefit table where they replace the yearly entry. The
 * choice is UI state; the calculation is the derived `monthly`.
 */
import { formatNumber, roundTo } from '../../../core/number-format.js';
import { localeOf } from '../../../core/locale.js';
import { MAX_BOOKINGS } from '../domain/model.js';
import { YEAR } from '../domain/monthly.js';
import { bookingTable } from '../domain/tables.js';
import { menuTable } from './table-menu.js';

/** @typedef {import('../domain/monthly.js').MonthlyResult} MonthlyResult */
/** @typedef {import('../domain/model.types.js').StateFields['benefits'][number]} Benefit */

/** `2026-03` as `03/2026`. @param {string} iso @returns {string} */
const monthLabel = (iso) => iso.split('-').reverse().join('/');

/** @type {import('./state.types.js').BenefitTrackingViewFn} */
export const bookingsView = (ctx) => ({
  init() {
    // A removed line leaves no choice behind.
    this.$watch(() => this.model.benefits.some((/** @type {Benefit} */ b) => b.id === this.state.bookingBenefitId),
      (/** @type {boolean} */ exists) => { if (!exists) this.state.bookingBenefitId = ''; });
  },

  /** The saved state changed while the view was away. */
  dropStaleState() {
    if (!this.hasBookingBenefit) this.state.bookingBenefitId = '';
  },

  /** A quantity for reading, at most two decimals. @param {number} value @returns {string} */
  quantityText(value) { return formatNumber(roundTo(value, 2), ctx.i18n.getLanguage()); },

  // ─── Marks in the benefit table ─────────────────────────
  /** @param {string} id @returns {MonthlyResult|undefined} */
  monthlyFor(id) { return this.monthly.find((/** @type {MonthlyResult} */ m) => m.id === id); },
  /** The bookings replace the yearly entry. @param {string} id @returns {boolean} */
  isBooked(id) { return this.monthlyFor(id) !== undefined; },
  /** @param {string} id @returns {string} */
  bookedQuantityText(id) {
    const m = this.monthlyFor(id);
    return m ? this.quantityText(m.perYear) : '';
  },
  /** @param {string} id @returns {string} */
  bookedTitle(id) { return this.t('fromBookings', { n: this.monthlyFor(id)?.months ?? 0 }); },
  /** Names the lines projected from less than a year; empty without any. */
  get projectedText() {
    const n = this.monthly.filter((/** @type {MonthlyResult} */ m) => m.months < YEAR).length;
    return n > 0 ? this.t('projected', { n }) : '';
  },

  // ─── The chosen benefit ─────────────────────────────────
  /** The benefits to choose from. @returns {Array<{ id: string, label: string }>} */
  get bookingOptions() {
    return this.model.benefits.map((/** @type {Benefit} */ b, /** @type {number} */ i) => ({ id: b.id, label: b.name.trim() || this.t('unnamedBenefit', { n: i + 1 }) }));
  },
  /** @returns {Benefit|undefined} */
  get bookingBenefit() { return this.model.benefits.find((/** @type {Benefit} */ b) => b.id === this.state.bookingBenefitId); },
  get hasBookingBenefit() { return this.bookingBenefit !== undefined; },
  get bookingRows() { return this.bookingBenefit?.bookings ?? []; },
  /** The months of this line are on screen. @param {string} id @returns {boolean} */
  showsBookings(id) { return id === this.state.bookingBenefitId && this.bookingRows.length > 0; },
  /** The twelve months with their names in the app language. @returns {Array<{ value: number, label: string }>} */
  get monthOptions() {
    const format = new Intl.DateTimeFormat(localeOf(ctx.i18n.getLanguage()), { month: 'long', timeZone: 'UTC' });
    return Array.from({ length: YEAR }, (_, i) => ({ value: i + 1, label: format.format(new Date(Date.UTC(2000, i, 1))) }));
  },
  /** @param {{ quantity: number|null }} booking @returns {string} */
  bookingAmount(booking) {
    const value = this.bookingBenefit?.unitValue ?? null;
    return this.money(booking.quantity === null || value === null ? null : booking.quantity * value);
  },
  /** What the bookings of the chosen benefit give for the year. */
  get bookingResult() {
    const benefit = this.bookingBenefit;
    if (!benefit) return '';
    const m = this.monthlyFor(benefit.id);
    if (!m) return this.t('bookingsNone');
    return this.t(m.months === YEAR ? 'bookingsYear' : 'bookingsProjected', {
      n: m.months, from: monthLabel(m.from), to: monthLabel(m.to),
      booked: this.quantityText(m.booked), perYear: this.quantityText(m.perYear), unit: benefit.unit.trim() || this.t('unitFallback'),
    });
  },
  get isBookingsFull() { return this.bookingRows.length >= MAX_BOOKINGS; },
  get addBookingTitle() { return this.isBookingsFull ? this.t('maxBookings') : ''; },
  /** Append the next month and focus its quantity. */
  addBookingAndFocus() {
    const id = this.model.addBooking({ benefitId: this.state.bookingBenefitId });
    this.focusField(`[data-booking="${id}"]`, 'quantity');
  },
  /** The months of the chosen benefit for the table menu. */
  bookingTableExport() {
    const benefitId = this.state.bookingBenefitId;
    const suffix = this.bookingOptions.find((/** @type {{ id: string }} */ o) => o.id === benefitId)?.label ?? '';
    return menuTable((linked) => bookingTable(this.model, this.t, benefitId, linked), { table: 'bookings', params: { benefitId }, suffix });
  },
});
