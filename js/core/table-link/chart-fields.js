/**
 * D.Mike — Fields of "chart from table" (table-link/chart-fields.js)
 *
 * Chart type, label and value column for the target dialog. Texts are set via
 * textContent, never as HTML.
 */
import { cloneTemplate } from '../dom.js';
import { chartChoices } from './chart-stack.js';

/** Key of the inlined template. */
export const CHART_FIELDS_TEMPLATE = 'js/core/table-link/chart-fields.html';

/**
 * Fill a select; the current choice stays when it is still offered.
 * @param {HTMLSelectElement} select
 * @param {{ value: string, label: string }[]} options
 * @param {string} [preferred] the choice when the current one is gone
 * @returns {void}
 */
function fill(select, options, preferred) {
  const before = select.value;
  select.replaceChildren(...options.map(({ value, label }) => {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    return option;
  }));
  const wanted = [before, preferred].find((v) => options.some((o) => o.value === v));
  if (wanted !== undefined) select.value = wanted;
}

/**
 * @param {import('../table-export/descriptor.js').TableDescriptor} descriptor a table with at least one chart (`chartChoices`)
 * @param {{ t: (key: string, params?: object) => string }} i18n
 * @returns {{ node: HTMLElement, value: () => import('./chart-stack.js').ChartChoice }}
 */
export function chartFields(descriptor, i18n) {
  const node = /** @type {HTMLElement} */ (cloneTemplate(CHART_FIELDS_TEMPLATE).find((n) => n.nodeType === 1));
  for (const el of node.querySelectorAll('[data-text-key]')) el.textContent = i18n.t(String(el.getAttribute('data-text-key')));
  const [type, x, y] = /** @type {HTMLSelectElement[]} */ ([...node.querySelectorAll('select')]);
  const offers = chartChoices(descriptor);
  /** @param {import('../table-export/descriptor.js').TableColumn[]} columns */
  const options = (columns) => columns.map((c) => ({ value: String(c.key), label: c.label || String(c.key) }));

  const refresh = () => {
    const offer = offers.find((o) => o.module === type.value) ?? offers[0];
    const text = offer.x.find((c) => !offer.y.includes(c));
    fill(x, options(offer.x), text?.key);
    fill(y, options(offer.y.filter((c) => c.key !== x.value)));
  };
  fill(type, offers.map((o) => ({ value: o.module, label: i18n.t(`modules.${o.module}.name`) })));
  refresh();
  type.addEventListener('change', refresh);
  x.addEventListener('change', refresh);
  return { node, value: () => ({ module: type.value, x: x.value, y: y.value }) };
}
