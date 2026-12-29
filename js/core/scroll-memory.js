/**
 * D.Mike — Scroll positions of a view that leaves the DOM.
 *
 * A detached element has no scroll position, and the view is built anew on
 * return. So the positions are read before the view goes, each with the way to
 * its element, and set again as soon as the new view is tall enough: tables and
 * charts may arrive some frames after the first render.
 */

/** How long a restore waits for the content to grow. */
const RESTORE_LIMIT_MS = 2000;
/** What a user does to move the view; it ends a restore that still waits. */
const USER_MOVES = Object.freeze(['wheel', 'pointerdown', 'keydown', 'touchstart']);

/** @typedef {{ path: number[], tag: string, top: number, left: number }} ScrollMark */

/** @param {Element} el @param {Element} root @returns {number[]} child indexes from `root` down to `el` */
function pathTo(el, root) {
  const path = [];
  for (let at = el; at !== root; at = /** @type {Element} */ (at.parentElement)) {
    path.unshift([.../** @type {Element} */ (at.parentElement).children].indexOf(at));
  }
  return path;
}

/**
 * The scrolled elements of a view.
 * @param {HTMLElement} root attached and visible, else every position reads 0
 * @returns {ScrollMark[]}
 */
export function captureScroll(root) {
  return [root, ...root.querySelectorAll('*')]
    .filter((el) => el.scrollTop !== 0 || el.scrollLeft !== 0)
    .map((el) => ({ path: pathTo(el, root), tag: el.tagName, top: el.scrollTop, left: el.scrollLeft }));
}

/**
 * Set the positions, now and in the following frames until each one holds.
 * @param {HTMLElement} root
 * @param {ScrollMark[]} marks
 * @returns {{ pending: () => boolean, cancel: () => void }}
 */
export function restoreScroll(root, marks) {
  let open = [...marks];
  let frame = 0;
  const start = performance.now();
  const stop = () => {
    open = [];
    cancelAnimationFrame(frame);
    for (const type of USER_MOVES) root.removeEventListener(type, stop, true);
  };
  const apply = () => {
    open = open.filter(({ path, tag, top, left }) => {
      const el = path.reduce((/** @type {Element|undefined} */ at, i) => at?.children[i], root);
      if (el?.tagName !== tag) return true;
      el.scrollTop = top;
      el.scrollLeft = left;
      // Fractions are rounded by the browser.
      return Math.abs(el.scrollTop - top) > 1 || Math.abs(el.scrollLeft - left) > 1;
    });
    if (open.length === 0 || performance.now() - start > RESTORE_LIMIT_MS) stop();
    else frame = requestAnimationFrame(apply);
  };
  if (open.length > 0) {
    for (const type of USER_MOVES) root.addEventListener(type, stop, { capture: true, passive: true });
    apply();
  }
  return { pending: () => open.length > 0, cancel: stop };
}
