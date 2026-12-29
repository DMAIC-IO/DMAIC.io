/**
 * D.Mike — Survey builder: reorder sections, questions, options and rows.
 *
 * Groups (`data-reorder-group`): the outline holds the sections, the list of
 * each section its questions, the list of the selected question its options or
 * rows. Outline and options are closed. The lists of questions lie inside the
 * items of the outline; a question has the whole box of a section as its
 * target, so that an empty section can take one too.
 *
 * The position holds the id of the moved element beside group and end index;
 * the command gets the id of the element behind the target (`beforeId`).
 * Keyboard, announcement, abort and rejection come from the core
 * (core/interaction/).
 */
import { defineGesture } from '../../../core/interaction/define.js';
import { reorder, groupsOf, itemsOf, maxIndex } from '../../../core/interaction/gestures/reorder.js';
import { inside } from '../../../core/interaction/helpers.js';

/**
 * @typedef {{ group: string, index: number, id: string }} Pos
 * @typedef {'section'|'question'|'item'} Kind
 */

/** The question lists in document order. @param {Element} root @returns {HTMLElement[]} */
const questionLists = (root) => groupsOf(root).filter((g) => g.matches('.survey-builder__questions'));

/**
 * The element behind the target, as an argument of the command.
 * @param {ReadonlyArray<{ id: string }>} list the target list @param {Pos} to
 * @returns {{ beforeId?: string }} empty at the end of the list
 */
function behind(list, to) {
  const next = list.filter((x) => x.id !== to.id)[to.index];
  return next ? { beforeId: next.id } : {};
}

/**
 * @param {Kind} kind @param {string} handle selector of the grip
 * @param {Record<string, any>} own `toCommand` and what differs from the core's defaults
 * @returns {Readonly<any>} gesture from `defineGesture`
 */
function listGesture(kind, handle, own) {
  return defineGesture({
    kind: 'reorder',
    axis: 'y',
    handle,
    /** @param {HTMLElement} el grip @returns {Pos} */
    start(el) {
      const id = /** @type {HTMLElement} */ (el.closest('[data-id]')).dataset.id ?? '';
      return { ...reorder.start(el), id };
    },
    /**
     * At its own place the start position itself, so the core sees "not moved".
     * @param {{ group: string, index: number }} pos @param {any} ctx @param {Pos} from @returns {Pos|null}
     */
    clamp(pos, ctx, from) {
      const p = reorder.clamp(pos, ctx, from);
      if (!p) return null;
      return p.group === from.group && p.index === from.index ? from : { ...p, id: from.id };
    },
    /** @param {Pos|null} pos null clears the preview */
    preview(pos) {
      this.state.drag = pos ? { kind, group: pos.group, index: pos.index, id: pos.id } : null;
    },
    ...own,
  });
}

/** Move a section within the outline. */
export const sectionGesture = listGesture('section', '.survey-builder__section-grip', {
  /** @param {Pos} _from @param {Pos} to @returns {[string, object]} */
  toCommand(_from, to) { return ['placeSection', { sectionId: to.id, ...behind(this.model.survey.sections, to) }]; },
});

/** Move a question within its section or into another one. */
export const questionGesture = listGesture('question', '.survey-builder__question-grip', {
  /**
   * @param {{ x: number, y: number }} point @param {any} ctx @param {Pos} from
   * @returns {{ group: string, index: number }|null} null outside every section
   */
  locate(point, ctx, from) {
    const list = questionLists(ctx.root)
      .find((g) => inside(/** @type {Element} */ (g.closest('.survey-builder__section')).getBoundingClientRect(), point));
    if (!list) return null;
    const group = list.dataset.reorderGroup ?? '';
    const at = ctx.listIndexAt(itemsOf(list), point);
    return { group, index: group === from.group && at > from.index ? at - 1 : at };
  },
  /**
   * Up and down go on into the neighbouring section, as the arrow buttons do;
   * left and right go there at once.
   * @param {Pos} pos @param {{ x: number, y: number }} dir @param {any} ctx @param {Pos} from
   * @returns {{ group: string, index: number }|null}
   */
  step(pos, dir, ctx, from) {
    const index = pos.index + dir.y;
    if (dir.y && index >= 0 && index <= maxIndex(ctx.root, pos.group, from)) return { group: pos.group, index };
    const keys = questionLists(ctx.root).map((g) => g.dataset.reorderGroup ?? '');
    const group = keys[keys.indexOf(pos.group) + (dir.y || dir.x)];
    if (group === undefined) return null;
    if (dir.y) return { group, index: dir.y < 0 ? maxIndex(ctx.root, group, from) : 0 };
    return { group, index: pos.index };
  },
  /** @param {Pos} _from @param {Pos} to @returns {[string, object]} */
  toCommand(_from, to) {
    return ['placeQuestion', { questionId: to.id, sectionId: to.group, ...behind(this.model.section(to.group).questions, to) }];
  },
});

/** Move an option or row within its question; the group is the id of the question. */
export const itemGesture = listGesture('item', '.survey-builder__item-grip', {
  /** @param {Pos} _from @param {Pos} to @returns {[string, object]} */
  toCommand(_from, to) {
    const q = this.model.question(to.group);
    return ['placeItem', { questionId: q.id, itemId: to.id, ...behind(q.options ?? q.rows, to) }];
  },
});
