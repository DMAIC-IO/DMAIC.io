/**
 * chart-core.js — Pure math & SVG primitives for the D.Mike chart framework.
 * No DOM state, no side effects. All functions are stateless and testable in isolation.
 */

import { formatNumber, formatPercent } from '../number-format.js';

// ── Axis Ticks ───────────────────────────────────────────────────────

/**
 * Compute a "nice" rounded number for tick spacing.
 * @param {number} range - The data range
 * @param {boolean} round - true for tick spacing, false for range bounds
 * @returns {number}
 */
export function niceNum(range, round) {
  const exp = Math.floor(Math.log10(range));
  const frac = range / Math.pow(10, exp);
  let nice;
  if (round) {
    if (frac < 1.5) nice = 1;
    else if (frac < 3) nice = 2;
    else if (frac < 7) nice = 5;
    else nice = 10;
  } else if (frac <= 1) nice = 1;
    else if (frac <= 2) nice = 2;
    else if (frac <= 5) nice = 5;
    else nice = 10;
  return nice * Math.pow(10, exp);
}

/**
 * Generate evenly-spaced tick values for a given data range.
 * @param {number} dMin - Data minimum
 * @param {number} dMax - Data maximum
 * @param {number} [maxTicks=8] - Maximum number of ticks
 * @returns {{ ticks: number[], min: number, max: number, step: number }}
 */
export function generateTicks(dMin, dMax, maxTicks = 8) {
  let min = dMin;
  let max = dMax;
  if (min === max) { min -= 1; max += 1; }
  const range = niceNum(max - min, false);
  const step = niceNum(range / (maxTicks - 1), true);
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks = [];
  const precision = Math.max(0, -Math.floor(Math.log10(step)) + 1);
  for (let v = lo; v <= hi + step * 0.001; v += step) {
    ticks.push(parseFloat(v.toFixed(precision)));
  }
  return { ticks, min: lo, max: hi, step };
}

/** Target distance in pixels between two automatic ticks, per axis. */
export const TICK_SPACING_PX = Object.freeze({ x: 70, y: 40 });

/** A user step that would give more ticks than this is ignored (automatic ticks apply). */
export const MAX_STEP_TICKS = 50;

/** Automatic ticks never get closer than this many pixels when refining. */
const MIN_TICK_SPACING_PX = 20;

/** Automatic ticks refine their step until at least this many fit (spacing permitting). */
const MIN_AUTO_TICKS = 4;

/** Rounding to a nice step may leave at most this many times the targeted ticks. */
const MAX_TICK_DENSITY = 1.5;

/**
 * Next smaller nice step: 1 → 0.5, 5 → 2, 2 → 1 (each × 10ⁿ).
 * @param {number} step
 * @returns {number}
 */
function smallerNiceStep(step) {
  const exp = Math.floor(Math.log10(step));
  const frac = Math.round(step / Math.pow(10, exp));
  const next = frac >= 5 ? 2 : frac >= 2 ? 1 : 0.5;
  return clean(next * Math.pow(10, exp));
}

/**
 * Next larger nice step: 1 → 2, 2 → 5, 5 → 10 (each × 10ⁿ).
 * @param {number} step
 * @returns {number}
 */
function largerNiceStep(step) {
  const exp = Math.floor(Math.log10(step));
  const frac = Math.round(step / Math.pow(10, exp));
  const next = frac >= 5 ? 10 : frac >= 2 ? 5 : 2;
  return clean(next * Math.pow(10, exp));
}

/**
 * Number of decimal places needed to write a step exactly: starts at the
 * step's own magnitude (0.5 → 1, 1e-10 → 10), tolerance relative to the step.
 * @param {number} step - > 0
 * @returns {number}
 */
export function stepDecimals(step) {
  const d0 = Math.max(0, -Math.floor(Math.log10(step)));
  for (let d = d0; d < d0 + 15; d++) {
    const scaled = step * Math.pow(10, d);
    if (Math.abs(scaled - Math.round(scaled)) < 1e-6 * scaled) return d;
  }
  return d0 + 15;
}

/**
 * A computed tick value without float artefacts (12 significant digits), never `-0`.
 * @param {number} v
 * @returns {number}
 */
function clean(v) {
  const r = Number(v.toPrecision(12));
  return r === 0 ? 0 : r;
}

