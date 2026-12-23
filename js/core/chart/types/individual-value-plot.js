/**
 * individual-value-plot.js — Vertical individual value plot for the
 * D.Mike chart framework. Each group becomes a vertical column of points,
 * with horizontal jitter so overlapping observations remain visible.
 *
 * Optional overlays:
 *   - Mean diamond (per group)
 *   - Bar of the confidence interval of the mean (per group with `meanCI`)
 *   - Median tick (per group)
 *   - Group connection line through means
 *   - Overall mean reference line (full plot width)
 *
 * Config:
 *   groups: [{ name, values, visible? }]   raw numeric arrays per group
 *   jitter: 0.6                            fraction of slot width (0–1)
 *   showMean:   true
 *   showMeanCI: false                      needs groups[].meanCI: [lower, upper]
 *   showMedian: false
 *   connectMeans: false
 *   showOverallMean: false
 *   pointColors: []                        per-group point fill overrides
 *   pointSymbol:      'circle'
 *   pointSize:        6
 *   pointStrokeWidth: 1.2
 */

import ChartBase, { DEFAULT_MARGIN } from '../chart-base.js';
import { h } from '../../dom.js';
import {
  svgEl, svgText, resolveColor, formatNum, getChartColors, drawMarker,
} from '../chart-core.js';
import {
  edSection, edCheckboxRow, edRangeRow, edCaption,
} from '../chart-editor.js';

/* ── Statistics helpers ─────────────────────────────────────── */

/** @param {number[]} sorted @param {number} p */
function percentile(sorted, p) {
  const n = sorted.length;
  const k = (p / 100) * (n - 1);
  const f = Math.floor(k);
  const c = k - f;
  if (f + 1 < n) return sorted[f] + c * (sorted[f + 1] - sorted[f]);
  return sorted[f];
}

/**
 * Deterministic pseudo-random in [-0.5, 0.5] from an integer index.
 * Stable across renders so jitter doesn't dance during interaction.
 */
function jitterOffset(i) {
  const x = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  return (x - Math.floor(x)) - 0.5;
}

/** @param {number[]} values */
function groupStats(values) {
  if (!values || !values.length) return null;
  const s = values.slice().sort((a, b) => a - b);
  const n = s.length;
  const mean = values.reduce((a, b) => a + b, 0) / n;
  const median = percentile(s, 50);
  const min = s[0];
  const max = s[n - 1];
  let sumSq = 0;
  for (const v of values) sumSq += (v - mean) * (v - mean);
  const sd = n > 1 ? Math.sqrt(sumSq / (n - 1)) : 0;
  return { n, mean, median, min, max, sd };
}

/** Half width (px) of the cap at the end of an interval bar. */
const CI_CAP = 6;

/** Whether a group carries an interval of its mean. @param {{ meanCI?: number[] }} g */
const hasMeanCI = (g) => Array.isArray(g.meanCI) && g.meanCI.length === 2 && g.meanCI.every(Number.isFinite);

/* ── Chart Type ─────────────────────────────────────────────── */

/** Individual value plot: one vertical column of jittered points per group, with optional overlays. */
export default class IndividualValuePlotChart extends ChartBase {
  /** Base editor keys plus this type's own editor settings. */
  static editorKeys = [...ChartBase.editorKeys, 'showMean', 'showMedian', 'connectMeans', 'showOverallMean', 'showMeanCI', 'jitter', 'pointColors', 'pointStrokes', 'pointSize', 'pointStrokeWidth', 'pointSymbol'];

  /**
   * @param {HTMLElement} container
   * @param {Object} config
   * @param {Object} context
   */
  constructor(container, config, context) {
    const defaults = {
      groups: [],            // [{ name, values, visible? }]
      jitter: 0.6,           // fraction of slot width (0–1)
      showMean: true,
      showMedian: false,
      connectMeans: false,
      showOverallMean: false,
      showMeanCI: false,
      showXTicks: false,     // we draw category labels ourselves
      pointColors: [],
      pointSymbol: 'circle',
      pointSize: 6,
      pointStrokeWidth: 1.2,
    };
    super(container, Object.assign(defaults, config), context);
  }

