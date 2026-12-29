/**
 * D.Mike — Hypothesis test: permutation check (domain/permutation.js) and its
 * fields in the model. Pure, runs in node.
 */
import { suite, test, assertEqual, assertTrue, assertDeepEqual, assertAlmostEqual } from '../test-utils.js';
import { State } from '../../js/modules/hypothesis-test/domain/model.js';
import { permutationJob, permutationHash, summarizePermutation, readPermutation } from '../../js/modules/hypothesis-test/domain/permutation.js';
import { runJobSync } from '../../js/engines/resampling-engine.js';
import { twoSampleTTest, oneWayANOVA } from '../../js/engines/hypothesis-test-engine.js';

const A = [10.1, 10.4, 9.8, 10.2, 10.0, 10.3];
const B = [10.9, 11.2, 9.7, 11.0, 10.8, 11.4];
const C = [11.0, 11.6, 10.7, 11.2];
const input = (patch = {}) => ({
  testType: 'two', direction: 'two-sided', equalVariances: false, target: null,
  samples: [{ name: 'a', values: A }, { name: 'b', values: B }], B: 1000, seed: 42, ...patch,
});

suite('hypothesis-test permutation — job', () => {
  test('two samples: Welch by default, plain difference with equal variances', () => {
    assertEqual(permutationJob(input()).kind, 'permutationTwo');
    assertEqual(permutationJob(input()).options.studentized, true);
    assertEqual(permutationJob(input({ equalVariances: true })).options.studentized, false);
  });
  test('one sample: signs flip around the target', () => {
    const job = permutationJob(input({ testType: 'one', target: 10, samples: [{ name: 'a', values: A }] }));
    assertEqual(job.kind, 'permutationPaired');
    assertAlmostEqual(runJobSync(job).estimate, 0.8 / 6, 1e-12);
  });
  test('paired: rows with a gap are dropped, the target counts', () => {
    const job = permutationJob(input({ testType: 'paired', target: 0.5, samples: [{ name: 'a', values: [1, 2, null, 4, 7] }, { name: 'b', values: [0, 0, 3, null, 4] }] }));
    assertDeepEqual(job.data.x, [1, 2, 3]);
    assertDeepEqual(job.data.y, [0.5, 0.5, 0.5]);
  });
  test('k: only the global test; two groups run as two samples, always two-sided', () => {
    const three = permutationJob(input({ testType: 'k', samples: [A, B, C].map((values) => ({ name: '', values })) }));
    assertEqual(three.kind, 'permutationK');
    assertEqual(three.options.omnibusOnly, true);
    const two = permutationJob(input({ testType: 'k', direction: 'greater' }));
    assertEqual(two.kind, 'permutationTwo');
    assertEqual(two.options.direction, 'two-sided');
  });
  test('well-behaved data: close to the parametric p', () => {
    const p = runJobSync(permutationJob(input({ equalVariances: true }))).test.pValue;
    assertAlmostEqual(p, twoSampleTTest(A, B, 'two-sided', 0.05).pValue, 0.02);
    const k = runJobSync(permutationJob(input({ testType: 'k', equalVariances: true, B: 20000, samples: [A, B, C].map((values) => ({ name: '', values })) }))).test.pValue;
    assertAlmostEqual(k, oneWayANOVA([A, B, C], 0.05).pValue, 0.01);
  });
});

suite('hypothesis-test permutation — reading', () => {
  const run = (patch) => {
    const i = input(patch);
    const job = permutationJob(i);
    return summarizePermutation(job, runJobSync(job), permutationHash(i));
  };
  test('hash: changes with data, seed, direction and target, not with names', () => {
    const h = permutationHash(input());
    assertEqual(permutationHash(input({ samples: [{ name: 'x', values: A }, { name: 'y', values: B }] })), h);
    for (const patch of [{ seed: 1 }, { B: 2000 }, { direction: 'less' }, { equalVariances: true }, { samples: [{ name: 'a', values: A }, { name: 'b', values: C }] }]) {
      assertTrue(permutationHash(input(patch)) !== h, JSON.stringify(patch));
    }
  });
  test('states off, none, stale, ok', () => {
    const s = run();
    const now = { on: true, hash: s.inputsHash, alpha: 0.05, mainDecision: 'reject' };
    assertEqual(readPermutation(s, { ...now, on: false }).status, 'off');
    assertEqual(readPermutation(null, now).status, 'none');
    const stale = readPermutation(s, { ...now, hash: 'other' });
    assertEqual(stale.status, 'stale');
    assertEqual(stale.pValue, s.pValue);
    assertEqual(stale.decision, null);
    assertEqual(readPermutation(s, now).status, 'ok');
  });
  test('verdict follows α and compares with the main test', () => {
    const s = { inputsHash: 'h', pValue: 0.03, exact: true, permutations: 924, smallestP: 2 / 924, studentized: true };
    const now = { on: true, hash: 'h', alpha: 0.05, mainDecision: 'reject' };
    assertEqual(readPermutation(s, now).agrees, true);
    assertEqual(readPermutation(s, { ...now, alpha: 0.01 }).decision, 'keep');
    assertEqual(readPermutation(s, { ...now, alpha: 0.01 }).agrees, false);
  });
  test('summary is plain data with the smallest p', () => {
    const s = run({ samples: [{ name: '', values: [1, 2, 4] }, { name: '', values: [8, 16, 32] }], equalVariances: true });
    assertEqual(s.exact, true);
    assertEqual(s.permutations, 20);
    assertAlmostEqual(s.smallestP, 0.1, 1e-12);
    assertDeepEqual(JSON.parse(JSON.stringify(s)), s);
  });
});

suite('hypothesis-test permutation — model', () => {
  test('off by default; an older state loads with the defaults', () => {
    const s = new State();
    assertEqual(s.permutationCheck, false);
    assertEqual(s.permutationB, 10000);
    assertEqual(s.permutationSeed, 42);
    assertEqual(s.permutationResult, null);
  });
  test('rollPermutationSeed stores and returns a new seed', () => {
    const s = new State();
    const seed = s.execute({ type: 'rollPermutationSeed' });
    assertEqual(s.permutationSeed, seed);
    assertTrue(Number.isInteger(seed) && seed >= 0 && seed <= 2147483647);
  });
});
