/**
 * D.Mike — Attribute Control Chart Module — Unit Tests
 *
 * Covers:
 *   - SPC math (engine, reused by the module): control limits CL/UCL/LCL for
 *     p / np / c / u charts and Nelson-rule violation detection, asserted
 *     against hand-computed reference values.
 * The state model is covered by attribute-control-chart-model.test.js.
 */

import { suite, test, assertEqual, assertDeepEqual, assertTrue, assertAlmostEqual } from '../test-utils.js';
import {
  computeP, computeNP, computeC, computeU, computeStaged, evaluateStagedRules, getAttributeChartType,
  evaluateAttributeRules, ATTR_DEFAULT_ENABLED_RULES,
} from '../../js/engines/attribute-control-chart-engine.js';

// ─────────────────────────────────────────────────────────────
// SPC math — p-chart (constant n)
// ─────────────────────────────────────────────────────────────

suite('Attribute CC SPC — p-chart', () => {
  test('constant n: CL/UCL/LCL match hand-computed', () => {
    // defects=[1,2,1,3,2], n=20 each → ΣD=9, Σn=100, pBar=0.09
    // sigma=sqrt(0.09*0.91/20)=0.06399219; UCL=0.2819766; LCL=max(0,-0.10198)=0
    const r = computeP([1, 2, 1, 3, 2], [20, 20, 20, 20, 20]);
    assertEqual(r.variableLimits, false);
    assertAlmostEqual(r.cl, 0.09, 1e-9);
    assertAlmostEqual(r.sigma, 0.06399219, 1e-6);
    assertAlmostEqual(r.ucl, 0.28197658, 1e-6);
    assertEqual(r.lcl, 0);
    assertArrayClose(r.values, [0.05, 0.10, 0.05, 0.15, 0.10]);
  });

  test('variable n: per-point limits (arrays) and variableLimits flag', () => {
    // defects=[2,4], sizes=[20,50] → pBar=6/70=0.0857142857
    const r = computeP([2, 4], [20, 50]);
    assertEqual(r.variableLimits, true);
    assertEqual(Array.isArray(r.ucl), true);
    assertEqual(Array.isArray(r.lcl), true);
    assertAlmostEqual(r.cl, 6 / 70, 1e-9);
    const pBar = 6 / 70;
    const s0 = Math.sqrt(pBar * (1 - pBar) / 20);
    const s1 = Math.sqrt(pBar * (1 - pBar) / 50);
    assertAlmostEqual(r.ucl[0], pBar + 3 * s0, 1e-9);
    assertAlmostEqual(r.ucl[1], pBar + 3 * s1, 1e-9);
  });
});

// ─────────────────────────────────────────────────────────────
// SPC math — np-chart
// ─────────────────────────────────────────────────────────────

suite('Attribute CC SPC — np-chart', () => {
  test('CL/UCL/LCL match hand-computed', () => {
    // defects=[3,5,2,4,6], n=50 → ΣD=20, blEnd=5, pBar=20/250=0.08
    // cl=50*0.08=4; sigma=sqrt(50*0.08*0.92)=sqrt(3.68)=1.91833261
    // UCL=4+5.75499784=9.75499784; LCL=max(0,4-5.755)=0
    const r = computeNP([3, 5, 2, 4, 6], 50);
    assertEqual(r.variableLimits, false);
    assertAlmostEqual(r.cl, 4, 1e-9);
    assertAlmostEqual(r.sigma, 1.91833261, 1e-6);
    assertAlmostEqual(r.ucl, 9.75499784, 1e-6);
    assertEqual(r.lcl, 0);
    assertArrayClose(r.values, [3, 5, 2, 4, 6]);
  });

  test('baselineEnd restricts the pBar window', () => {
    // baseline first 2 of [3,5,2,4,6], n=50 → pBar=(3+5)/(50*2)=0.08
    const r = computeNP([3, 5, 2, 4, 6], 50, 2);
    assertAlmostEqual(r.cl, 4, 1e-9);
  });
});

// ─────────────────────────────────────────────────────────────
// SPC math — c-chart
// ─────────────────────────────────────────────────────────────

suite('Attribute CC SPC — c-chart', () => {
  test('CL/UCL/LCL match hand-computed', () => {
    // counts=[2,3,1,4,2] → cBar=12/5=2.4; sigma=sqrt(2.4)=1.54919334
    // UCL=2.4+4.64758001=7.04758001; LCL=max(0,2.4-4.6476)=0
    const r = computeC([2, 3, 1, 4, 2]);
    assertEqual(r.variableLimits, false);
    assertAlmostEqual(r.cl, 2.4, 1e-9);
    assertAlmostEqual(r.sigma, 1.54919334, 1e-6);
    assertAlmostEqual(r.ucl, 7.04758001, 1e-6);
    assertEqual(r.lcl, 0);
  });
});

