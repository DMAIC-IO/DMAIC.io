/**
 * Regression: models of the DoE planner are tested in centered units —
 * against statsmodels on shifted columns, what stays as in the ordinary fit,
 * and which models are not centered.
 */
import { suite, test, assertEqual, assertDeepEqual, assertClose, assertTrue } from '../../test-utils.js';
import { State } from '../../../js/modules/regression/domain/model.js';
import { analyze } from '../../../js/modules/regression/domain/analyze.js';
import { anovaTable, centeringPoints, coefficientTable } from '../../../js/modules/regression/domain/tables.js';
import { centeringLines, effectsLines, splitPlotLines } from '../../../js/modules/regression/viewmodel/present.js';
import { checkTableDescriptor } from '../../../js/core/table-export/descriptor.js';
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
const by = (/** @type {any} */ r, /** @type {string} */ term) => r.coefficients.find((/** @type {any} */ c) => c.term === term);

suite('regression centered tests: reference values', () => {
  for (const c of fixtures.test_cases) {
    test(`${c.id}: coefficients and terms as statsmodels on shifted columns`, () => {
      const r = resultOf(c);
      assertDeepEqual(r.centering, { points: c.expected.points, missing: [] });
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
      const own = resultOf(c);
      const free = resultOf(c, FREE);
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
    assertDeepEqual(centering, { points: [], missing: ['Temp'] });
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
  });

  test('a split-plot model names missing terms only once', () => {
    const fit = fitOf({ ...WITHOUT_TEMP, wholePlotRef: ref('wp') }, WP);
    assertDeepEqual(centeringLines(fit, t), []);
    assertDeepEqual(splitPlotLines(fit, t), ['splitPlotReason_hierarchy:{"terms":"Temp"}']);
  });

  test('the table titles name the units, the coefficients also the reference points', () => {
    const [a, c] = [anovaTable(fitOf(), t), coefficientTable(fitOf(), t)];
    checkTableDescriptor(/** @type {any} */ (a));
    checkTableDescriptor(/** @type {any} */ (c));
    assertEqual(a?.title, 'anovaTable (centeredTitle)');
    assertEqual(c?.title, 'coefTable (centeredTitle: Temp = 160; Time = 40)');
    for (const rest of [FREE, WITHOUT_TEMP]) {
      assertDeepEqual([anovaTable(fitOf(rest), t)?.title, coefficientTable(fitOf(rest), t)?.title], ['anovaTable', 'coefTable']);
    }
  });

  test('reference points in the number format of the text language', () => {
    const r = { centering: { points: [{ predictor: 'Temp', at: 20.5 }, { predictor: 'Druck', at: -5 }, { predictor: 'pH', at: 0.1 + 0.2 }], missing: [] } };
    assertEqual(centeringPoints(r, () => 'de'), 'Temp = 20,5; Druck = -5; pH = 0,3');
    assertEqual(centeringPoints(r, () => 'en'), 'Temp = 20.5; Druck = -5; pH = 0.3');
    assertEqual(centeringPoints(fitOf(FREE), t), '');
  });

  test('the effects say whether the tables can differ', () => {
    const e = /** @type {any} */ ({ reason: null, missing: [], omitted: [], groups: [] });
    assertDeepEqual(effectsLines(e, t, fitOf()), ['effectsCentered']);
    assertDeepEqual(effectsLines(e, t, fitOf(FREE)), ['effectsCenteredOnly']);
  });
});
