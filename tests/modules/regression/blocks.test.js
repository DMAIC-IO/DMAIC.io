/**
 * Regression: random blocks, with and without whole plots — ANOVA and
 * coefficients against R, reasons without tests, tables, notices, chart
 * entries and hand-over; models without a block column are unchanged.
 */
import { suite, test, assertEqual, assertDeepEqual, assertClose, assertThrows, assertTrue } from '../../test-utils.js';
import { State } from '../../../js/modules/regression/domain/model.js';
import { analyze, canCenter, predictAt } from '../../../js/modules/regression/domain/analyze.js';
import { anovaTable, coefficientTable } from '../../../js/modules/regression/domain/tables.js';
import { experimentOptions, importArgsOf } from '../../../js/modules/regression/domain/design-preset.js';
import { effectsOf } from '../../../js/modules/regression/domain/effects.js';
import { buildRecord } from '../../../js/modules/regression/domain/record.js';
import { anovaView, effectsLines, splitPlotLines, tabsOf } from '../../../js/modules/regression/viewmodel/present.js';
import { bandsUnavailable, ssItemsOf } from '../../../js/modules/regression/viewmodel/charts.js';
import { evaluateDerived } from '../../../js/core/derived.js';
import { checkTableDescriptor } from '../../../js/core/table-export/descriptor.js';
import { sheetSource } from '../../helpers/sheet-source.js';

const { test_cases: CASES } = await (await fetch(new URL('../../fixtures/doe/nested-reml.fixtures.json', import.meta.url))).json();
const caseOf = (/** @type {string} */ id) => CASES.find((/** @type {any} */ c) => c.id === id);
/** The runs of a reference case; its factors have the levels −1 and 1. @returns {Record<string, any[]>} */
const sheetOf = (/** @type {string} */ id) => {
  const { X, y, blocks, wholePlots } = caseOf(id).inputs;
  return {
    ...Object.fromEntries(['A', 'B', 'C'].map((name, j) => [name, X.map((/** @type {number[]} */ row) => row[j + 1])])),
    y: [...y], block: [...blocks], ...(wholePlots ? { wp: [...wholePlots] } : {}),
  };
};
const ref = (/** @type {string} */ c) => ({ instanceId: 'ws1', sheetId: 's1', columnId: c });
const t = (/** @type {string} */ k, /** @type {any} */ p) => (k === 'numberLang' ? 'en' : p ? `${k}:${JSON.stringify(p)}` : k);
const SQUARES = ['A²', 'B²', 'C²'];
const make = (rest = {}) => State.fromJSON({
  _schema: { version: '1.0' }, colRefs: ['A', 'B', 'C'].map(ref), yRef: ref('y'), blockRef: ref('block'),
  polyDegree: 2, excludedTerms: SQUARES, ...rest,
});
const NESTED = { wholePlotRef: ref('wp') };
const fitOf = (/** @type {any} */ sheet, rest = {}) => analyze(/** @type {any} */ (make(rest)), sheetSource(sheet)).poly;
const resultOf = (/** @type {any} */ sheet, rest = {}) => evaluateDerived(make(rest), sheetSource(sheet), ['result'], t).result;
const near = (/** @type {number} */ a, /** @type {number} */ e, /** @type {string} */ m) => assertClose(a, e, Math.max(1e-7, Math.abs(e) * 1e-5), m);

/** Terms and coefficients of a result against a reference case. */
function matches(/** @type {any} */ r, /** @type {any} */ expected) {
  for (const e of expected.terms) {
    const row = r.anova.terms.find((/** @type {any} */ x) => x.term.replace('·', '') === e.id);
    near(row.f, e.f, `${e.id} F`);
    near(row.p, e.p, `${e.id} p`);
  }
  expected.coefficients.forEach((/** @type {any} */ e, /** @type {number} */ j) => {
    near(r.coefficients[j].coeff, e.coeff, `coefficient ${j}`);
    if (e.se !== undefined) near(r.coefficients[j].se, e.se, `standard error ${j}`);
  });
}

