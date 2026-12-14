/**
 * D.Mike — Geometry of filled areas between two edges (fill-geometry.js)
 *
 * Pure, no DOM. An area lies between a data series and a second edge (another
 * series or a constant). Polygons are computed in pixels, so they follow the
 * lines as drawn, also on a log axis.
 */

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
const ascending = (seg) => (seg.length > 1 && seg[0][0] > seg[seg.length - 1][0] ? [...seg].reverse() : seg);

/**
 * Reader of an edge over intervals visited from left to right; no point of the
 * edge lies inside an interval. At a vertical step each interval reads its own side.
 * @param {Segment|number} edge
 * @returns {(u: number, v: number) => [number, number]} y at both ends of the interval
 */
function edgeReader(edge) {
  if (typeof edge === 'number') return () => [edge, edge];
  let i = 0;
  return (u, v) => {
    while (i < edge.length - 2 && edge[i + 1][0] <= u) i++;
    const [x0, y0] = edge[i];
    const [x1, y1] = edge[i + 1];
    const at = (/** @type {number} */ x) => y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    return [at(u), at(v)];
  };
}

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
  const edges = [a, ...(typeof b === 'number' ? [] : [b])];
  const lo = Math.max(range[0], ...edges.map((e) => e[0][0]));
  const hi = Math.min(range[1], ...edges.map((e) => e[e.length - 1][0]));
  if (!(lo < hi)) return;
  const inner = edges.flatMap((e) => e.map((p) => p[0])).filter((x) => x > lo && x < hi);
  const cuts = [...new Set([lo, ...inner, hi])].sort((x, y) => x - y);

  /** @type {{ side: 'above'|'below', a: Point[], b: Point[] }|null} */
  let run = null;
  const close = () => {
    if (run) out[run.side].push([...run.a, ...run.b.reverse()]);
    run = null;
  };
  const add = (/** @type {Point[]} */ pa, /** @type {Point[]} */ pb) => {
    const gap = pb[0][1] - pa[0][1] + pb[1][1] - pa[1][1];
    if (gap === 0) { close(); return; }
    const side = gap > 0 ? 'above' : 'below';
    if (run?.side !== side) { close(); run = { side, a: [], b: [] }; }
    for (const [line, pts] of /** @type {[Point[], Point[]][]} */ ([[run.a, pa], [run.b, pb]])) {
      const last = line[line.length - 1];
      if (!last || last[0] !== pts[0][0] || last[1] !== pts[0][1]) line.push(pts[0]);
      line.push(pts[1]);
    }
  };

  const readA = edgeReader(a);
  const readB = edgeReader(b);
  for (let i = 1; i < cuts.length; i++) {
    const [u, v] = [cuts[i - 1], cuts[i]];
    const [a0, a1] = readA(u, v);
    const [b0, b1] = readB(u, v);
    const [d0, d1] = [b0 - a0, b1 - a1];
    if (d0 * d1 < 0) {
      const t = d0 / (d0 - d1);
      /** @type {Point} */
      const cross = [u + (v - u) * t, a0 + (a1 - a0) * t];
      add([[u, a0], cross], [[u, b0], cross]);
      add([cross, [v, a1]], [cross, [v, b1]]);
    } else {
      add([[u, a0], [v, a1]], [[u, b0], [v, b1]]);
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
