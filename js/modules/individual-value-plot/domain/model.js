/**
 * D.Mike — Einzelwertdiagramm: Model.
 *
 * Gespeichert werden die Datensätze (je Zeile eine Wertespalte und bis zu drei
 * Gruppenspalten) und das Konfidenzniveau. Inhalt sind auch die
 * Editor-Einstellungen des Diagramms. Ansicht: der Statistik-Schalter. Die
 * Kennzahlen liefert die Ableitung `stats` aus Model und Arbeitsblatt.
 */
import { defineModel, text, number, boolean, columnRef, datasets } from '../../../core/model.js';
import { CHART_COLORS } from '../../../core/chart/chart-colors.js';
import { computeSeriesStats } from '../../../core/stats-panel.js';
import { totalRowCount } from '../../../core/include-totals.js';
import { buildGroups, drawn, rowReader } from '../../../core/value-groups.js';
import individualValuePlotChart from '../../../widgets/individual-value-plot-chart/schema.js';
import { from0, rowIdsOptional, from1_1 } from './migrations.js';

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
 * @typedef {object} Stats
 * @property {number} n  Anzahl Werte
 * @property {number} mean  Mittelwert
 * @property {number|null} stddev  Standardabweichung
 * @property {number|null} variance  Varianz
 * @property {number|null} seMean  Standardfehler des Mittelwerts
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
 * @property {Array<number|null>} [mean]  Intervall des Mittelwerts
 * @property {Array<number|null>} [variance]  Intervall der Varianz
 * @property {Array<number|null>} [stddev]  Intervall der Standardabweichung
 */

/**
 * Nicht endliche Zahlen (Einzelwertgruppe: Varianz, Streuung, seMean) → `null`.
 * @param {any} v
 * @returns {any}
 */
function finiteOrNull(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (Array.isArray(v)) return v.map(finiteOrNull);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, finiteOrNull(x)]));
  return v;
}

export const State = defineModel({
  version: '1.2',
  migrations: { '0→1.0': from0, '1.0→1.1': rowIdsOptional, '1.1→1.2': from1_1 },
  fields: {
    datasets: datasets({
      value: columnRef({ types: ['numeric'], minCount: 1, required: true }),
      group: columnRef({ group: true }),
      group2: columnRef({ group: true }),
      group3: columnRef({ group: true }),
    }, { multi: true, colors: CHART_COLORS }),
    /** Total rows of a linked table count as well; off for a new chart, on for one stored before the field existed. */
    includeTotals: boolean({ default: false }),
    confLevel: number({ exclusiveMin: 0, exclusiveMax: 100, step: 0.1, default: (c) => Math.min(99.9, Math.max(0.1, c.confidenceLevel)) }),
    chart: individualValuePlotChart.edits(),
  },
  view: {
    exampleWorksheetId: text({ nullable: true }),
    showStats: boolean({ default: true }),
  },
  derived: {
    /**
     * How many total rows of linked tables the drawn columns hold; the chart
     * leaves them out unless `includeTotals` is set.
     *
     * @param {import('../../../core/source-reader.js').Source} src
     * @this {import('./model.types.js').StateModel}
     * @returns {number}
     */
    totalRows(src) { return totalRowCount(src, this.datasets.filter((d) => d.value).flatMap((d) => [d.value, d.group, d.group2, d.group3])); },
    /**
     * Kennzahlen je gezeichneter Gruppe (Konfidenzniveau in Prozent).
     * `null`, solange nichts rechenbar ist.
     *
     * @param {import('../../../core/source-reader.js').Source} src Leser des Arbeitsblatts
     * @this {import('./model.types.js').StateModel}
     * @returns {SeriesStats[]|null}
     */
    stats(src) {
      const groups = drawn(buildGroups(this.datasets, rowReader(this, src)).groups);
      if (groups.length === 0) return null;
      return computeSeriesStats(groups.map((g, i) => ({ name: g.name, values: g.values, color: CHART_COLORS[i % CHART_COLORS.length] })), this.confLevel / 100)
        .map(({ name, stats, ci }) => finiteOrNull({ name, stats, ci }));
    },
    /**
     * Namen der Reihen, die ohne verwertbare Werte nicht gezeichnet sind;
     * leer, wenn alle gezeichnet sind.
     *
     * @param {import('../../../core/source-reader.js').Source} src Leser des Arbeitsblatts
     * @this {import('./model.types.js').StateModel}
     * @returns {string[]}
     */
    omitted(src) { return buildGroups(this.datasets, rowReader(this, src)).omitted; },
    /**
     * Die schreibbaren Optionen.
     * @returns {string[]}
     */
    activeParams() { return ['confLevel']; },
    /**
     * Die Slots einer Zeile der Datensätze.
     * @returns {string[]}
     */
    activeColumnSlots() { return ['value', 'group', 'group2', 'group3']; },
  },
});
