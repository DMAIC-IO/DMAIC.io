/**
 * D.Mike — Boxplot: Viewmodel.
 *
 * `computed groups` baut aus Datensätzen und Arbeitsblatt (`ctx.source`) die
 * Boxen; die Kennzahlen kommen aus der Ableitung `stats` des Models. Der
 * Getter `boxChart` ist die Konfiguration des Diagramm-Widgets.
 */
import { createModule } from '../../../core/template-module.js';
import { CHART_COLORS } from '../../../core/chart/chart-colors.js';
import { rowReader } from '../../../core/value-groups.js';
import { nameList } from '../../../core/name-list.js';
import { storedRow } from '../../../core/chart-edits.js';
import descriptor from '../module.js';
import { State } from '../domain/model.js';
import { buildGroups, drawn } from '../domain/groups.js';

export default createModule({
  descriptor,
  Model: State,
  history: true,
  /** @type {import('../../../core/template-module.js').ViewFn<import('../domain/model.types.js').StateModel, {}>} */
  view(ctx) {
    return {
      computed: {
        /** Boxen in Reihenfolge der Datensätze, kurze Reihen mit `visible: false`. */
        groups() {
          return buildGroups(this.model.datasets, rowReader(this.model, ctx.source)).groups;
        },
      },
      /** Die gezeichneten Boxen; leer auch bei einer Ausnahme im Gruppenbau. */
      get boxes() { return Array.isArray(this.groups) ? drawn(this.groups) : []; },
      /** From 100 % on there is no interval; the model keeps such a level, stored projects may hold one. */
      get confLevelTooHigh() { return this.model.confLevel >= 100; },
      get hasSeries() { return this.boxes.length > 0; },
      /** Names the series that have no box, whether or not others are drawn. */
      get errorText() {
        const names = this.omitted ?? [];
        return names.length > 0 ? this.t('errTooFew', { names: nameList(names) }) : '';
      },
      /** Konfiguration des Diagramms: Titel und x-Achse aus den Texten, Legende ab zwei Boxen. */
      get boxChart() {
        if (!this.hasSeries) return null;
        return {
          title: this.t('chartTitle'),
          xLabel: this.t('xLabel'),
          yLabel: '',
          showLegend: this.boxes.length > 1,
          showYTicks: false,
          groups: this.groups.map((/** @type {any} */ g) => ({ ...g })),
        };
      },
      /** Zeilen der Kennzahlentabelle: die Ableitung `stats` mit der Boxfarbe. */
      get statsRows() {
        const edits = this.model.chart;
        const places = this.hasSeries ? this.groups.flatMap((/** @type {any} */ g, /** @type {number} */ i) => (g.visible === false ? [] : [i])) : [];
        // Colour of the series: its stored row (by key, else name), else the position list of older projects, else the palette.
        const colorAt = (/** @type {number} */ i) => storedRow(edits, this.groups[i])?.color || edits?.boxColors?.[i] || CHART_COLORS[i % CHART_COLORS.length];
        return (this.stats ?? []).map((r, n) => ({ ...r, color: colorAt(places[n]) }));
      },
      /** Schlüssel der Editor-Einstellungen in den alten `chartEdits`. */
      get legacyEditKey() { return 'boxplot'; },
    };
  },
});
