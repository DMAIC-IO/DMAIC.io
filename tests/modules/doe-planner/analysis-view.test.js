/**
 * DoE Planner: view part "analysis" (viewmodel/analysis.js) in the browser —
 * the dispersion analysis of a replicated design once every response
 * value is in the bound datasheet, in the app language; a response column
 * removed from the sheet leaves the binding alone and shows no numbers.
 */
import { suite, test, assert, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { State } from '../../../js/modules/doe-planner/domain/model.js';
import { formatNumber } from '../../../js/core/number-format.js';
import { mount, bound, plan, settle, outputBadges, threeFactors, de, DATASHEET } from './view-harness.js';

/** A full design with two replicates: 8 runs. */
const replicated = (over = {}) => plan({ options: { ...new State().options, replicates: 2 }, ...over });

/** Values per run of the design: the replicates differ a little. */
const yValues = [[10, 12, 20, 23, 11, 13, 21, 25]];

/** Mounts a replicated plan with a bound, filled datasheet. */
async function filled(over = {}) {
  const b = bound(replicated(over), yValues);
  const h = await mount(b.model, b.worksheets);
  await h.done();
  return { h, b };
}

suite('doe-planner analysis: dispersion', () => {
  test('every value in the sheet: the dispersion analysis in the app language', async () => {
    const { h } = await filled();
    const vm = h.vm();
    assertEqual(vm.progress.complete, true);
    assert(vm.dispersion && vm.dispersion.ok, 'dispersion ran');
    assertEqual(h.$('.doe__dispersion-region .dmike-split__output-section').textContent, de('dispersionSection'));
    assertEqual(h.$$('.doe__dispersion-table tbody tr').length, 4, 'one row per design point');
    const cells = h.$$('.doe__dispersion-table tbody tr')[0].querySelectorAll('td');
    assert(/^\d+,\d{4}$/.test(cells[2].textContent), `mean in German: ${cells[2].textContent}`);
    assert(/^\d+,\d{6}$/.test(cells[4].textContent), `variance in German: ${cells[4].textContent}`);
    assertEqual(h.$$('.doe__dispersion-model').length, 2);
    const r2 = h.$('.doe__dispersion-model-body .doe__eval-note');
    assert(r2 && /^R² = \d+,\d%, R²adj = -?\d+,\d%$/.test(r2.textContent), r2 && r2.textContent);
    assert(h.$('.doe__dispersion-conclusion'), 'conclusion');
    // Output side: fill state, open, handover (3), evaluation (6 + 1 + 3), dispersion title (1),
    // the six point headers and four headers per fitted model.
    const models = h.$$('.doe__dispersion-coef-table').length;
    assertEqual(outputBadges(h.container), 3 + 10 + 1 + 6 + 4 * models);
  });

  test('half fraction with four factors: aliased and untested terms are named', async () => {
    const factors = [...threeFactors(), { id: 4, name: 'D', unit: '', kind: 'continuous', levels: ['0', '10'] }];
    const b = bound(replicated({ factors, designType: 'frac', selectedRes: { k: 4, runs: 8, p: 1, res: 'IV' } }),
      [[45, 71, 48, 65, 68, 60, 80, 65, 46, 73, 47, 69, 70, 59, 84, 66]]);
    const h = await mount(b.model, b.worksheets);
    await h.done();
    const { dispersion } = h.vm();
    assertDeepEqual(dispersion.meanModel.coefficients.map((c) => c.term), ['Intercept', 'A', 'B', 'C', 'D', 'A×B', 'A×C']);
    assertEqual(h.$('.doe__dispersion-aliased').textContent,
      de('dispersionAliased', { terms: 'B×C (A×D), B×D (A×C), C×D (A×B)' }));
    const notes = h.$$('.doe__dispersion-saturated').map((n) => n.textContent);
    assertEqual(notes[0], de('dispersionSaturated', { terms: 'A×D' }), 'model of the mean');
    const [judged] = dispersion.lenth.effects;
    assertDeepEqual([judged.term, judged.significant], ['A×D', false]);
    const num = (v) => formatNumber(v, 'de', { decimals: 4 });
    assertEqual(notes[1], de('dispersionLenthNone', { term: 'A×D', effect: num(judged.effect), limit: num(dispersion.lenth.limit) }));
    assertEqual(dispersion.significantDispersion.length, 0);
    assertEqual(h.vm().conclusionNoneText, ` ${de('dispersionConclusionNone')}`, 'every term is judged');
  });

  /** The runs of 2^(4-1) with values 60 ± d per point, in run order. @param {(row: number[]) => number} d */
  async function halfFraction(d) {
    const factors = [...threeFactors(), { id: 4, name: 'D', unit: '', kind: 'continuous', levels: ['0', '10'] }];
    const over = { factors, designType: 'frac', selectedRes: { k: 4, runs: 8, p: 1, res: 'IV' } };
    const { codedMatrix, replicateIds } = bound(replicated(over), [Array(16).fill(1)]).model.design;
    const b = bound(replicated(over), [codedMatrix.map((row, i) => 60 + (replicateIds[i] === 1 ? 1 : -1) * d(row))]);
    const h = await mount(b.model, b.worksheets);
    await h.done();
    return h;
  }

  test('the term without a p-value drives the spread: named with the limit and in the recommendation', async () => {
    const h = await halfFraction((r) => Math.exp(1.5 * r[0] * r[3] + 0.05 * r[0] - 0.08 * r[1] + 0.03 * r[2] + 0.06 * r[3]));
    const { dispersion } = h.vm();
    const [judged] = dispersion.lenth.effects;
    assertDeepEqual([judged.term, judged.significant], ['A×D', true]);
    const num = (v) => formatNumber(v, 'de', { decimals: 4 });
    assertEqual(h.$$('.doe__dispersion-saturated')[1].textContent,
      de('dispersionLenthSignificant', { term: 'A×D', effect: num(judged.effect), limit: num(dispersion.lenth.limit) }));
    const items = h.$$('.doe__dispersion-conclusion li').map((li) => li.textContent);
    assertEqual(items.at(-1), `A×D: ${de('dispersionPreferInteraction')} (β = ${formatNumber(judged.effect / 2, 'de', { decimals: 3 })}, ${de('dispersionByLenth')})`);
  });

  test('no verdict by Lenth either: the term stays untested, with the reason', async () => {
    const h = await halfFraction((r) => (r[0] + r[1] + r[2] === 3 ? 0 : Math.exp(0.3 * r[0] + 0.1 * r[1])));
    const { dispersion } = h.vm();
    assertEqual(dispersion.lenth.reason, 'lenthDesign');
    const terms = dispersion.dispersionModel.saturatedTerms.join(', ');
    assertEqual(h.$$('.doe__dispersion-saturated')[1].textContent, `${de('dispersionSaturated', { terms })} ${de('dispersionLenthReason_lenthDesign')}`);
  });

  test('a design without replicates says nothing about dispersion', async () => {
    const b = bound(plan(), [[1, 2, 3, 4]]);
    const h = await mount(b.model, b.worksheets);
    await h.done();
    assertEqual(h.vm().dispersion, null);
    assertEqual(h.$$('.doe__dispersion-region').length, 0);
  });

  test('a missing value: no analysis yet', async () => {
    const b = bound(replicated(), [[10, 12, 20, 23, 11, 13, 21, null]]);
    const h = await mount(b.model, b.worksheets);
    await h.done();
    assertEqual(h.$$('.doe__dispersion-region').length, 0);
    h.sheet(DATASHEET).columns[4].values[7] = 25;
    h.changed(DATASHEET);
    await settle();
    assertEqual(h.$$('.doe__dispersion-region').length, 1, 'appears with the last value, without activation');
  });
});

suite('doe-planner analysis: referenced column removed', () => {
  test('the response column is gone: binding unchanged, the missing column named, no numbers', async () => {
    const { h, b } = await filled();
    const vm = h.vm();
    const before = JSON.stringify(vm.model.worksheetRef);
    const sheet = h.sheet(DATASHEET);
    sheet.columns = sheet.columns.filter((c) => c.id !== b.model.worksheetRef.responseColumnIds[0]);
    h.changed(DATASHEET);
    await settle();
    await h.done();
    assertEqual(JSON.stringify(vm.model.worksheetRef), before);
    assertDeepEqual([...vm.progress.missing], [0]);
    assertEqual(h.$('.doe__results-missing').textContent, de('responseColumnMissing', { names: 'Yield' }));
    assertEqual(h.$$('.doe__results-text').length, 0);
    assertEqual(h.$$('.doe__results-bar').length, 0);
    assertEqual(h.$$('.doe__dispersion-region').length, 0);
    assertEqual(h.$$('.doe__transfer-regression-btn').length, 0);
    assert(!/\d+ \/ \d+/.test(h.$('.doe__bound-region').textContent), 'no fill numbers');
  });
});
