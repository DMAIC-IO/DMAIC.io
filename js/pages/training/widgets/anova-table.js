/**
 * D.Mike — Course widget "ANOVA table" (widgets/anova-table.js)
 *
 * The regression output of the regression ANOVA lesson, built up step by step:
 * the ANOVA table (Source with SS, DF, MS, F, p — the columns a step names),
 * a summary (S, R², R²(adj), R²(pred)), the coefficients table (coefficient,
 * SE, t, p) and t² next to F. A toggle switches between all 17 people and the
 * x window (170–180 cm). `layout: 'module'` shows the same numbers with the
 * labels of the regression module and a legend mapping the lesson's terms to
 * the module's. Nothing is persisted; the dataset seen feeds the insight gates
 * through `training-sim-progress` as `values.dataset = {all, window}`.
 *
 * Params (all optional): columns (subset of COLUMNS, order kept), highlight
 * (a column, 'summary' or 'coefficients'), sRow, summary (subset of SUMMARY),
 * coefficients, tSquared, window ([lo, hi] cm), layout ('lesson'|'module').
 * Test-only: data ({x, y}) replaces the people's dataset.
 */

import { PRESETS } from '../correlation-data.js';
import { anovaTable, coefficientsTable, windowed } from '../regression-data.js';
import { numberFormatter } from './number-format.js';

/** ANOVA columns a step may show, in display order of the module. */
export const COLUMNS = ['ss', 'df', 'ms', 'f', 'p'];
/** Summary rows a step may show. */
export const SUMMARY = ['s', 'r2', 'r2adj', 'r2pred'];
const SOURCES = ['reg', 'err', 'total'];
const COEF_COLUMNS = ['term', 'coef', 'se', 't', 'p'];
const LAYOUTS = ['lesson', 'module'];
/** Column headers that read the same in both layouts. */
const SYMBOLS = { ss: 'SS', df: 'DF', ms: 'MS', f: 'F' };
/** The regression module names the constant term like this in every language. */
const MODULE_INTERCEPT = 'Intercept';
const P_FLOOR = 0.0001;

const attr = (v, digits = 6) => (Number.isFinite(v) ? v.toFixed(digits) : '');

/**
 * Alpine component factory (registered as `trainingAnovaTable`).
 * @param {{i18n: {t: Function, getLanguage?: Function}}} ctx page context
 * @returns {object} Alpine data object
 */
