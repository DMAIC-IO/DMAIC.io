/**
 * D.Mike — XY-Plot: Model.
 *
 * Gespeichert werden die Datensätze (je Zeile X, Y, Gruppe, Größe und die
 * Fehlerbalken der Reihe, `domain/error-bars.js`). Inhalt sind auch die
 * Editor-Einstellungen des Diagramms. Ansicht: Linien- und Markerschalter,
 * Statistik und Konfidenzniveau und die Reihen-Einstellungen alter Stände. Die
 * Kennzahlen liefert die Ableitung `stats` aus Model und Arbeitsblatt.
 */
import { defineModel, command, list, object, text, number, boolean, columnRef, datasets, index } from '../../../core/model.js';
import { CHART_COLORS } from '../../../core/chart/chart-colors.js';
import { computeSeriesStats } from '../../../core/stats-panel.js';
import { applyEdits } from '../../../core/chart-edits.js';
import scatterChart from '../../../widgets/scatter-chart/schema.js';
import { buildSeries, totalRowCount, statsInput, sourceColumns } from './series.js';
import { from0, from10, rowIdsOptional } from './migrations.js';
import { ERROR_BARS_SHAPE } from './error-bars.js';
import { fitSeries } from './fit.js';
import { areaValues } from './areas.js';

/**
 * Kennzahlen einer gezeichneten Reihe (`computeSeriesStats`). Sätze
 * geteilt unter `modules.shared.types.SeriesStats.*`.
 *
 * @typedef {object} SeriesStats
 * @property {string} name  Name der Reihe
 * @property {Stats|null} stats  Kennzahlen, leer ohne Werte
 * @property {StatsCi} ci  Konfidenzintervalle
 */

/**
 * Regressionsgerade einer sichtbaren Reihe (kleinste Quadrate, y über x).
 *
 * @typedef {object} SeriesFit
 * @property {string} name  Name der Reihe
 * @property {number} n  Anzahl der Punkte
 * @property {number|null} intercept  Achsenabschnitt, `null` ohne Gerade
 * @property {number|null} slope  Steigung, `null` ohne Gerade
 * @property {number|null} r2  Bestimmtheitsmaß R², `null` ohne Gerade und bei lauter gleichen y-Werten
 * @property {'tooFew'|'constantX'|null} problem  Grund, warum es keine Gerade gibt
 */

/**
 * Size of a filled area in data units (x times y), straight lines between the
 * points. The numbers are `null` when there is a `problem`.
 *
 * @typedef {object} AreaValue
 * @property {number} number  position in the list of areas, from 1
 * @property {string|null} name  name given by the user
 * @property {string|null} series  name of the series, `null` when it no longer exists
 * @property {'value'|'series'|'top'|'bottom'} to  kind of the second edge
 * @property {string|null} toSeries  name of the second series
 * @property {number|null} value  y of a constant second edge
 * @property {number|null} area  size of the coloured parts, never negative
 * @property {number|null} above  coloured part where the series lies above the second edge
 * @property {number|null} below  coloured part where the series lies below the second edge
 * @property {number|null} net  `above − below`, only when both parts are coloured
 * @property {number|null} xFrom  start of the x range
 * @property {number|null} xTo  end of the x range
 * @property {'missing'|'hidden'|'order'|'noOverlap'|'plotEdge'|null} problem  why there is no number
 */

/**
 * @typedef {object} Stats
 * @property {number} n  Anzahl Werte
 * @property {number} mean  Mittelwert
 * @property {number} stddev  Standardabweichung
 * @property {number} variance  Varianz
 * @property {number} seMean  Standardfehler des Mittelwerts
 * @property {number} median  Median
 * @property {number} min  kleinster Wert
 * @property {number} max  größter Wert
 * @property {number} range  Spannweite
 * @property {number} q1  erstes Quartil
 * @property {number} q3  drittes Quartil
 * @property {number|null} skewness  Schiefe
 * @property {number|null} kurtosis  Kurtosis
 */

/**
 * @typedef {object} StatsCi
 * @property {number[]} [mean]  Intervall des Mittelwerts
 * @property {number[]} [variance]  Intervall der Varianz
 * @property {number[]} [stddev]  Intervall der Standardabweichung
 */

const opt = { optional: true };

/** Spaltentypen mit reinen Zahlen: Prozent und Währung sind ebenfalls Zahlen. */
const NUMBER_TYPES = ['numeric', 'currency', 'percent'];

