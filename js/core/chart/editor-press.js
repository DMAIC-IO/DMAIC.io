/**
 * D.Mike — press on a chart editor element (editor-press.js)
 *
 * A mousedown moves the focus, so the field focused before fires its `change`
 * between mousedown and click. If that edit rebuilt the editor at once, the
 * pressed element would be gone and the browser would drop the click. Work
 * that replaces editor elements therefore waits until the press is over.
 *
 * A press ends with mouseup; the held work runs in the next task, after the
 * click. Without a mouseup it ends when a native drag ends or when the mouse
 * moves with no button down. A pressed select shows its list beyond mouseup:
 * there the press ends with a choice, a key or when the select loses focus.
 */

/** Events that can end a press, observed on window in the capture phase. */
const END_EVENTS = ['mouseup', 'dragend', 'mousemove', 'change', 'keydown', 'blur'];

/**
 * Watch the presses on an editor panel.
 * @param {HTMLElement} panel
 * @returns {{ hold: (fn: () => void) => boolean, destroy: () => void }}
 *   `hold` keeps `fn` until the current press is over and returns true; with
 *   no press it returns false and the caller does the work itself. The same
 *   function is held once.
 */
export function watchEditorPress(panel) {
  /** @type {Element|null} */
  let pressed = null;
  /** @type {Set<() => void>} */
  const held = new Set();

  const flush = () => {
    if (pressed) return; // pressed again: the end of that press runs the work
    const run = [...held];
    held.clear();
    for (const fn of run) fn();
  };

  const stop = () => {
    pressed = null;
    for (const type of END_EVENTS) window.removeEventListener(type, onEvent, true);
  };

  /** @param {Event} e */
  function endsPress(e) {
    if (pressed?.tagName === 'SELECT') {
      return e.type === 'keydown' || ((e.type === 'change' || e.type === 'blur') && e.target === pressed);
    }
    return e.type === 'mouseup' || e.type === 'dragend' || (e.type === 'mousemove' && /** @type {MouseEvent} */ (e).buttons === 0);
  }

  /** @param {Event} e */
  function onEvent(e) {
    if (!endsPress(e)) return;
    stop();
    if (held.size) setTimeout(flush, 0);
  }

  /** @param {MouseEvent} e */
  const onDown = (e) => {
    if (e.button !== 0) return;
    const target = /** @type {Element} */ (e.target);
    pressed = target.closest('select') ?? target;
    for (const type of END_EVENTS) window.addEventListener(type, onEvent, true);
  };
  panel.addEventListener('mousedown', onDown, true);

  return {
    hold(fn) {
      if (!pressed) return false;
      held.add(fn);
      return true;
    },
    destroy() {
      stop();
      held.clear();
      panel.removeEventListener('mousedown', onDown, true);
    },
  };
}
