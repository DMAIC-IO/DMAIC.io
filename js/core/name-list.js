/**
 * D.Mike — names for a message: the first ones spelled out, the rest counted.
 */

/** Most names spelled out. */
const MAX_NAMES = 10;

/**
 * @param {readonly string[]} names
 * @returns {string}
 */
export function nameList(names) {
  const more = names.length > MAX_NAMES ? `, … (+${names.length - MAX_NAMES})` : '';
  return names.slice(0, MAX_NAMES).join(', ') + more;
}
