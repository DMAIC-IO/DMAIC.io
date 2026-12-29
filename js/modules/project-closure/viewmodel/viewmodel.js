/**
 * D.Mike — Project closure: viewmodel.
 *
 * Content, commands and numbers live in the model (domain/). Here are the
 * texts of the points, the state of the acceptance and the reasons why a
 * button is locked.
 */
import { createModule } from '../../../core/template-module.js';
import { dateLabel, todayISO } from '../../../core/local-date.js';
import { readOnlyReason } from '../../../core/write-guard.js';
import descriptor from '../module.js';
import { obstacleOf } from '../domain/checklist.js';
import { MAX_ROWS, State } from '../domain/model.js';
import { checklistTable, pointText, topicTable, toRows, toTree } from '../io/export.js';
import { toRecord } from '../io/record.js';
import { handoverTasks, handoverView } from './handover.js';
import { UiState } from './state.js';

/**
 * What `read()` of this module returns.
 *
 * @typedef {object} ApiRead
 * @property {string} subject  what is handed over
 * @property {string} handedOverBy  who hands over
 * @property {string} processOwner  who takes over
 * @property {object[]} points  the checklist
 * @property {object|null} acceptance  date and process owner of the acceptance, null without one
 * @property {object[]} topics  what stays open after the project
 * @property {object[]} handovers  which task came from which topic
 * @property {import('../domain/model.js').Summary} summary  the numbers of the closure and where it stands
 */

export default createModule({
  descriptor,
  Model: State,
  State: UiState,
  history: true,
  asyncTasks: handoverTasks,
  /** @type {import('./state.types.js').ProjectClosureExports} */
  exports: {
    fileName: 'project-closure',
    table() { return toRows(this.model, this.t); },
    tree() { return toTree(this.model); },
    document() {
      const lang = this._ui.services.i18n.getLanguage();
      return toRecord(this.model, { t: this.t, lang, day: (iso) => dateLabel(iso, lang) });
    },
  },
  view: [handoverView, /** @type {import('./state.types.js').ProjectClosureViewFn} */ ((ctx) => ({
    /** @param {string} name @returns {string} a DOM id of this instance */
    fieldId(name) { return `closure-${name}-${ctx.instanceId}`; },

    // ─── Checklist ────────────────────────────────────────
    get hasPoints() { return this.model.points.length > 0; },
    /** @param {{ key: string }} p @returns {boolean} */
    isOwn(p) { return p.key === ''; },
    /** @param {{ key: string, text: string }} p @returns {string} */
    textOf(p) { return pointText(p, this.t); },
    /** Read by id: the loop entry may be older than the model. @param {string} pointId @returns {string} */
    statusOf(pointId) { return this.model.points.find((/** @type {{ id: string }} */ p) => p.id === pointId)?.status ?? 'open'; },
    /** Asks for a reason where one is required. @param {string} pointId @returns {string} */
    notePlaceholder(pointId) { return this.t(this.statusOf(pointId) === 'notApplicable' ? 'reasonPlaceholder' : 'notePlaceholder'); },
    get isPointsFull() { return this.model.points.length >= MAX_ROWS; },
    get pointsTitle() { return this.isPointsFull ? this.t('maxPoints') : ''; },
    checklistTableExport() { return checklistTable(this.model, this.t); },

    // ─── Acceptance ───────────────────────────────────────
    /** The date the button records: the chosen one, else today. @returns {string} */
    get acceptDate() { return this.state.acceptDate || todayISO(); },
    /** @param {Event} e */
    acceptDateChanged(e) { this.state.acceptDate = /** @type {HTMLInputElement} */ (e.target).value; },
    get isAccepted() { return this.model.acceptance !== null; },
    get isOutdated() { return this.summary.state === 'outdated'; },
    /** Names the first obstacle; empty when the closure is ready. @returns {string} */
    get obstacleText() {
      const obstacle = obstacleOf(this.model);
      return obstacle ? this.t(obstacle.key, { n: obstacle.n }) : '';
    },
    /** @returns {string|null} */
    get closedReason() { return readOnlyReason(this.model); },
    get acceptTitle() { return this.closedReason ?? this.obstacleText; },
    get isAcceptLocked() { return this.acceptTitle !== ''; },
    get acceptedText() {
      const { acceptance } = this.model;
      return acceptance === null ? '' : this.t('acceptedBy', { owner: acceptance.processOwner, date: dateLabel(acceptance.date, ctx.i18n.getLanguage()) });
    },
    get outdatedText() { return this.isOutdated ? this.t('outdated', { reason: this.obstacleText }) : ''; },

    // ─── Open topics ──────────────────────────────────────
    get hasTopics() { return this.model.topics.length > 0; },
    get isTopicsFull() { return this.model.topics.length >= MAX_ROWS; },
    get topicsTitle() { return this.isTopicsFull ? this.t('maxTopics') : ''; },
    topicTableExport() { return topicTable(this.model, this.t); },
  }))],
});
