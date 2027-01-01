/**
 * D.Mike — Grouped Optimal Engine Tests
 *
 * Optimal designs in whole plots and blocks: criterion values and search
 * against designs of the R packages skpr and AlgDesign.
 */
import { suite, test, assertEqual, assertDeepEqual, assertClose, assertTrue, assertThrows } from '../test-utils.js';
import { groupLayout, groupedCriteria, groupedOptimalDesign, groupedOrder } from '../../js/engines/grouped-optimal-engine.js';

const { test_cases: CASES } = await (await fetch(new URL('../fixtures/doe/grouped-optimal.fixtures.json', import.meta.url))).json();
const two = [-1, 1];
const three = [-1, 0, 1];
const ABC = ['M0', 'M1', 'M2', 'I0_1', 'I0_2', 'I1_2'];

/** Hard factors keep their level within every whole plot. */
const plotsHold = (coded, hard, plotOf) => coded.every((row, i) => hard.every((f) => row[f] === coded[plotOf.indexOf(plotOf[i])][f]));

suite('Grouped optimal designs — against R', () => {
  for (const { id, description, inputs, expected } of CASES) {
    const { coded, terms, hard, plots: plotOf, blocks: blockOf, levels, varianceRatio } = inputs;
    test(`${id}: criterion values, ${description}`, () => {
      const c = groupedCriteria(coded, { terms, plotOf, blockOf, levels, varianceRatio });
      assertClose(c.logDet, expected.logDet, 1e-8, 'log determinant');
      assertClose(c.trace, expected.trace, 1e-8, 'trace');
      assertClose(c.maxVariance, expected.maxVariance, 1e-8, 'largest variance in the design space');
    });
    for (const criterion of ['dopt', 'aopt', 'gopt']) {
      test(`${id}: the ${criterion} search is at least as good as R`, () => {
        const found = groupedOptimalDesign({ terms, criterion, levels, hard, plotOf, blockOf, varianceRatio, seed: 7 });
        assertEqual(found.length, coded.length);
        assertTrue(plotsHold(found, hard, plotOf), 'hard factors stay set');
        const c = groupedCriteria(found, { terms, plotOf, blockOf, levels, varianceRatio });
        // Efficiency per coefficient; 1 % less is a local optimum and no error.
        const columns = terms.length + new Set(blockOf).size;
        if (criterion === 'dopt') assertTrue(Math.exp((c.logDet - expected.logDet) / columns) > 0.99, `${c.logDet} against ${expected.logDet}`);
        else if (criterion === 'gopt') assertTrue(c.maxVariance <= expected.maxVariance * 1.01, `${c.maxVariance} against ${expected.maxVariance}`);
        else assertTrue(c.trace <= expected.trace * 1.01, `${c.trace} against ${expected.trace}`);
      });
    }
  }
});

suite('Grouped optimal designs — layout', () => {
  test('runs spread evenly over whole plots, whole plots over blocks', () => {
    assertDeepEqual(groupLayout(7, { wholePlots: 3 }), { plotOf: [1, 1, 1, 2, 2, 3, 3], blockOf: [1, 1, 1, 1, 1, 1, 1] });
    assertDeepEqual(groupLayout(8, { wholePlots: 4, blocks: 2 }), { plotOf: [1, 1, 2, 2, 3, 3, 4, 4], blockOf: [1, 1, 1, 1, 2, 2, 2, 2] });
    assertDeepEqual(groupLayout(5, { blocks: 2 }), { plotOf: [1, 2, 3, 4, 5], blockOf: [1, 1, 1, 2, 2] });
  });
  test('larger whole plots go where they even out the blocks', () => {
    const sizes = (/** @type {any} */ l) => [...new Set(l.blockOf)].map((b) => l.blockOf.filter((/** @type {number} */ x) => x === b).length);
    const five = groupLayout(12, { wholePlots: 5, blocks: 2 });
    assertDeepEqual(five, { plotOf: [1, 1, 2, 2, 3, 3, 4, 4, 4, 5, 5, 5], blockOf: [1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2] });
    assertDeepEqual(sizes(groupLayout(14, { wholePlots: 6, blocks: 2 })), [7, 7]);
    assertDeepEqual(sizes(groupLayout(20, { wholePlots: 7, blocks: 3 })), [8, 6, 6]);
  });
  test('more groups than runs are refused', () => {
    assertThrows(() => groupLayout(4, { blocks: 5 }));
    assertThrows(() => groupLayout(8, { wholePlots: 2, blocks: 3 }));
  });
});

