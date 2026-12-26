/**
 * Regression: split-plot models — ANOVA in centered units against the
 * reference values of the coded design, coefficients in the same units,
 * unbalanced data against lme4, reasons without tests, tables, chart entries, saved model and hand-over.
 */
import { suite, test, assertEqual, assertDeepEqual, assertClose, assertThrows, assertTrue } from '../../test-utils.js';
import { State } from '../../../js/modules/regression/domain/model.js';
import { analyze, predictAt } from '../../../js/modules/regression/domain/analyze.js';
import { anovaTable, coefficientTable } from '../../../js/modules/regression/domain/tables.js';
import { experimentOptions, importArgsOf } from '../../../js/modules/regression/domain/design-preset.js';
import { effectsOf } from '../../../js/modules/regression/domain/effects.js';
import { buildRecord } from '../../../js/modules/regression/domain/record.js';
import { anovaView, coefView, effectsLines, kpisOf, splitPlotLines, tabsOf } from '../../../js/modules/regression/viewmodel/present.js';
import { bandsUnavailable, scatterConfig, ssItemsOf } from '../../../js/modules/regression/viewmodel/charts.js';
import { confidenceBand, predictionBand, predictMulti } from '../../../js/engines/regression-engine.js';
import { regressionHandoverStack } from '../../../js/modules/doe-planner/domain/stacks.js';
import { evaluateDerived } from '../../../js/core/derived.js';
import { checkTableDescriptor } from '../../../js/core/table-export/descriptor.js';
import { sheetSource } from '../../helpers/sheet-source.js';

const fixtures = await (await fetch(new URL('../../fixtures/doe/split-plot.fixtures.json', import.meta.url))).json();
const REML = (await (await fetch(new URL('../../fixtures/doe/split-plot-reml.fixtures.json', import.meta.url))).json()).test_cases;
const CASE = fixtures.test_cases.find((/** @type {any} */ c) => c.id === 'full-2x2x2-one-hard');
const LEVELS = [[180, 220], [10, 20], [3, 5]];
/** Runs of the coded reference design in original units. */
const sheetOf = () => ({
  ...Object.fromEntries(['A', 'B', 'C'].map((id, j) => [id, CASE.inputs.X.map((/** @type {number[]} */ row) => LEVELS[j][row[j + 1] < 0 ? 0 : 1])])),
  y: [...CASE.inputs.y],
  wp: [...CASE.inputs.wholePlots],
});

const ref = (/** @type {string} */ c) => ({ instanceId: 'ws1', sheetId: 's1', columnId: c });
const t = (/** @type {string} */ k, /** @type {any} */ p) => (k === 'numberLang' ? 'en' : p ? `${k}:${JSON.stringify(p)}` : k);
const SQUARES = ['A²', 'B²', 'C²'];
const make = (rest = {}) => State.fromJSON({
  _schema: { version: '1.0' }, colRefs: ['A', 'B', 'C'].map(ref), yRef: ref('y'), wholePlotRef: ref('wp'),
  polyDegree: 2, excludedTerms: SQUARES, ...rest,
});
const fitOf = (rest = {}, sheet = sheetOf()) => analyze(/** @type {any} */ (make(rest)), sheetSource(sheet)).poly;
const resultOf = (rest = {}, sheet = sheetOf()) => evaluateDerived(make(rest), sheetSource(sheet), ['result'], t).result;
const near = (/** @type {number} */ a, /** @type {number} */ e, /** @type {string} */ m) => assertClose(a, e, Math.max(1e-8, Math.abs(e) * 1e-6), m);

