/**
 * D.Mike — Capability of non-normal data: quantile method and Box-Cox.
 * Reference values: SciPy, see `generator_script` in the fixture.
 */
import { suite, test, assertAlmostEqual, assertDeepEqual, assertEqual, assertTrue } from '../test-utils.js';
import { quantileCapability, boxCoxCapability, naturalLowerBound } from '../../js/engines/nonnormal-capability-engine.js';
import { analyze } from '../../js/engines/process-capability-engine.js';

const fixture = await (await fetch(new URL('../fixtures/capability/nonnormal.fixtures.json', import.meta.url))).json();
const VALUES = fixture.values;
const { relative, absolute } = fixture.tolerances.default;

/** @param {number|null} actual @param {number|null} expected @param {string} [what] @param {number} [rel] */
function near(actual, expected, what = '', rel = relative) {
  if (expected === null) { assertEqual(actual, null, what); return; }
  assertAlmostEqual(actual, expected, Math.max(absolute, Math.abs(expected) * rel), what);
}
const EXPONENTIAL = { target: null, distribution: 'exponential', params: { 'λ': 1 } };
const numbersOf = (o) => Object.entries(o).flatMap(([k, v]) => (
  typeof v === 'number' ? [[k, v]] : v && typeof v === 'object' ? numbersOf(v) : []));

suite('non-normal capability — SciPy reference', () => {
  for (const { id, inputs, expected } of fixture.test_cases) {
    test(id, () => {
      if (inputs.distribution) {
        const r = quantileCapability({ target: null, ...inputs }, VALUES);
        for (const k of ['low', 'median', 'high']) near(r.quantiles[k], expected[k], k);
        for (const k of ['Pp', 'PPU', 'PPL', 'Ppk', 'ppmBelowLsl', 'ppmAboveUsl']) near(r[k], expected[k], k);
        return;
      }
      const { lambda, ...rest } = inputs;
      const r = boxCoxCapability({ target: null, ...rest }, lambda, VALUES);
      near(r.transformed.xbar, expected.mean, 'mean');
      for (const k of ['s', 'sigmaWithin', 'lsl', 'usl']) near(r.transformed[k], expected[k], k);
      for (const k of ['Cp', 'Cpk', 'Pp', 'Ppk']) near(r[k], expected[k], k);
      near(r.ppmTotal, expected.ppmTotal, 'ppmTotal', 1e-6);
    });
  }
});

suite('non-normal capability — quantile method', () => {
  test('exponential, upper limit only: closed form', () => {
    const r = quantileCapability({ ...EXPONENTIAL, lsl: null, usl: 5 }, VALUES);
    near(r.PPU, 0.7281757145556709);
    assertEqual(r.Ppk, r.PPU);
    near(r.ppmAboveUsl, 6737.946999085467);
    near(r.zBenchOverall, 2.4706, 'z', 1e-3);
    near(r.sigmaLevelShifted, r.zBenchOverall + 1.5);
    assertEqual(r.basis, 'ppk');
    assertEqual(r.overall, 'fail');
  });
  test('exponential, both limits', () => {
    const r = quantileCapability({ ...EXPONENTIAL, lsl: 0.1, usl: 5 }, VALUES);
    near(r.PPL, 0.8574014056327334);
    near(r.Pp, 0.7417077738931606);
    near(r.Ppk, 0.7281757145556709);
  });
  test('what needs σ within or an interval is null', () => {
    const r = quantileCapability({ ...EXPONENTIAL, lsl: 0.1, usl: 5 }, VALUES);
    for (const k of ['Cp', 'Cpk', 'CPU', 'CPL', 'CpCI', 'CpkCI', 'PpCI', 'PpkCI', 'sigmaWithin', 'withinMethod', 'withinDf',
      'ppmWithinTotal', 'ppmWithinBelowLsl', 'ppmWithinAboveUsl', 'zBenchWithin', 'sigmaLevel', 'cpkStatus', 'cpStatus', 'transformed']) {
      assertEqual(r[k], null, k);
    }
  });
  test('has every key of the normal result', () => {
    const r = quantileCapability({ ...EXPONENTIAL, lsl: 0.1, usl: 5 }, VALUES);
    const b = boxCoxCapability({ lsl: 0.3, usl: 16, target: null }, 0.5, VALUES);
    for (const k of Object.keys(analyze({ lsl: 0.3, usl: 16, target: null }, VALUES))) assertTrue(k in r && k in b, k);
    assertDeepEqual(Object.keys(r).sort(), Object.keys(b).sort());
  });
  test('a normal distribution gives Pp, Ppk and PPM of the normal engine', () => {
    const n = analyze({ lsl: 0.3, usl: 16, target: null }, VALUES);
    const r = quantileCapability({ lsl: 0.3, usl: 16, target: null, distribution: 'normal', params: { 'μ': n.xbar, 'σ': n.s } }, VALUES);
    for (const k of ['Pp', 'PPU', 'PPL', 'Ppk']) near(r[k], n[k], k, 1e-9);
    for (const k of ['ppmBelowLsl', 'ppmAboveUsl', 'ppmTotal']) near(r[k], n[k], k, 1e-6);
  });
  test('LSL 0 is a natural bound: only the upper side counts', () => {
    const r = quantileCapability({ ...EXPONENTIAL, lsl: 0, usl: 5 }, VALUES);
    assertDeepEqual([r.PPL, r.Pp, r.lslNatural, r.hasLsl, r.lsl, r.ppmBelowLsl, r.T], [null, null, true, true, 0, 0, 5]);
    near(r.Ppk, 0.7281757145556709);
  });
});

