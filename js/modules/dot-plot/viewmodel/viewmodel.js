/**
 * D.Mike — Dot plot: viewmodel.
 *
 * `computed groups` builds the groups from datasets and worksheet
 * (`ctx.source`); the statistics come from the derivation `stats` of the model.
 * The getter `dotPlot` is the configuration of the chart widget.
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
        /** Groups in the order of the datasets, rows without values with `visible: false`. */
        groups() {
          return buildGroups(this.model.datasets, sourceColumns(ctx.source)).groups;
        },
      },
      get hasSeries() { return Array.isArray(this.groups) && drawn(this.groups).length > 0; },
      /** Names the rows without usable values, whether or not others are drawn. */
      get errorText() {
        const names = this.omitted ?? [];
        return names.length > 0 ? this.t('errTooFew', { names: nameList(names) }) : '';
      },
      /** Configuration of the chart; the names stand at the rows, so no legend. */
      get dotPlot() {
        if (!this.hasSeries) return null;
        return {
          title: this.t('chartTitle'),
          xLabel: this.t('xLabel'),
          yLabel: '',
          showLegend: false,
          groups: this.groups,
        };
      },
      /** Rows of the statistics table: the derivation `stats` with the dot colour of the group. */
      get statsRows() {
        if (!this.hasSeries) return [];
        const places = this.groups.flatMap((/** @type {any} */ g, /** @type {number} */ i) => (g.visible === false ? [] : [i]));
        return (this.stats ?? []).map((r, n) => {
          const i = places[n];
          return { ...r, color: storedRow(this.model.chart, this.groups[i])?.color || CHART_COLORS[i % CHART_COLORS.length] };
        });
      },
    };
  },
});