  /* ── Data Extent ─────────────────────────────────────────── */

  /** @override — the x axis holds the groups; only y has a value range. */
  _axisRangeAxes() {
    return { x: false, y: true };
  }

  /** @override The value axis may switch to log10. */
  _logAxes() {
    return { x: false, y: true };
  }

  /** @override Values of the visible groups. */
  _axisValues(axis) {
    if (axis !== 'y') return null;
    return (this.config.groups || []).filter((g) => g.visible !== false)
      .flatMap((g) => g.values || []);
  }

  /** @override — vertical: X = group index, Y = data values */
  _getDataExtent() {
    const groups = this.config.groups || [];
    const visible = groups.filter((g) => g.visible !== false);
    if (!visible.length) return { xMin: -0.5, xMax: 0.5, yMin: 0, yMax: 1 };

    let yMin = Infinity, yMax = -Infinity;
    for (const g of visible) {
      if (!g.values || !g.values.length) continue;
      for (const v of g.values) {
        if (v < yMin) yMin = v;
        if (v > yMax) yMax = v;
      }
      if (this.config.showMeanCI && hasMeanCI(g)) {
        yMin = Math.min(yMin, g.meanCI[0]);
        yMax = Math.max(yMax, g.meanCI[1]);
      }
    }
    if (!isFinite(yMin)) { yMin = 0; yMax = 1; }

    // Pad Y by 7 % on both ends
    const pad = (yMax - yMin) * 0.07 || 0.5;
    return {
      xMin: -0.5,
      xMax: visible.length - 0.5,
      yMin: yMin - pad,
      yMax: yMax + pad,
    };
  }

  /* ── Render ──────────────────────────────────────────────── */

