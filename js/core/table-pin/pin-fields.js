/**
 * D.Mike — Fields of "to dashboard" (table-pin/pin-fields.js)
 *
 * The whole table or a single value, for the latter its row and column, and
 * the remembered state to compare with.
 * Texts are set via textContent, never as HTML.
 */
import { cloneTemplate } from '../dom.js';
import { formatNumber } from '../number-format.js';
import { rowName } from './pins.js';

/** Key of the inlined template. */
export const PIN_FIELDS_TEMPLATE = 'js/core/table-pin/pin-fields.html';

/**
 * @param {HTMLSelectElement} select
 * @param {string[]} labels the value of an option is its index
 * @returns {void}
 */
function fill(select, labels) {
  select.replaceChildren(...labels.map((label, i) => {
    const option = document.createElement('option');
    option.value = String(i);
    option.textContent = label;
    return option;
  }));
}

/**
 * @param {{ title: string, choices: ReturnType<typeof import('./pins.js').valueChoices>, states?: { id: string, label: string }[],
 *   i18n: { t: (key: string, params?: object) => string, getLanguage: () => string } }} opts
 *   `choices`: null when only the whole table can be pinned; `states`: remembered states to compare with
 * @returns {{ node: HTMLElement, value: () => import('./pins.js').ValueChoice|null, compare: () => string|null }}
 *   `value()` is null for the whole table, `compare()` without a comparison
 */
export function pinFields({ title, choices, states = [], i18n }) {
  const { rows, columns } = choices ?? { rows: [], columns: [] };
  const node = /** @type {HTMLElement} */ (cloneTemplate(PIN_FIELDS_TEMPLATE).find((n) => n.nodeType === 1));
  for (const el of node.querySelectorAll('[data-text-key]')) el.textContent = i18n.t(String(el.getAttribute('data-text-key')));
  /** @type {HTMLElement} */ (node.querySelector('legend')).textContent = title;
  const [row, column, compare] = /** @type {HTMLSelectElement[]} */ ([...node.querySelectorAll('select')]);
  const text = (/** @type {any} */ v) => (typeof v === 'number' ? formatNumber(v, i18n.getLanguage()) : String(v));
  fill(row, rows.map((r) => rowName(r, text)));
  fill(column, columns.map((c) => c.label || String(c.key)));
  fill(compare, [i18n.t('common.tableExport.pin.compareNone'), ...states.map((s) => s.label)]);

  const ref = (/** @type {string} */ name) => /** @type {HTMLElement} */ (node.querySelector(`[data-ref="${name}"]`));
  const single = () => /** @type {HTMLInputElement} */ (node.querySelector('input[value="value"]')).checked;
  const refresh = () => {
    // A table that always has one row leaves nothing to choose there.
    ref('row').hidden = !single() || rowName(rows[0]) === '';
    ref('column').hidden = !single();
  };
  ref('what').hidden = !choices;
  ref('compare').hidden = states.length === 0;
  ref('what').addEventListener('change', refresh);
  refresh();
  return {
    node,
    value: () => (single() ? { row: rows[Number(row.value)], column: String(columns[Number(column.value)].key) } : null),
    compare: () => states[Number(compare.value) - 1]?.id ?? null,
  };
}
