/**
 * D.Mike — stage boundaries of a control chart, read from text. Pure; shared by
 * the variables and the attribute control chart.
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
