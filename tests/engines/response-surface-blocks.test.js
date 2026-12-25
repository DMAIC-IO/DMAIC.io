/**
 * D.Mike — Response Surface Blocks Engine Tests
 *
 * Central composite and Box-Behnken designs in orthogonal blocks: axial
 * distance and block sizes against rsm (R), the two conditions of Box and
 * Hunter in the designs the planner makes, and the analysis against lm.
 */
import { suite, test, assertEqual, assertDeepEqual, assertClose, assertTrue } from '../test-utils.js';
import { orthogonalAlpha, centralCompositeBlocks, boxBehnkenBlocks, boxBehnkenBlockCount } from '../../js/engines/response-surface-blocks-engine.js';
import { fullFactorial2k, generateDesign } from '../../js/engines/doe-planner-engine.js';
import { analyzeSplitPlot } from '../../js/engines/split-plot-engine.js';
import { analyzeSplitPlotReml } from '../../js/engines/split-plot-reml-engine.js';
import { errorDegreesOfFreedom, coefficientVariances } from '../../js/engines/split-plot-power-engine.js';
import { termValue } from '../../js/engines/doe-terms.js';

const { test_cases: CASES } = await (await fetch(new URL('../fixtures/doe/response-surface-blocks.fixtures.json', import.meta.url))).json();
const factorsOf = (k) => Array.from({ length: k }, (_, i) => ({ id: i + 1, name: `F${i + 1}`, unit: '', kind: 'continuous', levels: ['-1', '1'] }));
const make = (designType, k, blocks, center, more = {}) => generateDesign(factorsOf(k), {
  designType, randomize: false, alphaType: 'orthogonal', ccdCenterPoints: center, bbCenterPoints: center, blocksPerReplicate: blocks, seed: 7, ...more,
});
const sum = (list) => list.reduce((s, v) => s + v, 0);
const partsOf = (d) => [...new Set(d.blockIds)].map((b) => d.codedMatrix.filter((_, i) => d.blockIds[i] === b));

/** Box and Hunter: first-order orthogonal in every block, sums of squares in proportion to its runs; and no interaction differs between blocks. */
function checkOrthogonal(d) {
  const k = d.codedMatrix[0].length;
  const n = d.codedMatrix.length;
  for (const own of partsOf(d)) {
    for (let i = 0; i < k; i++) {
      assertClose(sum(own.map((r) => r[i])), 0, 1e-9, `mean of ${i}`);
      const total = sum(d.codedMatrix.map((r) => r[i] ** 2));
      assertClose(sum(own.map((r) => r[i] ** 2)) / total, own.length / n, 1e-9, `squares of ${i}`);
      for (let j = i + 1; j < k; j++) assertClose(sum(own.map((r) => r[i] * r[j])), 0, 1e-9, `product ${i}·${j}`);
    }
  }
}

suite('Response surface blocks — designs against rsm', () => {
  for (const { id, inputs, expected } of CASES) {
    test(`${id}: axial distance, sizes and runs`, () => {
      const { design, k, blocks, centerPoints } = inputs;
      if (design === 'ccd') assertClose(orthogonalAlpha(k, blocks, centerPoints), expected.alpha, 1e-9);
      const d = make(design, k, blocks, centerPoints);
      assertDeepEqual(partsOf(d).map((r) => r.length), expected.sizes);
      const key = (rows) => rows.map((r) => r.map((v) => (v + 0).toFixed(6).replace('-0.000000', '0.000000')).join()).sort().join('|');
      assertEqual(key(d.codedMatrix), key(inputs.data.coded), 'the same runs');
      checkOrthogonal(d);
    });
  }
  test('Montgomery: two factors 1.414, three factors in 6, 6 and 8 runs 1.633, four in 10, 10 and 10 runs 2', () => {
    assertClose(orthogonalAlpha(2, 2, 3), Math.SQRT2, 1e-12);
    assertClose(orthogonalAlpha(3, 3, 2), 1.633, 5e-4);
    assertClose(orthogonalAlpha(4, 3, 2), 2, 1e-12);
  });
});

