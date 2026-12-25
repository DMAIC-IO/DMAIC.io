/**
 * D.Mike — DoE Planner: what a stored fraction really is (designs/fraction.js)
 *
 * Pure. Up to 2.14.0 some fractions had a lower resolution than stated, because
 * the table of generators was wrong. A stored plan keeps its runs, so its
 * generators, aliases and resolution are read from the runs, never from the
 * table of today.
 */

/** Resolutions by name, position = length of the shortest defining word. */
const ROMAN = Object.freeze(['', '', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII']);

/**
 * The generators of a fraction, read from its runs. Order, replicates and
 * center points do not matter.
 * @param {number[][]} codedMatrix - coded runs of a 2^(k-p) design, the first k-p factors a full factorial
 * @param {number} p - number of generated factors
 * @returns {number[][]|null} per generated factor the base factors it is the product of; null for other runs
 */
export function fractionGenerators(codedMatrix, p) {
  const base = (codedMatrix[0]?.length ?? 0) - p;
  if (p < 1 || base < 1) return null;
  /** @type {Map<string, number[]>} */
  const runs = new Map();
  for (const row of codedMatrix) if (row.every((v) => Math.abs(v) === 1)) runs.set(row.slice(0, base).join(), row);
  if (runs.size !== 2 ** base) return null;
  const high = new Array(base).fill(1);
  const top = /** @type {number[]} */ (runs.get(high.join()));
  const generators = Array.from({ length: p }, (_, g) => high.flatMap((_v, i) => {
    const flipped = /** @type {number[]} */ (runs.get(high.map((v, j) => (j === i ? -1 : v)).join()));
    return flipped[base + g] === top[base + g] ? [] : [i];
  }));
  const holds = [...runs.values()].every((row) => generators.every((cols, g) =>
    row[base + g] === cols.reduce((v, c) => v * row[c], top[base + g])));
  return holds ? generators : null;
}

/** @param {number} mask @returns {number[]} positions of the set bits, ascending */
const factorsOf = (mask) => Array.from({ length: 32 - Math.clz32(mask) }, (_, f) => f).filter((f) => mask & (1 << f));

/**
 * All interactions that are constant over the design: the generators and
 * their products, 2^p - 1 in number.
 * @param {number[][]} generators - base factors per generated factor
 * @param {number} k - number of factors
 * @returns {number[][]} factor indices per interaction, short ones first
 */
export function definingWords(generators, k) {
  const base = k - generators.length;
  const masks = [0];
  generators.forEach((cols, g) => {
    const own = cols.reduce((m, c) => m | (1 << c), 1 << (base + g));
    masks.push(...masks.map((m) => m ^ own));
  });
  return masks.slice(1).map(factorsOf).sort(shortFirst);
}

/** @param {number[]} a @param {number[]} b @returns {number} order by length, then by factors */
const shortFirst = (a, b) => a.length - b.length || a.reduce((d, f, i) => d || f - b[i], 0);

/**
 * The interactions a term cannot be told apart from: its products with all defining words.
 * @param {number[]} term - factor indices
 * @param {number[][]} words - all defining words
 * @returns {number[][]} factor indices per interaction, short ones first
 */
export function aliasesOf(term, words) {
  return words.map((word) => [...term.filter((f) => !word.includes(f)), ...word.filter((f) => !term.includes(f))].sort((a, b) => a - b)).sort(shortFirst);
}

/**
 * The shortest interactions that are constant over the design. Their length is
 * the resolution; within each, every part is aliased with the rest.
 * @param {number[][]} generators - base factors per generated factor
 * @param {number} k - number of factors
 * @returns {number[][]} factor indices per interaction
 */
export function shortestWords(generators, k) {
  const words = definingWords(generators, k);
  return words.filter((w) => w.length === words[0].length);
}

/**
 * A stored fraction whose stated resolution is higher than its real one.
 * @param {{ designType?: string, codedMatrix: number[][], p: number, resolution: string }|null|undefined} design
 * @returns {{ stated: string, actual: string, words: number[][] }|null} with the shortest words; null for a correct plan and every other design
 */
export function overstatedResolution(design) {
  if (!design || design.designType !== 'frac') return null;
  const generators = fractionGenerators(design.codedMatrix, design.p);
  if (!generators) return null;
  const words = shortestWords(generators, design.codedMatrix[0].length);
  const actual = words[0].length;
  return actual < ROMAN.indexOf(design.resolution) ? { stated: design.resolution, actual: ROMAN[actual], words } : null;
}
