/**
 * D.Mike — Block Confounding Engine (block-confounding-engine.js)
 *
 * Splits a replicate of a two-level design (2^k or 2^(k-p)) into blocks of
 * equal size. Every split into 2^b blocks gives up 2^b - 1 effects of the
 * design: they are the differences between the blocks. With the runs as vectors
 * of base factors over GF(2), those effects are the non-zero elements of a
 * subspace of dimension b, so all splits can be looked at.
 *
 * An effect is a bit mask over the base factors, an interaction a bit mask over
 * all factors. In a fraction several interactions (the aliases) share an effect
 * and are given up together.
 *
 * With hard-to-change factors the runs of a block with equal settings of those
 * factors form a whole plot. Every product of a block effect and an effect of the
 * hard factors is then constant within the whole plots: it is still estimated, but
 * against the larger error between them.
 *
 * No DOM, no state — all functions are stateless and testable.
 */
import { shuffle } from './split-plot-engine.js';

/** Fewest runs in a block; with one run no effect is left within a block. */
export const MIN_BLOCK_SIZE = 2;

/** Most runs in a replicate that is split: the search over all splits stays short up to here. */
const MAX_RUNS = 128;

/** Longest interaction listed for every block effect; longer ones only when it has none of these. */
const LISTED_ORDER = 3;

/**
 * A split of a replicate into blocks.
 * @typedef {object} BlockSplit
 * @property {number[]} blockOf - block (0, 1, …) of each run of the replicate
 * @property {number[][]} confounded - interactions lost to the blocks, each as factor indices, by order:
 *   all of two and three factors, and the shortest of a block effect that has none of those
 * @property {number[][]} coarse - interactions that the blocks move from the error between runs to the one
 *   between whole plots, listed like `confounded`; [] without hard-to-change factors
 */

/** @param {number} v @returns {number} number of set bits */
function bitCount(v) {
  let n = 0;
  for (let x = v; x > 0; x &= x - 1) n += 1;
  return n;
}

/**
 * The effect mask of every factor: base factors have one bit, a generated
 * factor those of the base factors it is the product of.
 * @param {number[][]} coded - two-level design, its first log2(runs) columns a full factorial
 * @returns {{ base: number, masks: number[] }}
 * @throws {Error} when the design is no such design
 */
function factorMasks(coded) {
  const base = Math.log2(coded.length);
  const k = coded[0]?.length ?? 0;
  const bits = coded.map((row) => row.slice(0, base).reduce((m, v, i) => (v > 0 ? m | (1 << i) : m), 0));
  if (!Number.isInteger(base) || base > k || new Set(bits).size !== coded.length || coded.some((row) => row.some((v) => Math.abs(v) !== 1))) {
    throw new Error('Blocks within a replicate need a two-level full or fractional factorial');
  }
  const low = coded[bits.indexOf(0)];
  const masks = Array.from({ length: k }, (_, j) => {
    let mask = 0;
    for (let i = 0; i < base; i++) if (coded[bits.indexOf(1 << i)][j] !== low[j]) mask |= 1 << i;
    return mask;
  });
  const signs = masks.map((mask, j) => low[j] * (-1) ** bitCount(mask));
  const product = coded.every((row, r) => row.every((v, j) => v === signs[j] * (-1) ** bitCount(masks[j] & ~bits[r])));
  if (!product) throw new Error('Blocks within a replicate need a two-level full or fractional factorial');
  return { base, masks };
}

/**
 * How many interactions of each order an effect stands for.
 * @param {{ base: number, masks: number[] }} design
 * @returns {number[][]} per effect mask the counts by order
 */
function aliasCounts({ base, masks }) {
  const k = masks.length;
  const counts = Array.from({ length: 1 << base }, () => new Array(k + 1).fill(0));
  const effects = new Int32Array(1 << k);
  for (let word = 1; word < 1 << k; word++) {
    const low = word & -word;
    effects[word] = effects[word ^ low] ^ masks[31 - Math.clz32(low)];
    counts[effects[word]][bitCount(word)] += 1;
  }
  return counts;
}

/** @param {number[]} a @param {number[]} b @returns {boolean} a gives up less than b, lower orders first */
function isBetter(a, b) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i];
  return false;
}

/** @param {number[]} span - effects closed under products, 0 included @param {number} v @returns {number[]} what `v` adds to them */
const addedBy = (span, v) => (span.includes(v) ? [] : span.map((s) => s ^ v));

