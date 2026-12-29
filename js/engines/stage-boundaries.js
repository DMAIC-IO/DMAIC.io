/**
 * D.Mike — stage boundaries of a control chart, read from text or from
 * the cells of a column. Pure; shared by the variables and the attribute
 * control chart.
 */

/**
 * The boundaries in a text: numbers separated by comma, semicolon or space,
 * read as whole numbers, only positive ones, ascending and without duplicates;
 * `[]` for an empty or unreadable text.
 * @param {unknown} text
 * @returns {number[]}
 */
export function parseStages(text) {
  if (!text || typeof text !== 'string') return [];
  /** @type {number[]} */
  const out = [];
  for (const part of text.split(/[,;\s]+/)) {
    if (!part) continue;
    const v = parseInt(part, 10);
    if (Number.isFinite(v) && v > 0) out.push(v);
  }
  return [...new Set(out)].sort((a, b) => a - b);
}

/**
 * The boundaries that take effect: only those inside the series (`0 < b < N`).
 * @param {unknown} stagesText
 * @param {number} N number of values
 * @returns {number[]}
 */
export function activeStages(stagesText, N) {
  return parseStages(stagesText).filter((b) => b > 0 && b < N);
}

/** @param {unknown} cell @returns {string} the stage name in a cell, `''` for an empty one */
const nameOf = (cell) => (cell === null || cell === undefined ? '' : String(cell).trim());

/**
 * The stages in the cells of a column, one cell per value: a new stage starts
 * at every change of the name, also when a name returns. An empty or missing
 * cell continues the stage above; empty cells before the first name are a stage
 * without a name.
 * @param {readonly unknown[]} cells
 * @param {number} length number of values
 * @returns {{ boundaries: number[], names: string[] }} last value of every stage but the last; one name per stage
 */
export function stagesOfCells(cells, length) {
  /** @type {number[]} */
  const boundaries = [];
  const names = [length > 0 ? nameOf(cells[0]) : ''];
  for (let i = 1; i < length; i++) {
    const name = nameOf(cells[i]);
    if (name === '' || name === names[names.length - 1]) continue;
    boundaries.push(i);
    names.push(name);
  }
  return { boundaries, names };
}
