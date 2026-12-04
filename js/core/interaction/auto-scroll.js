/**
 * Scrolling while dragging: a pointer at the edge of a scrolling container
 * scrolls it towards that edge, as far as the drag leads there.
 */

/** Width of the edge zone in px. */
const EDGE_ZONE = 30;
/** Fastest step per frame in px. */
const MAX_STEP = 20;

const AXES = [
  { at: 'x', start: 'left', end: 'right', overflow: 'overflowX', pos: 'scrollLeft', size: 'scrollWidth', view: 'clientWidth' },
  { at: 'y', start: 'top', end: 'bottom', overflow: 'overflowY', pos: 'scrollTop', size: 'scrollHeight', view: 'clientHeight' },
];

/**
 * One step: per axis the nearest scrolling ancestor with room towards the pointer.
 * @param {Element} el the handle
 * @param {{ x: number, y: number }} point pointer
 * @param {{ x: number, y: number }} origin press point
 * @returns {boolean} whether something scrolled
 */
export function scrollAtEdge(el, point, origin) {
  let moved = false;
  for (const a of AXES) {
    const p = point[a.at];
    const dir = Math.sign(p - origin[a.at]);
    for (let node = dir ? el.parentElement : null; node; node = node.parentElement) {
      if (node[a.size] <= node[a.view] || !/auto|scroll/.test(getComputedStyle(node)[a.overflow])) continue;
      const rect = node.getBoundingClientRect();
      const depth = dir > 0 ? p - (rect[a.end] - EDGE_ZONE) : rect[a.start] + EDGE_ZONE - p;
      if (depth <= 0) continue;
      const before = node[a.pos];
      node[a.pos] += dir * Math.min(MAX_STEP, Math.max(2, Math.round(depth / 2)));
      if (node[a.pos] !== before) { moved = true; break; }
    }
  }
  return moved;
}
