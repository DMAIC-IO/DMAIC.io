/**
 * D.Mike — C&E matrix: taking over inputs and outputs from other modules.
 * Pure functions; the caller reads the source through the instance service.
 */

/**
 * @typedef {{ name: string }} Entry
 * @typedef {{ inputs: Entry[], outputs: Entry[] }} Entries
 * @typedef {import('./matrix.js').MatrixLike} MatrixLike
 */

/** Names as `addInput`/`addOutput` and the default matrix give them. */
const PLACEHOLDER = { inputs: /^Input \d+$/, outputs: /^Output \d+$/ };

/** Form in which two names count as the same. @param {string} name @returns {string} */
export const nameKey = (name) => name.trim().toLowerCase();

/** @param {unknown} column @returns {Entry[]} trimmed, without blanks and repeats */
function entriesOf(column) {
  if (!Array.isArray(column)) return [];
  const names = column.filter((x) => typeof x === 'string').map((x) => x.trim()).filter(Boolean);
  return names.filter((n, i) => names.findIndex((x) => nameKey(x) === nameKey(n)) === i).map((name) => ({ name }));
}

/**
 * The inputs (X) and outputs (Y) of a SIPOC.
 * @param {any} read `read()` of the SIPOC instance
 * @returns {Entries}
 */
export function entriesFromSipoc(read) {
  return { inputs: entriesOf(read?.columns?.inputs), outputs: entriesOf(read?.columns?.outputs) };
}

/**
 * The rows or columns that stay when entries are taken over: all but the
 * placeholders nobody has named, rated or weighted.
 * @param {MatrixLike} m @param {'inputs'|'outputs'} axis
 * @returns {any[]}
 */
export function keptItems(m, axis) {
  const rated = new Set(Object.keys(m.scores).map((key) => key.split(':')[axis === 'inputs' ? 0 : 1]));
  return m[axis].filter((/** @type {any} */ x) => !PLACEHOLDER[axis].test(x.name) || rated.has(x.id) || (x.weight ?? 1) !== 1);
}

/**
 * Whether the matrix already has a row or column of this name.
 * @param {MatrixLike} m @param {'inputs'|'outputs'} axis @param {string} name
 * @returns {boolean}
 */
export function isKnown(m, axis, name) {
  return keptItems(m, axis).some((x) => nameKey(x.name) === nameKey(name));
}
