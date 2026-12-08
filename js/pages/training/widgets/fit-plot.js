/**
 * D.Mike — Course widget "fit plot" (widgets/fit-plot.js)
 *
 * Scatter of height (x, cm) against shoe size (y, EU) for the R² lesson, on
 * the same axes as lessons 1 and 2. Compares guessing without the line (ȳ for
 * everyone, squares on yᵢ − ȳ) with guessing with it (residual squares),
 * splits a point's deviation into an explained and a residual part, shows R²,
 * r, the reverse line's R², the typical miss S with a ±2S band, presets,
 * point dragging and an x window. A second and third chart (SS bar, residual
 * plot) come from ssBarConfig() and residualConfig(). The line is the
 * least-squares line (`ls`) or turned about the mean point (`pivot`, slope
 * 0 … 0.44). Data live only for this mount and are never persisted. Selections
 * and toggles feed the insight gates through `training-sim-progress` as
 * `{count, choices, values}`.
 *
 * Params (all optional): line ('ls'|'pivot', default 'ls'), presets (ids of
 * PRESET_IDS, the first is the start data), xWindow ([lo, hi] cm), and the
 * boolean OPTIONS.
 */

import { PRESETS, PRESET_IDS } from '../correlation-data.js';
import { HANDLE_X, sseFor, residualsFor, lineThroughMean, reverseLine, fitStats, r2For, windowed } from '../regression-data.js';
import { numberFormatter } from './number-format.js';
import { measurePixelRatio, squareShape, cycleIndex, clampPivotSlope } from './regression-shared.js';
import { parseInline } from '../../../core/markdown-parser.js';
import { renderInlineMath } from '../../../core/katex-loader.js';

/** Every boolean option a lesson may switch on. */
export const OPTIONS = ['baseline', 'totalSquares', 'withLine', 'residualSquares', 'decomposition', 'ssBar', 'ssTable', 'r2', 'rRow', 'reverseLine', 'sRow', 'band', 'residuals', 'residualPlot', 'drag'];
/** Slopes the pivot line may take: 0 is the ȳ line (R² = 0), 0.44 keeps the handle inside y 35–49. */
export const PIVOT_SPAN = [0, 0.44];
const LINE_MODES = ['ls', 'pivot'];
const PIVOT_START = 0.1;
const POINT_COLOR = 'var(--color-accent)';
const LINE_COLOR = 'var(--color-accent)';
const HANDLE_COLOR = 'var(--color-text-primary)';
const NEUTRAL = 'var(--color-text-secondary)';
const EXPLAINED = 'var(--color-accent)';
const MUTED = 'color-mix(in srgb, var(--color-text-secondary) 35%, transparent)';
const SELECTED = 'var(--color-text-primary)';
/** Smallest half-height of the residual plot's y axis (shoe sizes). */
const RESIDUAL_MIN_SPAN = 3;
/** Rounding noise around zero (e.g. R² of the ȳ line) is shown as exactly 0. */
const clean = (v) => (Math.abs(v) < 1e-12 ? 0 : v);
const attr = (v, digits = 4) => (Number.isFinite(v) ? clean(v).toFixed(digits) : '');

/**
 * Alpine component factory (registered as `trainingFitPlot`).
 * @param {{i18n: {t: Function}, chartManager?: object}} ctx page context
 * @returns {object} Alpine data object
 */
