/**
 * dot-plot.js — Dot plot chart type for the D.Mike chart framework: every value
 * is a dot over a horizontal value axis, equal or nearly equal values stack
 * upwards. One row per group, the first on top, all on the same stack columns.
 *
 * Config:
 *   groups: [{ name, values, visible?, color?, stroke?, key? }]
 *   binWidth: null          class width of the stacks; automatic when empty and on a log axis
 *   pointSize: 10           largest dot diameter in px
 *   pointSymbol: 'circle'
 *   pointStrokeWidth: 1
 *
 * The columns depend on the data only (dot-stacks.js); the size of the dots and
 * the number of values one dot stands for follow from the drawn height.
 */

import ChartBase from '../chart-base.js';
import { h } from '../../dom.js';
import { formatNumber } from '../../number-format.js';
import { svgEl, svgText, resolveColor, getChartColors, drawMarker } from '../chart-core.js';
import { edSection, edInlineNum, edCaption, setInvalid } from '../chart-editor.js';
import { stackColumns, logStackColumns, dotLayout } from '../dot-stacks.js';

/** Share of a row the tallest stack may fill. */
const ROW_FILL = 0.85;
/** Height in px kept below the chart for the note on values per dot. */
const NOTE_H = 18;
/** Diameter of the drawn marker relative to its place, so that dots do not touch. */
const DOT_FILL = 0.9;
/** Largest dot diameter in px without a setting. */
const DEFAULT_SIZE = 10;

/** Dot plot: one row of stacked dots per group over a shared value axis. */
export default class DotPlotChart extends ChartBase {
  /** Base editor keys plus this type's own editor settings. */
  static editorKeys = [...ChartBase.editorKeys, 'binWidth', 'pointSize', 'pointStrokeWidth', 'pointSymbol'];

  /**
   * @param {HTMLElement} container
   * @param {Object} config
   * @param {Object} context
   */
  constructor(container, config, context) {
    const defaults = {
      groups: [],
      binWidth: null,
      pointSize: DEFAULT_SIZE,
      pointSymbol: 'circle',
      pointStrokeWidth: 1,
      // The y axis holds the rows: names are drawn here, no ticks, no grid.
      categoricalY: true,
      showYTicks: false,
      yExact: true,
    };
    super(container, Object.assign(defaults, config), context);
  }

  /* ── Stacks and layout ───────────────────────────────────── */

  /** @returns {{ group: any, index: number }[]} drawn groups with their place in the configuration */
  _rows() {
    return (this.config.groups || [])
      .map((group, index) => ({ group, index }))
      .filter(({ group }) => group.visible !== false);
  }

  /** The value axis is drawn on a log10 scale. @returns {boolean} */
  _isLog() {
    return this._axisScaleType('x') === 'log10';
  }

  /** Stack columns of the drawn groups. @returns {import('../dot-stacks.js').Stacks} */
  _stacks() {
    const groups = this._rows().map(({ group }) => ({ values: group.values || [] }));
    return this._isLog() ? logStackColumns(groups) : stackColumns(groups, this.config.binWidth);
  }

  /** Tallest stack of one group. @param {import('../dot-stacks.js').Stacks} stacks @returns {number} */
  _tallest(stacks) {
    return stacks.columns.reduce((max, c) => Math.max(max, ...c.counts), 0);
  }

  /**
   * Dot size and values per dot for a plot height.
   * @param {import('../dot-stacks.js').Stacks} stacks
   * @param {number} plotH height the rows share
   * @param {number} columnPx distance of two columns
   * @returns {{ size: number, perDot: number }}
   */
  _dots(stacks, plotH, columnPx) {
    return dotLayout({
      columnPx,
      rowPx: (plotH / Math.max(1, this._rows().length)) * ROW_FILL,
      maxCount: this._tallest(stacks),
      maxSize: this.config.pointSize ?? DEFAULT_SIZE,
    });
  }

  /** @override Room for the note below the axis title while one dot stands for several values. */
  _getMargins() {
    const m = super._getMargins();
    const { perDot } = this._dots(this._stacks(), this._getSize().h - m.top - m.bottom, Infinity);
    return perDot > 1 ? { ...m, bottom: m.bottom + NOTE_H } : m;
  }

  /* ── Axes ────────────────────────────────────────────────── */

  /** @override — the y axis holds the rows; only x has a value range. */
  _axisRangeAxes() {
    return { x: true, y: false };
  }

  /** @override The value axis may switch to log10. */
  _logAxes() {
    return { x: true, y: false };
  }

  /** @override Values of the drawn groups. */
  _axisValues(axis) {
    return axis === 'x' ? this._rows().flatMap(({ group }) => group.values || []) : null;
  }

