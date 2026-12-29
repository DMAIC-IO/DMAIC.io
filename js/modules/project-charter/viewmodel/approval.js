/**
 * D.Mike — Project charter: view part "suitability and sign-off" (viewmodel/approval.js)
 */
import { suitabilityVerdict } from '../domain/suitability.js';

/** @type {import('./state.types.js').ProjectCharterViewFn} */
export const approvalView = () => ({
  /** Class of the verdict line. @returns {string} */
  verdictClass() { return `pc__suitability-verdict--${suitabilityVerdict(this.model.suitability)}`; },

  /** Translated verdict of the suitability questions. @returns {string} */
  verdictText() { return this.t(`suitability.${suitabilityVerdict(this.model.suitability)}`); },

  /** Add a sign-off line and focus its role. */
  addApprovalAndFocus() {
    const id = this.model.addApproval({});
    this.$nextTick(() => {
      /** @type {HTMLInputElement|null} */
      const input = this.$root.querySelector(`.pc__approval-row[data-id="${id}"] [data-field="role"]`);
      input?.focus();
    });
  },
});
