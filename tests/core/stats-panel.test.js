/**
 * D.Mike — Stats panel confidence intervals (stats-panel.js).
 * Variance/SD CI must use the exact χ² quantile (R qchisq).
 */

import { suite, test, assertEqual } from '../test-utils.js';
import { computeCI, computeStats, computeSeriesStats, renderStatsTable } from '../../js/core/stats-panel.js';

// computeStats / computeCI alone run in node: core/stats-panel-compute.test.js.

/**
 * Adressierung der Wertzellen: eine eindeutige Adresse darf nicht an
 * `:nth-of-type` hängen, sonst verschiebt jede neue Spalte das Ziel.
 */
suite('Stats panel — data-stat auf den Wertzellen', () => {
  const series = [
    { name: 'Col A', values: [1, 2, 3, 4, 5], color: '#f00', visible: true },
  ];

  test('jede Wertzelle trägt den Spaltenschlüssel', () => {
    const host = document.createElement('div');
    renderStatsTable(host, computeSeriesStats(series), { confLevel: 95 });
    for (const key of ['n', 'mean', 'stddev', 'min', 'max', 'median',
      'variance', 'range', 'skewness', 'kurtosis']) {
      assertEqual(host.querySelectorAll(`td[data-stat="${key}"]`).length, 1, key);
    }
    assertEqual(
      host.querySelector('td[data-stat="mean"]').textContent.startsWith('3.0000'),
      true,
      'Mittelwert steht in der mean-Zelle',
    );
  });

  test('der Spaltenkopf behält data-glossary-term', () => {
    const host = document.createElement('div');
    renderStatsTable(host, computeSeriesStats(series), { confLevel: 95 });
    assertEqual(
      host.querySelectorAll('th [data-glossary-term="median"]').length, 1,
      'Glossarmarkierung im Kopf',
    );
  });

  test('eine Reihe ohne Statistik behält die Adressierung', () => {
    const host = document.createElement('div');
    renderStatsTable(host, [{ name: 'leer', color: '#f00', stats: null, ci: {} }], {});
    assertEqual(host.querySelectorAll('td[data-stat="median"]').length, 1, 'median-Platzhalter');
  });
});

/**
 * Kontexthilfe: jede Kennzahlspalte und die Reihenspalte tragen einen Anker
 * auf den geteilten Satz — dieselben Sätze, die der API-Client unter
 * read().stats liest (modules.shared.types.*).
 */
suite('Stats panel — Kontexthilfe-Anker im Kopf', () => {
  const series = [{ name: 'A', values: [1, 2, 3, 4], color: '#f00', visible: true }];

  test('jede Kopfzelle hat genau einen Anker-Span mit dem geteilten Schlüssel', () => {
    const host = document.createElement('div');
    renderStatsTable(host, computeSeriesStats(series), { confLevel: 95 });
    const ths = [...host.querySelectorAll('thead th')];
    const keys = ths.map(th => th.querySelector(':scope > [data-help-key]')?.getAttribute('data-help-key'));
    assertEqual(keys[0], 'modules.shared.types.SeriesStats.name', 'Reihenspalte');
    const expected = ['n', 'mean', 'stddev', 'min', 'max', 'median', 'variance', 'range', 'skewness', 'kurtosis']
      .map(k => `modules.shared.types.Stats.${k}`);
    assertEqual(JSON.stringify(keys.slice(1)), JSON.stringify(expected), 'Kennzahlspalten');
    for (const th of ths) assertEqual(th.hasAttribute('data-help-key'), false, 'Anker nie an der Zelle');
  });

  test('der Glossar-Span bleibt im Anker-Span erhalten', () => {
    const host = document.createElement('div');
    renderStatsTable(host, computeSeriesStats(series), { confLevel: 95, glossaryEnabled: true, glossaryIds: new Set(['mittelwert']) });
    const anchor = host.querySelector('[data-help-key="modules.shared.types.Stats.mean"]');
    assertEqual(anchor?.querySelector('.glossary-term')?.getAttribute('data-glossary-term'), 'mittelwert');
  });
});

suite('Stats panel — nicht definierte Kennzahlen', () => {
  test('stddev NaN (n = 1) erscheint als Strich, nicht als NaN', () => {
    const host = document.createElement('div');
    renderStatsTable(host, computeSeriesStats([
      { name: 'Eins', values: [5], color: '#f00', visible: true },
    ]), { confLevel: 95 });
    assertEqual(host.querySelector('td[data-stat="stddev"]').textContent, '–', 'stddev');
    assertEqual(host.querySelector('td[data-stat="variance"]').textContent, '–', 'variance');
  });
});

suite('Stats panel — Dezimalzeichen nach Sprache', () => {
  const stats = computeStats([1, 2, 3, 4]);
  const rows = [{ name: 'A', color: 'red', stats, ci: computeCI(stats, 0.95) }];

  test('mit lang "de" Dezimalkomma in Wert und Intervall', () => {
    const host = document.createElement('div');
    renderStatsTable(host, rows, { confLevel: 95, lang: 'de' });
    assertEqual(host.querySelector('td[data-stat="mean"]').textContent.startsWith('2,5000'), true, 'Mittelwert');
    assertEqual(/\[\d,\d{4}; \d,\d{4}\]/.test(host.querySelector('td[data-stat="mean"]').textContent), true, 'Intervall');
  });

  test('ohne lang bleibt der Punkt', () => {
    const host = document.createElement('div');
    renderStatsTable(host, rows, { confLevel: 95 });
    assertEqual(host.querySelector('td[data-stat="mean"]').textContent.startsWith('2.5000'), true);
  });
});

suite('Stats panel — Intervallgrenzen ab 1e6 mit lang', () => {
  const stats = computeStats([1e7, 2e7, 3e7, 4e7]);
  const rows = [{ name: 'A', color: 'red', stats, ci: computeCI(stats, 0.95) }];

  test('gleiche Stellenzahl und Exponentenschreibweise wie ohne lang, nur mit Komma', () => {
    const plain = document.createElement('div');
    const de = document.createElement('div');
    renderStatsTable(plain, rows, { confLevel: 95 });
    renderStatsTable(de, rows, { confLevel: 95, lang: 'de' });
    const a = plain.querySelector('td[data-stat="mean"]').textContent;
    const b = de.querySelector('td[data-stat="mean"]').textContent;
    assertEqual(/e\+\d/.test(a), true, 'Ausgangslage nutzt Exponentenschreibweise: ' + a);
    assertEqual(b, a.replaceAll('.', ','));
  });
});

suite('Stats panel — Sprache aus i18n', () => {
  test('ohne lang, aber mit i18n.getLanguage() "de": Komma', () => {
    const stats = computeStats([1, 2, 3, 4]);
    const rows = [{ name: 'A', color: 'red', stats, ci: computeCI(stats, 0.95) }];
    const host = document.createElement('div');
    const i18n = { t: (k) => k, getLanguage: () => 'de' };
    renderStatsTable(host, rows, { confLevel: 95, i18n });
    assertEqual(host.querySelector('td[data-stat="mean"]').textContent.startsWith('2,5000'), true, 'Mittelwert');
  });
});
