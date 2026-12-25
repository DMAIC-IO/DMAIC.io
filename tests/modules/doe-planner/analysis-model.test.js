/**
 * DoE Planner: the model behind the dispersion analysis (domain/analysis.js) —
 * the terms of the design, aliased terms left out by rank, saturated models
 * trimmed, quadratic effects named as such. Reference values: statsmodels
 * OLS 0.14 on the same model matrix.
 */
import { suite, test, assert, assertEqual, assertDeepEqual, assertAlmostEqual } from '../../test-utils.js';
import { analyzeResponse, computeDispersionAnalysis } from '../../../js/modules/doe-planner/domain/analysis.js';
import { designModelTerms } from '../../../js/engines/doe-terms.js';

/** Two-level full factorial in standard order, first factor fastest. */
const full = (k) => Array.from({ length: 2 ** k }, (_, i) => Array.from({ length: k }, (__, j) => ((i >> j) & 1 ? 1 : -1)));

/** 2^(4-1), D = ABC. */
const HALF_4 = full(3).map((r) => [...r, r[0] * r[1] * r[2]]);
const Y_HALF_4 = [45, 71, 48, 65, 68, 60, 80, 65];

/** 2^(7-4), every column of the 8 runs carries a main effect. */
const SATURATED_7 = full(3).map(([a, b, c]) => [a, b, c, a * b, a * c, b * c, a * b * c]);

const CCD_2 = [...full(2), [-1.414, 0], [1.414, 0], [0, -1.414], [0, 1.414], [0, 0], [0, 0], [0, 0]];
const Y_CCD_2 = [76.5, 78, 77, 79.5, 75.6, 78.4, 77, 78.5, 79.9, 80.3, 80];

const lenthFixtures = await (await fetch(new URL('../../fixtures/doe/dispersion-lenth.fixtures.json', import.meta.url))).json();

const names = (a) => a.coefficients.map((c) => c.term);
const coef = (a, term) => a.coefficients.find((c) => c.term === term);

/** Two replicates per point whose variance is exactly `variance(row)`. */
function replicate(points, mean, variance) {
  const out = { codedMatrix: [], stdOrder: [], y: [] };
  points.forEach((row, i) => {
    const d = Math.sqrt(variance(row, i) / 2);
    for (const s of [-1, 1]) {
      out.codedMatrix.push(row);
      out.stdOrder.push(i + 1);
      out.y.push(mean(row, i) + s * d);
    }
  });
  return out;
}

suite('DoE analysis model: aliased and saturated designs', () => {
  test('2^(4-1): estimable interactions stay, one degree of freedom is left (statsmodels)', () => {
    const a = analyzeResponse(HALF_4, Y_HALF_4, ['A', 'B', 'C', 'D']);
    assertDeepEqual(names(a), ['Intercept', 'A', 'B', 'C', 'D', 'A×B', 'A×C']);
    assertEqual(a.anovaError.df, 1);
    const ref = {
      'A': [2.5, 0.5],
      'B': [1.75, 0.6111997756],
      'C': [5.5, 0.2715994976],
      'D': [0.25, 0.9365489651],
      'A×B': [-2, 0.570446575],
      'A×C': [-8.25, 0.1873155419],
    };
    for (const [term, [b, p]] of Object.entries(ref)) {
      assertAlmostEqual(coef(a, term).coefficient, b, 1e-6, term);
      assertAlmostEqual(coef(a, term).p, p, 1e-6, `p ${term}`);
    }
    assertAlmostEqual(a.rSquared, 0.9470058293587706, 1e-9);
  });

  test('2^(4-1): aliased terms name their partner, the trimmed term is reported', () => {
    const a = analyzeResponse(HALF_4, Y_HALF_4, ['Temp', 'Time', 'Speed', 'Load']);
    assertDeepEqual(a.aliasedTerms, [
      { term: 'Time×Speed', with: ['Temp×Load'] },
      { term: 'Time×Load', with: ['Temp×Speed'] },
      { term: 'Speed×Load', with: ['Temp×Time'] },
    ]);
    assertDeepEqual(a.saturatedTerms, ['Temp×Load']);
  });

  test('2^(7-4): a result instead of none, the trimmed main effect is reported', () => {
    const a = analyzeResponse(SATURATED_7, [3, 5, 4, 9, 6, 7, 2, 8]);
    assertDeepEqual(names(a), ['Intercept', 'A', 'B', 'C', 'D', 'E', 'F']);
    assertDeepEqual(a.saturatedTerms, ['G']);
    assertEqual(a.anovaError.df, 1);
  });

  test('full factorial with spare runs: nothing aliased, nothing trimmed', () => {
    const a = analyzeResponse([...full(2), ...full(2)], [12.3, 18.7, 14.1, 23.5, 11.9, 19.1, 13.8, 24.2]);
    assertDeepEqual(names(a), ['Intercept', 'A', 'B', 'A×B']);
    assertDeepEqual(a.aliasedTerms, []);
    assertDeepEqual(a.saturatedTerms, []);
  });

  test('no term left to test: no model', () => {
    assertEqual(analyzeResponse([[-1, 0], [1, 0]], [1, 2]), null);
  });
});

