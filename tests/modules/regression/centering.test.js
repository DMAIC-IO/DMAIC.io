/**
 * Regression: models of the DoE planner, and free models with the option
 * `centerPredictors`, are tested in centered units —
 * against statsmodels on shifted columns, what stays as in the ordinary fit,
 * and which models are not centered.
 */
import { suite, test, assertEqual, assertDeepEqual, assertClose, assertTrue } from '../../test-utils.js';
import { State } from '../../../js/modules/regression/domain/model.js';
import { analyze } from '../../../js/modules/regression/domain/analyze.js';
import { anovaTable, centeringPoints, coefficientTable } from '../../../js/modules/regression/domain/tables.js';
import { centeringLines, effectsLines, splitPlotLines } from '../../../js/modules/regression/viewmodel/present.js';
import { checkTableDescriptor } from '../../../js/core/table-export/descriptor.js';
import { planLinkUpdate } from '../../../js/core/table-link/link-plan.js';
import { linkMeta } from '../../../js/core/table-link/link-meta.js';
import { buildRecord } from '../../../js/modules/regression/domain/record.js';
import { tPValue } from '../../../js/engines/math-utils.js';
import { evaluateDerived } from '../../../js/core/derived.js';
import { sheetSource } from '../../helpers/sheet-source.js';
import { twoCubed, excludedExcept } from '../../helpers/two-cubed.js';

const fixtures = await (await fetch(new URL('../../fixtures/regression/centered-tests.fixtures.json', import.meta.url))).json();
const caseOf = (/** @type {string} */ id) => fixtures.test_cases.find((/** @type {any} */ c) => c.id === id);
const FACTORIAL = caseOf('factorial-2x2-replicated');
const SOURCE = { experimentId: 'p', sourceColumn: 'y', transform: 'identity' };

const ref = (/** @type {string} */ c) => ({ instanceId: 'ws1', sheetId: 's1', columnId: c });
const t = (/** @type {string} */ k, /** @type {any} */ p) => (k === 'numberLang' ? 'en' : p ? `${k}:${JSON.stringify(p)}` : k);
const near = (/** @type {number} */ a, /** @type {number} */ e, /** @type {string} */ m) => assertClose(a, e, Math.max(1e-8, Math.abs(e) * 1e-6), m);
const sheetOf = (/** @type {any} */ c) => ({ ...structuredClone(c.inputs.columns), y: [...c.inputs.y] });
const TYPES = { Machine: 'text' };

/** The model of a reference case, taken over from a planner unless `rest` says otherwise. */
const make = (/** @type {any} */ c, rest = {}) => {
  const ids = Object.keys(c.inputs.columns);
  const squares = ids.map((id) => `${id}²`).filter((id) => !c.inputs.terms.includes(id));
  return State.fromJSON({
    _schema: { version: '1.0' }, colRefs: ids.map(ref), yRef: ref('y'), polyDegree: 2,
    excludedTerms: squares, activeImportSource: SOURCE, ...rest,
  });
};
const read = (/** @type {any} */ m, /** @type {any} */ sheet) => evaluateDerived(m, sheetSource(sheet, { types: TYPES }), ['result', 'effects'], t);
const resultOf = (/** @type {any} */ c, rest = {}) => read(make(c, rest), sheetOf(c)).result;
const FREE = { activeImportSource: null };
const MEAN = { ...FREE, centerPredictors: 'mean' };
const MIDDLE = { ...FREE, centerPredictors: 'middle' };
/** The model of a reference case with the reference point it is meant for. */
const restOf = (/** @type {any} */ c) => ({
  ...(c.inputs.reference === 'mean' ? MEAN : {}),
  ...(c.id === 'mean-main-effects' ? { polyDegree: 1, excludedTerms: [] } : {}),
});
const by = (/** @type {any} */ r, /** @type {string} */ term) => r.coefficients.find((/** @type {any} */ c) => c.term === term);

