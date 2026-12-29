/**
 * D.Mike — Affinity diagram: viewmodel.
 *
 * Content, commands and numbers live in the model (domain/); the template binds
 * the texts through `x-model`. Here are the boxes with their cards, names and
 * the buttons that move the focus.
 */
import { createModule } from '../../../core/template-module.js';
import descriptor from '../module.js';
import { cardsIn } from '../domain/board.js';
import { MAX_GROUPS, State } from '../domain/model.js';
import { boxKey, moveCard } from '../interaction/move-card.js';
import { groupName, toRows, toTree } from '../io/export.js';
import { handoverTasks, handoverView } from './handover.js';
import { UiState } from './state.js';

/** @typedef {import('../domain/board.js').Card} Card */
/** @typedef {import('../domain/board.js').GroupCount} GroupCount */

/**
 * What `read()` of this module returns.
 *
 * @typedef {object} ApiRead
 * @property {string} topic  the question the statements answer
 * @property {object[]} cards  the cards; without a group id a card is ungrouped
 * @property {object[]} groups  the groups in display order
 * @property {object[]} handovers  which need of a VoC tree came from which group
 * @property {import('../domain/model.js').Summary} summary  the numbers of the diagram
 */

export default createModule({
  descriptor,
  Model: State,
  State: UiState,
  history: true,
  gestures: [moveCard],
  asyncTasks: handoverTasks,
  /** @type {import('./state.types.js').AffinityDiagramExports} */
  exports: {
    fileName: 'affinity-diagram',
    table() { return toRows(this.model, this.t); },
    tree() { return toTree(this.model); },
  },
  view: [handoverView, /** @type {import('./state.types.js').AffinityDiagramViewFn} */ ((ctx) => ({
    /** @param {string} name @returns {string} a DOM id of this instance */
    fieldId(name) { return `affinity-${name}-${ctx.instanceId}`; },
    get isEmpty() { return this.model.cards.length === 0 && this.model.groups.length === 0; },

    // ─── Boxes and cards ──────────────────────────────────
    ungroupedKey: boxKey(null),
    /** @param {string} groupId @returns {string} */
    keyOf(groupId) { return boxKey(groupId); },
    /** @returns {Card[]} */
    get ungroupedCards() { return cardsIn(this.model.cards, null); },
    /** @param {string} groupId @returns {Card[]} */
    cardsOf(groupId) { return cardsIn(this.model.cards, groupId); },
    /** @param {string} groupId @returns {number} */
    countOf(groupId) { return this.summary.perGroup.find((/** @type {GroupCount} */ g) => g.groupId === groupId)?.cards ?? 0; },
    /** Mark of the card in front of which the dragged one would land. @param {string} key @param {number} index @returns {string} */
    cardClass(key, index) {
      const p = this.state.dropPreview;
      return p && p.group === key && p.index === index ? 'affinity__card--drop-at' : '';
    },
    /** @param {number} index @returns {string} */
    groupPlaceholder(index) { return this.t('unnamedGroup', { n: index + 1 }); },
    /** Read by id: the loop entry may be older than the model. @param {string} groupId @returns {string} */
    groupLabel(groupId) {
      const index = this.model.groups.findIndex((/** @type {{ id: string }} */ g) => g.id === groupId);
      return index < 0 ? '' : groupName(this.model.groups[index], index, this.t);
    },

    // ─── Adding ───────────────────────────────────────────
    /** Enter adds the cards; with Shift it starts a new line, and it ends a composed character. @param {KeyboardEvent} e */
    submitOnEnter(e) {
      if (e.shiftKey || e.isComposing) return;
      e.preventDefault();
      /** @type {HTMLTextAreaElement} */ (e.target).form?.requestSubmit();
    },
    get isGroupBlocked() { return this.model.groups.length >= MAX_GROUPS; },
    get groupTitle() { return this.isGroupBlocked ? this.t('maxGroups') : ''; },
    /** Append a group and focus its name. */
    addGroupAndFocus() {
      const id = this.model.addGroup({});
      this.$nextTick(() => {
        /** @type {HTMLElement|null} */ (this.$root.querySelector(`[data-group="${id}"] [data-field="group-name"]`))?.focus();
      });
    },
  }))],
});
