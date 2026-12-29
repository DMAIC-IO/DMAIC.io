/**
 * pareto.js — Pareto chart type for the D.Mike chart framework.
 * Bars sorted by descending value + cumulative percentage line (dual Y-axis).
 * Supports: category colors, configurable threshold line, cumulative line/dot styling.
 *
 * Config (single-series):
 *   items: Array<{ name: string, value: number, color?: string }>
 *   maxItems: number (default 20)
 *
 * Config (stacked multi-series — bars split into segments, sorted by total):
 *   categories: string[]
 *   groups: Array<{ name, values[], color }>
 *   maxItems: number (default 20)
 *   valueDecimals: number — fixed decimals of bar labels and tooltip, when the
 *     table of the module has them (default null: automatic)
 *
 *   showCumulative: boolean (default true) — false draws the bars only: no
 *     cumulative line, no threshold line, no right axis, no share in the tooltip.
 *     For values that are no parts of a whole (ratings, scores). The settings
 *     below then have no effect.
 *
 *   Threshold reference line (the "80 % line"):
 *     refLineValue: number (default 80) — percentage value, 0 = hidden
 *     refLineColor: string
 *     refLineDash:  string ('solid'|'dash'|'dot'|'dashdot'|'longdash')
 *     refLineWidth: number
 *
 *   Cumulative line:
 *     cumulativeColor: string
 *     cumDash:  string
 *     cumWidth: number
 *
 *   Cumulative dots:
 *     cumDotSymbol: string (any chart-core marker symbol)
 *     cumDotSize:   number (radius)
 *     cumDotFill:   string
 *     cumDotStroke:      string
 *     cumDotStrokeWidth: number
 */

import ChartBase from '../chart-base.js';
import { h } from '../../dom.js';
import {
  svgEl, svgText, formatNum, formatAxisTick, formatPct, dashArray, drawMarker, createPattern, getChartColors,
} from '../chart-core.js';
import {
  edSection, edCheckboxRow, edInlineNum, edRangeRow, edCaption,
} from '../chart-editor.js';

/** Default cumulative line color */
const CUM_COLOR = '#ef4444';

/** Margins — extra right for %-axis label (without the axis: for the rotated label of the last bar), extra bottom for rotated labels */
const PARETO_MARGIN = { top: 48, right: 72, bottom: 90, left: 72 };

/** Gap chart-base.js leaves between plot area and legend */
const LEGEND_GAP = 12;

/** Extra bottom space reserved when an x-axis title is present (below the rotated labels) */
const PARETO_X_LABEL_EXTRA = 24;

/** Vertical offset of the x-axis title from the plot-area bottom (clears the rotated labels) */
const PARETO_X_LABEL_OFFSET = 88;

/** Font families (must match chart-base.js) */
const FONT_MAIN = "'Segoe UI', 'Helvetica Neue', Arial, sans-serif";
const FONT_MONO = "'SF Mono', 'Cascadia Code', Consolas, 'Liberation Mono', monospace";

/** Right %-axis mirrors the left axis of chart-base.js: tick gap from the axis */
const TICK_LABEL_GAP = 10;

/** Cumulative-% ticks of the right axis */
const RIGHT_TICKS = [0, 25, 50, 75, 100];

/** Pareto chart: bars sorted by descending value plus the cumulative percentage line on a second y-axis. */
export default class ParetoChart extends ChartBase {
  /** Base editor keys plus this type's own editor settings. */
  static editorKeys = [
    ...ChartBase.editorKeys, 'refLineValue', 'maxItems', 'otherBucket',
    // the cumulative line is one fixed series: its markers are a display setting
    'cumDotSymbol', 'cumDotSize', 'cumDotFill', 'cumDotStroke', 'cumDotStrokeWidth',
  ];

