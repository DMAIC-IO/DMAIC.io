/**
 * D.Mike — engines against the NIST Statistical Reference Datasets (certified
 * values, https://www.itl.nist.gov/div898/strd/).
 *
 * The fixtures hold only what NIST certifies. Every engine meets the tolerance
 * of every dataset; it is never loosened for one of them.
 */

import { suite, test, assertEqual, assertTrue } from '../test-utils.js';
import { mean, stddev } from '../../js/engines/stats-utils.js';
import { oneWayANOVA } from '../../js/engines/hypothesis-test-engine.js';
import { anovaTable } from '../../js/engines/variance-components-engine.js';
import { fitFromSpec } from '../../js/engines/regression-engine.js';

const loadFixture = async (name) =>
  (await fetch(new URL(`../fixtures/nist-strd/${name}.fixtures.json`, import.meta.url))).json();

/** An exact fit has F = ∞; a residual of rounding noise makes it a huge finite number. */
const EXACT_FIT_F = 1e15;

/**
 * Relative error of a result; where NIST certifies 0, the absolute error in
 * units of the case's absolute tolerance, scaled so that `limit` is the bound.
 */
function deviation(actual, certified, tol) {
  if (Array.isArray(certified)) {
    assertEqual(actual.length, certified.length);
    return Math.max(...certified.map((c, i) => deviation(actual[i], c, tol)));
  }
  if (!(typeof actual === 'number') || Number.isNaN(actual)) return Infinity;
  if (certified === 'Infinity') return actual > EXACT_FIT_F ? 0 : Infinity;
  if (certified === 0) return Math.abs(actual) / tol.absolute * tol.relative;
  return Math.abs(actual - certified) / Math.abs(certified);
}

/**
 * One test per dataset: every returned field against its certified value.
 * @param {string} engine
 * @param {object} fixture
 * @param {(inputs: object) => object} run - fields named as in `expected`
 */
function checkAll(engine, fixture, run) {
  for (const tc of fixture.test_cases) {
    test(`${engine}: ${tc.description}`, () => {
      const tol = fixture.tolerances.overrides[tc.tolerance_override];
      const got = run(tc.inputs);
      const problems = [];
      for (const [field, value] of Object.entries(got)) {
        const dev = deviation(value, tc.expected[field], tol);
        if (dev > tol.relative) {
          problems.push(`${field} = ${value}, certified ${tc.expected[field]}, error ${dev.toExponential(1)} > ${tol.relative}`);
        }
      }
      assertTrue(problems.length === 0, problems.join('; '));
    });
  }
}

const univariate = await loadFixture('univariate');
const anova = await loadFixture('one-way-anova');
const regression = await loadFixture('linear-regression');

suite('NIST StRD — univariate summary statistics', () => {
  checkAll('stats-utils', univariate, ({ data }) => ({ mean: mean(data), stddev: stddev(data) }));
});

/** Long format: response and the treatment label of each row. */
const long = (groups) => ({
  y: groups.flat(),
  labels: groups.flatMap((g, i) => g.map(() => String(i + 1))),
});

suite('NIST StRD — one-way ANOVA', () => {
  checkAll('oneWayANOVA', anova, ({ groups }) => {
    const r = oneWayANOVA(groups);
    return {
      df_between: r.df1, ss_between: r.SSB, ms_between: r.MSB, f_statistic: r.statistic,
      df_within: r.df2, ss_within: r.SSW, ms_within: r.MSW, r_squared: r.R2, residual_sd: r.S,
    };
  });

  checkAll('variance components', anova, ({ groups }) => {
    const { y, labels } = long(groups);
    const { rows: [between], error } = anovaTable({
      response: y, factorValues: [labels], terms: [{ id: 'A', factorIndices: [0] }],
    });
    return {
      df_between: between.df, ss_between: between.ss, ms_between: between.ms,
      df_within: error.df, ss_within: error.ss, ms_within: error.ms, f_statistic: between.ms / error.ms,
    };
  });

  checkAll('regression, categorical factor', anova, ({ groups }) => {
    const { y, labels } = long(groups);
    const { ols, blocks: [between] } = fitFromSpec({
      predictors: [{ id: 'A', kind: 'categorical', levels: groups.map((_, i) => String(i + 1)) }],
      terms: [{ id: 'A', factors: [{ id: 'A' }] }],
    }, { columns: { A: labels }, y });
    return {
      df_between: between.df, ss_between: between.ss, ms_between: between.ms, f_statistic: between.fStat,
      df_within: ols.dfError, ss_within: ols.SSE, ms_within: ols.MSE, r_squared: ols.rSquared, residual_sd: ols.sigma,
    };
  });
});

suite('NIST StRD — linear regression', () => {
  checkAll('fitFromSpec', regression, ({ y, x, degree, intercept }) => {
    const ids = x.map((_, i) => `x${i + 1}`);
    const { ols } = fitFromSpec({
      predictors: ids.map(id => ({ id, kind: 'continuous' })),
      terms: ids.flatMap(id => Array.from({ length: degree }, (_, d) => (
        { id: `${id}^${d + 1}`, factors: [{ id, degree: d + 1 }] }))),
      includeIntercept: intercept,
    }, { columns: Object.fromEntries(ids.map((id, i) => [id, x[i]])), y });
    return {
      coefficients: ols.beta, standard_errors: ols.seBeta, residual_sd: ols.sigma, r_squared: ols.rSquared,
      df_regression: ols.dfModel, ss_regression: ols.SSR, f_statistic: ols.fStatistic,
      df_residual: ols.dfError, ss_residual: ols.SSE, ms_residual: ols.MSE,
    };
  });
});
