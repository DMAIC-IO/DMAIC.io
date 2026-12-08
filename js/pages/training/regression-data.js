/**
 * D.Mike — Regression lesson data (regression-data.js)
 *
 * Least-squares line of the correlation course's dataset (height in cm on x,
 * EU shoe size on y), residuals and sums of squares of arbitrary lines, the
 * line handles and pivot slopes the lesson lets the learner move, the reverse
 * regression (x on y) drawn on the same axes, and the sum-of-squares curve
 * over the slope. A line is `{b, a}` with y = a + b·x.
 * Pure logic, no DOM, no chart.
 */

import { correlationStats } from './correlation-data.js';

/** Fixed x (cm) of the two line handles: the ends of the people's data range. */
export const HANDLE_X = [158, 192];

/** Slopes of the suggestion lines through the mean point (step 3). */
export const SUGGESTION_SLOPES = [0.12, 0.27, 0.42];

/**
 * Residuals yᵢ − (a + b·xᵢ) of a line.
 * @param {number[]} x
 * @param {number[]} y
 * @param {{b: number, a: number}} line
 * @returns {number[]}
 */
export function residualsFor(x, y, line) {
  return x.map((v, i) => y[i] - (line.a + line.b * v));
}

/**
 * Sum of squared residuals of a line.
 * @param {number[]} x
 * @param {number[]} y
 * @param {{b: number, a: number}} line
 * @returns {number}
 */
export function sseFor(x, y, line) {
  return residualsFor(x, y, line).reduce((s, e) => s + e * e, 0);
}

/**
 * Least-squares line and its parts. b, a, residuals, sse and sae are NaN for
 * n < 2 or when x has no spread.
 * @param {number[]} x
 * @param {number[]} y
 * @returns {{n: number, meanX: number, meanY: number, numerator: number, ssx: number, ssy: number, sx: number, sy: number, r: number, b: number, a: number, residuals: number[], sse: number, sae: number}}
 */
export function regressionStats(x, y) {
  const c = correlationStats(x, y);
  const defined = c.n >= 2 && c.ssx > 0;
  const b = defined ? c.numerator / c.ssx : NaN;
  const a = defined ? c.meanY - b * c.meanX : NaN;
  const residuals = defined ? residualsFor(x, y, { b, a }) : x.map(() => NaN);
  return {
    n: c.n,
    meanX: c.meanX,
    meanY: c.meanY,
    numerator: c.numerator,
    ssx: c.ssx,
    ssy: c.ssy,
    sx: c.sx,
    sy: c.sy,
    r: c.r,
    b,
    a,
    residuals,
    sse: defined ? residuals.reduce((s, e) => s + e * e, 0) : NaN,
    sae: defined ? residuals.reduce((s, e) => s + Math.abs(e), 0) : NaN,
  };
}

/**
 * Line through the two handles at HANDLE_X.
 * @param {number} yLeft y at HANDLE_X[0]
 * @param {number} yRight y at HANDLE_X[1]
 * @returns {{b: number, a: number}}
 */
export function lineThroughHandles(yLeft, yRight) {
  const b = (yRight - yLeft) / (HANDLE_X[1] - HANDLE_X[0]);
  return { b, a: yLeft - b * HANDLE_X[0] };
}

/**
 * Heights of a line at the two handles.
 * @param {{b: number, a: number}} line
 * @returns {[number, number]}
 */
export function handlesOf(line) {
  return [line.a + line.b * HANDLE_X[0], line.a + line.b * HANDLE_X[1]];
}

/**
 * Line with slope b through the mean point (x̄, ȳ).
 * @param {{meanX: number, meanY: number}} stats
 * @param {number} b
 * @returns {{b: number, a: number}}
 */
export function lineThroughMean(stats, b) {
  return { b, a: stats.meanY - b * stats.meanX };
}

/**
 * Slopes of a line through the mean whose right handle stays inside yRange.
 * @param {{meanX: number, meanY: number}} stats
 * @param {[number, number]} yRange
 * @returns {[number, number]}
 */
export function pivotSlopeRange(stats, yRange) {
  const run = HANDLE_X[1] - stats.meanX;
  return [(yRange[0] - stats.meanY) / run, (yRange[1] - stats.meanY) / run];
}

/**
 * Regression of x on y, drawn as y = a + b·x on the same axes. Passes the mean
 * point; NaN when x and y do not co-vary.
 * @param {{meanX: number, meanY: number, numerator: number, ssy: number}} stats
 * @returns {{b: number, a: number}}
 */
export function reverseLine(stats) {
  const b = stats.numerator !== 0 ? stats.ssy / stats.numerator : NaN;
  return { b, a: stats.meanY - b * stats.meanX };
}

/**
 * Sum of squares of lines through the mean, sampled over slopes.
 * @param {number[]} x
 * @param {number[]} y
 * @param {{meanX: number, meanY: number}} stats
 * @param {number} bMin
 * @param {number} bMax
 * @param {number} [steps=100] number of intervals (steps + 1 samples)
 * @returns {{b: number[], sse: number[]}}
 */
export function sseCurve(x, y, stats, bMin, bMax, steps = 100) {
  const b = [];
  const sse = [];
  for (let i = 0; i <= steps; i++) {
    const slope = bMin + ((bMax - bMin) * i) / steps;
    b.push(slope);
    sse.push(sseFor(x, y, lineThroughMean(stats, slope)));
  }
  return { b, sse };
}
