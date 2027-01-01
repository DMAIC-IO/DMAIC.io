/**
 * D.Mike — DoE Planner: generating a design (domain/generate.js)
 *
 * Pure. The design for a configuration: from the engine, or for an
 * optimal design on a source worksheet, the measured runs of the source
 * followed by the optimal runs added to them. The actual matrix comes
 * back as text, the stored form of a design. A seed of 0 lets the engine
 * derive its seed from the configuration.
 */
import { createRng, generateDesign, augmentOptimalDesign, minRunsForTerms } from '../../../engines/doe-planner-engine.js';
import { groupedOptimalDesign, groupedOrder } from '../../../engines/grouped-optimal-engine.js';
import { parseTermId } from '../../../engines/doe-terms.js';
import { addedGroups, layoutOf } from './optimal-groups.js';
import optimal from './designs/optimal.js';
import taguchiType from './designs/taguchi.js';
import { activeTerms, isOptimal } from './design.js';
import { hardFactors } from './split-plot.js';
import { codedToActualRows } from './runtable.js';

/**
 * The measured rows of a source worksheet, as the viewmodel reads them.
 * @typedef {object} DesignSource
 * @property {number[][]} codedMatrix coded factor values per valid row
 * @property {string[][]} actualRows actual values per valid row, as text
 * @property {Array<Array<number|null>>} responseValues per response, one value per valid row
 * @property {number} rowCount valid rows
 * @property {number} [sheetRowCount] all rows of the source sheet
 */

/** Coded levels a continuous factor with a square in the model may take between its two. */
const INNER_LEVELS = Object.freeze([-1, -0.5, 0, 0.5, 1]);

/**
 * What the search of a grouped design takes from the plan. The assumed variance ratio is not part of it: it is
 * about the power, and optimal designs hardly depend on it.
 * @param {any} m planner model of an optimal type
 * @returns {{ terms: string[], criterion: any, levels: number[][], hard: number[], seed: number, forbiddenVertices: any }}
 */
function searchOf(m) {
  const terms = activeTerms(m);
  const squared = new Set(terms.flatMap((id) => { const t = parseTermId(id); return t?.kind === 'quad' ? t.factors : []; }));
  return {
    terms,
    criterion: m.designType,
    levels: m.factors.map((/** @type {any} */ f, /** @type {number} */ i) => {
      const n = f.levels.length;
      if (n === 2 && f.kind !== 'categorical' && squared.has(i)) return [...INNER_LEVELS];
      return Array.from({ length: n }, (_v, l) => -1 + (2 * l) / (n - 1));
    }),
    hard: hardFactors(m),
    seed: m.seed || 1,
    forbiddenVertices: m.options.forbiddenVertices,
  };
}

/** @param {any} m planner model @returns {boolean} an optimal design whose search has to know whole plots or blocks */
const isGrouped = (m) => isOptimal(m) && (hardFactors(m).length > 0 || (m.options.blocksPerReplicate ?? 1) > 1);

/**
 * A G-optimal design is judged over the whole design space, which only the search for grouped designs does; without
 * groups every run is a group of its own.
 * @param {any} m planner model
 * @returns {boolean}
 */
const isSpaceJudged = (m) => m.designType === 'gopt';

/** @param {any} m planner model @returns {{ designSpaceSearch?: true }} the mark that tells such a design from those of older versions */
const searchMark = (m) => (isSpaceJudged(m) ? { designSpaceSearch: true } : {});

/**
 * An optimal design with whole plots or several blocks per replicate, or a G-optimal one.
 * @param {any} m planner model
 * @returns {object} the design without its signature
 */
