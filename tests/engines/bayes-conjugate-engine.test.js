/**
 * D.Mike — Conjugate Bayes models vs. the R package RBesT
 * (bayes/conjugate.fixtures.json), plus symmetry, limits and densities.
 */
import { suite, test, assertAlmostEqual, assertTrue } from '../test-utils.js';
import {
  normalPosterior, betaPosterior, betaDifference, betaUpperLimit, gammaPosterior, gammaUpperLimit, gammaDifference, normalPdf, betaPdf, gammaPdf,
} from '../../js/engines/bayes-conjugate-engine.js';
import { betaIncomplete } from '../../js/engines/math-utils.js';
import { poissonRateCI } from '../../js/engines/attribute-test-engine.js';

const fixture = await (await fetch(new URL('../fixtures/bayes/conjugate.fixtures.json', import.meta.url))).json();

/** @param {any} i inputs of a case */
function compute(i) {
  if (i.kind === 'normal') return normalPosterior(i);
  if (i.kind === 'beta') {
    const p = betaPosterior(i);
    return { ...p, limit: betaUpperLimit(p, i.level) };
  }
  if (i.kind === 'gamma') {
    const p = gammaPosterior(i);
    return { ...p, limit: gammaUpperLimit(p, i.level) };
  }
  const prior = { a: i.a, b: i.b, level: i.level };
  if (i.kind === 'gammaDifference') {
    return gammaDifference(gammaPosterior({ x: i.x1, n: i.n1, ...prior }), gammaPosterior({ x: i.x2, n: i.n2, ...prior }), i.level, i.reference);
  }
  return betaDifference(betaPosterior({ x: i.x1, n: i.n1, ...prior }), betaPosterior({ x: i.x2, n: i.n2, ...prior }), i.level);
}

suite('bayes-conjugate-engine — vs. RBesT', () => {
  const { relative, absolute } = fixture.tolerances.default;
  for (const c of fixture.test_cases) {
    test(c.id, () => {
      const r = compute(c.inputs);
      for (const [key, want] of Object.entries(c.expected)) {
        assertAlmostEqual(r[key], want, Math.max(absolute, Math.abs(want) * relative), key);
      }
    });
  }
});