/**
 * The block effects of the best split: no main effect, then the fewest
 * interactions of two factors, of three, and so on. Ties keep the first found.
 *
 * Effects that other replicates gave up already come first: those given up most
 * often are avoided most. With hard factors the interactions of each order that the
 * blocks keep from the error between runs count next to the lost ones.
 * @param {{ base: number, masks: number[] }} design
 * @param {number} dimension - log2 of the number of blocks
 * @param {number[]} hardSpan - effects of the hard factors, 0 included; [0] without hard factors
 * @param {Map<number, number>} used - how many replicates gave up an effect before
 * @returns {{ basis: number[], span: number[], plotSpan: number[] }|null} `plotSpan` the effects between whole plots,
 *   0 included; null when every split gives up a main effect or keeps an easy factor constant within the whole plots
 */
function bestSubspace(design, dimension, hardSpan, used) {
  const counts = aliasCounts(design);
  const orders = design.masks.length + 1;
  const runs = 1 << design.base;
  const levels = Math.max(0, ...used.values());
  const isHard = hardSpan.length > 1;
  // For every number of earlier uses, most first, the lost effects by order; then lost and coarse in turn.
  const fresh = levels * orders;
  /** @type {{ basis: number[], span: number[], plotSpan: number[], score: number[] }|null} */
  let best = null;
  /**
   * Adds one more generator. Each subspace has one basis in which the leading
   * bits fall and no vector has a bit at the lead of a later one: it is visited once.
   * @param {number[]} basis @param {number[]} span non-zero elements @param {number[]} plotSpan @param {number[]} score
   */
  const extend = (basis, span, plotSpan, score) => {
    if (best && !isBetter(score, best.score)) return;
    if (basis.length === dimension) { best = { basis, span, plotSpan, score }; return; }
    const missing = dimension - basis.length;
    const top = basis.length === 0 ? design.base : 31 - Math.clz32(basis[basis.length - 1]);
    for (let lead = top - 1; lead >= missing - 1; lead--) {
      if (basis.some((v) => v & (1 << lead))) continue;
      for (let v = 1 << lead; v < 2 << lead; v++) {
        const added = [v, ...span.map((s) => s ^ v)];
        if (added.some((s) => counts[s][1] > 0)) continue;
        const coarse = isHard ? addedBy(plotSpan, v) : [];
        if (coarse.some((s) => counts[s][1] > 0) || (isHard && (plotSpan.length + coarse.length) * MIN_BLOCK_SIZE > runs)) continue;
        const next = [...score];
        for (const s of added) {
          const uses = used.get(s) ?? 0;
          for (let o = 0; o < orders; o++) next[uses > 0 ? (levels - uses) * orders + o : fresh + 2 * o] += counts[s][o];
        }
        for (const s of coarse) for (let o = 0; o < orders; o++) next[fresh + 2 * o + 1] += counts[s][o];
        extend([...basis, v], [...span, ...added], [...plotSpan, ...coarse], next);
      }
    }
  };
  extend([], [], hardSpan, new Array(fresh + 2 * orders).fill(0));
  return best;
}

/**
 * The interactions some effects stand for.
 * @param {number[]} masks - effect mask per factor
 * @param {number[]} span - effects
 * @returns {number[][]} factor indices, by order and then by factors
 */
function interactionsOf(masks, span) {
  const k = masks.length;
  const open = new Set(span);
  const effects = new Set(span);
  /** @type {number[][]} */
  const out = [];
  /** @param {number} order @param {number} from @param {number[]} factors @param {number} effect @param {Set<number>} wanted @param {Set<number>} found */
  const walk = (order, from, factors, effect, wanted, found) => {
    if (factors.length === order) {
      if (wanted.has(effect)) { out.push(factors); found.add(effect); }
      return;
    }
    for (let f = from; f <= k - (order - factors.length); f++) walk(order, f + 1, [...factors, f], effect ^ masks[f], wanted, found);
  };
  for (let order = 2; order <= k && (order <= LISTED_ORDER || open.size > 0); order++) {
    /** @type {Set<number>} */
    const found = new Set();
    walk(order, 0, [], 0, order <= LISTED_ORDER ? effects : new Set(open), found);
    for (const effect of found) open.delete(effect);
  }
  return out;
}

