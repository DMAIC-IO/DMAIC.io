/**
 * D.Mike — Pareto-Diagramm: Model.
 *
 * Gespeichert wird eine Zeile der Datensätze: die Kategorienspalte X (Pflicht),
 * optional eine Wertespalte Y und eine Gruppenspalte G, dazu die Aggregation der
 * Werte je Kategorie. Ohne Y zählt jeder Balken die Zeilen, mit G wird jeder
 * Balken nach Gruppen gestapelt (außer beim Mittelwert). Inhalt sind auch die
 * Editor-Einstellungen des Diagramms. Die geordnete Tabelle liefert die
 * Ableitung `stats` aus Model und Arbeitsblatt.
 */
import { defineModel, text, boolean, oneOf, columnRef, datasets } from '../../../core/model.js';
import paretoChart from '../../../widgets/pareto-chart/schema.js';
import { chartDataOf, totalRowCount, hasData, statsRows, negativeNames } from './chart-data.js';
import { from0, rowIdsOptional } from './migrations.js';

/**
 * Die geordnete Tabelle, wie `read().stats` sie liefert.
 *
 * @typedef {object} ParetoStats
 * @property {ParetoRow[]} rows  Kategorien absteigend nach Wert
 * @property {number} total  Summe aller Werte
 */

/**
 * @typedef {object} ParetoRow
 * @property {string} name  Kategorie
 * @property {number|null} value  Wert der Kategorie, leer ohne Werte für einen Mittelwert
 * @property {number} cumPct  kumulierter Anteil in Prozent
 */

export const State = defineModel({
  version: '1.1',
  migrations: { '0→1.0': from0, '1.0→1.1': rowIdsOptional },
  fields: {
    datasets: datasets({
      x: columnRef({ minCount: 1, required: true }),
      y: columnRef({ types: ['numeric', 'currency', 'percent'], minCount: 1 }),
      g: columnRef({ group: true }),
    }),
    aggregation: oneOf(['sum', 'mean'], { default: 'sum' }),
    // Total rows of a linked table are left out unless this is set.
    showTotals: boolean({ default: false }),
    chart: paretoChart.edits(),
  },
  view: {
    exampleWorksheetId: text({ nullable: true }),
  },
  derived: {
    /**
     * Die Kategorien absteigend nach Wert mit kumuliertem Anteil; `null`,
     * solange es keine Daten gibt.
     *
     * @param {import('../../../core/source-reader.js').Source} src Leser des Arbeitsblatts
     * @this {import('./model.types.js').StateModel}
     * @returns {ParetoStats|null}
     */
    stats(src) {
      const data = chartDataOf(this, src);
      if (!hasData(data)) return null;
      const { rows, grandTotal } = statsRows(data);
      return { rows: rows.map((r) => ({ name: r.name, value: r.value, cumPct: r.cumPct })), total: grandTotal };
    },
    /**
     * Namen der Kategorien, die wegen eines negativen Werts keinen Balken haben;
     * leer, wenn alle gezeichnet sind.
     *
     * @param {import('../../../core/source-reader.js').Source} src Leser des Arbeitsblatts
     * @this {import('./model.types.js').StateModel}
     * @returns {string[]}
     */
    omitted(src) { return negativeNames(chartDataOf(this, src)); },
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
     * Die Felder, die im aktuellen Zustand wirken: `aggregation` nur mit
     * gesetzter Wertespalte.
     *
     * @this {import('./model.types.js').StateModel}
     * @returns {string[]}
     */
    activeParams() { return this.datasets[0]?.y ? ['aggregation'] : []; },
    /**
     * Die Slots einer Zeile der Datensätze.
     * @returns {string[]}
     */
    activeColumnSlots() { return ['x', 'y', 'g']; },
  },
});
