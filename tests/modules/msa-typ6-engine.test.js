/**
 * DMAIC.io — MSA Typ 6 Engine Tests (msa-typ6-engine.test.js)
 * Unit tests for validate() — all error codes for the SPC-based Stability
 * MSA engine. analyze() itself is filled in incrementally by Tasks 3–6.
 */

import { suite, test, assert, assertClose, assertDeepEqual, assertEqual } from '../test-utils.js';
import { validate, analyze } from '../../js/engines/msa-typ6-engine.js';
import fixtures from '../fixtures/msa/msa-typ6-stability.fixtures.json' with { type: 'json' };

const CASE = (id) => fixtures.test_cases.find(c => c.id === id);

const OK = {
  chartType: 'i-mr',
  values: Array.from({ length: 20 }, (_, i) => i),
  limitsMode: 'from-study',
  baselineK: 10,
  alpha: 0.05,
  enabledRules: [1, 2, 3, 4, 5, 6],
};

suite('msa-typ6-engine — validate', () => {
  test('OK case returns ok=true', () => {
    const r = validate(OK);
    assert(r.ok, `expected ok, got ${r.code}`);
  });

  test('E_NO_VALUES: empty values array', () => {
    const r = validate({ ...OK, values: [] });
    assert(r.code === 'E_NO_VALUES', r.code);
  });

  test('E_TOO_FEW_POINTS: I-MR with < 10 points', () => {
    const r = validate({ ...OK, values: [1, 2, 3, 4, 5] });
    assert(r.code === 'E_TOO_FEW_POINTS', r.code);
  });

  test('E_INVALID_CHART_TYPE', () => {
    const r = validate({ ...OK, chartType: 'p-chart' });
    assert(r.code === 'E_INVALID_CHART_TYPE', r.code);
  });

  test('E_SUBGROUP_MISMATCH: xbar-r with subgroups length ≠ values length', () => {
    const r = validate({
      ...OK, chartType: 'xbar-r',
      values: Array.from({ length: 10 }, (_, i) => i),
      subgroups: [1, 1, 1],
    });
    assert(r.code === 'E_SUBGROUP_MISMATCH', r.code);
  });

  test('E_UNEQUAL_SUBGROUP_SIZES', () => {
    const r = validate({
      ...OK, chartType: 'xbar-r',
      values: [1, 2, 3, 4, 5, 6, 7], subgroups: [1, 1, 2, 2, 2, 3, 3],
    });
    assert(r.code === 'E_UNEQUAL_SUBGROUP_SIZES', r.code);
  });

  test('E_SUBGROUP_SIZE_OUT_OF_RANGE', () => {
    const r1 = validate({
      ...OK, chartType: 'xbar-r', values: [1, 2, 3, 4, 5, 6],
      subgroups: [1, 2, 3, 4, 5, 6],
    });
    assert(r1.code === 'E_SUBGROUP_SIZE_OUT_OF_RANGE', r1.code);
  });

  test('E_GIVEN_LIMITS_INVALID: missing mu0', () => {
    const r = validate({ ...OK, limitsMode: 'given', sigma0: 1, mu0: NaN });
    assert(r.code === 'E_GIVEN_LIMITS_INVALID', r.code);
  });

  test('E_GIVEN_LIMITS_INVALID: sigma0 <= 0', () => {
    const r = validate({ ...OK, limitsMode: 'given', mu0: 0, sigma0: 0 });
    assert(r.code === 'E_GIVEN_LIMITS_INVALID', r.code);
  });

  test('E_BASELINE_TOO_SMALL', () => {
    const r = validate({ ...OK, baselineK: 3 });
    assert(r.code === 'E_BASELINE_TOO_SMALL', r.code);
  });

  test('E_BASELINE_EXCEEDS_DATA', () => {
    const r = validate({ ...OK, values: Array.from({ length: 15 }, (_, i) => i), baselineK: 20 });
    assert(r.code === 'E_BASELINE_EXCEEDS_DATA', r.code);
  });

  test('E_INVALID_ALPHA', () => {
    const r = validate({ ...OK, alpha: 0.03 });
    assert(r.code === 'E_INVALID_ALPHA', r.code);
  });
});

