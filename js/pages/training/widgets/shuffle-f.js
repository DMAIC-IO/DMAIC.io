/**
 * D.Mike — Course widget "shuffle F" (widgets/shuffle-f.js)
 *
 * Permutation simulation of the regression ANOVA lesson: "suppose height and
 * shoe size have nothing to do with each other". Every draw shuffles the shoe
 * sizes among the people, fits the least-squares line and adds its R² or F to
 * a histogram; the observed value of the real data is marked and the share of
 * shuffles at least as extreme is counted. A toggle switches between all 17
 * people and the x window (170–180 cm) — each dataset keeps its own pile. With
 * `curve` the F(1, n − 2) density is laid over the F histogram and the exact p
 * shown. A small scatter shows the last shuffle with its line. The histogram
 * keeps bin counts, never the draws. Nothing is persisted; shuffles per
 * dataset feed the insight gates through `training-sim-progress` as
 * `{count, values: {shuffled: {all, window}}}`.
 *
 * Params (all optional): statistic ('r2'|'f', default 'r2'), window ([lo, hi]
 * cm), curve (offers the F-curve switch; only with 'f'), seed.
 */

import { mulberry32 } from '../../../engines/random-variates-engine.js';
import { fPDF, fPValue } from '../../../engines/math-utils.js';
import { PRESETS } from '../correlation-data.js';
import { anovaTable, fitStats, windowed } from '../regression-data.js';
import { numberFormatter } from './number-format.js';

/** Batch sizes of the draw buttons, as in `null-distribution`. */
export const DRAW_SIZES = [1, 10, 100, 1000];
const STATISTICS = ['r2', 'f'];
/** Bin layout per statistic; F gets one more bin for everything from `max` on. */
const AXES = {
  r2: { max: 1, width: 0.025, overflow: false },
  f: { max: 15, width: 0.5, overflow: true },
};
const CURVE_POINTS = 200;
/** F densities of one numerator DF are infinite at 0; the curve starts here. */
const CURVE_FROM = 0.1;
const EPS = 1e-9;
/** Below this the exact p shows as „< 0,0001“, as in the regression module. */
const P_FLOOR = 1e-4;
const OBSERVED_COLOR = 'var(--color-error)';
const CURVE_COLOR = 'var(--color-accent)';
const POINT_COLOR = 'var(--color-accent)';
const LINE_COLOR = 'var(--color-text-secondary)';

/** A fresh seed per mount, as in the other course widgets. */
function randomSeed() {
  return crypto.getRandomValues(new Uint32Array(1))[0];
}

/** An empty pile: bin counts, draws, draws at least as extreme, last shuffle. */
function emptyPile(binCount) {
  return { bins: new Array(binCount).fill(0), count: 0, far: 0, last: null };
}

/**
 * Alpine component factory (registered as `trainingShuffleF`).
 * @param {{i18n: {t: Function, getLanguage?: Function}, chartManager?: object}} ctx page context
 * @returns {object} Alpine data object
 */