suite('regression blocks: against R', () => {
  test('complete blocks: exact tests against the residuals', () => {
    const r = resultOf(sheetOf('blocks-only'));
    assertDeepEqual(r.splitPlot, { reason: null, missing: [] });
    matches(r, caseOf('blocks-only').expected);
    assertDeepEqual([r.anova.blockError.df, r.anova.error.df, r.anova.wholePlotError], [3, 22, undefined]);
    near(r.anova.error.ms, caseOf('blocks-only').expected.variances.error, 'residual mean square');
    assertTrue(r.anova.terms.every((/** @type {any} */ x) => x.testedAgainst === 'residual'));
    assertDeepEqual([r.Fstat, r.fPVal, r.Se], [null, null, null]);
  });

  test('missing responses: mixed model', () => {
    const { expected } = caseOf('blocks-only-missing');
    const r = resultOf(sheetOf('blocks-only-missing'));
    assertEqual(r.splitPlot.method, 'reml');
    matches(r, expected);
    near(r.anova.blockError.variance, expected.variances.block, 'block variance');
    near(r.anova.error.variance, expected.variances.error, 'error variance');
    assertEqual(r.anova.wholePlotError, undefined);
  });

  for (const id of ['cube-hard-factor', 'cube-hard-factor-missing', 'negative-whole-plot-variance']) {
    test(`blocks and whole plots: ${id}`, () => {
      const { expected } = caseOf(id);
      const r = resultOf(sheetOf(id), NESTED);
      assertDeepEqual(r.splitPlot, { reason: null, missing: [], method: 'reml' });
      matches(r, expected);
      near(r.anova.blockError.variance, expected.variances.block, 'block variance');
      near(r.anova.wholePlotError.variance, expected.variances.wholePlot, 'whole plot variance');
      near(r.anova.error.variance, expected.variances.error, 'error variance');
    });
  }

  test('equation, prediction and saved model follow the mixed model', () => {
    const m = make(NESTED);
    const src = sheetSource(sheetOf('cube-hard-factor-missing'));
    const { poly } = analyze(/** @type {any} */ (m), src);
    const b = caseOf('cube-hard-factor-missing').expected.coefficients.map((/** @type {any} */ c) => c.coeff);
    near(predictAt(poly, { A: 0, B: 0, C: 0 })?.yHat ?? NaN, b[0], 'middle');
    near(predictAt(poly, { A: 1, B: 0, C: 0 })?.yHat ?? NaN, b[0] + b[1], 'A high');
    const rec = /** @type {any} */ (buildRecord(/** @type {any} */ (m), src, poly, [], '2026-12-25T00:00:00Z'));
    assertDeepEqual(rec.coef, poly._coefficients);
    assertDeepEqual([rec.sigma2, rec.df], [null, null]);
  });
});

suite('regression blocks: without a block column nothing changes', () => {
  test('the field defaults to null and the result has no trace of blocks', () => {
    const { blockRef: _old, ...saved } = make({ blockRef: null }).toJSON();
    assertEqual(State.fromJSON(saved).blockRef, null);
    const r = resultOf(sheetOf('blocks-only'), { blockRef: null });
    assertEqual(r.splitPlot, undefined);
    assertTrue(!('blockError' in r.anova));
    assertTrue(r.Fstat > 0);
    // The reference numbers the whole plots anew in every block.
    const sheet = sheetOf('cube-hard-factor');
    sheet.wp = sheet.wp.map((w, i) => sheet.block[i] * 10 + w);
    const wp = resultOf(sheet, { ...NESTED, blockRef: null });
    assertDeepEqual(['blockError' in wp.anova, wp.anova.wholePlotError.df], [false, 6]);
  });
  test('another model form ignores the column; blocks always use the middle', () => {
    assertEqual(resultOf(sheetOf('blocks-only'), { regType: 'exponential' }).splitPlot, undefined);
    assertEqual(canCenter(/** @type {any} */ (make())), false);
    assertEqual(canCenter(/** @type {any} */ (make({ blockRef: null }))), true);
  });
});