  /**
   * @param {HTMLElement} container
   * @param {Object} config
   * @param {Object} context
   */
  constructor(container, config, context) {
    const defaults = {
      items: [],
      maxItems: 20,
      // When true and the data has more than `maxItems` categories, keep
      // the top `maxItems - 1` and aggregate the tail into one "Sonstige"
      // bucket appended at the end (so the bar count stays ≤ maxItems).
      // Default off for backward compatibility — existing callers truncate;
      // the cumulative line still refers to the grand total of all items.
      otherBucket: false,
      // null → i18n `chart.pareto.other`
      otherLabel: null,
      otherColor: 'var(--color-text-tertiary)',
      yMin: 0,
      barOpacity: 0.75,
      showLegend: false,
      showCrosshair: false,
      showXTicks: false,
      // The rotated category labels reach ~60–70 px below the plot area, which
      // collides with the base class's x-axis title (drawn 46 px below). Suppress
      // the base rendering — Pareto draws its own x-label below the rotated labels.
      showXLabel: false,
      categoricalX: true,  // suppress the "X-Achse Skala" toggle in the editor

      showCumulative: true,

      // Threshold reference line
      refLineValue: 80,
      refLineColor: CUM_COLOR,
      refLineDash: 'dash',
      refLineWidth: 1,

      // Cumulative line
      cumulativeColor: CUM_COLOR,
      cumDash: 'solid',
      cumWidth: 2,

      // Cumulative dots
      cumDotSymbol: 'circle',
      cumDotSize: 3.5,
      cumDotFill: CUM_COLOR,
      cumDotStroke: '#ffffff',
      cumDotStrokeWidth: 1.5,
    };
    super(container, Object.assign(defaults, config), context);
  }

  /**
   * Widest cumulative-% tick label of the right axis, in px.
   * @private
   * @returns {number}
   */
  _rightTickLabelWidth() {
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.font = `${Number(this.config.tickSize) || 11}px ${FONT_MONO}`;
    return Math.max(...RIGHT_TICKS.map(p => ctx.measureText(formatPct(p / 100, 0, this.locale)).width));
  }

  // ── Layout override — wider right margin for %-axis ───────────

  /** @override */
  _getPlotArea() {
    const size = this._getSize();
    const bottom = PARETO_MARGIN.bottom + (this.config.xLabel ? PARETO_X_LABEL_EXTRA : 0);
    const hasLegend = this.config.showLegend && this._getAllLegendLabels().length > 0;
    const right = PARETO_MARGIN.right + (hasLegend ? this._measureLegendWidth() : 0);
    return {
      x: PARETO_MARGIN.left,
      y: PARETO_MARGIN.top,
      w: size.w - PARETO_MARGIN.left - right,
      h: size.h - PARETO_MARGIN.top - bottom,
      totalW: size.w,
      totalH: size.h,
      rMargin: right,
    };
  }

  /** @override Legend starts right of the %-axis strip. */
  _drawLegend(svg, pa, size, textColor) {
    super._drawLegend(svg, { ...pa, w: pa.w + PARETO_MARGIN.right - LEGEND_GAP }, size, textColor);
  }

  // ── Data helpers ───────────────────────────────────────────────

  /**
   * Normalize the configured input into a sorted list of pareto items.
   * Both single- and multi-series modes are sorted by descending value here
   * — Pareto by definition is sorted, so callers don't have to pre-sort
   * (any input order works).
   *
   * Multi-series mode builds one item per category, with `segments[]` summed
   * for the bar height and used as the input to the cumulative-% line.
   *
   * @private
   */
  _getItems() {
    const max = this.config.maxItems || 20;
    const bucket = this.config.otherBucket === true;

    // Multi-series stacked mode: categories + groups → items with segments.
    if (Array.isArray(this.config.groups) && this.config.groups.length > 0 &&
        Array.isArray(this.config.categories) && this.config.categories.length > 0) {
      const cats = this.config.categories;
      const groups = this.config.groups.filter(g => g.visible !== false);
      const chartColors = getChartColors();
      const items = cats.map((catName, ci) => {
        const segments = groups.map((g, gi) => ({
          name: g.name || `Group ${gi + 1}`,
          value: Math.max(0, Number((g.values || [])[ci]) || 0),
          color: g.color || chartColors[gi % chartColors.length] || `var(--color-chart-${gi + 1})`,
        })).filter(s => s.value > 0);
        const value = segments.reduce((s, seg) => s + seg.value, 0);
        return { name: catName, value, segments };
      });
      items.sort((a, b) => b.value - a.value);
      return this._applyTopNBucket(items, max, bucket);
    }

    // Single-series mode: sort by descending value before bucketing.
    const items = (this.config.items || []).slice().sort((a, b) => (b.value || 0) - (a.value || 0));
    return this._applyTopNBucket(items, max, bucket);
  }

