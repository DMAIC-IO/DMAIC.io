/**
 * D.Mike — Benefit tracking: model.
 *
 * One line per benefit: quantity per year times value per unit, planned and
 * realised, hard or soft; one line per project cost, one-off or per year.
 * A line may hold bookings per month; its realised quantity then comes from
 * them. It may name the goal of a project charter it rests on, for the cautious
 * value. Amounts, totals, payback and cautious value are derived. No DOM, no i18n.
 *
 * Stored: `{ _schema, currency, benefits, costs }`.
 */
import { defineModel, command, list, object, text, number, oneOf, idOf } from '../../../core/model.js';
import { requireForm, requireKnownId } from '../../../core/validate.js';
import { todayISO } from '../../../core/local-date.js';
import { uid } from '../../../core/uid.js';
import { summarize } from './summary.js';
import { computePayback } from './payback.js';
import { monthIndex, monthOf, monthlyResults } from './monthly.js';
import { computeCautious } from './cautious.js';

/** Most lines a table takes. */
export const MAX_BENEFITS = 50;
/** Most cost lines. */
export const MAX_COSTS = 50;
/** Most booked months per line, ten years. */
export const MAX_BOOKINGS = 120;

/**
 * Lists the types the derived value uses, so the description shows their shape.
 * @typedef {import('./summary.js').Summary} Summary
 * @typedef {import('./summary.js').LineResult} LineResult
 * @typedef {import('./summary.js').Totals} Totals
 * @typedef {import('./payback.js').Payback} Payback
 * @typedef {import('./payback.js').PaybackSide} PaybackSide
 * @typedef {import('./monthly.js').MonthlyResult} MonthlyResult
 * @typedef {import('./cautious.js').Cautious} Cautious
 * @typedef {import('./cautious.js').CautiousLine} CautiousLine
 * @typedef {import('./cautious.js').CautiousTotal} CautiousTotal
 */

/** @typedef {import('./monthly.js').Booking} Booking */
/** @typedef {import('./model.types.js').StateFields['benefits'][number]} Benefit */

/**
 * Reject a line beyond the limit, with the hint for the user interface.
 * @param {string} name command @param {number} count @param {number} max @param {string} hintKey
 */
function requireRoom(name, count, max, hintKey) {
  try {
    requireForm('command', name, count < max, `at most ${max} lines`);
  } catch (err) {
    throw Object.assign(/** @type {Error} */ (err), { hintKey });
  }
}

/** @param {ReadonlyArray<{ id: string }>} lines @returns {boolean} every line has an id of its own */
function hasUniqueIds(lines) {
  const ids = lines.map((l) => l.id);
  return ids.every((id) => id !== '') && new Set(ids).size === ids.length;
}

/** Give lines without an id of their own a new one. @param {Array<{ id: string }>} lines */
function repairIds(lines) {
  const seen = new Set();
  for (const l of lines) {
    if (l.id === '' || seen.has(l.id)) l.id = uid();
    seen.add(l.id);
  }
}

/** The line to an id already checked by `idOf`. @param {any} m @param {string} benefitId @returns {Benefit} */
const benefitOf = (m, benefitId) => m.benefits.find((/** @type {Benefit} */ b) => b.id === benefitId);

/** The month a new booking takes: after the latest one, else the current one. @param {Booking[]} bookings */
function nextMonth(bookings) {
  if (bookings.length > 0) return monthOf(Math.max(...bookings.map(monthIndex)) + 1);
  const [year, month] = todayISO().split('-').map(Number);
  return { year, month };
}

/** Every month of the line occurs once. @param {Booking[]} bookings @returns {boolean} */
const hasUniqueMonths = (bookings) => new Set(bookings.map(monthIndex)).size === bookings.length;