  /** @override The columns span a log axis: a class centre may lie beside its values. */
  _axisExtentValues(axis) {
    return axis === 'x' ? this._stacks().columns.map((c) => c.at) : null;
  }

  /** @override — x spans the columns with half a class on both sides, y the rows. */
  _getDataExtent() {
    const rows = this._rows().length;
    const { columns, width } = this._stacks();
    const y = { yMin: -0.5, yMax: Math.max(1, rows) - 0.5 };
    if (!columns.length) return { xMin: 0, xMax: 1, ...y };
    const first = columns[0].at;
    const last = columns[columns.length - 1].at;
    const pad = Math.max((last - first) * 0.03, width / 2);
    return { xMin: first - pad, xMax: last + pad, ...y };
  }

  /** @override — the rows fill the height exactly; reference lines never move them. */
  _getAxisBounds() {
    const bounds = super._getAxisBounds();
    if (this._viewState) return bounds;
    const { yMin, yMax } = this._getDataExtent();
    return { ...bounds, yMin, yMax };
  }

  /** @override — the left gutter holds the names of the rows. */
  _getYAxisLabels() {
    return { labels: (this.config.groups || []).map((g, i) => g.name || String(i + 1)), mono: false };
  }

  /* ── Render ──────────────────────────────────────────────── */

  /** Fill and border colour of a group. @param {any} g @param {number} index */
  _colors(g, index) {
    const palette = getChartColors();
    const color = g.color || palette[index % palette.length] || 'var(--color-chart-1)';
    return { color, stroke: g.stroke || color };
  }

  /** @override */
  _renderData(svg, plotGroup, xScale, yScale, _xTick, _yTick, plotArea) {
    const rows = this._rows();
    const stacks = this._stacks();
    this._drawn = null;
    this._markBinWidth?.();
    if (!rows.length) return;

    const columnPx = this._isLog()
      ? Math.abs(xScale(10 ** stacks.width) - xScale(1))
      : Math.abs(xScale(stacks.width) - xScale(0));
    const { size, perDot } = this._dots(stacks, plotArea.h, columnPx);
    const slot = Math.abs(yScale(1) - yScale(0));
    const tickSize = this.config.tickSize || 11;
    const textColor = this._tickTextColor();
    const lineColor = resolveColor('var(--color-border-primary)');
    // Rows lower than a line of text: only every n-th name, the tooltip has them all.
    const nameStep = Math.max(1, Math.ceil((tickSize + 1) / slot));
    const symbol = this.config.pointSymbol || 'circle';
    const strokeWidth = this.config.pointStrokeWidth ?? 1;
    const r = Math.max(0.5, (size * DOT_FILL - strokeWidth) / 2);

    const drawnRows = rows.map(({ group, index }, i) => {
      // Rows count from the top, the axis from the bottom.
      const centre = yScale(rows.length - 1 - i);
      const base = centre + slot / 2;
      const { color, stroke } = this._colors(group, index);
      const fill = resolveColor(color);
      const border = resolveColor(stroke);
      if (i < rows.length - 1) {
        svgEl('line', { class: 'chart-dot-plot__baseline', x1: plotArea.x, y1: base, x2: plotArea.x + plotArea.w, y2: base, stroke: lineColor, 'stroke-width': 1 }, plotGroup);
      }
      for (const col of stacks.columns) {
        const dots = Math.ceil(col.counts[i] / perDot);
        const cx = xScale(col.at);
        for (let d = 0; d < dots; d++) {
          drawMarker(plotGroup, symbol, cx, base - (d + 0.5) * size, r, fill, border, strokeWidth, { 'data-part': 'dot', 'data-row': String(i) });
        }
      }
      if (i % nameStep === 0 && centre >= plotArea.y && centre <= plotArea.y + plotArea.h) {
        svgText(group.name || String(index + 1), {
          class: 'chart-dot-plot__name', x: plotArea.x - 8, y: centre, 'text-anchor': 'end', 'dominant-baseline': 'central', 'font-size': `${tickSize}px`, fill: textColor,
        }, svg);
      }
      return { group, index, base };
    });

    if (perDot > 1) {
      svgText(this._text('perDot', { k: formatNumber(perDot, this.locale) }), {
        class: 'chart-dot-plot__note', x: plotArea.x + plotArea.w, y: plotArea.totalH - 6, 'text-anchor': 'end', 'font-size': `${tickSize}px`, fill: textColor,
      }, svg);
    }
    this._drawn = { rows: drawnRows, stacks, size, perDot };
  }

