/**
 * D.Mike — Histogramm: Model.
 *
 * Gespeichert werden Datensätze, Klassen und Konfidenzniveau. Die Reihen
 * baut der view-Block, die Kennzahlen die Ableitung `stats`, beide aus
 * Model und Arbeitsblatt. Die Editor-Einstellungen des Diagramms sind Inhalt
 * (in `read()`, über die API pflegbar); Ansicht ist der Statistik-Schalter.
 */
import { defineModel, command, list, object, text, number, boolean, oneOf, columnRef, datasets } from '../../../core/model.js';
import { CHART_COLORS_RGBA } from '../../../core/chart/chart-colors.js';
import { computeSeriesStats } from '../../../core/stats-panel.js';
import histogramChart from '../../../widgets/histogram-chart/schema.js';
import { applyEdits } from '../../../core/chart-edits.js';
import { buildSeries } from './analyze.js';
import { rowReader } from '../../../core/value-groups.js';
import { totalRowCount } from '../../../core/include-totals.js';
import { from0, rowIdsOptional, from2_1 } from './migrations.js';

/** @type {readonly ('auto'|'manual')[]} */
export const BIN_MODES = Object.freeze(['auto', 'manual']);

export const State = defineModel({
  version: '2.2',
  migrations: { '0→2.0': from0, '2.0→2.1': rowIdsOptional, '2.1→2.2': from2_1 },
  fields: {
    datasets: datasets({
      valueRef: columnRef({ types: ['numeric'], minCount: 1, required: true }),
      groupRef: columnRef({ group: true }),
    }, { multi: true, colors: CHART_COLORS_RGBA }),
    /** Total rows of a linked table count as well; off for a new chart, on for one stored before the field existed. */
    includeTotals: boolean({ default: false }),
    binMode: oneOf(['auto', 'manual'], { default: 'auto' }),
    binWidth: number({ exclusiveMin: 0, nullable: true }),
    confLevel: number({ exclusiveMin: 0, exclusiveMax: 100, step: 0.1, default: 95 }),
    histogramChart: histogramChart.edits(),
  },
  view: {
    exampleWorksheetId: text({ nullable: true }),
    showStats: boolean({ default: true }),
    // Einstellungen alter Stände ohne Namen, je Index der Reihe.
    legacySeries: list(object({
      fillColor: text({ optional: true }), borderColor: text({ optional: true }), borderWidth: number({ optional: true, min: 0 }),
      borderStyle: oneOf(['solid', 'dash', 'dot', 'none'], { optional: true }), pattern: text({ optional: true }), patternColor: text({ optional: true }),
      patternSolidity: number({ optional: true, min: 0, max: 1 }), visible: boolean({ optional: true }), showNormalCurve: boolean({ optional: true }),
    }), { default: [] }),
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
    totalRows(src) { return totalRowCount(src, this.datasets.filter((d) => d.valueRef).flatMap((d) => [d.valueRef, d.groupRef])); },
    /**
     * Kennzahlen je sichtbarer Reihe (Konfidenzniveau in Prozent). Gerechnet
     * auf den Reihen nach den Editor-Einstellungen: im Editor ausgeblendete
     * Reihen fehlen. Leer, solange es keine Reihen gibt.
     *
     * @param {import('../../../core/source-reader.js').Source} src Leser des Arbeitsblatts
     * @this {import('./model.types.js').StateModel}
     * @returns {{ name: string, color: string, stats: Record<string, number>|null, ci: Record<string, number[]> }[]}
     */
    stats(src) {
      const { series } = buildSeries(this, rowReader(this, src));
      const shown = applyEdits({ series }, this.histogramChart ?? {}, histogramChart.editable, new Set()).series;
      return computeSeriesStats(
        shown.map((/** @type {any} */ r) => ({ name: r.name, values: r.values, color: r.fillColor, visible: r.visible })),
        this.confLevel / 100,
      );
    },
    /**
     * Namen der Reihen und Gruppen, die nicht gezeichnet sind: weniger als zwei
     * Werte oder eine Gruppenspalte ohne Werte. Leer, wenn alle gezeichnet sind.
     *
     * @param {import('../../../core/source-reader.js').Source} src Leser des Arbeitsblatts
     * @this {import('./model.types.js').StateModel}
     * @returns {string[]}
     */
    omitted(src) {
      const { omitted, noLevels } = buildSeries(this, rowReader(this, src));
      return [...omitted, ...noLevels];
    },
  },
  invariants: {
    binWidthOnlyManual: {
      fields: ['binMode', 'binWidth'],
      test(m) { return m.binMode === 'manual' || m.binWidth === null; },
    },
  },
  commands: {
    clearLegacySeries: command({
      params: {},
      run() { this.legacySeries = []; },
    }),
    setBinMode: command({
      params: { binMode: oneOf(['auto', 'manual']) },
      run({ binMode }) {
        if (binMode === 'auto') this.binWidth = null;
        this.binMode = binMode;
      },
    }),
  },
});
