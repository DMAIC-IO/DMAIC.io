import { suite, test, assertEqual, assertTrue, assertDeepEqual } from '../test-utils.js';
import { analyze } from '../../js/modules/hypothesis-test/domain/analyze.js';
import { presentResult, insufficientText, residualCharts, previewHypotheses, spreadChart } from '../../js/modules/hypothesis-test/viewmodel/present.js';
import { NORMAL_GROUPS, SKEWED_GROUPS, bookGroups, loadT, loadRealT, BONETT_SPLIT_LARGE, BONETT_SPLIT_SMALL } from './hypothesis-test-groups.js';
import { fmt } from '../../js/modules/hypothesis-test/viewmodel/present.js';

const t = await loadT();
const BOOK = await bookGroups();

const A = [10.1, 10.4, 9.8, 10.2, 10.0];
const B = [10.9, 11.2, 10.7, 11.0, 10.8];
const base = { category: 'mean', direction: 'two-sided', alpha: 0.05, powerGoal: 0.8, target: null, targetType: 'variance', equalVariances: false };

/** Analyse und Anzeige in einem Zug; `model` trägt die Felder, die present.js liest. */
function show(input) {
  const a = analyze({ ...base, ...input });
  return presentResult(a, t, { category: input.category ?? base.category, testType: input.testType, direction: input.direction ?? base.direction, targetType: base.targetType });
}
const runK = (groups, { equalVariances = false, alpha = 0.05 } = {}) => show({
  testType: 'k', alpha, equalVariances, samples: groups.map((values, i) => ({ name: `G${i + 1}`, values })),
});
const metric = (list, label) => list.find(m => m.label === label)?.value;

suite('presentResult — Zwei Stichproben', () => {
  test('Welch-t als Anzeigemodell wie bisher', () => {
    const r = show({ testType: 'two', samples: [{ name: 'A', values: A }, { name: 'B', values: B }] });
    assertEqual(r.route.name, 'Welch t-Test');
    assertEqual(r.route.algoId, 'welch-t-test');
    assertEqual(r.allNormal, true);
    assertEqual(r.normCards.length, 2);
    assertEqual(r.normCards[0].label, 'S1');
    assertEqual(r.normCards[0].badgeClass, 'hyptest__badge--pass');
    assertEqual(metric(r.main.metrics, t('statistic')), '-6.2164');
    assertEqual(metric(r.main.metrics, t('common.sym.p')), '0.0003');
    assertEqual(r.main.h0, 'μ₁ = μ₂');
    assertEqual(r.main.h0Class, 'hyptest__h-box--rejected');
    assertEqual(r.numeric.decision, 'reject');
    assertEqual(r.varEquality.metrics, null);
    assertEqual(r.power.goalPct, '80');
    assertTrue(r.power.metrics[0].value.endsWith('%'), r.power.metrics[0].value);
  });

  test('gepaart: Normalitätskarte der Differenzen und Paarinfo', () => {
    const r = show({ testType: 'paired', target: 0, samples: [{ name: 'A', values: A }, { name: 'B', values: B }] });
    assertEqual(r.normCards.length, 1);
    assertEqual(r.normCards[0].label, t('differences'));
    assertEqual(r.pairInfo.n, 5);
    assertEqual(r.pairInfo.dropped, 0);
    assertEqual(r.main.h0, 'μ_d = 0.0000');
  });
});

suite('presentResult — Varianz, zwei Stichproben', () => {
  // Zahlenebene: numeric.df/df2 tragen beim F-Test beide Freiheitsgrade,
  // die Karte zeigte bisher keinen (r.df fehlt, die Engine liefert df1/df2).
  test('F-Test-Karte zeigt df als df1 / df2', () => {
    const r = show({ category: 'variance', testType: 'two', samples: [{ name: 'A', values: A }, { name: 'B', values: B }] });
    assertEqual(r.route.name, 'F-Test');
    assertEqual(metric(r.main.metrics, 'df'), '4 / 4');
    assertEqual(r.numeric.df, 4);
    assertEqual(r.numeric.df2, 4);
  });
});

