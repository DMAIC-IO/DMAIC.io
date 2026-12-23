/**
 * Regression: a model without lower-order terms of its interactions and
 * powers is named and can be completed in one step.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { State } from '../../../js/modules/regression/domain/model.js';
import { analyze, fitsWith } from '../../../js/modules/regression/domain/analyze.js';
import { hierarchyLines } from '../../../js/modules/regression/viewmodel/present.js';
import { evaluateDerived } from '../../../js/core/derived.js';
import { sheetSource } from '../../helpers/sheet-source.js';

const ref = (/** @type {string} */ c) => ({ instanceId: 'ws1', sheetId: 's1', columnId: c });
const t = (/** @type {string} */ k, /** @type {any} */ p) => (p ? `${k}:${JSON.stringify(p)}` : k);
const SHEET = { A: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], B: [3, 1, 4, 1, 5, 9, 2, 6, 5, 3], y: [2.1, 3, 4.4, 6.2, 9.5, 8.1, 12.8, 13.5, 17, 18], wp: [1, 1, 2, 2, 3, 3, 4, 4, 5, 5] };
const src = sheetSource(SHEET);
const make = (rest = {}) => /** @type {any} */ (State.fromJSON({ _schema: { version: '1.0' }, colRefs: [ref('A'), ref('B')], yRef: ref('y'), polyDegree: 2, ...rest }));
const fit = (/** @type {any} */ m) => analyze(m, src).poly;
const result = (/** @type {any} */ m) => evaluateDerived(m, src, ['result'], t).result;

suite('regression hierarchy of the terms', () => {
  test('missing lower-order terms of an excluded main effect are named', () => {
    assertDeepEqual(fit(make()).missingLowerTerms, []);
    assertDeepEqual(fit(make({ excludedTerms: ['A'] })).missingLowerTerms, ['A']);
    assertDeepEqual(fit(make({ excludedTerms: ['A', 'A²', 'A·B'] })).missingLowerTerms, [], 'no term above it');
  });

  test('a plan of main effects with its interactions left out lacks nothing, nor with one added by hand', () => {
    assertDeepEqual(fit(make({ excludedTerms: ['A²', 'B²', 'A·B'] })).missingLowerTerms, []);
    assertDeepEqual(fit(make({ excludedTerms: ['A²', 'B²'] })).missingLowerTerms, []);
  });

  test('the result names them for agents, the field is absent otherwise', () => {
    assertDeepEqual(result(make({ excludedTerms: ['A'] })).missingLowerTerms, ['A']);
    assertTrue(!('missingLowerTerms' in result(make())));
  });

  test('one notice only: not where another notice names the terms already', () => {
    const lines = (rest = {}) => hierarchyLines(fit(make({ excludedTerms: ['A'], ...rest })), t);
    assertDeepEqual(lines(), ['hierarchyMissing:{"terms":"A"}']);
    assertDeepEqual(lines({ centerPredictors: 'mean' }), []);
    assertDeepEqual(lines({ activeImportSource: { experimentId: 'p', sourceColumn: 'y', transform: 'identity' } }), []);
    assertDeepEqual(lines({ wholePlotRef: ref('wp') }), []);
    assertDeepEqual(hierarchyLines(fit(make()), t), []);
    assertDeepEqual(hierarchyLines(null, t), []);
  });

  test('includeTerms takes them in as one step and leaves the other exclusions', () => {
    const m = make({ excludedTerms: ['A', 'B', 'B²'] });
    m.execute({ type: 'includeTerms', terms: fit(m).missingLowerTerms });
    assertDeepEqual([...m.excludedTerms], ['B²']);
    assertDeepEqual(fit(m).missingLowerTerms, []);
  });

  test('only offered where the completed model can be fitted', () => {
    assertEqual(fitsWith(make({ excludedTerms: ['A'] }), src, ['A']), true);
    // B is twice A here: A cannot be added next to B.
    const aliased = sheetSource({ ...SHEET, B: SHEET.A.map((v) => 2 * v) });
    const m = make({ excludedTerms: ['A', 'B²', 'A·B'] });
    assertDeepEqual(analyze(m, aliased).poly.missingLowerTerms, ['A']);
    assertEqual(fitsWith(m, aliased, ['A']), false);
  });
});