suite('regression split-plot: analysis', () => {
  test('the ANOVA in original units equals the reference of the coded design', () => {
    const { anova, splitPlot } = resultOf();
    assertDeepEqual(splitPlot, { reason: null, missing: [] });
    near(anova.wholePlotError.ms, CASE.expected.wholePlotError.ms, 'whole plot error');
    near(anova.error.ms, CASE.expected.subplotError.ms, 'subplot error');
    assertDeepEqual([anova.wholePlotError.df, anova.error.df], [4, 13]);
    for (const e of CASE.expected.terms) {
      const row = anova.terms.find((/** @type {any} */ x) => x.term.replace('·', '') === e.id);
      near(row.ss, e.ss, `${e.id} ss`);
      near(row.f, e.f, `${e.id} F`);
      near(row.p, e.p, `${e.id} p`);
      assertEqual(row.testedAgainst, e.stratum === 'wp' ? 'wholePlot' : 'subplot', e.id);
    }
  });

  test('coefficients agree with the ANOVA', () => {
    const r = resultOf();
    assertDeepEqual(r.centering, { reference: 'middle', points: [{ predictor: 'A', at: 200 }, { predictor: 'B', at: 15 }, { predictor: 'C', at: 4 }], missing: [] });
    for (const row of r.anova.terms) {
      const c = r.coefficients.find((/** @type {any} */ x) => x.term === row.term);
      near(c.t ** 2, row.f, `${row.term} t²`);
      near(c.pval, row.p, `${row.term} p`);
      assertTrue(c.ciLow < c.coeff && c.coeff < c.ciHigh, `${row.term} interval`);
    }
  });

  test('main effects only: intercept and its standard error stay in original units', () => {
    const rest = { polyDegree: 1, excludedTerms: [] };
    const r = resultOf(rest);
    assertTrue(!('centering' in r));
    assertEqual(r.coefficients[0].coeff, resultOf({ ...rest, wholePlotRef: null }).coefficients[0].coeff);
    // At the middle the error of the slopes drops out: a standard error of the original intercept is larger.
    assertTrue(r.coefficients[0].se > resultOf().coefficients[0].se * 2, 'standard error of the prediction at 0');
  });

  test('no overall F test and no single standard error', () => {
    const r = resultOf();
    assertDeepEqual([r.Fstat, r.fPVal, r.Se, r.anova.regression.f, r.anova.regression.p], [null, null, null, null, null]);
    near(r.R2, resultOf({ wholePlotRef: null }).R2, 'R²');
  });

  test('text as whole plot; another model form ignores the column', () => {
    const sheet = sheetOf();
    const src = sheetSource({ ...sheet, wp: /** @type {any} */ (sheet.wp.map((/** @type {number} */ w) => `P${w}`)) }, { types: { wp: 'text' } });
    assertEqual(evaluateDerived(make(), src, ['result'], t).result.anova.wholePlotError.df, 4);
    assertEqual(resultOf({ regType: 'exponential' }).splitPlot, undefined);
  });

  test('a changed whole plot column is calculated anew', () => {
    const m = make();
    const sheet = sheetOf();
    const src = sheetSource(sheet);
    assertEqual(analyze(/** @type {any} */ (m), src).poly.splitPlot.reason, null);
    sheet.wp = sheet.wp.map((_, i) => i);
    assertEqual(analyze(/** @type {any} */ (m), src).poly.splitPlot.reason, 'singleRunPlots');
  });
});

/** The runs with response 4 missing: the reference case `factorial-one-missing`. */
const missingRun = () => {
  const sheet = /** @type {any} */ (sheetOf());
  sheet.y[3] = null;
  return sheet;
};