suite('presentResult — k-Gruppen-Anzeige', () => {
  test('Welch-Karte zeigt df als df1 / df2 mit df2 auf zwei Stellen', () => {
    assertEqual(metric(runK(NORMAL_GROUPS).main.metrics, 'df'), '2 / 11.53');
  });

  test('Fisher: SS-Tabelle mit drei Zeilen, Tukey verlinkt', () => {
    const r = runK(NORMAL_GROUPS, { equalVariances: true });
    assertEqual(r.main.anovaRows.length, 3);
    assertEqual(r.main.anovaRows[2].ms, '—');
    assertEqual(r.main.anovaRows[2].bold, true);
    assertEqual(r.pairwise.methodAlgoId, 'tukey-hsd');
  });

  test('parametrischer Paarhinweis nennt simultane KI und die Familienkonfidenz', () => {
    const hint = runK(NORMAL_GROUPS).pairwise.hint;
    assertTrue(hint.includes(t('pairwiseSimultaneousHint', { level: 95 })), hint);
    assertTrue(!hint.includes('Bonferroni'), hint);
  });

  test('parametrische Paarzellen aus Games-Howell pAdj und dem simultanen KI', () => {
    const row = runK(NORMAL_GROUPS).pairwise.rows[0];
    assertEqual(row.cells[1].text, '0.0585');
    assertEqual(row.cells[2].text, '0.0000');
    assertTrue(row.cells[2].ci.startsWith('[-'), row.cells[2].ci);
    assertEqual(row.head, 'G1');
  });

  test('Modellzusammenfassung des Buchfalls: S, R², R²adj, R²pred bei 0 % abgeschnitten', () => {
    const main = runK(BOOK, { equalVariances: true, alpha: 0.01 }).main;
    assertEqual(metric(main.modelSummary, 'S'), '2.0345');
    assertEqual(metric(main.modelSummary, 'R²'), '1.21 %');
    assertEqual(metric(main.modelSummary, t('labelR2adj')), '0.00 %');
    assertEqual(metric(main.modelSummary, t('labelR2pred')), '0.00 %');
  });

  test('Gruppentabelle trägt das Intervall des Wegs und einen Kopf aus α', () => {
    const main = runK(NORMAL_GROUPS, { alpha: 0.1 }).main;
    assertEqual(main.ciHeader, t('groupCi', { level: 90 }));
    assertEqual(main.showCi, true);
    assertTrue(/^\[\d+\.\d{4}; \d+\.\d{4}\]$/.test(main.groupRows[0].ci), main.groupRows[0].ci);
  });

  test('Rangweg: Bonferroni-Hinweis, keine Modellzusammenfassung', () => {
    const r = runK(SKEWED_GROUPS, { equalVariances: true });
    assertTrue(r.pairwise.hint.includes(t('pairwiseHint', { m: 3 })), r.pairwise.hint);
    assertEqual(r.main.modelSummary, null);
  });

  test('Levene-Kennzahlen bleiben im Varianzblock', () => {
    const ve = runK(NORMAL_GROUPS).varEquality;
    assertTrue(Array.isArray(ve.metrics) && ve.metrics.length > 0, 'Levene metrics kept');
  });
});

suite('insufficientText', () => {
  test('Gründe ohne Text bleiben leer, die anderen wie bisher', () => {
    for (const reason of ['min3', 'target', 'columns']) assertEqual(insufficientText({ status: 'insufficient', reason }, t), '');
    assertEqual(insufficientText({ status: 'insufficient', reason: 'notComputable' }, t), t('testNotComputable'));
    assertEqual(insufficientText({ status: 'insufficient', reason: 'noVariation' }, t), t('pairedNoVariation'));
    assertEqual(insufficientText({ status: 'insufficient', reason: 'paired', count: 2 }, t), t('pairedTooFew', { count: 2, n: 2 }));
  });
});