suite('regression centered tests: reference values', () => {
  for (const c of fixtures.test_cases) {
    test(`${c.id}: coefficients and terms as statsmodels on shifted columns`, () => {
      const r = resultOf(c, restOf(c));
      assertEqual(r.centering.reference, c.inputs.reference);
      assertDeepEqual(r.centering.missing, []);
      assertDeepEqual(r.centering.points.map((/** @type {any} */ p) => p.predictor), c.expected.points.map((/** @type {any} */ p) => p.predictor));
      r.centering.points.forEach((/** @type {any} */ p, /** @type {number} */ i) => near(p.at, c.expected.points[i].at, p.predictor));
      assertDeepEqual(r.coefficients.map((/** @type {any} */ x) => x.term).sort(), c.expected.coefficients.map((/** @type {any} */ x) => x.name).sort());
      for (const e of c.expected.coefficients) {
        const own = by(r, e.name);
        near(own.coeff, e.coeff, `${e.name} coefficient`);
        near(own.se, e.se, `${e.name} se`);
        near(own.t, e.t, `${e.name} t`);
        near(own.pval, e.p, `${e.name} p`);
        assertClose((own.ciLow + own.ciHigh) / 2, e.coeff, 1e-8, `${e.name} interval`);
      }
      assertEqual(r.anova.terms.length, c.expected.terms.length);
      for (const e of c.expected.terms) {
        const own = r.anova.terms.find((/** @type {any} */ x) => x.term === e.id);
        assertEqual(own.df, e.df, `${e.id} df`);
        near(own.ss, e.ss, `${e.id} ss`);
        near(own.f, e.f, `${e.id} F`);
        near(own.p, e.p, `${e.id} p`);
      }
    });
  }

  test('ANOVA, coefficient table and effects give the same p', () => {
    const { result, effects } = read(make(FACTORIAL), sheetOf(FACTORIAL));
    for (const e of effects.groups[0].effects) {
      const row = result.anova.terms.find((/** @type {any} */ x) => x.term === e.term);
      near(by(result, e.term).pval, row.p, `${e.term} coefficient table`);
      near(tPValue(e.value, result.anova.error.df), row.p, `${e.term} effects`);
    }
  });

  test('a narrow range far from zero gives the p values of the coded design', () => {
    const { Temp, Time } = FACTORIAL.inputs.columns;
    const far = { Temp: Temp.map((/** @type {number} */ v) => 3025 + (v - 160) * 2.5), Time: Time.map((/** @type {number} */ v) => 1000 + (v - 40) / 40), y: FACTORIAL.inputs.y };
    const r = read(make(FACTORIAL), far).result;
    for (const e of FACTORIAL.expected.terms) near(by(r, e.id).pval, e.p, e.id);
  });
});

suite('regression centered tests: what stays', () => {
  test('equation, fit statistics, VIF and the ANOVA totals', () => {
    for (const c of fixtures.test_cases) {
      const own = resultOf(c, restOf(c));
      const free = resultOf(c, { ...restOf(c), ...FREE, centerPredictors: 'none' });
      for (const k of ['equation', 'n', 'R2', 'adjR2', 'R2pred', 'Se', 'Fstat', 'fPVal', 'dw']) assertEqual(own[k], free[k], `${c.id} ${k}`);
      for (const k of ['regression', 'error', 'total']) assertDeepEqual(own.anova[k], free.anova[k], `${c.id} ${k}`);
      assertDeepEqual(own.coefficients.map((/** @type {any} */ x) => x.vif), free.coefficients.map((/** @type {any} */ x) => x.vif), c.id);
      assertTrue(!('centering' in free), `${c.id} free`);
    }
  });

  test('prediction and the saved model stay in original units', () => {
    const src = sheetSource(sheetOf(FACTORIAL));
    const [own, free] = [{}, FREE].map((rest) => {
      const m = /** @type {any} */ (make(FACTORIAL, rest));
      const fit = analyze(m, src).poly;
      return { yHat: fit.reg.predict([155, 45]), rec: /** @type {any} */ (buildRecord(m, src, fit, [], '2026-12-23T00:00:00Z')) };
    });
    assertEqual(own.yHat, free.yHat);
    for (const k of ['coef', 'termSet', 'spec', 'sigma2', 'df', 'rSqAdj', 'factorSpec', 'dataHash']) assertDeepEqual(own.rec[k], free.rec[k], k);
  });

  test('main effects only: nothing to center', () => {
    const own = resultOf(FACTORIAL, { polyDegree: 1, excludedTerms: [] });
    assertDeepEqual(own, resultOf(FACTORIAL, { polyDegree: 1, excludedTerms: [], ...FREE }));
  });

  test('without a lower-order term the tests stay in original units and it is named', () => {
    const excludedTerms = ['Temp', 'Temp²', 'Time²'];
    const { centering, ...own } = resultOf(FACTORIAL, { excludedTerms });
    assertDeepEqual(centering, { reference: 'middle', points: [], missing: ['Temp'] });
    assertDeepEqual(own, resultOf(FACTORIAL, { excludedTerms, ...FREE }));
  });

  test('a saturated model has centered coefficients and no tests', () => {
    const m = State.fromJSON({
      _schema: { version: '1.0' }, colRefs: ['A', 'B', 'C'].map(ref), yRef: ref('y'), polyDegree: 3,
      excludedTerms: excludedExcept(), activeImportSource: SOURCE,
    });
    const r = read(m, twoCubed([[180, 220], [10, 20], [3, 5]])).result;
    assertClose(by(r, 'A').coeff, 5 / 20, 1e-9, 'A per unit');
    assertClose(by(r, 'Intercept').coeff, 50, 1e-9, 'prediction at the middle');
    assertDeepEqual([by(r, 'A').se, by(r, 'A').t, by(r, 'A').pval], [null, null, null]);
    assertClose(r.anova.terms.find((/** @type {any} */ x) => x.term === 'A').ss, 200, 1e-8, 'sum of squares');
  });
});

