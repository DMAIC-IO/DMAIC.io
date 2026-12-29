/**
 * D.Mike — Attribute capability: viewmodel (viewmodel/viewmodel.js)
 *
 * The figures are the derivations `analysis` and `points` of the model; the
 * getters turn them into cards, status line, messages and chart
 * configurations (present.js).
 */
import { createModule } from '../../../core/template-module.js';
import { linkable } from '../../../core/table-link/linkable.js';
import descriptor from '../module.js';
import { State } from '../domain/model.js';
import { figuresTable, bayesTable } from '../domain/tables.js';
import {
  figureCards, statusOf, unitOf, controlChartOf, cumulativeChartOf, sizeChartOf, histogramOf,
} from './present.js';
import { presentBayes, bayesChart } from './present-bayes.js';

/** @typedef {import('./present.js').FigureCard} FigureCard */

export default createModule({
  descriptor,
  Model: State,
  history: true,
  /** @type {import('../../../core/template-module.js').ViewFn<import('../domain/model.types.js').StateModel, {}>} */
  view(ctx) {
    /** Config of the posterior curve per Bayes result, built once. */
    const curves = new WeakMap();
    return {
      /** Choices of the kind of data. */
      get kindOptions() { return ['defectives', 'defects'].map((value) => ({ value, label: this.t(`kind_${value}`) })); },
      /** Choices of the data source. */
      get sourceOptions() { return ['columns', 'totals'].map((value) => ({ value, label: this.t(`source_${value}`) })); },
      /** Choices of the sample size. */
      get sizeModeOptions() { return ['column', 'constant'].map((value) => ({ value, label: this.t(`sizeMode_${value}`) })); },

      get isDefectives() { return this.model.kind === 'defectives'; },
      get isDefects() { return this.model.kind === 'defects'; },
      get isColumns() { return this.model.source === 'columns'; },
      get isTotals() { return this.model.source === 'totals'; },
      get isSizeColumn() { return this.model.sizeMode === 'column'; },
      get isSizeConstant() { return this.model.sizeMode === 'constant'; },
      /** Label of the count, for the column and for the typed total. */
      get countLabel() { return this.t(`count_${this.model.kind}`); },
      /** Label of the inspected units. */
      get unitsLabel() { return this.t('unitsInspected', { unit: this.unit }); },
      /** Label of the target. */
      get targetLabel() { return this.t(`target_${this.model.kind}`, { unit: this.unit }); },
      /** The unit the figures refer to. */
      get unit() { return unitOf(this.model, this.t); },

      /** The analysis together with its rows, `null` without one. */
      get data() {
        const a = /** @type {any} */ (this.analysis);
        return a && !a.error ? { ...a, points: Array.isArray(this.points) ? this.points : [] } : null;
      },
      /** The figures or `null`. */
      get result() { return this.data?.result ?? null; },
      /** @returns {FigureCard[]} */
      get cards() { return figureCards(this.data, this.model, this.t, ctx.i18n.getLanguage()); },

      /** Judgement with stability, `null` without a target. */
      get status() { return statusOf(this.data, this.t); },
      get statusClass() { return this.status ? `attr-cap__status--${this.status.cls}` : ''; },
      /** What is counted and how much of it. */
      get statusDetail() {
        const r = this.result;
        if (!r) return '';
        const parts = [this.model.name.trim()];
        if (r.samples !== null) parts.push(this.t('sampleCount', { count: r.samples }));
        return parts.filter(Boolean).join(' · ');
      },
      get showStatusBar() { return Boolean(this.status) || this.statusDetail !== ''; },

      /** Reason for a missing result: an invitation while nothing is chosen, else a warning. */
      get hint() { return this.data?.hint ?? ''; },
      get hintClass() { return this.data?.empty ? 'attr-cap__message--hint' : 'attr-cap__message--warn'; },
      get skippedText() {
        const count = this.data?.skipped ?? 0;
        return count > 0 ? this.t('skippedRows', { count }) : '';
      },
      get undecidedText() { return this.data?.judgement === 'undecided' ? this.t('undecidedHint') : ''; },
      get unstableText() {
        const rows = this.data?.signals ?? [];
        return this.result && rows.length > 0 ? this.t('unstableHint', { count: rows.length, rows: rows.join(', ') }) : '';
      },
      /** Why there are no charts next to the figures. */
      get noChartsText() {
        if (!this.result || this.showCharts) return '';
        return this.t(this.isTotals ? 'noChartsTotals' : 'noChartsRows');
      },

      get showCharts() { return Boolean(this.controlConfig); },
      get controlChartTitle() { return this.t(`chartControl_${this.model.kind}`); },
      get controlConfig() { return controlChartOf(this.data, this.model, this.t); },
      get cumulativeConfig() { return cumulativeChartOf(this.data, this.model, this.t); },
      get sizeConfig() { return sizeChartOf(this.data, this.model, this.t); },
      get histogramConfig() { return histogramOf(this.data, this.model, this.t); },

      /**
       * The Bayes view as texts; null while there is nothing to show.
       * @returns {import('./present-bayes.js').BayesDisplay|null}
       */
      get bayesDisplay() { return presentBayes(this.bayes, this.data?.stability, this.model, this.t, ctx.i18n.getLanguage()); },
      /** The chosen prior needs a target. */
      get bayesTargetMissing() { return this.bayes?.status === 'targetMissing'; },
      /** Config of the posterior curve; null while there is nothing to show. */
      get bayesChartConfig() {
        const b = this.bayes;
        if (b?.status !== 'ok') return null;
        // The axis carries the unit and the language.
        const key = `${ctx.i18n.getLanguage()}|${this.unit}`;
        const hit = curves.get(b);
        if (hit && hit.key === key) return hit.value;
        const value = bayesChart(b, this.model, this.t);
        curves.set(b, { key, value });
        return value;
      },
      /**
       * The results per prior for the table menu, raw values; null unless shown.
       * @returns {import('../../../core/table-export/descriptor.js').TableDescriptor|null}
       */
      bayesTableExport() { return linkable(bayesTable(this.bayes, this.t), { table: 'bayes', params: {} }); },

      /**
       * The figures for the table menu; `null` without a result.
       * @returns {import('../../../core/table-export/descriptor.js').TableDescriptor|null}
       */
      figuresTableExport() {
        return linkable(figuresTable(this.result, this.model.kind, this.t), { table: 'figures', params: {} });
      },
    };
  },
});