suite('residualCharts', () => {
  const analyzeK = (groups, equalVariances) => analyze({
    ...base, testType: 'k', equalVariances, samples: groups.map((values, i) => ({ name: `G${i + 1}`, values })),
  });

  for (const [label, eq] of [['Welch', false], ['Fisher', true]]) {
    test(`${label}-Weg liefert die vier Diagramme`, () => {
      const result = analyzeK(NORMAL_GROUPS, eq);
      const c = residualCharts(result, t);
      assertEqual(Object.keys(c).join(','), 'fitted,prob,hist,order');
      for (const x of Object.values(c)) { assertEqual(x.type, undefined); assertEqual(x.editKey, undefined); }
      assertTrue(c.hist.showNormalCurve, 'Histogramm mit Normalkurve');
      assertEqual(c.fitted.series[0].x.length, 24);
      assertDeepEqual([c.fitted, c.prob, c.order].map((x) => x.series.map((s) => s.key)), [['residuals'], ['residuals'], ['residuals']]);
      assertDeepEqual([c.fitted, c.order].map((x) => x.moduleRefLines.map((l) => l.key)), [['l:zero'], ['l:zero']]);
    });
  }

  test('derselbe Befund und dieselbe Übersetzung geben dasselbe Objekt zurück', () => {
    const result = analyzeK(NORMAL_GROUPS, false);
    assertTrue(residualCharts(result, t) === residualCharts(result, t), 'Zwischenspeicher');
  });

  test('Rangweg und fehlender Befund: keine Diagramme', () => {
    assertEqual(residualCharts(analyzeK(SKEWED_GROUPS, true), t), null);
    assertEqual(residualCharts(null, t), null);
  });
});

suite('present — previewHypotheses', () => {
  const pv = (category, testType, direction) => previewHypotheses({ category, testType, direction }, t);
  test('Richtung bestimmt die Zeichen: zweiseitig, größer, kleiner', () => {
    assertEqual(pv('mean', 'one', 'two-sided').h0, 'H₀: μ = μ₀');
    assertEqual(pv('mean', 'one', 'two-sided').h1, 'H₁: μ ≠ μ₀');
    assertEqual(pv('mean', 'two', 'greater').h0, 'H₀: μ₁ ≤ μ₂');
    assertEqual(pv('mean', 'two', 'greater').h1, 'H₁: μ₁ > μ₂');
    assertEqual(pv('mean', 'paired', 'less').h0, 'H₀: μ_d ≥ μ_d₀');
    assertEqual(pv('mean', 'paired', 'less').h1, 'H₁: μ_d < μ_d₀');
    assertEqual(pv('variance', 'one', 'greater').h0, 'H₀: σ² ≤ σ²₀');
    assertEqual(pv('variance', 'two', 'less').h1, 'H₁: σ²₁ < σ²₂');
    assertEqual(pv('variance', 'two', 'two-sided').h0, 'H₀: σ²₁ = σ²₂');
  });
});

// ── Hinweise zum Intervall (ciNote) und Verschiebungsschätzer im Hauptergebnis ──

const tr = await loadRealT();
/** Wie `show`, aber mit den echten Modultexten. */
function showR(input) {
  const a = analyze({ ...base, ...input });
  return presentResult(a, tr, { category: input.category ?? base.category, testType: input.testType, direction: input.direction ?? base.direction, targetType: base.targetType });
}


/** Rechtsschiefe Reihen mit n = 8: der Rangweg (Mann-Whitney) mit exaktem Hodges-Lehmann-Intervall. */
const HEAVY_X = [1, 1.01, 1.02, 1.03, 1.04, 1.05, 100, 10000];
const HEAVY_Y = [1.005, 1.015, 1.025, 1.035, 1.045, 1.055, 150, 12000];

