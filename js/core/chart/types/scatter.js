/**
 * scatter.js — Scatter plot chart type for the D.Mike chart framework.
 * Supports: multiple series, 7 marker symbols, connecting lines,
 * error bars (X/Y), error bands, per-point tooltips and text labels.
 */

import ChartBase from '../chart-base.js';
import { h } from '../../dom.js';
import {
  svgEl, drawMarker, dashArray, resolveError,
  dataExtent, formatNum, createPattern, getChartColors, opaqueColor
} from '../chart-core.js';
import { edCaption, edCheckboxRow, edRangeRow, edSelectRow } from '../chart-editor.js';
import { openColorPicker } from '../../color-picker.js';
import { edFillsSection } from '../fill-editor.js';
import { fillPolygons, fillProblem, fillRange, findSeries } from '../fill-geometry.js';

/** Line styles offered for a series' connecting line, in menu order. */
const CONNECT_LINE_DASHES = ['solid', 'dash', 'dot', 'dashdot', 'longdash'];

/** Drawn width (px) of a connecting line stored without one. */
const DEFAULT_CONNECT_WIDTH = 1.5;

/** Length (px) of the arrow head of a `shapes` segment. */
const ARROW_HEAD_LENGTH = 8;

/** Default stroke and width of a shape stored without them. */
const DEFAULT_SHAPE_STROKE = 'var(--color-text-secondary)';
const DEFAULT_SHAPE_WIDTH = 1.5;

/** Points a fitted line is drawn with on a log axis, where it is a curve. */
const FIT_LINE_STEPS = 120;

/** Pointer travel (px) from which a press on a marker is a drag, not a click. */
const POINT_DRAG_THRESHOLD = 4;


/** Scatter plot: several series, marker symbols, connecting lines, error bars and bands, labels. */
export default class ScatterChart extends ChartBase {
  /** @override */
  static editorKeys = [...ChartBase.editorKeys, 'fills'];

  /**
   * @param {HTMLElement} container
   * @param {Object} config
   * @param {Object} context
   */
  constructor(container, config, context) {
    const defaults = {
      series: [],
      fills: [],
    };
    super(container, Object.assign(defaults, config), context);
  }

  // ── Point roles: selectPoint / movePoint ─────────────────────────

  /** @override */
  _setupInteractions() {
    super._setupInteractions();
    this._onPointPointerDown = (ev) => this._startPointGesture(ev);
    this.container.addEventListener('pointerdown', this._onPointPointerDown);
  }

  /** @private @param {string} role @returns {boolean} */
  _hasRole(role) {
    return typeof this.config.onCommand === 'function' && (this.config.commandRoles || []).includes(role);
  }

