/**
 * GLM engine against its fixtures: logistic, Poisson and negative binomial
 * regression, ROC/AUC, Hosmer-Lemeshow and the overdispersion check; and whole
 * fits against statsmodels (fixtures/glm).
 */
import { suite, test, assertDeepClose, assertEqual } from '../test-utils.js';
import {
  runLogisticRegression, runPoissonRegression, runNegBinRegression,
  computeROC, hosmerLemeshow, overdispersionCheck, fitGLM,
  hatValues, cookDistance, computeGLMVIF, classificationTable,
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

/** The fit with its diagnostics, under the names of the fixtures in fixtures/glm. */
function fullFit({ xColumns, y, family, theta, cutoff, hosmerGroups, ...opts }) {
  const X = y.map((_, i) => [1, ...xColumns.map((c) => c[i])]);
  const fit = fitGLM(X, y, { ...opts, familyName: family, theta: theta ?? undefined });
  const hat = hatValues(X, fit.invXtWX, fit.irlsWeights);
  const first5 = (v) => v.slice(0, 5);
  return {
    ...fit,
    theta: fit.family.theta,
    vifs: computeGLMVIF(X, fit.irlsWeights),
    fittedValues_first5: first5(fit.fittedValues),
    devianceResiduals_first5: first5(fit.devianceResiduals),
    pearsonResiduals_first5: first5(fit.pearsonResiduals),
    hatValues_first5: first5(hat),
    cookDistance_first5: first5(cookDistance(fit.pearsonResiduals, hat, fit.p, fit.dispersion)),
    overdispersion: overdispersionCheck(fit.pearsonResiduals, fit.n, fit.p),
    ...(family === 'binomial' && !opts.weights && {
      rocAUC: computeROC(y, fit.fittedValues).auc,
      hosmerLemeshow: hosmerLemeshow(y, fit.fittedValues, hosmerGroups),
      classificationTable: classificationTable(y, fit.fittedValues, cutoff),
    }),
  };
}

/** The value reduced to the keys of the expected one: the engine returns more than the fixtures state. */
const likeExpected = (v, expected) => (expected && typeof expected === 'object' && !Array.isArray(expected) && v
  ? Object.fromEntries(Object.keys(expected).map((k) => [k, likeExpected(v[k], expected[k])])) : v);

const FULL_FITS = ['glm-logistic-solder', 'glm-binomial-weighted', 'glm-poisson-defects',
  'glm-quasipoisson-overdispersed', 'glm-negbin-complaints', 'glm-negbin-near-poisson'];

suite('GLM fits against statsmodels', () => {
  for (const name of FULL_FITS) {
    test(name, async () => {
      const url = new URL(`../fixtures/glm/${name}.fixtures.json`, import.meta.url);
      const { tolerances, test_cases: cases } = await (await fetch(url)).json();
      for (const tc of cases) {
        const result = fullFit(tc.inputs);
        for (const [key, expected] of Object.entries(tc.expected)) {
          const ofTheta = key === 'theta' || key === 'family';
          const { relative: rel, absolute: abs } = (ofTheta && tolerances.overrides?.theta_dependent) || tolerances.default;
          assertDeepClose(asStored(likeExpected(result[key], expected)), expected, { rel, abs }, key);
        }
      }
    });
  }
});