suite('present — ciNote je Code', () => {
  const C = [10.3, 10.0, 10.5, 9.9, 10.2];
  const two = (x, y, extra = {}) => showR({ testType: 'two', samples: [{ name: 'A', values: x }, { name: 'B', values: y }], ...extra });

  test('ciDiffNote: nicht abgelehnter Zwei-Stichproben-Test nennt das Intervall der Differenz', () => {
    const r = two(A, C);
    assertEqual(r.numeric.decision, 'keep');
    const [lo, hi] = r.numeric.ci;
    assertEqual(r.main.ciNote, tr('ciDiffNote', { lo: fmt(lo), hi: fmt(hi) }));
    assertTrue(r.main.ciNote.includes('No significant difference'), r.main.ciNote);
    assertTrue(lo < 0 && hi > 0, 'das Intervall enthält 0');
  });

  test('ciDiffNote entfällt bei Ablehnung', () => {
    assertEqual(two(A, B).main.ciNote, '');
  });

  test('ciDiffNote entfällt, wenn das einseitig nicht abgelehnte Intervall den Zielwert 0 nicht enthält', () => {
    const r = two(A, B, { direction: 'greater' });
    assertEqual(r.numeric.decision, 'keep');
    assertTrue(r.numeric.ci[1] < 0, 'Intervall liegt links von 0');
    assertEqual(r.main.ciNote, '');
  });

  test('ciPairedDiffNote: gepaart, nicht abgelehnt, Intervall enthält das Ziel', () => {
    const r = showR({ testType: 'paired', target: 0, samples: [{ name: 'A', values: A }, { name: 'C', values: C }] });
    assertEqual(r.numeric.decision, 'keep');
    const [lo, hi] = r.numeric.ci;
    assertEqual(r.main.ciNote, tr('ciPairedDiffNote', { lo: fmt(lo), hi: fmt(hi) }));
  });

  test('ciShiftNote: Rangweg ohne Ablehnung nennt das Verschiebungsintervall', () => {
    const r = two(HEAVY_X, HEAVY_Y);
    assertEqual(r.route.name, 'Mann-Whitney U Test');
    assertEqual(r.numeric.decision, 'keep');
    const [lo, hi] = r.numeric.ci;
    assertTrue(r.main.ciNote.startsWith(tr('ciShiftNote', { lo: fmt(lo), hi: fmt(hi) })), r.main.ciNote);
  });

  test('ciShiftTooSmall: erreichte Konfidenz unter 1 − α, Zahlen in Prozent', () => {
    const r = two(HEAVY_X, HEAVY_Y, { alpha: 0.0001 });
    const small = r.numeric.notes.find((n) => n.code === 'ciShiftTooSmall');
    assertTrue(small !== undefined, 'Code ciShiftTooSmall');
    assertTrue(small.values.achieved > 0 && small.values.achieved < small.values.level, 'erreicht < gefordert');
    assertTrue(r.main.ciNote.includes('Samples too small for'), r.main.ciNote);
    assertTrue(r.main.ciNote.includes(tr('ciShiftNote', { lo: fmt(r.numeric.ci[0]), hi: fmt(r.numeric.ci[1]) })), 'beide Hinweise, durch Leerzeichen getrennt');
  });

  test('ciShiftTooSmall: sehr kleines α rundet gefordert und erreicht nicht auf denselben Wert', () => {
    const a = analyze({ ...base, testType: 'two', alpha: 0.0001, samples: [{ name: 'A', values: HEAVY_X }, { name: 'B', values: HEAVY_Y }] });
    a.notes = [{ code: 'ciShiftTooSmall', values: { achieved: 0.99984, level: 0.9999 } }];
    const r = presentResult(a, tr, { category: 'mean', testType: 'two', direction: 'two-sided', targetType: base.targetType });
    assertEqual(r.main.ciNote, 'Samples too small for 99.99% – achieved 99.98%.');
  });

  test('ciShiftTooSmall: normales α liest sich wie bisher', () => {
    const a = analyze({ ...base, testType: 'two', alpha: 0.05, samples: [{ name: 'A', values: HEAVY_X }, { name: 'B', values: HEAVY_Y }] });
    a.notes = [{ code: 'ciShiftTooSmall', values: { achieved: 0.931, level: 0.95 } }];
    const r = presentResult(a, tr, { category: 'mean', testType: 'two', direction: 'two-sided', targetType: base.targetType });
    assertEqual(r.main.ciNote, 'Samples too small for 95% – achieved 93.1%.');
  });

  test('ciShiftTooSmall: dasselbe Urteil in de und en (gleiche Stellenwahl)', () => {
    const mk = (alpha, achieved) => {
      const a = analyze({ ...base, testType: 'two', alpha, samples: [{ name: 'A', values: HEAVY_X }, { name: 'B', values: HEAVY_Y }] });
      a.notes = [{ code: 'ciShiftTooSmall', values: { achieved, level: 1 - alpha } }];
      return a;
    };
    const model = { category: 'mean', testType: 'two', direction: 'two-sided', targetType: base.targetType };
    const digits = (s) => s.replace(/[^0-9]/g, '');
    for (const [alpha, achieved] of [[0.0001, 0.99984], [0.05, 0.931]]) {
      const en = presentResult(mk(alpha, achieved), tr, model, 'en').main.ciNote;
      const de = presentResult(mk(alpha, achieved), tr, model, 'de').main.ciNote;
      assertEqual(digits(de), digits(en));
    }
  });

  test('Rangweg mit Ablehnung und ausreichender Konfidenz: kein Hinweis', () => {
    const r = two(HEAVY_X, [3, 3.5, 4, 12, 13, 14, 15, 16].map((v) => v + 20000));
    assertEqual(r.numeric.decision, 'reject');
    assertEqual(r.main.ciNote, '');
  });

  test('ciRatioUndefinedNote: Bonett-Konfidenzgebiet zerfällt, KI-Wert „–“', () => {
    const r = showR({ category: 'variance', testType: 'two', samples: [{ name: 'A', values: BONETT_SPLIT_LARGE }, { name: 'B', values: BONETT_SPLIT_SMALL }] });
    assertEqual(r.route.name, 'Bonett Ratio Test');
    assertEqual(r.main.ciNote, tr('ciRatioUndefinedNote'));
    const ciMetric = r.main.metrics.find((m) => m.label.startsWith('95%') && m.value === '–');
    assertTrue(ciMetric !== undefined, 'Intervall zeigt „–“');
  });
});

