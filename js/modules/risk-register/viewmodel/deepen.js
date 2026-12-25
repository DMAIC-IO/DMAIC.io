/**
 * D.Mike — Risk register: closer look in FMEA or stakeholder analysis (view part).
 *
 * The button at a serious risk opens its entry in the other module and adds it
 * first if it is missing (domain/deepen.js).
 */
import { asyncTask, rejectedText } from '../../../core/async-task.js';
import { text } from '../../../core/model.js';
import { userError } from '../../../core/user-error.js';
import { requireKnownId } from '../../../core/validate.js';
import { readOnlyReason } from '../../../core/write-guard.js';
import { TARGETS, deepenStack, existingEntry } from '../domain/deepen.js';
import { markStep } from '../domain/handover.js';
import { plain, readEntries, send } from './targets.js';

/** Runs of the module. */
export const deepenTasks = {
  deepenRisk: asyncTask({
    params: { riskId: text() },
    /** @returns {string|null} why nothing can be handed over */
    blocked() { return readOnlyReason(this.model); },
    /**
     * Everything the run needs is read before the first `await`: the stack may
     * switch the view and tear this viewmodel down.
     * @param {{ riskId: string }} args
     * @returns {Promise<{ instanceId: string, entryId: string, created: boolean }>} the entry and whether it is new
     */
    async run({ riskId }) {
      const { services, instanceId: registerId } = this._ui;
      const { instances } = services;
      const { risks, handovers } = plain({ risks: this.model.risks, handovers: this.model.handovers });
      requireKnownId('riskId', riskId, risks.map((/** @type {{ id: string }} */ r) => r.id));
      const target = this.resultOf(riskId)?.deepen;
      if (!target) throw userError(this.t('deepenNotNeeded'));
      const risk = risks.find((/** @type {{ id: string }} */ r) => r.id === riskId);
      const riskName = risk.name.trim();
      if (riskName === '') throw userError(this.t('deepenNeedsName'));
      const name = target === 'fmea' ? riskName : this.t('stakeholderName', { risk: riskName });
      const texts = { failed: this.t('deepenFailed'), notSaved: this.t('deepenNotSaved') };

      const lists = await readEntries(instances, target, TARGETS[/** @type {import('../domain/deepen.js').Target} */ (target)].field, 'deepenRisk', texts);
      const found = existingEntry({ riskId, target, name, risks, handovers, lists });
      if (found) {
        const { mark, ...entry } = found;
        if (mark) await send(instances, [markStep(registerId, { riskId, target, ...entry, text: name })], 'deepenRisk', texts);
        return { ...entry, created: false };
      }
      const instanceId = lists[0]?.instanceId ?? null;
      const results = await send(instances, deepenStack({ risk, target, name, instanceId, registerId }), 'deepenRisk', texts);
      /** @param {string} id @returns {any} */
      const resultOf = (id) => results.find((r) => r.id === id)?.result;
      return { instanceId: instanceId ?? resultOf('module')?.instanceId, entryId: resultOf('entry')?.value, created: true };
    },
  }),
};

/** @type {import('./state.types.js').RiskRegisterViewFn} */
export const deepenView = (ctx) => ({
  /** Read by id: the loop entry may be older than the model. @param {string} id @returns {boolean} the risk has no name */
  isUnnamed(id) { return !this.model.risks.find((/** @type {{ id: string }} */ r) => r.id === id)?.name.trim(); },
  /** Why the closer look is locked, else `null`. @param {string} id @returns {string|null} */
  deepenBlocked(id) { return this._asyncTaskHost.blockedReason('deepenRisk') ?? (this.isUnnamed(id) ? this.t('deepenNeedsName') : null); },
  /** @param {string} id @returns {boolean} */
  isDeepenLocked(id) { return this.deepenBlocked(id) !== null || this._asyncTasks.deepenRisk.running; },
  /** What the button does, or why it is locked. @param {string} id @returns {string} */
  deepenTitle(id) { return this.deepenBlocked(id) ?? this.t('deepenTitle'); },
  /** Open the entry of a risk in the other module, added first if missing. @param {string} riskId @returns {Promise<void>} */
  async deepen(riskId) {
    const { t } = this;
    const out = await this._asyncTaskHost.start('deepenRisk', { riskId });
    if (out.status === 'rejected') ctx.notify(rejectedText(ctx.i18n, out), 'error');
    if (out.status !== 'done') return;
    ctx.notify(t(out.value.created ? 'deepenCreated' : 'deepenFound'), out.value.created ? 'success' : 'info');
    ctx.eventBus.emit('module:activated', { instanceId: out.value.instanceId });
  },
});