suite('regression split-plot: mixed model of unbalanced data', () => {
  const { expected } = REML.find((/** @type {any} */ c) => c.id === 'factorial-one-missing');
  const close = (/** @type {number} */ a, /** @type {number} */ e, /** @type {string} */ m) => assertClose(a, e, Math.max(1e-7, Math.abs(e) * 1e-5), m);
  const half = [20, 5, 1];

  test('ANOVA and coefficients against lme4 and pbkrtest', () => {
    const r = resultOf({}, missingRun());
    assertDeepEqual(r.splitPlot, { reason: null, missing: [], method: 'reml' });
    close(r.anova.wholePlotError.variance, expected.variances.wholePlot, 'whole plot variance');
    close(r.anova.error.variance, expected.variances.subplot, 'subplot variance');
    for (const e of expected.terms) {
      const row = r.anova.terms.find((/** @type {any} */ x) => x.term.replace('·', '') === e.id);
      for (const key of ['df', 'dfError', 'f', 'p']) close(row[key], e[key], `${e.id} ${key}`);
      assertDeepEqual([row.ss, row.ms, 'testedAgainst' in row], [null, null, false], e.id);
    }
    r.coefficients.slice(0, 4).forEach((/** @type {any} */ c, /** @type {number} */ j) => {
      const e = expected.coefficients[j];
      const scale = j === 0 ? 1 : half[j - 1];
      close(c.coeff * scale, e.coeff, `${c.term} coefficient`);
      close(c.se * scale, e.se, `${c.term} standard error`);
      close(c.pval, e.p, `${c.term} p`);
      assertTrue(c.ciLow < c.coeff && c.coeff < c.ciHigh, `${c.term} interval`);
    });
  });

  test('equation, prediction, residuals and R² come from the same model', () => {
    const fit = fitOf({}, missingRun());
    const b = expected.coefficients.map((/** @type {any} */ c) => c.coeff);
    // At the middle only the intercept of the coded design is left; one step up in A adds its coefficient.
    close(predictAt(fit, { A: 200, B: 15, C: 4 })?.yHat ?? NaN, b[0], 'middle');
    close(predictAt(fit, { A: 220, B: 15, C: 4 })?.yHat ?? NaN, b[0] + b[1], 'A high');
    close(fit.reg.predict([220, 15, 4]), b[0] + b[1], 'charts');
    fit.yHat.forEach((/** @type {number} */ v, /** @type {number} */ i) => near(v + fit.residuals[i], fit.ys[i], `row ${i}`));
    const sse = fit.residuals.reduce((/** @type {number} */ s, /** @type {number} */ e) => s + e * e, 0);
    near(fit.R2, 1 - sse / fit.SST, 'R²');
    assertDeepEqual([fit.Se, fit.adjR2, fit.R2pred, fit.dw, fit.Fstat], [null, null, null, null, null]);
    assertTrue(fit.equation.startsWith(`ŷ = ${fit._coefficients[0].toFixed(4)}`), fit.equation);
  });

  test('the saved model carries the coefficients of the mixed model', () => {
    const m = make();
    const src = sheetSource(missingRun());
    const { poly } = analyze(/** @type {any} */ (m), src);
    const rec = /** @type {any} */ (buildRecord(/** @type {any} */ (m), src, poly, [], '2026-12-24T00:00:00Z'));
    assertDeepEqual(rec.coef, poly._coefficients);
    assertDeepEqual([rec.sigma2, rec.df, rec.rSqAdj, rec.lofPValue], [null, null, null, null]);
  });

  test('table, view, notices and tabs', () => {
    const fit = fitOf({}, missingRun());
    const d = /** @type {any} */ (anovaTable(fit, t));
    checkTableDescriptor(d);
    checkTableDescriptor(/** @type {any} */ (coefficientTable(fit, t)));
    assertDeepEqual(d.columns.map((/** @type {any} */ c) => c.key), ['source', 'variance', 'df', 'dfError', 'f', 'p', 'centeredAt']);
    assertDeepEqual(d.rows.slice(-2).map((/** @type {any[]} */ r) => r[0]), ['sourceWholePlotError', 'sourceSubplotError']);
    assertTrue(!('totalRows' in d), 'the mixed model has no total');
    const v = /** @type {any} */ (anovaView(fit, 0.05, 'en', t));
    assertDeepEqual([v.mixed, v.upperErrors[0].variance, v.varSp, v.termRows[0].dfError], [true, '8.9614', '0.8824', '4.00']);
    assertDeepEqual(splitPlotLines(fit, t), ['splitPlotInfoReml']);
    assertTrue(!tabsOf(fit, t).some((x) => x.id === 'ss-pie'), 'no sums of squares');
    assertDeepEqual(ssItemsOf(fit, t), []);
  });

  test('effects by p-value: the p-values of lme4 against α, no term left out', () => {
    const fit = fitOf({}, missingRun());
    const e = /** @type {any} */ (effectsOf(fit, 0.05));
    assertDeepEqual([e.reason, e.omitted, e.groups.length], [null, [], 1]);
    const [g] = e.groups;
    assertDeepEqual([g.error, g.method, g.reason, g.df, g.pse], ['mixed', 'p', null, null, null]);
    assertClose(g.limit, 1.3010299956639813, 1e-12);
    assertEqual(g.effects.length, expected.terms.length);
    for (const x of expected.terms) {
      const bar = g.effects.find((/** @type {any} */ b) => b.term.replace('·', '') === x.id);
      close(10 ** -bar.value, x.p, `${x.id} p`);
      assertEqual(bar.significant, x.p < 0.05, x.id);
    }
    const sizes = g.effects.map((/** @type {any} */ b) => b.value);
    assertDeepEqual(sizes, [...sizes].sort((a, b) => b - a));
    assertDeepEqual(effectsLines(e, t, fit), ['effectsCentered']);
  });

  test('a negative whole plot variance is named', () => {
    const c = REML.find((/** @type {any} */ x) => x.id === 'negative-whole-plot-variance');
    const sheet = missingRun();
    let k = 0;
    sheet.y = sheet.y.map((/** @type {any} */ v) => (v === null ? null : c.inputs.y[k++]));
    const fit = fitOf({}, sheet);
    close(fit.splitPlot.mixed.variances.wholePlot, c.expected.variances.wholePlot, 'variance');
    assertDeepEqual(splitPlotLines(fit, t), ['splitPlotInfoReml', 'splitPlotNegativeVariance']);
  });

  test('one X: the curve follows the mixed model, there is no band', () => {
    const fit = fitOf({ colRefs: [ref('B')], polyDegree: 1, excludedTerms: [] }, missingRun());
    assertEqual(fit.splitPlot.reason, null);
    assertEqual(bandsUnavailable(fit), 'splitPlot');
    const { series } = /** @type {any} */ (scatterConfig(fit, { showCI: true, showPI: true, t, lang: 'en' }));
    assertDeepEqual(series.map((/** @type {any} */ s) => s.key), ['values', 'fit']);
  });

  test('missing lower-order terms: ordinary coefficients without tests, as for balanced data', () => {
    const r = resultOf({ excludedTerms: [...SQUARES, 'A'] }, missingRun());
    assertEqual(r.splitPlot.reason, 'hierarchy');
    assertEqual(r.splitPlot.method, undefined);
  });
});