  /**
   * Pointer down on a marker: below the threshold it is a click (`selectPoint`),
   * beyond it the marker follows the pointer (`movePoint`). Listeners for the
   * rest of the gesture sit on `window`, so a redraw cannot lose them. Without
   * a bound role nothing happens and the base zoom/pan stays untouched.
   * @private
   * @param {PointerEvent} ev
   */
  _startPointGesture(ev) {
    if (ev.button !== 0 || this._pointGesture) return;
    const canMove = this._hasRole('movePoint'), canSelect = this._hasRole('selectPoint');
    if (!canMove && !canSelect) return;
    const marker = ev.target.closest?.('[data-series][data-index]');
    if (!marker || !this._xScale || !this._yScale) return;
    const series = Number(marker.getAttribute('data-series'));
    const index = Number(marker.getAttribute('data-index'));
    const s = (this.config.series || [])[series];
    if (!s || !Number.isInteger(index)) return;
    // The base zoom/pan must not start on a marker.
    ev.preventDefault();
    ev.stopPropagation();
    // Scales and domains at gesture start: the preview redraw may rescale.
    const xInv = this._xScaleInv, yInv = this._yScaleInv;
    const xd = { ...this._xDomain }, yd = { ...this._yDomain };
    const px0 = this._xScale(s.x[index]), py0 = this._yScale(s.y[index]);
    const g = { sx: ev.clientX, sy: ev.clientY, moved: false, x: s.x[index], y: s.y[index] };
    const clamp = (v, d) => Math.max(d.min, Math.min(d.max, v));
    const round = (v, dec) => {
      const f = 10 ** (dec !== null && dec !== undefined ? dec : 2);
      return Math.round(v * f) / f;
    };
    const onMove = (e) => {
      const dx = e.clientX - g.sx, dy = e.clientY - g.sy;
      if (!g.moved && Math.hypot(dx, dy) < POINT_DRAG_THRESHOLD) return;
      g.moved = true;
      if (!canMove) return;
      g.x = round(clamp(xInv(px0 + dx), xd), this.config.xDragDec ?? this.config.xDec);
      g.y = round(clamp(yInv(py0 + dy), yd), this.config.yDragDec ?? this.config.yDec);
      this._pointPreview = { series, index, x: g.x, y: g.y };
      this.render();
    };
    const onUp = () => {
      if (!g.moved || !canMove) {
        this._endPointGesture();
        if (!g.moved && canSelect) this.config.onCommand('selectPoint', { series, index });
        return;
      }
      // The preview stays until the command is settled, so the marker does not jump back meanwhile.
      g.stop();
      this._pointGesture = null;
      const pv = this._pointPreview;
      const settle = () => {
        if (this._pointPreview !== pv) return;
        this._pointPreview = null;
        if (this._svg) this.render();
      };
      Promise.resolve(this.config.onCommand('movePoint', { series, index, x: g.x, y: g.y })).then(settle, settle);
    };
    const onCancel = () => this._endPointGesture(true);
    const onKey = (e) => { if (e.key === 'Escape') onCancel(); };
    g.stop = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('keydown', onKey);
    };
    this._pointGesture = g;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('keydown', onKey);
  }

  /** Remove the gesture listeners; with `redraw` the unchanged model is drawn again. @private */
  _endPointGesture(redraw = false) {
    const g = this._pointGesture;
    if (!g) return;
    g.stop();
    this._pointGesture = null;
    const hadPreview = !!this._pointPreview;
    this._pointPreview = null;
    if (redraw && hadPreview && this._svg) this.render();
  }

  /**
   * The series to draw: the model, with the dragged point at its preview position.
   * @private
   * @returns {object[]}
   */
  _drawSeries() {
    const series = this.config.series || [];
    const pv = this._pointPreview;
    if (!pv || !series[pv.series]) return series;
    return series.map((s, si) => {
      if (si !== pv.series) return s;
      const x = s.x.slice(), y = s.y.slice();
      x[pv.index] = pv.x;
      y[pv.index] = pv.y;
      return { ...s, x, y };
    });
  }

  /** @override */
  destroy() {
    this._endPointGesture();
    this.container.removeEventListener('pointerdown', this._onPointPointerDown);
    super.destroy();
  }

  // ── Abstract Implementation: Data Extent ─────────────────────────

  /** @override */
  _getDataExtent() {
    const series = (this.config.series || []).filter((s) => s.visible !== false);
    if (!series.length) return { xMin: 0, xMax: 1, yMin: 0, yMax: 1 };

    const xExt = dataExtent(series, 'x');
    const yExt = dataExtent(series, 'y');

    // Include error bars in extent
    series.forEach((s) => {
      const eb = s.errorBars;
      if (!eb || !eb.show) return;
      for (let i = 0; i < s.x.length; i++) {
        if (eb.yMode && eb.yMode !== 'none') {
          if (eb.yPlus && eb.yPlus[i] != null) {
            const yp = resolveError(eb.yMode, s.y[i], eb.yPlus[i], +1);
            if (yp !== null) yExt.max = Math.max(yExt.max, yp);
          }
          if (eb.yMinus && eb.yMinus[i] != null) {
            const ym = resolveError(eb.yMode, s.y[i], eb.yMinus[i], -1);
            if (ym !== null) yExt.min = Math.min(yExt.min, ym);
          }
        }
        if (eb.xMode && eb.xMode !== 'none') {
          if (eb.xPlus && eb.xPlus[i] != null) {
            const xp = resolveError(eb.xMode, s.x[i], eb.xPlus[i], +1);
            if (xp !== null) xExt.max = Math.max(xExt.max, xp);
          }
          if (eb.xMinus && eb.xMinus[i] != null) {
            const xm = resolveError(eb.xMode, s.x[i], eb.xMinus[i], -1);
            if (xm !== null) xExt.min = Math.min(xExt.min, xm);
          }
        }
      }
    });

    series.forEach(({ fitLine: f }) => {
      if (!f) return;
      for (const x of [f.xMin, f.xMax]) {
        const y = f.yMean + f.slope * (x - f.xMean);
        yExt.min = Math.min(yExt.min, y);
        yExt.max = Math.max(yExt.max, y);
      }
    });

    return { xMin: xExt.min, xMax: xExt.max, yMin: yExt.min, yMax: yExt.max };
  }

  /** @override Both axes may switch to log10. */
  _logAxes() {
    return { x: true, y: true };
  }

  /** @override Raw x or y values of the visible series. */
  _axisValues(axis) {
    return (this.config.series || []).filter((s) => s.visible !== false)
      .flatMap((s) => s[axis] || []);
  }

  /**
   * Whether point i of a series can be drawn on the current scales.
   * @private
   */
  _pointDrawable(s, i) {
    return this._isDrawable(s.x[i], 'x') && this._isDrawable(s.y[i], 'y');
  }

  // ── Filled Areas ─────────────────────────────────────────────────

  /**
   * Why an area cannot be drawn, `null` when it can.
   * @param {object} fill - entry of `config.fills`
   * @returns {null|'missing'|'hidden'|'order'|'noOverlap'}
   */
  _fillProblem(fill) {
    return fillProblem(fill, this.config.series || []);
  }

  /** Areas that are drawn, each with its index in `config.fills`. @private */
  _drawnFills() {
    return (this.config.fills || [])
      .map((fill, index) => ({ fill, index }))
      .filter(({ fill }) => !fill.hidden && !this._fillProblem(fill));
  }

  /**
   * Id of the hatching of an area, unique per chart.
   * @private
   * @param {number} index - of the area in `config.fills`
   * @param {boolean} [lower] - the part below of zone 'split'
   * @returns {string}
   */
  _fillPatternId(index, lower = false) {
    return `fill-pat-${this._uid}-${index}${lower ? '-below' : ''}`;
  }

  /** @override Filled areas and shape rectangles, below grid, lines and markers. */
  _renderUnderlay(group, xScale, yScale, plotArea, defs) {
    const top = plotArea.y;
    const bottom = plotArea.y + plotArea.h;
    const edge = (key) => this._lineSegments(findSeries(this.config.series, key), xScale, yScale);
    const xAt = (v) => {
      if (!Number.isFinite(v)) return v;
      return this._isDrawable(v, 'x') ? xScale(v) : -Infinity;
    };
    const second = (fill) => {
      if (fill.to === 'series') return edge(fill.toSeries);
      if (fill.to === 'top') return top;
      return fill.to === 'value' && this._isDrawable(fill.value, 'y') ? yScale(fill.value) : bottom;
    };
    this._drawnFills().forEach(({ fill, index }) => {
      const areas = fillPolygons(edge(fill.series), second(fill), fillRange(fill).map(xAt));
      ['above', 'below'].forEach((zone) => {
        if (fill.zone !== zone && (fill.zone === 'above' || fill.zone === 'below')) return;
        const lower = zone === 'below' && fill.zone === 'split';
        const color = this._color(lower ? fill.colorBelow || fill.color : fill.color);
        const pattern = lower ? fill.patternBelow : fill.pattern;
        const patternId = pattern && areas[zone].length ? this._fillPatternId(index, lower) : null;
        // Areas of zone 'all' share one pattern for both sides.
        if (patternId && !defs.querySelector(`#${patternId}`)) createPattern(defs, patternId, { pattern, patternColor: opaqueColor(color) });
        areas[zone].forEach((polygon) => {
          const points = polygon.map((p) => p.join(',')).join(' ');
          svgEl('polygon', { class: 'chart-fill', 'data-fill': index, 'data-zone': zone, points, fill: color, stroke: 'none' }, group);
          if (patternId) {
            svgEl('polygon', {
              class: 'chart-fill-pattern', 'data-fill': index, 'data-zone': zone, points, fill: `url(#${patternId})`, stroke: 'none',
            }, group);
          }
        });
      });
    });
    this._renderShapes(group, ['rect'], xScale, yScale);
  }

  /**
   * Draw the `config.shapes` of the given kinds (data coordinates, never part
   * of the data extent). Called twice: rectangles from the underlay, then
   * segments from the data layer; the data-layer call also draws every label.
   * @private
   * @param {SVGElement} group
   * @param {string[]} kinds - 'rect' and/or 'segment'
   * @param {function} xScale
   * @param {function} yScale
   */
  _renderShapes(group, kinds, xScale, yScale) {
    const shapes = Array.isArray(this.config.shapes) ? this.config.shapes : [];
    const drawable = (x, y) => this._isDrawable(x, 'x') && this._isDrawable(y, 'y');
    const labels = [];
    shapes.forEach((shape) => {
      if (!shape) return;
      const draw = kinds.includes(shape.kind);
      const common = {
        class: 'chart-shape', 'data-shape-kind': shape.kind, 'pointer-events': 'none',
        ...(shape.key ? { 'data-shape-key': shape.key } : {}),
      };
      const stroke = this._color(shape.stroke || DEFAULT_SHAPE_STROKE);
      const strokeWidth = shape.strokeWidth ?? DEFAULT_SHAPE_WIDTH;
      const da = dashArray(shape.dash || 'solid', strokeWidth);
      const dashAttrs = da !== 'none' ? { 'stroke-dasharray': da } : {};
      if (shape.kind === 'rect') {
        if (!drawable(shape.x0, shape.y0) || !drawable(shape.x1, shape.y1)) return;
        const xa = xScale(shape.x0), xb = xScale(shape.x1);
        const ya = yScale(shape.y0), yb = yScale(shape.y1);
        if (draw) svgEl('rect', {
          ...common, x: Math.min(xa, xb), y: Math.min(ya, yb),
          width: Math.abs(xb - xa), height: Math.abs(yb - ya),
          fill: shape.fill ? this._color(shape.fill) : 'none',
          stroke: shape.stroke ? stroke : 'none', 'stroke-width': strokeWidth, ...dashAttrs,
        }, group);
        if (shape.label) {
          labels.push({ text: shape.label, x: (xa + xb) / 2, y: Math.min(ya, yb) - 4 });
        }
      } else if (shape.kind === 'segment') {
        if (!drawable(shape.x0, shape.y0) || !drawable(shape.x1, shape.y1)) return;
        const x0 = xScale(shape.x0), y0 = yScale(shape.y0);
        const x1 = xScale(shape.x1), y1 = yScale(shape.y1);
        const g = draw ? svgEl('g', common, group) : null;
        if (draw) svgEl('line', { x1: x0, y1: y0, x2: x1, y2: y1, stroke, 'stroke-width': strokeWidth, ...dashAttrs }, g);
        if (draw && shape.arrow === 'end') {
          const angle = Math.atan2(y1 - y0, x1 - x0);
          const wing = (delta) => [
            x1 - ARROW_HEAD_LENGTH * Math.cos(angle + delta),
            y1 - ARROW_HEAD_LENGTH * Math.sin(angle + delta),
          ].join(',');
          svgEl('polygon', {
            points: `${x1},${y1} ${wing(Math.PI / 7)} ${wing(-Math.PI / 7)}`, fill: stroke, stroke: 'none',
          }, g);
        }
        if (shape.label) labels.push({ text: shape.label, x: (x0 + x1) / 2, y: (y0 + y1) / 2 - 4 });
      }
    });
    if (!kinds.includes('segment')) return;
    labels.forEach(({ text, x, y }) => svgEl('text', {
      class: 'chart-shape-label', x, y, 'text-anchor': 'middle',
      'font-size': `${this.config.tickSize}px`, fill: this._textColors().primary, 'pointer-events': 'none',
    }, group).textContent = text);
  }

  /**
   * Points of a series in pixels, as connected; a point that cannot be drawn
   * breaks the line into segments.
   * @private
   * @returns {[number, number][][]}
   */
  _lineSegments(s, xScale, yScale) {
    const segments = [[]];
    for (let i = 0; i < s.x.length; i++) {
      if (this._pointDrawable(s, i)) segments[segments.length - 1].push([xScale(s.x[i]), yScale(s.y[i])]);
      else segments.push([]);
    }
    return segments.filter((pts) => pts.length >= 2);
  }

  // ── Abstract Implementation: Render Data ─────────────────────────

  /** @override */
  _renderData(svg, plotGroup, xScale, yScale, xTick, yTick, plotArea, defs) {
    const series = this._drawSeries();
    const rawMs = this.config.markerSize;
    const markerR = (rawMs !== undefined && rawMs <= 0) ? 0 : (rawMs || 0) / 2 + 1;

    // 1) Error bands (filled polygons — behind everything)
    this._renderErrorBands(plotGroup, series, xScale, yScale, defs);

    // 2) Error bars (whiskers + caps)
    this._renderErrorBars(plotGroup, series, xScale, yScale);

    // 2b) Shape segments and all shape labels (rectangles live in the underlay)
    this._renderShapes(plotGroup, ['segment'], xScale, yScale);

    // 3) Connecting lines (background)
    this._renderConnectLines(plotGroup, series, xScale, yScale, false);

    // 4) Data markers
    this._renderMarkers(plotGroup, series, xScale, yScale, markerR, plotArea);

    // 5) Foreground connecting lines (above markers)
    this._renderConnectLines(plotGroup, series, xScale, yScale, true);

    // 6) Fitted lines
    this._renderFitLines(plotGroup, series, xScale, yScale);
  }

  /**
   * Fitted line of each visible series over its own x range. Straight in the
   * values, so a log axis bends it; what a log axis cannot show is left out.
   * @private
   */
  _renderFitLines(plotGroup, series, xScale, yScale) {
    const log = ['x', 'y'].some((axis) => this._axisScaleType(axis) === 'log10');
    const steps = log ? FIT_LINE_STEPS : 1;
    series.forEach((s) => {
      const f = s.fitLine;
      if (s.visible === false || !f) return;
      const points = [];
      for (let i = 0; i <= steps; i++) {
        const x = f.xMin + (f.xMax - f.xMin) * (i / steps);
        const y = f.yMean + f.slope * (x - f.xMean);
        if (this._isDrawable(x, 'x') && this._isDrawable(y, 'y')) points.push(`${xScale(x)},${yScale(y)}`);
      }
      if (points.length < 2) return;
      svgEl('polyline', {
        class: 'chart-fit-line', points: points.join(' '), fill: 'none', stroke: this._color(s.color),
        'stroke-width': 2, 'stroke-dasharray': dashArray('dash', 2), 'pointer-events': 'none',
      }, plotGroup);
    });
  }

  /**
   * Render error bands as filled polygons.
   * @private
   */
  _renderErrorBands(plotGroup, series, xScale, yScale, defs) {
    series.forEach((s, si) => {
      if (s.visible === false) return;
      const eb = s.errorBars;
      if (!eb || !eb.show || !eb.bandShow) return;
      if (!eb.yMode || eb.yMode === 'none') return;
      if (!eb.yPlus && !eb.yMinus) return;

      const topPts = [];
      const botPts = [];
      const yAt = (v) => yScale(this._isDrawable(v, 'y') ? v : this._axisEdgeMin('y'));
      for (let i = 0; i < s.x.length; i++) {
        if (!this._pointDrawable(s, i)) continue;
        const px = xScale(s.x[i]);
        const baseY = s.y[i];
        const ypv = eb.yPlus ? resolveError(eb.yMode, baseY, eb.yPlus[i], +1) : baseY;
        const ymv = eb.yMinus ? resolveError(eb.yMode, baseY, eb.yMinus[i], -1) : baseY;
        topPts.push(`${px},${yAt(ypv !== null ? ypv : baseY)}`);
        botPts.push(`${px},${yAt(ymv !== null ? ymv : baseY)}`);
      }
      if (!topPts.length) return;
      botPts.reverse();
      const polyPoints = topPts.concat(botPts).join(' ');

      // Fill
      svgEl('polygon', {
        points: polyPoints,
        fill: this._color(eb.bandColor || 'rgba(0,0,0,0.05)'),
        stroke: 'none'
      }, plotGroup);

      // Pattern overlay
      if (eb.bandPattern && eb.bandPattern !== '') {
        const patId = `errband-pat-${this._uid}-${si}`;
        createPattern(defs, patId, {
          pattern: eb.bandPattern,
          patternColor: eb.bandPatternColor,
          patternSolidity: eb.bandPatternSolidity,
          color: eb.bandColor || s.color
        });
        svgEl('polygon', {
          points: polyPoints,
          fill: `url(#${patId})`,
          stroke: 'none'
        }, plotGroup);
      }
    });
  }

  /**
   * Render error bars (whiskers + caps).
   * @private
   */
  _renderErrorBars(plotGroup, series, xScale, yScale) {
    series.forEach((s) => {
      if (s.visible === false) return;
      const eb = s.errorBars;
      if (!eb || !eb.show) return;
      const eColor = this._color(eb.color || s.color);
      const eWidth = eb.width || 1.2;
      const eCap = eb.capSize !== undefined ? eb.capSize : 4;

      // On a log axis a whisker end <= 0 is clipped to the axis edge and gets no cap,
      // since the cap would mark an end that is not the real one.
      const yAt = (v) => yScale(this._isDrawable(v, 'y') ? v : this._axisEdgeMin('y'));
      const xAt = (v) => xScale(this._isDrawable(v, 'x') ? v : this._axisEdgeMin('x'));
      const cap = (end, axis, attrs) => {
        if (this._isDrawable(end, axis)) svgEl('line', { class: 'chart-error-bar', ...attrs, stroke: eColor, 'stroke-width': eWidth }, plotGroup);
      };
      for (let i = 0; i < s.x.length; i++) {
        if (!this._pointDrawable(s, i)) continue;
        const cx = xScale(s.x[i]);
        const cy = yScale(s.y[i]);

        // Y error bars
        if (eb.yMode && eb.yMode !== 'none') {
          if (eb.yPlus && eb.yPlus[i] != null) {
            const end = resolveError(eb.yMode, s.y[i], eb.yPlus[i], +1);
            const yTop = yAt(end);
            svgEl('line', { class: 'chart-error-bar', x1: cx, y1: cy, x2: cx, y2: yTop, stroke: eColor, 'stroke-width': eWidth }, plotGroup);
            cap(end, 'y', { x1: cx - eCap, y1: yTop, x2: cx + eCap, y2: yTop });
          }
          if (eb.yMinus && eb.yMinus[i] != null) {
            const end = resolveError(eb.yMode, s.y[i], eb.yMinus[i], -1);
            const yBot = yAt(end);
            svgEl('line', { class: 'chart-error-bar', x1: cx, y1: cy, x2: cx, y2: yBot, stroke: eColor, 'stroke-width': eWidth }, plotGroup);
            cap(end, 'y', { x1: cx - eCap, y1: yBot, x2: cx + eCap, y2: yBot });
          }
        }

        // X error bars
        if (eb.xMode && eb.xMode !== 'none') {
          if (eb.xPlus && eb.xPlus[i] != null) {
            const end = resolveError(eb.xMode, s.x[i], eb.xPlus[i], +1);
            const xRight = xAt(end);
            svgEl('line', { class: 'chart-error-bar', x1: cx, y1: cy, x2: xRight, y2: cy, stroke: eColor, 'stroke-width': eWidth }, plotGroup);
            cap(end, 'x', { x1: xRight, y1: cy - eCap, x2: xRight, y2: cy + eCap });
          }
          if (eb.xMinus && eb.xMinus[i] != null) {
            const end = resolveError(eb.xMode, s.x[i], eb.xMinus[i], -1);
            const xLeft = xAt(end);
            svgEl('line', { class: 'chart-error-bar', x1: cx, y1: cy, x2: xLeft, y2: cy, stroke: eColor, 'stroke-width': eWidth }, plotGroup);
            cap(end, 'x', { x1: xLeft, y1: cy - eCap, x2: xLeft, y2: cy + eCap });
          }
        }
      }
    });
  }

  /**
   * Render connecting lines between points.
   * @private
   */
  _renderConnectLines(plotGroup, series, xScale, yScale, foregroundOnly = false) {
    series.forEach((s) => {
      if (s.visible === false) return;
      const cl = s.connectLine;
      if (!cl || !cl.show) return;
      if (Boolean(cl.foreground) !== foregroundOnly) return;
      if (s.x.length < 2) return;

      const da = dashArray(cl.dash || 'solid', cl.width || DEFAULT_CONNECT_WIDTH);
      this._lineSegments(s, xScale, yScale).forEach((pts) => {
        const lineAttrs = {
          points: pts.map((p) => p.join(',')).join(' '),
          fill: 'none',
          stroke: this._color(cl.color || s.color),
          'stroke-width': cl.width || DEFAULT_CONNECT_WIDTH
        };
        if (da !== 'none') lineAttrs['stroke-dasharray'] = da;
        svgEl('polyline', lineAttrs, plotGroup);
      });
    });
  }

  /**
   * Render data point markers and their labels; plotArea places labels inside the plot.
   * @private
   */
  _renderMarkers(plotGroup, series, xScale, yScale, markerR, plotArea) {
    series.forEach((s, si) => {
      if (s.visible === false) return;
      // Per-series markerSize overrides global
      if (s.markerSize !== undefined && s.markerSize <= 0) return;
      const baseR = s.markerSize !== undefined ? s.markerSize / 2 + 1 : markerR;
      const sizes = Array.isArray(s.sizes) ? s.sizes : null;
      if (!sizes && baseR <= 0) return;
      const sym = s.symbol || 'circle';
      const strokeC = this._color(s.stroke || 'var(--color-text-primary)');
      const strokeW = s.strokeWidth !== undefined ? s.strokeWidth : 1.5;

      for (let i = 0; i < s.x.length; i++) {
        if (!this._pointDrawable(s, i)) continue;
        const cx = xScale(s.x[i]);
        const cy = yScale(s.y[i]);
        const r = sizes
          ? (Number.isFinite(sizes[i]) && sizes[i] > 0 ? sizes[i] / 2 + 1 : 0)
          : baseR;
        if (r <= 0) continue;
        const fill = this._color(Array.isArray(s.colors) && s.colors[i] ? s.colors[i] : s.color);
        drawMarker(plotGroup, sym, cx, cy, r, fill, strokeC, strokeW,
          { 'data-series': si, 'data-index': i });
        const text = Array.isArray(s.labels) ? s.labels[i] : '';
        if (text) {
          // Right half: label left of the marker so it stays inside the plot.
          const left = cx > plotArea.x + plotArea.w / 2;
          svgEl('text', {
            class: 'chart-point-label', x: left ? cx - r - 4 : cx + r + 4, y: cy,
            'text-anchor': left ? 'end' : 'start', 'dominant-baseline': 'middle',
            'font-size': `${this.config.tickSize}px`, fill: this._textColors().primary,
            'pointer-events': 'none',
          }, plotGroup).textContent = text;
        }
      }
    });
  }

  // ── Abstract Implementation: Legend Items ────────────────────────

  /** @override */
  _getLegendItems() {
    const items = [];
    (this.config.series || []).forEach((s) => {
      // `name: ''` marks a helper line (diagonal, lower band edge): no entry.
      if (s.visible === false || s.name === '') return;
      const line = s.connectLine;
      // Drawn only as a line, without a marker colour: the legend shows the line.
      const lineOnly = line?.show && s.markerSize === 0 && s.color === 'transparent';
      items.push({
        ...(lineOnly ? {
          type: 'line',
          color: this._color(line.color || s.color),
          dash: line.dash,
          width: line.width || DEFAULT_CONNECT_WIDTH,
        } : {
          type: 'marker',
          color: s.color,
          stroke: this._color(s.stroke || 'var(--color-text-primary)'),
          strokeWidth: s.strokeWidth !== undefined ? s.strokeWidth : 1.5,
          symbol: s.symbol || 'circle',
        }),
        label: s.name || 'Series',
        // A series with a module key keeps its legend place and eye across renames;
        // the keys it had before (`legacyKeys`) still find what was stored under them.
        ...(s.key != null && { key: `s:${s.key}` }),
        ...(s.key != null && Array.isArray(s.legacyKeys) && { legacyKeys: s.legacyKeys.map((k) => `s:${k}`) }),
      });
    });
    this._drawnFills().filter(({ fill }) => fill.label).forEach(({ fill, index }) => {
      items.push({
        type: 'rect', color: fill.color, label: fill.label, kind: 'f',
        ...(fill.pattern && { patternId: this._fillPatternId(index) }),
      });
    });
    return items;
  }

  /** @override Named areas count for the legend width, drawn or not. */
  _getAllLegendLabels() {
    return [...super._getAllLegendLabels(), ...(this.config.fills || []).map((f) => f.label).filter(Boolean)];
  }

  // ── Abstract Implementation: Find Nearby ─────────────────────────

  /** @override */
  _findNearby(dataX, dataY, proximityPx) {
    const results = [];
    const series = this.config.series || [];
    const xScale = this._xScale;
    const yScale = this._yScale;
    if (!xScale || !yScale) return results;

    const mxPx = xScale(dataX);
    const myPx = yScale(dataY);

    series.forEach((s, si) => {
      if (s.visible === false) return;
      // Still allow tooltip for line-only series (markerSize: 0)
      for (let i = 0; i < s.x.length; i++) {
        if (!this._pointDrawable(s, i)) continue;
        const px = xScale(s.x[i]);
        const py = yScale(s.y[i]);
        const dist = Math.sqrt((mxPx - px) ** 2 + (myPx - py) ** 2);
        if (dist <= proximityPx) {
          results.push({ si, i, dist, px, py });
        }
      }
    });

    results.sort((a, b) => a.dist - b.dist);

    const xName = (this.config.xLabel || 'X').split('(')[0].trim();
    const yName = (this.config.yLabel || 'Y').split('(')[0].trim();

    return results.map((pt) => {
      const s = series[pt.si];
      const children = [
        h('b', { style: `color:${this._color(s.color)}` }, (Array.isArray(s.labels) && s.labels[pt.i]) || s.name || 'Series'),
        h('br'),
        `${xName}: ${formatNum(s.x[pt.i], null, this.locale)}`, h('br'),
        `${yName}: ${formatNum(s.y[pt.i], null, this.locale)}`,
      ];

      // Bubble size dimension (raw value, separate from rendered radius).
      if (Array.isArray(s.sizeValues) && s.sizeLabel && Number.isFinite(s.sizeValues[pt.i])) {
        children.push(h('br'), `${s.sizeLabel}: ${formatNum(s.sizeValues[pt.i], null, this.locale)}`);
      }

      // Error bar info
      const eb = s.errorBars;
      if (eb && eb.show) {
        if (eb.yMode && eb.yMode !== 'none' && (eb.yMinus || eb.yPlus)) {
          const ymv = eb.yMinus ? resolveError(eb.yMode, s.y[pt.i], eb.yMinus[pt.i], -1) : null;
          const ypv = eb.yPlus ? resolveError(eb.yMode, s.y[pt.i], eb.yPlus[pt.i], +1) : null;
          if (ymv !== null || ypv !== null) {
            children.push(h('br'), h('span', { style: 'opacity:.7' },
              `${yName}: ${ymv !== null ? formatNum(ymv, 1, this.locale) : '–'} … ${ypv !== null ? formatNum(ypv, 1, this.locale) : '–'}`));
          }
        }
        if (eb.xMode && eb.xMode !== 'none' && (eb.xMinus || eb.xPlus)) {
          const xmv = eb.xMinus ? resolveError(eb.xMode, s.x[pt.i], eb.xMinus[pt.i], -1) : null;
          const xpv = eb.xPlus ? resolveError(eb.xMode, s.x[pt.i], eb.xPlus[pt.i], +1) : null;
          if (xmv !== null || xpv !== null) {
            children.push(h('br'), h('span', { style: 'opacity:.7' },
              `${xName}: ${xmv !== null ? formatNum(xmv, 1, this.locale) : '–'} … ${xpv !== null ? formatNum(xpv, 1, this.locale) : '–'}`));
          }
        }
      }

      return { node: h('div', null, ...children), px: pt.px, py: pt.py, color: this._color(s.color) };
    });
  }

  /* ── Type-Specific Editor: connecting line per series ───── */
  // Marker editing is handled globally by the series descriptors in chart-base.

  /**
   * i18n for chart.editor.scatter.<key> (falls back to the key).
   * @param {string} key
   * @returns {string}
   */
  _ts(key) {
    const full = `chart.editor.scatter.${key}`;
    const val = this.context?.i18n?.t(full);
    return val && val !== full ? val : key;
  }

  /**
   * The connecting line of one series (`config.editConnectLine`): its stored
   * value, the colour it is drawn in, and a writer that stores a new
   * `series[i].connectLine` object. A colour is only stored once chosen in
   * the picker, until then the line follows the series colour.
   * @param {number} i - series index
   * @param {function} onChange - re-render, keep the editor DOM, notify
   * @returns {{ cur: function(): object, color: function(): string, write: function(object): void }|null}
   */
  _connectLineAccess(i, onChange) {
    if (!this.config.editConnectLine) return null;
    const s = (this.config.series || [])[i];
    if (!s) return null;
    const chartColors = getChartColors();
    const cur = () => s.connectLine || { show: false, dash: 'solid', width: 2 };
    const color = () => cur().color || s.color || chartColors[i % chartColors.length];
    const write = (patch) => {
      const next = { ...cur(), ...patch };
      s.connectLine = {
        show: Boolean(next.show),
        dash: next.dash || 'solid',
        width: next.width ?? DEFAULT_CONNECT_WIDTH,
        ...(next.color ? { color: next.color } : {}),
      };
      onChange();
    };
    return { cur, color, write };
  }

  /**
   * With `config.editConnectLine`, a "connecting line" tab in the series' style
   * picker: show, line style, width and colour. Changing style or width
   * switches the line on.
   * @override
   * @param {object} d - series descriptor
   * @param {function(string): string} _t - chart.editor.<key> lookup
   * @param {function} _onUpdate - re-render and rebuild the editor
   * @param {function} onChange - re-render, keep the editor DOM, notify
   * @returns {import('../../color-picker.js').PickerTab[]}
   */
  _seriesStyleTabs(d, _t, _onUpdate, onChange) {
    const line = this._connectLineAccess(d.index, onChange);
    if (!line) return [];
    const dashes = CONNECT_LINE_DASHES.map((v) => ({ value: v, label: this._ts(`dash.${v}`) }));
    const show = edCheckboxRow(edCaption(this._ts('showLine'), 'scatter', 'connectLineShow'), Boolean(line.cur().show), (v) => line.write({ show: v }));
    const writeStyle = (patch) => {
      show.querySelector('input').checked = true;
      line.write({ ...patch, show: true });
    };
    const rows = [
      show,
      edSelectRow(edCaption(this._ts('lineStyle'), 'scatter', 'connectLineStyle'), dashes, line.cur().dash || 'solid', (v) => writeStyle({ dash: v })),
      edRangeRow(edCaption(this._ts('lineWidth'), 'scatter', 'connectLineWidth'), line.cur().width || DEFAULT_CONNECT_WIDTH, (v) => writeStyle({ width: v }), 0.5, 8, 0.5),
    ];
    return [{
      key: 'connectLine',
      label: this._ts('connectLine'),
      sections: [
        { key: 'line', rows },
        { key: 'lineColor', title: this._ts('lineColor'), color: { get: line.color, set: (c) => line.write({ color: c }) } },
      ],
    }];
  }

  /** @override With `config.editFills`, the section of filled areas. */
  _buildTypeEditor(inner, t, onUpdate, onChange) {
    const cfg = this.config;
    this._refreshFillSection = null;
    if (!cfg.editFills) return;
    if (!Array.isArray(cfg.fills)) cfg.fills = [];
    const build = () => edFillsSection(cfg.fills, cfg.series || [], {
      problemOf: (fill) => this._fillProblem(fill),
      onUpdate,
      // Name and x range decide the legend entry of an area.
      onChange: () => { onChange(); this._refreshLegendSection(); },
      onOpenColorPicker: openColorPicker,
      colorOf: (color) => this._color(color),
    }, t, (key) => this._ts(`fill.${key}`), this._numberField());
    let section = build();
    inner.appendChild(section);
    // Renaming a series keeps the editor, but this section lists the names.
    this._refreshFillSection = () => {
      const next = build();
      section.replaceWith(next);
      section = next;
    };
  }

  /* ── Series Descriptors (for base editor) ────────────────── */

  /** @override */
  _getSeriesDescriptors() {
    const cfg = this.config;
    const series = cfg.series || [];
    const chartColors = getChartColors();
    return series.map((s, i) => ({
      index: i,
      getName: () => s.name || `Series ${i + 1}`,
      setName: (v) => {
        // The first rename keeps the module name for areas that refer to it by name (see findSeries).
        if (s.sourceName === undefined && s.name) s.sourceName = s.name;
        s.name = v;
        this._refreshFillSection?.();
      },
      getColor: () => s.color || chartColors[i % chartColors.length],
      setColor: (c) => { s.color = c; },
      isVisible: () => s.visible !== false,
      setVisible: (v) => { s.visible = v; },
      getSymbol: () => s.symbol || 'circle',
      setSymbol: (v) => { s.symbol = v; },
      getSize: () => (s.markerSize !== undefined ? s.markerSize : (cfg.markerSize ?? 8)),
      setSize: (v) => { s.markerSize = v; },
      getStroke: () => s.stroke || 'var(--color-text-primary)',
      setStroke: (v) => { s.stroke = v; },
      getStrokeWidth: () => (s.strokeWidth !== undefined ? s.strokeWidth : 1.5),
      setStrokeWidth: (v) => { s.strokeWidth = v; },
    }));
  }
}
