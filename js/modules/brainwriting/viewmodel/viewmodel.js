/**
 * D.Mike — Brainwriting: viewmodel.
 *
 * Content, commands and the rotation live in the model (domain/); the template
 * binds texts, names and marks through `x-model`. Here are the names,
 * the ideas of the shown round and the reasons for locked buttons.
 */
import { createModule } from '../../../core/template-module.js';
import descriptor from '../module.js';
import { IDEAS_PER_ROUND, MAX_PARTICIPANTS, MIN_PARTICIPANTS, State } from '../domain/model.js';
import { isWritten } from '../domain/rotation.js';
import { pointsOf } from '../domain/votes.js';
import { handoverTasks, handoverView } from './handover.js';
import { printView } from './print.js';
import { UiState } from './state.js';
import { timerView } from './timer.js';
import { votesView } from './votes.js';
import { ideaTable, participantName, toRows, toTree, writerName } from '../io/export.js';

/** @typedef {import('../domain/model.types.js').StateModel} BrainwritingModel */
/** @typedef {import('../domain/rotation.js').Idea} Idea */
/** @typedef {import('../domain/rotation.js').Round} Round */
/** @typedef {import('../domain/rotation.js').SheetTurn} SheetTurn */

/**
 * What `read()` of this module returns.
 *
 * @typedef {object} ApiRead
 * @property {string} question  what ideas are sought for
 * @property {object[]} participants  the people in the order in which the sheets travel
 * @property {object[]} ideas  the ideas in the order of entry
 * @property {number} pointsPerPerson  points everybody may spread over the ideas
 * @property {object[]} groups  groups of similar ideas
 * @property {import('../domain/model.js').Board} board  who writes where in every round, and the numbers of ideas
 * @property {import('../domain/model.js').Votes} votes  points per person, per idea and per group
 */

export default createModule({
  descriptor,
  Model: State,
  State: UiState,
  history: true,
  asyncTasks: handoverTasks,
  /** @type {import('../../../core/template-module.js').ExportsDef<BrainwritingModel, {}>} */
  exports: {
    fileName: 'brainwriting',
    table() { return toRows(this.model, this.t); },
    tree() { return toTree(this.model); },
  },
  view: [handoverView, votesView, timerView, printView, /** @type {import('../../../core/template-module.js').ViewFn<BrainwritingModel, {}>} */ ((ctx) => ({
    tabs: ['collect', 'select'],
    /** @param {string} name @returns {string} a DOM id of this instance */
    fieldId(name) { return `brainwriting-${name}-${ctx.instanceId}`; },
    /** @param {string} tab @returns {string} */
    tabClass(tab) { return this.model.tab === tab ? 'dmike-tab--active' : ''; },
    get isCollecting() { return this.model.tab === 'collect'; },
    get isSelecting() { return this.model.tab === 'select'; },
    get ideasText() { return this.t('ofCapacity', { n: this.board.ideas, max: this.board.capacity }); },

    // ─── People ───────────────────────────────────────────
    /** @param {number} index @returns {string} */
    participantPlaceholder(index) { return this.t('unnamedParticipant', { n: index + 1 }); },
    /** Read by id: a loop entry may be older than the model. @param {string} id @returns {string} */
    nameOf(id) {
      return participantName(this.model.participants, this.model.participants.findIndex((/** @type {{ id: string }} */ p) => p.id === id), this.t);
    },
    /** @returns {string} why nobody can join; empty when somebody can */
    get addBlocked() {
      if (this.model.ideas.length > 0) return this.t('circleLocked');
      return this.model.participants.length >= MAX_PARTICIPANTS ? this.t('maxParticipants') : '';
    },
    /** @returns {string} why nobody can leave; empty when somebody can */
    get removeBlocked() {
      if (this.model.ideas.length > 0) return this.t('circleLocked');
      return this.model.participants.length <= MIN_PARTICIPANTS ? this.t('minParticipants') : '';
    },
    get isAddBlocked() { return this.addBlocked !== ''; },
    get isRemoveBlocked() { return this.removeBlocked !== ''; },
    get removeTitle() { return this.removeBlocked || this.t('removeParticipant'); },
    /** Append a person and focus the name. */
    addParticipantAndFocus() {
      const id = this.model.addParticipant({});
      this.$nextTick(() => {
        /** @type {HTMLElement|null} */ (this.$root.querySelector(`[data-participant="${id}"] [data-field="name"]`))?.focus();
      });
    },

    // ─── Rounds and sheets ────────────────────────────────
    /** The shown round; the stored one may be beyond the last after the people were replaced. @returns {Round} */
    get shownRound() { return this.board.rounds[Math.min(this.model.activeRound, this.board.rounds.length) - 1]; },
    /** @param {Round} r @returns {string} */
    roundLabel(r) { return this.t('roundLabel', { round: r.round, n: r.count }); },
    /** @param {string} sheetId @returns {string} */
    sheetTitle(sheetId) { return this.t('sheetOf', { name: this.nameOf(sheetId) }); },
    /** Read by id from the shown round. @param {string} sheetId @returns {string} */
    writerText(sheetId) {
      const turn = this.shownRound.sheets.find((/** @type {SheetTurn} */ s) => s.sheetId === sheetId);
      return turn ? this.t('writes', { name: this.nameOf(turn.writerId) }) : '';
    },
    /** What the writer reads before writing. @param {string} sheetId @returns {Idea[]} */
    earlierIdeas(sheetId) {
      return this.model.ideas
        .filter((/** @type {Idea} */ i) => i.sheetId === sheetId && i.round < this.shownRound.round && isWritten(i))
        .sort((/** @type {Idea} */ a, /** @type {Idea} */ b) => a.round - b.round);
    },
    /** @param {string} sheetId @returns {boolean} */
    hasEarlier(sheetId) { return this.earlierIdeas(sheetId).length > 0; },
    /** @param {string} sheetId @returns {Idea[]} */
    currentIdeas(sheetId) {
      return this.model.ideas.filter((/** @type {Idea} */ i) => i.sheetId === sheetId && i.round === this.shownRound.round);
    },
    /** @param {string} sheetId @returns {boolean} */
    hasRoom(sheetId) { return this.currentIdeas(sheetId).length < IDEAS_PER_ROUND; },
    /** @param {string} sheetId @returns {string} */
    newIdeaPlaceholder(sheetId) { return this.t('newIdea', { n: this.currentIdeas(sheetId).length + 1, max: IDEAS_PER_ROUND }); },

    // ─── Selection ────────────────────────────────────────
    get hasWritten() { return this.board.ideas > 0; },
    /** An emptied idea has nothing to select, but its points can be taken back. Read by id, like the names. @param {string} id @returns {boolean} */
    isShown(id) { return this.model.ideas.some((/** @type {Idea} */ i) => i.id === id && (isWritten(i) || pointsOf(i) > 0)); },
    get isEmptySelection() { return !this.hasWritten; },
    /** Read by id, like the names. @param {string} id @returns {string} */
    writerOf(id) {
      const idea = this.model.ideas.find((/** @type {Idea} */ i) => i.id === id);
      return idea ? writerName(this.model.participants, idea, this.t) : '';
    },
    /** Read by id, like the names. @param {string} id @returns {boolean} */
    isSelected(id) { return this.model.ideas.some((/** @type {Idea} */ i) => i.id === id && i.selected); },
    /** The ideas for the table menu. */
    ideaTableExport() { return ideaTable(this.model, this.t); },
  }))],
});
