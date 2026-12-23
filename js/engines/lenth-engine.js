/**
 * D.Mike — Lenth Engine (lenth-engine.js)
 *
 * Limit for the effects of an unreplicated two-level design. Without error
 * degrees of freedom the noise is estimated from the effects themselves, on
 * the assumption that most of them are zero.
 *
 * Lenth, R. V. (1989): Quick and Easy Analysis of Unreplicated Factorials.
 * Technometrics 31(4), 469–473.
 *
 * No DOM, no state — all functions are stateless and testable.
 */

import { tInv } from './math-utils.js';

/** Fewest effects the method takes; with fewer it has less than one degree of freedom. */
export const MIN_EFFECTS = 3;

/** Share of the largest effect below which the estimated noise counts as none. */
const NO_NOISE = 1e-10;

/** @param {number[]} v @returns {number} */
function median(v) {
  const s = [...v].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/**
 * Pseudo standard error and margin of error of effects with equal variance.
 * @param {number[]} effects - all effects of the design, without the intercept
 * @param {number} alpha - significance level
 * @returns {{ pse: number, df: number, me: number }|null} an effect stands out
 *   when it is larger than `me`; null with too few effects or without noise
 */
export function lenth(effects, alpha) {
  if (effects.length < MIN_EFFECTS) return null;
  const sizes = effects.map(Math.abs);
  const s0 = 1.5 * median(sizes);
  const small = sizes.filter((c) => c < 2.5 * s0);
  const pse = small.length > 0 ? 1.5 * median(small) : 0;
  if (!(pse > NO_NOISE * Math.max(...sizes))) return null;
  const df = effects.length / 3;
  return { pse, df, me: tInv(1 - alpha / 2, df) * pse };
}
