/**
 * D.Mike — DoE Planner: reading a generated design (domain/design.js)
 *
 * Pure. The stored design keeps its actual matrix as text; every reader
 * takes the rows from `actualRows`, which gives numbers for continuous
 * factors and the level label for categorical ones. The model terms of a
 * design live here too, so the snapshot and the model compute them alike.
 */
import { defaultActiveTerms, mainTermId, parseTermId, designModelTerms, termValue } from '../../../engines/doe-terms.js';

/** Factor letter by index: 0 → A, 1 → B, … @param {number} i @returns {string} */
export const letter = (i) => String.fromCharCode(65 + i);

/** The three ways to close an EVOP phase. */
export const PHASE_DECISIONS = Object.freeze(['recenter', 'repeat', 'stop']);

/** Design types whose runs come from an optimality criterion. */
export const OPTIMAL_TYPES = Object.freeze(['dopt', 'aopt', 'gopt']);

/**
 * @param {{ designType: string }} model
 * @returns {boolean} the design type is optimal (dopt, aopt, gopt)
 */
export function isOptimal(model) {
  return OPTIMAL_TYPES.includes(model.designType);
}

/**
 * One cell of the actual matrix as the worksheet wants it.
 * @param {any} v stored cell (number or text)
 * @param {boolean} categorical the factor is categorical
 * @returns {number|string|null}
 */
function actualCell(v, categorical) {
  if (categorical) return v;
  if (typeof v === 'number') return v;
  if (v === null || v === undefined || v === '') return null;
  return Number(v);
}

/**
 * Rows of the actual matrix: numbers for continuous factors, level labels
 * for categorical ones. Works on numbers and on text cells alike.
 * @param {{ actualMatrix?: Array<Array<number|string>> }|null} design
 * @param {Array<{ kind?: string }>} factors
 * @returns {Array<Array<number|string|null>>} [] without a design
 */
export function actualRows(design, factors) {
  if (!design || !Array.isArray(design.actualMatrix)) return [];
  return design.actualMatrix.map((row) => row.map((v, fi) => actualCell(v, factors[fi]?.kind === 'categorical')));
}

/**
 * The active model terms of an optimal design, cleaned of unknown ids,
 * terms of missing factors and duplicates; the default terms when none
 * are set.
 * @param {{ factors: object[], options: { optimalActiveTerms?: string[]|null } }} model
 * @returns {string[]}
 */
export function activeTerms(model) {
  const k = model.factors.length;
  if (k < 1) return [];
  let list = model.options.optimalActiveTerms;
  if (!Array.isArray(list)) list = defaultActiveTerms(k);
  const seen = new Set();
  const cleaned = [];
  for (const id of list) {
    const parsed = parseTermId(id);
    if (!parsed) continue;
    if (parsed.factors.some((f) => f < 0 || f >= k)) continue;
    if (seen.has(id)) continue;
    seen.add(id);
    cleaned.push(id);
  }
  return cleaned;
}

/**
 * Whether a term is the same in all runs of each block, so that it cannot be
 * told from the differences between them. Center points are the same in every
 * block and do not count.
 * @param {string} id canonical term id
 * @param {{ codedMatrix: number[][], blockIds?: number[] }} design
 * @returns {boolean}
 */
function isConfounded(id, design) {
  if (parseTermId(id)?.kind !== 'ix') return false;
  /** @type {Map<number, number>} */
  const values = new Map();
  return design.codedMatrix.every((row, i) => {
    const value = termValue(id, row);
    const block = /** @type {number[]} */ (design.blockIds)[i];
    if (value === 0) return true;
    if (!values.has(block)) values.set(block, value);
    return values.get(block) === value;
  });
}

/**
 * The terms a design in split replicates can still estimate; all terms for
 * every other design.
 * @param {string[]} terms canonical term ids
 * @param {{ options?: any }} m planner model
 * @param {{ codedMatrix: number[][], blockIds?: number[] }} design
 * @returns {string[]}
 */
function withoutConfounded(terms, m, design) {
  if (!design.blockIds || !m.options || (m.options.blocksPerReplicate ?? 1) < 2) return terms;
  return terms.filter((id) => !isConfounded(id, design));
}

/**
 * Canonical model terms of a design. A Plackett-Burman design gets its main
 * effects only: its two-factor interactions are fully or partially aliased with them, so
 * they would inflate the variances and use up the error degrees of freedom.
 * Interactions given up to the blocks of a split replicate are left out.
 * @param {{ designType: string, factors: Array<{ kind?: string }>, options: object }} model
 * @param {{ codedMatrix: number[][] }} design
 * @returns {string[]}
 */
export function modelTerms(model, design) {
  return withoutConfounded(requestedTerms(model, design), model, design);
}

/**
 * The model terms of a design with the interactions given up to its blocks. Runs of another phase can still tell those.
 * @param {{ designType: string, factors: Array<{ kind?: string }>, options: object }} model
 * @param {{ codedMatrix: number[][] }} design
 * @returns {string[]}
 */
export function requestedTerms(model, design) {
  if (model.designType === 'pb') return model.factors.map((_f, i) => mainTermId(i));
  return designModelTerms(design.codedMatrix, {
    activeTerms: isOptimal(model) ? activeTerms(model) : undefined,
    categoricalFlags: model.factors.map((f) => f.kind === 'categorical'),
  });
}

/**
 * A stored Plackett-Burman design whose factor columns are correlated. Up to
 * v2.11.0 such designs were generated for 4-7, 12-15 and 24-47 factors.
 * @param {{ designType?: string, codedMatrix: number[][] }|null|undefined} design
 * @returns {boolean}
 */
export function correlatedPB(design) {
  if (!design || design.designType !== 'pb') return false;
  const { codedMatrix } = design;
  const k = codedMatrix[0]?.length ?? 0;
  for (let i = 0; i < k; i++) {
    for (let j = i + 1; j < k; j++) {
      if (codedMatrix.reduce((sum, row) => sum + row[i] * row[j], 0) !== 0) return true;
    }
  }
  return false;
}
