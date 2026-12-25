/**
 * D.Mike — Affinity diagram: move cards inside and between groups (gesture reorder).
 *
 * Every box is an open group: `data-reorder-group` holds the id of the group,
 * or `UNGROUPED`. The card carries `data-id` and `data-reorder-index`, dragged
 * by `.affinity__grip`. The index is the position after the move, as in the
 * command. Keyboard, announcement, cancel and refusal come from the core.
 */
import { defineGesture } from '../../../core/interaction/define.js';
import { reorder } from '../../../core/interaction/gestures/reorder.js';

/** Key of the box with the ungrouped cards; the boxes of groups are prefixed. */
export const UNGROUPED = 'ungrouped';
const PREFIX = 'group:';

/** @param {string|null} groupId @returns {string} the key of a box */
export const boxKey = (groupId) => (groupId === null ? UNGROUPED : `${PREFIX}${groupId}`);
/** @param {string} key @returns {string|null} */
const groupIdOf = (key) => (key === UNGROUPED ? null : key.slice(PREFIX.length));

export const moveCard = defineGesture({
  kind: 'reorder',
  handle: '.affinity__grip',

  /** @param {HTMLElement} el grip @returns {{ group: string, index: number, id: string }} */
  start(el) {
    const card = /** @type {HTMLElement} */ (el.closest('[data-id]'));
    return { ...reorder.start(el), id: card.dataset.id ?? '' };
  },

  /**
   * Range as in `reorder`; at its own place the start position itself, so the
   * core sees that nothing moved.
   * @param {{ group: string, index: number }} pos @param {object} ctx @param {{ group: string, index: number, id: string }} from
   * @returns {{ group: string, index: number }|null}
   */
  clamp(pos, ctx, from) {
    const p = reorder.clamp(pos, ctx, from);
    return p && p.group === from.group && p.index === from.index ? from : p;
  },

  /** @param {{ group: string, index: number }|null} pos preview, null to clear it */
  preview(pos) { this.state.dropPreview = pos ? { group: pos.group, index: pos.index } : null; },

  /**
   * @param {{ group: string, index: number, id: string }} from @param {{ group: string, index: number }} to
   * @returns {[string, object]}
   */
  toCommand(from, to) { return ['moveCard', { cardId: from.id, groupId: groupIdOf(to.group), to: to.index }]; },
});
