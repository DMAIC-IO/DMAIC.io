/**
 * D.Mike — Risk register tile
 *
 * The key figures of the open risks, on request the 3×3 matrix, and the most
 * urgent open risks, show-stoppers first. All from the derived `assessment`.
 * One tile per instance. Form: createTile (core/template-tile.js); settings in
 * settings.js, markup in resources/tile.html.
 */
import { createTile } from '../../../core/template-tile.js';
import descriptor from '../module.js';
import { State } from '../domain/model.js';
import { urgentRisks } from '../domain/assessment.js';
import { Settings } from './settings.js';

/** The key figures with the i18n key of their label. */
const FIGURES = /** @type {const} */ ([['open', 'kpiOpen'], ['high', 'kpiHigh'], ['showStopper', 'kpiShowStopper'], ['unrated', 'kpiUnrated']]);

export default createTile({
  descriptor,
  Model: State,
  Settings,
  size: { defaultW: 3, defaultH: 11, minW: 2, minH: 6 },

  /** @type {import('./settings.types.js').RiskRegisterTileViewFn} */
  view() {
    return {
      /** No risks yet. */
      get empty() { return this.model.risks.length === 0; },
      get showsMatrix() { return this.settings.showMatrix; },
      /** The numbers of the open risks. */
      get figures() {
        return FIGURES.map(([key, label]) => ({ key, label: this.t(label), value: this.assessment[key], helpKey: `modules.risk-register.types.Assessment.${key}` }));
      },
      /** The nine cells, probability from high to low, impact from low to high. */
      get cells() {
        return this.assessment.cells.map((c) => ({
          key: `${c.probability}-${c.impact}`,
          level: c.level,
          count: c.count,
          label: this.t('cellLabel', { probability: this.t(`rating_${c.probability}`), impact: this.t(`rating_${c.impact}`), level: this.t(`level_${c.level}`), n: c.count }),
        }));
      },
      /** The most urgent open risks with their level. */
      get urgent() {
        return urgentRisks(this.model.risks, this.settings.topN).map(({ id, index, level }) => ({
          id, level, name: this.model.risks[index].name.trim() || this.t('unnamedRisk', { n: index + 1 }), levelText: this.t(`level_${level}`),
        }));
      },
      get hasUrgent() { return this.urgent.length > 0; },
    };
  },
});
