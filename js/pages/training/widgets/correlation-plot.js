/**
 * D.Mike — Course widget "correlation plot" (widgets/correlation-plot.js)
 *
 * Scatter of height (x) against shoe size (y) for the correlation course. The
 * lesson switches layers on step by step: mean lines, quadrant tints and
 * counts, deviation arrows, product rectangles, sign colours, sums (table and
 * bar chart), a cm/mm unit switch, standard units and r. Points are selected
 * by click or with the ‹ › stepper and, with `drag`, moved. Data are kept in
 * cm, live only for this mount and are never persisted. Selections, toggles
 * and presets feed the insight gates through `training-sim-progress` as
 * `{count, choices, values}`.
 *
 * Params (all optional): layers (subset of LAYERS), presets (ids of
 * PRESET_IDS, the first is the start data, default `original`), drag.
 */

import { PRESETS, PRESET_IDS, correlationStats, quadrantOf, toUnit } from '../correlation-data.js';
import { numberFormatter } from './number-format.js';
import { parseInline } from '../../../core/markdown-parser.js';
import { renderInlineMath } from '../../../core/katex-loader.js';

/** Every layer a lesson may switch on. */
export const LAYERS = ['means', 'quadrants', 'quadrantCounts', 'deviations', 'rects', 'signColors', 'sums', 'sumsBar', 'unitSwitch', 'standardUnits', 'r'];
/** Layers that build on visible mean lines; with one of them the means start shown. */
const AFTER_MEANS = ['deviations', 'rects', 'signColors', 'sums', 'sumsBar', 'unitSwitch', 'standardUnits', 'r'];
const QUADRANTS = ['tr', 'tl', 'bl', 'br'];
/** Axis range in standard units (s). */
const STANDARD_RANGE = 3.5;
const POINT_COLOR = 'var(--color-accent)';
const MEAN_COLOR = 'var(--color-accent)';
const POSITIVE = 'var(--color-success)';
const NEGATIVE = 'var(--color-error)';
const tint = (color, pct) => `color-mix(in srgb, ${color} ${pct}%, transparent)`;
const signColor = (v) => (v > 0 ? POSITIVE : v < 0 ? NEGATIVE : '');

/**
 * Context-help key of a table row; the four quadrant rows share one text.
 * @param {string} key row key
 * @returns {string}
 */
export function rowHelpKey(key) {
  return `training.course.correlation.help.${QUADRANTS.includes(key) ? 'quadrant' : key}`;
}

/**
 * Alpine component factory (registered as `trainingCorrelationPlot`).
 * @param {{i18n: {t: Function}, chartManager?: object}} ctx page context
 * @returns {object} Alpine data object
 */
