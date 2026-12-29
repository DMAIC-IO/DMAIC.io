/**
 * D.Mike — Benefit tracking tile
 *
 * Planned, realised and achieved amount of the hard benefits, on request of
 * the soft ones in a column of their own, the payback once there are costs, and
 * what the totals miss. One tile
 * per instance. Form: createTile (core/template-tile.js); settings in
 * settings.js, markup in resources/tile.html.
 */
import { createTile } from '../../../core/template-tile.js';
import { formatCurrency, formatNumber, formatPercent } from '../../../core/number-format.js';
import descriptor from '../module.js';
import { State } from '../domain/model.js';
import { YEAR } from '../domain/monthly.js';
import { Settings } from './settings.js';

/** Shown where a value does not exist. */
const NONE = '–';

/** @typedef {import('../domain/summary.js').Totals} Totals */

export default createTile({
  descriptor,
  Model: State,
  Settings,
  size: { defaultW: 3, defaultH: 8, minW: 2, minH: 5 },

  /** @type {import('./settings.types.js').BenefitTrackingTileViewFn} */
  view(ctx) {
    const lang = ctx.i18n.getLanguage();
    /** The totals of one kind as text. @param {Totals} s @param {string} currency */
    const texts = (s, currency) => {
      /** @param {number|null} v @returns {string} */
      const money = (v) => (v === null ? NONE : formatCurrency(v, currency, lang));
      return { planned: money(s.planned), realized: money(s.realized), share: s.share === null ? NONE : formatPercent(s.share, lang, 1) };
    };
    return {
      /** No lines yet. */
      get empty() { return this.model.benefits.length === 0; },
      get showsSoft() { return this.settings.showSoft; },
      get hard() { return texts(this.summary.hard, this.model.currency); },
      get soft() { return texts(this.summary.soft, this.model.currency); },
      /** Months until the costs are recovered, planned and actual; empty without costs. */
      get paybackLine() {
        if (this.model.costs.length === 0) return '';
        const { planned, realized } = this.payback;
        /** @param {number|null} v @returns {string} */
        const months = (v) => (v === null ? NONE : formatNumber(v, lang, { decimals: 1 }));
        return this.t('tilePayback', { planned: months(planned.months), actual: months(realized.months) });
      },
      /** What the shown totals miss, one sentence per reason. */
      get notes() {
        const { hard, soft } = this.summary;
        const shown = this.showsSoft ? [hard, soft] : [hard];
        const incomplete = shown.reduce((n, s) => n + s.incomplete, 0);
        const unvalued = shown.reduce((n, s) => n + s.unvalued, 0);
        const kinds = this.showsSoft ? ['hard', 'soft'] : ['hard'];
        const projected = this.monthly.filter((m) => m.months < YEAR
          && this.model.benefits.some((b) => b.id === m.id && kinds.includes(b.kind))).length;
        return [
          ...(incomplete > 0 ? [{ key: 'incomplete', text: this.t('tileIncomplete', { n: incomplete }) }] : []),
          ...(unvalued > 0 ? [{ key: 'unvalued', text: this.t('tileUnvalued', { n: unvalued }) }] : []),
          ...(projected > 0 ? [{ key: 'projected', text: this.t('tileProjected', { n: projected }) }] : []),
        ];
      },
    };
  },
});