suite('msa-typ6-engine — analyze (Grenzen-Berechnung)', () => {
  test('imr-stable: cl matches fixture', () => {
    const c = CASE('imr-stable');
    const r = analyze(c.inputs);
    assertClose(r.primary.cl, c.expected.cl, 1e-9, `cl: ${r.primary.cl} vs ${c.expected.cl}`);
  });

  test('imr-stable: ucl and lcl match fixture', () => {
    const c = CASE('imr-stable');
    const r = analyze(c.inputs);
    assertClose(r.primary.ucl, c.expected.ucl, 1e-9, `ucl: ${r.primary.ucl} vs ${c.expected.ucl}`);
    assertClose(r.primary.lcl, c.expected.lcl, 1e-9, `lcl: ${r.primary.lcl} vs ${c.expected.lcl}`);
  });

  test('xbar-r-stable: cl and sigma match fixture', () => {
    const c = CASE('xbar-r-stable');
    const r = analyze(c.inputs);
    assertClose(r.primary.cl, c.expected.cl, 1e-9, `cl: ${r.primary.cl} vs ${c.expected.cl}`);
    assertClose(r.primary.sigma, c.expected.sigma, 1e-9, `sigma: ${r.primary.sigma} vs ${c.expected.sigma}`);
  });

  test('given-limits: cl equals mu0', () => {
    const c = CASE('given-limits');
    const r = analyze(c.inputs);
    assertClose(r.primary.cl, c.inputs.mu0, 1e-9, `cl: ${r.primary.cl} vs mu0=${c.inputs.mu0}`);
  });
});

suite('msa-typ6-engine — analyze (Nelson-Regel-Aggregation)', () => {
  test('imr-outlier-rule1: single violation at expected index', () => {
    const c = CASE('imr-outlier-rule1');
    const r = analyze(c.inputs);
    const rule1 = r.primary.violations.filter(v => v.ruleId === 1);
    assert(rule1.length === 1, `rule 1 count: ${rule1.length}`);
    assert(rule1[0].index === 25, `rule 1 index: ${rule1[0].index}`);
    assert(r.ruleViolations.length === 1, `ruleViolations length: ${r.ruleViolations.length}`);
    assert(r.ruleViolations[0].primaryIndex === 25, `primaryIndex: ${r.ruleViolations[0].primaryIndex}`);
    assertDeepEqual(r.ruleViolations[0].ruleIds, [1], `ruleIds: ${JSON.stringify(r.ruleViolations[0].ruleIds)}`);
  });

  test('xbar-r-shift: ruleViolations aggregates multiple ruleIds per point', () => {
    const c = CASE('xbar-r-shift');
    const r = analyze(c.inputs);
    assert(r.ruleViolations.length >= 1, 'no violations aggregated');
    const multi = r.ruleViolations.find(v => Array.isArray(v.ruleIds) && v.ruleIds.length >= 1);
    assert(multi, 'ruleIds field missing');
    const bothRules = r.ruleViolations.find(v => Array.isArray(v.ruleIds) && v.ruleIds.length >= 2);
    assert(bothRules, 'expected at least one point with both rule 5 and rule 6 triggered');
  });
});

suite('msa-typ6-engine — analyze (Drift-Test)', () => {
  test('imr-drift: slope and pValue match fixture', () => {
    const c = CASE('imr-drift');
    const r = analyze(c.inputs);
    assertClose(r.drift.slope, c.expected.drift.slope, 1e-6, `slope: ${r.drift.slope} vs ${c.expected.drift.slope}`);
    assertClose(r.drift.pValue, c.expected.drift.pValue, 1e-6, `pValue: ${r.drift.pValue} vs ${c.expected.drift.pValue}`);
  });

  test('imr-stable: drift pValue >= alpha', () => {
    const c = CASE('imr-stable');
    const r = analyze(c.inputs);
    assert(r.drift.pValue >= c.inputs.alpha, `stable case should not detect drift: pValue=${r.drift.pValue}`);
  });
});

