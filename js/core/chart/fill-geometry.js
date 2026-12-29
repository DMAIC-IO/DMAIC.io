/**
 * D.Mike — Geometry of filled areas between two edges (fill-geometry.js)
 *
 * Pure, no DOM. An area lies between a data series and a second edge (another
 * series or a constant). Polygons are computed in pixels, so they follow the
 * lines as drawn, also on a log axis.
 */

import { edgePieces } from '../../engines/area-between.js';

/** @typedef {[number, number]} Point */
/** @typedef {Point[]} Segment  connected points, x ascending or descending */

/**
 * The series an area refers to. The reference is the series `key` (stable when
 * the user renames the series); fills stored before keys hold the series name,
 * so a reference that matches no key falls back to the name. A series renamed
 * through the editor label keeps its module name in `sourceName`: a name
 * reference written before the rename matches it last, so a reference that
 * resolves by key or shown name today never resolves elsewhere.
 * @param {any[]} series
 * @param {string|undefined} ref
 * @returns {any|undefined}
 */
export function findSeries(series, ref) {
  return series.find((s) => (s.key ?? s.name) === ref)
    ?? series.find((s) => s.name === ref)
    ?? series.find((s) => s.sourceName !== undefined && s.sourceName === ref);
}

/**
 * The x range of a series, or `null` when x runs back and forth.
 * @param {number[]} xs
 * @returns {[number, number]|null}
 */
function monotoneRange(xs) {
  const x = xs.filter(Number.isFinite);
  let up = true;
  let down = true;
  for (let i = 1; i < x.length; i++) {
    if (x[i] < x[i - 1]) up = false;
    if (x[i] > x[i - 1]) down = false;
  }
  if (!up && !down) return null;
  return up ? [x[0], x[x.length - 1]] : [x[x.length - 1], x[0]];
}

/**
 * The x limits of an area in data values; open sides are infinite, reversed
 * limits are swapped.
 * @param {{ xMin?: number|null, xMax?: number|null }} fill
 * @returns {[number, number]}
 */
export function fillRange({ xMin, xMax }) {
  const lo = xMin ?? -Infinity;
  const hi = xMax ?? Infinity;
  return lo <= hi ? [lo, hi] : [hi, lo];
}

/**
 * Why an area cannot be drawn, judged by the data alone.
 * @param {any} fill
 * @param {any[]} series
 * @returns {null|'missing'|'hidden'|'order'|'noOverlap'}
 */
export function fillProblem(fill, series) {
  const edges = [findSeries(series, fill.series)];
  if (fill.to === 'series') edges.push(findSeries(series, fill.toSeries));
  if (edges.some((s) => !s)) return 'missing';
  if (edges.some((s) => s.visible === false)) return 'hidden';
  const ranges = edges.map((s) => monotoneRange(s.x));
  if (ranges.some((r) => r === null)) return 'order';
  const all = [...ranges, fillRange(fill)];
  const lo = Math.max(...all.map((r) => r[0]));
  const hi = Math.min(...all.map((r) => r[1]));
  return lo < hi ? null : 'noOverlap';
}

/** @param {Segment} seg @returns {Segment} x ascending */
export const ascending = (seg) => (seg.length > 1 && seg[0][0] > seg[seg.length - 1][0] ? [...seg].reverse() : seg);

/**
 * Areas between one segment and one other edge, appended to `out`.
 * Neighbouring pieces on the same side share one polygon: separate polygons
 * would show seams when they are semi-transparent.
 * @param {Segment} a
 * @param {Segment|number} b
 * @param {[number, number]} range
 * @param {{ above: Point[][], below: Point[][] }} out
 */
function fillSegment(a, b, range, out) {
  /** @type {{ side: 'above'|'below', a: Point[], b: Point[] }|null} */
  let run = null;
  const close = () => {
    if (run) out[run.side].push([...run.a, ...run.b.reverse()]);
    run = null;
  };
  for (const { u, v, a: [a0, a1], b: [b0, b1] } of edgePieces(a, b, range)) {
    const gap = b0 - a0 + b1 - a1;
    if (gap === 0) { close(); continue; }
    const side = gap > 0 ? 'above' : 'below';
    if (run?.side !== side) { close(); run = { side, a: [], b: [] }; }
    for (const [line, from, to] of /** @type {[Point[], number, number][]} */ ([[run.a, a0, a1], [run.b, b0, b1]])) {
      const last = line[line.length - 1];
      if (!last || last[0] !== u || last[1] !== from) line.push([u, from]);
      line.push([v, to]);
    }
  }
  close();
}

/**
 * Polygons between edge `a` and edge `b`, split by the side `a` lies on.
 * @param {Segment[]} a
 * @param {Segment[]|number} b segments, or the y of a constant edge
 * @param {[number, number]|null} range x limits, in either order
 * @returns {{ above: Point[][], below: Point[][] }}
 */
export function fillPolygons(a, b, range) {
  /** @type {{ above: Point[][], below: Point[][] }} */
  const out = { above: [], below: [] };
  /** @type {[number, number]} */
  const limits = range ? [Math.min(...range), Math.max(...range)] : [-Infinity, Infinity];
  const usable = (/** @type {Segment[]} */ list) => list.filter((s) => s.length > 1).map(ascending);
  const others = typeof b === 'number' ? [b] : usable(b);
  for (const seg of usable(a)) for (const other of others) fillSegment(seg, other, limits, out);
  return out;
}