function groupedDesign(m) {
  const o = m.options;
  const hard = hardFactors(m);
  const runs = o.optimalRuns || optimal.minRuns(m);
  const { plotOf, blockOf } = layoutOf(m, runs);
  const base = groupedOptimalDesign({ ...searchOf(m), plotOf, blockOf });
  const replicates = o.replicates;
  const [plots, split] = [Math.max(...plotOf), Math.max(...blockOf)];
  const inBlocks = split > 1 || (o.blockReplicates === true && replicates > 1);
  const all = Array.from({ length: replicates }, (_v, r) => base.map((row, i) => ({
    row, std: i + 1, replicate: r + 1, plot: r * plots + plotOf[i], block: inBlocks ? r * split + blockOf[i] : 1,
  })));
  const rng = o.randomize ? createRng(m.seed || 1) : null;
  // In blocks one replicate follows the other, so stopping early leaves complete ones.
  /** @type {typeof all[0]} */
  const made = [];
  /** @type {number[]} */
  const plotIds = [];
  /** @type {number[]} */
  const blockIds = [];
  (inBlocks ? all : [all.flat()]).forEach((part, r) => {
    const groups = groupedOrder(part.map((x) => x.plot), part.map((x) => x.block), rng);
    made.push(...groups.order.map((i) => part[i]));
    plotIds.push(...groups.plotIds.map((p) => r * plots + p));
    blockIds.push(...groups.blockIds.map((b) => r * split + b));
  });
  const coded = made.map((x) => [...x.row]);
  return {
    codedMatrix: coded,
    actualMatrix: asText(codedToActualRows(coded, m.factors)),
    stdOrder: made.map((x) => x.std),
    runOrder: made.map((_x, i) => i + 1),
    replicateIds: made.map((x) => x.replicate),
    resolution: optimal.resolution(m),
    p: 0,
    designType: m.designType,
    ...(hard.length > 0 ? { wholePlotIds: plotIds } : {}),
    ...(inBlocks ? { blockIds } : {}),
    ...searchMark(m),
  };
}

/**
 * @param {Array<Array<number|string|null>>} rows
 * @returns {string[][]} every cell as text
 */
const asText = (rows) => rows.map((row) => row.map((v) => (v === null || v === undefined ? '' : String(v))));

/**
 * The design of an optimal type on top of the rows of a source worksheet.
 * New runs: the requested ones, at least as many as the model terms still need.
 * @param {any} m planner model
 * @param {DesignSource} source
 * @returns {object} the design without its signature
 */
export function designFromSource(m, source) {
  const factors = m.factors;
  const k = factors.length;
  const terms = activeTerms(m);
  const minR = minRunsForTerms(terms);
  const rows = source.rowCount;
  const grouped = isGrouped(m);
  const addRuns = Math.max(m.options.optimalRuns || 0, grouped ? optimal.minNewRuns(m, { sourceRowCount: rows }) : Math.max(0, minR - rows));
  // The measured rows are the first block, the new runs the ones after it.
  const added = grouped ? layoutOf(m, addRuns, m.options.blocksPerReplicate - 1).blockOf.map((b) => b + 1) : [];
  const blockIds = [...new Array(rows).fill(1), ...added];
  let newCoded = [];
  let newRows = [];
  if (addRuns > 0 && (grouped || isSpaceJudged(m))) {
    newCoded = groupedOptimalDesign({
      ...searchOf(m), fixedRows: source.codedMatrix, blockOf: grouped ? blockIds : new Array(rows + addRuns).fill(1), plotOf: Array.from({ length: rows + addRuns }, (_v, i) => i + 1),
    }).slice(rows);
    newRows = codedToActualRows(newCoded, factors);
  } else if (addRuns > 0) {
    /** @type {any} the engine's JSDoc predates term lists */
    const opts = {
      terms,
      levelCounts: factors.map((f) => f.levels.length),
      categoricalFlags: factors.map((f) => f.kind === 'categorical'),
      seed: m.seed || 1,
      forbiddenVertices: m.options.forbiddenVertices,
    };
    newCoded = augmentOptimalDesign(source.codedMatrix, k, addRuns, m.designType, opts);
    newRows = codedToActualRows(newCoded, factors);
  }
  const total = rows + addRuns;
  return {
    codedMatrix: [...source.codedMatrix.map((r) => [...r]), ...newCoded],
    actualMatrix: [...asText(source.actualRows), ...asText(newRows)],
    stdOrder: Array.from({ length: total }, (_, i) => i + 1),
    runOrder: Array.from({ length: total }, (_, i) => i + 1),
    replicateIds: new Array(total).fill(1),
    resolution: optimal.resolution(m),
    p: minR,
    designType: m.designType,
    sourceResponseSeeds: source.responseValues.map((col) => [...col]),
    sourceRowCount: rows,
    ...(grouped ? { blockIds } : {}),
    ...searchMark(m),
  };
}

