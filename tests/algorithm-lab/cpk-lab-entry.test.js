/**
 * D.Mike — Algorithm Lab: the entries `cp` and `cpk` call the same function.
 * The Lab passes arguments by position, so a parameter missing in the signature
 * shifts all that follow: the subgroup size of `cpk` arrived as the confidence
 * level, and the subgroups were ignored.
 */
import { suite, test, assertDeepEqual, assertEqual } from '../test-utils.js';
import { ALGOS, FIXTURES } from '../../js/algorithm-lab/lab-data.generated.js';
import { buildFunction, prepareInputs, mapArgs, checkExpected } from '../../js/algorithm-lab/lab-exec.js';

suite('Algorithm Lab: cpk takes the subgroup size', () => {
  test('cpk reproduces the reference cases of cp', async () => {
    const fn = await buildFunction(ALGOS.cpk);
    const failed = FIXTURES.cp.test_cases.filter((tc) => tc.expected).flatMap((tc) => {
      const tol = tc.tolerance_override ? FIXTURES.cp.tolerances.overrides[tc.tolerance_override] : FIXTURES.cp.tolerances.default;
      const { pass, details } = checkExpected(fn(...mapArgs(ALGOS.cpk, prepareInputs(tc.inputs))), tc.expected, tol);
      return pass ? [] : [`${tc.id}: ${details}`];
    });
    assertDeepEqual(failed, []);
  });

  test('both entries declare the same parameters in the same order', () => {
    const names = (id) => ALGOS[id].source.signature.parameters.map((p) => p.name).join();
    assertEqual(names('cpk'), names('cp'));
  });
});
