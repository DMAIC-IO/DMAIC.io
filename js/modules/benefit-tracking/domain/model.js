/**
 * D.Mike — Benefit tracking: model.
 *
 * One line per benefit: quantity per year times value per unit, planned and
 * realised, hard or soft; one line per project cost, one-off or per year.
 * Amounts, totals and the payback are derived. No DOM, no i18n.
 *
 * Stored: `{ _schema, currency, benefits, costs }`.
 */
import { defineModel, command, list, object, text, number, oneOf, idOf } from '../../../core/model.js';
import { requireForm } from '../../../core/validate.js';
import { uid } from '../../../core/uid.js';
import { summarize } from './summary.js';
import { computePayback } from './payback.js';

/** Most lines a table takes. */
export const MAX_BENEFITS = 50;
/** Most cost lines. */
export const MAX_COSTS = 50;

/**
 * Lists the types the derived value uses, so the description shows their shape.
 * @typedef {import('./summary.js').Summary} Summary
 * @typedef {import('./summary.js').LineResult} LineResult
 * @typedef {import('./summary.js').Totals} Totals
 * @typedef {import('./payback.js').Payback} Payback
 * @typedef {import('./payback.js').PaybackSide} PaybackSide
 */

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
  },
}) {}
