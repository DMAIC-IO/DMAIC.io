/**
 * D.Mike — Studentized permutation tests vs. SciPy's enumeration
 * (permutation-studentized.fixtures.json), option rules, permuted groups
 * without spread, and the smallest reachable p-value.
 */
import { suite, test, assertAlmostEqual, assertEqual, assertTrue } from '../test-utils.js';
import { runJobSync, executeJob, smallestP } from '../../js/engines/resampling-engine.js';

const fixture = await (await fetch(new URL('../fixtures/resampling/permutation-studentized.fixtures.json', import.meta.url))).json();

const job = (kind, data, options = {}, statistic = { id: 'mean' }) => ({
  kind, data, statistic, options: { B: 999, seed: 7, confidence: 0.95, ...options },
});

/** @param {() => unknown} fn @returns {string|undefined} code of the thrown error */
function codeOf(fn) {
  try { fn(); } catch (e) { return e.code; }
  return undefined;
}

suite('resampling-studentized — exact vs. SciPy', () => {
  for (const c of fixture.test_cases) {
    test(c.id, () => {
      const { kind, x, y, groups, direction, studentized } = c.inputs;
      const r = runJobSync(job(kind, kind === 'permutationK' ? { groups } : { x, y }, { direction, studentized, omnibusOnly: kind === 'permutationK' }));
      assertTrue(r.test.exact);
      assertEqual(r.test.permutations, c.expected.permutations);
      assertAlmostEqual(r.test.pValue, c.expected.pValue, 1e-12);
      if (c.expected.observed !== undefined) assertAlmostEqual(r.test.observed, c.expected.observed, 1e-10);
    });
  }
});

suite('resampling-studentized — options', () => {
  const x = [1.1, 2.3, 1.7, 2.9];
  const y = [2.2, 3.8, 3.1, 4.6];
  const groups = [x, y, [5.1, 4.4, 6.0, 5.7]];
  test('estimate stays the plain difference', () => {
    const r = runJobSync(job('permutationTwo', { x, y }, { studentized: true }));
    assertAlmostEqual(r.estimate, 2.0 - 3.425, 1e-12);
  });
  test('only for the mean and the difference', () => {
    assertEqual(codeOf(() => runJobSync(job('permutationTwo', { x, y }, { studentized: true }, { id: 'median' }))), 'invalid-options');
    assertEqual(codeOf(() => runJobSync(job('permutationTwo', { x, y }, { studentized: true, contrast: 'ratio' }))), 'invalid-options');
    assertEqual(codeOf(() => runJobSync(job('permutationPaired', { x, y }, { studentized: true }))), 'invalid-options');
    assertEqual(codeOf(() => runJobSync(job('permutationTwo', { x, y }, { studentized: 'yes' }))), 'invalid-options');
    assertEqual(codeOf(() => runJobSync(job('permutationTwo', { x, y }, { omnibusOnly: true }))), 'invalid-options');
  });
  test('omnibusOnly gives the same global test without groups and pairs', () => {
    const full = runJobSync(job('permutationK', { groups }));
    const only = runJobSync(job('permutationK', { groups }, { omnibusOnly: true }));
    assertEqual(only.test.pValue, full.test.pValue);
    assertEqual(only.test.observed, full.test.observed);
    assertEqual(only.groups.length, 0);
    assertEqual(only.posthoc.length, 0);
  });
  test('progress of omnibusOnly ends at its own total', () => {
    const it = executeJob(job('permutationK', { groups }, { omnibusOnly: true, exactThreshold: 0 }), { chunkSize: 100 });
    let last; let step = it.next();
    while (!step.done) { last = step.value; step = it.next(); }
    assertEqual(last.done, 999);
    assertEqual(last.total, 999);
  });
  test('Monte Carlo is independent of the chunk size', () => {
    const run = (chunkSize) => runJobSync(job('permutationTwo', { x, y }, { studentized: true, exactThreshold: 0 }), { chunkSize }).test.pValue;
    assertEqual(run(1), run(500));
  });
});

suite('resampling-studentized — groups without spread', () => {
  test('two samples: counted as extreme with the sign of the difference', () => {
    const r = runJobSync(job('permutationTwo', { x: [1, 2], y: [1, 2.5, 2] }, { studentized: true }));
    assertTrue(r.test.distribution.every((t) => !Number.isNaN(t)));
  });
  test('observed data without spread in both samples', () => {
    assertEqual(codeOf(() => runJobSync(job('permutationTwo', { x: [1, 1], y: [2, 2] }, { studentized: true }))), 'degenerate-statistic');
  });
  test('k groups: a permuted group without spread counts as extreme', () => {
    const r = runJobSync(job('permutationK', { groups: [[1, 2], [1, 3], [2, 4]] }, { studentized: true, omnibusOnly: true }));
    assertTrue(r.test.distribution.some((t) => t === Infinity));
    assertTrue(r.test.distribution.every((t) => !Number.isNaN(t)));
  });
});

suite('resampling-studentized — smallest reachable p', () => {
  test('3 against 3, two-sided: 2 of 20', () => {
    const r = runJobSync(job('permutationTwo', { x: [1, 2, 4], y: [8, 16, 32] }));
    assertAlmostEqual(smallestP(r.test, 'two-sided'), 0.1, 1e-12);
    assertAlmostEqual(r.test.pValue, 0.1, 1e-12);
  });
  test('one-sided looks at its own tail', () => {
    const r = runJobSync(job('permutationTwo', { x: [1, 2, 4], y: [8, 16, 32] }, { direction: 'greater' }));
    assertAlmostEqual(smallestP(r.test, 'greater'), 0.05, 1e-12);
    assertAlmostEqual(smallestP(r.test, 'less'), 0.05, 1e-12);
  });
  test('Monte Carlo: null', () => {
    const r = runJobSync(job('permutationTwo', { x: [1, 2, 4], y: [8, 16, 32] }, { exactThreshold: 0 }));
    assertEqual(smallestP(r.test, 'two-sided'), null);
  });
});