// ─────────────────────────────────────────────────────────────
// SPC math — u-chart
// ─────────────────────────────────────────────────────────────

suite('Attribute CC SPC — u-chart', () => {
  test('constant sizes: CL/UCL/LCL match hand-computed', () => {
    // counts=[4,6,2,8], sizes=[2,2,2,2] → uBar=20/8=2.5; sigma=sqrt(2.5/2)=1.11803399
    // UCL=2.5+3.35410197=5.85410197; LCL=max(0,2.5-3.354)=0
    const r = computeU([4, 6, 2, 8], [2, 2, 2, 2]);
    assertEqual(r.variableLimits, false);
    assertAlmostEqual(r.cl, 2.5, 1e-9);
    assertAlmostEqual(r.sigma, 1.11803399, 1e-6);
    assertAlmostEqual(r.ucl, 5.85410197, 1e-6);
    assertEqual(r.lcl, 0);
    assertArrayClose(r.values, [2, 3, 1, 4]);
  });

  test('variable sizes: per-point limits and variableLimits flag', () => {
    const r = computeU([4, 6], [2, 3]);
    assertEqual(r.variableLimits, true);
    assertEqual(Array.isArray(r.ucl), true);
    assertAlmostEqual(r.cl, 10 / 5, 1e-9); // uBar = 10/5 = 2
  });
});

// ─────────────────────────────────────────────────────────────
// SPC math — Nelson rule violation detection
// ─────────────────────────────────────────────────────────────

suite('Attribute CC SPC — violation detection', () => {
  test('Rule 1: point beyond UCL flagged', () => {
    // CL=2, UCL=5, LCL=0; value 7 at index 3 is beyond
    const v = evaluateAttributeRules([1, 2, 3, 7, 2], 2, 5, 0, 1, [1]);
    assertEqual(v.length, 1);
    assertEqual(v[0].index, 3);
    assertEqual(v[0].ruleId, 1);
  });

  test('Rule 1: no violation when all within limits', () => {
    const v = evaluateAttributeRules([1, 2, 3, 4, 2], 2, 5, 0, 1, [1]);
    assertEqual(v.length, 0);
  });

  test('Rule 2: 9 consecutive on same side of CL flagged', () => {
    // CL=5; nine points all > 5
    const vals = [6, 6, 6, 6, 6, 6, 6, 6, 6];
    const v = evaluateAttributeRules(vals, 5, 20, 0, 1, [2]);
    const idxs = [...new Set(v.map(x => x.index))].sort((a, b) => a - b);
    assertEqual(JSON.stringify(idxs), JSON.stringify([8]));
  });

  test('Rule 3: six rising points are no signal, the seventh completes six rises', () => {
    const v = evaluateAttributeRules([1, 2, 3, 4, 5, 6, 7], 4, 100, 0, 1, [3]);
    assertEqual(JSON.stringify(v), JSON.stringify([{ index: 6, ruleId: 3 }]));
    assertEqual(evaluateAttributeRules([1, 2, 3, 4, 5, 6], 4, 100, 0, 1, [3]).length, 0);
  });

  test('per-point (variable) limits flag a point beyond its own UCL', () => {
    // value 0.30 at index 1 beyond its UCL 0.25
    const v = evaluateAttributeRules([0.10, 0.30], 0.1, [0.20, 0.25], [0, 0], [0.03, 0.05], [1]);
    assertEqual(v.length, 1);
    assertEqual(v[0].index, 1);
  });

  test('default enabled rules: test 1 only, as in Minitab (E-005)', () => {
    assertEqual(JSON.stringify(ATTR_DEFAULT_ENABLED_RULES), JSON.stringify([1]));
  });
});

/** @param {number[]} a @param {number[]} b */
function assertArrayClose(a, b, tol = 1e-9) {
  assertEqual(a.length, b.length);
  for (let i = 0; i < a.length; i++) assertAlmostEqual(a[i], b[i], tol);
}

