import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { analyze } from '../../../js/modules/attribute-capability/domain/analyze.js';
import { sourceColumns } from '../../../js/core/source-columns.js';
import {
  figureCards, statusOf, controlChartOf, cumulativeChartOf, sizeChartOf, histogramOf,
} from '../../../js/modules/attribute-capability/viewmodel/present.js';
import { model, sheet } from './fixture.js';

const T = (key, params) => (params ? `${key}:${Object.values(params).join('|')}` : key);
const totals = (kind, count, units, over = {}) => model({
  kind, source: 'totals', totals: { defectives: { count: null, units: null }, defects: { count: null, units: null }, [kind]: { count, units } }, ...over,
});
const cards = (m, lang = 'de') => figureCards(analyze(m, sourceColumns(sheet([]))), m, T, lang);
const card = (m, key, lang) => cards(m, lang).find((c) => c.key === key);
const columns = (count, size, over) => {
  const m = model(over);
  return { m, a: analyze(m, sourceColumns(sheet(count, size))) };
};

suite('attribute-capability: figure cards', () => {
  test('process Z is a card, the shifted value a named line below it', () => {
    const z = card(totals('defectives', 74529, 1000000), 'z');
    assertEqual(z.value, '1,4429');
    assertEqual(z.note, 'shiftedLine:2,9429');
  });

  test('the interval names the confidence level', () => {
    const rate = card(totals('defectives', 10, 100), 'rate');
    assertEqual(rate.value, '10 %');
    assertEqual(rate.sub, 'ciRange:95|4,9|17,62');
  });

  test('no defectives: Z has no value and only a lower bound', () => {
    const z = card(totals('defectives', 0, 100), 'z');
    assertEqual(z.value, '—');
    assertTrue(z.sub.startsWith('ciAtLeast:95|1,7'), z.sub);
    assertEqual(z.note, 'shiftedLine:—');
  });

  test('only defectives: Z has no value and only an upper bound', () => {
    const z = card(totals('defectives', 100, 100), 'z');
    assertEqual(z.value, '—');
    assertTrue(z.sub.startsWith('ciAtMost:95|-1,7') || z.sub.startsWith('ciAtMost:95|−1,7'), z.sub);
  });

  test('small figures keep their digits', () => {
    assertEqual(card(totals('defectives', 3, 10000000), 'ppm').value, '0,3');
    assertEqual(card(totals('defectives', 3, 10000000), 'yield').value, '99,99997 %');
    assertEqual(card(totals('defectives', 74529, 1000000), 'ppm').value, '74.529');
  });

  test('without defects the yield is exactly 100 %', () => {
    assertEqual(card(totals('defects', 0, 100), 'yield').value, '100 %');
  });

  test('the labels name the unit, the default without one', () => {
    assertEqual(card(totals('defects', 5, 100, { unitName: 'm²' }), 'rate').label, 'cardRate_defects:m²');
    assertEqual(card(totals('defects', 5, 100, { unitName: 'm²' }), 'yield').label, 'cardYield:m²');
    assertEqual(card(totals('defects', 5, 100), 'ppm').label, 'cardPpm:unitDefault');
  });

  test('defects per unit are a plain number', () => {
    assertEqual(card(totals('defects', 60, 20), 'rate').value, '3');
  });

  test('no cards without a result', () => assertDeepEqual(cards(model()), []));
});

suite('attribute-capability: status', () => {
  const status = (judgement, stability) => statusOf({ judgement, stability }, T);

  test('nothing without a target', () => assertEqual(status(null, 'stable'), null));

  test('only a met target of a stable process is a success', () => {
    assertDeepEqual(status('met', 'stable'), { text: 'judge_met', cls: 'good' });
    assertDeepEqual(status('met', 'unstable'), { text: 'judge_met · stability_unstable', cls: 'warn' });
    assertDeepEqual(status('met', 'unknown'), { text: 'judge_met · stability_unknown', cls: 'warn' });
  });

  test('missed and undecided', () => {
    assertEqual(status('missed', 'stable').cls, 'bad');
    assertEqual(status('missed', 'unstable').text, 'judge_missed · stability_unstable');
    assertEqual(status('undecided', 'stable').cls, 'warn');
  });
});

suite('attribute-capability: charts', () => {
  test('control chart in percent, points beyond the limits marked', () => {
    const { m, a } = columns([2, 3, 40, 2], [100, 100, 100, 200]);
    const c = controlChartOf(a, m, T);
    assertDeepEqual(c.values, [2, 3, 40, 1]);
    assertTrue(c.violationIndices.includes(2));
    assertEqual(c.ucl.length, 4);
    assertEqual(c.cl[0], 9.4);
    assertDeepEqual(c.labels, ['1', '2', '3', '4']);
  });

  test('labels carry the worksheet row when rows were skipped', () => {
    const { m, a } = columns([2, '', 3], [100, 100, 100]);
    assertDeepEqual(controlChartOf(a, m, T).labels, ['1', '3']);
  });

  test('defects per unit are not converted to percent', () => {
    const { m, a } = columns([2, 6], [2, 2], { kind: 'defects' });
    assertDeepEqual(controlChartOf(a, m, T).values, [1, 3]);
  });

  test('the cumulative chart carries the rate and both bounds', () => {
    const { m, a } = columns([1, 3], [10, 10]);
    const c = cumulativeChartOf(a, m, T);
    assertDeepEqual(c.moduleRefLines.map((l) => [l.key, l.dir]), [['l:rate', 'h'], ['l:lower', 'h'], ['l:upper', 'h']]);
    assertDeepEqual(c.series[0].y, [10, 20]);
  });

  test('rate against size needs varying sizes', () => {
    const same = columns([1, 3], [10, 10]);
    assertEqual(sizeChartOf(same.a, same.m, T), null);
    const vary = columns([1, 3], [10, 20]);
    assertDeepEqual(sizeChartOf(vary.a, vary.m, T).series[0].x, [10, 20]);
  });

  test('the histogram shows the target only when set', () => {
    const none = columns([1, 3], [10, 10]);
    assertDeepEqual(histogramOf(none.a, none.m, T).moduleRefLines, []);
    const set = columns([1, 3], [10, 10], { target: { defectives: 5, defects: null } });
    assertDeepEqual(histogramOf(set.a, set.m, T).moduleRefLines.map((l) => [l.dir, l.value]), [['v', 5]]);
  });

  test('the histogram counts samples, as its axis says', () => {
    const { m, a } = columns([1, 3], [10, 10]);
    const [bars] = histogramOf(a, m, T).series;
    assertDeepEqual(bars.values, [10, 30]);
    assertEqual(bars.showNormalCurve, false);
  });

  test('the row axis of the cumulative chart has no negative rows', () => {
    const { m, a } = columns([1, 3], [10, 10]);
    assertEqual(cumulativeChartOf(a, m, T).xMin, 0);
  });

  test('no chart below two points', () => {
    const { m, a } = columns([1], [10]);
    for (const chart of [controlChartOf, cumulativeChartOf, sizeChartOf, histogramOf]) assertEqual(chart(a, m, T), null);
  });
});
