/**
 * D.Mike — Boxplot: Viewmodel.
 *
 * `computed groups` baut aus Datensätzen und Arbeitsblatt (`ctx.source`) die
 * Boxen; die Kennzahlen kommen aus der Ableitung `stats` des Models. Der
 * Getter `boxChart` ist die Konfiguration des Diagramm-Widgets.
 */
import { createModule } from '../../../core/template-module.js';
import { CHART_COLORS } from '../../../core/chart/chart-colors.js';
import { sourceColumns } from '../../../core/source-columns.js';
import descriptor from '../module.js';
import { State } from '../domain/model.js';
import { buildGroups, drawn } from '../domain/groups.js';

/** Most omitted series named in the message; the rest is counted. */
const MAX_NAMES = 10;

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
          return buildGroups(this.model.datasets, sourceColumns(ctx.source)).groups;
        },
      },
      /** Die gezeichneten Boxen; leer auch bei einer Ausnahme im Gruppenbau. */
      get boxes() { return Array.isArray(this.groups) ? drawn(this.groups) : []; },
      get hasSeries() { return this.boxes.length > 0; },
      /** Names the series that have no box, whether or not others are drawn. */
      get errorText() {
        const names = this.omitted ?? [];
        if (names.length === 0) return '';
        const more = names.length > MAX_NAMES ? `, … (+${names.length - MAX_NAMES})` : '';
        return this.t('errTooFew', { names: names.slice(0, MAX_NAMES).join(', ') + more });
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
        const colors = this.model.chart?.boxColors ?? [];
        const places = this.hasSeries ? this.groups.flatMap((/** @type {any} */ g, /** @type {number} */ i) => (g.visible === false ? [] : [i])) : [];
        return (this.stats ?? []).map((r, n) => ({ ...r, color: colors[places[n]] || CHART_COLORS[places[n] % CHART_COLORS.length] }));
      },
      /** Schlüssel der Editor-Einstellungen in den alten `chartEdits`. */
      get legacyEditKey() { return 'boxplot'; },
    };
  },
});
