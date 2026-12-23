/**
 * D.Mike — Attribute capability engine (attribute-capability-engine.js)
 *
 * Capability from counts instead of measured values: defective units
 * (binomial) or defects per unit (Poisson). The interval of the rate is exact
 * (Clopper-Pearson or Garwood); PPM, yield and Z are transformations of the
 * rate, so their bounds are the transformed bounds of the rate.
 *
 * For defects the figures describe units without any defect: yield = e^−DPU.
 */

import { clopperPearsonCI, poissonRateCI } from './attribute-test-engine.js';
import { normalQuantilePrecise } from './normal-precise.js';

/** Shift of the Six Sigma convention, added to Z. */
const SIGMA_SHIFT = 1.5;

/**
 * A figure with its confidence bounds; Z may be infinite.
 * @typedef {object} Estimate
 * @property {number} value
 * @property {number} lower
 * @property {number} upper
 */

/**
 * @typedef {object} AttributeCapability
 * @property {'defectives'|'defects'} kind
 * @property {number} count  defective units or defects
 * @property {number} units  inspected units
 * @property {number} confidence  0 … 1
 * @property {Estimate} rate  share defective, or defects per unit
 * @property {Estimate} ppm  defective units per million
 * @property {Estimate} yield  share of good units
 * @property {Estimate} z  process Z
 * @property {Estimate} sigmaLevelShifted  Z + 1.5
 */

/**
 * Share of defective units for a rate, and its complement. Both are computed
 * directly, so neither loses digits when it is close to 0.
 * @param {'defectives'|'defects'} kind
 * @param {number} rate
 * @returns {{ bad: number, good: number }}
 */
function shares(kind, rate) {
  return kind === 'defectives'
    ? { bad: rate, good: 1 - rate }
    : { bad: -Math.expm1(-rate), good: Math.exp(-rate) };
}

/**
 * Z of a share, from the smaller tail; ±Infinity at 0 and 1.
 * @param {{ bad: number, good: number }} s
 * @returns {number}
 */
function zOf({ bad, good }) {
  if (bad <= 0) return Infinity;
  if (good <= 0) return -Infinity;
  return bad < good ? -normalQuantilePrecise(bad) : normalQuantilePrecise(good);
}

/**
 * Throws when the totals cannot come from an inspection.
 * @param {string} kind @param {number} count @param {number} units @param {number} confidence
 * @returns {void}
 */
function check(kind, count, units, confidence) {
  if (kind !== 'defectives' && kind !== 'defects') throw new Error('attributeCapability: unknown kind');
  if (!Number.isInteger(count) || count < 0) throw new Error('attributeCapability: count must be an integer ≥ 0');
  if (!Number.isFinite(units) || units <= 0) throw new Error('attributeCapability: units must be > 0');
  if (kind === 'defectives' && !Number.isInteger(units)) throw new Error('attributeCapability: units must be an integer');
  if (kind === 'defectives' && count > units) throw new Error('attributeCapability: more defectives than units');
  if (!(confidence > 0 && confidence < 1)) throw new Error('attributeCapability: confidence must be between 0 and 1');
}

/**
 * Capability figures from the totals of an inspection.
 * @param {{ kind: 'defectives'|'defects', count: number, units: number, confidence?: number }} input
 * @returns {AttributeCapability}
 * @throws {Error} when the totals are impossible
 */
export function attributeCapability({ kind, count, units, confidence = 0.95 }) {
  check(kind, count, units, confidence);
  const ci = kind === 'defectives'
    ? clopperPearsonCI(count, units, confidence)
    : poissonRateCI(count, units, confidence);
  const rate = { value: count / units, lower: ci.lower, upper: ci.upper };
  const at = { value: shares(kind, rate.value), lower: shares(kind, rate.lower), upper: shares(kind, rate.upper) };
  // A higher rate means a lower yield and Z: the bounds swap.
  const z = { value: zOf(at.value), lower: zOf(at.upper), upper: zOf(at.lower) };
  return {
    kind,
    count,
    units,
    confidence,
    rate,
    ppm: { value: at.value.bad * 1e6, lower: at.lower.bad * 1e6, upper: at.upper.bad * 1e6 },
    yield: { value: at.value.good, lower: at.upper.good, upper: at.lower.good },
    z,
    sigmaLevelShifted: { value: z.value + SIGMA_SHIFT, lower: z.lower + SIGMA_SHIFT, upper: z.upper + SIGMA_SHIFT },
  };
}

/**
 * Judge a rate against its maximum by the whole interval, not by the point value.
 * @param {Estimate} rate
 * @param {number} target  maximum in the unit of the rate
 * @returns {'met'|'missed'|'undecided'}
 */
export function judgeTarget(rate, target) {
  if (rate.upper <= target) return 'met';
  return rate.lower > target ? 'missed' : 'undecided';
}