  /**
   * Cap the items list to `max`. With `bucket=true` and >max items, keep
   * the top `max-1` and append one "Sonstige" item summing the rest. The
   * bucket carries `_bucketSize` (number of aggregated categories) for
   * tooltip annotation. Without bucketing, items are simply truncated.
   * @private
   */
  _applyTopNBucket(items, max, bucket) {
    const share = (list) => list.reduce((s, d) => s + Math.max(0, d.value || 0), 0);
    const grandTotal = share(items);
    if (!bucket || items.length <= max) {
      const kept = items.slice(0, max);
      kept.grandTotal = grandTotal;
      return kept;
    }
    const head = items.slice(0, max - 1);
    const tail = items.slice(max - 1);
    const tailValue = share(tail);
    const otherItem = {
      name: this.config.otherLabel || this._otherLabel(),
      value: tailValue,
      color: this.config.otherColor,
      _bucketSize: tail.length,
    };
    // Stacked mode: collapse the bucket into a single segment so the gray
    // bar reads as "everything else" rather than dozens of tiny strata.
    if (tail[0] && Array.isArray(tail[0].segments)) {
      otherItem.segments = [{
        name: otherItem.name,
        value: tailValue,
        color: this.config.otherColor,
      }];
    }
    const bucketed = [...head, otherItem];
    bucketed.grandTotal = grandTotal;
    return bucketed;
  }

  /**
   * Translated default label of the "other" bucket.
   * @private
   */
  _otherLabel() {
    return this.context?.i18n?.t('chart.pareto.other') ?? 'chart.pareto.other';
  }

  /**
   * Cumulative share of each displayed bar in percent of the grand total of
   * all categories — including those cut off by `maxItems` (findings A-010,
   * B1-016). With nothing cut off the last bar closes at 100 %. Negative
   * values have no bar and count as 0.
   * @param {Array<{value:number}>} items output of `_getItems()`
   * @returns {number[]}
   */
  _cumulativePercents(items) {
    const total = items.grandTotal ?? items.reduce((s, d) => s + Math.max(0, d.value), 0);
    let cumSum = 0;
    return items.map(d => {
      cumSum += Math.max(0, d.value);
      return total > 0 ? (cumSum / total) * 100 : 0;
    });
  }

  // ── Abstract Implementation: Data Extent ──────────────────────

  /** @override */
  _getDataExtent() {
    const items = this._getItems();
    if (!items.length) return { xMin: -0.5, xMax: 0.5, yMin: 0, yMax: 1 };
    const maxVal = Math.max(...items.map(d => d.value), 0);
    return {
      xMin: -0.5,
      xMax: items.length - 0.5,
      yMin: 0,
      yMax: maxVal * 1.12,
    };
  }

  // ── Abstract Implementation: Render Data ──────────────────────

