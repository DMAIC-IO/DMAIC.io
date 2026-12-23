/**
 * D.Mike — Data collection plan: reorder plan rows and categories.
 *
 * Groups `items` and `categories`, each at the `tbody` of its table, a row per
 * element with `data-reorder-index` and `data-id`, dragged vertically at its
 * grip. The row with the add button carries no index.
 *
 * The position holds the id of the dragged element beside group and index; the
 * command gets the id and the end index. Keyboard, announcement, abort and
 * rejection come from the core (core/interaction/).
 */
import { defineGesture } from '../../../core/interaction/define.js';
import { reorder as baseReorder } from '../../../core/interaction/gestures/reorder.js';

/**
 * @typedef {{ group: string, index: number, id: string }} Pick
 * @typedef {{ group: string, index: number }} Pos
 */

/**
 * A vertical reorder gesture for the rows of one table.
 * @param {{ handle: string, command: 'moveItem'|'moveCategory', idParam: 'itemId'|'categoryId' }} opts
 * @returns {Readonly<any>} gesture from `defineGesture`
 */
function rowGesture({ handle, command, idParam }) {
  return defineGesture({
    kind: 'reorder',
    axis: 'y',
    handle,
    /** @param {HTMLElement} el grip @returns {Pick} */
    start(el) {
      const id = /** @type {HTMLElement} */ (el.closest('[data-id]')).dataset.id ?? '';
      return { ...baseReorder.start(el), id };
    },
    /**
     * At its own place the start position itself, so the core sees "not moved".
     * @param {Pos} pos @param {object} ctx @param {Pick} from @returns {Pick|null}
     */
    clamp(pos, ctx, from) {
      const p = baseReorder.clamp(pos, ctx, from);
      if (!p) return null;
      return p.group === from.group && p.index === from.index ? from : { ...p, id: from.id };
    },
    /** @param {Pick|null} pos `null` clears the preview */
    preview(pos) {
      this.state.dropPreview = pos ? { group: pos.group, index: pos.index, id: pos.id } : null;
    },
    /** @param {Pick} from @param {Pos} to @returns {[string, object]} */
    toCommand(from, to) { return [command, { [idParam]: from.id, to: to.index }]; },
  });
}

/** Drag a row of the plan. */
export const itemReorder = rowGesture({ handle: '.data-collection-plan__item-grip', command: 'moveItem', idParam: 'itemId' });

/** Drag a category of the check sheet. */
export const categoryReorder = rowGesture({ handle: '.data-collection-plan__category-grip', command: 'moveCategory', idParam: 'categoryId' });