suite('Attribute CC — given center line (standard given)', () => {
  test('p: limits from the given fraction, not from the data', () => {
    // 603/23480 with the historical p = 0.0257 (Melzer 2019, ch. 17.1)
    const r = computeP([603, 580], [23480, 23480], undefined, 0.0257);
    assertEqual(r.cl, 0.0257);
    assertAlmostEqual(r.ucl, 0.0287980264504, 1e-12);
    assertAlmostEqual(r.lcl, 0.0226019735496, 1e-12);
    assertAlmostEqual(r.values[0], 603 / 23480, 1e-15);
  });

  test('np: the given value is the fraction, the center line n·p', () => {
    const r = computeNP([5, 7, 6], 50, undefined, 0.1);
    assertEqual(r.cl, 5);
    assertAlmostEqual(r.ucl, 11.363961030678928, 1e-12);
    assertEqual(r.lcl, 0);
  });

  test('c and u', () => {
    const c = computeC([3, 5, 4, 4], undefined, 2);
    assertEqual(c.cl, 2);
    assertAlmostEqual(c.ucl, 6.242640687119286, 1e-12);
    const u = computeU([4, 6], [2, 4], undefined, 1.5);
    assertEqual(u.cl, 1.5);
    assertAlmostEqual(u.ucl[0], 4.098076211353316, 1e-12);
    assertAlmostEqual(u.ucl[1], 3.337117307087383, 1e-12);
  });

  test('a given value beats the baseline; 0 is a value, null is none', () => {
    assertEqual(computeC([3, 5, 4, 4], 2, 2).cl, 2);
    assertEqual(computeC([3, 5], undefined, 0).cl, 0);
    assertEqual(computeC([3, 5], undefined, null).cl, 4);
  });
});

suite('Attribute CC — stages', () => {
  const c = getAttributeChartType('c');
  const p = getAttributeChartType('p');

  test('without stages the result is the plain one', () => {
    const s = computeStaged(c, { defects: [3, 5, 4, 4] }, []);
    assertDeepEqual(s.result, computeC([3, 5, 4, 4]));
    assertDeepEqual(s.last, s.result);
    assertDeepEqual(s.segments, [{ start: 0, end: 4 }]);
  });

  test('c: each stage has its own center line and limits', () => {
    const s = computeStaged(c, { defects: [8, 12, 10, 10, 3, 5, 4, 4] }, [4]);
    assertDeepEqual(s.result.cl, [10, 10, 10, 10, 4, 4, 4, 4]);
    assertAlmostEqual(s.result.ucl[0], 19.486832980505138, 1e-12);
    assertAlmostEqual(s.result.lcl[3], 0.5131670194948619, 1e-12);
    assertEqual(s.result.ucl[4], 10);
    assertEqual(s.result.lcl[7], 0);
    assertEqual(s.last.cl, 4);
    assertDeepEqual(s.segments, [{ start: 0, end: 4 }, { start: 4, end: 8 }]);
  });

  test('p: sizes are split with the points', () => {
    const s = computeStaged(p, { defects: [10, 12, 8, 4, 3, 5], n: [100, 100, 100, 100, 150, 200] }, [3]);
    assertAlmostEqual(s.result.cl[0], 0.1, 1e-15);
    assertAlmostEqual(s.result.ucl[2], 0.19, 1e-12);
    assertAlmostEqual(s.result.cl[3], 12 / 450, 1e-15);
    assertAlmostEqual(s.result.ucl[4], 0.06612972956519665, 1e-12);
    assertEqual(s.last.variableLimits, true);
  });

  test('the given value applies to the last stage only, the baseline to none', () => {
    const s = computeStaged(c, { defects: [8, 12, 10, 10, 3, 5, 4, 4], baselineEnd: 1, given: 2 }, [4]);
    assertDeepEqual(s.result.cl, [10, 10, 10, 10, 2, 2, 2, 2]);
  });

  test('rules run per stage: no pattern crosses a boundary', () => {
    // Stage 1 falls, stage 2 falls on: 7 falling points only across the boundary.
    const falling = computeStaged(c, { defects: [20, 19, 18, 17, 16, 15, 14, 13] }, [4]);
    assertDeepEqual(evaluateStagedRules(falling.parts, [3]), []);
    const whole = computeStaged(c, { defects: [20, 19, 18, 17, 16, 15, 14, 13] }, []);
    assertTrue(evaluateStagedRules(whole.parts, [3]).length > 0);
  });

  test('a point is judged by its own stage; the index counts over all points', () => {
    const s = computeStaged(c, { defects: [20, 22, 18, 20, 2, 2, 2, 2, 2, 2, 2, 2, 2, 14] }, [4]);
    assertDeepEqual(evaluateStagedRules(s.parts, [1]), [{ index: 13, ruleId: 1 }]);
  });

  test('zone rules run in a stage with constant sigma', () => {
    const s = computeStaged(c, { defects: [4, 4, 4, 4, 4, 4, 4, 4, 9, 9] , given: 4 }, [2]);
    assertDeepEqual(evaluateStagedRules(s.parts, [5]), [{ index: 9, ruleId: 5 }]);
  });
});
