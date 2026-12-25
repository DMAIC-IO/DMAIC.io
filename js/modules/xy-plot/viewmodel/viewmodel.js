/**
 * D.Mike — XY-Diagramm: Viewmodel.
 *
 * `computed series` baut aus Datensätzen und Arbeitsblatt (`ctx.source`) die
 * Reihen; die Kennzahlen kommen aus der Ableitung `stats` des Models. Der
 * Getter `scatter` ist die Konfiguration des Diagramm-Widgets.
 */
import { createModule } from '../../../core/template-module.js';
import { nameList } from '../../../core/name-list.js';
import { linkable } from '../../../core/table-link/linkable.js';
import descriptor from '../module.js';
import { State } from '../domain/model.js';
import { buildSeries, sourceColumns } from '../domain/series.js';
import { chartLine, equationText } from '../domain/fit.js';
import { areaName } from '../domain/areas.js';
import { areaTable, fitTable } from '../domain/tables.js';
import { linearFit } from '../../../engines/linear-fit.js';
import { formatNumber } from '../../../core/number-format.js';
import { applyEdits } from '../../../widgets/chart-edits.js';
import scatterChart from '../../../widgets/scatter-chart/schema.js';

/**
 * A size with four decimals like the statistics table; very small and very large ones keep their digits.
 * @param {number|null} v @param {string} lang @returns {string}
 */
function sizeText(v, lang) {
  if (v === null) return '–';
  const abs = Math.abs(v);
  if (abs !== 0 && (abs < 0.001 || abs >= 1e15)) return formatNumber(v, lang, { profile: 'input', precision: 4 });
  return formatNumber(v, lang, { decimals: abs >= 1e6 ? 0 : 4 });
}

/** @param {any} s @returns {boolean} */
const hasSeriesKey = (s) => !!s && typeof s === 'object' && 'series' in s;

export default createModule({
  descriptor,
  Model: State,
  history: true,
  /** @type {import('../../../core/template-module.js').ViewFn<import('../domain/model.types.js').StateModel, {}>} */
  view(ctx) {
    return {
      /** Lebenszyklus: andere Spalten der Datensätze verwerfen die Einstellungen alter Stände. */
      init() {
        // Geleert wird nur, wenn sich die Datensätze allein ändern. Ändern sich beide
        // zugleich (Rückgängig, Wiederholen, Laden eines Stands), gehören die
        // Einstellungen zum neuen Stand und bleiben.
        // Das Leeren gehört zum Schritt der Änderung an den Datensätzen. Es läuft eine
        // Mikroaufgabe später: erst hält der Verlauf die Änderung selbst als Schritt fest,
        // dann faltet `amend` das Leeren in ihn hinein.
        // Verglichen werden nur die Slots: eine Änderung allein an den Fehlerbalken
        // behält die Reihen und damit ihre Einstellungen.
        const slots = (/** @type {any[]} */ rows) => rows.map((d) => [d.x, d.y, d.group, d.size]);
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
          return buildSeries(this.model, sourceColumns(ctx.source));
        },
        /** Die sichtbaren Reihen nach den Editor-Einstellungen; leer, solange es keine gibt. */
        visibleSeries() {
          const s = this.series;
          if (!hasSeriesKey(s)) return [];
          return applyEdits({ series: s.series }, this.model.chart ?? {}, scatterChart.editable, new Set()).series
            .filter((/** @type {any} */ r) => r.visible !== false);
        },
      },
      /** No valid interval outside 0 to 100 %; the model keeps such a level, stored projects may hold one. */
      get confLevelInvalid() { return !(this.model.confLevel > 0 && this.model.confLevel < 100); },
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
      /** Konfiguration des Diagramms: die x-Achse trägt den Namen der X-Spalte der ersten Reihe. */
      get scatter() {
        if (!this.hasSeries) return null;
        const { series, xRef } = this.series;
        return {
          title: '',
          xLabel: (xRef ? sourceColumns(ctx.source).name(xRef) : null) ?? '',
          yLabel: '',
          editConnectLine: true,
          editFills: true,
          // The series keep their own `key` from buildSeries (the row id): a key never comes
          // from a name, so editor settings, visibleSeries and stats match the same rows.
          series: series.map((/** @type {any} */ s) => {
            const fitLine = this.model.fitLine ? chartLine(linearFit(s.x, s.y)) : null;
            return { ...s, ...(fitLine && { fitLine }) };
          }),
        };
      },
      /**
       * Zeilen der Kennzahlentabelle: die Ableitung `stats` mit der Farbe der Reihe
       * (gleiche Reihenfolge: beide über die sichtbaren Reihen nach den Editor-Einstellungen).
       */
      get statsRows() {
        const rows = this.stats ?? [];
        const shown = this.visibleSeries;
        return rows.map((r, i) => ({ ...r, color: shown[i]?.color ?? null }));
      },
      /** Zeilen der Tabelle zur Regressionsgerade; ohne Gerade steht statt der Gleichung der Grund. */
      get fitRows() {
        const lang = ctx.i18n.getLanguage();
        const shown = this.visibleSeries;
        return (this.fits ?? []).map((f, i) => ({
          key: `${i}|${f.name}`,
          name: f.name,
          color: shown[i]?.color ?? null,
          equation: f.slope === null || f.intercept === null
            ? this.t(f.problem === 'constantX' ? 'fitConstantX' : 'fitTooFew')
            : equationText({ intercept: f.intercept, slope: f.slope }, lang),
          r2: f.r2 === null ? '–' : formatNumber(f.r2, lang, { decimals: 4 }),
          n: formatNumber(f.n, lang),
        }));
      },
      /** Export der Tabelle zur Regressionsgerade mit den ungerundeten Zahlen. */
      fitTableExport() { return linkable(fitTable(this.fits, this.t), { table: 'fit', params: {} }); },
      /** Rows of the table of areas, shown with the statistics; without a number the reason stands in the place of the size. */
      get areaRows() {
        const lang = ctx.i18n.getLanguage();
        return (this.areas ?? []).map((a) => ({
          key: String(a.number),
          name: areaName(a, this.t, (v) => formatNumber(v, lang)),
          area: a.problem ? this.t(`areaProblem.${a.problem}`) : sizeText(a.area, lang),
          above: sizeText(a.above, lang),
          below: sizeText(a.below, lang),
          net: sizeText(a.net, lang),
          xFrom: a.xFrom === null ? '–' : formatNumber(Number(a.xFrom.toPrecision(12)), lang),
          xTo: a.xTo === null ? '–' : formatNumber(Number(a.xTo.toPrecision(12)), lang),
        }));
      },
      /** Export of the table of areas with the unrounded numbers. */
      areaTableExport() { return linkable(areaTable(this.areas, this.t), { table: 'areas', params: {} }); },
      /** Schlüssel der Editor-Einstellungen in den alten `chartEdits`. */
      get legacyEditKey() { return 'scatter'; },
    };
  },
});
