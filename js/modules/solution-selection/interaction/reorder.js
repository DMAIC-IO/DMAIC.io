/**
 * D.Mike — Solution selection: reorder criteria and solutions.
 *
 * Criteria: group `criteria` at the `tbody`, a row per criterion with
 * `data-reorder-index` and `data-id`, dragged vertically at its grip.
 * Solutions: group `alternatives` at the header row, a `th` per solution,
 * dragged horizontally. Both groups are closed (`data-reorder-closed`), so a
 * row has no target in the header. The row and cell with the add buttons carry
 * no index.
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
 * A reorder gesture for one axis of the matrix.
 * @param {{ axis: 'x'|'y', handle: string, command: 'moveCriterion'|'moveAlternative', idParam: 'criterionId'|'alternativeId' }} opts
 * @returns {Readonly<any>} gesture from `defineGesture`
 */
function listGesture({ axis, handle, command, idParam }) {
  return defineGesture({
    kind: 'reorder',
    axis,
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

/** Drag a criterion row vertically. */
export const criterionReorder = listGesture({
  axis: 'y', handle: '.solution-selection__row-grip', command: 'moveCriterion', idParam: 'criterionId',
});

/** Drag a solution column horizontally. */
export const alternativeReorder = listGesture({
  axis: 'x', handle: '.solution-selection__col-grip', command: 'moveAlternative', idParam: 'alternativeId',
});
