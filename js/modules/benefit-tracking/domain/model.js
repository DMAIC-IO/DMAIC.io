/**
 * D.Mike — Benefit tracking: model.
 *
 * One line per benefit: quantity per year times value per unit, planned and
 * realised, hard or soft. Amounts and totals are derived. No DOM, no i18n.
 *
 * Stored: `{ _schema, currency, benefits }`.
 */
import { defineModel, command, list, object, text, number, oneOf, idOf } from '../../../core/model.js';
import { requireForm } from '../../../core/validate.js';
import { uid } from '../../../core/uid.js';
import { summarize } from './summary.js';

/** Most lines a table takes. */
export const MAX_BENEFITS = 50;

/**
 * Lists the types the derived value uses, so the description shows their shape.
 * @typedef {import('./summary.js').Summary} Summary
 * @typedef {import('./summary.js').LineResult} LineResult
 * @typedef {import('./summary.js').Totals} Totals
 */

/** Reject a line beyond the limit, with the hint for the user interface. @param {number} count */
function requireRoom(count) {
  try {
    requireForm('command', 'addBenefit', count < MAX_BENEFITS, `at most ${MAX_BENEFITS} benefits`);
  } catch (err) {
    throw Object.assign(/** @type {Error} */ (err), { hintKey: 'maxBenefits' });
  }
}

/** Persisted state of the benefit tracking: the currency and the lines. */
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
  },
  invariants: {
    uniqueIds: {
      fields: ['benefits'],
      test(m) {
        const ids = m.benefits.map((b) => b.id);
        return ids.every((id) => id !== '') && new Set(ids).size === ids.length;
      },
      repair(m) {
        const seen = new Set();
        for (const b of m._v.benefits) {
          if (b.id === '' || seen.has(b.id)) b.id = uid();
          seen.add(b.id);
        }
      },
    },
  },
  commands: {
    addBenefit: command({
      returns: text(),
      run() {
        requireRoom(this.benefits.length);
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
  },
  derived: {
    /**
     * Amounts per line and totals of the hard and the soft benefits.
     * @this {import('./model.types.js').StateModel}
     * @returns {Summary}
     */
    summary() { return summarize(this.benefits); },
  },
}) {}