suite('msa-typ6-engine — drift over dates', () => {
  const day = (i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);

  test('I-MR: slope per day, intercept at the first date, same test as over the index', () => {
    const c = CASE('imr-drift').inputs;
    const byIndex = analyze(c).drift;
    const r = analyze({ ...c, timestamps: c.values.map((_, i) => day(i)) }).drift;
    assertClose(r.slope, byIndex.slope, 1e-9);
    assertClose(r.intercept, byIndex.intercept + byIndex.slope, 1e-9);
    assertClose(r.pValue, byIndex.pValue, 1e-9);
    assertEqual(r.slopeUnit, 'unit/day');
    assertEqual(byIndex.slopeUnit, 'unit/point');
  });

  test('x̄-R: one mean date per subgroup, also as time of a rule violation', () => {
    const c = CASE('xbar-r-shift').inputs;
    const ids = [...new Set(c.subgroups)];
    const r = analyze({ ...c, timestamps: c.subgroups.map((g) => day(7 * ids.indexOf(g))) });
    assertClose(r.drift.slope, analyze(c).drift.slope / 7, 1e-9);
    const v = r.ruleViolations[0];
    assertEqual(v.time, day(7 * v.primaryIndex));
  });

  test('a point without a readable time stays out of the regression', () => {
    const c = CASE('imr-drift').inputs;
    const timestamps = c.values.map((_, i) => day(i));
    timestamps[3] = null;
    timestamps[4] = 'kaputt';
    const r = analyze({ ...c, timestamps }).drift;
    assertEqual(r.df, c.values.length - 4);
    assertClose(r.slope, analyze(c).drift.slope, 5e-3);
    assert(r.pValue < 0.01, `pValue: ${r.pValue}`);
  });

  test('a perfect line is drift, not p = 1', () => {
    const r = analyze({ ...CASE('imr-drift').inputs, values: Array.from({ length: 50 }, (_, i) => i + 1) });
    assertEqual(r.drift.se, 0);
    assertEqual(r.drift.pValue, 0);
    assert(r.verdict.driver === 'both', r.verdict.driver);
  });
});

