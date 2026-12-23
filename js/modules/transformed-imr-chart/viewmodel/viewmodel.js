/**
 * D.Mike — Transformierte I-MR-Karte: Viewmodel.
 *
 * Der auto-Task `analysis` rechnet aus Model und Arbeitsblatt (`ctx.source`)
 * die Box-Cox-transformierte Einzelwertkarte, entprellt und abbrechbar; die
 * Schätzung von λ ist zu teuer für eine Ableitung. `analyze` merkt sich die
 * letzte Eingabe, ein Neustart ohne geänderte Eingabe rechnet nicht neu. Der
 * Presenter (`present.js`) macht aus dem Task-Wert KPI-Leiste, Abzeichen,
 * Grenzentabelle und die Konfiguration des Regelkarten-Widgets (`plot`, `mrPlot`).
 */
import { createModule } from '../../../core/template-module.js';
import { command, number, text, date } from '../../../core/model.js';
import { asyncTask } from '../../../core/async-task.js';
import { sourceColumns, columnName } from '../../../core/source-columns.js';
import { formatNumber } from '../../../core/number-format.js';
import { signalNotesView, currentNote, saveNote } from '../../../core/signal-notes-view.js';
import descriptor from '../module.js';
import { State, NOTES, LAMBDA_MODES } from '../domain/model.js';
import { inputValues, lambdaOf, shownLambda } from '../domain/analyze.js';
import { analysisRun, kpiOf, badgeOf, limitRowsOf, chartTitleOf, chartConfig, mrChartConfig } from './present.js';

/** @typedef {import('../domain/analyze.js').Result} Result */
/** @typedef {import('../domain/analyze.js').AnalysisValue} AnalysisValue */

/** Die i18n-Schlüssel der λ-Arten in der Auswahl. */
const LAMBDA_MODE_LABELS = { auto: 'lambdaAuto', manual: 'lambdaManual' };

