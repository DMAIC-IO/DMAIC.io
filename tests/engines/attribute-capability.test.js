import { suite, test, assertTrue, assertEqual, assertClose, assertThrows } from '../test-utils.js';
import { attributeCapability, judgeTarget } from '../../js/engines/attribute-capability-engine.js';
import { checkExpected } from '../../js/algorithm-lab/lab-exec.js';

const FIXTURE = await (await fetch(new URL('../fixtures/capability/attribute-capability.fixtures.json', import.meta.url))).json();

suite('attribute-capability-engine: SciPy reference values', () => {
  for (const tc of FIXTURE.test_cases) {
    test(tc.id, () => {
      const tol = FIXTURE.tolerances.overrides[tc.tolerance_override] ?? FIXTURE.tolerances.default;
      const { pass, details } = checkExpected(attributeCapability(tc.inputs), tc.expected, tol);
      assertTrue(pass, String(details));
    });
  }
});

suite('attribute-capability-engine: figures', () => {
  test('reproduces the published Z of the binomial report', () => {
    const r = attributeCapability({ kind: 'defectives', count: 74529, units: 1000000 });
    assertClose(r.ppm.value, 74529, 1e-6);
    assertClose(r.z.value, 1.4429, 5e-5);
    assertClose(r.sigmaLevelShifted.value, 2.94, 5e-3);
  });

  test('a higher rate means a lower yield and Z: their bounds swap', () => {
    const r = attributeCapability({ kind: 'defectives', count: 8, units: 250 });
    for (const key of ['rate', 'ppm', 'yield', 'z', 'sigmaLevelShifted']) {
      assertTrue(r[key].lower < r[key].value && r[key].value < r[key].upper, key);
    }
  });

  test('a tiny rate keeps its digits', () => {
    const r = attributeCapability({ kind: 'defects', count: 1, units: 1e9 });
    assertClose(r.ppm.value, 1e-3, 1e-11);
  });

  test('confidence defaults to 95 %', () => {
    const a = attributeCapability({ kind: 'defects', count: 4, units: 10 });
    const b = attributeCapability({ kind: 'defects', count: 4, units: 10, confidence: 0.95 });
    assertEqual(a.rate.upper, b.rate.upper);
    assertEqual(a.confidence, 0.95);
  });

  test('rejects impossible input', () => {
    for (const bad of [{ count: -1, units: 5 }, { count: 1.5, units: 5 }, { count: 6, units: 5 },
      { count: 0, units: 0 }, { count: 1, units: 2.5 }, { count: 1, units: 5, confidence: 1 }]) {
      assertThrows(() => attributeCapability({ kind: 'defectives', ...bad }));
    }
    assertThrows(() => attributeCapability({ kind: 'other', count: 1, units: 5 }));
  });
});

suite('attribute-capability-engine: judgement against a target', () => {
  const est = (lower, upper) => ({ value: (lower + upper) / 2, lower, upper });
  test('met only when the whole interval is at or below the target', () => {
    assertEqual(judgeTarget(est(0.01, 0.02), 0.02), 'met');
  });
  test('missed only when the whole interval is above the target', () => {
    assertEqual(judgeTarget(est(0.021, 0.03), 0.02), 'missed');
    assertEqual(judgeTarget(est(0.02, 0.03), 0.02), 'undecided');
  });
  test('undecided when the interval contains the target', () => {
    assertEqual(judgeTarget(est(0.01, 0.03), 0.02), 'undecided');
  });
});