suite('regression blocks: reasons without tests', () => {
  const reasonOf = (/** @type {any} */ change, rest = {}, id = 'cube-hard-factor') => {
    const sheet = { ...sheetOf(id), ...change };
    const fit = fitOf(sheet, rest);
    const r = resultOf(sheet, rest);
    assertTrue(r.anova.terms.length === 0 && r.coefficients.every((/** @type {any} */ c) => c.pval === null), 'no p values');
    const [line] = splitPlotLines(fit, t);
    assertTrue(line.startsWith(`blockReason_${fit.splitPlot.reason}`), line);
    return fit.splitPlot.reason;
  };
  const all = (/** @type {any} */ v) => new Array(32).fill(v);
  const each = Array.from({ length: 32 }, (_, i) => i);

  test('block column', () => {
    assertEqual(reasonOf({ block: [null, ...sheetOf('cube-hard-factor').block.slice(1)] }), 'missingBlock');
    assertEqual(reasonOf({ block: all(1) }), 'tooFewBlocks');
    assertEqual(reasonOf({ block: each }), 'singleRunBlocks');
  });
  test('blocks together with whole plots', () => {
    const { block, wp } = sheetOf('cube-hard-factor');
    assertEqual(reasonOf({ wp: [null, ...wp.slice(1)] }, NESTED), 'missingWholePlot');
    assertEqual(reasonOf({ wp: each }, NESTED), 'singleRunPlots');
    assertEqual(reasonOf({ wp: block }, NESTED), 'blocksAreWholePlots');
    assertEqual(reasonOf({ y: all(7) }, NESTED), 'notEstimable');
  });
  test('missing lower-order terms', () => assertEqual(reasonOf({}, { excludedTerms: [...SQUARES, 'A'] }), 'hierarchy'));
  test('every reason has a text in both languages', async () => {
    const reasons = ['missingBlock', 'missingWholePlot', 'tooFewBlocks', 'singleRunBlocks', 'singleRunPlots', 'blocksAreWholePlots', 'noErrorDf', 'notEstimable', 'singular', 'hierarchy'];
    for (const lang of ['de', 'en']) {
      const ui = await (await fetch(new URL(`../../../js/modules/regression/resources/i18n/ui.${lang}.json`, import.meta.url))).json();
      assertDeepEqual(reasons.filter((r) => !ui[`blockReason_${r}`]), [], lang);
    }
  });
  test('a deleted block column is an error, as for X and Y', () => {
    const { block: _b, ...sheet } = sheetOf('blocks-only');
    assertEqual(analyze(/** @type {any} */ (make()), sheetSource(sheet)).error?.reason, 'errColumnMissing');
  });
});

suite('regression blocks: display', () => {
  test('exact: a row for the blocks, terms against the residuals', () => {
    const fit = fitOf(sheetOf('blocks-only'));
    const d = /** @type {any} */ (anovaTable(fit, t));
    checkTableDescriptor(d);
    checkTableDescriptor(/** @type {any} */ (coefficientTable(fit, t)));
    assertDeepEqual(d.rows.map((/** @type {any[]} */ r) => r[0]).slice(-3), ['sourceBlocks', 'sourceResiduals', 'sourceTotal']);
    assertDeepEqual(d.totalRows, [d.rows.length - 1], 'the blocks are no total');
    const v = /** @type {any} */ (anovaView(fit, 0.05, 'en', t));
    assertDeepEqual(v.upperErrors.map((/** @type {any} */ e) => [e.ref, e.label, e.df]), [['block-error', 'sourceBlocks', '3']]);
    assertDeepEqual([v.errorLabel, v.termRows[0].testedAgainst], ['sourceResiduals', 'sourceResiduals']);
    assertDeepEqual(splitPlotLines(fit, t), ['blocksInfo']);
    assertDeepEqual(ssItemsOf(fit, t).slice(-2).map((i) => i.label), ['sourceBlocks', 'sourceResiduals']);
  });

  test('mixed: rows with the variances, no sums of squares', () => {
    const fit = fitOf(sheetOf('cube-hard-factor'), NESTED);
    const d = /** @type {any} */ (anovaTable(fit, t));
    checkTableDescriptor(d);
    assertDeepEqual(d.rows.slice(-3).map((/** @type {any[]} */ r) => r[0]), ['sourceBlocks', 'sourceWholePlotError', 'sourceSubplotError']);
    assertTrue(!('totalRows' in d), 'the mixed model has no total');
    assertDeepEqual(anovaView(fit, 0.05, 'en', t)?.upperErrors.map((/** @type {any} */ e) => e.variance), ['7.3929', '4.4967']);
    assertDeepEqual(splitPlotLines(fit, t), ['blocksInfoWholePlots']);
    assertDeepEqual(splitPlotLines(fitOf(sheetOf('negative-whole-plot-variance'), NESTED), t), ['blocksInfoWholePlots', 'splitPlotNegativeVariance']);
    assertDeepEqual(splitPlotLines(fitOf(sheetOf('blocks-only-missing')), t), ['blocksInfoReml']);
    assertTrue(!tabsOf(fit, t).some((x) => x.id === 'ss-pie'), 'no sums of squares');
  });

  test('one X: no band, because there are several errors', () => {
    const fit = fitOf(sheetOf('blocks-only'), { colRefs: [ref('A')], polyDegree: 1, excludedTerms: [] });
    assertEqual(bandsUnavailable(fit), 'splitPlot');
  });

  test('effects of complete blocks: one group against the residuals', () => {
    const e = /** @type {any} */ (effectsOf(fitOf(sheetOf('blocks-only')), 0.05));
    assertDeepEqual(e.groups.map((/** @type {any} */ g) => [g.error, g.method, g.df]), [['residual', 't', 22]]);
    const a = caseOf('blocks-only').expected.terms.find((/** @type {any} */ x) => x.id === 'A');
    near(e.groups[0].effects.find((/** @type {any} */ x) => x.term === 'A').value ** 2, a.f, 't² of A');
  });
});

