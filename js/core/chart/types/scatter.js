/**
 * scatter.js — Scatter plot chart type for the D.Mike chart framework.
 * Supports: multiple series, 7 marker symbols, connecting lines,
 * error bars (X/Y), error bands, per-point tooltips and text labels.
 */

import ChartBase from '../chart-base.js';
import { h } from '../../dom.js';
import {
  svgEl, drawMarker, dashArray, resolveColor, resolveError,
  dataExtent, formatNum, createPattern, getChartColors
} from '../chart-core.js';
import { edCheckboxRow, edColorPair, edSelectRow, openColorPicker } from '../chart-editor.js';

/** Line styles offered for a series' connecting line, in menu order. */
const CONNECT_LINE_DASHES = ['solid', 'dash', 'dot', 'dashdot', 'longdash'];


export default class ScatterChart extends ChartBase {
  /**
   * @param {HTMLElement} container
   * @param {Object} config
   * @param {Object} context
   */
  constructor(container, config, context) {
    const defaults = {
      series: [],
    };
    super(container, Object.assign(defaults, config), context);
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

  // ── Abstract Implementation: Render Data ─────────────────────────

  /** @override */
  _renderData(svg, plotGroup, xScale, yScale, xTick, yTick, plotArea, defs) {
    const series = this.config.series || [];
    const rawMs = this.config.markerSize;
    const markerR = (rawMs !== undefined && rawMs <= 0) ? 0 : (rawMs || 0) / 2 + 1;

    // 1) Error bands (filled polygons — behind everything)
    this._renderErrorBands(plotGroup, series, xScale, yScale, defs);

    // 2) Error bars (whiskers + caps)
    this._renderErrorBars(plotGroup, series, xScale, yScale);

    // 3) Connecting lines (background)
    this._renderConnectLines(plotGroup, series, xScale, yScale, false);

    // 4) Data markers
    this._renderMarkers(plotGroup, series, xScale, yScale, markerR, plotArea);

    // 5) Foreground connecting lines (above markers)
    this._renderConnectLines(plotGroup, series, xScale, yScale, true);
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
        fill: resolveColor(eb.bandColor || 'rgba(0,0,0,0.05)'),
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
      const eColor = resolveColor(eb.color || s.color);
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

      // A skipped (non-drawable) point breaks the line into segments.
      const segments = [[]];
      for (let i = 0; i < s.x.length; i++) {
        if (!this._pointDrawable(s, i)) { segments.push([]); continue; }
        segments[segments.length - 1].push(`${xScale(s.x[i])},${yScale(s.y[i])}`);
      }
      const da = dashArray(cl.dash || 'solid', cl.width || 1.5);
      segments.filter((pts) => pts.length >= 2).forEach((pts) => {
        const lineAttrs = {
          points: pts.join(' '),
          fill: 'none',
          stroke: resolveColor(cl.color || s.color),
          'stroke-width': cl.width || 1.5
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
    series.forEach((s) => {
      if (s.visible === false) return;
      // Per-series markerSize overrides global
      if (s.markerSize !== undefined && s.markerSize <= 0) return;
      const baseR = s.markerSize !== undefined ? s.markerSize / 2 + 1 : markerR;
      const sizes = Array.isArray(s.sizes) ? s.sizes : null;
      if (!sizes && baseR <= 0) return;
      const sym = s.symbol || 'circle';
      const strokeC = resolveColor(s.stroke || 'var(--color-text-primary)');
      const strokeW = s.strokeWidth !== undefined ? s.strokeWidth : 1.5;

      for (let i = 0; i < s.x.length; i++) {
        if (!this._pointDrawable(s, i)) continue;
        const cx = xScale(s.x[i]);
        const cy = yScale(s.y[i]);
        const r = sizes
          ? (Number.isFinite(sizes[i]) && sizes[i] > 0 ? sizes[i] / 2 + 1 : 0)
          : baseR;
        if (r <= 0) continue;
        drawMarker(plotGroup, sym, cx, cy, r,
          resolveColor(s.color), strokeC, strokeW, {});
        const text = Array.isArray(s.labels) ? s.labels[i] : '';
        if (text) {
          // Right half: label left of the marker so it stays inside the plot.
          const left = cx > plotArea.x + plotArea.w / 2;
          svgEl('text', {
            class: 'chart-point-label', x: left ? cx - r - 4 : cx + r + 4, y: cy,
            'text-anchor': left ? 'end' : 'start', 'dominant-baseline': 'middle',
            'font-size': `${this.config.tickSize}px`, fill: resolveColor('var(--color-text-primary)'),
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
      if (s.visible === false) return;
      items.push({
        type: 'marker',
        color: s.color,
        stroke: s.stroke || 'var(--color-text-primary)',
        strokeWidth: s.strokeWidth !== undefined ? s.strokeWidth : 1.5,
        symbol: s.symbol || 'circle',
        label: s.name || 'Series'
      });
    });
    return items;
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
        h('b', { style: `color:${resolveColor(s.color)}` }, (Array.isArray(s.labels) && s.labels[pt.i]) || s.name || 'Series'),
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

      return { node: h('div', null, ...children), px: pt.px, py: pt.py, color: resolveColor(s.color) };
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

  /** Close the connecting-line colour picker, if one is open. */
  _closeConnectLinePicker() {
    const picker = this._connectLinePicker;
    this._connectLinePicker = null;
    if (picker) picker.close();
  }

  /**
   * With `config.editConnectLine`, append a "connecting line" section (show,
   * colour, line style) to each series entry of the base editor. Every edit
   * stores a new `series[i].connectLine` object; a colour is only stored once
   * chosen in the picker, until then the line follows the series colour.
   * @override
   * @param {HTMLElement} inner
   * @param {function(string): string} t - chart.editor.<key> lookup
   * @param {function} onUpdate - re-render and rebuild the editor
   * @param {function} onChange - re-render, keep the editor DOM, notify
   */
  _buildTypeEditor(inner, t, onUpdate, onChange) {
    this._closeConnectLinePicker();
    this._connectLineSwatches = [];
    if (!this.config.editConnectLine) return;
    const series = this.config.series || [];
    const chartColors = getChartColors();
    const dashes = CONNECT_LINE_DASHES.map((v) => ({ value: v, label: this._ts(`dash.${v}`) }));

    (this._seriesItemEls || []).forEach((item, i) => {
      const s = series[i];
      if (!s) return;
      const cur = () => s.connectLine || { show: false, dash: 'solid', width: 2 };
      const lineColor = () => cur().color || s.color || chartColors[i % chartColors.length];
      const write = (patch) => {
        const next = { ...cur(), ...patch };
        s.connectLine = {
          show: Boolean(next.show),
          dash: next.dash || 'solid',
          width: next.width ?? 2,
          ...(next.color ? { color: next.color } : {}),
        };
        onChange();
      };

      const detail = document.createElement('div');
      detail.className = 'dmike-chart-ed-series-detail open';
      detail.dataset.ed = 'connectLine';

      const title = document.createElement('div');
      title.className = 'dmike-chart-ed-subsection-title';
      title.textContent = this._ts('connectLine');
      detail.appendChild(title);

      detail.appendChild(edCheckboxRow(this._ts('showLine'), Boolean(cur().show), (v) => write({ show: v })));

      const { el: colorRow, swatch } = edColorPair(t('color'), lineColor(), (e) => {
        this._closeConnectLinePicker();
        const picker = openColorPicker(e, lineColor(), (c) => {
          if (this._connectLinePicker !== picker || !this._svg) return;
          swatch.style.background = c;
          write({ color: c });
        });
        this._connectLinePicker = picker;
      });
      detail.appendChild(colorRow);
      this._connectLineSwatches.push({ swatch, color: lineColor });

      detail.appendChild(edSelectRow(t('lineStyle'), dashes, cur().dash || 'solid', (v) => write({ dash: v })));

      item.appendChild(detail);
    });
  }

  /**
   * Re-render, then sync the connecting-line swatches: a line without its own
   * colour follows the series colour, which the base editor may just have changed.
   * @override
   */
  render() {
    super.render();
    (this._connectLineSwatches || []).forEach(({ swatch, color }) => {
      swatch.style.background = color();
    });
  }

  /** @override */
  destroy() {
    this._closeConnectLinePicker();
    this._connectLineSwatches = [];
    super.destroy();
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
      setName: (v) => { s.name = v; },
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