export const State = defineModel({
  version: '1.2',
  migrations: { '0→1.1': from0, '1.0→1.1': from10, '1.1→1.2': rowIdsOptional },
  fields: {
    datasets: datasets({
      x: columnRef({ types: NUMBER_TYPES, minCount: 1, required: true }),
      y: columnRef({ types: NUMBER_TYPES, minCount: 1, required: true }),
      group: columnRef({ group: true }),
      size: columnRef({ types: NUMBER_TYPES, minCount: 1 }),
    }, { multi: true, colors: CHART_COLORS, extension: object({ errorBars: object(ERROR_BARS_SHAPE, { variantKey: 'mode' }) }) }),
    fitLine: boolean({ default: false }),
    // Total rows of a linked table are left out unless this is set.
    showTotals: boolean({ default: false }),
    chart: scatterChart.edits(),
  },
  view: {
    showLines: boolean({ default: false }),
    showMarkers: boolean({ default: true }),
    showStats: boolean({ default: true }),
    confLevel: number({ default: 95 }),
    exampleWorksheetId: text({ nullable: true }),
    // Einstellungen alter Stände je Index der Reihe, auch der Name.
    legacySeries: list(object({
      name: text(opt), color: text(opt), visible: boolean(opt), symbol: text(opt),
      markerSize: number({ optional: true, min: 0 }), stroke: text(opt), strokeWidth: number({ optional: true, min: 0 }),
      connectLine: object({ show: boolean(), dash: text(opt), width: number(opt), color: text(opt) }, opt),
    }), { default: [] }),
  },
  derived: {
    /**
     * How many total rows of a linked table the chosen columns hold; the chart
     * leaves them out unless `showTotals` is set.
     *
     * @param {import('../../../core/source-reader.js').Source} src Leser des Arbeitsblatts
     * @this {import('./model.types.js').StateModel}
     * @returns {number}
     */
    totalRows(src) { return totalRowCount(this, src); },
    /**
     * Kennzahlen der Y-Werte je sichtbarer Reihe (Konfidenzniveau in Prozent).
     * Gerechnet auf den Reihen nach den Editor-Einstellungen: im Editor
     * ausgeblendete Reihen fehlen. `null`, solange nichts rechenbar ist.
     *
     * @param {import('../../../core/source-reader.js').Source} src Leser des Arbeitsblatts
     * @this {import('./model.types.js').StateModel}
     * @returns {SeriesStats[]|null}
     */
    stats(src) {
      const { series } = buildSeries(this, sourceColumns(src));
      const shown = applyEdits({ series }, this.chart ?? {}, scatterChart.editable, new Set()).series;
      const result = computeSeriesStats(statsInput(shown), this.confLevel / 100)
        .map(({ name, stats, ci }) => ({ name, stats, ci }));
      return result.length > 0 ? result : null;
    },
    /**
     * Regressionsgerade je sichtbarer Reihe; Reihen und Namen nach den
     * Editor-Einstellungen. `null`, solange sie ausgeschaltet ist.
     *
     * @param {import('../../../core/source-reader.js').Source} src Leser des Arbeitsblatts
     * @this {import('./model.types.js').StateModel}
     * @returns {SeriesFit[]|null}
     */
    fits(src) {
      if (!this.fitLine) return null;
      const { series } = buildSeries(this, sourceColumns(src));
      return fitSeries(applyEdits({ series }, this.chart ?? {}, scatterChart.editable, new Set()).series)
        .map(({ name, n, intercept, slope, r2, problem }) => ({ name, n, intercept, slope, r2, problem }));
    },
    /**
     * Size of every filled area that is switched on, in data units; an area
     * without a number gives the reason. `null` without such an area.
     *
     * @param {import('../../../core/source-reader.js').Source} src Leser des Arbeitsblatts
     * @this {import('./model.types.js').StateModel}
     * @returns {AreaValue[]|null}
     */
    areas(src) {
      const fills = this.chart?.fills;
      if (!fills?.some((f) => !f.hidden)) return null;
      const { series } = buildSeries(this, sourceColumns(src));
      return areaValues(fills, applyEdits({ series }, this.chart ?? {}, scatterChart.editable, new Set()).series);
    },
    /**
     * Namen der Reihen und Gruppen, die nicht gezeichnet sind: weniger als zwei
     * Wertepaare oder eine Gruppenspalte ohne Werte. Leer, wenn alle gezeichnet sind.
     *
     * @param {import('../../../core/source-reader.js').Source} src Leser des Arbeitsblatts
     * @this {import('./model.types.js').StateModel}
     * @returns {string[]}
     */
    omitted(src) {
      const { omitted, noLevels } = buildSeries(this, sourceColumns(src));
      return [...omitted, ...noLevels];
    },
  },
  commands: {
    clearLegacySeries: command({
      params: {},
      run() { this.legacySeries = []; },
    }),
    /** Die Fehlerbalken einer Reihe ersetzen (ganze Spezifikation; ein Moduswechsel leert). */
    setErrorBars: command({
      params: { index: index('datasets', { existing: true }), spec: object(ERROR_BARS_SHAPE, { variantKey: 'mode' }) },
      run({ index: at, spec }) {
        this.datasets = this.datasets.map((d, i) => (i === at ? { ...d, errorBars: spec } : d));
      },
    }),
  },
});
