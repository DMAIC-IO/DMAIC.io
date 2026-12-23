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
  bbUnavailable: 'design',
  noTaguchiArray: 'design',
  tooFewOptimalRuns: 'design',
  'source-not-found': 'design',
  splitPlotDesignType: 'design',
  splitPlotCenterPoints: 'design',
  splitPlotSmallPlots: 'design',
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
  bbUnavailable: 'missing_bbUnavailable',
  noTaguchiArray: 'missing_noTaguchiArray',
  tooFewOptimalRuns: 'missing_tooFewOptimalRuns',
  'source-not-found': 'missing_sourceNotFound',
  splitPlotDesignType: 'splitPlotReason_splitPlotDesignType',
  splitPlotCenterPoints: 'splitPlotReason_splitPlotCenterPoints',
  splitPlotSmallPlots: 'splitPlotReason_splitPlotSmallPlots',
});

/** @type {import('./state.types.js').DoePlannerViewFn} */
export const tabsView = () => ({
  /** @param {TabId} tab @returns {boolean} */
  isTab(tab) { return this.model.tab === tab; },

  /** @param {TabId} tab @returns {string} */
  tabClass(tab) { return this.isTab(tab) ? 'dmike-tab--active' : ''; },

  /** @param {TabId} tab @returns {string} value of `aria-selected` */
  tabSelected(tab) { return this.isTab(tab) ? 'true' : 'false'; },

  /** @param {TabId} tab @returns {number} roving tabindex: the bar is one Tab stop */
  tabIndex(tab) { return this.isTab(tab) ? 0 : -1; },

  /** Shows the factors and responses. @returns {void} */
  goToFactors() { this.model.tab = 'factors'; },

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
    return this.t(/** @type {Record<string, string>} */ (REASON_TEXTS)[reason] ?? 'configIncomplete');
  },

  /** The cause of the missing design lies on the factors tab. @returns {boolean} */
  get missingOnFactors() {
    return !this.valid && /** @type {Record<string, string>} */ (REASON_TABS)[this.invalidReason ?? ''] === 'factors';
  },
});