suite('regression centered tests: when they apply', () => {
  test('releasing the import returns to original units at once', () => {
    const m = make(FACTORIAL);
    const sheet = sheetOf(FACTORIAL);
    assertTrue('centering' in read(m, sheet).result);
    m.execute({ type: 'releaseImport' });
    assertDeepEqual(read(m, sheet).result, resultOf(FACTORIAL, FREE));
  });

  test('a column changed by hand moves the reference point', () => {
    const m = make(FACTORIAL);
    const sheet = { ...sheetOf(FACTORIAL), Other: FACTORIAL.inputs.columns.Time.map((/** @type {number} */ v) => v / 10) };
    read(m, sheet);
    m.colRefs = /** @type {any} */ ([ref('Temp'), ref('Other')]);
    m.excludedTerms = ['Temp²', 'Other²'];
    const { centering } = read(m, sheet).result;
    assertDeepEqual(centering.points, [{ predictor: 'Temp', at: 160 }, { predictor: 'Other', at: 4 }]);
  });

  test('a factor without a term has no reference point', () => {
    const { centering } = resultOf(caseOf('ccd-two-factors'), { excludedTerms: ['Time', 'Temp·Time', 'Time²'] });
    assertDeepEqual(centering.points, [{ predictor: 'Temp', at: 160 }]);
  });
});

