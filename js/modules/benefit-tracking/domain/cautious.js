/**
 * D.Mike — Benefit tracking: the cautious value.
 *
 * A benefit linked to a goal of the project charter is scaled to the
 * unfavourable limit of the confidence interval of the current value:
 * factor = (baseline − limit) / (baseline − current). For a reduction the
 * upper limit is the unfavourable one, for an increase the lower one. The
 * charter is read live and never copied. While something is missing there is a
 * reason instead of a number. Pure, except for the reader.
 */
import { realizedQuantityOf } from './monthly.js';
import { parseInterval, parseValue } from './goal-values.js';

/** The module that owns the goals. */
export const CHARTER = 'project-charter';

/** @typedef {import('../../../core/source-reader.js').Source} Source */
/** @typedef {import('./model.types.js').StateFields['benefits'][number]} Benefit */
/** @typedef {'baseline'|'current'|'target'|'interval'} GoalValue */
/** @typedef {{ id: string, description?: string, metric?: string, baseline?: string, currentValue?: string, confidenceInterval?: string, targetValue?: string }} Goal */

/**
 * The cautious value of one line.
 *
 * @typedef {object} CautiousLine
 * @property {string} id  id of the line
 * @property {'ok'|'notLinked'|'goalUnread'|'goalMissing'|'valuesMissing'|'valuesUnreadable'|'noDirection'|'intervalMismatch'|'noImprovement'|'quantityMissing'} status  ok, or why there is no value
 * @property {Array<'baseline'|'current'|'target'|'interval'>} missing  entries of the goal that are empty
 * @property {Array<'baseline'|'current'|'target'|'interval'>} unreadable  entries of the goal that are no number or no interval
 * @property {'decrease'|'increase'|null} direction  what counts as an improvement, from baseline to target
 * @property {number|null} baseline  value at the start of the project
 * @property {number|null} current  value measured last
 * @property {number|null} limit  unfavourable limit of the interval
 * @property {number|null} factor  part of the improvement left at the limit
 * @property {number|null} quantity  cautious quantity per year
 * @property {number|null} amount  cautious amount per year
 */

/**
 * The cautious total of one kind of benefit.
 *
 * @typedef {object} CautiousTotal
 * @property {number|null} amount  sum of the cautious amounts, null while a line has none
 * @property {number} open  lines with a value per unit but without a cautious amount
 */

/**
 * Cautious values per line and per kind.
 *
 * @typedef {object} Cautious
 * @property {CautiousLine[]} lines  one entry per line, in display order
 * @property {CautiousTotal} hard  cautious total of the hard benefits
 * @property {CautiousTotal} soft  cautious total of the soft benefits
 */

/**
 * The goals of one charter; `unread` while its module is not loaded, null when it is gone.
 * @param {Source} src @param {string} instanceId @returns {Goal[]|'unread'|null}
 */
export function goalsOf(src, instanceId) {
  try {
    const goals = /** @type {any} */ (src.read(instanceId, { fields: ['goals'] }))?.goals;
    return Array.isArray(goals) ? goals : null;
  } catch (err) {
    return /** @type {any} */ (err)?.code === 'not_loaded' ? 'unread' : null;
  }
}

/**
 * What the texts of a goal say; `status` is ok when a factor exists.
 * @param {Goal} goal @returns {Omit<CautiousLine, 'id'|'quantity'|'amount'>}
 */
export function goalFactor(goal) {
  const texts = {
    baseline: goal.baseline ?? '', current: goal.currentValue ?? '', target: goal.targetValue ?? '', interval: goal.confidenceInterval ?? '',
  };
  const baseline = parseValue(texts.baseline);
  const current = parseValue(texts.current);
  const target = parseValue(texts.target, { comparison: true });
  const interval = parseInterval(texts.interval);
  const read = { baseline, current, target, interval };
  const names = /** @type {GoalValue[]} */ (Object.keys(texts));
  const missing = names.filter((n) => texts[n].trim() === '');
  const unreadable = names.filter((n) => texts[n].trim() !== '' && read[n] === null);
  const result = { missing, unreadable, direction: null, baseline, current, limit: null, factor: null };
  if (missing.length > 0) return { ...result, status: 'valuesMissing' };
  if (baseline === null || current === null || target === null || interval === null) return { ...result, status: 'valuesUnreadable' };
  if (target === baseline) return { ...result, status: 'noDirection' };
  /** @type {'decrease'|'increase'} */
  const direction = target < baseline ? 'decrease' : 'increase';
  const limit = direction === 'decrease' ? interval[1] : interval[0];
  const known = { ...result, direction, limit };
  if (current < interval[0] || current > interval[1]) return { ...known, status: 'intervalMismatch' };
  if (direction === 'decrease' ? current >= baseline : current <= baseline) return { ...known, status: 'noImprovement' };
  return { ...known, status: 'ok', factor: (baseline - limit) / (baseline - current) };
}

/** A line without a goal to read. @param {CautiousLine['status']} status @returns {Omit<CautiousLine, 'id'|'quantity'|'amount'>} */
const without = (status) => ({ status, missing: [], unreadable: [], direction: null, baseline: null, current: null, limit: null, factor: null });

/** @param {Benefit} b @param {Source} src @returns {Omit<CautiousLine, 'id'|'quantity'|'amount'>} */
function goalOf(b, src) {
  const link = b.goal ?? null;
  if (link === null) return without('notLinked');
  const goals = goalsOf(src, link.instanceId);
  if (goals === 'unread') return without('goalUnread');
  const goal = goals?.find((g) => g.id === link.goalId);
  return goal ? goalFactor(goal) : without('goalMissing');
}

/** @param {Benefit} b @param {Source} src @returns {CautiousLine} */
function lineOf(b, src) {
  const goal = goalOf(b, src);
  const { factor } = goal;
  const realized = realizedQuantityOf(b);
  if (factor === null) return { id: b.id, ...goal, quantity: null, amount: null };
  if (realized === null) return { id: b.id, ...goal, status: 'quantityMissing', quantity: null, amount: null };
  // A loss stays as it is: scaled, it would look smaller.
  const quantity = realized > 0 ? realized * factor : realized;
  return { id: b.id, ...goal, quantity, amount: b.unitValue === null ? null : quantity * b.unitValue };
}

/**
 * The cautious values of all lines and the totals of both kinds.
 * @param {ReadonlyArray<Benefit>} benefits @param {Source} src @returns {Cautious}
 */
export function computeCautious(benefits, src) {
  const lines = benefits.map((b) => lineOf(b, src));
  /** @param {'hard'|'soft'} kind @returns {CautiousTotal} */
  const total = (kind) => {
    const amounts = lines.filter((_, i) => benefits[i].kind === kind && benefits[i].unitValue !== null).map((l) => l.amount);
    const known = amounts.filter((a) => a !== null);
    const open = amounts.length - known.length;
    return { amount: open > 0 || known.length === 0 ? null : known.reduce((a, b) => a + b, 0), open };
  };
  return { lines, hard: total('hard'), soft: total('soft') };
}