suite('msa-typ6-engine — no drift test possible', () => {
  const day = (i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
  const c = CASE('imr-stable').inputs;
  const codes = (r) => r.meta.warnings.map((w) => w.code);
  const CASES = {
    W_DRIFT_NO_TIMES: () => 'n/a',
    W_DRIFT_TOO_FEW_TIMES: (i) => (i < 2 ? day(i) : null),
    W_DRIFT_EQUAL_TIMES: () => day(0),
  };
  for (const [code, time] of Object.entries(CASES)) {
    test(`${code}: no slope and no p, the control chart decides`, () => {
      const r = analyze({ ...c, timestamps: c.values.map((_, i) => time(i)) });
      for (const key of ['slope', 'se', 'tStat', 'pValue', 'intercept', 'ciSlope']) assertEqual(r.drift[key], null, key);
      assertEqual(r.verdict.driftP, null);
      assertEqual(r.verdict.level, 'stable');
      assertEqual(r.interpretation.textKey, 'modules.msa-typ6.interpretation.stable.noDriftTest');
      assertDeepEqual(codes(r), [code]);
    });
  }

  test('rule violations keep their verdict', () => {
    const one = CASE('imr-outlier-rule1').inputs;
    const r = analyze({ ...one, timestamps: one.values.map(() => '') });
    assertEqual(r.verdict.level, 'marginal');
    assertEqual(r.interpretation.textKey, 'modules.msa-typ6.interpretation.marginal.noDriftTest');
  });

  test('the order warning looks at readable times only and changes no value', () => {
    const timestamps = c.values.map((_, i) => day(i));
    timestamps[3] = null;
    timestamps[4] = 'n/a';
    assertDeepEqual(codes(analyze({ ...c, timestamps })), []);
    const swapped = c.values.map((_, i) => day(i === 5 ? 6 : i === 6 ? 5 : i));
    const r = analyze({ ...c, timestamps: swapped });
    assertDeepEqual(codes(r), ['W_TIMESTAMPS_NON_MONOTONIC']);
    assertDeepEqual(r.primary.series, c.values);
  });
});

suite('msa-typ6-engine — analyze (Ampel-Verdikt + Warnungen)', () => {
  test('imr-stable: verdict stable, driver none', () => {
    const r = analyze(CASE('imr-stable').inputs);
    assert(r.verdict.level === 'stable', `level: ${r.verdict.level}`);
    assert(r.verdict.driver === 'none', `driver: ${r.verdict.driver}`);
  });

  test('imr-drift: verdict unstable, driver drift', () => {
    const r = analyze(CASE('imr-drift').inputs);
    assert(r.verdict.level === 'unstable', r.verdict.level);
    assert(r.verdict.driver === 'drift', r.verdict.driver);
  });

  test('xbar-r-shift: verdict unstable, driver nelson', () => {
    const r = analyze(CASE('xbar-r-shift').inputs);
    assert(r.verdict.level === 'unstable', r.verdict.level);
    assert(r.verdict.driver === 'nelson', r.verdict.driver);
  });

  test('imr-outlier-rule1: verdict marginal (1 violation, no drift)', () => {
    const r = analyze(CASE('imr-outlier-rule1').inputs);
    assert(r.verdict.level === 'marginal', r.verdict.level);
  });

  test('baseline-warnings: W_LIMITS_FROM_UNSTABLE_BASELINE emitted', () => {
    const r = analyze(CASE('baseline-warnings').inputs);
    const warn = r.meta.warnings.find(w => w.code === 'W_LIMITS_FROM_UNSTABLE_BASELINE');
    assert(warn, 'warning missing');
  });

  test('W_BASELINE_LT_20 when baselineK < 20', () => {
    const inputs = { ...CASE('imr-stable').inputs, baselineK: 15 };
    const r = analyze(inputs);
    const warn = r.meta.warnings.find(w => w.code === 'W_BASELINE_LT_20');
    assert(warn, 'W_BASELINE_LT_20 missing');
  });

  test('all fixtures: meta.warnings codes match expected.warnings', () => {
    for (const c of fixtures.test_cases) {
      const result = analyze(c.inputs);
      const actualCodes = result.meta.warnings.map(w => w.code).sort();
      const expectedCodes = (c.expected.warnings || []).map(w => (typeof w === 'string' ? w : w.code)).sort();
      assertEqual(JSON.stringify(actualCodes), JSON.stringify(expectedCodes),
        `case '${c.id}': warnings ${JSON.stringify(actualCodes)} !== expected ${JSON.stringify(expectedCodes)}`);
    }
  });
});

suite('msa-typ6-engine — default tests', () => {
  test('without enabledRules the stability study keeps tests 1–6 (not the control chart default)', () => {
    const { enabledRules: _enabledRules, ...noRules } = OK;
    const explicit = analyze(OK);
    const fallback = analyze(noRules);
    assertDeepEqual(fallback.primary.violations, explicit.primary.violations);
    assert(fallback.primary.violations.some(v => v.ruleId === 3), 'the trend must trip test 3');
  });
});

suite('msa-typ6-engine — no tests selected', () => {
  test('an empty enabledRules list checks no Nelson rule at all', () => {
    const r = analyze({ ...OK, enabledRules: [] });
    assertDeepEqual(r.primary.violations, []);
    assertDeepEqual(r.ruleViolations, []);
  });
});