suite('regression centered tests: option of a free model', () => {
  const MAIN = { polyDegree: 1, excludedTerms: [] };
  const QUADRATIC = caseOf('mean-quadratic');

  test('off by default: original units', () => {
    assertEqual(/** @type {any} */ (State.fromJSON({ _schema: { version: '1.0' } })).centerPredictors, 'none');
    assertTrue(!('centering' in resultOf(FACTORIAL, FREE)));
  });

  test('the middle of the range gives the numbers of a planner model', () => {
    for (const c of [FACTORIAL, caseOf('ccd-two-factors'), caseOf('categorical-factor'), QUADRATIC]) {
      assertDeepEqual(resultOf(c, MIDDLE), resultOf(c), c.id);
    }
  });

  test('ANOVA, coefficient table and effects give the same p at the mean', () => {
    const { result, effects } = read(make(QUADRATIC, MEAN), sheetOf(QUADRATIC));
    for (const e of effects.groups[0].effects) {
      const row = result.anova.terms.find((/** @type {any} */ x) => x.term === e.term);
      near(by(result, e.term).pval, row.p, `${e.term} coefficient table`);
      near(tPValue(e.value, result.anova.error.df), row.p, `${e.term} effects`);
    }
  });

  test('main effects only: just the intercept moves', () => {
    const [own, free] = [MEAN, FREE].map((o) => resultOf(QUADRATIC, { ...MAIN, ...o }));
    for (const term of ['Temp', 'Time']) near(by(own, term).pval, by(free, term).pval, term);
    const mean = QUADRATIC.inputs.y.reduce((/** @type {number} */ s, /** @type {number} */ v) => s + v, 0) / QUADRATIC.inputs.y.length;
    near(by(own, 'Intercept').coeff, mean, 'intercept is the mean of Y');
  });

  test('the mean of the used rows only', () => {
    const sheet = sheetOf(FACTORIAL);
    sheet.Temp[0] = 9999;
    sheet.y[0] = null;
    const rest = FACTORIAL.inputs.columns.Temp.slice(1);
    const { centering } = read(make(FACTORIAL, MEAN), sheet).result;
    near(centering.points[0].at, rest.reduce((/** @type {number} */ s, /** @type {number} */ v) => s + v, 0) / rest.length, 'Temp');
  });

  test('no effect on planner models, split-plot models and other types', () => {
    assertDeepEqual(resultOf(QUADRATIC, { centerPredictors: 'mean' }), resultOf(QUADRATIC));
    const c = caseOf('ccd-two-factors');
    const sheet = { ...sheetOf(c), wp: c.inputs.y.map((/** @type {number} */ _, /** @type {number} */ i) => i % 4) };
    const wp = (/** @type {any} */ o) => read(make(c, { ...o, wholePlotRef: ref('wp') }), sheet).result;
    assertDeepEqual(wp(MEAN), wp(FREE));
    const single = (/** @type {any} */ o) => resultOf(QUADRATIC, { ...o, regType: 'exponential', excludedTerms: [] });
    assertDeepEqual(single(MEAN), single(FREE));
  });

  test('a missing lower-order term is named, only categorical predictors need no notice', () => {
    const { centering } = resultOf(QUADRATIC, { ...MEAN, excludedTerms: ['Temp'] });
    assertDeepEqual(centering, { reference: 'mean', points: [], missing: ['Temp'] });
    const c = caseOf('mean-categorical');
    assertTrue(!('centering' in resultOf(c, { ...MAIN, ...MEAN, excludedTerms: ['Temp'] })));
  });

  test('switching the option recalculates at once and the field is active only where it counts', () => {
    const m = /** @type {any} */ (make(QUADRATIC, FREE));
    const sheet = sheetOf(QUADRATIC);
    read(m, sheet);
    m.centerPredictors = 'mean';
    assertEqual(read(m, sheet).result.centering.reference, 'mean');
    m.centerPredictors = 'middle';
    assertEqual(read(m, sheet).result.centering.reference, 'middle');
    const active = (/** @type {any} */ o) => evaluateDerived(make(QUADRATIC, o), sheetSource(sheet), ['activeParams'], t).activeParams.includes('centerPredictors');
    assertDeepEqual([active(FREE), active({}), active({ ...FREE, wholePlotRef: ref('Temp') }), active({ ...FREE, regType: 'power' })], [true, false, false, false]);
  });
});

