/**
 * D.Mike — Course widget "regression plot" (widgets/regression-plot.js)
 *
 * Scatter of height (x, cm) against shoe size (y, EU) for the regression
 * lesson, on the same axes as the correlation plot. A line is laid three ways:
 * `free` (two handles at fixed x, moved up and down), `pivot` (turned about the
 * mean point by one handle) or `ls` (the least-squares line, re-fitted on every
 * data change). Options switch on residual segments, residual squares, sums,
 * suggestion lines, mean lines, a prediction, the reverse regression line,
 * presets and point dragging. Handles, slope and prediction have steppers as
 * the keyboard path. Data live only for this mount and are never persisted.
 * Line changes, predictions, suggestions, presets and toggles feed the insight
 * gates through `training-sim-progress` as `{count, choices, values}`.
 *
 * Params (all optional): line ('free'|'pivot'|'ls', default 'ls'), predictAt
 * (cm), presets (ids of PRESET_IDS, the first is the start data), drag, and
 * the boolean OPTIONS; `squares: 'all'` starts with every square shown.
 */

import { PRESETS, PRESET_IDS } from '../correlation-data.js';
import {
  HANDLE_X,
  SUGGESTION_SLOPES,
  regressionStats,
  residualsFor,
  lineThroughHandles,
  handlesOf,
  lineThroughMean,
  pivotSlopeRange,
  reverseLine,
  sseCurve,
} from '../regression-data.js';
import { numberFormatter } from './number-format.js';
import { parseInline } from '../../../core/markdown-parser.js';
import { renderInlineMath } from '../../../core/katex-loader.js';

/** Every option a lesson may switch on (besides line, predictAt, presets, drag). */
export const OPTIONS = ['residuals', 'residualSum', 'suggestions', 'squares', 'sse', 'bestSoFar', 'means', 'sseCurve', 'lsButton', 'formulaTable', 'reverseLine', 'predict'];
const LINE_MODES = ['free', 'pivot', 'ls'];
/** Start heights of the free line's handles. */
const FREE_START = [40, 44];
/** Start slope of the pivot line. */
const PIVOT_START = 0.1;
/** Within this factor of the least sum of squares a line counts as "near the best". */
const NEAR_BEST = 1.1;
/** Line tries are reported as values up to this count (gate `lineTry`). */
const MAX_TRIES = 5;
/** Samples of the sum-of-squares curve. */
const CURVE_STEPS = 100;
const POINT_COLOR = 'var(--color-accent)';
const LINE_COLOR = 'var(--color-accent)';
const HANDLE_COLOR = 'var(--color-text-primary)';
const MEAN_COLOR = 'var(--color-accent)';
const NEUTRAL = 'var(--color-text-secondary)';
const POSITIVE = 'var(--color-success)';
const NEGATIVE = 'var(--color-error)';
const tint = (color, pct) => `color-mix(in srgb, ${color} ${pct}%, transparent)`;
const signColor = (v) => (v > 0 ? POSITIVE : v < 0 ? NEGATIVE : NEUTRAL);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
/** Steppers add decimals; keep the stored values on their grid. */
const tidy = (v) => Math.round(v * 1e6) / 1e6;

/**
 * Alpine component factory (registered as `trainingRegressionPlot`).
 * @param {{i18n: {t: Function}, chartManager?: object}} ctx page context
 * @returns {object} Alpine data object
 */