suite('present — Hodges-Lehmann im Hauptergebnis', () => {
  test('Mann-Whitney: Schätzer und Verschiebungsintervall mit erreichtem Niveau, Methode im Tooltip', () => {
    const r = showR({ testType: 'two', samples: [{ name: 'A', values: SKEWED_GROUPS[0] }, { name: 'B', values: SKEWED_GROUPS[1] }] });
    assertEqual(r.route.name, 'Mann-Whitney U Test');
    const hl = r.numeric.ci;
    assertEqual(metric(r.main.metrics, tr('hlEstimateLabel')) !== undefined, true);
    assertTrue(Math.abs(Number(metric(r.main.metrics, tr('hlEstimateLabel'))) - (-1)) < 0.5, metric(r.main.metrics, tr('hlEstimateLabel')));
    const shift = r.main.metrics.find((m) => m.label.includes('η₁−η₂') && m.label.includes('CI'));
    assertEqual(shift.value, `[${fmt(hl[0])}; ${fmt(hl[1])}]`);
    assertTrue(shift.label.startsWith('95'), shift.label);
    assertTrue(shift.title.includes(tr('pMethodExact')), shift.title);
  });

  test('Parametrische Wege haben keine HL-Zeile', () => {
    const r = showR({ testType: 'two', samples: [{ name: 'A', values: A }, { name: 'B', values: B }] });
    assertEqual(metric(r.main.metrics, tr('hlEstimateLabel')), undefined);
  });
});

suite('present — Zahlen in der App-Sprache', () => {
  const m2 = { category: 'mean', testType: 'two', direction: 'two-sided', targetType: base.targetType };
  const run = (lang) => presentResult(analyze({ ...base, testType: 'two', samples: [{ name: 'A', values: A }, { name: 'B', values: B }] }), t, m2, lang);
  test('de: Dezimalkomma, Intervall [a; b]', () => {
    const r = run('de');
    const ci = r.main.metrics.find((x) => x.value.startsWith('['));
    assertTrue(/^\[-?\d+,\d{4}; -?\d+,\d{4}\]$/.test(ci.value), ci.value);
    assertTrue(/^\d+,\d{4}$/.test(metric(r.main.metrics, t('statistic')).replace('-', '')), metric(r.main.metrics, t('statistic')));
  });
  test('en: Punkt, Intervall ebenfalls [a; b]', () => {
    const r = run('en');
    const ci = r.main.metrics.find((x) => x.value.startsWith('['));
    assertTrue(/^\[-?\d+\.\d{4}; -?\d+\.\d{4}\]$/.test(ci.value), ci.value);
  });
  test('Teststärke in de mit Komma', () => {
    const r = run('de');
    assertTrue(/^\d+,\d%$/.test(r.power.metrics[0].value), r.power.metrics[0].value);
  });
});

suite('presentResult — data against the direction', () => {
  // Mean 9.31 against target 10.
  const power = (direction) => {
    const a = analyze({ ...base, direction, testType: 'one', target: 10, samples: [{ name: 'A', values: [9.1, 9.4, 9.0, 9.6, 9.3, 9.2, 9.8, 9.1] }] });
    return { raw: a.power, shown: presentResult(a, t, { category: 'mean', testType: 'one', direction, targetType: base.targetType }, 'en').power };
  };
  test('"less" has the power, "greater" says why no n is enough', () => {
    assertEqual(power('less').shown.metrics[0].value, '100.0%');
    assertEqual(power('less').raw.requiredN, 4);
    assertEqual(power('greater').shown.metrics[0].value, '0.0%');
    assertEqual(power('greater').raw.requiredN, null);
    assertEqual(power('greater').shown.requiredLine, t('againstDirection'));
  });
});

