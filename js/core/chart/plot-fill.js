/**
 * D.Mike — Plot area fill: pure geometry and stop editing (plot-fill.js)
 *
 * No DOM. A fill is `{ mode: 'solid', color }` or a gradient
 * `{ mode: 'gradient', anchor: 'area'|'x'|'y', angle, stops: [{ pos, color }] }`.
 * `resolvePlotFill` turns a stored fill into what the renderer draws; unusable
 * stored state is healed on read, nothing is written back.
 */

export const PLOT_FILL_MIN_STOPS = 2;
export const PLOT_FILL_MAX_STOPS = 10;

/** @typedef {{x: number, y: number, w: number, h: number}} Rect */
/** @typedef {{x1: number, y1: number, x2: number, y2: number}} Line */
/** @typedef {{pos: number, color: string}} Stop */

/**
 * Parse `#rgb`, `#rrggbb`, `rgb()` or `rgba()` into [r, g, b, a].
 * @param {any} color
 * @returns {number[]|null} null for anything else
 */
function parseColor(color) {
  if (typeof color !== 'string') return null;
  const c = color.trim().toLowerCase();
  let m = /^#([0-9a-f]{3})$/.exec(c);
  if (m) return [...m[1]].map((h) => parseInt(h + h, 16)).concat(1);
  m = /^#([0-9a-f]{6})$/.exec(c);
  if (m) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)).concat(1);
  m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(c);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
  return null;
}

/** @param {number[]} p @returns {string} */
const formatColor = (p) => `rgba(${p[0]},${p[1]},${p[2]},${p[3]})`;

/** Round to 3 decimals, keeps colour strings short. */
const r3 = (v) => Math.round(v * 1000) / 1000;

/**
 * Colour between two colours; unparseable colours yield the nearer stop's colour.
 * @param {string} a
 * @param {string} b
 * @param {number} t 0…1
 * @returns {string}
 */
function mixColor(a, b, t) {
  const pa = parseColor(a);
  const pb = parseColor(b);
  if (!pa || !pb) return t < 0.5 ? a : b;
  return formatColor(pa.map((v, i) => r3(v + (pb[i] - v) * t)));
}

/**
 * Gradient line through the centre of a rectangle in direction (cos θ, sin θ)
 * (SVG y points down; 0° = left to right, 90° = top to bottom). The half length
 * `(w·|cos θ| + h·|sin θ|) / 2` lets the corners reach offsets 0 and 1, like
 * CSS `linear-gradient`.
 * @param {Rect} rect
 * @param {number} angle degrees
 * @returns {Line}
 */
export function gradientLine(rect, angle) {
  const th = (angle * Math.PI) / 180;
  const dx = Math.cos(th);
  const dy = Math.sin(th);
  const half = (rect.w * Math.abs(dx) + rect.h * Math.abs(dy)) / 2;
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  return { x1: cx - dx * half, y1: cy - dy * half, x2: cx + dx * half, y2: cy + dy * half };
}

/**
 * What to draw for a stored fill.
 * @param {any} fill
 * @param {{rect: Rect, xScale: (v:number)=>number, yScale: (v:number)=>number,
 *   numeric: {x: boolean, y: boolean}, range: {x: number[], y: number[]}}} view
 * @returns {null | {color: string} | {line: Line, stops: {offset: number, color: string}[]}}
 */