suite('regression centered tests: display', () => {
  const fitOf = (rest = {}, more = {}) => analyze(/** @type {any} */ (make(FACTORIAL, rest)), sheetSource({ ...sheetOf(FACTORIAL), ...more })).poly;
  const WITHOUT_TEMP = { excludedTerms: ['Temp', 'Temp²', 'Time²'] };
  /** Two whole plots per level of Temp are not needed: hierarchy is checked first. */
  const WP = { wp: FACTORIAL.inputs.y.map((/** @type {number} */ _, /** @type {number} */ i) => Math.floor(i / 2)) };

  test('one notice: centered, or the terms that prevent it', () => {
    assertDeepEqual(centeringLines(fitOf(), t), ['centeredInfo']);
    assertDeepEqual(centeringLines(fitOf(WITHOUT_TEMP), t), ['centeredHierarchy:{"terms":"Temp"}']);
    assertDeepEqual(centeringLines(fitOf(FREE), t), []);
    assertDeepEqual(centeringLines(null, t), []);
    assertDeepEqual(centeringLines(fitOf(MEAN), t), ['centeredInfoMean']);
    assertDeepEqual(centeringLines(fitOf(MIDDLE), t), ['centeredInfo']);
    assertDeepEqual(centeringLines(fitOf({ ...MEAN, ...WITHOUT_TEMP }), t), ['centeredHierarchyMean:{"terms":"Temp"}']);
    for (const o of [MEAN, MIDDLE]) assertDeepEqual(centeringLines(fitOf({ ...o, polyDegree: 1, excludedTerms: [] }), t), ['centeredInterceptOnly']);
  });

  test('a split-plot model names missing terms only once', () => {
    const fit = fitOf({ ...WITHOUT_TEMP, wholePlotRef: ref('wp') }, WP);
    assertDeepEqual(centeringLines(fit, t), []);
    assertDeepEqual(splitPlotLines(fit, t), ['splitPlotReason_hierarchy:{"terms":"Temp"}']);
  });

  test('a column names the reference points, the title does not: a linked sheet keeps its name', () => {
    const POINTS = 'Temp = 160; Time = 40';
    const [a, c] = /** @type {any[]} */ ([anovaTable(fitOf(), t), coefficientTable(fitOf(), t)]);
    for (const d of [a, c]) {
      checkTableDescriptor(d);
      assertDeepEqual(d.columns.at(-1), { key: 'centeredAt', label: 'centeredColumn', type: 'text' });
    }
    assertDeepEqual([a.title, c.title], ['anovaTable', 'coefTable']);
    // Regression, three terms, residuals, total: only the term rows are centered.
    assertDeepEqual(a.rows.map((/** @type {any[]} */ r) => r.at(-1)), [null, POINTS, POINTS, POINTS, null, null]);
    // Four coefficients, two excluded squares without numbers.
    assertDeepEqual(c.rows.map((/** @type {any[]} */ r) => r.at(-1)), [POINTS, POINTS, POINTS, POINTS, null, null]);
    for (const rest of [FREE, WITHOUT_TEMP]) {
      for (const d of /** @type {any[]} */ ([anovaTable(fitOf(rest), t), coefficientTable(fitOf(rest), t)])) {
        assertTrue(!d.columns.some((/** @type {any} */ x) => x.key === 'centeredAt'));
      }
    }
  });

  test('a linked table follows the units: the column comes and is emptied', () => {
    const now = /** @type {any} */ (coefficientTable(fitOf(), t));
    const free = /** @type {any} */ (coefficientTable(fitOf(FREE), t));
    const ref0 = { id: 'l1', source: 'r1', table: 'coefficients', params: {}, lang: 'en' };
    const plan = (/** @type {any} */ from, /** @type {any} */ to) => JSON.stringify(planLinkUpdate({
      instanceId: 'w', sheetId: 's', ref: ref0, descriptor: to, sourceTitle: 'R', yesNo: ['y', 'n'], state: 'ok',
      columns: from.columns.map((/** @type {any} */ c, /** @type {number} */ i) => ({
        id: c.key, name: c.label, type: c.type, meta: linkMeta(ref0, c.key, 'R', 'ok'), values: from.rows.map((/** @type {any[]} */ r) => r[i]),
      })),
    }));
    assertTrue(plan(free, now).includes('"to":"append","name":"centeredColumn"'), 'a link from before the update');
    assertTrue(plan(now, free).includes('{"to":"centeredAt","values":[]}'), 'back in original units');
  });

  test('without tests the notice speaks of the coefficients', () => {
    assertDeepEqual(centeringLines({ ...fitOf(), saturated: true }, t), ['centeredInfoCoefficients']);
    assertDeepEqual(centeringLines({ ...fitOf(MEAN), saturated: true }, t), ['centeredInfoCoefficientsMean']);
    const wp = [...WP.wp];
    wp[0] = /** @type {any} */ (null);
    const fit = fitOf({ wholePlotRef: ref('wp') }, { wp });
    assertEqual(fit.splitPlot.reason, 'missingWholePlot');
    assertDeepEqual(centeringLines(fit, t), ['centeredInfoCoefficients']);
  });

  test('reference points in the number format of the text language, without grouping like the equation', () => {
    const r = { centering: { points: [{ predictor: 'Temp', at: 20.5 }, { predictor: 'Druck', at: -5 }, { predictor: 'pH', at: 0.1 + 0.2 }, { predictor: 'n', at: 3025 }], missing: [] } };
    assertEqual(centeringPoints(r, () => 'de'), 'Temp = 20,5; Druck = -5; pH = 0,3; n = 3025');
    assertEqual(centeringPoints(r, () => 'en'), 'Temp = 20.5; Druck = -5; pH = 0.3; n = 3025');
    assertEqual(centeringPoints(fitOf(FREE), t), '');
  });

  test('the effects say whether the tables can differ', () => {
    const e = /** @type {any} */ ({ reason: null, missing: [], omitted: [], groups: [] });
    assertDeepEqual(effectsLines(e, t, fitOf()), ['effectsCentered']);
    assertDeepEqual(effectsLines(e, t, fitOf(FREE)), ['effectsCenteredOnly']);
    assertDeepEqual(effectsLines(e, t, fitOf(MEAN)), ['effectsCenteredMean']);
    for (const rest of [{}, FREE]) assertDeepEqual(effectsLines(e, t, fitOf({ polyDegree: 1, excludedTerms: [], ...rest })), ['effectsCentered'], 'main effects only');
  });
});
