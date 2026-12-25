/**
 * D.Mike — Affinity diagram: hand-over of the groups to the VoC tree (view part).
 *
 * One read stack over the trees, then one write stack: voice, needs and the
 * markers the diagram keeps, all or nothing. Handing over again adds no
 * duplicate (domain/handover.js).
 */
import { asyncTask, rejectedText } from '../../../core/async-task.js';
import { userError } from '../../../core/user-error.js';
import { readOnlyReason } from '../../../core/write-guard.js';
import { needStack, planNeeds } from '../domain/handover.js';

const TREE = 'voc-ctx-tree';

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
  console.warn('[affinity-diagram] toVocTree failed', cause ?? res);
  // With `flush_failed` the stack ran, only saving the project failed: nothing is taken back.
  throw userError(res?.error === 'flush_failed' ? texts.notSaved : texts.failed, { cause: cause ?? res });
}

/**
 * The trees of the project with their voices.
 * @param {any} instances @param {{ failed: string, notSaved: string }} texts
 * @returns {Promise<import('../domain/handover.js').Tree[]>}
 */
async function readTrees(instances, texts) {
  /** @type {string[]} */
  const ids = instances.list({ modules: [TREE] }).map((/** @type {any} */ i) => i.instanceId);
  if (ids.length === 0) return [];
  const results = await send(instances, ids.map((instance) => (
    { op: 'instance.call', module: TREE, instance, method: 'read', args: [{ fields: ['vocs'] }] })), texts);
  return ids.map((instanceId, i) => {
    const vocs = results[i]?.result?.value?.vocs;
    if (!Array.isArray(vocs)) throw userError(texts.failed);
    return { instanceId, vocs };
  });
}

/** Runs of the module. */
export const handoverTasks = {
  toVocTree: asyncTask({
    /** @returns {string|null} why no group can be handed over */
    blocked() {
      const closed = readOnlyReason(this.model);
      if (closed) return closed;
      if (this.model.topic.trim() === '') return this.t('handoverNeedsTopic');
      return this.summary.ready === 0 ? this.t('handoverNeedsGroup') : null;
    },
    /**
     * Everything the run needs is read before the first `await`: the stack may
     * switch the view and tear this viewmodel down.
     * @returns {Promise<{ instanceId: string, voice: string, added: number, updated: number, unchanged: number, kept: number }>}
     *   the tree to open, the customer voice and the number of groups per outcome
     */
    async run() {
      const { services, instanceId: selfId } = this._ui;
      const { instances } = services;
      const { topic, cards, groups, handovers } = this.model;
      const content = JSON.parse(JSON.stringify({ topic, cards, groups, handovers }));
      const source = this.t('name');
      const texts = { failed: this.t('handoverFailed'), notSaved: this.t('handoverNotSaved') };
      const plan = planNeeds({ ...content, trees: await readTrees(instances, texts) });
      const stack = needStack({ plan, topic: content.topic, source, selfId });
      const results = stack.length > 0 ? await send(instances, stack, texts) : [];
      const opened = plan.instanceId ?? results.find((r) => r.id === 'tree')?.result?.instanceId;
      /** @param {string} outcome @returns {number} */
      const count = (outcome) => plan.needs.filter((n) => n.outcome === outcome).length;
      return { instanceId: String(opened), voice: plan.voice, added: count('added'), updated: count('updated'), unchanged: count('unchanged'), kept: count('kept') };
    },
  }),
};

/** @type {import('./state.types.js').AffinityDiagramViewFn} */
export const handoverView = (ctx) => ({
  /** Why no group can be handed over, else `null`. @returns {string|null} */
  get handoverBlocked() { return this._asyncTaskHost.blockedReason('toVocTree'); },
  get isHandoverLocked() { return this.handoverBlocked !== null || this._asyncTasks.toVocTree.running; },
  /** Names the groups that stay behind; empty when all go or none can. @returns {string} */
  get leftBehindText() {
    const { groups, ready } = this.summary;
    return ready > 0 && ready < groups ? this.t('leftBehind', { n: groups - ready }) : '';
  },
  /** Hand the groups over, say what happened and open the tree. @returns {Promise<void>} */
  async handOver() {
    const { t } = this;
    const out = await this._asyncTaskHost.start('toVocTree', {});
    if (out.status === 'rejected') ctx.notify(rejectedText(ctx.i18n, out), 'error');
    if (out.status !== 'done') return;
    const { instanceId, voice, added, updated, unchanged, kept } = out.value;
    const done = t('handoverDone', { voice, added, updated, unchanged });
    if (kept > 0) ctx.notify(`${done} ${t('handoverKept', { n: kept })}`, 'warning');
    else ctx.notify(done, 'success');
    ctx.eventBus.emit('module:activated', { instanceId });
  },
});
