/**
 * D.Mike — Einzelwertdiagramm: Viewmodel.
 *
 * `computed groups` baut aus Datensätzen und Arbeitsblatt (`ctx.source`) die
 * Punktgruppen; die Kennzahlen kommen aus der Ableitung `stats` des Models.
 * Der Getter `ivp` ist die Konfiguration des Diagramm-Widgets.
 */
import { createModule } from '../../../core/template-module.js';
import { CHART_COLORS } from '../../../core/chart/chart-colors.js';
import { sourceColumns } from '../../../core/source-columns.js';
import { buildGroups, drawn } from '../../../core/value-groups.js';
import { nameList } from '../../../core/name-list.js';
import { storedRow } from '../../../core/chart-edits.js';
import descriptor from '../module.js';
import { State } from '../domain/model.js';

export default createModule({
  descriptor,
  Model: State,
  history: true,
  /** @type {import('../../../core/template-module.js').ViewFn<import('../domain/model.types.js').StateModel, {}>} */
  view(ctx) {
    return {
      computed: {
        /** Punktgruppen in Reihenfolge der Datensätze, Reihen ohne Werte mit `visible: false`. */
        groups() {
          return buildGroups(this.model.datasets, sourceColumns(ctx.source)).groups;
        },
      },
      /** Die gezeichneten Gruppen; leer auch bei einer Ausnahme im Gruppenbau. */
      get clouds() { return Array.isArray(this.groups) ? drawn(this.groups) : []; },
      get hasSeries() { return this.clouds.length > 0; },
      /** Names the series without usable values, whether or not others are drawn. */
      get errorText() {
        const names = this.omitted ?? [];
        return names.length > 0 ? this.t('errTooFew', { names: nameList(names) }) : '';
      },
      /** Konfiguration des Diagramms: Titel und y-Achse aus den Texten, Legende ab zwei Gruppen. */
      get ivp() {
        if (!this.hasSeries) return null;
        const intervals = (this.stats ?? []).values();
        return {
          title: this.t('chartTitle'),
          xLabel: '',
          yLabel: this.t('yLabel'),
          showLegend: this.clouds.length > 1,
          showXTicks: false,
          groups: this.groups.map((/** @type {any} */ g) => {
            // The derivation `stats` has one entry per drawn group, in the same order.
            const ci = g.visible === false ? undefined : intervals.next().value?.ci?.mean;
            return { ...g, ...(Array.isArray(ci) && ci.every(Number.isFinite) && { meanCI: [...ci] }) };
          }),
        };
      },
      /** Zeilen der Kennzahlentabelle: die Ableitung `stats` mit der Punktfarbe der Gruppe. */
      get statsRows() {
        const edits = this.model.chart;
        const places = this.hasSeries ? this.groups.flatMap((/** @type {any} */ g, /** @type {number} */ i) => (g.visible === false ? [] : [i])) : [];
        // Colour of the series: its stored row (by key, else name), else the position list of older projects, else the palette.
        const colorAt = (/** @type {number} */ i) => storedRow(edits, this.groups[i])?.color || edits?.pointColors?.[i] || CHART_COLORS[i % CHART_COLORS.length];
        return (this.stats ?? []).map((r, n) => ({ ...r, color: colorAt(places[n]) }));
      },
      /** Schlüssel der Editor-Einstellungen in den alten `chartEdits`. */
      get legacyEditKey() { return 'individual-value-plot'; },
    };
  },
});