  /** @override */
  _renderData(svg, plotGroup, xScale, yScale, xTick, yTick, plotArea, defs) {
    const items = this._getItems();
    if (!items.length) return;

    // Store for tooltips
    this._items = items;

    const cfg = this.config;
    const totalValue = items.grandTotal ?? items.reduce((s, d) => s + d.value, 0);
    const barWidth = Math.min(40, (plotArea.w / items.length) * 0.65);
    const cumColor = this._color(cfg.cumulativeColor || CUM_COLOR);

    // Read theme colors
    const { primary: textPrimary, secondary: textSecondary } = this._textColors();

    // ── Bars ────────────────────────────────────────────────────
    const defaultOpacity = cfg.barOpacity ?? 0.75;

    // Bar labels: the number format of the table, unless the chart editor sets
    // one for the axis; its exponent only where the axis shows the marker.
    const { dec, exp } = this._effectiveAxisFormat('y');
    const labelFormat = { dec: dec ?? this.config.valueDecimals ?? null, exp: this._axisExpMarker('y') ? exp : null };

    items.forEach((d, i) => {
      const cx = xScale(i);
      const yTop = yScale(d.value);
      const yBase = yScale(0);
      const barH = yBase - yTop;
      if (barH <= 0) return;

      const color = d.color ? this._color(d.color) : this._color('var(--color-chart-1)');
      const opacity = d.opacity ?? defaultOpacity;
      const bx = cx - barWidth / 2;

      if (Array.isArray(d.segments) && d.segments.length > 0) {
        // Stacked segments — bottom-up, each segment owns its [yBot, yTop) band.
        let cum = 0;
        d.segments.forEach((seg) => {
          const segColor = this._color(seg.color);
          const segYTop = yScale(cum + seg.value);
          const segYBot = yScale(cum);
          const segH = segYBot - segYTop;
          cum += seg.value;
          if (segH <= 0) return;
          svgEl('rect', {
            x: bx, y: segYTop, width: barWidth, height: segH,
            rx: 0, fill: segColor, 'fill-opacity': opacity,
            stroke: segColor, 'stroke-width': 1,
          }, plotGroup);
        });
        // Round the outer corners of the topmost segment.
        // (Skipped here — flat tops keep the stack readable.)
      } else {
        // Single-series rect
        svgEl('rect', {
          x: bx, y: yTop, width: barWidth, height: barH,
          rx: 3, fill: color, 'fill-opacity': opacity,
        }, plotGroup);
      }

      // Pattern overlay (single-series only)
      if (d.pattern && d.pattern !== '' && !d.segments) {
        const patId = `pareto-pat-${this._uid}-${i}`;
        createPattern(defs, patId, {
          pattern: d.pattern,
          color,
          patternSolidity: 0.6,
        });
        svgEl('rect', {
          x: bx, y: yTop, width: barWidth, height: barH,
          rx: 3, fill: `url(#${patId})`,
        }, plotGroup);
      }

      // Score label above bar (total, for stacked mode)
      svgText(formatAxisTick(d.value, labelFormat, this.locale), {
        class: 'dmike-pareto__value',
        x: cx, y: yTop - 5,
        'text-anchor': 'middle',
        'font-size': '10px',
        'font-weight': '700',
        fill: d.segments ? textPrimary : color,
      }, plotGroup);
    });

    // ── Cumulative % line (secondary Y axis: 0–105%) ────────────
    if (cfg.showCumulative !== false && totalValue > 0) {
      // Scale goes to 105% so the 100% point is not clipped at the top edge
      const cumScale = (pct) => plotArea.y + plotArea.h - (pct / 105) * plotArea.h;

      const pcts = this._cumulativePercents(items);
      const pts = items.map((d, i) => ({ x: xScale(i), y: cumScale(pcts[i]), pct: pcts[i] }));

      // Cumulative line
      const polyPoints = pts.map(p => `${p.x},${p.y}`).join(' ');
      const lineAttrs = {
        points: polyPoints,
        fill: 'none',
        stroke: cumColor,
        'stroke-width': cfg.cumWidth ?? 2,
      };
      const da = dashArray(cfg.cumDash, cfg.cumWidth ?? 2);
      if (da !== 'none') lineAttrs['stroke-dasharray'] = da;
      svgEl('polyline', lineAttrs, plotGroup);

      // Cumulative dots
      const dotFill = this._color(cfg.cumDotFill || cumColor);
      const dotStroke = this._color(cfg.cumDotStroke || '#ffffff');
      const dotSW = cfg.cumDotStrokeWidth ?? 1.5;
      const dotR = cfg.cumDotSize ?? 3.5;
      const dotSymbol = cfg.cumDotSymbol || 'circle';

      pts.forEach(p => {
        drawMarker(plotGroup, dotSymbol, p.x, p.y, dotR, dotFill, dotStroke, dotSW, {});
      });

      // Threshold reference line (e.g. 80%)
      const refVal = cfg.refLineValue ?? 80;
      if (refVal > 0) {
        const yRef = cumScale(refVal);
        const refColor = this._color(cfg.refLineColor || cumColor);
        const refAttrs = {
          x1: plotArea.x, y1: yRef,
          x2: plotArea.x + plotArea.w, y2: yRef,
          stroke: refColor,
          'stroke-opacity': 0.4,
          'stroke-width': cfg.refLineWidth ?? 1,
        };
        const refDa = dashArray(cfg.refLineDash || 'dash', cfg.refLineWidth ?? 1);
        if (refDa !== 'none') refAttrs['stroke-dasharray'] = refDa;
        svgEl('line', refAttrs, plotGroup);

        // Label on right edge
        svgText(formatPct(refVal / 100, Number.isInteger(refVal) ? 0 : 1, this.locale), {
          x: plotArea.x + plotArea.w + 8,
          y: yRef + 3,
          'text-anchor': 'start',
          'font-size': '10px',
          'font-weight': '600',
          fill: refColor,
          'fill-opacity': 0.6,
        }, svg);
      }

      // Right-side Y axis: cumulative % ticks + tick labels
      const tickColor = textSecondary;
      RIGHT_TICKS.forEach(pct => {
        const y = cumScale(pct);
        svgEl('line', {
          x1: plotArea.x + plotArea.w, y1: y,
          x2: plotArea.x + plotArea.w + 5, y2: y,
          stroke: tickColor, 'stroke-width': 1,
        }, svg);
        svgText(formatPct(pct / 100, 0, this.locale), {
          x: plotArea.x + plotArea.w + TICK_LABEL_GAP,
          y: y + 4,
          'text-anchor': 'start',
          'font-size': `${cfg.tickSize}px`,
          fill: this._tickTextColor(),
          'font-family': FONT_MONO, class: 'tick-label',
        }, svg);
      });

      // Right Y-axis label (rotated): same gap to its tick labels as on the left
      const rLabelX = Math.min(
        plotArea.x + plotArea.w + PARETO_MARGIN.right - this._axisTitleMetrics().ascent,
        plotArea.x + plotArea.w + this._yTitleOffset(this._rightTickLabelWidth()),
      );
      const rLabelY = plotArea.y + plotArea.h / 2;
      svgText(cfg.rightYLabel || (this.context?.i18n?.t('chart.pareto.cumulative') ?? 'chart.pareto.cumulative'), {
        x: rLabelX,
        y: rLabelY,
        'text-anchor': 'middle',
        'font-size': `${this._axisLabelSize('y')}px`,
        'font-weight': '600',
        fill: cfg.yLabelColor || textPrimary,
        'font-family': FONT_MAIN,
        transform: `rotate(90, ${rLabelX}, ${rLabelY})`,
      }, svg);
    }

    // ── Rotated X-axis labels ───────────────────────────────────
    items.forEach((d, i) => {
      const cx = xScale(i);
      const label = d.name.length > 16 ? `${d.name.substring(0, 14)  }\u2026` : d.name;
      const txt = svgText(label, {
        x: 0, y: 0,
        'text-anchor': 'start',
        'font-size': '10px',
        fill: textSecondary,
        transform: `translate(${cx}, ${plotArea.y + plotArea.h + 8}) rotate(40)`,
      }, svg);
      txt.style.pointerEvents = 'none';
    });

    // \u2500\u2500 X-axis title (below the rotated labels) \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
    if (cfg.xLabel) {
      svgText(cfg.xLabel, {
        x: plotArea.x + plotArea.w / 2,
        y: plotArea.y + plotArea.h + PARETO_X_LABEL_OFFSET,
        'text-anchor': 'middle',
        'font-size': `${this._axisLabelSize('x')}px`,
        'font-weight': '600',
        fill: cfg.xLabelColor || textPrimary,
        'font-family': FONT_MAIN,
      }, svg);
    }
  }