/**
 * The design for the configuration, without its signature.
 * @param {any} m planner model
 * @param {DesignSource|null} source the source rows of an optimal design on a source worksheet
 * @returns {object}
 * @throws {Error} when the engine cannot make the design
 */
export function designFor(m, source) {
  if (source) return designFromSource(m, source);
  if (isGrouped(m) || isSpaceJudged(m)) return groupedDesign(m);
  const o = m.options;
  const opt = isOptimal(m);
  /** @type {any} the engine's JSDoc predates term lists and forbidden combinations */
  const opts = {
    designType: m.designType,
    selectedRes: m.selectedRes,
    randomize: o.randomize,
    centerPoints: o.centerPoints,
    replicates: o.replicates,
    blockReplicates: o.blockReplicates === true,
    blocksPerReplicate: o.blocksPerReplicate,
    partialConfounding: o.partialConfounding === true,
    alphaType: o.alphaType,
    ccdCenterPoints: o.ccdCenterPoints,
    bbCenterPoints: o.bbCenterPoints,
    taguchiArray: m.designType === 'taguchi' ? /** @type {any} */ (taguchiType).selected(m) : undefined,
    optimalRuns: o.optimalRuns || undefined,
    optimalActiveTerms: opt ? activeTerms(m) : undefined,
    forbiddenVertices: o.forbiddenVertices,
    hardToChange: hardFactors(m),
    seed: m.seed === 0 ? undefined : m.seed,
  };
  const d = generateDesign(m.factors, opts);
  return {
    codedMatrix: d.codedMatrix,
    actualMatrix: asText(d.actualMatrix),
    stdOrder: d.stdOrder,
    runOrder: d.runOrder,
    replicateIds: d.replicateIds,
    resolution: d.resolution,
    p: d.p,
    designType: d.designType,
    ...(d.wholePlotIds ? { wholePlotIds: d.wholePlotIds } : {}),
    ...(d.blockIds ? { blockIds: d.blockIds } : {}),
  };
}

/**
 * New optimal runs for the current design: the engine adds them to the
 * design's coded rows with the plan's terms, forbidden combinations and
 * seed (`seed || 1`, so the same plan gives the same runs). In a design in
 * whole plots or blocks they form new ones (`addedGroups`).
 * @param {any} m planner model with a design of an optimal type
 * @param {number} count new runs, at least 1
 * @returns {number[][]} coded rows of the new runs
 * @throws {Error} when the engine cannot add the runs
 */
export function augmentRows(m, count) {
  const factors = m.factors;
  const { codedMatrix, wholePlotIds, blockIds } = m.design;
  if (wholePlotIds || blockIds || isSpaceJudged(m)) {
    const added = addedGroups(m, count);
    const total = codedMatrix.length + count;
    // Without whole plots every run is its own, without blocks all runs are in one.
    const plotOf = wholePlotIds ? [...wholePlotIds, .../** @type {number[]} */ (added.wholePlotIds)] : Array.from({ length: total }, (_v, i) => i + 1);
    const blockOf = blockIds ? [...blockIds, .../** @type {number[]} */ (added.blockIds)] : new Array(total).fill(1);
    return groupedOptimalDesign({ ...searchOf(m), fixedRows: codedMatrix, plotOf, blockOf }).slice(codedMatrix.length);
  }
  /** @type {any} the engine's JSDoc predates term lists */
  const opts = {
    terms: activeTerms(m),
    levelCounts: factors.map((f) => f.levels.length),
    categoricalFlags: factors.map((f) => f.kind === 'categorical'),
    seed: m.seed || 1,
    forbiddenVertices: m.options.forbiddenVertices,
  };
  return augmentOptimalDesign(m.design.codedMatrix, factors.length, count, m.designType, opts);
}
