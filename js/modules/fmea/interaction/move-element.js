/**
 * D.Mike — FMEA: move an element of the structure (gesture `reorder`).
 *
 * The table is one group (`data-reorder-group`), each element a `tbody` with
 * `data-reorder-index` and `data-id`; its functions lie inside. The table shows
 * a tree, so a position is a gap between two rows and a level:
 * `{ group, index, level, id }`. `index` counts the rows without the moved
 * element and what lies below it; both stay together. The neighbours of the gap
 * limit the level (`levelsAt`), and gap and level give the new parent and the
 * sibling behind (`placeAt`).
 *
 * Pointer: up and down choose the gap, left and right the level, one per
 * indentation width. Keyboard: ↑/↓ the next gap that allows the level, ←/→ the
 * level at the same gap. Everything else comes from core/interaction/.
 */
import { defineGesture } from '../../../core/interaction/define.js';
import { reorder, groupsOf, itemsOf } from '../../../core/interaction/gestures/reorder.js';
import { structureRows, subtreeIds, levelsAt, placeAt } from '../domain/structure.js';

/**
 * @typedef {object} ElementPos
 * @property {string} group
 * @property {number} index gap in the rows without the moved ones
 * @property {number} level
 * @property {string} id the moved element
 */

/**
 * The rows without an element and everything below it.
 * @param {ReadonlyArray<any>} elements @param {string} id
 * @returns {import('../domain/structure.js').StructureRow[]}
 */
export function rowsWithout(elements, id) {
  const moved = subtreeIds(elements, id);
  return structureRows(elements).filter((r) => !moved.has(r.element.id));
}

/** Width of one level in the table; the spacing token is in whole px. @param {Element} root @returns {number} */
function indentOf(root) {
  return parseInt(getComputedStyle(root).getPropertyValue('--spacing-lg'), 10) || 24;
}

export const moveElementGesture = defineGesture({
  kind: 'reorder',
  axis: 'y',
  handle: '.fmea__element-grip',

  /** @param {HTMLElement} el grip @returns {ElementPos} */
  start(el) {
    const id = /** @type {HTMLElement} */ (el.closest('[data-id]')).dataset.id ?? '';
    const rows = structureRows(this.model.elements);
    const index = rows.findIndex((r) => r.element.id === id);
    return { group: reorder.start(el).group, index, level: rows[index].level, id };
  },

  /**
   * @param {{ x: number, y: number }} point @param {any} ctx @param {ElementPos} from
   * @returns {ElementPos|null} null above or below the table
   */
  locate(point, ctx, from) {
    const group = groupsOf(ctx.root).find((g) => g.dataset.reorderGroup === from.group);
    if (!group) return null;
    const box = group.getBoundingClientRect();
    if (point.y < box.top || point.y >= box.bottom) return null;
    const moved = subtreeIds(this.model.elements, from.id);
    const items = itemsOf(group);
    const at = ctx.listIndexAt(items, point);
    const index = items.slice(0, at).filter((item) => !moved.has(item.dataset.id ?? '')).length;
    return { ...from, index, level: from.level + Math.round((point.x - ctx.origin.x) / indentOf(ctx.root)) };
  },

  /**
   * @param {ElementPos} pos @param {{ x: number, y: number }} dir
   * @returns {ElementPos|null}
   */
  step(pos, dir) {
    if (dir.x) return { ...pos, level: pos.level + dir.x };
    const rows = rowsWithout(this.model.elements, pos.id);
    for (let index = pos.index + dir.y; index >= 0 && index <= rows.length; index += dir.y) {
      const { min, max } = levelsAt(rows, index);
      if (pos.level >= min && pos.level <= max) return { ...pos, index };
    }
    return null;
  },

  /** The level within what the gap allows. @param {ElementPos} pos @returns {ElementPos} */
  clamp(pos) {
    const { min, max } = levelsAt(rowsWithout(this.model.elements, pos.id), pos.index);
    return { ...pos, level: Math.max(min, Math.min(pos.level, max)) };
  },

  /** @param {ElementPos|null} pos null ends the preview */
  preview(pos) {
    this.state.elementDrag = pos ? { id: pos.id, index: pos.index, level: pos.level } : null;
  },

  /**
   * The new parent and the position among its children.
   * @param {ElementPos} pos @param {(key: string, params?: object) => string} t
   * @returns {string}
   */
  announce(pos, t) {
    const rows = rowsWithout(this.model.elements, pos.id);
    const { parentId, beforeId } = placeAt(rows, pos.index, pos.level);
    const siblings = rows.filter((r) => r.element.parentId === parentId).map((r) => r.element.id);
    const parent = rows.find((r) => r.element.id === parentId)?.element;
    return t('common.gesture.positionInGroup', {
      group: parent ? parent.name || this.t('unnamedElement') : this.t('topLevel'),
      pos: (beforeId === '' ? siblings.length : siblings.indexOf(beforeId)) + 1,
      total: siblings.length + 1,
    });
  },

  /** @param {ElementPos} from @param {ElementPos} to @returns {[string, object]} */
  toCommand(from, to) {
    return ['placeElement', { elementId: from.id, ...placeAt(rowsWithout(this.model.elements, from.id), to.index, to.level) }];
  },
});
