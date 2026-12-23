/**
 * D.Mike — Tile of the attribute capability
 *
 * Rate and process Z with their intervals, the judgement if a target is set,
 * always the stability, and optionally the control chart. The figures are the
 * derivations of the model; cards and chart come from the module's display
 * functions.
 */
import { createTile } from '../../../core/template-tile.js';
import descriptor from '../module.js';
import { State } from '../domain/model.js';
import { figureCards, statusOf, controlChartOf } from '../viewmodel/present.js';
import { Settings } from './settings.js';

/** The figures a tile has room for. */
const SHOWN = ['rate', 'z'];

export default createTile({
  descriptor,
  Model: State,
  Settings,
  size: { defaultW: 3, defaultH: 10, minW: 2, minH: 6 },
  refreshOn: ['state:saved', 'resize', 'worksheet:dataChanged'],

  /** @type {import('./settings.types.js').AttributeCapabilityTileViewFn} */
  view(ctx) {
    /** @param {any} scope @returns {any} the analysis with its rows, or null */
    const dataOf = (scope) => {
      const a = scope.analysis;
      return a && !a.error ? { ...a, points: Array.isArray(scope.points) ? scope.points : [] } : null;
    };
    return {
      /** Reason for missing figures, else null. */
      get empty() {
        const data = dataOf(this);
        return data?.result ? null : data?.hint ?? this.t('needCount');
      },
      get metrics() {
        return figureCards(dataOf(this), this.model, this.t, ctx.i18n.getLanguage())
          .filter((card) => SHOWN.includes(card.key));
      },
      /** Judgement with stability; without a target the stability alone. */
      get status() {
        const data = dataOf(this);
        if (!data?.result) return null;
        const judged = statusOf(data, this.t);
        return judged
          ? { text: judged.text, modifier: `dashboard-attr-cap__status--${judged.cls}` }
          : { text: this.t(`stability_${data.stability}`), modifier: data.stability === 'unstable' ? 'dashboard-attr-cap__status--warn' : '' };
      },
      /** Number of skipped rows as text, empty without any. */
      get skipped() {
        const count = dataOf(this)?.skipped ?? 0;
        return count > 0 ? this.t('skippedShort', { count }) : '';
      },
      /** The control chart; null without rows or when hidden. */
      get chart() {
        if (!this.settings.showChart) return null;
        const chart = controlChartOf(dataOf(this), this.model, this.t);
        return chart && { ...chart, showXLabel: false, showYLabel: false, showXTicks: false, showYTicks: false };
      },
    };
  },
});
