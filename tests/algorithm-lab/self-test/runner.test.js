/**
 * D.Mike — self-test: counting rules, cancel and what happens when something
 * does not load. The last suite runs every case of the Lab.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { LabRegistry } from '../../../js/algorithm-lab/lab-registry.js';
import { figuresOf, resultOf, runSelfTest, totalsOf } from '../../../js/algorithm-lab/self-test/runner.js';

const EVIDENCE = { kind: 'r', source: 'R 4.5, scan()', retrieved_at: '2026-12-25' };
const SOURCE = {
  file_path: 'js/algorithm-lab/lab-exec.js', function_name: 'parseNumberArray', signature: { parameters: [{ name: 'raw' }] },
};
const good = (id, more = {}) => ({ id, inputs: { raw: '1, 2' }, expected: { 0: 1 }, ...more });
const bad = (id, more = {}) => ({ id, inputs: { raw: '1, 2' }, expected: { 0: 5 }, ...more });

/** A registry with one entry per key: its cases, or its source and cases. */
function registryOf(entries) {
  const algos = Object.entries(entries).map(([id, e]) => ({ id, name: { de: id, en: id }, category: 'c', version: '1.0.0', source: e.source ?? SOURCE }));
  return /** @type {any} */ ({
    loadIndex: async () => {},
    getCategories: () => [{ id: 'c' }],
    getAllEntries: () => algos,
    getAlgorithm: async (id) => algos.find((a) => a.id === id),
    getFixtures: async (id) => {
      const cases = entries[id].cases ?? entries[id];
      return cases === 'missing' ? null : { tolerances: { default: { relative: 1e-9, absolute: 1e-12 }, overrides: { wide: { relative: 0.1, absolute: 0 } } }, test_cases: cases };
    },
  });
}
const resultsOf = (record) => Object.fromEntries(record.procedures.map((p) => [p.id, resultOf(p)]));

suite('self-test: one result per procedure', () => {
  test('passed needs an independent reference case; without one the result says so', async () => {
    const record = await runSelfTest(registryOf({
      proven: [good('a', { evidence: EVIDENCE }), good('b')],
      own: [good('a'), good('b')],
      wrong: [good('a', { evidence: EVIDENCE }), bad('b')],
      empty: [],
      missing: 'missing',
    }));
    assertDeepEqual(resultsOf(record), { proven: 'passed', own: 'noReference', wrong: 'failed', empty: 'notRun', missing: 'notRun' });
    assertDeepEqual(totalsOf(record).procedures, { total: 5, failed: 1, notRun: 2, noReference: 1, passed: 1 });
    assertEqual(record.cancelled, false);
  });

  test('evidence on a case that expects an error is no reference value', async () => {
    const throwing = { id: 'a', inputs: { raw: 'x' }, expected_error: { type: 'Error', message_contains: 'Invalid number' }, evidence: EVIDENCE };
    assertDeepEqual(resultsOf(await runSelfTest(registryOf({ e: [throwing] }))), { e: 'noReference' });
  });

  test('independent and other cases are counted separately, tolerances once each', async () => {
    const record = await runSelfTest(registryOf({
      p: [good('a', { evidence: EVIDENCE }), bad('b', { evidence: EVIDENCE }), good('c'), good('d', { tolerance_override: 'wide' })],
    }));
    const f = figuresOf(record.procedures[0]);
    assertDeepEqual([f.reference.total, f.reference.passed, f.reference.failed], [2, 1, 1]);
    assertDeepEqual([f.other.total, f.other.passed], [2, 2]);
    assertDeepEqual(f.kinds, ['r']);
    assertDeepEqual(f.tolerances, [{ relative: 1e-9, absolute: 1e-12 }, { relative: 0.1, absolute: 0 }]);
    assertEqual(record.procedures[0].cases[1].details, '0: 1 ≠ 5');
  });
});

suite('self-test: a run that does not finish', () => {
  test('an algorithm that does not load is not run, the others go on', async () => {
    const record = await runSelfTest(registryOf({
      broken: { source: { ...SOURCE, function_name: 'gone' }, cases: [good('a', { evidence: EVIDENCE })] },
      next: [good('a', { evidence: EVIDENCE })],
    }));
    assertDeepEqual(resultsOf(record), { broken: 'notRun', next: 'passed' });
    assertEqual(record.procedures[0].loadFailed, true);
    assertEqual(record.cancelled, false);
  });

  test('cancel keeps what has run and leaves the rest not run', async () => {
    const abort = new AbortController();
    let clock = 0;
    let pauses = 0;
    const record = await runSelfTest(registryOf({ first: [good('a', { evidence: EVIDENCE })], second: [good('a'), good('b'), good('c')] }), {
      signal: abort.signal,
      now: () => (clock += 20),
      pause: async () => { pauses += 1; if (pauses === 3) abort.abort(); },
    });
    assertDeepEqual(record.procedures.map((p) => p.cases.map((c) => c.status)), [['passed'], ['passed', 'notRun', 'notRun']]);
    assertDeepEqual(resultsOf(record), { first: 'passed', second: 'notRun' });
    assertEqual(record.cancelled, true);
  });

  test('progress counts the finished cases', async () => {
    let clock = 0;
    const seen = [];
    await runSelfTest(registryOf({ p: [good('a'), good('b')] }), { now: () => (clock += 20), onProgress: ({ done, total }) => seen.push(`${done}/${total}`) });
    assertDeepEqual(seen, ['0/2', '1/2']);
  });
});

suite('self-test: all cases of the Lab', () => {
  test('every case runs and passes', async () => {
    const record = await runSelfTest(new LabRegistry());
    const { all, procedures } = totalsOf(record);
    const failed = record.procedures.flatMap((p) => p.cases.filter((c) => c.status !== 'passed').map((c) => `${p.id}/${c.id}: ${c.details}`));
    assertDeepEqual(failed, []);
    assertTrue(all.total > 1000 && procedures.passed > 80, `${all.total} cases, ${procedures.passed} procedures passed`);
    assertEqual(procedures.passed + procedures.noReference, procedures.total);
  });
});