/** A step whose multiples in the range exceed this is not built (guards tiny steps). */
const MAX_BUILT_TICKS = 10 * 50;

/** Upper bound of refinement rounds in the automatic step search. */
const MAX_REFINE_ROUNDS = 20;

/**
 * Axis ends and tick values for a step: unpinned ends move outward to a
 * multiple of the step, pinned ends stay; ticks are the multiples inside.
 * @param {number} lo
 * @param {number} hi
 * @param {number} step
 * @param {boolean} pinLo
 * @param {boolean} pinHi
 * @returns {{ ticks: number[], min: number, max: number }}
 */
function ticksForStep(lo, hi, step, pinLo, pinHi) {
  const eps = 1e-9;
  const min = pinLo ? lo : clean(Math.floor(lo / step + eps) * step);
  const max = pinHi ? hi : clean(Math.ceil(hi / step - eps) * step);
  const first = Math.ceil(min / step - eps);
  const last = Math.floor(max / step + eps);
  const ticks = [];
  if (!Number.isFinite(last - first) || last - first > MAX_BUILT_TICKS) return { ticks, min, max };
  for (let k = first; k <= last; k++) ticks.push(clean(k * step));
  return { ticks, min, max };
}

/**
 * Count of step multiples inside [lo, hi] (no outward extension).
 * @param {number} lo
 * @param {number} hi
 * @param {number} step
 * @returns {number}
 */
function insideCount(lo, hi, step) {
  const eps = 1e-9;
  return Math.floor(hi / step + eps) - Math.ceil(lo / step - eps) + 1;
}

/**
 * Count of step multiples in the (possibly extended) range — without building them.
 * @param {number} lo
 * @param {number} hi
 * @param {number} step
 * @returns {number}
 */
function stepCount(lo, hi, step) {
  const eps = 1e-9;
  const a = Math.floor(lo / step + eps);
  const b = Math.ceil(hi / step - eps);
  return b - a + 1;
}

/**
 * Ticks of a linear axis for its visible range. Automatic: a nice step
 * (1, 2, 5 × 10ⁿ) for about one tick per `spacingPx`: one step coarser when
 * rounding the step and extending the ends left the ticks more than 1.5 times
 * as dense (and 4 ticks remain; not with `capDensity: false`, for axes that
 * do not label these ticks), refined while fewer than 4 ticks fit and the
 * spacing stays at least 20 px. A user `step` (> 0)
 * puts the ticks on its multiples, unless that gives more than
 * `MAX_STEP_TICKS` ticks (`stepIgnored: 'tooSmall'`) or fewer than 2 inside
 * the visible range (`'tooLarge'`) — then the automatic ticks apply.
 * Unpinned ends extend outward to a multiple of the step; pinned ends stay
 * exactly. A range that is empty up to float noise counts as one value.
 *
 * @param {number} lo - Visible minimum
 * @param {number} hi - Visible maximum
 * @param {{ lengthPx: number, spacingPx: number, pinLo?: boolean, pinHi?: boolean, step?: number|null, capDensity?: boolean }} opts
 * @returns {{ ticks: number[], min: number, max: number, step: number, stepIgnored: false|'tooSmall'|'tooLarge' }}
 */