  /** @override */
  _renderData(svg, plotGroup, xScale, yScale, _xTick, _yTick, plotArea) {
    const allGroups = this.config.groups || [];
    const visibleEntries = [];
    allGroups.forEach((g, origIdx) => {
      if (g.visible !== false) visibleEntries.push({ group: g, origIdx });
    });
    if (!visibleEntries.length) return;

    const cfg = this.config;
    const chartColors = getChartColors();
    const tickSize = cfg.tickSize || 11;
    const textColor = this._tickTextColor();

    const slotW = Math.abs(xScale(1) - xScale(0));
    const jitterFrac = Math.max(0, Math.min(1, cfg.jitter ?? 0.6));
    const jitterPx = slotW * jitterFrac * 0.5;

    const r = (cfg.pointSize ?? 6) / 2;
    const sym = cfg.pointSymbol || 'circle';
    const strokeW = cfg.pointStrokeWidth ?? 1.2;

    // Cache for tooltips and overlays
    this._groupStats = [];
    this._visibleEntries = visibleEntries;

    // Optional connecting line through group means
    if (cfg.connectMeans) {
      // A mean <= 0 on a log axis breaks the line into segments.
      const segments = [[]];
      for (let i = 0; i < visibleEntries.length; i++) {
        const stats = groupStats(visibleEntries[i].group.values);
        if (!stats) continue;
        if (!this._isDrawable(stats.mean, 'y')) { segments.push([]); continue; }
        segments[segments.length - 1].push(`${xScale(i)},${yScale(stats.mean)}`);
      }
      segments.filter((pts) => pts.length >= 2).forEach((pts) => {
        svgEl('polyline', {
          points: pts.join(' '),
          fill: 'none',
          stroke: resolveColor('var(--color-text-tertiary)'),
          'stroke-width': 1,
          'stroke-dasharray': '4 3',
        }, plotGroup);
      });
    }

    // Optional overall mean reference line
    if (cfg.showOverallMean) {
      let total = 0, count = 0;
      for (const { group: g } of visibleEntries) {
        for (const v of g.values || []) {
          if (typeof v === 'number' && !isNaN(v)) { total += v; count++; }
        }
      }
      if (count > 0 && this._isDrawable(total / count, 'y')) {
        const yMean = yScale(total / count);
        svgEl('line', {
          x1: plotArea.x, y1: yMean,
          x2: plotArea.x + plotArea.w, y2: yMean,
          stroke: resolveColor('var(--color-text-secondary)'),
          'stroke-width': 1,
          'stroke-dasharray': '6 4',
        }, plotGroup);
      }
    }

    // Per-group rendering
    for (let i = 0; i < visibleEntries.length; i++) {
      const { group: g, origIdx } = visibleEntries[i];
      const values = (g.values || []).filter((v) => typeof v === 'number' && !isNaN(v));
      const stats = groupStats(values);
      this._groupStats.push(stats);
      if (!stats) continue;

      const color = resolveColor(
        g.color || (cfg.pointColors && cfg.pointColors[origIdx])
          || chartColors[origIdx % chartColors.length]
          || 'var(--color-chart-1)'
      );
      const stroke = resolveColor(
        g.stroke || (cfg.pointStrokes && cfg.pointStrokes[origIdx]) || color
      );

      const xCentre = xScale(i);

      // Individual points with deterministic jitter
      for (let j = 0; j < values.length; j++) {
        if (!this._isDrawable(values[j], 'y')) continue;
        const dx = jitterPx > 0 ? jitterOffset(origIdx * 9973 + j) * 2 * jitterPx : 0;
        const cx = xCentre + dx;
        const cy = yScale(values[j]);
        drawMarker(plotGroup, sym, cx, cy, r, color, stroke, strokeW);
      }

      // Median tick — scales with the jitter cloud, plus a small margin so
      // it stays visible (and slightly overshoots the outer points) when
      // jitter is set. With jitter = 0 we fall back to a small fixed tick.
      if (cfg.showMedian && this._isDrawable(stats.median, 'y')) {
        const halfW = jitterPx > 0
          ? jitterPx + Math.max(slotW * 0.04, 3)
          : Math.max(slotW * 0.08, 5);
        const yMed = yScale(stats.median);
        svgEl('line', {
          x1: xCentre - halfW, y1: yMed, x2: xCentre + halfW, y2: yMed,
          stroke: color, 'stroke-width': 2.5,
        }, plotGroup);
      }

      if (cfg.showMeanCI && hasMeanCI(g)) this._renderMeanCI(plotGroup, g.meanCI, xCentre, yScale);

      // Mean diamond
      if (cfg.showMean && this._isDrawable(stats.mean, 'y')) {
        const xM = xCentre;
        const yM = yScale(stats.mean);
        const dSize = Math.min(slotW * 0.12, 7);
        svgEl('polygon', {
          points: `${xM},${yM - dSize} ${xM + dSize},${yM} ${xM},${yM + dSize} ${xM - dSize},${yM}`,
          fill: color,
          stroke: resolveColor('var(--color-bg-primary)'),
          'stroke-width': 1,
        }, plotGroup);
      }

      // Category label (drawn on svg root, below plot area). Offset scales
      // with tickSize so the spacing stays consistent if the user changes
      // chart font sizes; the +14 px on top of the font height keeps the
      // label clearly detached from the axis frame.
      svgText(g.name || `Group ${i + 1}`, {
        x: xCentre,
        y: plotArea.y + plotArea.h + tickSize + 14,
        'text-anchor': 'middle',
        'dominant-baseline': 'hanging',
        'font-size': `${tickSize}px`,
        fill: textColor,
      }, svg);
    }
  }

