/**
 * D.Mike — Wahrscheinlichkeitsnetz: Viewmodel.
 *
 * `computed series` baut aus Datensätzen und Arbeitsblatt (`ctx.source`) die
 * Reihen; die Kennzahlen kommen aus der Ableitung `stats` des Models. Der
 * Getter `probChart` ist die Konfiguration des Diagramm-Widgets.
 */
import { createModule } from '../../../core/template-module.js';
import { CHART_COLORS } from '../../../core/chart/chart-colors.js';
import { rowReader } from '../../../core/value-groups.js';
import { nameList } from '../../../core/name-list.js';
import { applyEdits } from '../../../widgets/chart-edits.js';
import probabilityPlotChart from '../../../widgets/probability-plot-chart/schema.js';
import descriptor from '../module.js';
import { State } from '../domain/model.js';
import { buildSeries } from '../domain/series.js';

/** @param {any} s @returns {boolean} */
const hasSeriesKey = (s) => !!s && typeof s === 'object' && 'series' in s;

export default createModule({
  descriptor,
  Model: State,
  history: true,
  /** @type {import('../../../core/template-module.js').ViewFn<import('../domain/model.types.js').StateModel, {}>} */
  view(ctx) {
    return {
      /** Lebenszyklus: andere Datensätze verwerfen die Einstellungen alter Stände. */
      init() {
        // Geleert wird nur, wenn sich die Datensätze allein ändern. Ändern sich beide
        // zugleich (Rückgängig, Wiederholen, Laden eines Stands), gehören die
        // Einstellungen zum neuen Stand und bleiben.
        // Das Leeren gehört zum Schritt der Änderung an den Datensätzen. Es läuft eine
        // Mikroaufgabe später: erst hält der Verlauf die Änderung selbst als Schritt fest,
        // dann faltet `amend` das Leeren in ihn hinein.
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
        /** Reihen mit den Einstellungen alter Stände, dazu die Namen der nicht gezeichneten. */
        series() {
          return buildSeries(this.model, rowReader(this.model, ctx.source));
        },
        /** Reihen nach den Editor-Einstellungen; leer, solange es keine gibt. */
        shown() {
          const s = this.series;
          if (!hasSeriesKey(s)) return [];
          return applyEdits({ series: s.series }, this.model.chart ?? {}, probabilityPlotChart.editable, new Set()).series;
        },
      },
      /** From 100 % on there is no interval; the model keeps such a level, stored projects may hold one. */
      get confLevelInvalid() { return this.model.confLevel >= 100; },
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
      /** Konfiguration des Diagramms: Titel aus den Namen aller Reihen (auch ausgeblendeter). */
      get probChart() {
        if (!this.hasSeries) return null;
        const col = this.shown.map((/** @type {any} */ s) => s.name).join(', ');
        return {
          title: this.t('chartTitle', { col }),
          xLabel: this.t('xLabel'),
          yLabel: this.t('yLabel'),
          series: this.series.series,
        };
      },
      /**
       * Zeilen der Kennzahlentabelle: die Ableitung `stats` mit der Farbe der Reihe im
       * Diagramm (Editorfarbe, sonst die Palette nach dem Index unter den sichtbaren
       * Reihen, wie der Diagrammtyp die Punkte färbt).
       */
      get statsRows() {
        const visible = this.shown.filter((/** @type {any} */ s) => s.visible !== false);
        // Ohne `referenceLine`: die kennt das Widget `stats-table` nicht.
        return (this.stats ?? []).map(({ name, stats, ci }, j) => ({
          name, stats, ci, color: visible[j]?.color || CHART_COLORS[j % CHART_COLORS.length],
        }));
      },
      /** Schlüssel der Editor-Einstellungen in den alten `chartEdits`. */
      get legacyEditKey() { return 'probability-plot'; },
    };
  },
});