suite('Grouped optimal designs — search', () => {
  const layout = groupLayout(16, { wholePlots: 4 });
  const base = { terms: ABC, criterion: 'dopt', levels: [two, two, two], hard: [0], ...layout, seed: 3 };
  test('the same seed gives the same design', () => {
    assertDeepEqual(groupedOptimalDesign(base), groupedOptimalDesign(base));
  });
  test('the G search lowers the largest prediction variance of the D design or keeps it', () => {
    const g = groupedCriteria(groupedOptimalDesign({ ...base, criterion: 'gopt' }), base);
    assertTrue(g.maxVariance <= groupedCriteria(groupedOptimalDesign(base), base).maxVariance * 1.01);
  });
  test('the G search judges the whole design space, not its own runs', () => {
    const inner = [-1, -0.5, 0, 0.5, 1];
    const spec = { terms: ['M0', 'M1', 'Q0', 'Q1', 'I0_1'], levels: [inner, inner], hard: [], ...groupLayout(12, { blocks: 2 }), seed: 1 };
    const largest = (/** @type {string} */ criterion) => groupedCriteria(groupedOptimalDesign({ ...spec, criterion }), spec).maxVariance;
    assertTrue(largest('gopt') < largest('dopt') * 0.9, `${largest('gopt')} against ${largest('dopt')}`);
  });
  test('a forbidden corner does not count for the largest variance', () => {
    const coded = [[-1, -1], [1, -1], [-1, 1], [-1, -1]];
    const model = { terms: ['M0', 'M1'], levels: [two, two], ...groupLayout(4, {}) };
    assertTrue(groupedCriteria(coded, { ...model, forbiddenVertices: [[1, 1]] }).maxVariance < groupedCriteria(coded, model).maxVariance - 0.1);
  });
  test('forbidden combinations are kept out, also by a change of the hard factor', () => {
    const forbidden = [[1, 1, null], [-1, null, -1]];
    const found = groupedOptimalDesign({ ...base, terms: ['M0', 'M1', 'M2'], forbiddenVertices: forbidden });
    assertTrue(found.every(([a, b, c]) => !(a === 1 && b === 1) && !(a === -1 && c === -1)));
    assertTrue(plotsHold(found, [0], layout.plotOf));
  });
  test('fixed runs stay, the new ones form their own block', () => {
    const fixedRows = [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]];
    const blockOf = [1, 1, 1, 1, 1, 2, 2, 2, 2];
    const spec = { terms: ['M0', 'M1', 'Q0', 'Q1', 'I0_1'], levels: [three, three], hard: [], plotOf: blockOf.map((_b, i) => i + 1), blockOf };
    const found = groupedOptimalDesign({ ...spec, criterion: 'dopt', fixedRows, seed: 1 });
    assertDeepEqual(found.slice(0, 5), fixedRows);
    assertTrue(Number.isFinite(groupedCriteria(found, spec).logDet), 'the quadratic model is estimable on top of the block');
  });
  test('a model the groups cannot carry is refused', () => {
    // One whole plot per level of A leaves nothing for the effect of B, which is hard as well.
    assertThrows(() => groupedOptimalDesign({ ...base, hard: [0, 1], ...groupLayout(8, { wholePlots: 2 }), terms: ['M0', 'M1', 'M2'] }));
  });
});

suite('Grouped optimal designs — run order', () => {
  const plotOf = [1, 1, 2, 2, 3, 3, 4, 4];
  const blockOf = [1, 1, 1, 1, 2, 2, 2, 2];
  test('without random numbers the order stays', () => {
    assertDeepEqual(groupedOrder(plotOf, blockOf), { order: [0, 1, 2, 3, 4, 5, 6, 7], plotIds: plotOf, blockIds: blockOf });
  });
  test('whole plots move within their block only, runs within their plot; both are numbered in run order', () => {
    let s = 1;
    const rng = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    let moved = false;
    for (let i = 0; i < 20; i++) {
      const { order, plotIds, blockIds } = groupedOrder(plotOf, blockOf, rng);
      assertDeepEqual([...order].sort(), [0, 1, 2, 3, 4, 5, 6, 7]);
      assertDeepEqual(plotIds, plotOf);
      assertDeepEqual(blockIds, blockOf);
      for (let r = 0; r < 8; r += 2) assertEqual(plotOf[order[r]], plotOf[order[r + 1]], 'a plot stays together');
      assertDeepEqual(new Set(order.slice(0, 4).map((r) => blockOf[r])).size, 1, 'a block stays together');
      moved ||= order[0] !== 0;
    }
    assertTrue(moved, 'the order changes');
  });
});