suite('non-normal capability — Box-Cox', () => {
  test('LSL 0 is a natural bound', () => {
    const r = boxCoxCapability({ lsl: 0, usl: 16, target: null }, 0.5, VALUES);
    assertDeepEqual([r.CPL, r.Cp, r.PPL, r.Pp, r.CpCI, r.PpCI, r.lsl, r.transformed.lsl, r.lslNatural], [null, null, null, null, null, null, 0, null, true]);
    assertDeepEqual([r.ppmBelowLsl, r.ppmWithinBelowLsl, r.ppmObservedBelowLsl], [0, 0, 0]);
    assertEqual(r.Cpk, r.CPU);
  });
  test('location, spread, limits and observed PPM stay in the original unit', () => {
    const raw = analyze({ lsl: 1, usl: 9, target: 4 }, VALUES);
    const r = boxCoxCapability({ lsl: 1, usl: 9, target: 4 }, 0.5, VALUES);
    for (const k of ['n', 'xbar', 's', 'sigmaOverall', 'xmin', 'xmax', 'T', 'mid', 'targetVal', 'lsl', 'usl', 'twoSided',
      'ppmObservedBelowLsl', 'ppmObservedAboveUsl', 'ppmObservedTotal']) assertEqual(r[k], raw[k], k);
    assertEqual(r.sigmaWithin, null);
    assertEqual(r.basis, 'cpk');
    assertEqual(r.overall, r.cpkStatus);
    assertTrue(raw.ppmObservedAboveUsl > 0);
  });
});

suite('non-normal capability — edges', () => {
  test('naturalLowerBound: LSL at or below 0, never for normal', () => {
    assertDeepEqual([
      naturalLowerBound('weibull', 0), naturalLowerBound('boxcox', -1), naturalLowerBound('weibull', 0.1),
      naturalLowerBound('weibull', null), naturalLowerBound('normal', 0),
    ], [true, true, false, false, false]);
  });
  // Reference: mpmath with 60 digits, z solved from ln Q(z) = ln p.
  for (const [what, distribution, params, limits, z] of [
    ['exponential', 'exponential', { 'λ': 1 }, { lsl: null, usl: 1000 }, 44.615747731969403],
    ['Weibull', 'weibull', { k: 1.5, 'λ': 5 }, { lsl: null, usl: 1000 }, 75.142379846193554],
    ['Weibull, lower limit', 'weibull', { k: 200, 'λ': 5 }, { lsl: 0.1, usl: null }, 39.441354081472904],
    ['lognormal', 'lognormal', { 'μ_log': 0, 'σ_log': 0.1 }, { lsl: null, usl: Math.exp(5) }, 50],
    ['lognormal, both limits, the nearer one counts', 'lognormal', { 'μ_log': 0, 'σ_log': 0.1 }, { lsl: Math.exp(-6), usl: Math.exp(5) }, 50],
    ['gamma beyond 1 − F', 'gamma', { 'α': 2.5, 'β': 1 }, { lsl: null, usl: 60 }, 10.08746184122896],
    ['gamma', 'gamma', { 'α': 2.5, 'β': 1 }, { lsl: null, usl: 2000 }, 62.989212177720839],
    ['gamma, lower limit', 'gamma', { 'α': 200, 'β': 1 }, { lsl: 1, usl: null }, 41.462819086676982],
    ['gamma with a large shape', 'gamma', { 'α': 200000, 'β': 1 }, { lsl: null, usl: 240000 }, 84.092215271371204],
    ['gamma with a large shape, lower limit', 'gamma', { 'α': 200000, 'β': 1 }, { lsl: 160000, usl: null }, 96.214731420591177],
  ]) {
    test(`Z.bench where the rejects fall below the number range: ${what}`, () => {
      const r = quantileCapability({ target: null, ...limits, distribution, params }, VALUES);
      near(r.zBenchOverall, z, 'z', 1e-6);
      near(r.sigmaLevelShifted, z + 1.5, 'shifted', 1e-6);
    });
  }
  test('gamma: the upper tail keeps its digits beyond 1 − F', () => {
    const r = quantileCapability({ target: null, lsl: null, usl: 60, distribution: 'gamma', params: { 'α': 2.5, 'β': 1 } }, VALUES);
    near(r.ppmAboveUsl * 1e18, 3.138579772755296, 'ppm', 1e-9);
  });
  test('limits far outside leave every number finite or null', () => {
    const params = { lognormal: { 'μ_log': 1, 'σ_log': 0.5 }, weibull: { k: 1.5, 'λ': 5 }, exponential: { 'λ': 0.2 }, gamma: { 'α': 2, 'β': 0.4 } };
    const results = Object.entries(params).map(([distribution, p]) => (
      quantileCapability({ lsl: 1e-9, usl: 1e6, target: null, distribution, params: p }, VALUES)));
    for (const lam of [-1, 0, 0.5]) results.push(boxCoxCapability({ lsl: 1e-9, usl: 1e6, target: null }, lam, VALUES));
    for (const r of results) for (const [k, v] of numbersOf(r)) assertTrue(Number.isFinite(v), `${r.evaluation} ${k}`);
  });
});
