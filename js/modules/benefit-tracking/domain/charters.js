/**
 * D.Mike — Benefit tracking: the benefit texts of a project charter.
 *
 * The charter owns the estimate as free text; here it is only shown. Pure.
 */

/** @typedef {{ instanceId: string, title: string, hard: string, soft: string }} CharterText */

/** @param {unknown} v @returns {string} */
const text = (v) => (typeof v === 'string' ? v.trim() : '');

/**
 * The benefit texts from the `read()` of a charter; null when it has none.
 * @param {string} instanceId @param {string} title @param {unknown} read @returns {CharterText|null}
 */
export function charterText(instanceId, title, read) {
  const benefit = /** @type {any} */ (read)?.benefit;
  const hard = text(benefit?.hardSavings);
  const soft = text(benefit?.softSavings);
  return hard === '' && soft === '' ? null : { instanceId, title, hard, soft };
}
