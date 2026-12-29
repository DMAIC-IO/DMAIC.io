/**
 * D.Mike — engines against the NIST Statistical Reference Datasets (certified
 * values, https://www.itl.nist.gov/div898/strd/).
 *
 * The fixtures hold only what NIST certifies. Where an engine misses the
 * tolerance, the tolerance stays and the case is listed in DEVIATIONS with the
 * measured error: it must neither grow nor stay listed once it is gone.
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
 * Known misses: `engine/dataset` → fields and a bound just above the measured
 * relative error. The list only gets shorter.
 *
 * The ANOVA misses need 2001 values per group with 7 constant leading digits,
 * or 13 constant leading digits. The real measurements (SiRstv, AtmWtAg) pass.
 */
const MEAN_ROUNDING = 'rounding error of the plainly summed means';
const UNCENTRED_FIT = 'the response enters the least squares fit without being centred';
const THROUGH_ORIGIN = 'R², F and degrees of freedom assume an intercept; no module offers a model without one';
const DEVIATIONS = {
  'oneWayANOVA/SmLs06': {
    reason: MEAN_ROUNDING,
    fields: { ss_between: 4e-7, ms_between: 4e-7, f_statistic: 4e-7, r_squared: 2e-7 },
  },
  'oneWayANOVA/SmLs07': {
    reason: MEAN_ROUNDING,
    fields: { ss_between: 2.1e-3, ms_between: 2.1e-3, f_statistic: 2e-3, r_squared: 1e-3 },
  },
  'oneWayANOVA/SmLs08': {
    reason: MEAN_ROUNDING,
    fields: { ss_between: 7e-3, ms_between: 7e-3, f_statistic: 7e-3, r_squared: 4e-3 },
  },
  'oneWayANOVA/SmLs09': {
    reason: MEAN_ROUNDING,
    fields: {
      ss_between: 0.31, ms_between: 0.31, f_statistic: 0.34, r_squared: 0.22,
      ss_within: 0.06, ms_within: 0.06, residual_sd: 0.03,
    },
  },
  'regression, categorical factor/SmLs06': {
    reason: UNCENTRED_FIT,
    fields: { ss_between: 4e-7, ms_between: 4e-7, f_statistic: 4e-7 },
  },
  'regression, categorical factor/SmLs07': {
    reason: UNCENTRED_FIT,
    fields: { ss_between: 2e-3, ms_between: 2e-3, f_statistic: 2e-3 },
  },
  'regression, categorical factor/SmLs08': {
    reason: UNCENTRED_FIT,
    fields: {
      ss_between: 8e-3, ms_between: 8e-3, f_statistic: 0.03, r_squared: 9e-3,
      ss_within: 0.02, ms_within: 0.02, residual_sd: 8e-3,
    },
  },
  'regression, categorical factor/SmLs09': {
    reason: UNCENTRED_FIT,
    fields: {
      ss_between: 0.31, ms_between: 0.31, f_statistic: 0.91, r_squared: 0.78,
      ss_within: 6.1, ms_within: 6.1, residual_sd: 1.7,
    },
  },
  'fitFromSpec/NoInt1': {
    reason: THROUGH_ORIGIN,
    fields: { r_squared: 1.2, df_regression: 1, ss_regression: 1.01, f_statistic: 1 },
  },
  'fitFromSpec/NoInt2': {
    reason: THROUGH_ORIGIN,
    fields: { r_squared: 0.42, df_regression: 1, ss_regression: 1, f_statistic: 1 },
  },
};

/**
 * One test per dataset: every returned field against its certified value.
 * @param {string} engine
 * @param {object} fixture
 * @param {(inputs: object) => object} run - fields named as in `expected`
 */
function checkAll(engine, fixture, run) {
  for (const tc of fixture.test_cases) {
    const known = DEVIATIONS[`${engine}/${tc.id}`];
    test(`${engine}: ${tc.description}`, () => {
      const tol = fixture.tolerances.overrides[tc.tolerance_override];
      const got = run(tc.inputs);
      const problems = [];
      for (const [field, value] of Object.entries(got)) {
        const dev = deviation(value, tc.expected[field], tol);
        const worst = known?.fields[field];
        const text = `${field} = ${value}, certified ${tc.expected[field]}, error ${dev.toExponential(1)}`;
        if (worst === undefined && dev > tol.relative) problems.push(`${text} > ${tol.relative}`);
        if (worst !== undefined && dev > worst) problems.push(`${text} > recorded ${worst}`);
        if (worst !== undefined && dev <= tol.relative) problems.push(`${text}: within tolerance, remove it from DEVIATIONS`);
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
