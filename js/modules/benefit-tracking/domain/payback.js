/**
 * D.Mike — Benefit tracking: project costs and payback.
 *
 * Payback in months = one-off costs / (hard benefit per year − costs per year)
 * × 12, for the plan and for the result. Soft benefits never count. While
 * something is missing there is a reason instead of a number.
 * Pure, no DOM, no i18n.
 */
import { summarize } from './summary.js';

/** @typedef {import('./model.types.js').StateFields['benefits'][number]} Benefit */
/** @typedef {import('./model.types.js').StateFields['costs'][number]} Cost */
/** @typedef {'ok'|'noCosts'|'costsIncomplete'|'noBenefit'|'benefitIncomplete'|'notCovered'} PaybackStatus */

/**
 * Costs and payback of one side, plan or result.
 *
 * @typedef {object} PaybackSide
 * @property {number|null} once  sum of the one-off costs entered
 * @property {number|null} yearly  sum of the costs per year entered
 * @property {number|null} months  months until the one-off costs are recovered
 * @property {'ok'|'noCosts'|'costsIncomplete'|'noBenefit'|'benefitIncomplete'|'notCovered'} status  ok, or why there is no payback
 */

/**
 * Costs and payback, planned and realised.
 *
 * @typedef {object} Payback
 * @property {PaybackSide} planned  planned costs against the planned hard benefit
 * @property {PaybackSide} realized  actual costs against the realised hard benefit
 */

/** Sum of the amounts entered; null without any. @param {(number|null)[]} amounts @returns {number|null} */
function sum(amounts) {
  const known = amounts.filter((v) => v !== null);
  return known.length === 0 ? null : known.reduce((a, b) => a + b, 0);
}

/**
 * @param {ReadonlyArray<Cost>} costs
 * @param {'planned'|'actual'} column  the amounts to use
 * @param {(number|null)[]} benefits  hard amounts per year of the lines with a value; null where the quantity is missing
 * @returns {PaybackSide}
 */
function sideOf(costs, column, benefits) {
  const once = sum(costs.filter((c) => c.recurrence === 'once').map((c) => c[column]));
  const yearly = sum(costs.filter((c) => c.recurrence === 'yearly').map((c) => c[column]));
  const net = (sum(benefits) ?? 0) - (yearly ?? 0);
  /** @returns {PaybackStatus} the first reason that applies */
  const statusOf = () => {
    if (costs.length === 0) return 'noCosts';
    if (costs.some((c) => c[column] === null)) return 'costsIncomplete';
    if (benefits.length === 0) return 'noBenefit';
    if (benefits.includes(null)) return 'benefitIncomplete';
    return net > 0 ? 'ok' : 'notCovered';
  };
  const status = statusOf();
  return { once, yearly, months: status === 'ok' ? ((once ?? 0) / net) * 12 : null, status };
}

/**
 * Costs and payback for the plan and for the result.
 * @param {ReadonlyArray<Benefit>} benefits @param {ReadonlyArray<Cost>} costs @returns {Payback}
 */
export function computePayback(benefits, costs) {
  const { lines } = summarize(benefits.filter((b) => b.kind === 'hard' && b.unitValue !== null));
  return {
    planned: sideOf(costs, 'planned', lines.map((l) => l.planned)),
    realized: sideOf(costs, 'actual', lines.map((l) => l.realized)),
  };
}