suite('presentResult — required n at the search limit', () => {
  // Five values with s = 1 and mean d, tested against 0: Cohen's d is exactly d.
  const line = (d, lang) => {
    const a = analyze({ ...base, testType: 'one', target: 0, samples: [{ name: 'A', values: [-2, -1, 0, 1, 2].map((z) => d + z / Math.sqrt(2.5)) }] });
    return presentResult(a, t, { category: 'mean', testType: 'one', direction: 'two-sided', targetType: base.targetType }, lang).power.requiredLine;
  };

  test('exactly 5000 found: plain number; not reached by 5000: "> 5,000"', () => {
    // Power at n = 5000: 0.80004 for d = 0.03963, 0.79984 for d = 0.03962.
    assertTrue(line(0.03963, 'en').includes(': 5,000 —'), line(0.03963, 'en'));
    assertTrue(line(0.03962, 'en').includes(': > 5,000 —'), line(0.03962, 'en'));
    assertTrue(line(0.03962, 'de').includes(': > 5.000 —'), line(0.03962, 'de'));
  });
});

// ── Equivalence (TOST) ───────────────────────────────────────

/** German module translator from the real texts (core de.json + ui.de.json). */
async function loadRealDeT() {
  const { I18n } = await import('../../js/core/i18n.js');
  const [core, ui] = await Promise.all([
    fetch(new URL('../../i18n/de.json', import.meta.url)).then((r) => r.json()),
    fetch(new URL('../../js/modules/hypothesis-test/resources/i18n/ui.de.json', import.meta.url)).then((r) => r.json()),
  ]);
  const i18n = new I18n('de');
  i18n._cache.set('de', core);
  i18n.mergeModule('hypothesis-test', 'de', ui);
  return i18n.tf('modules.hypothesis-test');
}

const { presentEquivalence, equivalenceChart } = await import('../../js/modules/hypothesis-test/viewmodel/present-equivalence.js');

