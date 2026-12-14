/**
 * D.Mike — Pareto-Diagramm: Viewmodel.
 *
 * `computed chartData` baut aus der Zeile der Datensätze, der Aggregation und
 * dem Arbeitsblatt (`ctx.source`) die Einträge bzw. Kategorien und Gruppen
 * mit Farbe; der Getter `paretoChart` ist die Konfiguration des
 * Diagramm-Widgets, die `stats*`-Getter liefern die Texte der geordneten
 * Tabelle.
 */
import { createModule } from '../../../core/template-module.js';
import { sourceColumns, columnName } from '../../../core/source-columns.js';
import { nameList } from '../../../core/name-list.js';
import { formatNum, formatPct } from '../../../core/chart/chart-core.js';
import descriptor from '../module.js';
import { State } from '../domain/model.js';
import { buildChartData, hasData, statsRows } from '../domain/chart-data.js';

/** Chart type defaults the table swatches depend on. */
const MAX_ITEMS = 20;
const OTHER_COLOR = 'var(--color-text-tertiary)';

/**
 * Zeile der geordneten Tabelle, als Text.
 * @typedef {{ color: string, name: string, value: string, cumPct: string }} StatsRow
 */

export default createModule({
  descriptor,
  Model: State,
  history: true,
  /** @type {import('../../../core/template-module.js').ViewFn<import('../domain/model.types.js').StateModel, {}>} */
  view(ctx) {
    /** @returns {string} */
    const lang = () => ctx.i18n.getLanguage();
    /** @param {object|null|undefined} ref @returns {string} */
    const nameOf = (ref) => (ref ? columnName(ctx.source, /** @type {any} */ (ref)) || '' : '');
    return {
      computed: {
        /** Einträge bzw. Kategorien und Gruppen (mit Farbe) der gewählten Spalten; leer ohne Daten. */
        chartData() {
          return buildChartData(this.model.datasets[0], sourceColumns(ctx.source), this.model.aggregation);
        },
      },
      get hasData() { return hasData(this.chartData); },
      /** Whether there is a bar to draw; negative categories have none. */
      get hasBars() { return this.hasData && this.paretoChart.items?.length !== 0; },
      /** Ob die Auswahl „Aggregation“ wirkt (nur mit Wertespalte). */
      get showAggregation() { return !!this.activeParams?.includes('aggregation'); },
      /** Whether a chosen group column has no effect because the bars cannot be stacked. */
      get notStacked() { return !!this.model.datasets[0]?.g && this.chartData.items.length > 0; },
      /** Names the categories without a bar because of a negative value. */
      get errorText() {
        const names = this.omitted ?? [];
        return names.length > 0 ? this.t('errNegative', { names: nameList(names) }) : '';
      },
      /** Whether the bars show means of the value column. */
      get isMean() { return !!this.model.datasets[0]?.y && this.model.aggregation === 'mean'; },
      /** Optionen der Auswahl „Aggregation“. */
      get aggregationOptions() {
        const cur = this.model.aggregation;
        return [
          { value: 'sum', label: this.t('aggSum'), selected: cur === 'sum' },
          { value: 'mean', label: this.t('aggMean'), selected: cur === 'mean' },
        ];
      },
      /**
       * Konfiguration des Diagramms: Daten, Achsentitel aus den Spaltennamen,
       * übersetzte Texte und die Vorgaben des Moduls, die von denen des Typs
       * abweichen (Titel aus, Sammelposten an, Legende nur gestapelt).
       * Der Titel erscheint erst, wenn die Einstellungen `showTitle` setzen.
       */
      get paretoChart() {
        const row = this.model.datasets[0];
        const { items, categories, groups } = this.chartData;
        let yLabel = this.t('axisCount');
        if (row?.y) {
          const agg = this.isMean ? this.t('axisMeanOf') : this.t('axisSumOf');
          yLabel = `${agg} ${nameOf(row.y)}`;
        }
        const data = groups.length > 0
          ? {
            categories: [...categories],
            groups: groups.map((g) => ({ ...(g.key ? { key: g.key } : {}), name: g.name, values: [...g.values], color: g.color })),
          }
          : { items: items.map((it) => ({ name: it.name, value: it.value ?? 0, color: it.color })).filter((it) => it.value >= 0) };
        return {
          title: '',
          showTitle: false,
          ...data,
          xLabel: nameOf(row?.x),
          yLabel,
          rightYLabel: this.t('cumLabel'),
          otherLabel: this.isMean ? this.t('otherLabelMean') : this.t('otherLabel'),
          otherCountTemplate: this.t('otherCountTemplate'),
          otherBucket: true,
          showLegend: groups.length > 0,
        };
      },
      /** Kopf der Wertespalte: Häufigkeit ohne Wertespalte, sonst Summe bzw. Mittelwert. */
      get statsValueHeader() {
        if (!this.model.datasets[0]?.y) return this.t('statCount');
        return this.isMean ? this.t('statMean') : this.t('statSum');
      },
      /**
       * @returns {StatsRow[]} Zeile je Kategorie, absteigend, mit der Farbe ihres Balkens (leer, wenn kein Balken
       * eine eigene Farbe hat), Wert und kumuliertem Anteil als Text.
       */
      get statsRows() {
        if (!this.hasData) return [];
        const l = lang();
        const { rows } = statsRows(this.chartData);
        const max = this.model.chart?.maxItems ?? MAX_ITEMS;
        const bucket = this.model.chart?.otherBucket ?? true;
        const bars = rows.filter((r) => (r.value ?? 0) >= 0).length;
        const own = bars <= max ? bars : bucket ? max - 1 : max;
        return rows.map((r, i) => ({
          color: i < own || !r.color ? r.color : bucket && i < bars ? OTHER_COLOR : '',
          name: r.name,
          value: r.value === null ? '–' : formatNum(r.value, null, l),
          cumPct: formatPct(r.cumPct / 100, 1, l),
        }));
      },
      /** Name of the total row: the total of means is their sum, not a mean. */
      get statsTotalLabel() { return this.isMean ? this.t('statTotalMean') : this.t('statTotal'); },
      /** Summe aller Werte, als Text. */
      get statsTotal() { return formatNum(statsRows(this.chartData).grandTotal, null, lang()); },
      /** Kumulierter Anteil der Summe (100 %, ohne Summe 0 %), als Text. */
      get statsTotalPct() { return formatPct(statsRows(this.chartData).grandTotal > 0 ? 1 : 0, 1, lang()); },
      /**
       * Export descriptor of the stats table: categories in descending order
       * plus the total row, raw values; the cumulative share stays on the
       * 0–100 scale the "%" header names. Null without data.
       * @returns {import('../../../core/table-export/descriptor.js').TableDescriptor|null}
       */
      statsTableExport() {
        if (!this.hasData) return null;
        const finite = (v) => (Number.isFinite(v) ? v : null);
        const { rows, grandTotal } = statsRows(this.chartData);
        /** @type {import('../../../core/table-export/descriptor.js').TableCell[][]} */
        const out = rows.map((r) => [String(r.name), finite(r.value), finite(r.cumPct)]);
        out.push([this.statsTotalLabel, finite(grandTotal), grandTotal > 0 ? 100 : 0]);
        return {
          title: this.t('statsTitle'),
          columns: [
            { label: this.t('statCategory'), type: 'text' },
            { label: this.statsValueHeader, type: 'numeric' },
            { label: this.t('statCumPct'), type: 'numeric' },
          ],
          rows: out,
        };
      },
      /** Schlüssel der Editor-Einstellungen in den alten `chartEdits`. */
      get legacyEditKey() { return 'pareto'; },
      /**
       * Farbfeld einer Tabellenzeile.
       * @param {{ color: string }} r
       * @returns {string}
       */
      swatchStyle(r) { return `background:${r.color}`; },
      /**
       * Name einer Tabellenzeile, mit Abstand zum Farbfeld.
       * @param {{ name: string }} r
       * @returns {string}
       */
      rowLabel(r) { return ` ${r.name}`; },
    };
  },
});