export function linearTicks(lo, hi, { lengthPx, spacingPx, pinLo = false, pinHi = false, step = null, capDensity = true }) {
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return { ...generateTicks(lo, hi), stepIgnored: false };
  if (hi < lo) [lo, hi] = [hi, lo];
  if (hi - lo <= 1e-12 * Math.max(Math.abs(lo), Math.abs(hi))) {
    const mid = (lo + hi) / 2;
    lo = mid - 1; hi = mid + 1; pinLo = false; pinHi = false;
  }

  /** @type {false|'tooSmall'|'tooLarge'} */
  let stepIgnored = false;
  if (Number.isFinite(step) && step > 0) {
    if (insideCount(lo, hi, step) < 2) stepIgnored = 'tooLarge';
    // Cheap upper bound first, so a tiny step never builds a huge array.
    else if (stepCount(lo, hi, step) <= MAX_STEP_TICKS + 2) {
      const r = ticksForStep(lo, hi, step, pinLo, pinHi);
      if (r.ticks.length <= MAX_STEP_TICKS) return { ...r, step, stepIgnored };
      stepIgnored = 'tooSmall';
    } else stepIgnored = 'tooSmall';
  }

  const len = Number.isFinite(lengthPx) && lengthPx > 0 ? lengthPx : spacingPx * 7;
  const target = Math.max(1, len / spacingPx);
  let auto = niceNum((hi - lo) / target, true);
  let r = ticksForStep(lo, hi, auto, pinLo, pinHi);
  if (capDensity && (auto / (r.max - r.min)) * len < spacingPx / MAX_TICK_DENSITY) {
    const coarser = largerNiceStep(auto);
    const next = ticksForStep(lo, hi, coarser, pinLo, pinHi);
    if (next.ticks.length >= MIN_AUTO_TICKS) {
      auto = coarser;
      r = next;
    }
  }
  for (let round = 0; round < MAX_REFINE_ROUNDS && r.ticks.length < MIN_AUTO_TICKS; round++) {
    const finer = smallerNiceStep(auto);
    if (!(finer > 0) || !Number.isFinite(finer)) break;
    const next = ticksForStep(lo, hi, finer, pinLo, pinHi);
    if (next.ticks.length <= r.ticks.length || len / next.ticks.length < MIN_TICK_SPACING_PX) break;
    auto = finer;
    r = next;
  }
  return { ...r, step: auto, stepIgnored };
}

// ── Scales ───────────────────────────────────────────────────────────

/**
 * Create a linear mapping function: domain → range.
 * @param {number} domainMin
 * @param {number} domainMax
 * @param {number} rangeMin
 * @param {number} rangeMax
 * @returns {function(number): number}
 */
export function linearScale(domainMin, domainMax, rangeMin, rangeMax) {
  const dSpan = domainMax - domainMin || 1;
  const rSpan = rangeMax - rangeMin;
  return (val) => rangeMin + (val - domainMin) / dSpan * rSpan;
}

/**
 * Scale for one axis: maps data values to pixels and back.
 * `log10` maps `log10(v)` linearly; values <= 0 map to NaN (not drawable).
 * @param {'linear'|'log10'} type
 * @param {number} domainMin
 * @param {number} domainMax
 * @param {number} rangeMin
 * @param {number} rangeMax
 * @returns {{ map: function(number): number, invert: function(number): number }}
 */
export function makeScale(type, domainMin, domainMax, rangeMin, rangeMax) {
  if (type === 'log10') {
    const lMin = Math.log10(domainMin);
    const lin = linearScale(lMin, Math.log10(domainMax), rangeMin, rangeMax);
    const inv = linearScale(rangeMin, rangeMax, lMin, Math.log10(domainMax));
    return {
      map: (v) => (v > 0 ? lin(Math.log10(v)) : NaN),
      invert: (px) => 10 ** inv(px),
    };
  }
  return {
    map: linearScale(domainMin, domainMax, rangeMin, rangeMax),
    invert: linearScale(rangeMin, rangeMax, domainMin, domainMax),
  };
}

/**
 * Ticks for a log10 axis: powers of ten between the enclosing decades; below
 * two decades of data span the 2× and 5× multiples are added.
 * @param {number} dMin - smallest value, > 0
 * @param {number} dMax - largest value, >= dMin
 * @returns {{ ticks: number[], min: number, max: number, step: null }}
 */
export function generateLogTicks(dMin, dMax) {
  const eMin = Math.floor(Math.log10(dMin));
  let eMax = Math.ceil(Math.log10(dMax));
  if (eMax <= eMin) eMax = eMin + 1;
  const min = 10 ** eMin;
  const max = 10 ** eMax;
  const multiples = Math.log10(dMax / dMin) < 2 ? [1, 2, 5] : [1];
  const ticks = [];
  for (let e = eMin; e <= eMax; e++) {
    for (const m of multiples) {
      const v = Number((m * 10 ** e).toPrecision(12));
      if (v >= min && v <= max) ticks.push(v);
    }
  }
  return { ticks, min, max, step: null };
}

const SUPERSCRIPT = { '-': '⁻', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };

/**
 * Axis exponent marker, e.g. `×10⁶` or `×10⁻⁶`.
 * @param {number} exp - integer exponent
 * @returns {string}
 */
