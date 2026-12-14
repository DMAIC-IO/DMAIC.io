/**
 * D.Mike — Helpers shared by the regression course widgets (widgets/regression-shared.js)
 *
 * Used by `regression-plot` (lesson 2) and `fit-plot` (lesson 3): the pixel
 * ratio that keeps residual squares square on screen, the square shape itself,
 * the point stepper index and the clamp of a pivot slope.
 * Pure functions; only measurePixelRatio reads the DOM it is given.
 */

import { pivotSlopeRange } from '../regression-data.js';

const POINT_COLOR = 'var(--color-accent)';
const tint = (color, pct) => `color-mix(in srgb, ${color} ${pct}%, transparent)`;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
/** Steppers add decimals; keep the stored values on their grid. */
export const tidy = (v) => Math.round(v * 1e6) / 1e6;

/**
 * Data x-units per data y-unit of equal screen length, read from the chart's
 * plot-area clip rectangle.
 * @param {Element|null} root widget root
 * @param {string} chartSelector container of the chart inside root
 * @param {{xMin: number, xMax: number, yMin: number, yMax: number}} box axis ranges
 * @returns {number} NaN when the chart is not rendered
 */
export function measurePixelRatio(root, chartSelector, box) {
  if (!root || !root.querySelector) return NaN;
  const rect = root.querySelector(`${chartSelector} clipPath rect`);
  if (!rect) return NaN;
  const w = Number(rect.getAttribute('width'));
  const h = Number(rect.getAttribute('height'));
  if (!(w > 0 && h > 0)) return NaN;
  return (h / (box.yMax - box.yMin)) / (w / (box.xMax - box.xMin));
}

/**
 * Square on a vertical residual from (x, ŷ) to (x, y), drawn to the right.
 * @param {number} x
 * @param {number} yHat foot of the residual
 * @param {number} y data point
 * @param {number} ratio data x-units per data y-unit (measurePixelRatio)
 * @param {string} key data-shape-key
 * @returns {object} scatter `rect` shape
 */
export function squareShape(x, yHat, y, ratio, key) {
  return {
    kind: 'rect', x0: x, x1: x + Math.abs(y - yHat) * ratio, y0: yHat, y1: y,
    fill: tint(POINT_COLOR, 18), stroke: tint(POINT_COLOR, 60), strokeWidth: 1, key,
  };
}

/**
 * Next index of the point stepper; −1 means nothing is selected.
 * @param {number} selected
 * @param {number} n number of points
 * @param {-1|1} dir
 * @returns {number}
 */
export function cycleIndex(selected, n, dir) {
  if (selected < 0) return dir > 0 ? 0 : n - 1;
  return (selected + dir + n) % n;
}

/**
 * Pivot slope on the stepper grid, clamped to what the right handle can reach
 * inside yRange and, when given, to a lesson's span.
 * @param {{meanX: number, meanY: number}} stats
 * @param {number} b
 * @param {[number, number]} yRange
 * @param {[number, number]} [span]
 * @returns {number}
 */
export function clampPivotSlope(stats, b, yRange, span) {
  let [lo, hi] = pivotSlopeRange(stats, yRange);
  if (span) {
    lo = Math.max(lo, span[0]);
    hi = Math.min(hi, span[1]);
  }
  return clamp(tidy(b), lo, hi);
}
