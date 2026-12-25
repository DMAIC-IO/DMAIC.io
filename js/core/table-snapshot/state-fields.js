/**
 * D.Mike — Fields for states (table-snapshot/state-fields.js)
 *
 * The name of a state in a small dialog of its own, and the choice between
 * several states. Texts are set via textContent, never as HTML.
 */
import { cloneTemplate } from '../dom.js';
import { stateLabel } from './compare-texts.js';
import { MAX_NAME } from './snapshots.js';

/** Keys of the inlined templates. */
export const NAME_TEMPLATE = 'js/core/table-snapshot/state-name.html';
export const CHOICE_TEMPLATE = 'js/core/table-snapshot/state-choice.html';

/** @param {string} template @param {{ t: (key: string) => string }} i18n @returns {HTMLElement} */
function fieldOf(template, i18n) {
  const node = /** @type {HTMLElement} */ (cloneTemplate(template).find((n) => n.nodeType === 1));
  const label = /** @type {HTMLElement} */ (node.querySelector('[data-text-key]'));
  label.textContent = i18n.t(String(label.getAttribute('data-text-key')));
  return node;
}

/**
 * Ask for the name or comment of a state.
 * @param {{ ui: any, title: string, confirmLabel: string, name?: string }} opts
 * @returns {Promise<string|null>} trimmed, possibly empty; null when cancelled
 */
export async function askStateName({ ui, title, confirmLabel, name = '' }) {
  const node = fieldOf(NAME_TEMPLATE, ui.i18n);
  const input = /** @type {HTMLInputElement} */ (node.querySelector('input'));
  input.maxLength = MAX_NAME;
  input.value = name;
  const ok = await ui.dialog.form({
    title, content: node, confirmLabel,
    onMount: (/** @type {HTMLElement} */ _body, /** @type {{ confirm: () => void }} */ api) => {
      input.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || e.isComposing) return;
        e.preventDefault();
        api.confirm();
      });
      input.focus();
      input.select();
    },
  });
  return ok === true ? input.value.trim() : null;
}

/**
 * The choice between several states.
 * @param {{ i18n: any, snapshots: import('./snapshots.js').TableSnapshot[], onChoose: (id: string) => void }} opts
 * @returns {{ node: HTMLElement, select: (id: string) => void, relabel: (snapshot: { id: string, date: string, name?: string }) => void }}
 */
export function stateChoice({ i18n, snapshots, onChoose }) {
  const node = fieldOf(CHOICE_TEMPLATE, i18n);
  const select = /** @type {HTMLSelectElement} */ (node.querySelector('select'));
  const label = (/** @type {{ date: string, name?: string }} */ s) => stateLabel(s, i18n.getLanguage());
  select.append(...snapshots.map((s) => new Option(label(s), s.id)));
  select.addEventListener('change', () => onChoose(select.value));
  return {
    node,
    select(id) { select.value = id; },
    relabel(snapshot) {
      for (const option of select.options) if (option.value === snapshot.id) option.textContent = label(snapshot);
    },
  };
}
