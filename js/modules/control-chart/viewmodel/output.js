/**
 * D.Mike — Regelkarte für Variablen: view-Teil Ausgabe.
 *
 * KPI-Leiste, Fehlerkasten, Teilkarten (Widget `control-chart` je Teilkarte,
 * als Objekt für `x-for`), Verletzungsliste und der Anmerkungsdialog. Die
 * Texte baut der Presenter (`present.js`), einmal je Rechnung und Sprache.
 */
import { columnName } from '../../../core/source-columns.js';
import { pointLabels } from '../../../core/point-labels.js';
import { annotationsOf, rowOfPoint } from '../domain/annotations.js';
import { errorOf } from '../domain/analyze.js';
import { kpiOf, chartViewsOf, violationRowsOf } from './present.js';

/** @typedef {import('../domain/analyze.js').Analysis} Analysis */
/** @typedef {Extract<Analysis, { status: 'ok' }>} Ok */
/** @typedef {import('./present.js').ViolationRow} ViolationRow */

/** Badge of a subchart that the chart type just lost; its element goes in the same flush. */
const NO_BADGE = Object.freeze({ cls: '', icon: '', text: '' });

/** @type {import('./state.types.js').ControlChartViewFn} */
export function outputView(ctx) {
  /** KPI-Leiste je Rechnung und Sprache. */
  const kpis = new WeakMap();
  /** Teilkarten je Rechnung, Spaltenname, Achsenbeschriftung und Sprache. */
  const views = new WeakMap();
  /**
   * The loop items of the drawn subcharts per model: a rebuilt component (open,
   * language, theme) brings a new model, and its items must not read the old one.
   * @type {WeakMap<object, { ids: string, value: Record<string, any> }>}
   */
  const cards = new WeakMap();
  /** Zuletzt gemeldeter Fehler des `computed` (nur einmal warnen). */
  let warned = null;
  /** Globale Texte (Punkt, Regel). */
  const gt = (/** @type {string} */ key, /** @type {object} */ params) => ctx.i18n.t(key, params);
  return {
    /** Es gibt ein Ergebnis. */
    get hasResult() {
      const a = /** @type {any} */ (this.analysis);
      if (a && typeof a === 'object' && 'error' in a && warned !== a) {
        warned = a;
        console.warn('control-chart: Rechnung fehlgeschlagen', a.error);
      }
      return a?.status === 'ok';
    },
    /** Grund, warum nicht gerechnet wurde, als Text; sonst leer. */
    get errorText() {
      const reason = errorOf(/** @type {any} */ (this.analysis));
      return reason ? this.t(reason) : '';
    },
    /** Die KPI-Leiste; `null` ohne Ergebnis. */
    get kpi() {
      if (!this.hasResult) return null;
      /** @type {Ok} */
      const a = this.analysis;
      const lang = ctx.i18n.getLanguage();
      const hit = kpis.get(a);
      if (hit && hit.lang === lang) return hit.value;
      const value = kpiOf(a, this.t, lang);
      kpis.set(a, { lang, value });
      return value;
    },
    /**
     * Je Teilkarte Kopfzeile, Abzeichen, Konfiguration und Altschlüssel, als
     * Objekt in Zeichenreihenfolge; leer ohne Ergebnis.
     */
    get chartViews() {
      if (!this.hasResult) return {};
      /** @type {Ok} */
      const a = this.analysis;
      const col = columnName(ctx.source, this.model.columnRef) ?? '';
      const lang = ctx.i18n.getLanguage();
      const axis = pointLabels(ctx.source, this.model.columnRef, this.model.labelRef, lang);
      const axisKey = JSON.stringify(axis);
      const hit = views.get(a);
      if (hit && hit.lang === lang && hit.col === col && hit.axisKey === axisKey) return hit.value;
      const value = chartViewsOf(a, this.model, col, this.t, lang, axis);
      views.set(a, { lang, col, axisKey, value });
      return value;
    },
    /**
     * The subcharts for `x-for`: one lasting object per id whose fields read
     * `chartViews` live. Undo replaces `model.charts` as well, so with the views as
     * loop items the chart would draw before the loop has renewed its item; Alpine
     * runs an effect only once per flush, and the chart would stay one step behind.
     */
    get chartCards() {
      const ids = Object.keys(this.chartViews);
      const known = ids.join();
      const hit = cards.get(this.model);
      if (hit?.ids === known) return hit.value;
      const vm = this;
      const value = Object.fromEntries(ids.map((id) => [id, {
        get title() { return vm.chartViews[id]?.title ?? ''; },
        get badge() { return vm.chartViews[id]?.badge ?? NO_BADGE; },
        get config() { return vm.chartViews[id]?.config ?? null; },
        legacyEditKey: id,
      }]));
      cards.set(this.model, { ids: known, value });
      return value;
    },
    /** Mit Ergebnis, ohne Verletzung auf einer der beiden Teilkarten. */
    get showNoViolations() {
      return this.hasResult && this.violationRows.length === 0;
    },
    /** Die Zeilen der Verletzungsliste; leer ohne Ergebnis. */
    get violationRows() {
      if (!this.hasResult) return [];
      const a = /** @type {Ok} */ (this.analysis);
      return violationRowsOf(a, annotationsOf(this.model, a.rows), this.t, gt, ctx.i18n.getLanguage());
    },
    /** Es gibt Verletzungen. */
    get showViolations() { return this.violationRows.length > 0; },
    /** Kopf der Verletzungsliste. */
    get violationsHeader() { return `⚑ ${this.t('violationsTitle', { count: this.violationRows.length })}`; },
    /**
     * Öffnet den Anmerkungsdialog eines Punkts; „Entfernen“ nur bei einer
     * bestehenden Anmerkung.
     * @param {ViolationRow} row
     * @returns {Promise<void>}
     */
    openAnnotation(row) {
      const index = row.index;
      // The worksheet row of the point: the annotation follows it (null without row ids).
      const rows = /** @type {Ok} */ (this.analysis)?.rows ?? null;
      const key = rowOfPoint(this.model, rows, index);
      return ctx.openDialog('annForm', {
        args: key === null ? { index } : { index, row: key },
        title: this.t('annotationTitle', { idx: index + 1 }),
        confirmLabel: 'modules.control-chart.annotationSave',
        delete: Object.hasOwn(annotationsOf(this.model, rows), String(index)) ? 'removeAnnotation' : undefined,
      });
    },
    /**
     * Enter oder Leertaste an einer Zeile öffnen den Dialog.
     * @param {ViolationRow} row @param {KeyboardEvent} event
     */
    onViolationKey(row, event) {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      this.openAnnotation(row);
    },
  };
}