suite('DoE analysis model: terms of the design', () => {
  test('central composite design: quadratic terms enter the model (statsmodels)', () => {
    const a = analyzeResponse(CCD_2, Y_CCD_2, ['A', 'B'], 0.05, { terms: designModelTerms(CCD_2) });
    assertDeepEqual(names(a), ['Intercept', 'A', 'B', 'A²', 'B²', 'A×B']);
    const ref = {
      'A': [0.9950502526, 0.0001462738],
      'B': [0.5152027956, 0.0030679498],
      'A²': [-1.4397770419, 5.68775e-05],
      'B²': [-1.0646637577, 0.0002437303],
      'A×B': [0.25, 0.1259037512],
    };
    for (const [term, [b, p]] of Object.entries(ref)) {
      assertAlmostEqual(coef(a, term).coefficient, b, 1e-6, term);
      assertAlmostEqual(coef(a, term).p, p, 1e-6, `p ${term}`);
    }
    assertAlmostEqual(a.rSquared, 0.9851008314329179, 1e-9);
  });

  test('chosen terms are the model, also without an interaction', () => {
    const a = analyzeResponse(full(3), Y_HALF_4, ['A', 'B', 'C'], 0.05, { terms: ['I0_2', 'M2', 'M0'] });
    assertDeepEqual(names(a), ['Intercept', 'A', 'C', 'A×C']);
  });

  test('significant quadratic effect on the spread: kind quad, no level preferred', () => {
    // ln(s²) = 1 + 2·A² plus a small deviation per point.
    const noise = [0.02, -0.01, 0.01, -0.02, 0.01, 0.02, -0.02, 0.01, -0.01, 0.015, -0.005];
    const d = replicate(CCD_2, () => 50, (row, i) => Math.exp(1 + 2 * row[0] ** 2 + noise[i]));
    const r = computeDispersionAnalysis(d, d.y, ['A×1', 'B'], 0.05, { terms: designModelTerms(CCD_2) });
    const quad = r.significantDispersion.find((s) => s.term === 'A×1²');
    assert(quad, 'A² found');
    assertEqual(quad.kind, 'quad');
    assertEqual(quad.prefer, 'mid');
    assertAlmostEqual(quad.coefficient, 2, 0.05);
  });

  test('main effect whose factor name contains ×: still a preferred level', () => {
    const noise = [0.02, -0.03, 0.01, -0.02, 0.03, 0.01, -0.01, 0.02];
    const d = replicate(full(3), () => 50, (row, i) => Math.exp(1 + 2 * row[0] + noise[i]));
    const r = computeDispersionAnalysis(d, d.y, ['L×W', 'B', 'C']);
    const main = r.significantDispersion.find((s) => s.term === 'L×W');
    assertEqual(main.kind, 'main');
    assertEqual(main.prefer, 'low');
  });
});

