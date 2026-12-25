/**
 * D.Mike — Survey builder: rating rows as needs of the VoC tree (viewmodel/rating-needs.js)
 *
 * The run `ratingToNeeds` and its place in the results tab: a checkbox per
 * row of a rating table (UI state `needSelected`), the mark of a row that was
 * taken over and the button below the table. How runs that write to other
 * modules work is in tasks.js.
 */
import { asyncTask } from '../../../core/async-task.js';
import { list, text } from '../../../core/model.js';
import { userError } from '../../../core/user-error.js';
import { readOnlyReason } from '../../../core/write-guard.js';
import { requireKnownId } from '../../../core/api/api-argcheck.js';
import { documentOrder } from '../domain/conditions.js';
import { planRatingNeeds, ratingNeedStack } from '../domain/handover/needs.js';
import { countOutcomes } from '../domain/handover/links.js';
import { failure, resultOf, send, snapshot, titleOf } from './tasks.js';

/** @typedef {import('./results.js').Block} Block */

/** Runs of the module. */
export const ratingNeedTasks = {
  ratingToNeeds: asyncTask({
    params: { questionId: text(), rowIds: list(text()) },
    /**
     * Rows of a rating question as needs into the VoC tree, the question as
     * their voice. Repeating adds no duplicate (domain/handover/links.js).
     * Order: the trees are read, then the write stack, if there is anything to write.
     * @param {{ questionId: string, rowIds: string[] }} args @param {{ signal: AbortSignal }} ctl
     * @returns {Promise<{ instanceId: string|null, voice: string, added: number, updated: number, unchanged: number, kept: number }>}
     * @throws {Error} if the question is no rating question or has no text, or a row is unknown or has no text
     */
    async run({ questionId, rowIds }, { signal }) {
      const services = this._ui.services;
      const surveyInstanceId = this._ui.instanceId;
      const data = snapshot(this.model);
      const questions = documentOrder(data.survey).map((/** @type {any} */ e) => e.question).filter((/** @type {any} */ q) => q.type === 'rating');
      requireKnownId('questionId', questionId, questions.map((/** @type {any} */ q) => q.id));
      const question = questions.find((/** @type {any} */ q) => q.id === questionId);
      if (question.text.trim() === '') throw userError(this.t('needsNoQuestionText'));
      if (rowIds.length === 0) throw new Error('invalid rowIds []; allowed: at least one row id');
      const withText = question.rows.filter((/** @type {any} */ r) => r.text.trim() !== '').map((/** @type {any} */ r) => r.id);
      rowIds.forEach((id, i) => requireKnownId(`rowIds[${i}]`, id, withText));
      const source = this.t('vocSource', { title: titleOf(data, (k) => this.t(k)) });
      const failed = this.t('handoverFailed');
      const notSaved = this.t('handoverNotSaved');
      const report = (/** @type {any} */ n) => this.t('needsDone', n);
      const reportKept = (/** @type {number} */ n) => this.t('needsKept', { n });

      const treeIds = services.instances.list({ modules: ['voc-ctx-tree'] }).map((/** @type {any} */ i) => i.instanceId);
      const read = treeIds.length === 0 ? null : await send(services, treeIds.map((/** @type {string} */ instance) => (
        { op: 'instance.call', module: 'voc-ctx-tree', instance, method: 'read', args: [{ fields: ['vocs'] }] })), 'ratingToNeeds', failed, signal);
      const trees = treeIds.map((/** @type {string} */ instanceId, /** @type {number} */ i) => {
        const vocs = read.results?.[i]?.result?.value?.vocs;
        if (!Array.isArray(vocs)) throw failure(failed, 'ratingToNeeds', new Error('the tree read gave no vocs'), { signal, notify: services.notify });
        return { instanceId, vocs };
      });
      const plan = planRatingNeeds({ question, rowIds, markers: data.transfers.vocTree.needs ?? [], trees });
      const stack = ratingNeedStack({ plan, source, surveyInstanceId });
      const res = stack.length > 0 ? await send(services, stack, 'ratingToNeeds', failed, signal, notSaved) : null;
      const counts = countOutcomes(plan.links);
      const done = report({ voice: plan.voice, ...counts });
      if (counts.kept > 0) services.notify(`${done} ${reportKept(counts.kept)}`, 'warning');
      else services.notify(done, 'success');
      return { instanceId: plan.instanceId ?? (res ? resultOf(res, 'tree')?.instanceId : null) ?? null, voice: plan.voice, ...counts };
    },
  }),
};

/** @type {import('./state.types.js').SurveyBuilderViewFn} */
export const ratingNeedsView = () => {
  /** @param {string} questionId @param {string} rowId @returns {string} */
  const keyOf = (questionId, rowId) => `${questionId}:${rowId}`;
  return {
    /** @param {Block} b @param {{ id: string }} row @returns {boolean} ticked for the VoC tree */
    isNeedPicked(b, row) { return this.state.needSelected.includes(keyOf(b.key, row.id)); },

    /** Ticks or unticks a row. @param {Block} b @param {{ id: string }} row */
    toggleNeed(b, row) {
      const key = keyOf(b.key, row.id);
      const sel = this.state.needSelected;
      this.state.needSelected = sel.includes(key) ? sel.filter((/** @type {string} */ k) => k !== key) : [...sel, key];
    },

    /** @param {{ text: string }} row @returns {boolean} without a text there is no need to add */
    isNeedLocked(row) { return row.text.trim() === ''; },

    /** @param {{ text: string }} row @returns {string} name of the checkbox */
    needPickLabel(row) { return this.t('needPick', { text: row.text }); },

    /** @param {Block} b @param {{ id: string }} row @returns {boolean} taken to the VoC tree before */
    isNeedTaken(b, row) {
      return (this.model.transfers.vocTree.needs ?? []).some((/** @type {any} */ m) => m.questionId === b.key && m.rowId === row.id);
    },

    /** @param {Block} b @returns {string[]} ids of the ticked rows that still exist with a text */
    pickedNeedRows(b) {
      return b.stats.rows.filter((/** @type {any} */ r) => !this.isNeedLocked(r) && this.isNeedPicked(b, r)).map((/** @type {any} */ r) => r.id);
    },

    /** @param {Block} b @returns {string|null} why the rows cannot be handed over at all */
    needsReason(b) {
      return readOnlyReason(this.model) ?? (b.question.text.trim() === '' ? this.t('needsNoQuestionText') : null);
    },

    /** @param {Block} b @returns {boolean} */
    isNeedsLocked(b) {
      return this.needsReason(b) !== null || this.pickedNeedRows(b).length === 0 || this.isHandoverRunning('ratingToNeeds');
    },

    /**
     * Hands the ticked rows of a question over; they are unticked once it is done.
     * @param {Block} b @returns {Promise<void>}
     */
    async handOverNeeds(b) {
      const prefix = keyOf(b.key, '');
      if (!await this.startHandover('ratingToNeeds', { questionId: b.key, rowIds: this.pickedNeedRows(b) })) return;
      this.state.needSelected = this.state.needSelected.filter((/** @type {string} */ k) => !k.startsWith(prefix));
    },
  };
};