/**
 * Splits every replicate into blocks so that no main effect and as few low-order
 * interactions as possible coincide with the differences between the blocks. With
 * `vary` each replicate gives up interactions the ones before it can estimate, as
 * far as there are such; the first one is split as without it.
 * @param {number[][]} coded - one replicate of a 2^k or 2^(k-p) design, levels ±1
 * @param {number} blocks - blocks per replicate, a power of two
 * @param {{ replicates?: number, hard?: number[], vary?: boolean }} [plan] - number of replicates, indices of the
 *   hard-to-change factors, and whether the replicates give up different interactions
 * @returns {BlockSplit[]|null} one split per replicate; null when there is none: not a power of two, fewer than two
 *   runs per block or whole plot, more than 128 runs, a main effect in every split, or an easy factor that would be
 *   constant within every whole plot
 * @throws {Error} when the design is no two-level full or fractional factorial
 */
export function splitReplicates(coded, blocks, { replicates = 1, hard = [], vary = false } = {}) {
  const design = factorMasks(coded);
  const dimension = Math.log2(blocks);
  if (!Number.isInteger(dimension) || dimension < 1 || coded.length > MAX_RUNS || coded.length / blocks < MIN_BLOCK_SIZE) return null;
  const hardSpan = hard.reduce((span, f) => [...span, ...addedBy(span, design.masks[f])], [0]);
  const bits = coded.map((row) => row.slice(0, design.base).reduce((m, v, i) => (v > 0 ? m | (1 << i) : m), 0));
  /** @type {Map<number, number>} */
  const used = new Map();
  /** @type {BlockSplit[]} */
  const out = [];
  while (out.length < (vary ? replicates : 1)) {
    const best = bestSubspace(design, dimension, hardSpan, used);
    if (!best) return null;
    for (const s of best.span) used.set(s, (used.get(s) ?? 0) + 1);
    const known = new Set([...hardSpan, ...best.span]);
    out.push({
      blockOf: bits.map((run) => best.basis.reduce((b, v, i) => b | ((bitCount(v & run) & 1) << i), 0)),
      confounded: interactionsOf(design.masks, best.span),
      coarse: hard.length > 0 ? interactionsOf(design.masks, best.plotSpan.filter((s) => !known.has(s))) : [],
    });
  }
  return vary ? out : Array.from({ length: replicates }, () => out[0]);
}

/**
 * Splits a single replicate, see `splitReplicates`.
 * @param {number[][]} coded - one replicate of a 2^k or 2^(k-p) design, levels ±1
 * @param {number} blocks - blocks per replicate, a power of two
 * @param {number[]} [hard] - indices of the hard-to-change factors
 * @returns {BlockSplit|null} null when there is no such split
 * @throws {Error} when the design is no two-level full or fractional factorial
 */
export const splitReplicate = (coded, blocks, hard = []) => splitReplicates(coded, blocks, { hard })?.[0] ?? null;

/**
 * The run order of a design whose replicates are split into blocks. Replicates
 * stay in order. With `rng` the parts of each replicate get their block numbers
 * at random, then the runs are shuffled within the blocks.
 * @param {number[]} blockOf - block (0, 1, …) of each run within its replicate
 * @param {number[]} replicateIds - replicate (1, 2, …) of each run
 * @param {number} blocks - blocks per replicate
 * @param {(() => number)|null} [rng] - random numbers in [0, 1]
 * @param {boolean} [lastStays] - the last block of a replicate keeps its place, such as star points that follow the cube
 * @returns {{ order: number[], blockIds: number[] }} row indices in run order, and the block of each run in
 *   that order, numbered through all replicates
 */
export function splitBlockOrder(blockOf, replicateIds, blocks, rng = null, lastStays = false) {
  /** @type {number[]} */
  const order = [];
  /** @type {number[]} */
  const blockIds = [];
  for (const [position, replicate] of [...new Set(replicateIds)].entries()) {
    const parts = Array.from({ length: blocks }, (_, b) => b);
    const last = lastStays ? parts.splice(-1) : [];
    if (rng) shuffle(parts, rng);
    parts.push(...last);
    parts.forEach((part, i) => {
      const rows = blockOf.flatMap((b, r) => (b === part && replicateIds[r] === replicate ? [r] : []));
      if (rng) shuffle(rows, rng);
      order.push(...rows);
      blockIds.push(...rows.map(() => position * blocks + i + 1));
    });
  }
  return { order, blockIds };
}