export function resolvePlotFill(fill, view) {
  if (!fill || typeof fill !== 'object') return null;
  if (fill.mode === 'solid') return typeof fill.color === 'string' ? { color: fill.color } : null;
  if (fill.mode !== 'gradient') return null;
  // Defaults on read, never written back: no anchor = area, no angle = 90.
  const anchor = fill.anchor ?? 'area';
  if (anchor !== 'area' && anchor !== 'x' && anchor !== 'y') return null;
  if (!Array.isArray(fill.stops)) return null;
  const valid = fill.stops.filter((s) => s && typeof s.color === 'string' && Number.isFinite(s.pos));

  /** Area geometry; `stopsIn` already usable. */
  const areaResult = (angle, usable, evenly) => {
    if (usable.length === 0) return null;
    if (usable.length < PLOT_FILL_MIN_STOPS) return { color: usable[0].color };
    const n = usable.length;
    return {
      line: gradientLine(view.rect, angle),
      stops: usable.map((s, i) => ({ offset: evenly ? i / (n - 1) : s.pos, color: s.color })),
    };
  };
  const sorted = (list) => list.map((s, i) => [s, i]).sort((p, q) => p[0].pos - q[0].pos || p[1] - q[1]).map((p) => p[0]);

  if (anchor === 'area') {
    const angle = fill.angle === undefined || fill.angle === null ? 90 : fill.angle;
    if (!Number.isFinite(angle)) return null;
    return areaResult(angle, sorted(valid.filter((s) => s.pos >= 0 && s.pos <= 1)), false);
  }
  if (!view.numeric[anchor]) {
    return areaResult(anchor === 'x' ? 0 : 90, valid, true);
  }
  const scale = anchor === 'x' ? view.xScale : view.yScale;
  const px = sorted(valid)
    .map((s) => ({ p: scale(s.pos), color: s.color }))
    .filter((s) => Number.isFinite(s.p));
  if (px.length === 0) return null;
  const first = px[0].p;
  const last = px[px.length - 1].p;
  if (px.length < PLOT_FILL_MIN_STOPS || first === last) return { color: px[0].color };
  const { rect } = view;
  const line = anchor === 'x'
    ? { x1: first, y1: rect.y + rect.h / 2, x2: last, y2: rect.y + rect.h / 2 }
    : { x1: rect.x + rect.w / 2, y1: first, x2: rect.x + rect.w / 2, y2: last };
  return { line, stops: px.map((s) => ({ offset: (s.p - first) / (last - first) + 0, color: s.color })) };
}

/**
 * Start gradient for a colour: fades from the colour to fully transparent.
 * @param {string} color
 * @returns {{mode: 'gradient', color: string, anchor: 'area', angle: number, stops: Stop[]}}
 */
export function defaultGradient(color) {
  const p = parseColor(color);
  const clear = p ? formatColor([p[0], p[1], p[2], 0]) : 'rgba(0,0,0,0)';
  return {
    mode: 'gradient', color, anchor: 'area', angle: 90,
    stops: [{ pos: 0, color }, { pos: 1, color: clear }],
  };
}

/**
 * Relative place of a position in a range, 0 at its start and 1 at its end;
 * on a log axis measured on the log scale, as the axis draws it. There a
 * position ≤ 0 has no place: -Infinity.
 * @param {number} pos
 * @param {number[]} range [lo, hi]
 * @param {boolean} [log] log10 axis (range > 0)
 * @returns {number}
 */
export function posToUnit(pos, [lo, hi], log = false) {
  if (!log) return (pos - lo) / (hi - lo);
  return pos > 0 ? Math.log10(pos / lo) / Math.log10(hi / lo) : -Infinity;
}

/**
 * Position at a relative place of a range, the inverse of `posToUnit`.
 * @param {number} u
 * @param {number[]} range [lo, hi]
 * @param {boolean} [log] log10 axis (range > 0)
 * @returns {number}
 */
export function unitToPos(u, [lo, hi], log = false) {
  return log ? lo * (hi / lo) ** u : lo + u * (hi - lo);
}

/**
 * Add a stop in the middle of the largest gap, colour interpolated. Returns the
 * list unchanged (same array) at the maximum.
 * @param {Stop[]} stops sorted by pos
 * @param {boolean} [log] the positions lie on a log10 axis: gaps and middle are
 *   taken on its scale; stops ≤ 0 are not drawn there and bound no gap
 * @returns {Stop[]}
 */
