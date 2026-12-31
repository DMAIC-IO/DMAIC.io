/**
 * D.Mike — Splits that change with the replicate or keep whole plots
 *
 * Against conf.design (R): the fewest interactions lost to the blocks and moved
 * to the error between whole plots, and the fewest that no replicate estimates.
 * The analysis of both kinds of design against lme4 and pbkrtest.
 */
import { suite, test, assertEqual, assertDeepEqual, assertClose, assertTrue } from '../test-utils.js';
import { splitReplicate, splitReplicates } from '../../js/engines/block-confounding-engine.js';
import { fractionalFactorial, fullFactorial2k, generateDesign } from '../../js/engines/doe-planner-engine.js';
import { analyzeSplitPlotReml } from '../../js/engines/split-plot-reml-engine.js';
import { analyzeNestedReml } from '../../js/engines/nested-reml-engine.js';

const { test_cases: CASES } = await (await fetch(new URL('../fixtures/doe/block-splits.fixtures.json', import.meta.url))).json();
const byPrefix = (prefix) => CASES.filter((c) => c.id.startsWith(prefix));

const product = (row, word) => word.reduce((s, f) => s * row[f], 1);
/** Words of two and three factors. */
const words = (k) => {
  const out = [];
  for (let a = 0; a < k; a++) for (let b = a + 1; b < k; b++) {
    out.push([a, b]);
    for (let c = b + 1; c < k; c++) out.push([a, b, c]);
  }
  return out;
};
/** Whether a word has one value within every group of runs. */
const constantIn = (coded, groups, word) => {
  const seen = new Map();
  return coded.every((row, i) => {
    const v = product(row, word);
    if (!seen.has(groups[i])) seen.set(groups[i], v);
    return seen.get(groups[i]) === v;
  });
};
const count = (list, order) => list.filter((w) => w.length === order).length;

suite('Block splits — whole plots within the blocks against R', () => {
  for (const { id, inputs, expected } of byPrefix('hard-')) {
    test(id, () => {
      const { k, p, blocks, hard } = inputs;
      const coded = fractionalFactorial(k, p);
      const split = splitReplicate(coded, blocks, hard);
      assertEqual(split !== null, expected.possible);
      if (!split) return;
      // Counted from the runs, not from the lists of the engine.
      const setting = coded.map((row) => hard.map((f) => row[f]).join());
      const plot = coded.map((_r, i) => `${split.blockOf[i]}|${setting[i]}`);
      const all = new Array(coded.length).fill(0);
      const lost = words(k).filter((w) => constantIn(coded, split.blockOf, w) && !constantIn(coded, all, w));
      const coarse = words(k).filter((w) => constantIn(coded, plot, w) && !constantIn(coded, setting, w));
      assertDeepEqual([count(lost, 2), count(coarse, 2), count(lost, 3), count(coarse, 3)],
        [expected.twoFactorLost, expected.twoFactorCoarse, expected.threeFactorLost, expected.threeFactorCoarse]);
      // The engine lists apart what is lost and what is only tested against the larger error.
      const text = (list) => list.map((w) => w.join()).sort();
      const isLost = new Set(text(lost));
      assertDeepEqual(text(split.coarse.filter((w) => w.length <= 3)), text(coarse).filter((w) => !isLost.has(w)));
      assertTrue(Math.min(...[...new Set(plot)].map((id2) => plot.filter((x) => x === id2).length)) >= 2, 'runs per whole plot');
      for (let f = 0; f < k; f++) if (!hard.includes(f)) assertTrue(!constantIn(coded, plot, [f]) || constantIn(coded, setting, [f]), `easy factor ${f}`);
    });
  }
});