suite('regression split-plot: no band with one X', () => {
  /** Four whole plots, each with both levels of X. */
  const ONE_X = { A: [10, 20, 10, 20, 10, 20, 10, 20], y: [50, 56, 53, 60, 47, 52, 51, 58], wp: [1, 1, 2, 2, 3, 3, 4, 4] };
  const rest = { colRefs: [ref('A')], polyDegree: 1, excludedTerms: [] };
  const keys = (/** @type {any} */ fit) => /** @type {any} */ (scatterConfig(fit, { showCI: true, showPI: true, t, lang: 'en' })).series.map((/** @type {any} */ s) => s.key);

  test('balanced data: tests as before, but neither band', () => {
    const fit = fitOf(rest, /** @type {any} */ (ONE_X));
    assertEqual(fit.splitPlot.reason, null);
    assertClose(fit.reg.predict([15]), 53.375, 1e-9);
    assertClose(fit.coefDetails[1].se, 0.04787135538781692, 1e-9);
    assertEqual(bandsUnavailable(fit), 'splitPlot');
    assertDeepEqual(keys(fit), ['values', 'fit']);
    assertDeepEqual([confidenceBand(fit, 15), predictionBand(fit, 15)], [null, null]);
    assertDeepEqual(predictMulti(fit, [15]), { yHat: fit.reg.predict([15]), piLow: null, piHigh: null });
    assertDeepEqual(predictAt(fit, { A: 15 }).piLow, null);
  });

  test('a split-plot model without tests has no band either', () => {
    const fit = fitOf(rest, /** @type {any} */ ({ ...ONE_X, wp: [1, 2, 3, 4, 5, 6, 7, 8] }));
    assertEqual(fit.splitPlot.reason, 'singleRunPlots');
    assertEqual(bandsUnavailable(fit), 'splitPlot');
    assertDeepEqual(keys(fit), ['values', 'fit']);
  });

  test('the same data without a whole plot column keep their bands', () => {
    const fit = fitOf({ ...rest, wholePlotRef: null }, /** @type {any} */ (ONE_X));
    assertEqual(bandsUnavailable(fit), null);
    assertDeepEqual(keys(fit), ['values', 'fit', 'ci', 'ci#2', 'pi', 'pi#2']);
    const { lower, upper } = /** @type {any} */ (confidenceBand(fit, 15));
    assertClose(lower, 50.785672761157564, 1e-9);
    assertClose(upper, 55.96432723884255, 1e-9);
  });
});

