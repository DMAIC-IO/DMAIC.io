/**
 * Stichprobenumfang: Darstellung (viewmodel/present.js) — Satz, Kennzahlen
 * und die Konfiguration der Power-Kurve in de und en.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { summaryStrong, summaryText, kpiOf, powerChartOf } from '../../../js/modules/sample-size/viewmodel/present.js';
import { analyze } from '../../../js/modules/sample-size/domain/calc.js';

const UI = {
  de: { requiredN: 'Erforderliches n', perGroup: 'je Gruppe', resultSummary: 'Mit n = {n} wird eine Power von {power} % bei α = {alpha} erreicht.',
    nOverflow: 'Überlauf {cap}', noDifference: 'Kein Unterschied', difference: 'Differenz', varianceRatio: 'Varianzverhältnis', cohensD: "Cohen's d", sectionCurve: 'Power-Kurve', power: 'Power', targetPower: 'Ziel-Power' },
  en: { requiredN: 'Required n', perGroup: 'per group', resultSummary: 'With n = {n}, a power of {power}% is achieved at α = {alpha}.',
    nOverflow: 'Overflow', varianceRatio: 'Variance Ratio', cohensD: "Cohen's d", sectionCurve: 'Power Curve', power: 'Power', targetPower: 'Target Power' },
};
/** @param {'de'|'en'} lang */
const T = (lang) => (k, p) => (UI[lang][k] ?? k).replace(/\{(\w+)\}/g, (_, n) => String(p?.[n]));

/** Translators over the real texts of the module. */
const real = {};
for (const lang of ['de', 'en']) {
  const ui = await (await fetch(new URL(`../../../js/modules/sample-size/resources/i18n/ui.${lang}.json`, import.meta.url))).json();
  real[lang] = (k, p) => ui[k].replace(/\{(\w+)\}/g, (_, n) => String(p?.[n]));
}

const EMPTY = { varianceOne: { sigma0: null, sigmaAlt: null }, varianceTwo: { ratio: null }, mean: { delta: null, sigma: null } };
const MEAN_TWO = analyze({ category: 'mean', testType: 'two', direction: 'two-sided', alpha: 0.05, power: 0.8, effect: { ...EMPTY, mean: { delta: 0.5, sigma: 0.8 } } });
const VAR_ONE = analyze({ category: 'variance', testType: 'one', direction: 'two-sided', alpha: 0.05, power: 0.8, effect: { ...EMPTY, varianceOne: { sigma0: 2, sigmaAlt: 4 } } });
const OVER = analyze({ category: 'mean', testType: 'two', direction: 'less', alpha: 0.01, power: 0.9, effect: { ...EMPTY, mean: { delta: 0.01, sigma: 0.8 } } });

