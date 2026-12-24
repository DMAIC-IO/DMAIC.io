/**
 * D.Mike — Risk register: the barriers written in a project charter.
 *
 * The charter owns the text; here it is only shown. Pure.
 */

/** @typedef {{ instanceId: string, title: string, text: string }} BarrierText */

/**
 * The barriers from the `read()` of a charter; null when it names none.
 * @param {string} instanceId @param {string} title @param {unknown} read @returns {BarrierText|null}
 */
export function barrierText(instanceId, title, read) {
  const barriers = /** @type {any} */ (read)?.barriers;
  const text = typeof barriers === 'string' ? barriers.trim() : '';
  return text === '' ? null : { instanceId, title, text };
}