suite('presentEquivalence', () => {
  const smp = (...cols) => cols.map((values, i) => ({ name: `C${i + 1}`, values }));
  const equiv = (input) => analyze({ ...base, category: 'equivalence', hypothesis: 'interval', ...input });
  const present = (a, tr = t, testType = 'two', lang = 'en') => presentEquivalence(a, tr, { category: 'equivalence', testType, direction: 'two-sided', targetType: 'variance' }, lang);
  const welch = () => equiv({ testType: 'two', bounds: { lower: -1, upper: 1 }, samples: smp(A, B) });
  const paired = () => equiv({ testType: 'paired', target: 0, bounds: { lower: -1, upper: -0.6 }, samples: smp(A, B) });

  test('Welch A/B ±1: not shown, the CI reaches over the lower bound', () => {
    const a = welch();
    assertEqual(a.decision, 'notEquivalent');
    const d = present(a);
    assertEqual(d.decisionText, t('equivFailed', { bounds: t('equivCrossLower', { value: '-1' }) }));
    assertEqual(d.decisionClass, 'hyptest__decision--reject');
    assertTrue(d.metrics.some((m) => m.label === t('equivCiLabel', { level: '90' })), d.metrics.map((m) => m.label).join(' | '));
    assertTrue(d.metrics.some((m) => m.label === t('ciMinitabLabel', { level: '95' })));
    const method = d.metrics.find((m) => m.label === t('testMethod'));
    assertEqual(method.algoId, 'equivalence-t-test');
    assertEqual(d.normCards.length, 2);
  });

  test('decision line: bounds keep their own precision (real texts)', async () => {
    const en = await loadRealT();
    assertTrue(present(welch(), en).decisionText.endsWith('the lower bound -1'), present(welch(), en).decisionText);
    const de = await loadRealDeT();
    assertTrue(present(paired(), de, 'paired', 'de').decisionText.startsWith('Gleichwertig innerhalb [-1; -0,6] (p = '), present(paired(), de, 'paired', 'de').decisionText);
  });

  test('paired −1/−0.6: equivalent within the bounds', () => {
    const a = paired();
    assertEqual(a.decision, 'equivalent');
    const d = present(a, t, 'paired');
    assertEqual(d.decisionText, t('equivPassed', { lo: '-1', hi: '-0.6', p: fmt(a.p) }));
    assertEqual(d.decisionClass, 'hyptest__decision--accept');
    assertEqual(d.normCards.length, 1);
    assertEqual(d.pairInfo.n, 5);
  });

  test('one-sided failure names its own claim, not „Gleichwertigkeit“', () => {
    const g = equiv({ testType: 'two', hypothesis: 'greater', bounds: { lower: 0, upper: null }, samples: smp(A, B) });
    assertEqual(g.decision, 'notEquivalent');
    assertEqual(present(g).decisionText, t('equivFailedGreater', { lo: '0', p: fmt(g.p) }));
    const l = equiv({ testType: 'two', hypothesis: 'less', bounds: { lower: null, upper: -1 }, samples: smp(A, B) });
    assertEqual(l.decision, 'notEquivalent');
    assertEqual(present(l).decisionText, t('equivFailedLess', { hi: '-1', p: fmt(l.p) }));
  });

  test('greater: shown larger than the lower bound, only t_L/p_L', () => {
    const a = equiv({ testType: 'paired', target: 0, hypothesis: 'greater', bounds: { lower: -1, upper: null }, samples: smp(A, B) });
    const d = present(a, t, 'paired');
    assertEqual(d.decisionText, t('equivPassedGreater', { lo: '-1', p: fmt(a.p) }));
    assertTrue(d.metrics.some((m) => m.label === 't_L'));
    assertTrue(!d.metrics.some((m) => m.label === 't_U'));
  });

  test('failed result: no German text says „gleich“ (except „Gleichwertigkeit nicht nachgewiesen“)', async () => {
    const de = await loadRealDeT();
    const d = present(welch(), de, 'two', 'de');
    const strings = [];
    const walk = (x) => {
      if (typeof x === 'string') strings.push(x);
      else if (Array.isArray(x)) x.forEach(walk);
      else if (x && typeof x === 'object') Object.values(x).forEach(walk);
    };
    walk(d);
    assertTrue(d.decisionText.startsWith('Gleichwertigkeit nicht nachgewiesen'), d.decisionText);
    const bad = strings.map((s) => s.replace('Gleichwertigkeit nicht nachgewiesen', '')).filter((s) => /gleich/i.test(s));
    assertEqual(bad.length, 0, bad.join(' | '));
  });

  test('equivApprox: the note text is the real one in both languages', async () => {
    const de = await loadRealDeT();
    const a = { ...welch(), notes: [{ code: 'equivApprox', values: { n: 5 } }] };
    assertTrue(present(a, de, 'two', 'de').notes.includes('Näherung'), present(a, de, 'two', 'de').notes);
    const en = await loadRealT();
    assertTrue(present(a, en).notes.includes('approximate'), present(a, en).notes);
  });

  test('equivalenceChart: domain covers 0, the bounds and the CI (bounds 0.2/0.8, D −0.1)', () => {
    const a = { kind: 'equivalence', bounds: { lower: 0.2, upper: 0.8 }, diff: -0.1, ci: [-0.3, 0.1], decision: 'notEquivalent' };
    const c = equivalenceChart(a, t);
    assertTrue(c.xDomain[0] < -0.1 && c.xDomain[0] < -0.3, String(c.xDomain));
    assertTrue(c.xDomain[1] > 0.8, String(c.xDomain));
    assertTrue(c.xDomain[0] < 0 && c.xDomain[1] > 0);
    assertEqual(c.rows.length, 1);
    assertEqual(c.rows[0].segments[0].mark, -0.1);
    assertEqual(c.rows[0].segments[0].hit, false);
    assertEqual(c.band.lo, 0.2);
    assertEqual(c.band.hi, 0.8);
    assertEqual(c.reference.value, 0);
  });

  test('equivalenceChart: an open CI side runs to the plot edge, band open on that side', () => {
    const a = { kind: 'equivalence', bounds: { lower: -1, upper: null }, diff: -0.5, ci: [-0.7, null], decision: 'equivalent' };
    const c = equivalenceChart(a, t);
    assertEqual(c.rows[0].segments[0].hi, c.xDomain[1]);
    assertEqual(c.band.hi, null);
    assertEqual(c.rows[0].segments[0].hit, true);
    assertEqual(equivalenceChart({ status: 'ok' }, t), null);
  });

  test('μ result with offerEquivalence → display.offerEquivalence', () => {
    const overlap = [10.0, 10.5, 9.7, 10.3, 10.1];
    const r = show({ testType: 'two', samples: [{ name: 'A', values: A }, { name: 'B', values: overlap }] });
    assertEqual(r.offerEquivalence, true);
    assertEqual(show({ testType: 'two', samples: [{ name: 'A', values: A }, { name: 'B', values: B }] }).offerEquivalence, false);
  });

  test('insufficient: bounds and alpha have a text', () => {
    assertEqual(insufficientText({ status: 'insufficient', reason: 'bounds' }, t), t('equivBoundsMissing'));
    assertEqual(insufficientText({ status: 'insufficient', reason: 'alpha' }, t), t('equivAlphaTooLarge'));
  });

  test('insufficient bounds: the hint names what the hypothesis needs', () => {
    const bounds = { status: 'insufficient', reason: 'bounds' };
    const text = (m) => insufficientText(bounds, t, m);
    assertEqual(text({ equivHypothesis: 'interval', equivSymmetric: true }), t('equivBoundsMissingDelta'));
    assertEqual(text({ equivHypothesis: 'interval', equivSymmetric: false }), t('equivBoundsMissingSeparate'));
    assertEqual(text({ equivHypothesis: 'greater', equivSymmetric: true }), t('equivBoundsMissingGreater'));
    assertEqual(text({ equivHypothesis: 'less', equivSymmetric: false }), t('equivBoundsMissingLess'));
  });

  test('previewHypotheses: interval, greater and less', () => {
    const m = { category: 'equivalence', testType: 'two', direction: 'two-sided', equivHypothesis: 'interval' };
    assertEqual(previewHypotheses(m, t).h1, 'H₁: L < μ₁ − μ₂ < U');
    assertEqual(previewHypotheses({ ...m, equivHypothesis: 'greater' }, t).h1, 'H₁: μ₁ − μ₂ > L');
    assertEqual(previewHypotheses({ ...m, testType: 'paired', equivHypothesis: 'less' }, t).h0, 'H₀: μ_d − μ_d₀ ≥ U');
  });
});