  /**
   * Bar of the confidence interval of the mean, in the text colour so that it
   * stands out from the points. On a log axis an end at or below 0 is clipped
   * to the axis edge and gets no cap, since the cap would mark a wrong end.
   * @private
   */
  _renderMeanCI(plotGroup, [lower, upper], x, yScale) {
    const drawable = (v) => this._isDrawable(v, 'y');
    if (!drawable(upper)) return;
    const stroke = resolveColor('var(--color-text-primary)');
    const y1 = yScale(drawable(lower) ? lower : this._axisEdgeMin('y'));
    svgEl('line', { class: 'chart-mean-ci', x1: x, y1, x2: x, y2: yScale(upper), stroke, 'stroke-width': 2 }, plotGroup);
    [lower, upper].filter(drawable).forEach((v) => svgEl('line', {
      class: 'chart-mean-ci-cap', x1: x - CI_CAP, y1: yScale(v), x2: x + CI_CAP, y2: yScale(v), stroke, 'stroke-width': 2,
    }, plotGroup));
  }

  /* ── Legend ──────────────────────────────────────────────── */

  /** @override */
  _getLegendItems() {
    const groups = this.config.groups || [];
    const chartColors = getChartColors();
    return groups
      .map((g, i) => ({ g, i }))
      .filter(({ g }) => g.visible !== false)
      .map(({ g, i }) => ({
        type: 'marker',
        symbol: this.config.pointSymbol || 'circle',
        color: g.color || (this.config.pointColors && this.config.pointColors[i])
          || chartColors[i % chartColors.length],
        stroke: g.stroke || (this.config.pointStrokes && this.config.pointStrokes[i])
          || g.color || (this.config.pointColors && this.config.pointColors[i])
          || chartColors[i % chartColors.length],
        strokeWidth: this.config.pointStrokeWidth ?? 1.2,
        label: g.name || `Group ${i + 1}`,
        // A stable group key (row id, `rowId|level` or a role) keeps legend place and eye.
        ...(g.key != null && { key: `s:${g.key}` }),
      }));
  }

  /* ── Tooltip ─────────────────────────────────────────────── */

  /** @override */
  _findNearby(dataX, dataY, _proximityPx) {
    const entries = this._visibleEntries || [];
    if (!this._groupStats || !entries.length) return [];

    const idx = Math.round(dataX);
    if (idx < 0 || idx >= entries.length) return [];
    if (Math.abs(dataX - idx) > 0.5) return [];

    const stats = this._groupStats[idx];
    if (!stats) return [];

    if (dataY < stats.min || dataY > stats.max) {
      const margin = (stats.max - stats.min) * 0.1 || 1;
      if (dataY < stats.min - margin || dataY > stats.max + margin) return [];
    }

    const { group: g, origIdx } = entries[idx];
    const loc = this.locale || 'en';
    const dec = this.config.yDec ?? 4;
    const px = this._xScale(idx);
    // On a log axis a mean <= 0 has no position; anchor at the cursor instead.
    const py = this._yScale(this._isDrawable(stats.mean, 'y') ? stats.mean : dataY);
    const chartColors = getChartColors();
    const color = resolveColor(
      g.color || (this.config.pointColors && this.config.pointColors[origIdx])
        || chartColors[origIdx % chartColors.length]
        || 'var(--color-chart-1)'
    );

    const t = (key) => {
      if (this.context && this.context.i18n) {
        const full = `chart.individualValuePlot.${key}`;
        const val = this.context.i18n.t(full);
        if (val !== full) return val;
      }
      return key;
    };

    return [{
      node: h('div', null,
        h('b', { style: `color:${color}` }, g.name || `Group ${origIdx + 1}`),
        h('br'),
        `n = ${stats.n}`, h('br'),
        `${t('mean')}: ${formatNum(stats.mean, dec, loc)}`, h('br'),
        `${t('median')}: ${formatNum(stats.median, dec, loc)}`, h('br'),
        `${t('sd')}: ${formatNum(stats.sd, dec, loc)}`, h('br'),
        `${t('min')}: ${formatNum(stats.min, dec, loc)}`, h('br'),
        `${t('max')}: ${formatNum(stats.max, dec, loc)}`,
      ),
      px,
      py,
      color,
    }];
  }

  /* ── Series Descriptors (for base editor) ────────────────── */