export function exponentMarker(exp) {
  return '×10' + String(exp).split('').map((c) => SUPERSCRIPT[c]).join('');
}

// ── Number Formatting ────────────────────────────────────────────────

/**
 * Throw when a formatter is called without a locale. There is deliberately no
 * default: a silent 'de' fallback made English tables show German numbers.
 * @param {string} fn - Name of the calling formatter (for the message).
 * @param {*} locale
 */
function requireLocale(fn, locale) {
  if (typeof locale !== 'string' || !locale) {
    throw new TypeError(`${fn}: locale is required ('de' | 'en'), got ${String(locale)}`);
  }
}

/**
 * Format a number with optional fixed decimals in the given locale.
 * @param {number} val
 * @param {number|null} [decimals=null] - null = auto precision
 * @param {string} locale - 'de' or 'en' (required — no default)
 * @returns {string}
 * @throws {TypeError} When no locale is given.
 */
export function formatNum(val, decimals = null, locale) {
  requireLocale('formatNum', locale);
  if (!Number.isFinite(val)) return String(val);
  if (decimals !== null && decimals !== undefined) {
    return formatNumber(val, locale, { decimals });
  }
  // Auto precision: 0 decimals from 1000 up, else 4 (≥ 1) or 3 significant digits.
  const rounded = Math.abs(val) >= 1000
    ? Number(val.toFixed(0))
    : parseFloat(val.toPrecision(Math.abs(val) >= 1 ? 4 : 3));
  if (/e/i.test(String(rounded))) return formatNumber(rounded, locale);
  const d = (String(rounded).split('.')[1] || '').length;
  return formatNumber(rounded, locale, { decimals: d });
}

/**
 * Format an axis tick: divide by 10^exp (when set), then format with the
 * given decimals. Rounds to 12 significant digits to drop floating noise.
 * @param {number} val
 * @param {{ dec: number|null, exp: number|null }} fmt
 * @param {string} locale - 'de' or 'en' (required)
 * @returns {string}
 */
export function formatAxisTick(val, fmt, locale) {
  const exp = fmt?.exp || 0;
  const v = exp ? Number((val / 10 ** exp).toPrecision(12)) : val;
  return formatNum(v, fmt?.dec ?? null, locale);
}

/**
 * Labels of an axis's ticks. Without fixed decimals (`fmt.dec`) each label
 * is the auto-formatted value; if auto rounding would change any tick's value
 * (e.g. 1000.5 → "1.001" next to 1001), every tick gets the decimals of the
 * step instead, so the labels stay exact and uniform.
 * @param {number[]} values - Tick values
 * @param {{ dec?: number|null, exp?: number|null }|null} fmt
 * @param {string} locale
 * @param {number|null|undefined} step - Tick step; unset keeps the auto labels
 * @returns {string[]}
 */
export function formatAxisTicks(values, fmt, locale, step) {
  const auto = values.map((v) => formatAxisTick(v, fmt, locale));
  if ((fmt?.dec ?? null) !== null || !(Number.isFinite(step) && step > 0)) return auto;
  const dec = stepDecimals(step / 10 ** (fmt?.exp || 0));
  if (dec === 0) return auto;
  const fixed = values.map((v) => formatAxisTick(v, { ...fmt, dec }, locale));
  const sep = formatNum(0.5, 1, locale).replace(/\d/g, '');
  const trim = (s) => (s.includes(sep) ? s.replace(/0+$/, '').replace(new RegExp(`\\${sep}$`), '') : s);
  return fixed.every((s, i) => trim(s) === auto[i]) ? auto : fixed;
}

/**
 * Format a share as a percentage in the given locale.
 *
 * Input is a **share (0…1)**, not a percent value: `formatPct(0.691, 1, 'de')`
 * → "69,1 %" (no-break space U+00A0, as `Intl.NumberFormat` yields),
 * `formatPct(0.691, 1, 'en')` → "69.1%". Callers holding a percent value
 * (0…100) divide by 100 first.
 *
 * @param {number} share - Share 0…1 (values above 1 are allowed: 12.3 → "1.230 %").
 * @param {number} decimals - Fixed number of fraction digits.
 * @param {string} locale - 'de' or 'en' (required — no default).
 * @returns {string} Formatted percent, or '—' for a non-finite share.
 * @throws {TypeError} When no locale is given.
 */
