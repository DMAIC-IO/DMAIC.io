/**
 * D.Mike — C&E matrix: taking over inputs and outputs from other modules.
 * Pure functions; the caller reads the source through the instance service.
 */

/**
 * @typedef {{ name: string, step?: string }} Entry
 * @typedef {{ inputs: Entry[], outputs: Entry[] }} Entries
 * @typedef {import('./matrix.js').MatrixLike} MatrixLike
 */

/** Names as `addInput`/`addOutput` and the default matrix give them. */
const PLACEHOLDER = { inputs: /^Input \d+$/, outputs: /^Output \d+$/ };

/** Form in which two names count as the same. @param {string} name @returns {string} */
const nameKey = (name) => name.trim().toLowerCase();

/**
 * Two entries with the same key are the same row: name and process step.
 * @param {Entry} x @returns {string}
 */
export const entryKey = (x) => `${nameKey(x.name)}\n${nameKey(x.step ?? '')}`;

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
 * The inputs of a process map with their step ("01 Take the order"), and the
 * outputs of its steps, each name once.
 * @param {any} read `read()` of the process map instance
 * @returns {Entries}
 */
export function entriesFromProcessMap(read) {
  const steps = Array.isArray(read?.steps) ? read.steps : [];
  /** @param {any} items */
  const names = (items) => entriesOf(Array.isArray(items) ? items.map((x) => x?.name) : []);
  return {
    inputs: steps.flatMap((/** @type {any} */ s, /** @type {number} */ i) => {
      const step = `${String(i + 1).padStart(2, '0')} ${typeof s?.title === 'string' ? s.title.trim() : ''}`.trim();
      return names(s?.inputs).map(({ name }) => ({ name, step }));
    }),
    outputs: entriesOf(steps.flatMap((/** @type {any} */ s) => names(s?.outputs).map((x) => x.name))),
  };
}

/**
 * Whether the matrix already has this entry: `'same'` with the same process
 * step, `'name'` with another step or none, else `null`.
 * @param {MatrixLike} m @param {'inputs'|'outputs'} axis @param {Entry} entry
 * @returns {'same'|'name'|null}
 */
export function knownAs(m, axis, entry) {
  const alike = keptItems(m, axis).filter((x) => nameKey(x.name) === nameKey(entry.name));
  if (alike.some((x) => entryKey(x) === entryKey(entry))) return 'same';
  return alike.length > 0 ? 'name' : null;
}
