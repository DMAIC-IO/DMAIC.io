/**
 * D.Mike — common range of stacked chart strips on a log10 axis (strip-range.js)
 *
 * Strips of one figure (types `multi-vari`, `gage-run-chart`) are read against
 * each other, so they share scale and range: the module takes both from all
 * strips and hands them to each (`logY`, `sharedYMin`, `sharedYMax`). Pure.
 */

/**
 * Positive range of all measurements, and how many a log axis leaves out.
 * @param {Iterable<Iterable<number>>} lists - the measurements of every cell of every strip
 * @returns {{ min: number, max: number, skipped: number, usable: boolean }}
 *   `usable` is false without a positive value: the axis stays linear
 */
export function logStripRange(lists) {
  let min = Infinity;
  let max = -Infinity;
  let skipped = 0;
  for (const values of lists) {
    for (const v of values) {
      if (!Number.isFinite(v)) continue;
      if (v <= 0) { skipped++; continue; }
      if (v < min) min = v;
      if (v > max) max = v;
    }
  }
  return { min, max, skipped, usable: max > 0 };
}

/**
 * Path through points in order; one without a place on the axis interrupts it.
 * @param {{ x: number, y: number }[]} points - y in pixels, not finite without a place
 * @returns {string} SVG path data, empty without a drawable point
 */
export function brokenPath(points) {
  let d = '';
  let pen = false;
  for (const { x, y } of points) {
    if (!Number.isFinite(y)) { pen = false; continue; }
    d += `${pen ? 'L' : 'M'}${x},${y}`;
    pen = true;
  }
  return d;
}
