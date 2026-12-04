/**
 * GLM engine against its fixtures: logistic, Poisson and negative binomial
 * regression, ROC/AUC, Hosmer-Lemeshow and the overdispersion check.
 */
import { suite, test, assertDeepClose, assertEqual } from '../test-utils.js';
import {
  runLogisticRegression, runPoissonRegression, runNegBinRegression,
  computeROC, hosmerLemeshow, overdispersionCheck, fitGLM,
} from '../../js/engines/glm-engine.js';

/** A fit without predictors is an intercept-only model. */
const interceptOnly = ({ y, confLevel = 0.95 }, familyName) =>
  fitGLM(y.map(() => [1]), y, { familyName, terms: ['Intercept'], confLevel });

const RUNNERS = {
  'logistic-regression': (i) => (i.xColumns?.length
    ? runLogisticRegression(i.xColumns, i.y, i.confLevel || 0.95) : interceptOnly(i, 'binomial')),
  'poisson-regression': (i) => (i.xColumns?.length
    ? runPoissonRegression(i.xColumns, i.y, i.confLevel || 0.95) : interceptOnly(i, 'poisson')),
  'negbin-regression': (i) => runNegBinRegression(i.xColumns, i.y, i.confLevel || 0.95),
  'roc-auc': (i) => computeROC(i.yTrue, i.probs),
  'hosmer-lemeshow': (i) => hosmerLemeshow(i.yTrue, i.probs, i.g || 10),
  'overdispersion-check': (i) => overdispersionCheck(i.pearsonResid, i.n, i.p),
};

/** The value as the fixtures store it: no functions, null for undefined, NaN and ±Infinity as text. */
const asStored = (v) => JSON.parse(JSON.stringify(v ?? null,
  (_key, x) => (typeof x === 'number' && !Number.isFinite(x) ? String(x) : x)));
const atPath = (obj, path) => path.split('.').reduce((v, key) => v?.[key], obj);

for (const [id, run] of Object.entries(RUNNERS)) {
  const url = new URL(`../fixtures/regression/${id}.fixtures.json`, import.meta.url);
  const { tolerances, test_cases: cases } = await (await fetch(url)).json();
  suite(`GLM fixtures: ${id}`, () => {
    for (const tc of cases) {
      test(tc.id, () => {
        if (tc.expected_error) {
          let thrown = null;
          try { run(tc.inputs); } catch (err) { thrown = err.constructor.name; }
          assertEqual(thrown, tc.expected_error.type);
          return;
        }
        const result = run(tc.inputs);
        const { relative: rel, absolute: abs } = tolerances.overrides?.[tc.tolerance_override] ?? tolerances.default;
        for (const [path, expected] of Object.entries(tc.expected)) {
          assertDeepClose(asStored(atPath(result, path)), expected, { rel, abs }, path);
        }
      });
    }
  });
}
