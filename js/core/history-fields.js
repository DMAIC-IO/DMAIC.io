/**
 * D.Mike — history steps from form controls (history-fields.js)
 *
 * Decides from the events in a module's container which changes belong to one
 * step of its `ModuleHistory`:
 * - Typing in a text field is one step until the field is left.
 * - A choice in a list, box or slider is one step, although the focus stays.
 * - Anything else that changes the model while a field has the focus (Enter in
 *   a form, a key command, a drag) is a step of its own.
 */
import { isTextEditTarget } from './edit-target.js';

const FIELD = 'input, textarea, select, [contenteditable]';
/** Events that may run a command; an edit of the field itself follows as `input` or `change`. */
const ACTIONS = ['keydown', 'pointerup', 'click', 'submit', 'drop'];

/**
 * @param {HTMLElement} container
 * @param {{
 *   history: Pick<import('./module-history.js').ModuleHistory, 'begin'|'end'|'isOpen'>,
 *   settle: () => void,
 *   held: () => boolean,
 *   onClose: () => void,
 * }} deps `settle` records a change the history has not seen yet; while `held`
 *   returns true, someone else owns the open step
 * @returns {{ split: () => void, detach: () => void }} `split`: call before recording a change
 */
export function trackFieldSteps(container, { history, settle, held, onClose }) {
  /** @type {Element|null} the control whose edits the open step collects */
  let field = null;
  /** The choice in `field` is complete: what follows is a new step. */
  let chosen = false;
  /** The last event was not an edit of `field`. */
  let acting = false;

  const onAction = () => { acting = true; };

  const close = () => {
    settle();
    history.end();
    field = null;
    onClose();
  };

  /** @param {Event} e */
  const onEdit = (e) => {
    const t = e.target;
    if (!(t instanceof Element) || !t.matches(FIELD)) { acting = true; return; }
    if (held()) return;
    if (t !== field || chosen || !history.isOpen) {
      settle();
      history.end();
      history.begin();
    }
    field = t;
    chosen = e.type === 'change' && !isTextEditTarget(t);
    acting = false;
    // After the handlers of this event have run the step is done.
    if (chosen) setTimeout(() => { if (chosen && field === t && !held()) close(); });
  };

  // What the field writes when it is left belongs to the typing; what an
  // action (Enter) changed just before does not.
  /** @param {Event} e */
  const onBlur = (e) => {
    if (e.target !== field) return;
    if (acting) settle();
    acting = false;
  };

  const onLeave = () => { if (field && !held()) close(); };

  for (const type of ACTIONS) container.addEventListener(type, onAction, true);
  container.addEventListener('input', onEdit, true);
  container.addEventListener('change', onEdit, true);
  container.addEventListener('blur', onBlur, true);
  container.addEventListener('focusout', onLeave);

  return {
    split() {
      if (held() || !history.isOpen) return;
      if (acting || !field?.isConnected) history.end();
    },
    detach() {
      for (const type of ACTIONS) container.removeEventListener(type, onAction, true);
      container.removeEventListener('input', onEdit, true);
      container.removeEventListener('change', onEdit, true);
      container.removeEventListener('blur', onBlur, true);
      container.removeEventListener('focusout', onLeave);
    },
  };
}