  // ── Abstract Implementation: Legend Items ──────────────────────

  /** @override */
  _getLegendItems() {
    // Stacked multi-series mode: show one swatch per group so the user can
    // tell segments apart. Single-series mode keeps the legend hidden
    // (sort order + cumulative line already convey the meaning).
    if (Array.isArray(this.config.groups) && this.config.groups.length > 0) {
      const chartColors = getChartColors();
      return this.config.groups
        .filter(g => g.visible !== false)
        .map((g, i) => ({
          type: 'rect',
          color: g.color || chartColors[i % chartColors.length] || `var(--color-chart-${i + 1})`,
          label: g.name || `Group ${i + 1}`,
          // A stable group key (`rowId|level`) keeps legend place and eye.
          ...(g.key != null && { key: `s:${g.key}` }),
        }));
    }
    return [];
  }

  // ── Type-Specific Editor ────────────────────────────────────────

  /** @override */
  _buildTypeEditor(inner, t, onUpdate, onChange) {
    const cfg = this.config;
    const tp = (key) => {
      if (this.context && this.context.i18n) {
        const full = `chart.editor.pareto.${key}`;
        const val = this.context.i18n.t(full);
        if (val !== full) return val;
      }
      return key;
    };

    // ── Threshold (80 % line) ──
    if (cfg.showCumulative !== false) {
      const thrSec = edSection(tp('threshold'));
      thrSec.appendChild(edRangeRow(edCaption(tp('thresholdValue'), 'pareto', 'thresholdValue'), cfg.refLineValue ?? 80, (v) => {
        cfg.refLineValue = Math.max(0, Math.min(100, Math.round(v)));
        // onChange (render + notify) — not onUpdate() — so we don't rebuild the
        // editor (and tear down the live slider element) on every drag step.
        onChange();
      }, 0, 100, 1));
      inner.appendChild(thrSec);
    }

    // ── Categories (top-N + other bucket) ──
    const catSec = edSection(tp('categories'));
    catSec.appendChild(edInlineNum(edCaption(tp('maxItems'), 'pareto', 'maxItems'), cfg.maxItems ?? 20, (v) => {
      cfg.maxItems = Math.max(1, Math.round(v));
      onUpdate();
    }, this._numberField(true)));
    catSec.appendChild(edCheckboxRow(edCaption(tp('otherBucket'), 'pareto', 'otherBucket'), cfg.otherBucket === true, (v) => {
      cfg.otherBucket = v;
      onUpdate();
    }));
    inner.appendChild(catSec);
  }

