/**
 * D.Mike — SPC-Kachel der Regelkarte
 *
 * Eine Kachel je Instanz (`spc:<instanceId>`): Kartentyp und Spalte, CL,
 * Grenzen und σ̂ der ersten Teilkarte, Verletzungen beider Teilkarten, Werte außerhalb der
 * Spezifikation und Cpk sowie eine kompakte Regelkarte (Widget
 * `control-chart`). Form: createTile (core/template-tile.js); Einstellungen
 * in settings.js, Markup in resources/tile.html.
 *
 * The figures (limits, violations, chart type) are the model's derived
 * `result`; the chart, the stage note, the spec check and Cpk read the
 * module's shared computation (`analyze`, memoised on its inputs, so the
 * derived and the tile run the engine once). With stages the figures are those
 * of the last stage, and the tile says so. The worksheet is read through
 * `ctx.source` only.
 */
import { createTile } from '../../../core/template-tile.js';
import { sourceColumns } from '../../../core/source-columns.js';
import { pointLabels } from '../../../core/point-labels.js';
import { formatNumber } from '../../../core/number-format.js';
import { windowed } from '../../../ui/tile-chart-window.js';
import descriptor from '../module.js';
import { State } from '../domain/model.js';
import { analyze, inputsOf, specCheckOf } from '../domain/analyze.js';
import { chartConfig, lastStageName } from '../viewmodel/present.js';
import { Settings } from './settings.js';

/**
 * Feste Nachkommastellen in der App-Sprache, `—` ohne endlichen Wert.
 * @param {number|null|undefined} v @param {number} decimals @param {string} lang @returns {string}
 */
const fmt = (v, decimals, lang) => (Number.isFinite(v) ? formatNumber(/** @type {number} */ (v), lang, { decimals }) : '—');

/** Eine Grenze als Liste (das Widget nimmt Listen). @param {any} v @returns {number[]} */
const asList = (v) => (Array.isArray(v) ? [...v] : [v]);

/**
 * Positions moved into the chart window; those before it drop out.
 * @param {number[]} list @param {number} offset points cut off in front @param {number} first smallest position kept
 * @returns {number[]}
 */
const shifted = (list, offset, first) => list.map((i) => i - offset).filter((i) => i >= first);

/**
 * Cpk-Urteil als Zusatzklasse der Kennzahl.
 * @param {number} cpk @returns {string}
 */
const cpkModifier = (cpk) => (cpk >= 1.33 ? 'ok' : cpk >= 1.0 ? 'warn' : 'bad');

