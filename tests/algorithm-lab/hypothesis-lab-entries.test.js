/**
 * D.Mike — Algorithm Lab: hypothesis entries taking a single options object
 * run their fixtures through the lab invocation path (buildFunction + mapArgs),
 * as the validation tab and the try-it widget do.
 */
import { suite, test, assertTrue } from '../test-utils.js';
import { ALGOS, FIXTURES } from '../../js/algorithm-lab/lab-data.generated.js';
import { buildFunction, prepareInputs, mapArgs, getByPath, compare }
  from '../../js/algorithm-lab/lab-exec.js';

const ALGO_IDS = ['equivalence-t-test'];

suite('Algorithm Lab: hypothesis entries pass their fixtures via the lab path', () => {
  for (const id of ALGO_IDS) {
    test(`${id}: all fixture cases match`, async () => {
      const algo = ALGOS[id];
      const fx = FIXTURES[id];
      assertTrue(!!algo && !!fx && fx.test_cases.length > 0, `${id}: entry or fixtures missing`);
      const fn = await buildFunction(algo);
      for (const tc of fx.test_cases) {
        if (!tc.expected) continue;
        const tol = tc.tolerance_override
          ? fx.tolerances.overrides[tc.tolerance_override]
          : fx.tolerances.default;
        const result = fn(...mapArgs(algo, prepareInputs(tc.inputs)));
        for (const [key, expected] of Object.entries(tc.expected)) {
          assertTrue(compare(getByPath(result, key), expected, tol),
            `${id}/${tc.id}: ${key} differs — ${JSON.stringify(getByPath(result, key))}`);
        }
      }
    });
  }
});
