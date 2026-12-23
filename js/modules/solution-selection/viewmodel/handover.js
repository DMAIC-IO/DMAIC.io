/**
 * D.Mike — Solution selection: decision and hand-over (view part).
 *
 * The team may choose any solution; a hint asks for the reason when it is
 * excluded or does not lead. The hand-over adds one task to the first task
 * list of the project, or to a new one, and opens it.
 */
import { asyncTask, rejectedText } from '../../../core/async-task.js';
import { userError } from '../../../core/user-error.js';
import { readOnlyReason } from '../../../core/write-guard.js';
import { handoverStack } from '../domain/handover.js';

const TODO = 'todo';

/** Runs of the module. */
export const handoverTasks = {
  handOverDecision: asyncTask({
    /** @returns {string|null} why the decision cannot be handed over */
    blocked() {
      return readOnlyReason(this.model) ?? (this.model.decision.alternativeId === null ? this.t('handoverNeedsDecision') : null);
    },
    /** @returns {Promise<{ instanceId: string }>} the task list with the new task */
    async run() {
      const { instances } = this._ui.services;
      const failText = this.t('handoverFailed');
      const todoId = instances.list({ modules: [TODO] })[0]?.instanceId ?? null;
      const text = this.t('taskText', { name: this.alternativeText(this.model.decision.alternativeId) });
      let res;
      let cause;
      try {
        res = await instances.interact(handoverStack({ todoId, text }));
      } catch (err) {
        cause = err;
      }
      const instanceId = res?.ok === true ? todoId ?? res.results[0]?.result?.instanceId : null;
      if (!instanceId) {
        console.warn('[solution-selection] handOverDecision failed', cause ?? res);
        throw userError(failText, { cause: cause ?? res });
      }
      return { instanceId };
    },
  }),
};

/** @type {import('./state.types.js').SolutionSelectionViewFn} */
export const handoverView = (ctx) => ({
  get isUndecided() { return this.model.decision.alternativeId === null; },
  /** @param {string} alternativeId @returns {boolean} */
  isDecided(alternativeId) { return this.model.decision.alternativeId === alternativeId; },
  /** Asks for a reason when the choice is excluded or does not lead; else empty. @returns {string} */
  get decisionHint() {
    const id = this.model.decision.alternativeId;
    if (id === null) return '';
    if (this.entryOf(id)?.state === 'excluded') return this.t('decisionExcluded');
    const { leaderIds } = this.result;
    return leaderIds.length > 0 && !leaderIds.includes(id) ? this.t('decisionNotLeading') : '';
  },
  /** @param {Event} event the decision select changed */
  decisionChanged(event) {
    const alternativeId = /** @type {HTMLSelectElement} */ (event.target).value;
    if (alternativeId === '') this.model.clearDecision({});
    else this.model.decide({ alternativeId });
  },
  /** Why the decision cannot be handed over, else `null`. @returns {string|null} */
  get handoverBlocked() { return this._asyncTaskHost.blockedReason('handOverDecision'); },
  get isHandoverLocked() { return this.handoverBlocked !== null || this._asyncTasks.handOverDecision.running; },
  /** Hand the decision over and open the task list. @returns {Promise<void>} */
  async handOver() {
    const out = await this._asyncTaskHost.start('handOverDecision', {});
    if (out.status === 'rejected') ctx.notify(rejectedText(ctx.i18n, out), 'error');
    if (out.status === 'done') ctx.eventBus.emit('module:activated', out.value);
  },
});