export default createTile({
  descriptor,
  Model: State,
  Settings,
  size: { defaultW: 3, defaultH: 10, minW: 2, minH: 6 },
  titlePrefix: 'SPC',
  refreshOn: ['state:saved', 'resize', 'worksheet:dataChanged'],

  /**
   * Eine Kachel je Instanz; die Id `spc:<instanceId>` tragen gespeicherte
   * Layouts, Kachel-Einstellungen und Titel.
   * @param {{ i18n: any, findInstances: (id: string) => Array<{ instanceId: string, customName?: string }> }} ctx
   * @returns {Array<{ tileId: string, instanceId: string, title: string }>}
   */
  enumerate(ctx) {
    return ctx.findInstances('control-chart').map((inst) => ({
      tileId: `spc:${inst.instanceId}`,
      instanceId: inst.instanceId,
      title: `SPC — ${inst.customName || ctx.i18n.t('modules.control-chart.name')}`,
    }));
  },

  /** @type {import('./settings.types.js').ControlChartTileViewFn} */
  view(ctx) {
    const lang = () => ctx.i18n.getLanguage();
    /** @param {any} scope @returns {any} die Rechnung der Kachel, wenn sie gelang, sonst null */
    const okOf = (scope) => { const a = scope.analysis; return a && a.status === 'ok' ? a : null; };
    /** @param {any} scope @returns {any} the derived `result`, null without a result or when it threw */
    const resultOfScope = (scope) => { const r = scope.result; return r && !r.error ? r : null; };
    // The scope is a snapshot per render: the computation is asked for once.
    /** @type {any} */
    let memo;
    /** Ein Kennwert der ersten Teilkarte mit vier Nachkommastellen. @param {any} scope @param {string} key @param {string} label @returns {{ label: string, value: string }} */
    const stat = (scope, key, label) => {
      const r = resultOfScope(scope);
      const limits = r ? Object.values(r.subcharts)[0] : null;
      return { label: scope.t(label), value: fmt(limits?.[key], 4, lang()) };
    };
    return {
      /** The module's computation; null without a column or below two values, otherwise `ok` or `error`. */
      get analysis() {
        if (memo === undefined) memo = analyze(inputsOf(this.model, sourceColumns(ctx.source)));
        return memo;
      },
      /** Leertext, sonst null; ein Rechenfehler zählt wie „keine Daten“. */
      get empty() {
        if (!this.model.columnRef) return ctx.i18n.t('dashboard.spcEmpty');
        return resultOfScope(this) ? null : ctx.i18n.t('dashboard.spcNoData');
      },
      get typeLabel() {
        const r = resultOfScope(this);
        return r ? this.t(`tile.typeLabel_${r.chartType}`) : '';
      },
      /** With several stages: which one the figures describe; empty otherwise. */
      get stageNote() {
        const a = okOf(this);
        const n = a?.fit.segments?.length ?? 0;
        if (n <= 1) return '';
        const name = lastStageName(a, lang());
        return name ? this.t('tile.stageNoteNamed', { name }) : this.t('tile.stageNote', { n });
      },
      get colName() {
        const ref = this.model.columnRef;
        return (ref && sourceColumns(ctx.source).name(ref)) || '?';
      },
      get statCL() { return stat(this, 'cl', 'tile.statCL'); },
      get statUCL() { return stat(this, 'ucl', 'tile.statUCL'); },
      get statLCL() { return stat(this, 'lcl', 'tile.statLCL'); },
      get statSigma() { return stat(this, 'sigma', 'tile.statSigma'); },
      /** Die vier Kennwerte in der Reihenfolge der Kachel. */
      get stats() { return [this.statCL, this.statUCL, this.statLCL, this.statSigma]; },
      /**
       * Violating points of both subcharts, each once. The tile's chart shows
       * only the first subchart, so signals of the second are named.
       */
      get violations() {
        const r = resultOfScope(this);
        const n = r?.signals.length ?? 0;
        const second = r ? Object.keys(r.subcharts)[1] : '';
        const inSecond = new Set((r?.violations ?? []).filter((v) => v.subchart === second).map((v) => v.index)).size;
        return {
          modifier: `dashboard-spc__metric--${n === 0 ? 'ok' : 'bad'}`,
          value: String(n),
          label: ctx.i18n.t('dashboard.spcViolations'),
          sub: ctx.i18n.t('dashboard.spcOf', { total: r?.n ?? 0 }),
          note: inSecond ? `${this.t(`chartName_${second}`)}: ${inSecond}` : '',
        };
      },
      /** Points outside the specification; null without a limit. */
      get specCheck() { return specCheckOf(okOf(this), this.model); },
      /** Werte außerhalb der Spezifikation als Kennzahl; null ohne Grenze. */
      get outOfSpec() {
        const c = this.specCheck;
        if (!c) return null;
        return {
          modifier: `dashboard-spc__metric--${c.outOfSpec === 0 ? 'ok' : 'warn'}`,
          value: String(c.outOfSpec),
          label: ctx.i18n.t('dashboard.spcOutOfSpec'),
          sub: ctx.i18n.t('dashboard.spcOf', { total: c.total }),
        };
      },
      /** Cpk mit „Cp = …“; null ohne Fähigkeit. */
      get cpk() {
        const c = okOf(this)?.capability;
        if (!c) return null;
        const l = lang();
        return {
          modifier: `dashboard-spc__metric--${cpkModifier(c.cpk)}`,
          value: fmt(c.cpk, 3, l),
          label: this.t('statCpk'),
          sub: c.cp ? this.t('statCp', { v: fmt(c.cp, 3, l) }) : null,
        };
      },
      /** Die Regelkarte der letzten `lastN` Punkte; null ohne Daten oder ausgeblendet. */
      get chart() {
        const a = okOf(this);
        if (!a || !this.settings.showChart) return null;
        const config = /** @type {any} */ (chartConfig(a, 0, this.model, this.t, lang(),
          pointLabels(ctx.source, this.model.columnRef, this.model.labelRef, lang())));
        const win = windowed(a.fit.subcharts[a.ct.subcharts[0].id], new Set(config.violationIndices), config.baselineEnd, this.settings.lastN);
        const stageBoundaries = shifted(config.stageBoundaries, win.xOffset, 1);
        return {
          ...config,
          ...win,
          cl: asList(win.cl), ucl: asList(win.ucl), lcl: asList(win.lcl), sigma: asList(win.sigma),
          violationIndices: [...win.violationIndices],
          excludedIndices: shifted(config.excludedIndices, win.xOffset, 0),
          stageBoundaries,
          // The window cuts off stages in front: the names of the last ones stay.
          stageNames: config.stageNames.slice(-(stageBoundaries.length + 1)),
          labels: config.labels.slice(win.xOffset),
          showZones: true,
          showTitle: false, showXLabel: false, showYLabel: false,
          showXTicks: false, showYTicks: false, showLegend: false,
        };
      },
    };
  },
});