  // ── Series Descriptors (for base editor) ────────────────────────

  /** @override */
  _getSeriesDescriptors() {
    const cfg = this.config;
    if (cfg.showCumulative === false) return [];
    return [{
      index: 0,
      getName: () => 'Cumulative',
      setName: () => {},
      getColor: () => cfg.cumDotFill || CUM_COLOR,
      setColor: (c) => { cfg.cumDotFill = c; },
      isVisible: () => true,
      setVisible: () => {},
      getSymbol: () => cfg.cumDotSymbol || 'circle',
      setSymbol: (v) => { cfg.cumDotSymbol = v; },
      getSize: () => (cfg.cumDotSize ?? 3.5) * 2,
      setSize: (v) => { cfg.cumDotSize = v / 2; },
      getStroke: () => cfg.cumDotStroke || '#ffffff',
      setStroke: (v) => { cfg.cumDotStroke = v; },
      getStrokeWidth: () => cfg.cumDotStrokeWidth ?? 1.5,
      setStrokeWidth: (v) => { cfg.cumDotStrokeWidth = v; },
    }];
  }

  // ── Abstract Implementation: Find Nearby ──────────────────────

  /** @override */
  _findNearby(dataX, dataY, _proximityPx) {
    const items = this._items;
    if (!items || !items.length) return [];

    const idx = Math.round(dataX);
    if (idx < 0 || idx >= items.length) return [];

    const d = items[idx];
    if (dataY < 0 || dataY > d.value * 1.15) return [];

    const cumPct = this.config.showCumulative === false
      ? null : formatPct(this._cumulativePercents(items)[idx] / 100, 1, this.locale);

    // Stacked: which segment is the cursor's data-y inside?
    let hitSegment = null;
    if (Array.isArray(d.segments) && d.segments.length > 0) {
      let cum = 0;
      for (const seg of d.segments) {
        if (dataY >= cum && dataY <= cum + seg.value) { hitSegment = seg; break; }
        cum += seg.value;
      }
      // Cursor above the stack: snap to the topmost segment.
      if (!hitSegment) hitSegment = d.segments[d.segments.length - 1];
    }

    const px = this._xScale(idx);
    const py = this._yScale(d.value);

    const hasBucket = (typeof d._bucketSize === 'number' && d._bucketSize > 0);
    const bucketText = hasBucket
      ? (this.config.otherCountTemplate
          ? this.config.otherCountTemplate.replace('{n}', String(d._bucketSize))
          : `${d._bucketSize} ×`)
      : '';

    return [{
      node: h('div', null,
        h('b', null, d.name),
        h('br'),
        hasBucket ? h('span', { style: 'opacity:.7' }, bucketText) : null,
        hasBucket ? h('br') : null,
        hitSegment ? `${hitSegment.name}: ${formatNum(hitSegment.value, this.config.valueDecimals, this.locale)}` : null,
        hitSegment ? h('br') : null,
        `${formatNum(d.value, this.config.valueDecimals, this.locale)}`,
        cumPct === null ? null : h('br'),
        cumPct === null ? null : `Σ ${cumPct}`,
      ),
      px, py,
      color: hitSegment?.color || d.color || 'var(--color-chart-1)',
    }];
  }
}
