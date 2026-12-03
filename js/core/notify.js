import { icon } from './icon.js';

/** Lifetime of a plain toast and of one carrying an action button. */
const TOAST_MS = 4000;
const ACTION_TOAST_MS = 10000;

/**
 * @typedef {{ label: string, onClick: () => void }} ToastAction
 */

/**
 * D.Mike — Toast notification helper.
 * Appends a transient toast to #toast-container; auto-removes after 4 s, or
 * after 10 s when it carries an action button.
 *
 * @param {string} message - Text to display (plain — never glue a glyph onto
 *   this string; use `iconName` instead so the icon stays a real element and
 *   the toast text stays pure typography).
 * @param {'info'|'success'|'warning'|'error'} [type='info'] - Toast style.
 * @param {string|null} [iconName=null] - Semantic icon name (e.g. 'status.ok')
 *   rendered before the message. Omit for a text-only toast — existing callers
 *   that pass no icon keep working exactly as before.
 * @param {{ action?: ToastAction, actions?: ToastAction[], persistent?: boolean, duration?: number }} [options] -
 *   `action`/`actions` render buttons after the message; a click removes the
 *   toast and calls `onClick`. A `persistent` toast stays until the caller
 *   removes it, also after a click. `duration`: lifetime in ms.
 * @returns {HTMLElement|undefined} the toast
 */
export function notify(message, type = 'info', iconName = null, { action, actions = action ? [action] : [], persistent = false, duration = actions.length ? ACTION_TOAST_MS : TOAST_MS } = {}) {
  const container = document.getElementById('toast-container');
  if (!container) return undefined;
  const toast = document.createElement('div');
  toast.className = `toast toast--${type}`;
  if (persistent) {
    toast.classList.add('toast--persistent');
    toast.setAttribute('role', 'alert');
  }
  if (iconName) toast.append(icon(iconName, { size: 'sm' }));
  toast.append(document.createTextNode(message));
  for (const { label, onClick } of actions) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'toast__action';
    button.textContent = label;
    button.addEventListener('click', () => {
      if (!persistent) toast.remove();
      onClick();
    });
    toast.append(button);
  }
  container.append(toast);
  if (!persistent) setTimeout(() => toast.remove(), duration);
  return toast;
}