suite('regression split-plot: reasons without tests', () => {
  const without = (/** @type {any} */ r, /** @type {string} */ reason) => {
    assertEqual(r.splitPlot.reason, reason);
    assertDeepEqual(r.anova.terms, []);
    assertEqual(r.anova.wholePlotError, undefined);
    assertTrue(r.coefficients.every((/** @type {any} */ c) => c.pval === null && c.se === null), 'no p values');
  };
  test('no degree of freedom or no scatter within whole plots', () => {
    const cut = Object.fromEntries(Object.entries(sheetOf()).map(([k, v]) => [k, v.slice(0, 7)]));
    without(resultOf({}, /** @type {any} */ (cut)), 'noSubplotError');
    const flat = missingRun();
    flat.y = flat.y.map((v) => (v === null ? null : 7));
    without(resultOf({}, flat), 'notEstimable');
  });
  test('a missing whole plot', () => {
    const sheet = sheetOf();
    sheet.wp[3] = null;
    without(resultOf({}, sheet), 'missingWholePlot');
  });
  test('missing lower-order terms are named, also through a missing one', () => {
    const r = resultOf({ excludedTerms: [...SQUARES, 'A', 'C'] });
    without(r, 'hierarchy');
    assertDeepEqual(r.splitPlot.missing, ['A', 'C']);
    const deep = resultOf({ polyDegree: 3, excludedTerms: ['A', 'A·B', 'A²', 'B²', 'C²', 'A³', 'B³', 'C³', 'A²·B', 'A·B²', 'A²·C', 'A·C²', 'B²·C', 'B·C²'] });
    assertDeepEqual(deep.splitPlot.missing, ['A', 'A·B']);
  });
  test('a deleted whole plot column is an error, as for X and Y', () => {
    const { wp: _wp, ...sheet } = sheetOf();
    assertEqual(analyze(/** @type {any} */ (make()), sheetSource(sheet)).error?.reason, 'errColumnMissing');
  });
  test('one replicate: hard factors without a test, easy ones with', () => {
    const sheet = Object.fromEntries(Object.entries(sheetOf()).map(([k, v]) => [k, v.slice(0, 8)]));
    const fit = fitOf({ excludedTerms: [...SQUARES, 'B·C'] }, /** @type {any} */ (sheet));
    const { terms } = /** @type {any} */ (fit.splitPlot.anova);
    assertEqual(fit.splitPlot.anova.wholePlotError.df, 0);
    assertEqual(terms.find((/** @type {any} */ x) => x.id === 'A').p, null);
    assertTrue(terms.find((/** @type {any} */ x) => x.id === 'B').p > 0);
    assertTrue(splitPlotLines(fit, t).includes('splitPlotNoWholePlotError'));
    assertTrue(coefView(fit, 0.05, false, 'en').hasDetails, 'the other coefficients keep their tests');
  });
});

