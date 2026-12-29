/**
 * D.Mike — Histogramm: Viewmodel.
 *
 * `computed series` baut aus Datensätzen und Arbeitsblatt (`ctx.source`) die
 * Reihen; die Kennzahlen kommen aus der Ableitung `stats` des Models. Der
 * Getter `histogram` ist die Konfiguration des Diagramm-Widgets.
 */
import { createModule } from '../../../core/template-module.js';
import { applyEdits } from '../../../widgets/chart-edits.js';
import histogramChart from '../../../widgets/histogram-chart/schema.js';
import descriptor from '../module.js';
import { State, BIN_MODES } from '../domain/model.js';
import { buildSeries } from '../domain/analyze.js';
import { rowReader } from '../../../core/value-groups.js';
import { nameList } from '../../../core/name-list.js';
import { fromExample } from '../io/example.js';

/** @param {any} s @returns {boolean} */
const hasSeriesKey = (s) => !!s && typeof s === 'object' && 'series' in s;

export default createModule({
  descriptor,
  Model: State,
  history: true,
  fromExample,
  /** @type {import('../../../core/template-module.js').ViewFn<import('../domain/model.types.js').StateModel, {}>} */
  view(ctx) {
    return {
      /**
       * Lebenszyklus: andere Datensätze verwerfen die Einstellungen alter Stände, im
       * Schritt dieser Änderung. Ändern sich beide (Rückgängig, Laden), bleibt alles.
       */
      init() {
        // Compared without the row id: the id-assigning write of a chart edit is no data change.
        const slots = (/** @type {any[]} */ rows) => rows.map((row) => ({ ...row, id: undefined }));
        this.$watch(
          () => [JSON.stringify(slots(this.model.datasets)), JSON.stringify(this.model.legacySeries)],
          (now, before) => {
            if (now[0] === before[0] || now[1] !== before[1] || this.model.legacySeries.length === 0) return;
            queueMicrotask(() => {
              if (this.model.legacySeries.length === 0) return;
              ctx.history?.amend(() => this.model.clearLegacySeries({}));
            });
          },
        );
      },
      computed: {
        /** Reihen mit Darstellung, dazu die Namen der nicht gezeichneten. */
        series() {
          return buildSeries(this.model, rowReader(this.model, ctx.source));
        },
        /** Reihen nach den Editor-Einstellungen; leer, solange es keine gibt. */
        shown() {
          const s = this.series;
          if (!hasSeriesKey(s)) return [];
          return applyEdits({ series: s.series }, this.model.histogramChart ?? {}, histogramChart.editable, new Set()).series;
        },
      },
      get hasSeries() { return hasSeriesKey(this.series) && this.series.series.length > 0; },
      /** Names the series that are not drawn, with the reason, whether or not others are. */
      get errorText() {
        const s = this.series;
        if (!hasSeriesKey(s)) return '';
        return [['errTooFew', s.omitted], ['errNoGroupLevels', s.noLevels]]
          .filter(([, names]) => names.length > 0)
          .map(([key, names]) => this.t(key, { names: nameList(names) }))
          .join(' ');
      },
      get isManual() { return this.model.binMode === 'manual'; },
      /** A set bin width waits for the linear axis: classes of the log axis are automatic. */
      get binWidthUnused() {
        return this.model.binWidth !== null && this.model.histogramChart?.axisFormat?.xScale === 'log10'
          && this.shown.some((/** @type {any} */ s) => s.visible !== false && s.values.some((/** @type {number} */ v) => v > 0));
      },
      get binModeOptions() {
        return BIN_MODES.map((value) => ({ value, label: this.t(value === 'auto' ? 'binAuto' : 'binManual'), selected: value === this.model.binMode }));
      },
      /** Konfiguration des Diagramms: automatischer Titel aus den Reihennamen. */
      get histogram() {
        if (!this.hasSeries) return null;
        const series = this.series.series;
        return {
          title: `${this.t('chartTitle')}: ${this.shown.filter((/** @type {any} */ s) => s.visible !== false).map((/** @type {any} */ s) => s.name).join(', ')}`,
          xLabel: this.t('xLabel'), yLabel: this.t('yLabel'),
          pareto: true, boxplotStrip: true, barGap: 1, fileName: 'histogram',
          ...(this.isManual && this.model.binWidth !== null ? { binWidth: this.model.binWidth } : {}),
          series,
        };
      },
      /**
       * Wechselt die Klasseneinteilung über das Kommando des Models.
       * @param {Event} event
       */
      binModeChanged(event) {
        this.model.setBinMode({ binMode: /** @type {any} */ (event.target).value });
      },
    };
  },
});