suite('sample-size: Darstellung', () => {
  test('Satz mit Dezimalkomma (de) bzw. -punkt (en)', () => {
    assertEqual(summaryStrong(MEAN_TWO, T('de'), 'de'), 'Erforderliches n (je Gruppe): 42');
    assertEqual(summaryText(MEAN_TWO, T('de'), 'de'), 'Mit n = 42 wird eine Power von 80 % bei α = 0,05 erreicht.');
    assertEqual(summaryText(MEAN_TWO, T('en'), 'en'), 'With n = 42, a power of 80% is achieved at α = 0.05.');
    assertEqual(summaryStrong(VAR_ONE, T('de'), 'de').startsWith('Erforderliches n: '), true);
  });

  test('Deckel: „> 5.000“, „> 10.000“ bzw. „> 5,000“, Hinweis statt Satz', () => {
    assertEqual(summaryStrong(OVER, T('de'), 'de'), 'Erforderliches n (je Gruppe): > 5.000');
    assertEqual(summaryText(OVER, T('de'), 'de'), 'Überlauf 5.000');
    const k = kpiOf(OVER, T('en'), 'en');
    assertEqual(k.n, '> 5,000');
    assertEqual(k.total, '> 10,000');
  });

  test('exactly 5000 found: plain number, sentence and solution point', () => {
    const a = analyze({ category: 'mean', testType: 'one', direction: 'two-sided', alpha: 0.05, power: 0.8, effect: { ...EMPTY, mean: { delta: 0.03963, sigma: 1 } } });
    assertEqual(summaryStrong(a, T('de'), 'de'), 'Erforderliches n: 5.000');
    assertEqual(summaryText(a, T('de'), 'de'), 'Mit n = 5.000 wird eine Power von 80 % bei α = 0,05 erreicht.');
    assertEqual(kpiOf(a, T('en'), 'en').n, '5,000');
    assertEqual(kpiOf(a, T('en'), 'en').total, '5,000');
    assertDeepEqual(powerChartOf(a, T('de'), 'de').series[1].x, [5000]);
  });

  test('Kennzahlen: n, Power in %, α, Effekt mit 3 Stellen, Gesamt-n', () => {
    assertDeepEqual(kpiOf(MEAN_TWO, T('de'), 'de'), {
      n: '42', nLabel: 'Erforderliches n (je Gruppe)', power: '80%', alpha: '0,05', effect: '0,625', effectLabel: "Cohen's d", total: '84', totalLabel: 'totalN', exact: '',
    });
    assertDeepEqual(kpiOf(VAR_ONE, T('en'), 'en').effect, '4.000');
    assertDeepEqual(kpiOf(VAR_ONE, T('en'), 'en').effectLabel, 'Variance Ratio');
  });

  test('Power-Kurve: Konfiguration wie die Altform', () => {
    const c = powerChartOf(MEAN_TWO, T('de'), 'de');
    assertEqual(c.title, 'Power-Kurve');
    assertEqual(c.xLabel, 'n (je Gruppe)');
    assertEqual(c.yLabel, 'Power (%)');
    assertDeepEqual([c.showLegend, c.xMin, c.yMin, c.yMax, c.xDec, c.yDec], [false, 0, 0, 100, 0, 0]);
    assertDeepEqual(c.moduleRefLines, [{ key: 'l:target-power', dir: 'h', value: 80, label: 'Ziel-Power: 80%', dash: 'dash', width: 1.5, color: 'var(--color-error)' }]);
    assertEqual(c.series.length, 2);
    assertEqual(c.series[0].name, 'Power');
    assertEqual(c.series[0].x.length, MEAN_TWO.curve.length);
    assertEqual(c.series[1].name, 'n = 42');
    assertDeepEqual(c.series.map((s) => s.key), ['power', 'n-required']);
    assertDeepEqual([c.series[1].x, c.series[1].y, c.series[1].symbol], [[42], [80], 'diamond']);
    assertEqual(powerChartOf(VAR_ONE, T('en'), 'en').xLabel, 'n');
  });

  test('effect against the direction: a sentence instead of a number', () => {
    const a = analyze({ category: 'variance', testType: 'two', direction: 'less', alpha: 0.05, power: 0.8, effect: { ...EMPTY, varianceTwo: { ratio: 2 } } });
    assertEqual(summaryStrong(a, T('de'), 'de'), 'Erforderliches n (je Gruppe): —');
    assertEqual(summaryText(a, T('de'), 'de'), T('de')('againstDirection'));
    assertEqual(kpiOf(a, T('de'), 'de').n, '—');
    assertEqual(kpiOf(a, T('de'), 'de').total, '—');
    assertEqual(powerChartOf(a, T('de'), 'de').series.length, 1);
  });

  const count = (category, testType, effect, direction = 'greater') => analyze({
    category, testType, direction, alpha: 0.05, power: 0.8, effect: { ...EMPTY, ...effect },
  });

  test('proportions: exact power with one decimal, difference with three significant digits', () => {
    const k = kpiOf(count('proportion', 'one', { proportionOne: { p0: 0.01, p1: 0.02 } }), T('de'), 'de');
    assertDeepEqual([k.n, k.power, k.exact, k.effect, k.effectLabel], ['793', '80%', '71,6%', '0,0100', 'Differenz']);
    const effectOf = (p1, p2) => kpiOf(count('proportion', 'two', { proportionTwo: { p1, p2 } }), T('de'), 'de').effect;
    assertEqual(effectOf(0.0012, 0.001), '0,000200');
    assertEqual(effectOf(0.5, 0.3), '0,200');
    assertEqual(effectOf(0.3, 0.3), '0,000');
  });

  test('counts beyond the limit and equal values: limit of the variant, own sentence', () => {
    const over = count('proportion', 'two', { proportionTwo: { p1: 0.5001, p2: 0.5 } });
    assertEqual(kpiOf(over, T('de'), 'de').n, '> 1.000.000');
    assertEqual(kpiOf(over, T('de'), 'de').total, '> 2.000.000');
    assertEqual(summaryText(over, T('de'), 'de'), 'Überlauf 1.000.000');
    const same = count('rate', 'one', { rateOne: { rate0: 2, rate1: 2 } }, 'two-sided');
    assertEqual(summaryText(same, T('de'), 'de'), 'Kein Unterschied');
    assertEqual(kpiOf(same, T('de'), 'de').n, '—');
    assertEqual(kpiOf(same, T('de'), 'de').exact, '');
    const against = count('proportion', 'one', { proportionOne: { p0: 0.2, p1: 0.1 } });
    for (const blocked of [same, against]) assertDeepEqual(powerChartOf(blocked, T('de'), 'de').series.map((x) => x.key), ['power']);
  });

  /** @param {string} category @param {object} effect @param {object} [o] */
  const design = (category, effect, o = {}) => analyze({
    category, testType: 'one', direction: 'two-sided', alpha: 0.05, power: 0.8, ...o, effect: { ...EMPTY, [category]: effect },
  });

  test('paired: n counts pairs', () => {
    const a = design('paired', { delta: 0.5, sigma: 0.8 });
    assertEqual(summaryStrong(a, real.de, 'de'), 'Erforderliches n (Paare): 23');
    assertEqual(summaryText(a, real.de, 'de'), 'Mit 23 Paaren wird eine Power von 80 % bei α = 0,05 erreicht.');
    assertDeepEqual([kpiOf(a, real.de, 'de').effect, kpiOf(a, real.de, 'de').effectLabel], ['0,625', "Cohen's dz"]);
    assertEqual(powerChartOf(a, real.de, 'de').xLabel, 'n (Paare)');
  });

  test('ANOVA: n per group, total over all groups', () => {
    const k = kpiOf(design('anova', { groups: 4, delta: 4, sigma: 3 }), real.de, 'de');
    assertDeepEqual([k.n, k.nLabel, k.total, k.totalLabel, k.effect, k.effectLabel],
      ['14', 'Erforderliches n (je Gruppe)', '56', 'Gesamt-n', '0,471', "Cohen's f"]);
  });

  test('factorial: replicates and runs, limit and unusable fraction', () => {
    const a = design('factorial', { factors: 3, fraction: 0, terms: 'full', delta: 2, sigma: 1.5 });
    assertEqual(summaryStrong(a, real.de, 'de'), 'Erforderliche Wiederholungen: 3');
    assertTrue(summaryText(a, real.de, 'de').startsWith('Wiederholungen des Plans: 3, Versuche insgesamt: 24.'));
    assertDeepEqual([kpiOf(a, real.de, 'de').total, kpiOf(a, real.de, 'de').totalLabel], ['24', 'Versuche gesamt']);
    assertEqual(powerChartOf(a, real.de, 'de').xLabel, 'Wiederholungen');
    const over = design('factorial', { factors: 3, fraction: 0, terms: 'full', delta: 0.001, sigma: 1 });
    assertEqual(kpiOf(over, real.en, 'en').total, '> 40,000');
    const none = design('factorial', { factors: 3, fraction: 2, terms: 'main', delta: 2, sigma: 1.5 });
    for (const lang of ['de', 'en']) assertEqual(summaryText(none, real[lang], lang), real[lang]('tooFewRuns'));
    assertEqual(kpiOf(none, real.de, 'de').n, '—');
    assertDeepEqual(powerChartOf(none, real.de, 'de').series.map((x) => x.key), ['power']);
  });

  test('Power-Kurve am Deckel: ohne Lösungspunkt', () => {
    assertEqual(powerChartOf(OVER, T('de'), 'de').series.length, 1);
  });
});
