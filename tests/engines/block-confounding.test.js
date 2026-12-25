/**
 * D.Mike — Block Confounding Engine Tests
 *
 * The split of a replicate into blocks against conf.design and FrF2 (R), the
 * published analysis of a design in two blocks, and the order of the runs.
 */
import { suite, test, assertEqual, assertDeepEqual, assertClose, assertTrue } from '../test-utils.js';
import { splitReplicate, splitBlockOrder } from '../../js/engines/block-confounding-engine.js';
import { fractionalFactorial, fullFactorial2k, plackettBurman } from '../../js/engines/doe-planner-engine.js';
import { analyzeSplitPlot } from '../../js/engines/split-plot-engine.js';

const { test_cases: CASES } = await (await fetch(new URL('../fixtures/doe/block-confounding.fixtures.json', import.meta.url))).json();

const designOf = ({ k, p }) => fractionalFactorial(k, p);
const ofOrder = (split, order) => split.confounded.filter((w) => w.length === order).length;
const product = (row, word) => word.reduce((s, f) => s * row[f], 1);

suite('Block confounding — the best split against R', () => {
  for (const { id, inputs, expected } of CASES.filter((c) => c.id.startsWith('split-'))) {
    test(id, () => {
      const split = splitReplicate(designOf(inputs), inputs.blocks);
      assertEqual(split !== null, expected.possible);
      if (!split) return;
      assertEqual(ofOrder(split, 2), expected.twoFactor, 'two-factor interactions');
      assertEqual(ofOrder(split, 3), expected.threeFactor, 'three-factor interactions');
    });
  }
  for (const { id, inputs, expected } of CASES.filter((c) => c.id.startsWith('frf2-'))) {
    test(id, () => {
      const lost = ofOrder(splitReplicate(designOf(inputs), inputs.blocks), 2);
      assertTrue(lost <= expected.twoFactorAtMost, `${lost} lost, FrF2 loses ${expected.twoFactorAtMost}`);
    });
  }
});

suite('Block confounding — what the split means', () => {
  for (const [k, p, blocks] of [[3, 0, 2], [4, 0, 4], [5, 0, 8], [5, 1, 2], [6, 2, 4], [7, 3, 2]]) {
    test(`2^(${k}-${p}) in ${blocks} blocks: exactly the listed interactions are constant within the blocks`, () => {
      const coded = fractionalFactorial(k, p);
      const { blockOf, confounded } = splitReplicate(coded, blocks);
      const rows = Array.from({ length: blocks }, (_, b) => coded.filter((_r, i) => blockOf[i] === b));
      assertDeepEqual(rows.map((r) => r.length), new Array(blocks).fill(coded.length / blocks));
      const constant = (word) => rows.every((own) => new Set(own.map((row) => product(row, word))).size === 1);
      const listed = new Set(confounded.map((w) => w.join()));
      for (let a = 0; a < k; a++) {
        assertTrue(!constant([a]), `main effect ${a}`);
        for (let b = a + 1; b < k; b++) {
          assertEqual(listed.has(`${a},${b}`), constant([a, b]), `${a},${b}`);
          for (let c = b + 1; c < k; c++) {
            // A product that is constant over the whole design is the defining relation, no block effect.
            const defining = new Set(coded.map((row) => product(row, [a, b, c]))).size === 1;
            assertEqual(listed.has(`${a},${b},${c}`), constant([a, b, c]) && !defining, `${a},${b},${c}`);
          }
        }
      }
      for (const word of confounded) assertTrue(constant(word), word.join());
    });
  }
  test('a block effect without a short interaction is named by its shortest one', () => {
    assertDeepEqual(splitReplicate(fullFactorial2k(5), 2).confounded, [[0, 1, 2, 3, 4]]);
  });
  test('no split: three blocks, one run per block, or no two-level factorial', () => {
    assertEqual(splitReplicate(fullFactorial2k(3), 3), null);
    assertEqual(splitReplicate(fullFactorial2k(3), 8), null);
    assertEqual(splitReplicate(fullFactorial2k(3), 1), null);
    for (const coded of [plackettBurman(11), [[-1, 0], [1, 0], [-1, 1], [1, 1]]]) {
      let message = '';
      try { splitReplicate(coded, 2); } catch (e) { message = e.message; }
      assertTrue(message.includes('two-level'), message);
    }
  });
  test('the search over a design of 128 runs stays short', () => {
    const start = performance.now();
    for (const blocks of [2, 4, 8, 16, 32, 64]) assertTrue(splitReplicate(fullFactorial2k(7), blocks) !== null, `${blocks}`);
    const ms = performance.now() - start;
    assertTrue(ms < 2000, `${ms} ms`);
  });
});

suite('Block confounding — order of the runs', () => {
  const { blockOf } = splitReplicate(fullFactorial2k(3), 2);
  const twice = [...blockOf, ...blockOf];
  const replicates = twice.map((_, i) => (i < 8 ? 1 : 2));
  test('blocks are numbered through the replicates and stay in order', () => {
    const { order, blockIds } = splitBlockOrder(twice, replicates, 2);
    assertDeepEqual(blockIds, [1, 2, 3, 4].flatMap((b) => [b, b, b, b]));
    assertDeepEqual(order.slice(0, 8).every((r) => r < 8), true);
    assertDeepEqual([...order].sort((a, b) => a - b), twice.map((_, i) => i));
  });
  test('with random numbers the parts change their block and the runs their place, no part is torn', () => {
    let seed = 1;
    const rng = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const first = new Set();
    for (let i = 0; i < 20; i++) {
      const { order, blockIds } = splitBlockOrder(twice, replicates, 2, rng);
      for (const b of [1, 2, 3, 4]) assertEqual(new Set(order.filter((_, j) => blockIds[j] === b).map((r) => twice[r])).size, 1);
      first.add(twice[order[0]]);
    }
    assertEqual(first.size, 2);
  });
});

suite('Block confounding — analysis of a design in two blocks', () => {
  test('Montgomery, Example 7.2', () => {
    const { inputs, expected } = CASES.find((c) => c.id === 'montgomery-7-2');
    const X = inputs.factors.map(([a, , c, d]) => [1, a, c, d, a * c, a * d]);
    const ids = ['Intercept', 'A', 'C', 'D', 'AC', 'AD'];
    const r = analyzeSplitPlot({ X, y: inputs.y, wholePlots: inputs.blocks, blocks: ids.map((id, j) => ({ id, columnIndices: [j] })) });
    assertTrue(r.ok, r.reason);
    assertClose(r.wholePlotError.ss, expected.blockSs, 1e-6);
    assertEqual(r.wholePlotError.df, expected.blockDf);
    assertClose(r.subplotError.ss, expected.errorSs, 1e-6);
    assertEqual(r.subplotError.df, expected.errorDf);
    for (const e of expected.terms) {
      const t = r.terms.find((x) => x.id === e.id);
      assertEqual(t.stratum, 'sp');
      assertClose(t.ss, e.ss, 1e-6, `${e.id} SS`);
      assertClose(t.f, e.f, 1e-6, `${e.id} F`);
      assertClose(t.p, e.p, 1e-9, `${e.id} p`);
    }
  });
});
