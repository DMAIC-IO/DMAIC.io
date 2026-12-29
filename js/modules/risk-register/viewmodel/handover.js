/**
 * D.Mike — Risk register: hand-over of the measures (view part).
 *
 * One read stack over the task lists, then one write stack: tasks and the
 * markers the register keeps, all or nothing. Handing over again adds no
 * duplicate (domain/handover.js).
 */
import { asyncTask, rejectedText } from '../../../core/async-task.js';
import { readOnlyReason } from '../../../core/write-guard.js';
import { planTasks, risksWithMeasure, taskStack } from '../domain/handover.js';
import { plain, readEntries, send } from './targets.js';

const TODO = 'todo';

/** Runs of the module. */
export const handoverTasks = {
  handOverMeasures: asyncTask({
    /** @returns {string|null} why no measure can be handed over */
    blocked() {
      return readOnlyReason(this.model) ?? (risksWithMeasure(this.model.risks).length === 0 ? this.t('handoverNeedsMeasure') : null);
    },
    /**
     * Everything the run needs is read before the first `await`: the stack may
     * switch the view and tear this viewmodel down.
     * @returns {Promise<{ instanceId: string, added: number, updated: number, unchanged: number, kept: number }>}
     *   the task list to open and the number of measures per outcome
     */
    async run() {
      const { services, instanceId: registerId } = this._ui;
      const { instances } = services;
      const { risks, handovers } = plain({ risks: this.model.risks, handovers: this.model.handovers });
      const texts = { failed: this.t('handoverFailed'), notSaved: this.t('handoverNotSaved') };
      const lists = await readEntries(instances, TODO, 'items', 'handOverMeasures', texts);
      const todoId = lists[0]?.instanceId ?? null;
      const plan = planTasks({ risks, handovers, lists });
      const stack = taskStack({ plan, todoId, registerId });
      const results = stack.length > 0 ? await send(instances, stack, 'handOverMeasures', texts) : [];
      /** @param {string} outcome @returns {number} */
      const count = (outcome) => plan.filter((p) => p.outcome === outcome).length;
      const newList = results.find((r) => r.id === 'list')?.result?.instanceId;
      const opened = plan.some((p) => p.outcome === 'added') ? todoId ?? newList : plan[0].task?.instanceId;
      return { instanceId: String(opened), added: count('added'), updated: count('updated'), unchanged: count('unchanged'), kept: count('kept') };
    },
  }),
};

/** @type {import('./state.types.js').RiskRegisterViewFn} */
export const handoverView = (ctx) => ({
  /** Why no measure can be handed over, else `null`. @returns {string|null} */
  get handoverBlocked() { return this._asyncTaskHost.blockedReason('handOverMeasures'); },
  get isHandoverLocked() { return this.handoverBlocked !== null || this._asyncTasks.handOverMeasures.running; },
  /** Hand the measures over, say what happened and open the task list. @returns {Promise<void>} */
  async handOver() {
    const { t } = this;
    const out = await this._asyncTaskHost.start('handOverMeasures', {});
    if (out.status === 'rejected') ctx.notify(rejectedText(ctx.i18n, out), 'error');
    if (out.status !== 'done') return;
    const { instanceId, added, updated, unchanged, kept } = out.value;
    const done = t('handoverDone', { added, updated, unchanged });
    if (kept > 0) ctx.notify(`${done} ${t('handoverKept', { n: kept })}`, 'warning');
    else ctx.notify(done, 'success');
    ctx.eventBus.emit('module:activated', { instanceId });
  },
});