export default createModule({
  descriptor,
  Model: State,
  history: true,
  asyncTasks: {
    /** @returns {import('../domain/analyze.js').AnalysisValue} */
    analysis: asyncTask({ auto: true, run: analysisRun() }),
  },
  commands: {
    setAnnotation: command({
      params: {
        index: number({ integer: true, min: 0 }),
        row: text({ optional: true }),
        comment: text(),
        date: date({ empty: true, optional: true }),
        user: text({ optional: true }),
      },
      current({ index }) { return currentNote(this, index); },
      run(params) { saveNote(this, NOTES, params); },
    }),
  },
  view: [signalNotesView, /** @type {import('../../../core/template-module.js').ViewFn<import('../domain/model.types.js').StateModel, {}>} */ ((ctx) => {
    /** Anzeige je Ergebnis und Sprache, einmal gebaut. */
    const shown = new WeakMap();
    /**
     * @param {any} vm Viewmodel
     * @returns {{ kpi: ReturnType<typeof kpiOf>, badge: ReturnType<typeof badgeOf>, mrBadge: ReturnType<typeof badgeOf>, rows: ReturnType<typeof limitRowsOf> }|null}
     */
    const display = (vm) => {
      /** @type {Result|null} */
      const r = vm.result;
      if (!r) return null;
      const lang = ctx.i18n.getLanguage();
      const hit = shown.get(r);
      if (hit && hit.lang === lang) return hit.value;
      const value = {
        kpi: kpiOf(r, vm.t, lang), badge: badgeOf(r.signals.length, vm.t),
        mrBadge: badgeOf(r.signalsMR.length, vm.t), rows: limitRowsOf(r, vm.t, lang),
      };
      shown.set(r, { lang, value });
      return value;
    };
    return {
      /**
       * Stand des Laufs: die Zahlen der gewählten Spalte und das λ, das an die
       * Engine geht (im Modus `auto` keines).
       * @returns {{ values: number[], lambda: number|undefined }}
       */
      inputs() {
        return { values: inputValues(this.model, sourceColumns(ctx.source)), lambda: lambdaOf(this.model) };
      },

      /** Das Ergebnis des letzten Laufs, oder null. */
      get result() {
        /** @type {AnalysisValue|null} */
        const v = this.analysis;
        return v?.result ?? null;
      },
      /** Es gibt ein Ergebnis. */
      get hasResult() { return this.result != null; },
      /** Grund, warum nichts gerechnet wurde; sonst leer. */
      get errorText() {
        if (this._asyncTasks.analysis.error) return this.t('errCompute');
        return this.analysis?.message ?? '';
      },
      /** Die drei Kacheln der KPI-Leiste; `null` ohne Ergebnis. */
      get kpi() { return display(this)?.kpi ?? null; },
      /** Das Abzeichen der Einzelwertkarte; `null` ohne Ergebnis. */
      get badge() { return display(this)?.badge ?? null; },
      /** Das Abzeichen der MR-Karte; `null` ohne Ergebnis. */
      get mrBadge() { return display(this)?.mrBadge ?? null; },
      /** Die Zeilen der Grenzentabelle; leer ohne Ergebnis. */
      get limitRows() { return display(this)?.rows ?? []; },
      /**
       * Export descriptor of the limits table: UCL, CL and LCL with raw values
       * on both scales; `null` without a result. The table has no heading: the
       * title is the module name.
       * @returns {import('../../../core/table-export/descriptor.js').TableDescriptor|null}
       */
      limitsTableExport() {
        const r = this.result;
        if (!r) return null;
        const num = (/** @type {unknown} */ v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
        return {
          title: this.t('name'),
          columns: [
            { label: this.t('thLimit'), type: 'text' },
            { label: this.t('thTransformed'), type: 'numeric' },
            { label: this.t('thOriginal'), type: 'numeric' },
          ],
          rows: /** @type {const} */ ([['limitUcl', 'ucl'], ['limitCl', 'cl'], ['limitLcl', 'lcl']])
            .map(([label, k]) => [this.t(label), num(r.i[k]), num(r.iOriginal[k])]),
        };
      },
      /** Kopfzeile des Diagrammabschnitts mit Spaltenname und λ. */
      get chartTitle() {
        if (!this.result) return '';
        return chartTitleOf(this.result, columnName(ctx.source, this.model.columnRef) ?? '?', this.t, ctx.i18n.getLanguage());
      },
      /** Kopfzeile der MR-Karte mit Spaltenname und λ. */
      get mrChartTitle() {
        if (!this.result) return '';
        return chartTitleOf(this.result, columnName(ctx.source, this.model.columnRef) ?? '?', this.t, ctx.i18n.getLanguage(), 'chartTitleMr');
      },
      /** Konfiguration der Einzelwertkarte; `null` ohne Ergebnis. */
      get plot() {
        if (!this.result) return null;
        return chartConfig(this.result, this.analysis.points, this.t);
      },
      /** Konfiguration der MR-Karte; `null` ohne Ergebnis. */
      get mrPlot() {
        if (!this.result) return null;
        return mrChartConfig(this.result, this.analysis.points, this.t);
      },
      /** Schlüssel der Editor-Einstellungen in den alten `chartEdits`. */
      get legacyEditKey() { return 'control-chart'; },

      /** λ wird von Hand vorgegeben. */
      get isManualLambda() { return this.model.lambdaMode === 'manual'; },
      /** λ wird aus den Daten geschätzt. */
      get isAutoLambda() { return this.model.lambdaMode !== 'manual'; },
      /** Die Optionen der λ-Auswahl. */
      get lambdaModeOptions() {
        return LAMBDA_MODES.map((value) => ({
          value, label: this.t(LAMBDA_MODE_LABELS[value]), selected: value === this.model.lambdaMode,
        }));
      },
      /** Das λ im gesperrten Feld: im Modus `auto` das geschätzte, sonst das gespeicherte. */
      get lambdaShownText() { return formatNumber(shownLambda(this.model, this.result), ctx.i18n.getLanguage()); },
      /** Das geschätzte λ des letzten Ergebnisses, sonst null. */
      get autoLambda() { return this.result?.lambdaAuto ? this.result.lambda : null; },

      /**
       * Wechsel in der λ-Auswahl: das Model-Kommando übernimmt beim Wechsel auf
       * `manual` das geschätzte λ.
       * @param {Event} e
       */
      lambdaModeChanged(e) {
        const mode = /** @type {HTMLSelectElement} */ (e.target).value;
        this.model.setLambdaMode({ mode: /** @type {'auto'|'manual'} */ (mode), lambda: this.autoLambda });
      },
    };
  })],
});