export function formatPct(share, decimals, locale) {
  requireLocale('formatPct', locale);
  if (!Number.isFinite(share)) return '—';
  return formatPercent(share, locale, decimals);
}

// ── SVG Helpers ──────────────────────────────────────────────────────

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * Create an SVG element with attributes and optional parent.
 * @param {string} tag - SVG tag name
 * @param {Object} [attrs] - Attribute key/value pairs
 * @param {SVGElement} [parent] - If given, appends the element
 * @returns {SVGElement}
 */
export function svgEl(tag, attrs, parent) {
  const el = document.createElementNS(SVG_NS, tag);
  if (attrs) {
    for (const k in attrs) {
      if (Object.prototype.hasOwnProperty.call(attrs, k)) {
        el.setAttribute(k, attrs[k]);
      }
    }
  }
  if (parent) parent.appendChild(el);
  return el;
}

/**
 * Create an SVG <text> element.
 * @param {string} text - Text content
 * @param {Object} [attrs] - Attributes
 * @param {SVGElement} [parent]
 * @returns {SVGTextElement}
 */
export function svgText(text, attrs, parent) {
  const el = svgEl('text', attrs, parent);
  el.textContent = text;
  return el;
}

// ── Color Utilities ──────────────────────────────────────────────────

/**
 * Parse an rgba() or rgb() string into components.
 * @param {string} str - e.g. 'rgba(44,95,138,0.8)'
 * @returns {{ r: number, g: number, b: number, a: number }}
 */
export function parseRGBA(str) {
  const m = str.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+))?\s*\)/);
  if (!m) return { r: 100, g: 100, b: 100, a: 1 };
  return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a: m[4] !== undefined ? Number(m[4]) : 1 };
}

/**
 * Stringify RGBA components back to CSS.
 * @param {{ r: number, g: number, b: number, a: number }} c
 * @returns {string}
 */
export function rgbaStr(c) {
  return `rgba(${c.r},${c.g},${c.b},${c.a.toFixed(2)})`;
}

/**
 * Resolve a CSS value (including custom properties) to a computed color.
 * Reads from the document at call time — never cached. With `host` (the
 * chart's container, in the document), the value resolves in its scope, so
 * variables a module sets on its own container apply.
 * @param {string} value - CSS color or custom property like 'var(--color-chart-1)'
 * @param {HTMLElement|null} [host] - element whose scope the variables come from
 * @returns {string} Computed color string
 */
export function resolveColor(value, host = null) {
  if (!value || typeof value !== 'string') return 'rgb(100,100,100)';
  // If it doesn't contain var(, treat as literal
  if (!value.includes('var(')) return value;
  const temp = document.createElement('div');
  temp.style.color = value;
  // No box: the probe never shifts the host's layout.
  temp.style.display = 'none';
  (host?.isConnected ? host : document.body).appendChild(temp);
  const resolved = getComputedStyle(temp).color;
  temp.remove();
  return resolved;
}

/**
 * Read the full chart color sequence from CSS custom properties.
 * @returns {string[]} Array of 10 resolved color strings
 */
export function getChartColors() {
  const styles = getComputedStyle(document.documentElement);
  const colors = [];
  for (let i = 1; i <= 10; i++) {
    colors.push(styles.getPropertyValue(`--color-chart-${i}`).trim());
  }
  return colors;
}

// ── Data Utilities ───────────────────────────────────────────────────

/**
 * Compute min/max extent for a given axis across all series.
 * @param {Array} series - Array of series objects with x/y arrays
 * @param {string} axis - 'x' or 'y'
 * @returns {{ min: number, max: number }}
 */
export function dataExtent(series, axis) {
  // A loop, not Math.min(...vals): spreading >~120k values overflows the
  // stack. Same semantics as Math.min/max: ToNumber, any NaN gives NaN.
  let min = Infinity;
  let max = -Infinity;
  let any = false;
  series.forEach((s) => {
    for (const v of s[axis] || []) {
      const n = Number(v);
      any = true;
      if (n < min || Number.isNaN(n)) min = Number.isNaN(min) ? min : n;
      if (n > max || Number.isNaN(n)) max = Number.isNaN(max) ? max : n;
    }
  });
  if (!any) return { min: 0, max: 1 };
  return { min, max };
}

