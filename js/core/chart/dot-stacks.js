/**
 * D.Mike — Dot plot math (dot-stacks.js)
 * Pure functions, no DOM: shared stack columns across several groups, and dot
 * size and count per dot for a given plot size. Used by types/dot-plot.js.
 */

import { niceNum } from './chart-core.js';

/** Automatic classes: dots stand on the exact values down to this share of the range. */
const EXACT_SHARE = 1 / 60;
/** Automatic classes: about this many columns over the range. */
const AUTO_COLUMNS = 40;
/** A given class width that would need more columns than this is not applied. */
export const MAX_COLUMNS = 500;
/** Smallest dot diameter in px before one dot stands for several values. */
export const MIN_DOT = 4;

/**
 * @typedef {{ at: number, lo: number, hi: number, counts: number[] }} StackColumn
 *   one stack position: centre, class limits, number of values per group
 * @typedef {{ width: number, exact: boolean, applied: boolean, columns: StackColumn[] }} Stacks
 */

/** Drops the float noise of `k * width` (0.30000000000000004). @param {number} v */
const tidy = (v) => Number(v.toPrecision(15));

/**
 * Sorted distinct values and their smallest distance; values closer than
 * 1e-9 of the range count as equal (0.1 + 0.2 and 0.3).
 * @param {number[]} values
 * @returns {{ distinct: number[], gap: number, range: number }}
 */
function spacing(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const range = sorted[sorted.length - 1] - sorted[0];
  const distinct = [sorted[0]];
  let gap = Infinity;
  for (const v of sorted) {
    const d = v - distinct[distinct.length - 1];
    if (d <= range * 1e-9) continue;
    distinct.push(v);
    gap = Math.min(gap, d);
  }
  return { distinct, gap, range };
}

/**
 * Stack columns shared by all groups, in ascending order; empty classes are
 * left out. Without a width the dots stand on the exact values if those are far
 * enough apart, else in classes of a 1/2/5 width centred on its multiples.
 *
 * @param {readonly { values: readonly number[] }[]} groups
 * @param {number|null} [binWidth] class width; automatic when empty
 * @returns {Stacks} `applied` is false when a given width needs too many columns
 */
export function stackColumns(groups, binWidth = null) {
  const all = groups.flatMap((g) => g.values.filter(Number.isFinite));
  const wanted = Number.isFinite(binWidth) && /** @type {number} */ (binWidth) > 0;
  if (all.length === 0) return { width: 1, exact: true, applied: true, columns: [] };
  const { distinct, gap, range } = spacing(all);
  const applied = !wanted || range / /** @type {number} */ (binWidth) <= MAX_COLUMNS;
  const manual = wanted && applied;
  const exact = !manual && (distinct.length === 1 || gap >= range * EXACT_SHARE);

  let width;
  if (manual) width = /** @type {number} */ (binWidth);
  else if (distinct.length === 1) width = 1;
  else width = exact ? gap : niceNum(range / AUTO_COLUMNS, true);

  /** @type {Map<number, StackColumn>} */
  const byIndex = new Map();
  /** Column index of a value: its place among the distinct values, or its class. @param {number} v */
  const indexOf = (v) => {
    // The tolerance keeps float noise (0.15 / 0.1 = 1.4999…) from moving a value on an edge down.
    if (!exact) return Math.floor(v / width + 0.5 + 1e-9);
    let lo = 0;
    let hi = distinct.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (distinct[mid] <= v) lo = mid; else hi = mid - 1;
    }
    return lo;
  };
  groups.forEach((g, gi) => {
    for (const v of g.values) {
      if (!Number.isFinite(v)) continue;
      const i = indexOf(v);
      let col = byIndex.get(i);
      if (!col) {
        const at = exact ? distinct[i] : tidy(i * width) + 0;
        col = {
          at,
          lo: exact ? at : tidy((i - 0.5) * width),
          hi: exact ? at : tidy((i + 0.5) * width),
          counts: groups.map(() => 0),
        };
        byIndex.set(i, col);
      }
      col.counts[gi]++;
    }
  });
  return { width, exact, applied, columns: [...byIndex.values()].sort((a, b) => a.at - b.at) };
}

/**
 * Stack columns for a log10 axis: the automatic columns of `stackColumns`,
 * built on the logarithms of the positive values. `width` is in decades.
 * @param {readonly { values: readonly number[] }[]} groups
 * @returns {Stacks}
 */
export function logStackColumns(groups) {
  const stacks = stackColumns(groups.map((g) => ({ values: g.values.filter((v) => v > 0).map(Math.log10) })));
  // 10 ** log10(v) misses v in the last digits.
  const back = (/** @type {number} */ v) => Number((10 ** v).toPrecision(12));
  return { ...stacks, columns: stacks.columns.map((c) => ({ ...c, at: back(c.at), lo: back(c.lo), hi: back(c.hi) })) };
}

/**
 * Smallest of 1, 2, 5, 10, 20 … with which `count` values need at most `maxDots` dots.
 * @param {number} count
 * @param {number} maxDots
 * @returns {number}
 */
function valuesPerDot(count, maxDots) {
  for (let decade = 1; ; decade *= 10) {
    for (const m of [1, 2, 5]) if (Math.ceil(count / (m * decade)) <= maxDots) return m * decade;
  }
}

/**
 * Dot diameter and number of values per dot, so that neighbouring columns do
 * not overlap and the tallest stack fits its row. Below `MIN_DOT` px one dot
 * stands for up to `perDot` values instead of shrinking further.
 *
 * @param {{ columnPx: number, rowPx: number, maxCount: number, maxSize: number }} room
 *   distance of two columns, usable row height, tallest stack, largest diameter
 * @returns {{ size: number, perDot: number }}
 */
export function dotLayout({ columnPx, rowPx, maxCount, maxSize }) {
  const top = Math.max(1, maxSize);
  const least = Math.min(MIN_DOT, top);
  const maxDots = Math.max(1, Math.floor(rowPx / least));
  const perDot = valuesPerDot(Math.max(1, maxCount), maxDots);
  const tallest = Math.ceil(Math.max(1, maxCount) / perDot);
  return { size: Math.max(least, Math.min(top, columnPx, rowPx / tallest)), perDot };
}
