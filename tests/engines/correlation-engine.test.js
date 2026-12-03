/**
 * D.Mike — Correlation Engine — Unit Tests
 *
 * Confidence intervals on the Fisher z scale: Pearson uses se = 1/√(n−3),
 * Spearman the Bonett–Wright (2000) adjustment se = √((1 + r²/2)/(n−3))
 * that Minitab applies (finding C2-010).
 */

import { suite, test, assertAlmostEqual, assertEqual, assertTrue } from '../test-utils.js';
import { fisherCI, spearmanCI, pearsonR, spearmanR, kendallTau } from '../../js/engines/correlation-engine.js';

suite('Correlation Engine — confidence intervals', () => {
  test('Pearson CI: Fisher z with se = 1/√(n−3)', () => {
    // r = 0.8699639, n = 15, α = 0.05 → tanh(atanh(r) ∓ 1.959964/√12)
    const [lo, hi] = fisherCI(0.8699639, 15, 0.05);
    assertAlmostEqual(lo, 0.6452623310256075, 1e-8);
    assertAlmostEqual(hi, 0.9561280879631472, 1e-8);
  });

  test('Spearman CI: Bonett–Wright se (statpsych ci.spear example)', () => {
    // R statpsych::ci.spear(.05, .8699639, 15) → [0.5841, 0.9638]
    const [lo, hi] = spearmanCI(0.8699639, 15, 0.05);
    assertAlmostEqual(lo, 0.5840950833644082, 1e-8);
    assertAlmostEqual(hi, 0.9638296729158542, 1e-8);
  });

  test('Spearman CI is wider than the Pearson CI for the same r and n', () => {
    const [pLo, pHi] = fisherCI(-0.4, 30, 0.05);
    const [sLo, sHi] = spearmanCI(-0.4, 30, 0.05);
    assertTrue(sLo < pLo, `Spearman lower ${sLo} should be below Pearson lower ${pLo}`);
    assertTrue(sHi > pHi, `Spearman upper ${sHi} should be above Pearson upper ${pHi}`);
  });
});

suite('Correlation Engine — constant column', () => {
  const Y = [1, 2, 3, 4, 5, 7];
  // 0.1 is the awkward one: the mean of six 0.1 is not exactly 0.1.
  for (const c of [5, 0.1]) {
    const K = Y.map(() => c);
    test(`no coefficient is defined when a column is always ${c}`, () => {
      for (const [x, y] of [[K, Y], [Y, K], [K, K]]) {
        assertTrue(Number.isNaN(pearsonR(x, y)), 'Pearson');
        assertTrue(Number.isNaN(spearmanR(x, y)), 'Spearman');
        assertTrue(Number.isNaN(kendallTau(x, y).tau), 'Kendall');
      }
    });
  }

  test('Kendall with ties but no constant column stays tau-b', () => {
    // 4 concordant pairs, 1 tie in x, 1 tie in y: 4 / √(5 · 5)
    assertEqual(kendallTau([1, 1, 2, 3], [1, 2, 3, 3]).tau, 0.8);
  });
});