  /** @override */
  _getSeriesDescriptors() {
    const cfg = this.config;
    const groups = cfg.groups || [];
    const chartColors = getChartColors();
    return groups.map((g, i) => ({
      index: i,
      getName: () => g.name || `Group ${i + 1}`,
      setName: (v) => { g.name = v; },
      // Colour and stroke live on the group (stored under its series key); the positional
      // lists are only read, as a fallback for projects saved before.
      getColor: () => g.color || (cfg.pointColors && cfg.pointColors[i]) || chartColors[i % chartColors.length],
      setColor: (c) => { g.color = c; },
      isVisible: () => g.visible !== false,
      setVisible: (v) => { g.visible = v; },
      getSymbol: () => cfg.pointSymbol || 'circle',
      setSymbol: (v) => { cfg.pointSymbol = v; },
      getSize: () => cfg.pointSize ?? 6,
      setSize: (v) => { cfg.pointSize = v; },
      getStroke: () => g.stroke || (cfg.pointStrokes && cfg.pointStrokes[i])
        || g.color || (cfg.pointColors && cfg.pointColors[i])
        || chartColors[i % chartColors.length],
      setStroke: (c) => { g.stroke = c; },
      getStrokeWidth: () => cfg.pointStrokeWidth ?? 1.2,
      setStrokeWidth: (v) => { cfg.pointStrokeWidth = v; },
    }));
  }

  /* ── Type-Specific Editor ────────────────────────────────── */

  /** @override */
  _buildTypeEditor(inner, _t, onUpdate, onChange) {
    const cfg = this.config;
    const th = (key) => {
      if (this.context && this.context.i18n) {
        const full = `chart.editor.individualValuePlot.${key}`;
        const val = this.context.i18n.t(full);
        if (val !== full) return val;
      }
      return key;
    };

    const sec = edSection(th('appearance'));

    sec.appendChild(edCheckboxRow(edCaption(th('showMean'), 'individualValuePlot', 'showMean'), cfg.showMean !== false, (v) => {
      cfg.showMean = v; onUpdate();
    }));
    // Only where the module supplies intervals: elsewhere the switch would do nothing.
    if ((cfg.groups || []).some(hasMeanCI)) {
      sec.appendChild(edCheckboxRow(edCaption(th('showMeanCI'), 'individualValuePlot', 'showMeanCI'), cfg.showMeanCI === true, (v) => {
        cfg.showMeanCI = v; onUpdate();
      }, 'showMeanCI'));
    }
    sec.appendChild(edCheckboxRow(edCaption(th('showMedian'), 'individualValuePlot', 'showMedian'), cfg.showMedian === true, (v) => {
      cfg.showMedian = v; onUpdate();
    }));
    sec.appendChild(edCheckboxRow(edCaption(th('connectMeans'), 'individualValuePlot', 'connectMeans'), cfg.connectMeans === true, (v) => {
      cfg.connectMeans = v; onUpdate();
    }));
    sec.appendChild(edCheckboxRow(edCaption(th('showOverallMean'), 'individualValuePlot', 'showOverallMean'), cfg.showOverallMean === true, (v) => {
      cfg.showOverallMean = v; onUpdate();
    }));
    sec.appendChild(edRangeRow(edCaption(th('jitter'), 'individualValuePlot', 'jitter'), Math.round((cfg.jitter ?? 0.6) * 100), (v) => {
      cfg.jitter = Math.max(0, Math.min(1, v / 100));
      // onChange (render + notify) — not onUpdate() — so we don't rebuild the
      // editor (and tear down the live slider element) on every drag step.
      onChange();
    }, 0, 100, 5));

    inner.appendChild(sec);
  }

  /**
   * @override — category labels hang at `pa.y + pa.h + tickSize + 14`, so the
   * gutter must cover that offset plus the glyph height (capped at the default).
   */
  _getBottomTickGutter() {
    return Math.min(DEFAULT_MARGIN.bottom, 2 * (this.config.tickSize || 11) + 16);
  }
}