export function correlationPlotComponent(ctx) {
  const t = (key, vars) => ctx.i18n.t(`training.course.correlation.${key}`, vars);
  const fmt = numberFormatter(ctx);
  // Data (cm), progress and chart handles stay outside Alpine's reactive proxy.
  let data = { x: [], y: [] };
  let stats = correlationStats([], []);
  let chosen = new Set();
  let values = {};
  let root = null;
  let charts = { plot: null, bar: null };
  let destroyed = false;

  const record = (setting, value) => {
    values[setting] = { ...values[setting], [value]: 1 };
  };

  return {
    layers: [],
    presetChoices: ['original'],
    drag: false,
    preset: 'original',
    unit: 'cm',
    standard: false,
    meansShown: false,
    showAll: false,
    /** Index of the selected point, -1 for none. */
    selected: -1,
    /** Reactive: bumped on every data change so cells and attributes re-evaluate. */
    revision: 0,

    /**
     * Initialise from the block's params and create the charts.
     * @param {HTMLElement} el widget root (event target)
     * @param {object} params block params
     */
    async setup(el, params) {
      root = el;
      const p = params || {};
      this.layers = Array.isArray(p.layers) ? LAYERS.filter((l) => p.layers.includes(l)) : [];
      if (Array.isArray(p.presets)) {
        const ids = p.presets.filter((id) => PRESET_IDS.includes(id));
        if (ids.length) this.presetChoices = ids;
      }
      this.drag = p.drag === true;
      this.meansShown = this.layers.some((l) => AFTER_MEANS.includes(l));
      chosen = new Set();
      values = {};
      if (this.hasLayer('unitSwitch')) record('unit', this.unit);
      this.load(this.presetChoices[0]);
      // Root attributes (data-r, data-numerator) were bound before setup and read
      // non-reactive stats: bump the revision so Alpine re-evaluates them.
      this.revision++;
      this.report();
      await this.createCharts();
    },

    async createCharts() {
      const cm = ctx.chartManager;
      if (!cm || !root.querySelector) return;
      await new Promise((resolve) => setTimeout(resolve, 0));
      const plotEl = root.querySelector('.training-correlation__chart');
      if (!plotEl || destroyed) return;
      const plot = await cm.create(plotEl, 'scatter', this.chartConfig());
      if (destroyed) { cm.destroy(plot); return; }
      charts.plot = plot;
      if (!this.hasLayer('sumsBar')) return;
      const barEl = root.querySelector('.training-correlation__bar');
      if (!barEl) return;
      const bar = await cm.create(barEl, 'bar', this.barConfig());
      if (destroyed) { cm.destroy(bar); return; }
      charts.bar = bar;
    },

    /** Alpine calls this when the widget leaves the page: release every chart. */
    destroy() {
      destroyed = true;
      const cm = ctx.chartManager;
      if (cm) Object.values(charts).forEach((chart) => chart && cm.destroy(chart));
      charts = { plot: null, bar: null };
    },

    // ---------- template helpers ----------

    label(key, vars) { return t(key, vars); },
    /**
     * Render a table row label; `$…$` parts become KaTeX formulas.
     * @param {HTMLElement} el
     * @param {string} text
     */
    renderLabel(el, text) {
      // The row label is a context help anchor: keep its injected help button.
      const button = el.querySelector(':scope > .context-help__btn');
      el.replaceChildren(...parseInline(text), ...(button ? [button] : []));
      renderInlineMath(el);
    },
    presetLabel(id) { return t(`preset.${id}`); },
    rowHelpKey,
    /** @param {string} name layer name */
    hasLayer(name) { return this.layers.includes(name); },
    showPresets() { return this.presetChoices.length > 1; },
    isPreset(id) { return id === this.preset; },
    isUnit(u) { return u === this.unit; },
    rAttr() { return this.revision >= 0 && Number.isFinite(stats.r) ? stats.r.toFixed(4) : ''; },
    numeratorAttr() { return this.revision >= 0 ? this.view().numerator.toFixed(2) : ''; },
    standardAttr() { return this.standard ? '1' : '0'; },
    selectedAttr() { return this.selected >= 0 ? String(this.selected) : ''; },
    rBoxText() { return this.revision >= 0 ? `r ≈ ${fmt(stats.r)}` : ''; },

    /** Line under the stepper naming the selected point (also read by screen readers). */
    pointText() {
      const i = this.selected;
      if (this.revision < 0 || i < 0) return t('noPoint');
      return t('point', { i: i + 1, x: fmt(toUnit([data.x[i]], this.unit)[0], null), unit: this.unit, y: fmt(data.y[i], null) });
    },

    /** Table rows in order, one group per active layer. */
    rows() {
      const keys = ['n'];
      const add = (layer, list) => { if (this.hasLayer(layer)) keys.push(...list); };
      add('means', ['meanX', 'meanY']);
      add('quadrantCounts', QUADRANTS);
      add('deviations', ['dx', 'dy']);
      add('rects', ['product']);
      add('sums', ['positiveSum', 'negativeSum', 'numerator']);
      add('r', ['r']);
      const std = ['dx', 'dy', 'product', 'numerator'];
      return keys.map((key) => ({ key, label: t(this.standard && std.includes(key) ? `${key}Standard` : key) }));
    },

    /**
     * Display text of one table cell, in the current unit or in standard units.
     * @param {string} key row key
     * @returns {string}
     */
    cell(key) {
      if (this.revision < 0) return '';
      const v = this.view();
      const i = this.selected;
      const meansOnly = ['meanX', 'meanY', ...QUADRANTS];
      if (meansOnly.includes(key) && !this.meansShown) return '–';
      if (key === 'n') return String(stats.n);
      if (key === 'meanX') return fmt(v.meanX);
      if (key === 'meanY') return fmt(v.meanY);
      if (QUADRANTS.includes(key)) return String(stats.dx.filter((d, k) => quadrantOf(d, stats.dy[k]) === key).length);
      if (key === 'positiveSum') return fmt(v.positiveSum);
      if (key === 'negativeSum') return fmt(v.negativeSum);
      if (key === 'numerator') return fmt(v.numerator);
      if (key === 'r') return fmt(stats.r, 4);
      if (i < 0) return '–';
      if (key === 'dx') return fmt(v.dx[i]);
      if (key === 'dy') return fmt(v.dy[i]);
      if (key === 'product') return fmt(v.dx[i] * v.dy[i]);
      return '–';
    },

    /**
     * Coordinates and sums as drawn: the current unit, or z scores in standard units.
     * @returns {{x: number[], y: number[], meanX: number, meanY: number, dx: number[], dy: number[], positiveSum: number, negativeSum: number, numerator: number}}
     */
    view() {
      const s = this.standard ? correlationStats(stats.zx, stats.zy) : correlationStats(toUnit(data.x, this.unit), data.y);
      const x = this.standard ? stats.zx : toUnit(data.x, this.unit);
      const y = this.standard ? stats.zy : data.y;
      // z scores average to zero only up to rounding noise, which would print as a signed zero.
      const meanX = this.standard ? 0 : s.meanX;
      const meanY = this.standard ? 0 : s.meanY;
      return { x, y, meanX, meanY, dx: s.dx, dy: s.dy, positiveSum: s.positiveSum, negativeSum: s.negativeSum, numerator: s.numerator };
    },

    // ---------- interaction ----------

    /** @param {string} id preset to load (cm data), resets drags */
    load(id) {
      const preset = PRESETS[id];
      data = { x: preset.x.slice(), y: preset.y.slice() };
      this.preset = id;
      if (this.selected >= data.x.length) this.selected = -1;
      this.recompute();
    },

    /** @param {string} id preset button */
    setPreset(id) {
      if (!this.presetChoices.includes(id)) return;
      this.load(id);
      if (id !== 'original') record('preset', id);
      this.changed();
    },

    /** @param {'cm'|'mm'} u unit of the height axis */
    setUnit(u) {
      if (u !== 'cm' && u !== 'mm') return;
      this.unit = u;
      record('unit', u);
      if (this.standard) record('standardUnit', u);
      this.changed();
    },

    toggleMeans() {
      this.meansShown = !this.meansShown;
      if (this.meansShown) record('means', 'on');
      this.changed();
    },

    toggleShowAll() {
      this.showAll = !this.showAll;
      if (this.showAll) record('showAll', 'on');
      this.changed();
    },

    toggleStandard() {
      this.standard = !this.standard;
      if (this.standard) record('standardUnit', this.unit);
      this.changed();
    },

    /** @param {number} index point to select (click or stepper) */
    select(index) {
      if (!Number.isInteger(index) || index < 0 || index >= data.x.length) return;
      this.selected = index;
      chosen.add(index);
      const q = quadrantOf(stats.dx[index], stats.dy[index]);
      if (q) record('quadrant', q);
      this.changed();
    },

    prevPoint() {
      const n = data.x.length;
      this.select(this.selected < 0 ? n - 1 : (this.selected - 1 + n) % n);
    },

    nextPoint() {
      this.select(this.selected < 0 ? 0 : (this.selected + 1) % data.x.length);
    },

    /**
     * Drag release: store the point in cm. Ignored without `drag` or in standard units.
     * @param {{index: number, x: number, y: number}} payload data coordinates of the chart
     */
    movePoint(payload) {
      const i = payload && payload.index;
      if (!this.drag || this.standard || !Number.isInteger(i) || i < 0 || i >= data.x.length) return;
      if (!Number.isFinite(payload.x) || !Number.isFinite(payload.y)) return;
      data.x[i] = this.unit === 'mm' ? payload.x / 10 : payload.x;
      data.y[i] = payload.y;
      this.recompute();
      this.changed();
    },

    /**
     * Command from the scatter's point roles.
     * @param {string} role 'selectPoint' | 'movePoint'
     * @param {{series: number, index: number, x?: number, y?: number}} payload
     */
    command(role, payload) {
      if (role === 'selectPoint') this.select(payload && payload.index);
      else if (role === 'movePoint') this.movePoint(payload);
    },

    recompute() {
      stats = correlationStats(data.x, data.y);
    },

    /** Redraw the charts and announce the progress. */
    changed() {
      this.revision++;
      const cm = ctx.chartManager;
      if (cm && charts.plot) cm.update(charts.plot, this.chartConfig());
      if (cm && charts.bar) cm.update(charts.bar, this.barConfig());
      this.report();
    },

    /** Announce distinct selected points and the settings tried in this mount. */
    report() {
      if (!root) return;
      const copy = {};
      for (const [k, v] of Object.entries(values)) copy[k] = { ...v };
      root.dispatchEvent(new CustomEvent('training-sim-progress', {
        bubbles: true,
        detail: { count: 0, choices: chosen.size, values: copy },
      }));
    },

    // ---------- charts ----------

    /** Axis range of the current preset, unit and scale. */
    range() {
      if (this.standard) return { xMin: -STANDARD_RANGE, xMax: STANDARD_RANGE, yMin: -STANDARD_RANGE, yMax: STANDARD_RANGE };
      const preset = PRESETS[this.preset];
      const [xMin, xMax] = toUnit(preset.xRange, this.unit);
      return { xMin, xMax, yMin: preset.yRange[0], yMax: preset.yRange[1] };
    },

    /** Quadrant tints, deviation arrows and product rectangles. */
    shapes(v, box) {
      const shapes = [];
      if (!this.meansShown) return shapes;
      const { meanX: mx, meanY: my } = v;
      if (this.hasLayer('quadrants')) {
        const quad = (key, x0, x1, y0, y1, color) => shapes.push({ kind: 'rect', x0, x1, y0, y1, fill: tint(color, 8), key: `quadrant-${key}` });
        quad('tr', mx, box.xMax, my, box.yMax, POSITIVE);
        quad('tl', box.xMin, mx, my, box.yMax, NEGATIVE);
        quad('bl', box.xMin, mx, box.yMin, my, POSITIVE);
        quad('br', mx, box.xMax, box.yMin, my, NEGATIVE);
      }
      const sel = this.selected;
      if (this.hasLayer('rects')) {
        const shown = this.showAll ? v.x.map((_, k) => k) : sel >= 0 ? [sel] : [];
        for (const k of shown) {
          const color = signColor(v.dx[k] * v.dy[k]) || POINT_COLOR;
          shapes.push({
            kind: 'rect', x0: mx, x1: v.x[k], y0: my, y1: v.y[k], fill: tint(color, 22), stroke: color, strokeWidth: 1,
            key: `rect-${k}`, ...(k === sel ? { label: t('rectLabel') } : {}),
          });
        }
      }
      if (this.hasLayer('deviations') && sel >= 0) {
        const signed = (d) => `${d > 0 ? '+' : ''}${fmt(d)}`;
        shapes.push(
          { kind: 'segment', x0: mx, y0: v.y[sel], x1: v.x[sel], y1: v.y[sel], arrow: 'end', strokeWidth: 2, key: 'deviation-x', label: signed(v.dx[sel]) },
          { kind: 'segment', x0: v.x[sel], y0: my, x1: v.x[sel], y1: v.y[sel], arrow: 'end', strokeWidth: 2, key: 'deviation-y', label: signed(v.dy[sel]) },
        );
      }
      return shapes;
    },

    chartConfig() {
      const v = this.view();
      const box = this.range();
      const series = { name: t('series'), x: v.x, y: v.y, color: POINT_COLOR };
      if (this.hasLayer('signColors')) series.colors = v.dx.map((d, k) => signColor(d * v.dy[k]));
      const refLines = this.meansShown ? [
        { dir: 'v', value: v.meanX, label: `x̄ = ${fmt(v.meanX)}`, showLabel: true, dash: 'dash', width: 1.5, color: MEAN_COLOR },
        { dir: 'h', value: v.meanY, label: `ȳ = ${fmt(v.meanY)}`, showLabel: true, dash: 'dash', width: 1.5, color: MEAN_COLOR },
      ] : [];
      const xAxis = this.standard ? 'xStandard' : this.unit === 'mm' ? 'xMm' : 'xCm';
      return {
        series: [series],
        xLabel: t(`axis.${xAxis}`),
        yLabel: t(this.standard ? 'axis.yStandard' : 'axis.y'),
        ...box,
        xExact: true,
        yExact: true,
        xDec: null,
        yDec: null,
        xDragDec: this.standard ? null : 0,
        yDragDec: this.standard ? null : 0,
        showModebar: false,
        showLegend: false,
        refLines,
        shapes: this.shapes(v, box),
        commandRoles: this.drag && !this.standard ? ['selectPoint', 'movePoint'] : ['selectPoint'],
        onCommand: (role, payload) => this.command(role, payload),
      };
    },

    /** Two bars: the green sum and the red sum as an absolute value. */
    barConfig() {
      const v = this.view();
      return {
        categories: [t('bar.positive'), t('bar.negative')],
        groups: [{ name: t('bar.sum'), values: [v.positiveSum, Math.abs(v.negativeSum)], color: POSITIVE, colors: [POSITIVE, NEGATIVE] }],
        yLabel: t('bar.axis'),
        showModebar: false,
        showLegend: false,
      };
    },
  };
}
