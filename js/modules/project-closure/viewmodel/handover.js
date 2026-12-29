/**
 * D.Mike — Project closure: hand-over of the open topics to the task list (view part).
 *
 * One read stack over the task lists, then one write stack: tasks and the
 * markers the closure keeps, all or nothing. Handing over again adds no
 * duplicate (domain/handover.js).
 */
import { asyncTask, rejectedText } from '../../../core/async-task.js';
import { userError } from '../../../core/user-error.js';
import { readOnlyReason } from '../../../core/write-guard.js';
import { planTasks, taskStack } from '../domain/handover.js';

const TODO = 'todo';

/**
 * Send a stack; one that is not carried out ends the run.
 * @param {any} instances @param {any[]} stack @param {{ failed: string, notSaved: string }} texts
 * @returns {Promise<any[]>} the results of the steps
 */
async function send(instances, stack, texts) {
  let res;
  let cause;
  try {
    res = await instances.interact(stack);
  } catch (err) {
    cause = err;
  }
  if (res?.ok === true) return res.results;
  console.warn('[project-closure] toTodo failed', cause ?? res);
  // With `flush_failed` the stack ran, only saving the project failed: nothing is taken back.
  throw userError(res?.error === 'flush_failed' ? texts.notSaved : texts.failed, { cause: cause ?? res });
}

/**
 * The task lists of the project with their tasks.
 * @param {any} instances @param {{ failed: string, notSaved: string }} texts
 * @returns {Promise<import('../domain/handover.js').TaskList[]>}
 */
async function readLists(instances, texts) {
  /** @type {string[]} */
  const ids = instances.list({ modules: [TODO] }).map((/** @type {any} */ i) => i.instanceId);
  if (ids.length === 0) return [];
  const results = await send(instances, ids.map((instance) => (
    { op: 'instance.call', module: TODO, instance, method: 'read', args: [{ fields: ['items'] }] })), texts);
  return ids.map((instanceId, i) => {
    const items = results[i]?.result?.value?.items;
    if (!Array.isArray(items)) throw userError(texts.failed);
    return { instanceId, items };
  });
}

/** Runs of the module. */
export const handoverTasks = {
  toTodo: asyncTask({
    /** @returns {string|null} why no topic can be handed over */
    blocked() {
      return readOnlyReason(this.model) ?? (this.summary.topics === 0 ? this.t('handoverNeedsTopic') : null);
    },
    /**
     * Everything the run needs is read before the first `await`: the stack may
     * switch the view and tear this viewmodel down.
     * @returns {Promise<{ instanceId: string, added: number, updated: number, unchanged: number, kept: number }>}
     *   the task list to open and the number of topics per outcome
     */
    async run() {
      const { services, instanceId: selfId } = this._ui;
      const { instances } = services;
      const { topics, handovers } = this.model;
      const content = JSON.parse(JSON.stringify({ topics, handovers }));
      const texts = { failed: this.t('handoverFailed'), notSaved: this.t('handoverNotSaved') };
      const lists = await readLists(instances, texts);
      const plan = planTasks({ ...content, lists });
      const todoId = lists[0]?.instanceId ?? null;
      const stack = taskStack({ plan, todoId, selfId });
      const results = stack.length > 0 ? await send(instances, stack, texts) : [];
      const opened = plan.find((p) => p.task)?.task?.instanceId ?? todoId ?? results.find((r) => r.id === 'list')?.result?.instanceId;
      /** @param {string} outcome @returns {number} */
      const count = (outcome) => plan.filter((p) => p.outcome === outcome).length;
      return { instanceId: String(opened), added: count('added'), updated: count('updated'), unchanged: count('unchanged'), kept: count('kept') };
    },
  }),
};

/** @type {import('./state.types.js').ProjectClosureViewFn} */
export const handoverView = (ctx) => ({
  /** Why no topic can be handed over, else `null`. @returns {string|null} */
  get handoverBlocked() { return this._asyncTaskHost.blockedReason('toTodo'); },
  get isHandoverLocked() { return this.handoverBlocked !== null || this._asyncTasks.toTodo.running; },
  /** Hand the topics over, say what happened and open the task list. @returns {Promise<void>} */
  async handOver() {
    const { t } = this;
    const out = await this._asyncTaskHost.start('toTodo', {});
    if (out.status === 'rejected') ctx.notify(rejectedText(ctx.i18n, out), 'error');
    if (out.status !== 'done') return;
    const { instanceId, added, updated, unchanged, kept } = out.value;
    const done = t('handoverDone', { added, updated, unchanged });
    if (kept > 0) ctx.notify(`${done} ${t('handoverKept', { n: kept })}`, 'warning');
    else ctx.notify(done, 'success');
    ctx.eventBus.emit('module:activated', { instanceId });
  },
});