// ── Line Dash Patterns ──────────────────────────────────────────────

/**
 * Convert a dash style name to an SVG stroke-dasharray value.
 * @param {string} style - 'solid' | 'dash' | 'dot' | 'dashdot' | 'longdash'
 * @param {number} [width=2] - Stroke width (scales the pattern)
 * @returns {string} SVG stroke-dasharray value, or 'none' for solid
 */
export function dashArray(style, width = 2) {
  switch (style) {
    case 'dash':     return `${width * 4},${width * 2.5}`;
    case 'dot':      return `${width},${width * 2}`;
    case 'dashdot':  return `${width * 4},${width * 2},${width},${width * 2}`;
    case 'longdash': return `${width * 8},${width * 3}`;
    default:         return 'none';
  }
}

// ── Marker Symbols ──────────────────────────────────────────────────

/**
 * Draw a marker symbol at (cx, cy) inside an SVG parent.
 * @param {SVGElement} parent
 * @param {string} symbol - 'circle'|'square'|'diamond'|'triangle'|'triangle-down'|'cross'|'star'
 * @param {number} cx
 * @param {number} cy
 * @param {number} r - Radius
 * @param {string} fill
 * @param {string} stroke
 * @param {number} strokeWidth
 * @param {Object} [extraAttrs]
 * @returns {SVGElement}
 */
export function drawMarker(parent, symbol, cx, cy, r, fill, stroke, strokeWidth, extraAttrs) {
  const sw = strokeWidth !== undefined ? strokeWidth : 1.5;
  const attrs = extraAttrs || {};

  switch (symbol) {
    case 'square':
      return svgEl('rect', Object.assign({
        x: cx - r, y: cy - r, width: r * 2, height: r * 2,
        fill, stroke, 'stroke-width': sw
      }, attrs), parent);

    case 'diamond': {
      const d = `M${cx},${cy - r * 1.2}L${cx + r * 1.2},${cy}L${cx},${cy + r * 1.2}L${cx - r * 1.2},${cy}Z`;
      return svgEl('path', Object.assign({ d, fill, stroke, 'stroke-width': sw }, attrs), parent);
    }

    case 'triangle': {
      const h = r * 1.2;
      const d = `M${cx},${cy - h}L${cx + h},${cy + h * 0.7}L${cx - h},${cy + h * 0.7}Z`;
      return svgEl('path', Object.assign({ d, fill, stroke, 'stroke-width': sw }, attrs), parent);
    }

    case 'triangle-down': {
      const h = r * 1.2;
      const d = `M${cx},${cy + h}L${cx + h},${cy - h * 0.7}L${cx - h},${cy - h * 0.7}Z`;
      return svgEl('path', Object.assign({ d, fill, stroke, 'stroke-width': sw }, attrs), parent);
    }

    case 'cross': {
      const cr = r * 0.35;
      const d = `M${cx - cr},${cy - r}L${cx + cr},${cy - r}L${cx + cr},${cy - cr}` +
                `L${cx + r},${cy - cr}L${cx + r},${cy + cr}L${cx + cr},${cy + cr}` +
                `L${cx + cr},${cy + r}L${cx - cr},${cy + r}L${cx - cr},${cy + cr}` +
                `L${cx - r},${cy + cr}L${cx - r},${cy - cr}L${cx - cr},${cy - cr}Z`;
      return svgEl('path', Object.assign({ d, fill, stroke, 'stroke-width': sw }, attrs), parent);
    }

    case 'star': {
      const pts = [];
      for (let i = 0; i < 10; i++) {
        const rad = (i % 2 === 0) ? r * 1.1 : r * 0.5;
        const ang = Math.PI / 2 + i * Math.PI / 5;
        pts.push(`${(cx - Math.cos(ang) * rad).toFixed(2)},${(cy - Math.sin(ang) * rad).toFixed(2)}`);
      }
      return svgEl('polygon', Object.assign({
        points: pts.join(' '), fill, stroke, 'stroke-width': sw
      }, attrs), parent);
    }

    default: // circle
      return svgEl('circle', Object.assign({
        cx, cy, r, fill, stroke, 'stroke-width': sw
      }, attrs), parent);
  }
}

// ── Error Bar Resolution ────────────────────────────────────────────

