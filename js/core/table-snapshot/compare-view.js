/**
 * D.Mike — Content of the comparison dialog (table-snapshot/compare-view.js)
 *
 * Today's table with the earlier value below each changed one. Texts are set
 * via textContent, never as HTML.
 */
import { cloneTemplate } from '../dom.js';
import { comparisonTexts } from './compare-texts.js';

/** Key of the inlined template. */
export const COMPARE_TEMPLATE = 'js/core/table-snapshot/compare.html';

/**
 * @param {string} tag @param {string} className @param {string} text
 * @returns {HTMLElement}
 */
function element(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  el.textContent = text;
  return el;
}

/**
 * @param {'th'|'td'} tag
 * @param {import('./compare-texts.js').ComparisonCell} cell
 * @returns {HTMLElement}
 */
function cellOf(tag, { text, before, state, modifier }) {
  const el = element(tag, modifier, text);
  if (before !== null) el.append(element('span', 'table-compare__before', before));
  if (state !== null) el.append(element('span', 'table-compare__state', state));
  return el;
}

/**
 * @param {{ snapshot: import('./snapshots.js').TableSnapshot, now: import('../table-export/descriptor.js').TableDescriptor,
 *   i18n: import('./compare-texts.js').I18n }} opts
 *   `now`: the table of today in the language of the state
 * @returns {HTMLElement}
 */
export function compareView({ snapshot, now, i18n }) {
  const node = /** @type {HTMLElement} */ (cloneTemplate(COMPARE_TEMPLATE).find((n) => n.nodeType === 1));
  const ref = (/** @type {string} */ name) => /** @type {HTMLElement} */ (node.querySelector(`[data-ref="${name}"]`));
  const { summary, notes, columns, rows } = comparisonTexts({ snapshot, now, i18n });
  ref('summary').textContent = summary;
  ref('summary').after(...notes.map((text) => element('p', 'table-compare__note', text)));
  if (rows.length === 0) { ref('scroll').remove(); return node; }

  ref('scroll').setAttribute('aria-label', now.title);
  /** @type {HTMLElement} */ (node.querySelector('thead tr')).append(...columns.map((c) => {
    const th = cellOf('th', c);
    th.setAttribute('scope', 'col');
    return th;
  }));
  const body = /** @type {HTMLTableSectionElement} */ (node.querySelector('tbody'));
  for (const row of rows) {
    const tr = body.insertRow();
    tr.className = row.modifier;
    tr.append(...row.cells.map((cell) => cellOf('td', cell)));
  }
  return node;
}
