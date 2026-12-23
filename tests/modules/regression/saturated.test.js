/**
 * Regression: saturated models (as many columns as rows) — exact coefficients,
 * no statistic that would need an error estimate.
 */
import { suite, test, assertEqual, assertDeepEqual, assertClose, assertTrue } from '../../test-utils.js';
import { State } from '../../../js/modules/regression/domain/model.js';
import { analyze, degreeAvailability } from '../../../js/modules/regression/domain/analyze.js';
import { buildRecord } from '../../../js/modules/regression/domain/record.js';
import { coefView, kpisOf, tabsOf, EN_DASH } from '../../../js/modules/regression/viewmodel/present.js';
import { ssItemsOf, bandsUnavailable } from '../../../js/modules/regression/viewmodel/charts.js';
import { evaluateDerived } from '../../../js/core/derived.js';
import { sheetSource } from '../../helpers/sheet-source.js';
import { twoCubed, excludedExcept, EFFECTS } from '../../helpers/two-cubed.js';

const ref = (/** @type {string} */ c) => ({ instanceId: 'ws1', sheetId: 's1', columnId: c });
const t = (/** @type {string} */ k) => k;
const make = (rest = {}) => State.fromJSON({
  _schema: { version: '1.0' }, colRefs: ['A', 'B', 'C'].map(ref), yRef: ref('y'), polyDegree: 3, excludedTerms: excludedExcept(), ...rest,
});
const read = (rest = {}, sheet = twoCubed()) => evaluateDerived(make(rest), sheetSource(sheet), ['result', 'error', 'activeDegrees'], t);
const fitOf = (rest = {}, sheet = twoCubed()) => analyze(/** @type {any} */ (make(rest)), sheetSource(sheet)).poly;
const RESIDUAL_TABS = ['residuals', 'order', 'qq', 'histogram'];
const tabIds = (/** @type {any} */ r) => tabsOf(r, t).map((x) => x.id);

suite('regression: saturated model', () => {
  test('coefficients are exact and carry no test', () => {
    const { result } = read();
    const by = Object.fromEntries(result.coefficients.map((/** @type {any} */ c) => [c.term, c]));
    assertClose(by.A.coeff, 5, 1e-9);
    assertClose(by['A·B'].coeff, 2, 1e-9);
    for (const c of result.coefficients) assertDeepEqual([c.se, c.t, c.pval, c.ciLow, c.ciHigh], [null, null, null, null, null], c.term);
  });

  test('no statistic pretends to be a number', () => {
    const { result } = read();
    assertEqual(result.saturated, true);
    assertDeepEqual([result.Se, result.Fstat, result.fPVal, result.adjR2, result.R2pred, result.dw], [null, null, null, null, null, null]);
    assertClose(result.R2, 1, 1e-12);
    assertDeepEqual(result.anova.error, { ss: 0, df: 0, ms: null });
    assertEqual(result.anova.total.df, 7, 'n - 1');
    assertDeepEqual([result.anova.regression.f, result.anova.regression.p], [null, null]);
    for (const row of result.anova.terms) assertDeepEqual([row.f, row.p], [null, null], row.term);
  });

  test('the sums of squares stay', () => {
    const r = fitOf();
    const a = ssItemsOf(r, t).find((x) => x.label === 'A');
    assertClose(/** @type {any} */ (a).ss, 200, 1e-8);
  });

  test('the views show no error statistics', () => {
    const r = fitOf();
    assertTrue(!tabIds(r).some((id) => RESIDUAL_TABS.includes(id)), 'no residual tabs');
    const k = /** @type {any} */ (kpisOf(r, 0.05, t, 'de'));
    assertDeepEqual([k.se.value, k.f.value, k.p.value, k.adjR2.value, k.dw.value, k.r2pred], [EN_DASH, EN_DASH, EN_DASH, EN_DASH, EN_DASH, null]);
    assertEqual(k.r2.mod, '');
    assertEqual(coefView(r, 0.05, false, 'de').hasDetails, false);
  });

  test('excluding a term brings the tests and the residual tabs back', () => {
    const rest = { excludedTerms: [...excludedExcept(), 'A·B·C'] };
    const { result } = read(rest);
    assertEqual(result.anova.error.df, 1);
    assertTrue(!('saturated' in result));
    assertTrue(result.coefficients.every((/** @type {any} */ c) => c.pval !== null));
    assertTrue(RESIDUAL_TABS.every((id) => tabIds(fitOf(rest)).includes(id)));
  });

  test('fewer rows than columns are refused', () => {
    const sheet = Object.fromEntries(Object.entries(twoCubed()).map(([k, v]) => [k, v.slice(1)]));
    const { result, error } = read({}, sheet);
    assertEqual(result, null);
    assertEqual(error.reason, 'errInsufficientDf');
  });

  test('the saved model has no error variance', () => {
    const m = make();
    const src = sheetSource(twoCubed());
    const rec = /** @type {any} */ (buildRecord(/** @type {any} */ (m), src, fitOf(), [], '2026-12-23T00:00:00Z'));
    assertDeepEqual([rec.sigma2, rec.df, rec.rSqAdj, rec.lofPValue], [null, null, null, null]);
    assertEqual(rec.coef.length, Object.keys(EFFECTS).length + 1);
  });

  test('with a whole plot column: analysis without tests', () => {
    const sheet = { ...twoCubed(), wp: twoCubed().A };
    const { result } = read({ wholePlotRef: ref('wp') }, sheet);
    assertEqual(result.splitPlot.reason, null);
    assertEqual(result.saturated, true);
    for (const row of result.anova.terms) assertEqual(row.p, null, row.term);
  });

  test('one X: degree 2 on three points is offered and fitted, without bands', () => {
    const sheet = { A: [1, 2, 3], y: [1, 4, 2] };
    const rest = { colRefs: [ref('A')], polyDegree: 2, excludedTerms: [] };
    const d = read(rest, sheet);
    assertDeepEqual(d.activeDegrees, [1, 2]);
    assertEqual(d.result.saturated, true);
    assertEqual(bandsUnavailable(fitOf(rest, sheet)), 'saturated');
    assertDeepEqual(degreeAvailability(/** @type {any} */ (make(rest)), sheetSource(sheet)).options.map((o) => o.disabled), [false, false, true]);
  });
});