/**
 * Resolve an error bar value to an absolute data coordinate.
 * @param {string} mode - 'absolute' | 'relative' | 'percent'
 * @param {number} baseVal - The data point value
 * @param {number} errVal - The error value
 * @param {number} direction - +1 or -1
 * @returns {number|null}
 */
export function resolveError(mode, baseVal, errVal, direction) {
  if (errVal === null || errVal === undefined) return null;
  switch (mode) {
    case 'absolute': return errVal;
    case 'relative': return baseVal + direction * Math.abs(errVal);
    case 'percent':  return baseVal + direction * Math.abs(baseVal * errVal / 100);
    default: return null;
  }
}

// ── Hatch Patterns ──────────────────────────────────────────────────

/**
 * A resolved colour without its transparency, for hatching over a fill of the
 * same colour. A colour without a readable alpha comes back as it is.
 * @param {string} color
 * @returns {string}
 */
export function opaqueColor(color) {
  const c = String(color).trim();
  if (/^#[0-9a-f]{8}$/i.test(c)) return c.slice(0, 7);
  return /^rgba?\(\s*\d+\s*,/i.test(c) ? rgbaStr({ ...parseRGBA(c), a: 1 }) : c;
}

/**
 * Create an SVG <pattern> element for hatching.
 * @param {SVGDefsElement} defs
 * @param {string} id - Unique pattern ID
 * @param {Object} config - { pattern, patternColor, patternSolidity, color }
 * @returns {SVGPatternElement}
 */
export function createPattern(defs, id, config) {
  const size = 8;
  const pat = svgEl('pattern', {
    id, patternUnits: 'userSpaceOnUse', width: size, height: size
  }, defs);

  let lineColor;
  if (config.patternColor) {
    lineColor = config.patternColor;
  } else {
    const c = parseRGBA(config.color || 'rgba(100,100,100,1)');
    c.a = 1;
    lineColor = rgbaStr(c);
  }
  const sw = config.patternSolidity ? config.patternSolidity * 2 : 0.8;

  switch (config.pattern) {
    case '/':
      svgEl('line', { x1: 0, y1: size, x2: size, y2: 0, stroke: lineColor, 'stroke-width': sw }, pat);
      break;
    case '\\':
      svgEl('line', { x1: 0, y1: 0, x2: size, y2: size, stroke: lineColor, 'stroke-width': sw }, pat);
      break;
    case '-':
      svgEl('line', { x1: 0, y1: size / 2, x2: size, y2: size / 2, stroke: lineColor, 'stroke-width': sw }, pat);
      break;
    case '|':
      svgEl('line', { x1: size / 2, y1: 0, x2: size / 2, y2: size, stroke: lineColor, 'stroke-width': sw }, pat);
      break;
    case 'x':
      svgEl('line', { x1: 0, y1: size, x2: size, y2: 0, stroke: lineColor, 'stroke-width': sw }, pat);
      svgEl('line', { x1: 0, y1: 0, x2: size, y2: size, stroke: lineColor, 'stroke-width': sw }, pat);
      break;
    case '+':
      svgEl('line', { x1: 0, y1: size / 2, x2: size, y2: size / 2, stroke: lineColor, 'stroke-width': sw }, pat);
      svgEl('line', { x1: size / 2, y1: 0, x2: size / 2, y2: size, stroke: lineColor, 'stroke-width': sw }, pat);
      break;
    case '.':
      svgEl('circle', { cx: size / 2, cy: size / 2, r: sw, fill: lineColor }, pat);
      break;
  }

  return pat;
}

/** Longest label of a sample on the axis, in characters. */
const SAMPLE_LABEL_MAX = 16;

/**
 * Tick texts of an axis that counts samples but shows a label per sample:
 * the label of the sample at each tick, shortened, `''` between samples.
 * @param {string[]} labels one per point
 * @param {number[]} ticks sample numbers
 * @param {number} [offset] sample number before the first point
 * @returns {string[]}
 */
export function sampleLabels(labels, ticks, offset = 0) {
  return ticks.map((v) => {
    const text = (Number.isInteger(v) && labels[v - offset - 1]) || '';
    return text.length > SAMPLE_LABEL_MAX ? `${text.slice(0, SAMPLE_LABEL_MAX - 1)}…` : text;
  });
}
