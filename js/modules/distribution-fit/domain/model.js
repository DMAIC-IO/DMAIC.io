/**
 * D.Mike — Verteilungstest: Model.
 *
 * Gespeichert werden die Messwertspalte, der Datentyp und ein bekanntes n der
 * Binomialverteilung. Inhalt sind auch die Editor-Einstellungen des Histogramms.
 * Ansicht: das Beispielblatt. Das Ergebnis liefert die Ableitung `result` aus
 * Model und Arbeitsblatt.
 */
import { defineModel, text, number, oneOf, columnRef } from '../../../core/model.js';
import { sourceColumns } from '../../../core/source-columns.js';
import histogramChart from '../../../widgets/histogram-chart/schema.js';
import { inputValues, analyze, buildResult } from './analyze.js';
import { from0 } from './migrations.js';

/** @typedef {import('./analyze.js').Result} Result */

export const State = defineModel({
  version: '1.0',
  migrations: { '0→1.0': from0 },
  fields: {
    columnRef: columnRef({ types: ['numeric'], minCount: 1 }),
    dataType: oneOf(['auto', 'continuous', 'discrete']),
    /** known n of the binomial distribution; empty: estimated */
    trials: number({ integer: true, nullable: true, default: null, min: 1 }),
    chart: histogramChart.edits(),
  },
  view: {
    exampleWorksheetId: text({ nullable: true }),
  },
  derived: {
    /**
     * Kennwerte, angepasste Verteilungen (beste zuerst) und
     * Normalitätstests; `null`, solange keine Spalte gewählt ist, sie nicht
     * lesbar ist, weniger als fünf Zahlen hat, keine Streuung hat oder die
     * Rechnung scheitert.
     *
     * @param {import('../../../core/source-reader.js').Source} src Leser des Arbeitsblatts
     * @this {import('./model.types.js').StateModel}
     * @returns {Result|null}
     */
    result(src) {
      const values = inputValues(this, sourceColumns(src));
      return buildResult(analyze(values, this.dataType, this.trials), this.dataType);
    },
    /**
     * Die Parameterfelder, die im aktuellen Stand wirken: der Datentyp und, außer bei „Kontinuierlich“, das bekannte n.
     * @this {import('./model.types.js').StateModel}
     * @returns {string[]}
     */
    activeParams() { return this.dataType === 'continuous' ? ['dataType'] : ['dataType', 'trials']; },
    /**
     * Die Spaltenfelder, die im aktuellen Stand wirken.
     * @returns {string[]}
     */
    activeColumnSlots() { return ['columnRef']; },
  },
});