export function regressionPlotComponent(ctx) {
  const t = (key, vars) => ctx.i18n.t(`training.course.regression.${key}`, vars);
  const fmt = numberFormatter(ctx);
  // Data, progress and chart handles stay outside Alpine's reactive proxy.
  let data = { x: [], y: [] };
  let stats = regressionStats([], []);
  let values = {};
  let lineChanges = 0;
  let predictXs = new Set();
  let best = Infinity;
  let api = null;
  let root = null;
  let charts = { plot: null, curve: null };
  let observer = null;
  let destroyed = false;
  /** Data x-units per data y-unit that are equally long on screen. */
  let pixelRatio = 1;

  const record = (setting, value) => {
    values[setting] = { ...values[setting], [value]: 1 };
  };

  return {
    options: [],
    lineMode: 'ls',
    presetChoices: ['original'],
    drag: false,
    preset: 'original',
    /** Heights of the free line at HANDLE_X. */
    handles: FREE_START.slice(),
    /** Slope of the pivot line. */
    slope: PIVOT_START,
    allSquares: false,
    reverseShown: false,
    /** Prediction x (cm), null without one. */
    predictX: null,
    predictStart: null,
    /** Index of the selected point, -1 for none. */
    selected: -1,
    /** Reactive: bumped on every change so cells and attributes re-evaluate. */
    revision: 0,

    /**
     * Initialise from the block's params and create the charts.
     * @param {HTMLElement} el widget root (event target)
     * @param {object} params block params
     * @param {{insightOpen?: Function}} [lessonApi] the lesson page's API
     */
    async setup(el, params, lessonApi) {
      root = el;
      api = lessonApi || null;
      const p = params || {};
      this.options = OPTIONS.filter((o) => p[o] === true || (o === 'squares' && p[o] === 'all'));
      this.allSquares = p.squares === 'all';
      this.lineMode = LINE_MODES.includes(p.line) ? p.line : 'ls';
      if (Array.isArray(p.presets)) {
        const ids = p.presets.filter((id) => PRESET_IDS.includes(id));
        if (ids.length) this.presetChoices = ids;
      }
      this.drag = p.drag === true;
      this.predictStart = Number.isFinite(p.predictAt) ? p.predictAt : null;
      this.predictX = this.predictStart;
      values = {};
      lineChanges = 0;
      predictXs = new Set();
      this.handles = FREE_START.slice();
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
      const plotEl = root.querySelector('.training-regression__chart');
      if (!plotEl || destroyed) return;
      const plot = await cm.create(plotEl, 'scatter', this.chartConfig());
      if (destroyed) { cm.destroy(plot); return; }
      charts.plot = plot;
      this.measure();
      if (this.hasOpt('sseCurve')) {
        const curveEl = root.querySelector('.training-regression__curve');
        if (curveEl) {
          const curve = await cm.create(curveEl, 'scatter', this.curveConfig());
          if (destroyed) { cm.destroy(curve); return; }
          charts.curve = curve;
        }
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
      charts = { plot: null, curve: null };
    },

    /** Read the plot area's pixel size so squares come out square on screen. */
    measure() {
      if (destroyed || !root || !root.querySelector) return;
      const rect = root.querySelector('.training-regression__chart clipPath rect');
      if (!rect) return;
      const w = Number(rect.getAttribute('width'));
      const h = Number(rect.getAttribute('height'));
      if (!(w > 0 && h > 0)) return;
      const box = this.range();
      this.setPixelRatio((h / (box.yMax - box.yMin)) / (w / (box.xMax - box.xMin)));
    },

    /**
     * Data x-units per data y-unit of equal screen length; redraws when it changed.
     * @param {number} ratio
     */
    setPixelRatio(ratio) {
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
    suggestionLabel(i) { return t('suggestion', { i: i + 1 }); },
    suggestionIndexes() { return SUGGESTION_SLOPES.map((_, i) => i); },
    rowHelpKey(key) { return `training.course.regression.help.${key}`; },
    /** @param {string} name option name */
    hasOpt(name) { return this.options.includes(name); },
    isLine(mode) { return this.lineMode === mode; },
    showPresets() { return this.presetChoices.length > 1; },
    isPreset(id) { return id === this.preset; },
    hasPrediction() { return this.predictX !== null; },

    bAttr() { const l = this.currentLine(); return this.revision >= 0 && Number.isFinite(l.b) ? l.b.toFixed(4) : ''; },
    aAttr() { const l = this.currentLine(); return this.revision >= 0 && Number.isFinite(l.a) ? l.a.toFixed(4) : ''; },
    sseAttr() { const v = this.lineSse(); return this.revision >= 0 && Number.isFinite(v) ? v.toFixed(2) : ''; },
    residualSumAttr() { const v = this.residualSum(); return this.revision >= 0 && Number.isFinite(v) ? v.toFixed(2) : ''; },
    predictionAttr() { const v = this.prediction(); return this.revision >= 0 && Number.isFinite(v) ? v.toFixed(2) : ''; },
    predictXAttr() { return this.revision >= 0 && this.predictX !== null ? String(this.predictX) : ''; },
    selectedAttr() { return this.selected >= 0 ? String(this.selected) : ''; },
    bestSse() { return best; },

    /** Line under the stepper naming the selected point (also read by screen readers). */
    pointText() {
      const i = this.selected;
      if (this.revision < 0 || i < 0) return t('noPoint');
      return t('point', { i: i + 1, x: fmt(data.x[i], null), y: fmt(data.y[i], null) });
    },

    /** Text next to the prediction stepper. */
    predictText() {
      if (this.revision < 0 || this.predictX === null) return '';
      return t('predictAt', { x: fmt(this.predictX, 0), y: fmt(this.prediction(), 1) });
    },

    /** Table rows in order, one group per active option. */
    rows() {
      const keys = [];
      if (this.predictX !== null) keys.push('prediction');
      if (this.hasOpt('residuals')) keys.push('residual');
      if (this.hasOpt('residualSum')) keys.push('residualSum');
      if (this.hasOpt('sse')) keys.push('sse');
      if (this.hasOpt('bestSoFar')) keys.push('best');
      if (this.hasOpt('formulaTable')) keys.push('numerator', 'ssx', 'b', 'a', 'r', 'sx', 'sy');
      return keys.map((key) => ({ key, label: t(`row.${key}`, { x: this.predictX === null ? '' : fmt(this.predictX, 0) }) }));
    },

    /**
     * Display text of one table cell.
     * @param {string} key row key
     * @returns {string}
     */
    cell(key) {
      if (this.revision < 0) return '';
      const signed = (v) => (Number.isFinite(v) && v > 0 ? `+${fmt(v)}` : fmt(v));
      if (key === 'prediction') return fmt(this.prediction());
      if (key === 'residual') return this.selected >= 0 ? signed(this.residuals()[this.selected]) : '–';
      if (key === 'residualSum') return signed(this.residualSum());
      if (key === 'sse') return fmt(this.lineSse());
      if (key === 'best') return fmt(best);
      if (key === 'numerator') return fmt(stats.numerator);
      if (key === 'ssx') return fmt(stats.ssx);
      if (key === 'b') return fmt(stats.b, 4);
      if (key === 'a') return fmt(stats.a);
      if (key === 'r') return fmt(stats.r, 4);
      if (key === 'sx') return fmt(stats.sx);
      if (key === 'sy') return fmt(stats.sy);
      return '–';
    },

    // ---------- derived values ----------

    /** The line as drawn now. @returns {{b: number, a: number}} */
    currentLine() {
      if (this.lineMode === 'free') return lineThroughHandles(this.handles[0], this.handles[1]);
      if (this.lineMode === 'pivot') return lineThroughMean(stats, this.slope);
      return { b: stats.b, a: stats.a };
    },
    residuals() { return residualsFor(data.x, data.y, this.currentLine()); },
    /** Sum of residuals; rounding noise of a line through the mean counts as exactly 0. */
    residualSum() {
      const sum = this.residuals().reduce((s, e) => s + e, 0);
      return Math.abs(sum) < 1e-9 ? 0 : sum;
    },
    lineSse() { return this.residuals().reduce((s, e) => s + e * e, 0); },
    prediction() {
      if (this.predictX === null) return NaN;
      const l = this.currentLine();
      return l.a + l.b * this.predictX;
    },
    /** Mean lines are shown; in the best-so-far step only once its insight is open. */
    meansVisible() {
      if (!this.hasOpt('means')) return false;
      if (!this.hasOpt('bestSoFar')) return true;
      return !!(api && typeof api.insightOpen === 'function' && api.insightOpen());
    },

    // ---------- interaction ----------

    /** @param {string} id preset to load, resets drags and the best value */
    load(id) {
      const preset = PRESETS[id];
      data = { x: preset.x.slice(), y: preset.y.slice() };
      this.preset = id;
      if (this.selected >= data.x.length) this.selected = -1;
      best = Infinity;
      const [y0, y1] = preset.yRange;
      this.handles = this.handles.map((v) => clamp(v, y0, y1));
      this.recompute();
      if (this.lineMode === 'pivot') this.slope = clamp(this.slope, ...pivotSlopeRange(stats, preset.yRange));
    },

    /** @param {string} id preset button */
    setPreset(id) {
      if (!this.presetChoices.includes(id)) return;
      this.load(id);
      if (id === 'outlier' || id === 'u-shape') record('pitfall', id);
      if (this.reverseShown && id !== 'original') record('reverse', id);
      this.changed();
    },

    /**
     * Move one handle of the free line.
     * @param {'left'|'right'} side
     * @param {number} delta shoe sizes
     */
    stepHandle(side, delta) {
      if (this.lineMode !== 'free') return;
      const k = side === 'left' ? 0 : 1;
      this.setHandle(k, this.handles[k] + delta);
    },

    /**
     * @param {number} k handle index (0 left, 1 right)
     * @param {number} y new height, clamped to the y range
     */
    setHandle(k, y) {
      const [lo, hi] = PRESETS[this.preset].yRange;
      const next = this.handles.slice();
      next[k] = clamp(tidy(y), lo, hi);
      this.handles = next;
      this.lineChanged();
    },

    /** @param {number} delta change of the pivot slope */
    stepSlope(delta) {
      if (this.lineMode !== 'pivot') return;
      this.setSlope(this.slope + delta);
    },

    /** @param {number} b new pivot slope, clamped to what the handle can reach */
    setSlope(b) {
      this.slope = clamp(tidy(b), ...pivotSlopeRange(stats, PRESETS[this.preset].yRange));
      if (Number.isFinite(stats.b) && this.slope !== stats.b) record('side', this.slope < stats.b ? 'below' : 'above');
      this.lineChanged();
    },

    /** Turn the pivot line to the least-squares slope (not counted as a try). */
    snapToLs() {
      if (this.lineMode !== 'pivot' || !Number.isFinite(stats.b)) return;
      this.slope = stats.b;
      this.changed();
    },

    /** @param {number} i suggestion line through the mean point */
    showSuggestion(i) {
      if (this.lineMode !== 'free' || !Number.isInteger(i) || i < 0 || i >= SUGGESTION_SLOPES.length) return;
      const [lo, hi] = PRESETS[this.preset].yRange;
      this.handles = handlesOf(lineThroughMean(stats, SUGGESTION_SLOPES[i])).map((v) => clamp(v, lo, hi));
      record('suggestion', String(i));
      this.lineChanged();
    },

    /** Count a change of the learner's line and track the best sum of squares. */
    lineChanged() {
      lineChanges++;
      if (lineChanges <= MAX_TRIES) record('lineTry', String(lineChanges));
      const sse = this.lineSse();
      if (Number.isFinite(sse) && sse < best) best = sse;
      if (Number.isFinite(stats.sse) && sse <= stats.sse * NEAR_BEST) record('nearBest', 'yes');
      this.changed();
    },

    /** @param {number} delta cm */
    stepPredict(delta) {
      if (!this.hasOpt('predict') || this.predictX === null) return;
      const [lo, hi] = PRESETS[this.preset].xRange;
      this.predictX = clamp(Math.round(this.predictX + delta), lo, hi);
      if (this.predictX !== this.predictStart) {
        predictXs.add(this.predictX);
        record('predictX', String(this.predictX));
      }
      if (this.predictX < HANDLE_X[0] || this.predictX > HANDLE_X[1]) record('pitfall', 'outside');
      this.changed();
    },

    toggleAllSquares() {
      this.allSquares = !this.allSquares;
      if (this.allSquares) record('allSquares', 'on');
      this.changed();
    },

    toggleReverse() {
      this.reverseShown = !this.reverseShown;
      if (this.reverseShown && this.preset !== 'original') record('reverse', this.preset);
      this.changed();
    },

    /** @param {number} index point to select (click or stepper) */
    select(index) {
      if (!Number.isInteger(index) || index < 0 || index >= data.x.length) return;
      this.selected = index;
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
     * Drag release. Series 1 = handles (only y counts), series 0 = points (only with `drag`).
     * @param {{series: number, index: number, x: number, y: number}} payload data coordinates
     */
    movePoint(payload) {
      if (!payload || !Number.isFinite(payload.y)) return;
      const i = payload.index;
      if (payload.series === 1) {
        if (this.lineMode === 'free' && (i === 0 || i === 1)) this.setHandle(i, payload.y);
        else if (this.lineMode === 'pivot') this.setSlope((payload.y - stats.meanY) / (HANDLE_X[1] - stats.meanX));
        return;
      }
      if (!this.drag || !Number.isInteger(i) || i < 0 || i >= data.x.length || !Number.isFinite(payload.x)) return;
      data.x[i] = payload.x;
      data.y[i] = payload.y;
      this.recompute();
      best = Infinity;
      this.changed();
    },

    /**
     * Command from the scatter's point roles.
     * @param {string} role 'selectPoint' | 'movePoint'
     * @param {{series: number, index: number, x?: number, y?: number}} payload
     */
    command(role, payload) {
      if (role === 'selectPoint') { if (payload && payload.series === 0) this.select(payload.index); }
      else if (role === 'movePoint') this.movePoint(payload);
    },

    recompute() {
      stats = regressionStats(data.x, data.y);
    },

    /** Announce the progress, then redraw (an insight it opens may show the means). */
    changed() {
      this.revision++;
      this.report();
      this.redraw();
    },

    redraw() {
      const cm = ctx.chartManager;
      if (cm && charts.plot) cm.update(charts.plot, this.chartConfig());
      if (cm && charts.curve) cm.update(charts.curve, this.curveConfig());
    },

    /** Announce line changes or predictions and the settings tried in this mount. */
    report() {
      if (!root) return;
      const copy = {};
      for (const [k, v] of Object.entries(values)) copy[k] = { ...v };
      const choices = this.hasOpt('predict') ? predictXs.size : lineChanges;
      root.dispatchEvent(new CustomEvent('training-sim-progress', {
        bubbles: true,
        detail: { count: 0, choices, values: copy },
      }));
    },

    // ---------- chart ----------

    /** Axis range of the current preset. */
    range() {
      const preset = PRESETS[this.preset];
      return { xMin: preset.xRange[0], xMax: preset.xRange[1], yMin: preset.yRange[0], yMax: preset.yRange[1] };
    },

    /** Line, reverse line, residuals, squares and prediction lines. */
    shapes(box) {
      const shapes = [];
      const line = this.currentLine();
      const across = (l, key, extra) => {
        if (!Number.isFinite(l.b) || !Number.isFinite(l.a)) return;
        shapes.push({ kind: 'segment', x0: box.xMin, y0: l.a + l.b * box.xMin, x1: box.xMax, y1: l.a + l.b * box.xMax, key, ...extra });
      };
      if (this.reverseShown) across(reverseLine(stats), 'reverse', { stroke: NEUTRAL, strokeWidth: 2, dash: 'dash' });
      across(line, 'line', { stroke: LINE_COLOR, strokeWidth: 2.5 });
      if (!Number.isFinite(line.b) || !Number.isFinite(line.a)) return shapes;
      const res = this.residuals();
      const squaresOn = this.hasOpt('squares');
      if (squaresOn) {
        const shown = this.allSquares ? res.map((_, k) => k) : this.selected >= 0 ? [this.selected] : [];
        for (const k of shown) {
          const yHat = data.y[k] - res[k];
          shapes.push({
            kind: 'rect', x0: data.x[k], x1: data.x[k] + Math.abs(res[k]) * pixelRatio, y0: yHat, y1: data.y[k],
            fill: tint(POINT_COLOR, 18), stroke: tint(POINT_COLOR, 60), strokeWidth: 1, key: `square-${k}`,
          });
        }
      }
      if (this.hasOpt('residuals')) {
        res.forEach((e, k) => {
          shapes.push({
            kind: 'segment', x0: data.x[k], y0: data.y[k] - e, x1: data.x[k], y1: data.y[k],
            stroke: squaresOn ? NEUTRAL : signColor(e), strokeWidth: k === this.selected ? 2.5 : 1.5, key: `residual-${k}`,
          });
        });
      }
      const yHat = this.prediction();
      if (Number.isFinite(yHat)) {
        shapes.push(
          { kind: 'segment', x0: this.predictX, y0: box.yMin, x1: this.predictX, y1: yHat, stroke: NEUTRAL, strokeWidth: 1.5, dash: 'dash', key: 'predict-x' },
          { kind: 'segment', x0: box.xMin, y0: yHat, x1: this.predictX, y1: yHat, stroke: NEUTRAL, strokeWidth: 1.5, dash: 'dash', arrow: 'end', key: 'predict-y' },
        );
      }
      return shapes;
    },

    /** Sum of squares over the slope of lines through the mean, with the current slope marked. */
    curveConfig() {
      const [lo, hi] = pivotSlopeRange(stats, PRESETS[this.preset].yRange);
      const curve = sseCurve(data.x, data.y, stats, lo, hi, CURVE_STEPS);
      const now = this.currentLine();
      const open = !!(api && typeof api.insightOpen === 'function' && api.insightOpen());
      const top = Math.max(...curve.sse.filter(Number.isFinite));
      return {
        series: [
          { name: t('curveSeries'), x: curve.b, y: curve.sse, color: LINE_COLOR, markerSize: 0, connectLine: { show: true, dash: 'solid', width: 2 } },
          { name: t('curveNow'), x: [now.b], y: [this.lineSse()], color: HANDLE_COLOR, markerSize: 10 },
        ],
        xLabel: t('axis.curveX'),
        yLabel: t('axis.curveY'),
        xMin: lo,
        xMax: hi,
        yMin: 0,
        yMax: Number.isFinite(top) ? top : 1,
        xExact: true,
        yExact: true,
        showModebar: false,
        showLegend: false,
        refLines: open && Number.isFinite(stats.b)
          ? [{ dir: 'v', value: stats.b, label: `b = ${fmt(stats.b, 3)}`, showLabel: true, dash: 'dash', width: 1.5, color: MEAN_COLOR }]
          : [],
      };
    },

    chartConfig() {
      const box = this.range();
      const series = [{ name: t('series'), x: data.x.slice(), y: data.y.slice(), color: POINT_COLOR }];
      if (this.lineMode === 'free') {
        series.push({ name: t('handles'), x: HANDLE_X.slice(), y: this.handles.slice(), color: HANDLE_COLOR, symbol: 'square', markerSize: 10 });
      } else if (this.lineMode === 'pivot') {
        const l = this.currentLine();
        series.push({ name: t('handles'), x: [HANDLE_X[1]], y: [l.a + l.b * HANDLE_X[1]], color: HANDLE_COLOR, symbol: 'square', markerSize: 10 });
      }
      const refLines = this.meansVisible() ? [
        { dir: 'v', value: stats.meanX, label: `x̄ = ${fmt(stats.meanX)}`, showLabel: true, dash: 'dash', width: 1.5, color: MEAN_COLOR },
        { dir: 'h', value: stats.meanY, label: `ȳ = ${fmt(stats.meanY)}`, showLabel: true, dash: 'dash', width: 1.5, color: MEAN_COLOR },
      ] : [];
      const movable = this.lineMode !== 'ls' || this.drag;
      return {
        series,
        xLabel: t('axis.x'),
        yLabel: t('axis.y'),
        ...box,
        xExact: true,
        yExact: true,
        // Automatic tick precision; a drag is rounded to two decimals, not to whole cm or sizes.
        xDec: null,
        yDec: null,
        showModebar: false,
        showLegend: false,
        refLines,
        shapes: this.shapes(box),
        commandRoles: movable ? ['selectPoint', 'movePoint'] : ['selectPoint'],
        onCommand: (role, payload) => this.command(role, payload),
      };
    },
  };
}
