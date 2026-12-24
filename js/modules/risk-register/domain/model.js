/**
 * D.Mike — Risk register: model.
 *
 * One line per risk to the project: category, probability, impact, measure,
 * person and status. Levels and the matrix are derived. No DOM, no i18n.
 *
 * Stored: `{ _schema, risks }`.
 */
import { defineModel, command, list, object, text, oneOf, idOf } from '../../../core/model.js';
import { requireForm } from '../../../core/validate.js';
import { uid } from '../../../core/uid.js';
import { assess } from './assessment.js';

/** Most risks a register takes. */
export const MAX_RISKS = 50;

/**
 * Lists the types the derived value uses, so the description shows their shape.
 * @typedef {import('./assessment.js').Assessment} Assessment
 * @typedef {import('./assessment.js').RiskResult} RiskResult
 * @typedef {import('./assessment.js').Cell} Cell
 */

/** Reject a risk beyond the limit, with the hint for the user interface. @param {number} count */
function requireRoom(count) {
  try {
    requireForm('command', 'addRisk', count < MAX_RISKS, `at most ${MAX_RISKS} risks`);
  } catch (err) {
    throw Object.assign(/** @type {Error} */ (err), { hintKey: 'maxRisks' });
  }
}

/** Persisted state of the risk register: the risks. */
export class State extends defineModel({
  version: '1.0',
  fields: {
    /** the risks in display order; an empty probability or impact means not rated yet */
    risks: list(object({
      id: text(),
      name: text(),
      category: oneOf(['solution', 'implementation', 'acceptance']),
      probability: oneOf(['', 'low', 'medium', 'high']),
      impact: oneOf(['', 'low', 'medium', 'high']),
      measure: text(),
      // Optional: a call or a project without them stays valid and unchanged;
      // missing counts as not rated, like ''.
      residualProbability: oneOf(['', 'low', 'medium', 'high'], { optional: true }),
      residualImpact: oneOf(['', 'low', 'medium', 'high'], { optional: true }),
      owner: text(),
      status: oneOf(['open', 'closed']),
    }), { maxCount: 50 }),
  },
  invariants: {
    uniqueIds: {
      fields: ['risks'],
      test(m) {
        const ids = m.risks.map((r) => r.id);
        return ids.every((id) => id !== '') && new Set(ids).size === ids.length;
      },
      repair(m) {
        const seen = new Set();
        for (const r of m._v.risks) {
          if (r.id === '' || seen.has(r.id)) r.id = uid();
          seen.add(r.id);
        }
      },
    },
  },
  commands: {
    addRisk: command({
      returns: text(),
      run() {
        requireRoom(this.risks.length);
        const id = uid();
        this.risks.push({ id, name: '', category: 'solution', probability: '', impact: '', measure: '', owner: '', status: 'open' });
        return id;
      },
    }),
    removeRisk: command({
      params: { riskId: idOf('risks') },
      run({ riskId }) { this.risks = this.risks.filter((r) => r.id !== riskId); },
    }),
  },
  derived: {
    /**
     * Level per risk, the matrix and the numbers of the open risks.
     * @this {import('./model.types.js').StateModel}
     * @returns {Assessment}
     */
    assessment() { return assess(this.risks); },
  },
}) {}
