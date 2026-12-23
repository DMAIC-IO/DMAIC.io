/**
 * D.Mike — Survey builder: view part "stakeholders" (viewmodel/stakeholders.js)
 *
 * „Aus Stakeholder-Analyse“ in the recipients tab: a dialog offers the
 * people of the stakeholder analyses, read through `ctx.instances`;
 * confirmed, one command appends the chosen ones in one history step. They
 * are a copy: later changes in the analysis change nothing here.
 */
import { commandErrorText } from '../../../core/command-directives.js';
import { readOnlyReason } from '../../../core/write-guard.js';
import { stakeholderOptions, preselected, asRecipients } from '../domain/stakeholders.js';

const ANALYSIS = 'stakeholder-analysis';

/** Text key per category of the stakeholder analysis. @type {Record<string, string>} */
const CATEGORY_LABELS = {
  intern: 'stakeholderCategory.intern',
  extern: 'stakeholderCategory.extern',
  kunde: 'stakeholderCategory.customer',
  lieferant: 'stakeholderCategory.supplier',
  behoerde: 'stakeholderCategory.authority',
};

/** @typedef {import('../domain/stakeholders.js').StakeholderOption} StakeholderOption */

/** @type {import('./state.types.js').SurveyBuilderViewFn} */
export const stakeholdersView = (ctx) => {
  /** @type {(() => void)|null} */
  let onModules = null;
  /** The dialog is being prepared or open. */
  let busy = false;

  /** @returns {any[]} the stakeholder analyses of the project */
  const analyses = () => ctx.instances.list({ modules: [ANALYSIS] });

  return {
    init() {
      onModules = () => { this.state.hasStakeholders = analyses().length > 0; };
      onModules();
      ctx.eventBus.on('module:added', onModules);
      ctx.eventBus.on('module:removed', onModules);
    },
    destroy() {
      if (!onModules) return;
      ctx.eventBus.off('module:added', onModules);
      ctx.eventBus.off('module:removed', onModules);
      onModules = null;
    },

    /** Why no stakeholders can be taken over, else `null`. @returns {string|null} */
    get stakeholdersBlocked() {
      return readOnlyReason(this.model) ?? (this.state.hasStakeholders ? null : this.t('stakeholdersNoSource'));
    },

    /** Group and note as they arrive in the list. @param {StakeholderOption} o @returns {string} */
    stakeholderDetail(o) { return [o.group, o.note, o.source].filter(Boolean).join(' · '); },

    /**
     * Read the analyses and offer their people; one dialog at a time.
     * @returns {Promise<void>}
     */
    async openStakeholderImport() {
      if (busy) return;
      busy = true;
      const opener = document.activeElement;
      try {
        /** @type {StakeholderOption[]} */
        let options;
        try {
          const sources = await Promise.all(analyses().map(async (info, i) => ({
            instanceId: info.instanceId,
            label: info.title || this.t('stakeholderAnalysisNumber', { n: i + 1 }),
            // A bulk field: read() delivers it only when it is named.
            stakeholders: (await ctx.instances.read(info.instanceId, { fields: ['stakeholders'] })).stakeholders,
          })));
          options = stakeholderOptions(sources, this.model.recipients.map((r) => r.name),
            (c) => (Object.hasOwn(CATEGORY_LABELS, c) ? this.t(CATEGORY_LABELS[c]) : null));
        } catch (err) {
          console.warn('[survey-builder] reading the stakeholder analysis failed', err);
          ctx.notify(this.t('stakeholdersFailed'), 'error');
          return;
        }
        if (options.length === 0) {
          ctx.notify(this.t('stakeholdersNone'), 'info');
          return;
        }
        this.state.stakeholders = options;
        this.state.pickedStakeholders = preselected(options);
        // The dialog borrows the form only after its rows are rendered.
        await this.$nextTick();
        await ctx.dialog.form({
          title: this.t('stakeholdersTitle'),
          content: this.$refs.stakeholderForm,
          confirmLabel: this.t('stakeholdersConfirm'),
          onConfirm: () => this.applyStakeholders(),
        });
        if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
      } finally {
        busy = false;
      }
    },

    /** Append the chosen people; a refusal is shown. @returns {boolean} close the dialog */
    applyStakeholders() {
      const recipients = asRecipients(this.state.stakeholders, this.state.pickedStakeholders);
      if (recipients.length === 0) return true;
      try {
        ctx.notify(this.t('stakeholdersImported', { n: this.model.importRecipients({ recipients }) }), 'success');
        return true;
      } catch (err) {
        ctx.notify(commandErrorText(this._ui, err), 'error');
        return false;
      }
    },
  };
};