/** Persisted state of the benefit tracking: the currency, the benefits and the costs. */
export class State extends defineModel({
  version: '1.0',
  fields: {
    /** the currency of all amounts; changing it converts nothing */
    currency: oneOf(['EUR', 'USD']),
    /** the benefits in display order; quantities are per year, null means not entered yet */
    benefits: list(object({
      id: text(),
      name: text(),
      kind: oneOf(['hard', 'soft']),
      unit: text(),
      unitValue: number({ min: 0, nullable: true }),
      plannedQuantity: number({ min: 0, nullable: true }),
      realizedQuantity: number({ nullable: true }),
      confirmedBy: text(),
      // Optional: absent without bookings, so calls and projects of 2.13.0 stay as they are.
      bookings: list(object({
        id: text(),
        year: number({ integer: true, min: 1900, max: 2200 }),
        month: number({ integer: true, min: 1, max: 12 }),
        quantity: number({ nullable: true }),
      }), { maxCount: 120, optional: true }),
      // Optional: the goal of a project charter the benefit rests on; absent without one.
      goal: object({ instanceId: text(), goalId: text() }, { nullable: true, optional: true }),
    }), { maxCount: 50 }),
    /** the project costs in display order; null means not entered yet */
    costs: list(object({
      id: text(),
      name: text(),
      recurrence: oneOf(['once', 'yearly']),
      planned: number({ min: 0, nullable: true }),
      actual: number({ min: 0, nullable: true }),
    }), { maxCount: 50 }),
  },
  invariants: {
    uniqueIds: {
      fields: ['benefits'],
      test(m) { return hasUniqueIds(m.benefits); },
      repair(m) { repairIds(m._v.benefits); },
    },
    uniqueCostIds: {
      fields: ['costs'],
      test(m) { return hasUniqueIds(m.costs); },
      repair(m) { repairIds(m._v.costs); },
    },
    uniqueBookings: {
      fields: ['benefits'],
      test(m) {
        return m.benefits.every((/** @type {Benefit} */ b) => hasUniqueIds(b.bookings ?? []) && hasUniqueMonths(b.bookings ?? []));
      },
      // Of two bookings for one month the first stays: adding them up would count twice.
      repair(m) {
        for (const b of m._v.benefits) {
          if (!b.bookings) continue;
          const seen = new Set();
          b.bookings = b.bookings.filter((/** @type {Booking} */ k) => !seen.has(monthIndex(k)) && seen.add(monthIndex(k)));
          repairIds(b.bookings);
        }
      },
    },
  },
  commands: {
    addBenefit: command({
      returns: text(),
      run() {
        requireRoom('addBenefit', this.benefits.length, MAX_BENEFITS, 'maxBenefits');
        const id = uid();
        this.benefits.push({
          id, name: '', kind: 'hard', unit: '', unitValue: null, plannedQuantity: null, realizedQuantity: null, confirmedBy: '',
        });
        return id;
      },
    }),
    removeBenefit: command({
      params: { benefitId: idOf('benefits') },
      run({ benefitId }) { this.benefits = this.benefits.filter((b) => b.id !== benefitId); },
    }),
    addBooking: command({
      params: {
        benefitId: idOf('benefits'),
        year: number({ integer: true, min: 1900, max: 2200, optional: true }),
        month: number({ integer: true, min: 1, max: 12, optional: true }),
      },
      returns: text(),
      run({ benefitId, year, month }) {
        const benefit = benefitOf(this, benefitId);
        const bookings = benefit.bookings ?? [];
        requireRoom('addBooking', bookings.length, MAX_BOOKINGS, 'maxBookings');
        requireForm('month', month, (year === undefined) === (month === undefined), 'year and month together, or neither');
        const at = year === undefined ? nextMonth(bookings) : { year, month };
        requireForm('year', at.year, at.year <= 2200, 'a year up to 2200');
        requireForm('month', at.month, !bookings.some((k) => monthIndex(k) === monthIndex(at)), 'a month that is not booked yet');
        const id = uid();
        benefit.bookings = [...bookings, { id, ...at, quantity: null }];
        return id;
      },
    }),
    removeBooking: command({
      params: { benefitId: idOf('benefits'), bookingId: text() },
      run({ benefitId, bookingId }) {
        const benefit = benefitOf(this, benefitId);
        const bookings = benefit.bookings ?? [];
        requireKnownId('bookingId', bookingId, bookings.map((k) => k.id));
        const rest = bookings.filter((k) => k.id !== bookingId);
        if (rest.length > 0) benefit.bookings = rest; else delete benefit.bookings;
      },
    }),
    linkGoal: command({
      params: {
        benefitId: idOf('benefits'),
        instanceId: text({ nullable: true, nonEmpty: true }),
        goalId: text({ nullable: true, nonEmpty: true }),
      },
      run({ benefitId, instanceId, goalId }) {
        requireForm('goalId', goalId, (instanceId === null) === (goalId === null), 'instanceId and goalId together, or null for both');
        const benefit = benefitOf(this, benefitId);
        if (instanceId === null || goalId === null) delete benefit.goal; else benefit.goal = { instanceId, goalId };
      },
    }),
    addCost: command({
      returns: text(),
      run() {
        requireRoom('addCost', this.costs.length, MAX_COSTS, 'maxCosts');
        const id = uid();
        this.costs.push({ id, name: '', recurrence: 'once', planned: null, actual: null });
        return id;
      },
    }),
    removeCost: command({
      params: { costId: idOf('costs') },
      run({ costId }) { this.costs = this.costs.filter((c) => c.id !== costId); },
    }),
  },
  derived: {
    /**
     * Amounts per line and totals of the hard and the soft benefits.
     * @this {import('./model.types.js').StateModel}
     * @returns {Summary}
     */
    summary() { return summarize(this.benefits); },
    /**
     * Project costs and the months until they are recovered, planned and realised.
     * @this {import('./model.types.js').StateModel}
     * @returns {Payback}
     */
    payback() { return computePayback(this.benefits, this.costs); },
    /**
     * What the bookings per month give, one entry per line with a booked quantity.
     * @this {import('./model.types.js').StateModel}
     * @returns {MonthlyResult[]}
     */
    monthly() { return monthlyResults(this.benefits); },
    /**
     * The realised benefit at the unfavourable limit of the confidence interval
     * of the linked goal, per line and per kind.
     * @this {import('./model.types.js').StateModel}
     * @param {import('../../../core/source-reader.js').Source} src
     * @returns {Cautious}
     */
    cautious(src) { return computeCautious(this.benefits, src); },
  },
}) {}
