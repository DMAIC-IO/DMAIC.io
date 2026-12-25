/**
 * Area between two edges over a common x range: one walk along both edges for
 * the drawing (polygons in pixels, `core/chart/fill-geometry.js`) and for the
 * size (in data units). Both edges are straight between their points. Pure, no DOM.
 */

/** @typedef {[number, number]} Point */
/** @typedef {Point[]} Segment  connected points, x ascending; equal neighbours are a vertical step */

/**
 * A stretch from `u` to `v` without a point or a crossing inside: both edges
 * are straight and `a` stays on one side of `b`.
 * @typedef {{ u: number, v: number, a: [number, number], b: [number, number] }} Piece  y at both ends
 */

/**
 * @typedef {object} AreaSize
 * @property {number} above  size of the parts where `a` is greater than `b`, never negative
 * @property {number} below  size of the parts where `a` is less than `b`, never negative
 * @property {number} net  `above − below`, the signed integral of `a − b`
 * @property {number} xFrom  start of the common x range
 * @property {number} xTo  end of the common x range
 */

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
 * The pieces between two edges from left to right; none without a common x range.
 * @param {Segment} a
 * @param {Segment|number} b a segment, or the y of a constant edge
 * @param {[number, number]} range x limits, ascending; open sides are infinite
 * @returns {Piece[]}
 */
export function edgePieces(a, b, range) {
  const edges = [a, ...(typeof b === 'number' ? [] : [b])];
  const lo = Math.max(range[0], ...edges.map((e) => e[0][0]));
  const hi = Math.min(range[1], ...edges.map((e) => e[e.length - 1][0]));
  if (!(lo < hi)) return [];
  const inner = edges.flatMap((e) => e.map((p) => p[0])).filter((x) => x > lo && x < hi);
  const cuts = [...new Set([lo, ...inner, hi])].sort((x, y) => x - y);

  /** @type {Piece[]} */
  const pieces = [];
  const readA = edgeReader(a);
  const readB = edgeReader(b);
  for (let i = 1; i < cuts.length; i++) {
    const [u, v] = [cuts[i - 1], cuts[i]];
    const [a0, a1] = readA(u, v);
    const [b0, b1] = readB(u, v);
    const [d0, d1] = [b0 - a0, b1 - a1];
    if (d0 * d1 < 0) {
      const t = d0 / (d0 - d1);
      const x = u + (v - u) * t;
      const y = a0 + (a1 - a0) * t;
      pieces.push({ u, v: x, a: [a0, y], b: [b0, y] }, { u: x, v, a: [y, a1], b: [y, b1] });
    } else {
      pieces.push({ u, v, a: [a0, a1], b: [b0, b1] });
    }
  }
  return pieces;
}

/**
 * Size of the area between two edges (trapezoidal rule, split at every
 * crossing). Summed from the differences of the edges, so a large offset of x
 * or y does not cost digits.
 * @param {Segment} a at least two points
 * @param {Segment|number} b at least two points, or a constant
 * @param {[number, number]} [range] x limits, ascending
 * @returns {AreaSize|null} `null` without a common x range
 */
export function areaBetween(a, b, range = [-Infinity, Infinity]) {
  const pieces = edgePieces(a, b, range);
  if (pieces.length === 0) return null;
  let above = 0;
  let below = 0;
  for (const p of pieces) {
    const size = ((p.a[0] - p.b[0] + (p.a[1] - p.b[1])) / 2) * (p.v - p.u);
    if (size > 0) above += size; else below -= size;
  }
  return { above, below, net: above - below, xFrom: pieces[0].u, xTo: pieces[pieces.length - 1].v };
}