export function shuffleFComponent(ctx) {
  const t = (key, vars) => ctx.i18n.t(`training.course.shuffle.${key}`, vars);
  const fmt = numberFormatter(ctx);
  // Generator, data, piles and chart handles stay outside Alpine's proxy.
  let rng = mulberry32(randomSeed());
  let sets = { all: null, window: null };
  let piles = { all: null, window: null };
  let xWindow = null;
  let root = null;
  let charts = { hist: null, scatter: null };
  let destroyed = false;

  const axis = (statistic) => AXES[statistic];
  const binCount = (statistic) => {
    const a = axis(statistic);
    return Math.round(a.max / a.width) + (a.overflow ? 1 : 0);
  };

  return {
    statistic: 'r2',
    dataset: 'all',
    curve: false,
    curveOn: false,
    drawSizes: DRAW_SIZES,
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
      if (Number.isInteger(p.seed)) rng = mulberry32(p.seed);
      this.statistic = STATISTICS.includes(p.statistic) ? p.statistic : 'r2';
      this.curve = p.curve === true && this.statistic === 'f';
      this.curveOn = false;
      xWindow = Array.isArray(p.window) && p.window.length === 2 && p.window.every(Number.isFinite) ? p.window.slice() : null;
      const people = PRESETS.original;
      sets = { all: { x: people.x.slice(), y: people.y.slice() }, window: null };
      if (xWindow) {
        const w = windowed(people.x, people.y, xWindow);
        sets.window = { x: w.x, y: w.y };
      }
      for (const key of Object.keys(sets)) {
        if (!sets[key]) continue;
        const table = anovaTable(sets[key].x, sets[key].y);
        sets[key].observed = this.statistic === 'f' ? table.f : table.r2;
        sets[key].dfErr = table.df.err;
      }
      piles = { all: emptyPile(binCount(this.statistic)), window: xWindow ? emptyPile(binCount(this.statistic)) : null };
      this.dataset = 'all';
      this.revision++;
      this.report();
      await this.createCharts();
    },

    async createCharts() {
      const cm = ctx.chartManager;
      if (!cm || !root || !root.querySelector) return;
      await new Promise((resolve) => setTimeout(resolve, 0));
      const histEl = root.querySelector('.training-shuffle__hist');
      const scatterEl = root.querySelector('.training-shuffle__scatter');
      if (!histEl || !scatterEl || destroyed) return;
      const hist = await cm.create(histEl, 'histogram', this.histConfig());
      if (destroyed) { cm.destroy(hist); return; }
      charts.hist = hist;
      const scatter = await cm.create(scatterEl, 'scatter', this.scatterConfig());
      if (destroyed) { cm.destroy(scatter); return; }
      charts.scatter = scatter;
    },

    /** Alpine calls this when the widget leaves the page: release the charts. */
    destroy() {
      destroyed = true;
      const cm = ctx.chartManager;
      if (cm) Object.values(charts).forEach((chart) => chart && cm.destroy(chart));
      charts = { hist: null, scatter: null };
    },

    // ---------- template helpers ----------

    label(key, vars) { return t(key, vars); },
    drawLabel(k) { return t(k === 1 ? 'drawOne' : 'draw', { k }); },
    hasWindow() { return xWindow !== null; },
    windowLabel() { return xWindow ? t('window', { lo: fmt(xWindow[0], 0), hi: fmt(xWindow[1], 0) }) : ''; },
    windowOn() { return this.dataset === 'window'; },
    curveOffered() { return this.curve; },
    statLabel() { return t(`stat.${this.statistic}`); },

    /**
     * Display text of a stats cell.
     * @param {string} key 'drawn'|'observed'|'far'|'share'|'p'
     * @returns {string}
     */
    cell(key) {
      if (this.revision < 0) return '';
      const pile = this.pile();
      if (key === 'drawn') return String(pile.count);
      if (key === 'observed') return this.formatStat(this.observed());
      if (key === 'far') return String(pile.far);
      if (key === 'share') {
        if (!pile.count) return '–';
        return t('shareValue', { k: pile.far, n: pile.count, pct: fmt(100 * pile.far / pile.count, 1) });
      }
      if (key === 'p') {
        if (!this.curveOn) return '';
        const p = this.pExact();
        return p < P_FLOOR ? `< ${fmt(P_FLOOR, 4)}` : fmt(p, 4);
      }
      return '';
    },

    datasetAttr() { return this.dataset; },
    observedAttr() { return this.revision >= 0 && Number.isFinite(this.observed()) ? String(this.observed()) : ''; },
    countAttr() { return this.revision >= 0 ? String(this.pile().count) : ''; },
    farAttr() { return this.revision >= 0 ? String(this.pile().far) : ''; },
    pExactAttr() { return this.revision >= 0 && this.curveOn ? String(this.pExact()) : ''; },
    curveAttr() { return this.curveOn ? 'on' : 'off'; },

    // ---------- derived values ----------

    pile() { return piles[this.dataset] || piles.all; },
    data() { return sets[this.dataset] || sets.all; },
    observed() { return this.data().observed; },
    /** Exact upper-tail p of the observed F under F(1, n − 2). */
    pExact() { return fPValue(this.observed(), 1, this.data().dfErr); },
    /** @param {number} v @returns {string} */
    formatStat(v) { return fmt(v, this.statistic === 'f' ? 2 : 3); },

    // ---------- interaction ----------

    /** @param {number} times shuffles to add to the current dataset's pile */
    draw(times) {
      const n = Number(times);
      if (!DRAW_SIZES.includes(n)) return;
      const d = this.data();
      const pile = this.pile();
      const a = axis(this.statistic);
      const observed = d.observed;
      let last = null;
      for (let i = 0; i < n; i++) {
        // Shuffle a copy here too, so the scatter can show the last one.
        const y = d.y.slice();
        for (let k = y.length - 1; k > 0; k--) {
          const j = Math.floor(rng() * (k + 1));
          [y[k], y[j]] = [y[j], y[k]];
        }
        const table = anovaTable(d.x, y);
        const value = this.statistic === 'f' ? table.f : table.r2;
        last = y;
        pile.count++;
        if (value >= observed - EPS) pile.far++;
        if (!(value >= 0)) continue;
        // R² = 1 falls into the last bin; F beyond the axis into the overflow bin.
        const k = value >= a.max ? pile.bins.length - 1 : Math.floor(value / a.width + EPS);
        pile.bins[Math.min(k, pile.bins.length - 1)]++;
      }
      pile.last = last;
      this.changed();
    },

    toggleDataset() {
      if (!xWindow) return;
      this.dataset = this.dataset === 'all' ? 'window' : 'all';
      this.changed();
    },

    toggleCurve() {
      if (!this.curve) return;
      this.curveOn = !this.curveOn;
      this.changed();
    },

    changed() {
      this.revision++;
      this.report();
      this.redraw();
    },

    redraw() {
      const cm = ctx.chartManager;
      if (cm && charts.hist) cm.update(charts.hist, this.histConfig());
      if (cm && charts.scatter) cm.update(charts.scatter, this.scatterConfig());
    },

    /** Announce shuffles per dataset. */
    report() {
      if (!root) return;
      const shuffled = {};
      let count = 0;
      for (const key of ['all', 'window']) {
        if (piles[key] && piles[key].count > 0) shuffled[key] = piles[key].count;
        if (piles[key]) count += piles[key].count;
      }
      root.dispatchEvent(new CustomEvent('training-sim-progress', {
        bubbles: true,
        detail: { count, choices: 0, values: { shuffled } },
      }));
    },

    // ---------- charts ----------

    /** Bins of the current pile; bins from the observed value on are highlighted. */
    bins() {
      const a = axis(this.statistic);
      const pile = this.pile();
      const observed = this.observed();
      const regular = Math.round(a.max / a.width);
      return pile.bins.map((count, k) => {
        const overflow = k >= regular;
        const x0 = overflow ? a.max : Math.round(k * a.width * 1000) / 1000;
        const x1 = overflow ? a.max + a.width : Math.round((k + 1) * a.width * 1000) / 1000;
        const bin = { x0, x1, count };
        if (overflow) bin.overflow = true;
        if (x1 > observed + EPS && (observed < a.max || overflow)) bin.highlight = true;
        return bin;
      });
    },

    histConfig() {
      const a = axis(this.statistic);
      const xMax = a.overflow ? a.max + a.width : a.max;
      const observed = this.observed();
      const value = Number.isFinite(observed) ? Math.min(observed, xMax) : xMax;
      const densityCurves = [];
      if (this.curveOn) {
        const df = this.data().dfErr;
        const points = [];
        for (let i = 0; i < CURVE_POINTS; i++) {
          const x = CURVE_FROM + (a.max - CURVE_FROM) * i / (CURVE_POINTS - 1);
          points.push([x, fPDF(x, 1, df)]);
        }
        densityCurves.push({ points, color: CURVE_COLOR, label: t('curveLabel', { df }) });
      }
      return {
        xLabel: a.overflow ? t('axisOverflow', { value: fmt(a.max, 0) }) : this.statLabel(),
        bins: this.bins(),
        xMin: 0,
        xMax,
        xExact: true,
        showLegend: false,
        densityCurves,
        refLines: [{
          key: 'observed',
          dir: 'v',
          value,
          label: t(observed > xMax ? 'observedBeyond' : 'observedMarker', { value: this.formatStat(observed) }),
          showLabel: true,
          color: OBSERVED_COLOR,
          width: 2,
        }],
      };
    },

    /** The last shuffle of the current dataset with its least-squares line. */
    scatterConfig() {
      const people = PRESETS.original;
      const d = this.data();
      const last = this.pile().last;
      const series = [{ name: t('series'), x: last ? d.x.slice() : [], y: last ? last.slice() : [], color: POINT_COLOR }];
      const shapes = [];
      if (last) {
        const fit = fitStats(d.x, last);
        if (Number.isFinite(fit.b) && Number.isFinite(fit.a)) {
          const [x0, x1] = people.xRange;
          shapes.push({ kind: 'segment', key: 'line', x0, y0: fit.a + fit.b * x0, x1, y1: fit.a + fit.b * x1, stroke: LINE_COLOR, strokeWidth: 2 });
        }
      }
      return {
        series,
        xLabel: t('axis.x'),
        yLabel: t('axis.y'),
        xMin: people.xRange[0],
        xMax: people.xRange[1],
        yMin: people.yRange[0],
        yMax: people.yRange[1],
        xExact: true,
        yExact: true,
        showModebar: false,
        showLegend: false,
        shapes,
      };
    },
  };
}