suite('doe-planner dispersion: the term without a p-value, judged by Lenth\'s method', () => {
  /** @param {number[][]} points @param {number[][]} y values per point */
  const analysis = (points, y, opts) => computeDispersionAnalysis({
    codedMatrix: points.flatMap((p, i) => y[i].map(() => p)), stdOrder: points.flatMap((_p, i) => y[i].map(() => i + 1)),
  }, y.flat(), points[0].map((_v, j) => String.fromCharCode(65 + j)), 0.05, opts);
  /** Values with exactly this ln(s²): two replicates 10 ± d. */
  const pairs = (lnVar) => lnVar.map((v) => { const d = Math.sqrt(Math.exp(v) / 2); return [10 - d, 10 + d]; });

  for (const c of lenthFixtures.test_cases) {
    test(`${c.id}: ${c.description}`, () => {
      const r = analysis(c.inputs.points, c.inputs.y);
      const close = (a, b, what) => assertAlmostEqual(a, b, lenthFixtures.tolerances.default, what);
      assertDeepEqual(r.dispersionModel.saturatedTerms, [c.expected.untested]);
      assertEqual(r.lenth.reason, null);
      close(r.lenth.pse, c.expected.pse, 'pse');
      close(r.lenth.limit, c.expected.limit, 'limit');
      assertDeepEqual(r.lenth.effects.map((e) => [e.term, e.significant]), [[c.expected.untested, c.expected.significant]]);
      close(r.lenth.effects[0].effect, c.expected.effects[c.expected.untested], 'effect');
      // The terms with a p-value have the same effects as in the full model.
      for (const e of r.dispersionModel.coefficients.slice(1)) close(e.effect, c.expected.effects[e.term], e.term);
    });
  }

  test('a significant one joins the drivers without a p-value; the tested terms keep their verdicts', () => {
    const c = lenthFixtures.test_cases.find((x) => x.id === 'quarter-5-untested-active');
    const r = analysis(c.inputs.points, c.inputs.y);
    const own = r.dispersionModel.coefficients.filter((x) => x.significant).map((x) => x.term);
    assertDeepEqual(r.significantDispersion.map((d) => d.term), [...own, 'B×E']);
    const d = r.significantDispersion.at(-1);
    assertDeepEqual([d.p, d.kind, d.prefer, d.coefficient * 2], [null, 'ix', 'mid', d.effect]);
  });

  test('a main effect without a p-value names the better level', () => {
    // 2^(7-4): the seventh main effect is the one left out.
    const noise = [0.1, -0.05, 0.02, 0.08, -0.03, 0.04];
    const lnVar = SATURATED_7.map((p) => p.slice(0, 6).reduce((s, v, j) => s + v * noise[j], 0) - 2 * p[6]);
    const r = analysis(SATURATED_7, pairs(lnVar), { terms: SATURATED_7[0].map((_v, j) => `M${j}`) });
    assertDeepEqual(r.lenth.effects.map((e) => [e.term, e.significant]), [['G', true]]);
    assertDeepEqual([r.significantDispersion.at(-1).kind, r.significantDispersion.at(-1).prefer], ['main', 'high']);
  });

  test('every term has a p-value: nothing to judge', () => {
    assertEqual(analysis(full(3), pairs([1, 2, 1, 3, 2, 1, 2, 2.5])).lenth, null);
  });

  test('no limit where the method does not hold', () => {
    const lnVar = [1, 2, 1.4, 3];
    const reason = (points, y) => { const { lenth } = analysis(points, y); return [lenth.reason, lenth.limit, lenth.effects]; };
    const none = (why) => [why, null, []];
    const uneven = pairs(lnVar);
    uneven[2] = [...uneven[2], 10];
    assertDeepEqual(reason(full(2), uneven), none('lenthDesign'), 'different numbers of replicates');
    assertDeepEqual(reason([...full(2).slice(0, 3), [0, 0]], pairs(lnVar)), none('lenthDesign'), 'a point off the corners');
    const zero = pairs([1, 2, 1.4, 3, 2, 1, 1.7, 2]);
    zero[5] = [10, 10];
    assertDeepEqual(reason(HALF_4, zero), none('lenthDesign'), 'a point without variance drops out');
    assertDeepEqual(reason(full(2), full(2).map(() => [9, 11])), none('noNoise'), 'the same variance everywhere');
    assertDeepEqual(reason(HALF_4, HALF_4.map((_p, i) => [0.1 + i / 3, 0.4 + i / 3])), none('noNoise'), 'the same up to rounding');
  });
});
