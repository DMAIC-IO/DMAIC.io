/**
 * Test helper: an unreplicated 2^3 design with known effects, as a sheet with
 * the columns A, B, C and y.
 */
import { generatePolynomialTerms } from '../../js/engines/regression-engine.js';

/** Coded runs in standard order. */
export const RUNS = [-1, 1].flatMap((c) => [-1, 1].flatMap((b) => [-1, 1].map((a) => [a, b, c])));

/** Effects of the terms, in units of y. */
export const EFFECTS = Object.freeze({ A: 10, B: -6, C: 1, 'A·B': 4, 'A·C': 0.5, 'B·C': -0.8, 'A·B·C': 0.3 });

/** The response of a coded run. @param {number[]} run @returns {number} */
export const responseOf = ([a, b, c]) => 50 + (10 * a - 6 * b + c + 4 * a * b + 0.5 * a * c - 0.8 * b * c + 0.3 * a * b * c) / 2;

/**
 * The sheet of the design.
 * @param {number[][]} [levels] low and high value of each factor
 * @returns {Record<string, any[]>}
 */
export function twoCubed(levels = [[-1, 1], [-1, 1], [-1, 1]]) {
  const col = (/** @type {number} */ j) => RUNS.map((r) => levels[j][r[j] < 0 ? 0 : 1]);
  return { A: col(0), B: col(1), C: col(2), y: RUNS.map(responseOf) };
}

/**
 * The generated terms of degree 3 that are not wanted.
 * @param {string[]} [wanted]
 * @returns {string[]}
 */
export const excludedExcept = (wanted = Object.keys(EFFECTS)) => generatePolynomialTerms(
  ['A', 'B', 'C'].map((id) => ({ id, kind: 'continuous' })), 3,
).map((/** @type {any} */ t) => t.id).filter((/** @type {string} */ id) => !wanted.includes(id));
