/**
 * Algorithm Lab — overview figures and the status of each entry: how many have
 * test cases, and how many of those an independent reference value. The same
 * evidence decides here and in the self-test.
 *
 * Runs in node only: the component imports Prism, which the unbundled browser
 * runner cannot resolve.
 */
import { suite, test, assertEqual, assertTrue, assertDeepEqual } from '../test-utils.js';
import { createLabComponent } from '../../js/algorithm-lab/lab-component.js';
import { LabRegistry } from '../../js/algorithm-lab/lab-registry.js';
import { runSelfTest, totalsOf } from '../../js/algorithm-lab/self-test/runner.js';

const EVIDENCE = { kind: 'nist', source: 'StRD', retrieved_at: '2026-12-23' };
const env = {
  i18n: { getLanguage: () => 'en', t: (/** @type {string} */ key) => key },
  eventBus: { on() {}, off() {} },
};

/** @param {object} registry */
async function overview(registry) {
  const c = createLabComponent({ registry, ...env });
  await c.init();
  return c;
}

/** @param {Record<string, { status: string, cases: object[]|null }>} entries */
const registryOf = (entries) => ({
  loadIndex: async () => {},
  getCategories: () => [{ id: 'cat', name: 'Cat' }],
  getAlgorithmsByCategory: async () => new Map([['cat', Object.entries(entries).map(([id, { status }]) => ({ id, name: id, status }))]]),
  getFixtures: async (/** @type {string} */ id) => (entries[id].cases ? { test_cases: entries[id].cases } : null),
});

suite('Algorithm Lab: overview figures', () => {
  test('only a case with an expected value and evidence is an independent reference', async () => {
    const c = await overview(registryOf({
      independent: { status: 'validated', cases: [{ id: 'a', expected: {} }, { id: 'b', expected: {}, evidence: EVIDENCE }] },
      regression: { status: 'validated', cases: [{ id: 'a', expected: {} }] },
      errorOnly: { status: 'validated', cases: [{ id: 'a', expected_error: 'x', evidence: EVIDENCE }] },
      open: { status: 'in-progress', cases: null },
    }));
    assertDeepEqual(c.stats, { total: 4, withCases: 3, withReference: 1, inProgress: 1 });
    assertDeepEqual(['independent', 'regression', 'errorOnly', 'open'].map((id) => c.statusOf(id)),
      ['reference', 'validated', 'validated', 'in-progress']);
  });

  test('the shipped entries give the numbers of the self-test', async () => {
    const registry = new LabRegistry();
    const { stats } = await overview(registry);
    const { procedures } = totalsOf(await runSelfTest(registry));
    assertEqual(procedures.failed + procedures.notRun, 0);
    assertEqual(stats.withReference, procedures.passed);
    assertEqual(stats.withCases - stats.withReference, procedures.noReference);
    assertTrue(stats.withReference < stats.withCases);
  });
});
