/**
 * D.Mike — Brainwriting: hand-over of the selected ideas (view part).
 *
 * Copies them into the first solution selection or morphological box of the
 * project, or into a new one, and opens it. One stack, so either everything is
 * written or nothing.
 */
import { asyncTask, rejectedText } from '../../../core/async-task.js';
import { userError } from '../../../core/user-error.js';
import { readOnlyReason } from '../../../core/write-guard.js';
import { handoverPlan, selectedIdeas } from '../domain/handover.js';

/** @typedef {import('../domain/handover.js').Target} Target */

/**
 * Add the ideas the target does not have yet.
 * @param {any} vm the component @param {string} task name for the console @param {Target} target
 * @returns {Promise<{ instanceId: string, added: number }>}
 */
async function handOver(vm, task, target) {
  const { services, instanceId } = vm._ui;
  const { t } = vm;
  const { question } = vm.model;
  const ideas = JSON.parse(JSON.stringify(selectedIdeas(vm.model.ideas)));
  const targetId = services.instances.list({ modules: [target] })[0]?.instanceId ?? null;
  let plan;
  let res;
  let cause;
  try {
    const read = targetId === null ? null : await services.instances.read(targetId);
    plan = handoverPlan({ target, targetId, read, instanceId, question, ideas });
    if (plan.actions.length > 0) res = await services.instances.interact(plan.actions);
  } catch (err) {
    cause = err;
  }
  if (plan && targetId !== null && plan.added === 0) {
    services.notify(t('handoverNothingNew'), 'info');
    return { instanceId: targetId, added: 0 };
  }
  if (plan && plan.free !== null && plan.added > plan.free) {
    throw userError(t('handoverTooMany', { n: plan.added, free: plan.free }));
  }
  // The stack ran, only saving the project failed: nothing is taken back.
  if (res?.error === 'flush_failed') {
    console.warn(`[brainwriting] ${task}: not saved`, res);
    throw userError(t('handoverNotSaved'), { cause: res });
  }
  const openId = targetId ?? res?.results?.[0]?.result?.instanceId;
  if (!plan || res?.ok !== true || !openId) {
    console.warn(`[brainwriting] ${task} failed`, cause ?? res);
    throw userError(t('handoverFailed'), { cause: cause ?? res });
  }
  services.notify(t('handoverDone', { n: plan.added }), 'success');
  return { instanceId: openId, added: plan.added };
}

/** Why the ideas cannot be handed over. @this {any} @returns {string|null} */
function blocked() {
  return readOnlyReason(this.model) ?? (selectedIdeas(this.model.ideas).length === 0 ? this.t('handoverNeedsSelection') : null);
}

/** Runs of the module. */
export const handoverTasks = {
  toSolutionSelection: asyncTask({
    blocked,
    /** @returns {Promise<{ instanceId: string, added: number }>} the solution selection and the number of new solutions */
    async run() { return handOver(this, 'toSolutionSelection', 'solution-selection'); },
  }),
  toMorphologicalBox: asyncTask({
    blocked,
    /** @returns {Promise<{ instanceId: string, added: number }>} the morphological box and the number of new options */
    async run() { return handOver(this, 'toMorphologicalBox', 'morphological-box'); },
  }),
};

/** @type {import('../../../core/template-module.js').ViewFn<import('../domain/model.types.js').StateModel, {}>} */
export const handoverView = (ctx) => ({
  /** Why the ideas cannot be handed over, else `null`. @returns {string|null} */
  get handoverBlocked() { return this._asyncTaskHost.blockedReason('toSolutionSelection'); },
  get isHandoverLocked() {
    return this.handoverBlocked !== null || this._asyncTasks.toSolutionSelection.running || this._asyncTasks.toMorphologicalBox.running;
  },
  /** Hand the ideas over and open the target. @param {'toSolutionSelection'|'toMorphologicalBox'} task @returns {Promise<void>} */
  async startHandover(task) {
    const out = await this._asyncTaskHost.start(task, {});
    if (out.status === 'rejected') ctx.notify(rejectedText(ctx.i18n, out), 'error');
    if (out.status === 'done') ctx.eventBus.emit('module:activated', { instanceId: out.value.instanceId });
  },
});