  /**
   * Text of `chart.dotPlot.<key>` with its parameters.
   * @param {string} key
   * @param {Record<string, string>} [params]
   * @returns {string}
   */
  _text(key, params = {}) {
    const full = `chart.dotPlot.${key}`;
    const val = this.context?.i18n?.t(full) ?? full;
    return val.replace(/\{(\w+)\}/g, (m, k) => params[k] ?? m);
  }

  /* ── Legend ──────────────────────────────────────────────── */

  /** @override */
  _getLegendItems() {
    return this._rows().map(({ group, index }) => {
      const { color, stroke } = this._colors(group, index);
      return {
        type: 'marker',
        symbol: this.config.pointSymbol || 'circle',
        color,
        stroke,
        strokeWidth: this.config.pointStrokeWidth ?? 1,
        label: group.name || String(index + 1),
        // A stable group key (row id, `rowId|level`) keeps legend place and eye.
        ...(group.key != null && { key: `s:${group.key}` }),
      };
    });
  }

  /* ── Tooltip ─────────────────────────────────────────────── */

  /** @override — the stack under the cursor: group, value or class limits, number of values. */
  _findNearby(dataX, dataY, _proximityPx) {
    if (!this._drawn) return [];
    const { rows, stacks, size, perDot } = this._drawn;
    const px = this._xScale(dataX);
    const py = this._yScale(dataY);
    const i = rows.length - 1 - Math.round(dataY);
    const row = rows[i];
    if (!row) return [];
    let best = null;
    for (const col of stacks.columns) {
      if (!col.counts[i]) continue;
      const dist = Math.abs(this._xScale(col.at) - px);
      if (dist <= Math.max(size / 2, 4) && (!best || dist < best.dist)) best = { col, dist };
    }
    if (!best) return [];
    const { col } = best;
    const top = row.base - Math.ceil(col.counts[i] / perDot) * size;
    if (py < top - 4 || py > row.base + 4) return [];
    const num = (v) => formatNumber(Number(v.toPrecision(12)), this.locale);
    const { color } = this._colors(row.group, row.index);
    return [{
      node: h('div', null,
        h('b', { style: `color:${resolveColor(color)}` }, row.group.name || String(row.index + 1)),
        h('br'),
        stacks.exact ? num(col.at) : `${num(col.lo)} – ${num(col.hi)}`,
        h('br'),
        `n = ${formatNumber(col.counts[i], this.locale)}`,
      ),
      px: this._xScale(col.at),
      py: top,
      color: resolveColor(color),
    }];
  }

  /* ── Editor ──────────────────────────────────────────────── */

  /** @override */
  _getSeriesDescriptors() {
    const cfg = this.config;
    return (cfg.groups || []).map((g, i) => ({
      index: i,
      getName: () => g.name || String(i + 1),
      setName: (v) => { g.name = v; },
      getColor: () => this._colors(g, i).color,
      setColor: (c) => { g.color = c; },
      isVisible: () => g.visible !== false,
      setVisible: (v) => { g.visible = v; },
      getSymbol: () => cfg.pointSymbol || 'circle',
      setSymbol: (v) => { cfg.pointSymbol = v; },
      getSize: () => cfg.pointSize ?? DEFAULT_SIZE,
      setSize: (v) => { cfg.pointSize = v; },
      getStroke: () => this._colors(g, i).stroke,
      setStroke: (c) => { g.stroke = c; },
      getStrokeWidth: () => cfg.pointStrokeWidth ?? 1,
      setStrokeWidth: (v) => { cfg.pointStrokeWidth = v; },
    }));
  }

  /** @override */
  _buildTypeEditor(inner, _t, onUpdate) {
    const cfg = this.config;
    const th = (key) => {
      const full = `chart.editor.dotPlot.${key}`;
      return this.context?.i18n?.t(full) ?? full;
    };
    const sec = edSection(th('appearance'));
    const row = edInlineNum(edCaption(th('binWidth'), 'dotPlot', 'binWidth'), cfg.binWidth ?? null, (v) => {
      if (v !== null && v <= 0) { setInvalid(input, th('binWidthInvalid')); return; }
      cfg.binWidth = v;
      onUpdate();
    }, { ...this._numberField(), optional: true });
    const input = row.querySelector('input');
    input.dataset.ed = 'binWidth';
    input.placeholder = this.context?.i18n?.t('chart.editor.auto') ?? '';
    // Kept as typed but not applied: the field says why the stacks are automatic.
    // Called on every render, as a change of the scale leaves this section standing.
    this._markBinWidth = () => {
      let reason = null;
      if (cfg.binWidth && this._isLog()) reason = th('binWidthLinearOnly');
      else if (cfg.binWidth && !this._stacks().applied) reason = th('binWidthTooSmall');
      setInvalid(input, reason);
    };
    this._markBinWidth();
    sec.appendChild(row);
    inner.appendChild(sec);
  }
}