suite('present: multiple comparisons of k variances', () => {
  const model = { category: 'variance', testType: 'k', direction: 'two-sided' };
  const run = (groups) => analyze({
    ...model, alpha: 0.05, powerGoal: 0.8, target: null, targetType: 'variance', equalVariances: false,
    samples: groups.map((values, i) => ({ name: `G${i + 1}`, values })),
  });

  test('group table, card and chart carry the intervals', async () => {
    const t = await loadRealT();
    const a = run(SKEWED_GROUPS);
    const r = presentResult(a, t, model);
    assertEqual(r.pairwise.hint, t('pairwiseAdjustedHint', { m: 3 }), 'adjusted p-values, no intervals');
    assertEqual(r.main.sdIntervalHeader, t('sdIntervalHeader'));
    assertTrue(/^\[\d+\.\d{4}; \d+\.\d{4}\]$/.test(r.main.groupRows[0].sdInterval), r.main.groupRows[0].sdInterval);
    assertEqual(r.secondary.title, t('sectionSecondarySpread'));
    assertEqual(r.secondary.missingNote, '');
    const c = spreadChart(a, t);
    assertDeepEqual(c.rows.map((row) => row.label), ['G1', 'G2', 'G3']);
    assertTrue(c.xDomain[0] >= 0 && c.rows.every((row) => row.segments[0].hi <= c.xDomain[1]));
    c.rows.forEach((row, i) => {
      const { lo, hi, mark } = row.segments[0];
      assertEqual(mark, Math.sqrt(a.anova.groups[i].variance), 'the mark is the standard deviation');
      assertTrue(lo < mark && mark < hi, `${lo} < ${mark} < ${hi}`);
    });
  });

  test('a group without an interval: dash, empty row and a note with its name', async () => {
    const t = await loadRealT();
    const a = run(SKEWED_GROUPS);
    a.anova.groups[1].sdInterval = null;
    const r = presentResult(a, t, model);
    assertEqual(r.main.groupRows[1].sdInterval, '–');
    assertTrue(r.secondary.missingNote.includes('G2'), r.secondary.missingNote);
    assertDeepEqual(spreadChart(a, t).rows[1].segments, []);
  });

  test('no column and no chart on the Bartlett route', async () => {
    const t = await loadRealT();
    const a = run(NORMAL_GROUPS);
    assertEqual(presentResult(a, t, model).main.sdIntervalHeader, '');
    assertEqual(spreadChart(a, t), null);
  });
});
