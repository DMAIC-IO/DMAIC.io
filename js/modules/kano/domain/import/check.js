/**
 * D.Mike — Kano: rules of the command `importAnswers` (domain/import/check.js)
 */
import { requireForm, requireKnownId } from '../../../../core/validate.js';

/**
 * The first name of the form „Name (2)“ that is not taken.
 * @param {string} name @param {ReadonlySet<string>} taken @returns {string}
 */
export function numberedName(name, taken) {
  let n = 2;
  while (taken.has(`${name} (${n})`)) n += 1;
  return `${name} (${n})`;
}

/**
 * Rejects an import whose features or respondents are not clear.
 * @param {{ items: ReadonlyArray<{ id: string, label: string }> }} model
 * @param {ReadonlyArray<{ id?: string, label?: string }>} items
 * @param {ReadonlyArray<{ name: string, answers: ReadonlyArray<object> }>} respondents
 */
export function checkImport(model, items, respondents) {
  const known = model.items.map((i) => i.id);
  const labels = new Set(model.items.map((i) => i.label.trim()));
  const seen = new Set();
  for (const [i, { id, label }] of items.entries()) {
    requireForm(`items[${i}]`, items[i], (id === undefined) !== (label === undefined), 'either the id of an item or the label of a new one');
    if (id !== undefined) requireKnownId(`items[${i}].id`, id, known);
    else requireForm(`items[${i}].label`, label, !labels.has(/** @type {string} */ (label)), 'a label no item has yet; use the id of that item');
    requireForm(`items[${i}]`, items[i], !seen.has(id ?? label), 'each item once');
    seen.add(id ?? label);
  }
  const names = new Set();
  for (const [i, { name, answers }] of respondents.entries()) {
    requireForm(`respondents[${i}].name`, name, !names.has(name), 'each name once');
    requireForm(`respondents[${i}].answers`, answers, answers.length === items.length, `a list of ${items.length}, one per item`);
    names.add(name);
  }
}