export function anovaTableComponent(ctx) {
  const t = (key, vars) => ctx.i18n.t(`training.course.anova.${key}`, vars);
  const fmt = numberFormatter(ctx);
  /** p as the regression module shows it: „< 0,0001“ below 1e-4, else 4 decimals. */
  const fmtP = (p) => (Number.isFinite(p) ? (p < P_FLOOR ? `< ${fmt(P_FLOOR, 4)}` : fmt(p, 4)) : '–');
  let all = { x: [], y: [] };
  let xWindow = null;
  let values = {};
  let root = null;
  let table = anovaTable([], []);
  let coefs = coefficientsTable([], []);

  const record = (setting, value) => {
    values[setting] = { ...values[setting], [value]: 1 };
  };

  return {
    columns: [],
    summary: [],
    coefficients: false,
    tSquared: false,
    highlight: '',
    layout: 'lesson',
    dataset: 'all',
    /** Reactive: bumped on every change so cells and attributes re-evaluate. */
    revision: 0,

    /**
     * Initialise from the block's params.
     * @param {HTMLElement} el widget root (event target)
     * @param {object} params block params
     */
    setup(el, params) {
      root = el;
      const p = params || {};
      this.columns = Array.isArray(p.columns) ? COLUMNS.filter((c) => p.columns.includes(c)).sort((a, b) => p.columns.indexOf(a) - p.columns.indexOf(b)) : [];
      const summary = Array.isArray(p.summary) ? SUMMARY.filter((s) => p.summary.includes(s)) : [];
      if (p.sRow === true && !summary.includes('s')) summary.unshift('s');
      this.summary = summary;
      this.coefficients = p.coefficients === true;
      this.tSquared = p.tSquared === true;
      this.highlight = typeof p.highlight === 'string' ? p.highlight : '';
      this.layout = LAYOUTS.includes(p.layout) ? p.layout : 'lesson';
      xWindow = Array.isArray(p.window) && p.window.length === 2 && p.window.every(Number.isFinite) ? p.window.slice() : null;
      const source = p.data && Array.isArray(p.data.x) && Array.isArray(p.data.y) ? p.data : PRESETS.original;
      all = { x: source.x.slice(), y: source.y.slice() };
      values = {};
      this.dataset = 'all';
      record('dataset', 'all');
      this.recompute();
      this.report();
    },

    // ---------- template helpers ----------

    label(key, vars) { return t(key, vars); },
    isModule() { return this.layout === 'module'; },
    hasWindow() { return xWindow !== null; },
    windowLabel() { return xWindow ? t('window', { lo: fmt(xWindow[0], 0), hi: fmt(xWindow[1], 0) }) : ''; },
    windowOn() { return this.dataset === 'window'; },
    showAnova() { return this.columns.length > 0; },
    showSummary() { return this.summary.length > 0; },
    showCoefficients() { return this.coefficients; },
    /** @param {string} key column, 'summary' or 'coefficients' */
    isHighlight(key) { return this.highlight === key; },
    newCue() { return t('newCue'); },

    /** ANOVA headers: Source, then the chosen columns. @returns {{key: string, label: string, helpKey: string}[]} */
    headers() {
      const mod = this.isModule();
      const head = [{ key: 'source', label: mod ? t('module.source') : t('col.source'), helpKey: this.helpKey('col.source') }];
      for (const key of this.columns) {
        let label = mod && SYMBOLS[key] ? SYMBOLS[key] : t(`col.${key}`);
        if (mod && key === 'p') label = t('module.pValue');
        head.push({ key, label, helpKey: this.helpKey(`col.${key}`) });
      }
      return head;
    },
    /** ANOVA rows. @returns {{key: string, label: string, helpKey: string}[]} */
    sourceRows() {
      const moduleKeys = { reg: 'sourceRegression', err: 'sourceResiduals', total: 'sourceTotal' };
      return SOURCES.map((key) => ({
        key,
        label: this.isModule() ? t(`module.${moduleKeys[key]}`) : t(`row.${key}`),
        helpKey: this.helpKey(`row.${key}`),
      }));
    },
    /** Summary rows. @returns {{key: string, label: string, helpKey: string}[]} */
    summaryRows() {
      const moduleKeys = { s: 'stdError', r2: null, r2adj: 'adjR2', r2pred: 'predR2' };
      return this.summary.map((key) => ({
        key,
        label: this.isModule() && moduleKeys[key] ? t(`module.${moduleKeys[key]}`) : t(`sum.${key}`),
        helpKey: this.helpKey(`sum.${key}`),
      }));
    },
    /** Coefficient table headers. @returns {{key: string, label: string, helpKey: string}[]} */
    coefColumns() {
      const moduleKeys = { term: 'term', coef: 'coefficient', se: 'stdErrorCoef', t: 'tValue', p: 'pValue' };
      return COEF_COLUMNS.map((key) => ({
        key,
        label: this.isModule() ? t(`module.${moduleKeys[key]}`) : t(`coef.${key}`),
        helpKey: this.helpKey(`coef.${key}`),
      }));
    },
    /** Coefficient rows. @returns {{key: string, label: string, helpKey: string}[]} */
    coefRows() {
      return [
        { key: 'intercept', label: this.isModule() ? MODULE_INTERCEPT : t('term.intercept'), helpKey: this.helpKey('term.intercept') },
        { key: 'slope', label: t('term.slope'), helpKey: this.helpKey('term.slope') },
      ];
    },
    /** Lesson term → module term, only in the module layout. @returns {{key: string, lesson: string, module: string, helpKey: string}[]} */
    legend() {
      if (!this.isModule()) return [];
      const helpKey = this.helpKey('legend');
      return [
        { key: 'row.err', helpKey, lesson: t('row.err'), module: t('module.sourceResiduals') },
        { key: 'sum.s', helpKey, lesson: t('sum.s'), module: t('module.stdError') },
        { key: 'sum.r2adj', helpKey, lesson: t('sum.r2adj'), module: t('module.adjR2') },
        { key: 'coef.se', helpKey, lesson: t('coef.se'), module: t('module.stdErrorCoef') },
        { key: 'term.intercept', helpKey, lesson: t('term.intercept'), module: MODULE_INTERCEPT },
      ];
    },
    /** @param {string} key help key below training.course.anova.help */
    helpKey(key) { return `training.course.anova.help.${key}`; },

    /**
     * Display text of one ANOVA cell; empty where the table has no value.
     * @param {string} row 'reg'|'err'|'total'
     * @param {string} col column key
     * @returns {string}
     */
    cell(row, col) {
      if (this.revision < 0) return '';
      if (col === 'ss') return fmt(table.ss[row]);
      if (col === 'df') return Number.isFinite(table.df[row]) ? String(table.df[row]) : '–';
      if (col === 'ms') return row === 'total' ? '' : fmt(table.ms[row]);
      if (col === 'f') return row === 'reg' ? fmt(table.f, 2) : '';
      if (col === 'p') return row === 'reg' ? (Number.isFinite(table.f) ? fmtP(table.p) : '–') : '';
      return '';
    },
    /** @param {string} key summary row @returns {string} */
    summaryCell(key) {
      if (this.revision < 0) return '';
      if (key === 's') return fmt(table.s);
      return fmt(table[key], 3);
    },
    /**
     * @param {string} row 'intercept'|'slope'
     * @param {string} col coefficient column
     * @returns {string}
     */
    coefCell(row, col) {
      if (this.revision < 0) return '';
      const c = coefs[row === 'intercept' ? 0 : 1];
      if (col === 'coef') return fmt(c.coef, 4);
      if (col === 'se') return fmt(c.se, 4);
      if (col === 't') return fmt(c.t, 2);
      if (col === 'p') return Number.isFinite(c.t) ? fmtP(c.p) : '–';
      return '';
    },
    /** Line under the coefficients: t² of the slope next to F. */
    tSquaredText() {
      if (this.revision < 0) return '';
      const tb = coefs[1].t;
      // t² and F are the same number; one source keeps rounding noise from showing 5,62 next to 5,63.
      const f = fmt(table.f, 2);
      return t('tSquared', { t: fmt(tb, 2), t2: f, f });
    },

    datasetAttr() { return this.dataset; },
    layoutAttr() { return this.layout; },
    fAttr() { return this.revision >= 0 ? attr(table.f) : ''; },
    pAttr() { return this.revision >= 0 && Number.isFinite(table.f) ? String(table.p) : ''; },
    dfErrAttr() { return this.revision >= 0 && Number.isFinite(table.df.err) ? String(table.df.err) : ''; },
    r2adjAttr() { return this.revision >= 0 ? attr(table.r2adj) : ''; },
    tSlopeAttr() { return this.revision >= 0 ? attr(coefs[1].t) : ''; },

    // ---------- interaction ----------

    toggleDataset() {
      if (!xWindow) return;
      this.dataset = this.dataset === 'all' ? 'window' : 'all';
      record('dataset', this.dataset);
      this.recompute();
      this.report();
    },

    recompute() {
      const d = this.dataset === 'window' && xWindow ? windowed(all.x, all.y, xWindow) : all;
      table = anovaTable(d.x, d.y);
      coefs = coefficientsTable(d.x, d.y);
      this.revision++;
    },

    /** Announce the datasets seen in this mount. */
    report() {
      if (!root) return;
      const copy = {};
      for (const [k, v] of Object.entries(values)) copy[k] = { ...v };
      root.dispatchEvent(new CustomEvent('training-sim-progress', {
        bubbles: true,
        detail: { count: 0, choices: 0, values: copy },
      }));
    },
  };
}