suite('regression split-plot: display, tables, saved model', () => {
  test('ANOVA view and table: both error rows and the error of each term', () => {
    const fit = fitOf();
    const v = /** @type {any} */ (anovaView(fit, 0.05, 'en', t));
    assertDeepEqual([v.splitPlot, v.upperErrors[0].df, v.dfRes, v.errorLabel, v.fp], [true, '4', '13', 'sourceSubplotError', '–']);
    assertEqual(v.termRows[0].testedAgainst, 'sourceWholePlotError');
    const d = /** @type {any} */ (anovaTable(fit, t));
    checkTableDescriptor(d);
    assertDeepEqual(d.columns.map((/** @type {any} */ c) => c.key), ['source', 'ss', 'df', 'ms', 'testedAgainst', 'f', 'p', 'centeredAt']);
    assertEqual(d.rows[1][4], 'sourceWholePlotError');
    assertDeepEqual(d.rows.map((/** @type {any[]} */ r) => r[0]).slice(-3), ['sourceWholePlotError', 'sourceSubplotError', 'sourceTotal']);
    assertDeepEqual(d.totalRows, [d.rows.length - 1], 'the errors are no totals');
    checkTableDescriptor(/** @type {any} */ (coefficientTable(fit, t)));
  });

  test('an ordinary model keeps its table', () => {
    const d = /** @type {any} */ (anovaTable(fitOf({ wholePlotRef: null }), t));
    assertDeepEqual(d.columns.map((/** @type {any} */ c) => c.key), ['source', 'ss', 'df', 'ms', 'f', 'p']);
  });

  test('empty figures show a dash without a colour', () => {
    const k = /** @type {any} */ (kpisOf(fitOf(), 0.05, t, 'en'));
    assertDeepEqual([k.p.value, k.p.mod, k.f.value, k.se.value], ['–', '', '–', '–']);
  });

  test('notices of the analysis', () => {
    assertDeepEqual(splitPlotLines(fitOf(), t), ['splitPlotInfo']);
    assertDeepEqual(splitPlotLines(fitOf({ polyDegree: 1, excludedTerms: [] }), t), ['splitPlotInfo']);
    assertDeepEqual(splitPlotLines(fitOf({ wholePlotRef: null }), t), []);
  });

  test('the SS chart shows terms and both errors of the ANOVA', () => {
    const items = ssItemsOf(fitOf(), t);
    assertDeepEqual(items.slice(-2).map((i) => i.label), ['sourceWholePlotError', 'sourceSubplotError']);
    near(items[0].ss, CASE.expected.terms[0].ss, 'A');
    const sheet = sheetOf();
    sheet.wp[3] = null;
    assertDeepEqual(ssItemsOf(fitOf({}, sheet), t).map((i) => i.label), ['sourceRegression', 'sourceResiduals']);
  });

  test('the saved model carries no single error variance', () => {
    const m = make();
    const src = sheetSource(sheetOf());
    const rec = /** @type {any} */ (buildRecord(/** @type {any} */ (m), src, analyze(/** @type {any} */ (m), src).poly, [], '2026-12-22T00:00:00Z'));
    assertDeepEqual([rec.sigma2, rec.df, rec.lofPValue], [null, null, null]);
    assertEqual(rec.coef.length, 7);
  });
});

suite('regression split-plot: hand-over', () => {
  const tags = { factors: ['A', 'B'], runOrder: 'r', stdOrder: 's', responses: ['y'], means: [], lnVars: [] };
  const experiment = (/** @type {object} */ more) => ({
    name: 'E', factors: [{ kind: 'continuous' }, { kind: 'continuous' }], plannedTerms: { terms: ['M0', 'M1'] },
    responseColumns: [{ name: 'Y', columnId: 'y' }],
    runMatrix: { worksheetRef: { instanceId: 'ws1', sheetId: 's1' }, columnTags: { ...tags, ...more } },
  });
  const argsOf = (/** @type {object} */ more) => importArgsOf(experimentOptions([{ plannerId: 'p', experiment: experiment(more) }])[0]);

  test('the option carries the whole plot column only for a split-plot design', () => {
    assertDeepEqual(argsOf({ wholePlot: 'wp' }).wholePlotRef, ref('wp'));
    assertTrue(!('wholePlotRef' in argsOf({})));
  });

  test('the planner hands it over', () => {
    const args = (/** @type {object} */ more) => /** @type {any} */ (regressionHandoverStack({ plannerId: 'p', phase: 'improve', experiment: /** @type {any} */ (experiment(more)), response: 0 })[1]).args[0];
    assertDeepEqual(args({ wholePlot: 'wp' }).wholePlotRef, ref('wp'));
    assertTrue(!('wholePlotRef' in args({})));
  });

  test('the command writes it; without one a former column is cleared', () => {
    const m = make({ wholePlotRef: null });
    m.execute({ type: 'importExperiment', ...argsOf({ wholePlot: 'wp' }) });
    assertDeepEqual(JSON.parse(JSON.stringify(m.wholePlotRef)), ref('wp'));
    m.execute({ type: 'importExperiment', ...argsOf({}) });
    assertEqual(m.wholePlotRef, null);
  });

  test('a factor or the response as whole plot column is rejected', () => {
    for (const column of ['A', 'y']) {
      assertThrows(() => make().execute({ type: 'importExperiment', ...argsOf({}), wholePlotRef: ref(column) }), /wholePlotRef/);
    }
  });
});