suite('regression blocks: effects by p-value', () => {
  test('blocks with whole plots: every term against α', () => {
    const [g] = /** @type {any} */ (effectsOf(fitOf(sheetOf('cube-hard-factor'), NESTED), 0.05)).groups;
    assertEqual(g.error, 'mixed');
    for (const x of caseOf('cube-hard-factor').expected.terms) {
      near(10 ** -g.effects.find((/** @type {any} */ b) => b.term.replace('·', '') === x.id).value, x.p, `${x.id} p`);
    }
  });

  test('a term without a test is named, a p-value of 0 keeps a finite bar', () => {
    const r = { spec: { terms: [{}] }, data: {}, splitPlot: { reason: null, mixed: { terms: [{ id: 'A', p: null }, { id: 'B', p: 0 }, { id: 'C', p: 1 }] } } };
    const e = /** @type {any} */ (effectsOf(r, 0.05));
    assertDeepEqual(e.omitted, ['A']);
    assertDeepEqual(e.groups[0].effects.map((/** @type {any} */ b) => [b.term, Number.isFinite(b.value), b.significant]), [['B', true, true], ['C', true, false]]);
    assertDeepEqual(effectsLines(e, t).slice(0, 1), ['effectsOmittedP:{"terms":"A"}']);
  });
});

suite('regression blocks: hand-over', () => {
  const tags = { factors: ['A', 'B'], runOrder: 'r', stdOrder: 's', responses: ['y'], means: [], lnVars: [] };
  const argsOf = (/** @type {object} */ more) => importArgsOf(experimentOptions([{ plannerId: 'p', experiment: /** @type {any} */ ({
    name: 'E', factors: [{ kind: 'continuous' }, { kind: 'continuous' }], plannedTerms: { terms: ['M0', 'M1'] },
    responseColumns: [{ name: 'Y', columnId: 'y' }],
    runMatrix: { worksheetRef: { instanceId: 'ws1', sheetId: 's1' }, columnTags: { ...tags, ...more } },
  }) }])[0]);

  test('the command writes the block column; without one a former column is cleared', () => {
    assertTrue(!('blockRef' in argsOf({})));
    const m = make({ blockRef: null });
    m.execute({ type: 'importExperiment', ...argsOf({ block: 'k', wholePlot: 'wp' }) });
    assertDeepEqual(JSON.parse(JSON.stringify([m.blockRef, m.wholePlotRef])), [ref('k'), ref('wp')]);
    m.execute({ type: 'importExperiment', ...argsOf({}) });
    assertEqual(m.blockRef, null);
  });

  test('a factor, the response or the whole plot column as block column is rejected', () => {
    for (const column of ['A', 'y', 'wp']) {
      assertThrows(() => make().execute({ type: 'importExperiment', ...argsOf({ wholePlot: 'wp' }), blockRef: ref(column) }), /blockRef/);
    }
  });
});