suite('bayes-conjugate-engine — properties', () => {
  const post = (x, n, a = 1, b = 1) => betaPosterior({ x, n, a, b, level: 0.95 });

  test('swapping the samples mirrors the difference', () => {
    const d = betaDifference(post(3, 40), post(9, 35), 0.95);
    const m = betaDifference(post(9, 35), post(3, 40), 0.95);
    assertAlmostEqual(d.lower, -m.upper, 1e-10);
    assertAlmostEqual(d.upper, -m.lower, 1e-10);
    assertAlmostEqual(d.pGreater + m.pGreater, 1, 1e-12);
    assertAlmostEqual(d.pGreater + d.pLess, 1, 1e-15);
  });

  test('equal posteriors: probability one half, also for shapes far below 1', () => {
    assertAlmostEqual(betaDifference(post(4, 20), post(4, 20), 0.95).pGreater, 0.5, 1e-12);
    const tiny = post(0, 5, 0.1, 9.9);
    assertAlmostEqual(betaDifference(tiny, tiny, 0.95).pGreater, 0.5, 1e-10);
  });

  test('closed form for integer shapes: Beta(1, 1) against Beta(1, n + 1)', () => {
    // P(U > B) = 1 − E(B) for U uniform.
    const u = betaPosterior({ x: 0, n: 0, a: 1, b: 1, level: 0.95 });
    const b = post(0, 9);
    assertAlmostEqual(betaDifference(u, b, 0.95).pGreater, 1 - 1 / 11, 1e-12);
  });

  test('a million trials follow the normal limit', () => {
    const a = post(20400, 1e6), b = post(20000, 1e6);
    const d = betaDifference(a, b, 0.95);
    const n = normalPosterior({ estimate: a.mean - b.mean, se: Math.hypot(a.sd, b.sd), tau: 1e6, level: 0.95 });
    assertAlmostEqual(d.lower, n.lower, 1e-7);
    assertAlmostEqual(d.upper, n.upper, 1e-7);
    assertAlmostEqual(d.pGreater, n.pGreater, 1e-3);
  });

  test('very different sample sizes stay finite and ordered', () => {
    const d = betaDifference(post(1, 5), post(100, 1e6), 0.95);
    assertTrue(d.lower < d.mean && d.mean < d.upper);
    assertTrue(d.pGreater > 0.99 && d.pGreater <= 1);
  });

  test('interval limits hit the tail probability', () => {
    const r = post(2, 60, 0.5, 0.5);
    assertTrue(r.lower > 0 && r.upper < 1);
    const again = betaPosterior({ x: 2, n: 60, a: 0.5, b: 0.5, level: 0.95, reference: r.upper });
    assertAlmostEqual(again.pGreater, 0.025, 1e-10);
  });

  test('0 of n, uniform prior: the one-sided limit in closed form', () => {
    assertAlmostEqual(betaUpperLimit(post(0, 30), 0.95), 1 - 0.05 ** (1 / 31), 1e-13);
    const g = gammaPosterior({ x: 0, n: 30, a: 1, b: 0, level: 0.95 });
    assertAlmostEqual(gammaUpperLimit(g, 0.95), -Math.log(0.05) / 30, 1e-13);
  });

  test('flat prior: the one-sided limit is the exact Poisson limit', () => {
    // The two-sided 90 % interval leaves 5 % above its upper bound.
    for (const x of [0, 1, 7, 240]) {
      const g = gammaPosterior({ x, n: 12.5, a: 1, b: 0, level: 0.95 });
      const exact = poissonRateCI(x, 12.5, 0.9).upper;
      assertAlmostEqual(gammaUpperLimit(g, 0.95), exact, exact * 1e-9, `x = ${x}`);
    }
  });

  test('gamma: another unit scales the rate and keeps the probability', () => {
    const at = (f) => gammaPosterior({ x: 4, n: 25 * f, a: 0.5, b: 0, level: 0.95, reference: 0.2 / f });
    assertAlmostEqual(at(100).upper * 100, at(1).upper, 1e-12);
    assertAlmostEqual(at(100).pLess, at(1).pLess, 1e-13);
  });

  test('gamma: small tails keep their digits, the probabilities add up to 1', () => {
    const r = gammaPosterior({ x: 0, n: 100, a: 1, b: 0, level: 0.95, reference: 1 });
    assertAlmostEqual(r.pGreater / Math.exp(-100), 1, 1e-10);
    assertAlmostEqual(r.pGreater + r.pLess, 1, 1e-15);
    assertAlmostEqual(gammaPosterior({ x: 0, n: 100, a: 1, b: 0, level: 0.95, reference: 0 }).pGreater, 1, 0);
  });

  const rate = (x, n, a = 1, b = 0) => gammaPosterior({ x, n, a, b, level: 0.95 });

  test('gamma difference against 0: the exact beta probability', () => {
    // P(G1/b1 > G2/b2) = I_{b2/(b1+b2)}(a2, a1), from a few events to very many and very unequal exposures.
    for (const [x1, n1, x2, n2, a] of [[0, 40, 4, 40, 0.5], [3, 12, 180, 1500, 1], [0, 1, 0, 1e6, 0.5], [900, 1e5, 2, 300, 1], [40100, 1e4, 39900, 1e4, 1]]) {
      const [p, q] = [rate(x1, n1, a), rate(x2, n2, a)];
      const exact = betaIncomplete(q.b / (p.b + q.b), q.a, p.a);
      assertAlmostEqual(gammaDifference(p, q, 0.95).pGreater, exact, 1e-9, `${x1}/${n1} against ${x2}/${n2}`);
    }
  });

  test('gamma difference: swapping the samples mirrors it, also around a reference', () => {
    const [p, q] = [rate(3, 40), rate(9, 35)];
    const d = gammaDifference(p, q, 0.95, 0.04), m = gammaDifference(q, p, 0.95, -0.04);
    assertAlmostEqual(d.lower, -m.upper, 1e-10);
    assertAlmostEqual(d.upper, -m.lower, 1e-10);
    assertAlmostEqual(d.pGreater, m.pLess, 1e-12);
  });

  test('gamma difference: another unit scales the limits and keeps the probability', () => {
    const at = (f) => gammaDifference(rate(4, 25 * f), rate(9, 30 * f), 0.95, 0.05 / f);
    const one = at(1);
    for (const f of [1e-8, 1e8]) {
      assertAlmostEqual(at(f).lower * f, one.lower, 1e-10);
      assertAlmostEqual(at(f).upper * f, one.upper, 1e-10);
      assertAlmostEqual(at(f).pGreater, one.pGreater, 1e-11);
    }
  });

  test('gamma difference: the limits hit the tail probability', () => {
    const [p, q] = [rate(0, 5, 0.5), rate(2, 900, 0.5)];
    const d = gammaDifference(p, q, 0.95);
    assertAlmostEqual(gammaDifference(p, q, 0.95, d.upper).pGreater, 0.025, 1e-11);
    assertAlmostEqual(gammaDifference(p, q, 0.95, d.lower).pLess, 0.025, 1e-11);
  });

  test('gamma difference: many events follow the normal limit', () => {
    const [p, q] = [rate(20400, 1000), rate(20000, 1000)];
    const d = gammaDifference(p, q, 0.95);
    const n = normalPosterior({ estimate: p.mean - q.mean, se: Math.hypot(p.sd, q.sd), tau: 1e6, level: 0.95 });
    assertAlmostEqual(d.lower, n.lower, 1e-3);
    assertAlmostEqual(d.upper, n.upper, 1e-3);
  });

  test('densities', () => {
    assertAlmostEqual(gammaPdf(0.5, 1, 2), 2 * Math.exp(-1), 1e-14);
    assertAlmostEqual(gammaPdf(2, 3, 1), 2 * Math.exp(-2), 1e-14);
    assertAlmostEqual(normalPdf(1, 1, 2), 1 / (2 * Math.sqrt(2 * Math.PI)), 1e-15);
    assertAlmostEqual(betaPdf(0.3, 1, 1), 1, 1e-12);
    assertAlmostEqual(betaPdf(0.5, 2, 2), 1.5, 1e-12);
  });
});