export function addStop(stops, log = false) {
  if (stops.length >= PLOT_FILL_MAX_STOPS || stops.length < 2) return stops;
  const onLog = log && stops[stops.length - 2].pos > 0;
  const gap = (i) => {
    const [p, q] = [stops[i].pos, stops[i + 1].pos];
    if (!onLog) return q - p;
    return p > 0 ? Math.log10(q / p) : -1;
  };
  let at = 0;
  for (let i = 1; i < stops.length - 1; i++) if (gap(i) > gap(at)) at = i;
  const a = stops[at];
  const b = stops[at + 1];
  const pos = onLog ? Math.sqrt(a.pos) * Math.sqrt(b.pos) : (a.pos + b.pos) / 2;
  const added = { pos, color: mixColor(a.color, b.color, 0.5) };
  return [...stops.slice(0, at + 1), added, ...stops.slice(at + 1)];
}

/**
 * Remove the stop at `index`. Unchanged (same array) at the minimum.
 * @param {Stop[]} stops
 * @param {number} index
 * @returns {Stop[]}
 */
export function removeStop(stops, index) {
  if (stops.length <= PLOT_FILL_MIN_STOPS || index < 0 || index >= stops.length) return stops;
  return stops.filter((_, i) => i !== index);
}

/**
 * Move a stop to a new position; the list stays sorted (stable).
 * @param {Stop[]} stops
 * @param {number} index
 * @param {number} pos
 * @returns {{stops: Stop[], index: number}} index is the moved stop's new place
 */
export function moveStop(stops, index, pos) {
  const moved = { ...stops[index], pos };
  const rest = stops.filter((_, i) => i !== index);
  let at = rest.findIndex((s) => s.pos > pos);
  if (at < 0) at = rest.length;
  return { stops: [...rest.slice(0, at), moved, ...rest.slice(at)], index: at };
}

/**
 * Switch a fill's anchor and keep the picture: area positions 0…1 map onto the
 * axis range and back. Going to area sets the angle to 0 (from x) or 90 (from y).
 * Solid fills are returned unchanged. An empty source range (min == max)
 * spreads the stops evenly by their order; an empty target range puts them all
 * at its value — never NaN. On a log axis positions convert on its scale, so
 * the picture stays; a stop ≤ 0 is not drawn there and goes one range width
 * before the start.
 * @param {any} fill
 * @param {'area'|'x'|'y'} anchor
 * @param {{x: number[], y: number[]}} range visible data range per axis
 * @param {{x?: boolean, y?: boolean}} [log] axes with a log10 scale
 * @returns {any} a new fill
 */
export function convertAnchor(fill, anchor, range, log = {}) {
  if (!fill || fill.mode !== 'gradient' || fill.anchor === anchor) return fill;
  const from = fill.anchor;
  const span = (axis) => range[axis][1] - range[axis][0];
  const n = fill.stops.length;
  // An empty source range (min == max) has no relative positions: spread the
  // stops evenly by their order, as the renderer heals an unusable anchor.
  const even = from !== 'area' && !(Math.abs(span(from)) > 0);
  const toUnit = (pos, i) => {
    if (from === 'area') return pos;
    if (even) return n > 1 ? i / (n - 1) : 0;
    return Math.max(posToUnit(pos, range[from], log[from]), log[from] ? -1 : -Infinity);
  };
  const fromUnit = (u) => (anchor === 'area' ? u : unitToPos(u, range[anchor], log[anchor]));
  const out = { ...fill, anchor, stops: fill.stops.map((s, i) => ({ ...s, pos: fromUnit(toUnit(s.pos, i)) })) };
  if (anchor === 'area') out.angle = from === 'x' ? 0 : 90;
  return out;
}

/**
 * Step of a stop position input: 1 % of the area, or a tenth of the axis tick.
 * @param {{anchor: string}} fill
 * @param {{x: number, y: number}} tickStep
 * @returns {number}
 */
export function stopStep(fill, tickStep) {
  return fill.anchor === 'area' ? 0.01 : tickStep[fill.anchor] / 10;
}