suite('Response surface blocks — every split the planner offers', () => {
  for (const [k, blocks] of [[2, 2], [3, 2], [3, 3], [4, 2], [4, 3], [5, 2], [5, 3], [5, 5], [6, 3], [6, 5], [6, 9], [7, 5], [7, 9], [7, 17]]) {
    for (const center of [1, 4]) test(`central composite, ${k} factors, ${blocks} blocks, ${center} center points each`, () => checkOrthogonal(make('ccd', k, blocks, center)));
  }
  for (const k of [4, 5, 6, 7]) {
    test(`Box-Behnken, ${k} factors`, () => {
      const d = make('bb', k, boxBehnkenBlockCount(k), 2);
      checkOrthogonal(d);
      assertEqual(new Set(partsOf(d).map((r) => r.length)).size, 1, 'equal sizes');
    });
  }
  test('no split: a two-factor interaction lost, a wrong number, three factors in Box-Behnken', () => {
    assertEqual(centralCompositeBlocks(fullFactorial2k(2), 3), null);
    assertEqual(centralCompositeBlocks(fullFactorial2k(4), 5), null);
    for (const blocks of [0, 1, 2.5, 4]) assertEqual(centralCompositeBlocks(fullFactorial2k(5), blocks), null, `${blocks}`);
    assertEqual(boxBehnkenBlockCount(3), null);
    assertEqual(boxBehnkenBlocks([[0, 1], [0, 2], [1, 2]], 3, 3), null);
    assertEqual(boxBehnkenBlocks([[0, 1]], 4, 2), null);
  });
  test('replicates have blocks of their own; star points stay last, cube parts and runs are shuffled', () => {
    const firsts = new Set();
    for (let i = 1; i <= 12; i++) {
      // Small seeds in a row begin with nearly the same number, so they are spread.
      const d = make('ccd', 3, 3, 2, { replicates: 2, randomize: true, seed: i * 150000001 });
      checkOrthogonal(d);
      assertDeepEqual(partsOf(d).map((r) => r.length), [6, 6, 8, 6, 6, 8]);
      partsOf(d).forEach((own, b) => assertEqual(own.some((r) => Math.max(...r.map(Math.abs)) > 1), b % 3 === 2, `block ${b + 1}`));
      firsts.add(Math.sign(d.codedMatrix.find((r) => r[0] !== 0).reduce((s, v) => s * v, 1)));
    }
    assertEqual(firsts.size, 2);
  });
  test('refused instead of changed: another axial distance, orthogonal without blocks, hard or categorical factors', () => {
    const message = (run) => { try { run(); } catch (e) { return e.message; } return ''; };
    assertTrue(message(() => make('ccd', 3, 3, 2, { alphaType: 'rotatable' })).includes('axial distance'));
    assertEqual(message(() => make('ccd', 4, 3, 2, { alphaType: 'rotatable' })), '');
    assertTrue(message(() => make('ccd', 3, undefined, 2)).includes('needs blocks'));
    assertTrue(message(() => make('ccd', 3, 3, 2, { hardToChange: [0] })).includes('continuous'));
    assertTrue(message(() => make('bb', 3, 3, 2)).includes('no 3 orthogonal blocks'));
  });
});

suite('Response surface blocks — analysis and power against R', () => {
  for (const { id, inputs, expected } of CASES) {
    const { coded, blocks, y, terms } = inputs.data;
    const X = coded.map((row) => [1, ...terms.map((t) => termValue(t, row))]);
    test(`${id}: every term tested within the blocks`, () => {
      const input = { X, y, wholePlots: blocks, blocks: ['Intercept', ...terms].map((t, j) => ({ id: t, columnIndices: [j] })) };
      const exact = analyzeSplitPlot(input);
      const r = exact.ok === false && exact.reason === 'unbalanced' ? analyzeSplitPlotReml(input) : exact;
      assertTrue(r.ok !== false, r.reason);
      terms.forEach((t, j) => {
        const c = r.coefficients[j + 1];
        assertClose(c.coeff, expected.coefficients[j], 1e-9, `${t} coefficient`);
        // REML stops its search at a relative change; its variance is exact to about five digits.
        assertClose(c.se, expected.se[j], 1e-5, `${t} standard error`);
        assertClose(c.df, expected.dfError, 1e-3, `${t} df`);
        assertClose(c.p, expected.p[j], 2e-5, `${t} p`);
      });
    });
    test(`${id}: degrees of freedom and variances for the power`, () => {
      assertEqual(errorDegreesOfFreedom(X, { blocks }).within, expected.dfError);
      const variances = coefficientVariances(X, null, 1, blocks);
      terms.forEach((t, j) => assertClose(variances[j + 1], expected.variances[j], 1e-9, t));
    });
  }
});
