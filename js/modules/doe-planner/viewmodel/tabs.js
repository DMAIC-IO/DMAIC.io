/**
 * D.Mike — DoE Planner: view part "tabs" (viewmodel/tabs.js)
 *
 * The tab bar (factors and responses, design, runs; view field `tab`) and
 * the reason why there is no current design. The tabs "design" and "runs"
 * show that reason in place of their result, with a button to the factors
 * when the cause lies there.
 */
import { letter } from '../domain/design.js';

/** @typedef {'factors'|'design'|'runs'} TabId */

/** Where each reason of an invalid plan (`invalidReason`) is fixed. */
export const REASON_TABS = Object.freeze({
  tooFewFactors: 'factors',
  duplicateFactorNames: 'factors',
  incompleteFactor: 'factors',
  noResponse: 'factors',
  unnamedResponse: 'factors',
  allFactorsHard: 'factors',
  noDesignType: 'design',
  twoLevelOnly: 'design',
  noResolution: 'design',
  noPBDesign: 'design',
  pbUnavailable: 'design',
  ccdTooFewContinuous: 'design',
  bbUnavailable: 'design',
  noTaguchiArray: 'design',
  tooFewOptimalRuns: 'design',
  'source-not-found': 'design',
  splitPlotDesignType: 'design',
  splitPlotSmallPlots: 'design',
  splitPlotSource: 'design',
  wholePlotsTooFew: 'design',
  wholePlotsTooMany: 'design',
  blocksNeedReplicates: 'design',
  blocksSource: 'design',
  blocksTwoLevelOnly: 'design',
  blocksHardFactors: 'design',
  blocksNotPossible: 'design',
  blocksContinuousOnly: 'design',
  blocksNoOrthogonal: 'design',
  blocksNeedAlpha: 'design',
  alphaNeedsBlocks: 'design',
});

/** Text key per reason; an incomplete factor has its own texts. */
const REASON_TEXTS = Object.freeze({
  tooFewFactors: 'missing_tooFewFactors',
  duplicateFactorNames: 'duplicateFactorError',
  noResponse: 'missing_noResponse',
  unnamedResponse: 'missing_unnamedResponse',
  allFactorsHard: 'splitPlotReason_allFactorsHard',
  noDesignType: 'missing_noDesignType',
  twoLevelOnly: 'tipTwoLevelOnly',
  noResolution: 'missing_noResolution',
  noPBDesign: 'missing_noPBDesign',
  pbUnavailable: 'missing_pbUnavailable',
  ccdTooFewContinuous: 'missing_ccdTooFewContinuous',
  bbUnavailable: 'missing_bbUnavailable',
  noTaguchiArray: 'missing_noTaguchiArray',
  tooFewOptimalRuns: 'missing_tooFewOptimalRuns',
  'source-not-found': 'missing_sourceNotFound',
  splitPlotDesignType: 'splitPlotReason_splitPlotDesignType',
  splitPlotSmallPlots: 'splitPlotReason_splitPlotSmallPlots',
  splitPlotSource: 'splitPlotReason_splitPlotSource',
  wholePlotsTooFew: 'splitPlotReason_wholePlotsTooFew',
  wholePlotsTooMany: 'splitPlotReason_wholePlotsTooMany',
  blocksNeedReplicates: 'blockReason_blocksNeedReplicates',
  blocksSource: 'blockReason_blocksSource',
  blocksTwoLevelOnly: 'blockReason_blocksTwoLevelOnly',
  blocksHardFactors: 'blockReason_blocksHardFactors',
  blocksNotPossible: 'blockReason_blocksNotPossible',
  blocksContinuousOnly: 'blockReason_blocksContinuousOnly',
  blocksNoOrthogonal: 'blockReason_blocksNoOrthogonal',
  blocksNeedAlpha: 'blockReason_blocksNeedAlpha',
  alphaNeedsBlocks: 'blockReason_alphaNeedsBlocks',
});

/** @type {import('./state.types.js').DoePlannerViewFn} */
export const tabsView = () => ({
  /** @param {TabId} tab @returns {boolean} */
  isTab(tab) { return this.model.tab === tab; },

  /** @param {TabId} tab @returns {string} */
  tabClass(tab) { return this.isTab(tab) ? 'dmike-tab--active' : ''; },

  /** Shows the factors and responses: through the tab bar (`x-set="model.tab"`), as a click on the tab; the focus goes along. @returns {void} */
  goToFactors() {
    const tab = /** @type {HTMLElement|null} */ (this.$root.querySelector('[role="tab"][data-tab="factors"]'));
    tab?.click();
    tab?.focus();
  },

  /** What the plan still needs, as a sentence; '' while it is valid. @returns {string} */
  get missingText() {
    const reason = this.invalidReason;
    if (this.valid || !reason) return '';
    if (reason === 'incompleteFactor') {
      const factors = this.model.factors;
      const unnamed = factors.findIndex((f) => f.name.trim() === '');
      if (unnamed !== -1) return this.t('missing_factorName', { factor: letter(unnamed) });
      const open = factors.findIndex((f) => f.levels.length < 2 || f.levels[0] === '' || f.levels[f.levels.length - 1] === '');
      return this.t('missing_factorLevels', { factor: letter(open) });
    }
    return this.t(/** @type {Record<string, string>} */ (REASON_TEXTS)[reason] ?? 'configIncomplete', { ...this.blockReasonParams, ...this.settingsParams });
  },

  /**
   * What stands in place of a current design: what the plan still needs, why
   * the design could not be made, or that it is being made; '' beside a design.
   * @returns {string}
   */
  get placeholderText() {
    return this.missingText || this._asyncTasks.generate.error || (this.model.design ? '' : this.t('configReady'));
  },

  /** The cause of the missing design lies on the factors tab. @returns {boolean} */
  get missingOnFactors() {
    return !this.valid && /** @type {Record<string, string>} */ (REASON_TABS)[this.invalidReason ?? ''] === 'factors';
  },
});