export function fitPlotComponent(ctx) {
  const t = (key, vars) => ctx.i18n.t(`training.course.fit.${key}`, vars);
  const fmt = numberFormatter(ctx);
  // Data, statistics, progress and chart handles stay outside Alpine's reactive proxy.
  let data = { x: [], y: [] };
  /** Fit of the points in use (all, or those inside the window). */
  let fit = fitStats([], []);
  /** Per original index: inside the window (all true without one). */
  let inside = [];
  let values = {};
  let selections = new Set();
  let xWindow = null;
  let root = null;
  let charts = { plot: null, bar: null, residuals: null };
  let observer = null;
  let destroyed = false;
  let pixelRatio = 1;

  const record = (setting, value) => {
    values[setting] = { ...values[setting], [value]: 1 };
  };

  return {
    options: [],
    lineMode: 'ls',
    presetChoices: ['original'],
    preset: 'original',
    slope: PIVOT_START,
    allSquares: false,
    withLineOn: false,
    reverseOn: false,
    bandOn: false,
    windowOn: false,
    /** Index of the selected point, -1 for none. */
    selected: -1,
    /** Reactive: bumped on every change so cells and attributes re-evaluate. */
    revision: 0,

    /**
     * Initialise from the block's params and create the charts.
     * @param {HTMLElement} el widget root (event target)
     * @param {object} params block params
     */
    async setup(el, params) {
      root = el;
      const p = params || {};
      this.options = OPTIONS.filter((o) => p[o] === true);
      this.lineMode = LINE_MODES.includes(p.line) ? p.line : 'ls';
      if (Array.isArray(p.presets)) {
        const ids = p.presets.filter((id) => PRESET_IDS.includes(id));
        if (ids.length) this.presetChoices = ids;
      }
      xWindow = Array.isArray(p.xWindow) && p.xWindow.length === 2 && p.xWindow.every(Number.isFinite) ? p.xWindow.slice() : null;
      values = {};
      selections = new Set();
      this.slope = PIVOT_START;
      this.load(this.presetChoices[0]);
      this.revision++;
      this.report();
      await this.createCharts();
    },

    async createCharts() {
      const cm = ctx.chartManager;
      if (!cm || !root || !root.querySelector) return;
      await new Promise((resolve) => setTimeout(resolve, 0));
      const plotEl = root.querySelector('.training-fit__chart');
      if (!plotEl || destroyed) return;
      const plot = await cm.create(plotEl, 'scatter', this.chartConfig());
      if (destroyed) { cm.destroy(plot); return; }
      charts.plot = plot;
      this.measure();
      const extra = [['ssBar', '.training-fit__bar', 'bar', 'bar', () => this.ssBarConfig()],
        ['residualPlot', '.training-fit__residuals', 'scatter', 'residuals', () => this.residualConfig()]];
      for (const [opt, selector, type, slot, config] of extra) {
        const el = this.hasOpt(opt) ? root.querySelector(selector) : null;
        if (!el) continue;
        const chart = await cm.create(el, type, config());
        if (destroyed) { cm.destroy(chart); return; }
        charts[slot] = chart;
      }
      if (typeof ResizeObserver === 'function') {
        observer = new ResizeObserver(() => requestAnimationFrame(() => this.measure()));
        observer.observe(plotEl);
      }
    },

    /** Alpine calls this when the widget leaves the page: release every chart. */
    destroy() {
      destroyed = true;
      if (observer) observer.disconnect();
      observer = null;
      const cm = ctx.chartManager;
      if (cm) Object.values(charts).forEach((chart) => chart && cm.destroy(chart));
      charts = { plot: null, bar: null, residuals: null };
    },

    /** Read the plot area's pixel size so squares come out square on screen. */
    measure() {
      if (destroyed) return;
      const ratio = measurePixelRatio(root, '.training-fit__chart', this.range());
      if (!(ratio > 0) || Math.abs(ratio - pixelRatio) < 1e-6 * pixelRatio) return;
      pixelRatio = ratio;
      this.redraw();
    },

    // ---------- template helpers ----------

    label(key, vars) { return t(key, vars); },
    /**
     * Render a table row label; `$…$` parts become KaTeX formulas.
     * @param {HTMLElement} el
     * @param {string} text
     */
    renderLabel(el, text) {
      const button = el.querySelector(':scope > .context-help__btn');
      el.replaceChildren(...parseInline(text), ...(button ? [button] : []));
      renderInlineMath(el);
    },
    presetLabel(id) { return t(`preset.${id}`); },
    windowLabel() { return xWindow ? t('window', { lo: fmt(xWindow[0], 0), hi: fmt(xWindow[1], 0) }) : ''; },
    rowHelpKey(key) { return `training.course.fit.help.${key}`; },
    /** @param {string} name option name */
    hasOpt(name) { return this.options.includes(name); },
    isLine(mode) { return this.lineMode === mode; },
    hasWindow() { return xWindow !== null; },
    showPresets() { return this.presetChoices.length > 1; },
    isPreset(id) { return id === this.preset; },
    showBar() { return this.hasOpt('ssBar') && this.lineMode === 'ls'; },
    showStepper() { return this.hasOpt('residuals') || this.hasOpt('residualSquares') || this.hasOpt('totalSquares') || this.hasOpt('decomposition') || this.hasOpt('residualPlot'); },

    ssTotalAttr() { return this.revision >= 0 ? attr(fit.ssTotal) : ''; },
    ssRegAttr() { return this.revision >= 0 && this.lineMode === 'ls' ? attr(fit.ssReg) : ''; },
    ssErrorAttr() { return this.revision >= 0 ? attr(this.lineSse()) : ''; },
    r2Attr() { return this.revision >= 0 ? attr(this.r2()) : ''; },
    r2ReverseAttr() { return this.revision >= 0 && this.reverseOn ? attr(this.r2Reverse()) : ''; },
    sAttr() { return this.revision >= 0 ? attr(fit.s) : ''; },
    bandCountAttr() { const n = this.bandCount(); return this.revision >= 0 && Number.isFinite(n) ? String(n) : ''; },
    withLineAttr() { return this.revision >= 0 && this.lineShown() ? 'on' : 'off'; },
    windowAttr() { return this.windowOn ? 'on' : 'off'; },
    selectedAttr() { return this.selected >= 0 ? String(this.selected) : ''; },

    /** Line under the stepper naming the selected point (also read by screen readers). */
    pointText() {
      const i = this.selected;
      if (this.revision < 0 || i < 0) return t('noPoint');
      return t('point', { i: i + 1, x: fmt(data.x[i], null), y: fmt(data.y[i], null) });
    },

    /** Table rows in order, one group per active option. */
    rows() {
      const keys = [];
      if (this.hasOpt('ssTable')) {
        keys.push('ssTotal');
        if (this.lineMode === 'ls' && this.lineShown() && !this.hasOpt('withLine')) keys.push('ssReg');
        if (this.hasOpt('withLine') || this.lineShown()) keys.push('ssError');
      }
      if (this.hasOpt('decomposition') && this.selected >= 0) keys.push('selDev', 'selExplained', 'selResidual');
      if (this.hasOpt('r2')) keys.push('r2');
      if (this.hasOpt('rRow')) keys.push('r');
      if (this.reverseOn) keys.push('r2Reverse');
      if (this.hasOpt('sRow')) keys.push('s', 'sy');
      if (this.bandOn) keys.push('bandCount');
      return keys.map((key) => ({ key, label: t(`row.${key}`) }));
    },

    /**
     * Display text of one table cell.
     * @param {string} key row key
     * @returns {string}
     */
    cell(key) {
      if (this.revision < 0) return '';
      const signed = (v) => (Number.isFinite(v) && clean(v) > 0 ? `+${fmt(v)}` : fmt(clean(v)));
      const parts = this.selectedParts();
      if (key === 'ssTotal') return fmt(fit.ssTotal);
      if (key === 'ssReg') return fmt(fit.ssReg);
      if (key === 'ssError') return fmt(this.lineSse());
      if (key === 'selDev') return signed(parts.dev);
      if (key === 'selExplained') return signed(parts.explained);
      if (key === 'selResidual') return signed(parts.residual);
      if (key === 'r2') return fmt(clean(this.r2()));
      if (key === 'r') return fmt(fit.r);
      if (key === 'r2Reverse') return fmt(this.r2Reverse());
      if (key === 's') return fmt(fit.s);
      if (key === 'sy') return fmt(fit.sy);
      if (key === 'bandCount') {
        const n = this.bandCount();
        return Number.isFinite(n) ? t('bandOf', { k: n, n: fit.n }) : '–';
      }
      return '–';
    },

    // ---------- derived values ----------

    /** The least-squares or pivot line is drawn (otherwise only ȳ). */
    lineShown() {
      return this.hasOpt('withLine') ? this.withLineOn : !this.hasOpt('baseline');
    },
    /** The line in use. @returns {{b: number, a: number}} */
    currentLine() {
      if (this.lineMode === 'pivot') return lineThroughMean(fit, this.slope);
      return { b: fit.b, a: fit.a };
    },
    /** Points in use: all, or those inside the window. */
    active() {
      return { x: data.x.filter((_, i) => inside[i]), y: data.y.filter((_, i) => inside[i]) };
    },
    /** Residuals per original index (outside the window too, but not drawn there). */
    residuals() { return residualsFor(data.x, data.y, this.currentLine()); },
    lineSse() { const a = this.active(); return fit.n >= 2 ? sseFor(a.x, a.y, this.currentLine()) : NaN; },
    r2() {
      if (this.lineMode === 'ls') return fit.r2;
      const a = this.active();
      return r2For(a.x, a.y, this.currentLine());
    },
    r2Reverse() { const a = this.active(); return fitStats(a.y, a.x).r2; },
    /** Points within the line ± 2S. */
    bandCount() {
      if (!Number.isFinite(fit.s)) return NaN;
      return this.residuals().filter((e, i) => inside[i] && Math.abs(e) <= 2 * fit.s).length;
    },
    /** Deviation of the selected point from ȳ, split at ŷ. @returns {{dev: number, explained: number, residual: number}} */
    selectedParts() { return this.selectedPartsAt(this.selected); },
    /** @param {number} i point index @returns {{dev: number, explained: number, residual: number}} */
    selectedPartsAt(i) {
      if (i < 0 || i >= data.x.length) return { dev: NaN, explained: NaN, residual: NaN };
      const l = this.currentLine();
      const yHat = l.a + l.b * data.x[i];
      return { dev: data.y[i] - fit.meanY, explained: yHat - fit.meanY, residual: data.y[i] - yHat };
    },

    // ---------- interaction ----------

    /** @param {string} id preset to load, resets drags */
    load(id) {
      const preset = PRESETS[id];
      data = { x: preset.x.slice(), y: preset.y.slice() };
      this.preset = id;
      if (this.selected >= data.x.length) this.selected = -1;
      this.recompute();
      if (this.lineMode === 'pivot') this.slope = clampPivotSlope(fit, this.slope, preset.yRange, PIVOT_SPAN);
    },

    /** @param {string} id preset button */
    setPreset(id) {
      if (!this.presetChoices.includes(id)) return;
      this.load(id);
      if (id !== 'original') record('preset', id);
      this.changed();
    },

    /** @param {number} delta change of the pivot slope */
    stepSlope(delta) {
      if (this.lineMode !== 'pivot') return;
      this.setSlope(this.slope + delta);
    },

    /** @param {number} b new pivot slope, clamped to PIVOT_SPAN and the reachable range */
    setSlope(b) {
      this.slope = clampPivotSlope(fit, b, PRESETS[this.preset].yRange, PIVOT_SPAN);
      if (Number.isFinite(fit.b) && this.slope !== fit.b) record('turn', this.slope < fit.b ? 'below' : 'above');
      this.changed();
    },

    toggleWithLine() {
      this.withLineOn = !this.withLineOn;
      if (this.withLineOn) record('withLine', 'on');
      this.changed();
    },

    toggleAllSquares() {
      this.allSquares = !this.allSquares;
      if (this.allSquares) record('showSquares', 'on');
      this.changed();
    },

    toggleReverse() {
      this.reverseOn = !this.reverseOn;
      if (this.reverseOn) record('reverse', 'on');
      this.changed();
    },

    toggleBand() {
      this.bandOn = !this.bandOn;
      if (this.bandOn) record('band', 'on');
      this.changed();
    },

    toggleWindow() {
      if (!xWindow) return;
      this.windowOn = !this.windowOn;
      if (this.windowOn) record('window', 'on');
      this.recompute();
      this.changed();
    },

    /** @param {number} index point to select (click in either chart, or stepper) */
    select(index) {
      if (!Number.isInteger(index) || index < 0 || index >= data.x.length) return;
      this.selected = index;
      selections.add(index);
      this.changed();
    },

    prevPoint() { this.select(cycleIndex(this.selected, data.x.length, -1)); },
    nextPoint() { this.select(cycleIndex(this.selected, data.x.length, 1)); },

    /**
     * Drag release. Series 1 = pivot handle (only y counts), series 0 = points (only with `drag`).
     * @param {{series: number, index: number, x: number, y: number}} payload data coordinates
     */
    movePoint(payload) {
      if (!payload || !Number.isFinite(payload.y)) return;
      if (payload.series === 1) {
        if (this.lineMode === 'pivot') this.setSlope((payload.y - fit.meanY) / (HANDLE_X[1] - fit.meanX));
        return;
      }
      const i = payload.index;
      if (!this.hasOpt('drag') || !Number.isInteger(i) || i < 0 || i >= data.x.length || !Number.isFinite(payload.x)) return;
      data.x[i] = payload.x;
      data.y[i] = payload.y;
      this.recompute();
      this.changed();
    },

    /**
     * Command from a scatter's point roles (main plot or residual plot).
     * @param {string} role 'selectPoint' | 'movePoint'
     * @param {{series: number, index: number, x?: number, y?: number}} payload
     */
    command(role, payload) {
      if (role === 'selectPoint') { if (payload && payload.series === 0) this.select(payload.index); }
      else if (role === 'movePoint') this.movePoint(payload);
    },

    recompute() {
      if (this.windowOn && xWindow) {
        const w = windowed(data.x, data.y, xWindow);
        inside = w.inside;
        fit = fitStats(w.x, w.y);
      } else {
        inside = data.x.map(() => true);
        fit = fitStats(data.x, data.y);
      }
    },

    /** Announce the progress, then redraw. */
    changed() {
      this.revision++;
      this.report();
      this.redraw();
    },

    redraw() {
      const cm = ctx.chartManager;
      if (cm && charts.plot) cm.update(charts.plot, this.chartConfig());
      if (cm && charts.bar) cm.update(charts.bar, this.ssBarConfig());
      if (cm && charts.residuals) cm.update(charts.residuals, this.residualConfig());
    },

    /** Announce distinct selected points and the settings tried in this mount. */
    report() {
      if (!root) return;
      const copy = {};
      for (const [k, v] of Object.entries(values)) copy[k] = { ...v };
      root.dispatchEvent(new CustomEvent('training-sim-progress', {
        bubbles: true,
        detail: { count: 0, choices: selections.size, values: copy },
      }));
    },

    // ---------- chart ----------

    /** Axis range of the current preset. */
    range() {
      const preset = PRESETS[this.preset];
      return { xMin: preset.xRange[0], xMax: preset.xRange[1], yMin: preset.yRange[0], yMax: preset.yRange[1] };
    },

    /** Indexes whose squares are drawn: all inside, or the selected one. */
    squareIndexes() {
      if (this.allSquares) return data.x.map((_, k) => k).filter((k) => inside[k]);
      return this.selected >= 0 && inside[this.selected] ? [this.selected] : [];
    },

    /** ȳ line, line, reverse line, squares, residuals, decomposition and band. */
    shapes(box) {
      const shapes = [];
      const [x0, x1] = this.windowOn && xWindow ? xWindow : [box.xMin, box.xMax];
      const across = (l, key, extra) => {
        if (!Number.isFinite(l.b) || !Number.isFinite(l.a)) return;
        shapes.push({ kind: 'segment', x0, y0: l.a + l.b * x0, x1, y1: l.a + l.b * x1, key, ...extra });
      };
      const vertical = (k, from, to, key, stroke, strokeWidth) => {
        shapes.push({ kind: 'segment', x0: data.x[k], y0: from, x1: data.x[k], y1: to, stroke, strokeWidth, key });
      };
      const shown = this.lineShown();
      const line = this.currentLine();
      const meanY = fit.meanY;
      if (this.hasOpt('baseline') && !shown && Number.isFinite(meanY)) {
        across({ b: 0, a: meanY }, 'baseline', { stroke: LINE_COLOR, strokeWidth: 2, dash: 'dash', label: `ȳ = ${fmt(meanY)}` });
      }
      if (this.hasOpt('totalSquares') && !shown && Number.isFinite(meanY)) {
        for (const k of this.squareIndexes()) shapes.push(squareShape(data.x[k], meanY, data.y[k], pixelRatio, `total-square-${k}`));
        data.x.forEach((_, k) => { if (inside[k]) vertical(k, meanY, data.y[k], `total-dev-${k}`, NEUTRAL, k === this.selected ? 2.5 : 1.5); });
      }
      if (this.reverseOn) across(reverseLine(fit), 'reverse', { stroke: NEUTRAL, strokeWidth: 2, dash: 'dash' });
      if (!shown) return shapes;
      across(line, 'line', { stroke: LINE_COLOR, strokeWidth: 2.5 });
      if (!Number.isFinite(line.b) || !Number.isFinite(line.a)) return shapes;
      const res = this.residuals();
      if (this.hasOpt('residualSquares')) {
        for (const k of this.squareIndexes()) shapes.push(squareShape(data.x[k], data.y[k] - res[k], data.y[k], pixelRatio, `square-${k}`));
      }
      if (this.hasOpt('residuals') || this.hasOpt('residualSquares')) {
        res.forEach((e, k) => { if (inside[k]) vertical(k, data.y[k] - e, data.y[k], `residual-${k}`, NEUTRAL, k === this.selected ? 2.5 : 1.5); });
      }
      if (this.hasOpt('decomposition') && this.selected >= 0) {
        const k = this.selected;
        const yHat = data.y[k] - res[k];
        vertical(k, meanY, yHat, `explained-${k}`, EXPLAINED, 3.5);
        vertical(k, yHat, data.y[k], `rest-${k}`, NEUTRAL, 3.5);
      }
      if (this.bandOn && Number.isFinite(fit.s)) {
        const band = { stroke: NEUTRAL, strokeWidth: 1.5, dash: 'dash' };
        across({ b: line.b, a: line.a + 2 * fit.s }, 'band-upper', band);
        across({ b: line.b, a: line.a - 2 * fit.s }, 'band-lower', band);
      }
      return shapes;
    },

    /** One stacked bar: SS total = SS regression + SS error (least-squares line only). */
    ssBarConfig() {
      return {
        categories: [t('bar.total')],
        groups: [
          { name: t('bar.regression'), values: [fit.ssReg], color: EXPLAINED },
          { name: t('bar.error'), values: [fit.ssError], color: NEUTRAL },
        ],
        stacked: true,
        yLabel: t('bar.axis'),
        showModebar: false,
        showLegend: true,
      };
    },

    /** Residuals over height with a zero line; the selected point is highlighted, clicks select. */
    residualConfig() {
      const box = this.range();
      const line = this.currentLine();
      const ok = Number.isFinite(line.b) && Number.isFinite(line.a);
      const res = ok ? this.residuals() : [];
      const idx = res.map((_, k) => k).filter((k) => inside[k]);
      const top = Math.max(RESIDUAL_MIN_SPAN, Math.ceil(Math.max(0, ...idx.map((k) => Math.abs(res[k])))));
      return {
        series: [{
          name: t('series'),
          x: idx.map((k) => data.x[k]),
          y: idx.map((k) => res[k]),
          color: POINT_COLOR,
          colors: idx.map((k) => (k === this.selected ? SELECTED : '')),
        }],
        xLabel: t('axis.x'),
        yLabel: t('axis.residual'),
        xMin: box.xMin,
        xMax: box.xMax,
        yMin: -top,
        yMax: top,
        xExact: true,
        yExact: true,
        xDec: null,
        yDec: null,
        showModebar: false,
        showLegend: false,
        refLines: [{ dir: 'h', value: 0, dash: 'solid', width: 1, color: NEUTRAL }],
        commandRoles: ['selectPoint'],
        onCommand: (role, payload) => {
          if (role === 'selectPoint' && payload && payload.series === 0) this.select(idx[payload.index]);
        },
      };
    },

    chartConfig() {
      const box = this.range();
      const series = [{ name: t('series'), x: data.x.slice(), y: data.y.slice(), color: POINT_COLOR }];
      if (this.windowOn) series[0].colors = inside.map((v) => (v ? '' : MUTED));
      if (this.lineMode === 'pivot' && this.lineShown()) {
        const l = this.currentLine();
        series.push({ name: t('handles'), x: [HANDLE_X[1]], y: [l.a + l.b * HANDLE_X[1]], color: HANDLE_COLOR, symbol: 'square', markerSize: 10 });
      }
      const movable = this.lineMode === 'pivot' || this.hasOpt('drag');
      return {
        series,
        xLabel: t('axis.x'),
        yLabel: t('axis.y'),
        ...box,
        xExact: true,
        yExact: true,
        xDec: null,
        yDec: null,
        showModebar: false,
        showLegend: false,
        shapes: this.shapes(box),
        commandRoles: movable ? ['selectPoint', 'movePoint'] : ['selectPoint'],
        onCommand: (role, payload) => this.command(role, payload),
      };
    },
  };
}