suite('Block splits — different interactions per replicate against R', () => {
  for (const { id, inputs, expected } of byPrefix('vary-')) {
    test(id, () => {
      const { k, p, blocks, replicates } = inputs;
      const splits = splitReplicates(fractionalFactorial(k, p), blocks, { replicates, vary: true });
      assertEqual(splits.length, replicates);
      const never = splits[0].confounded.filter((w) => splits.every((s) => s.confounded.some((x) => x.join() === w.join())));
      assertDeepEqual([count(never, 2), count(never, 3)], [expected.twoFactorNever, expected.threeFactorNever]);
    });
  }
  test('2^3 in two blocks: four replicates give up each interaction once, the fifth starts again', () => {
    const splits = splitReplicates(fullFactorial2k(3), 2, { replicates: 5, vary: true });
    assertDeepEqual(splits.slice(0, 4).map((s) => s.confounded[0].join('')).sort(), ['01', '012', '02', '12']);
    assertDeepEqual(splits[0].confounded, [[0, 1, 2]]);
    assertDeepEqual(splits[4].confounded, [[0, 1, 2]]);
  });
  test('without the option every replicate is split alike', () => {
    const coded = fullFactorial2k(4);
    const splits = splitReplicates(coded, 4, { replicates: 3 });
    for (const s of splits) assertDeepEqual(s, splitReplicate(coded, 4));
  });
  test('ten replicates of 128 runs stay short, also with whole plots', () => {
    const start = performance.now();
    for (const blocks of [2, 4, 8, 16]) splitReplicates(fullFactorial2k(7), blocks, { replicates: 10, vary: true, hard: blocks === 8 ? [0] : [] });
    const ms = performance.now() - start;
    assertTrue(ms < 4000, `${ms} ms`);
  });
});

suite('Block splits — generated designs', () => {
  const factors = (k) => Array.from({ length: k }, (_, i) => ({ name: 'ABCDE'[i], levels: ['-1', '1'] }));
  const make = (k, opts) => generateDesign(factors(k), { designType: 'full', randomize: true, seed: 7, blocksPerReplicate: 2, replicates: 2, ...opts });
  const inBlock = (d, b) => d.codedMatrix.filter((_r, i) => d.blockIds[i] === b);
  test('each replicate is whole and gives up its own interaction', () => {
    const d = make(3, { partialConfounding: true });
    const lost = [1, 2].map((rep) => words(3).filter((w) => constantIn(d.codedMatrix.filter((_r, i) => d.replicateIds[i] === rep), d.blockIds.filter((_b, i) => d.replicateIds[i] === rep), w)));
    assertDeepEqual(lost.map((l) => l.length), [1, 1]);
    assertTrue(lost[0][0].join() !== lost[1][0].join(), JSON.stringify(lost));
    for (const rep of [1, 2]) assertEqual(new Set(d.codedMatrix.filter((_r, i) => d.replicateIds[i] === rep).map(String)).size, 8);
  });
  test('whole plots lie within the blocks, runs of one stand together', () => {
    const d = make(3, { hardToChange: [0], centerPoints: true });
    assertDeepEqual([...new Set(d.wholePlotIds)], Array.from({ length: 12 }, (_, i) => i + 1));
    for (const w of new Set(d.wholePlotIds)) {
      const at = d.wholePlotIds.flatMap((x, i) => (x === w ? [i] : []));
      assertEqual(at[at.length - 1] - at[0] + 1, at.length);
      assertEqual(new Set(at.map((i) => d.blockIds[i])).size, 1);
      assertEqual(new Set(at.map((i) => d.codedMatrix[i][0])).size, 1);
    }
    for (const b of [1, 2, 3, 4]) assertEqual(inBlock(d, b).length, 7);
  });
  test('the design without the new options is the one of before', () => {
    const d = make(3, {});
    assertDeepEqual(make(3, { partialConfounding: false }), d);
    assertDeepEqual(d.blockIds, [1, 2, 3, 4].flatMap((b) => [b, b, b, b]));
  });
});

suite('Block splits — analysis against R', () => {
  const near = (actual, expected, message) => assertClose(actual, expected, Math.max(1e-7, Math.abs(expected) * 1e-5), message);
  for (const { id, inputs, expected } of CASES.filter((c) => c.inputs.X)) {
    test(id, () => {
      const { X, y, blocks, wholePlots, terms: names } = inputs;
      const terms = [{ id: 'Intercept', columnIndices: [0] }, ...names.map((name, j) => ({ id: name, columnIndices: [j + 1] }))];
      const r = wholePlots ? analyzeNestedReml({ X, y, terms, blocks, wholePlots }) : analyzeSplitPlotReml({ X, y, blocks: terms, wholePlots: blocks });
      assertTrue(r.ok, r.reason);
      expected.terms.forEach((e, j) => {
        near(r.coefficients[j + 1].coeff, e.coeff, `${e.id} coeff`);
        near(r.coefficients[j + 1].se, e.se, `${e.id} se`);
        const t = r.terms.find((x) => x.id === e.id);
        for (const key of ['dfError', 'f', 'p']) near(t[key], e[key], `${e.id} ${key}`);
      });
    });
  }
});
