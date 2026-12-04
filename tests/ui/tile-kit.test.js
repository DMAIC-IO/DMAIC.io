/**
 * Tests für js/ui/tile-kit.js — Settings-Fabriken, Verteilung.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../test-utils.js';
import { topN, showLegend, showChart, distribution } from '../../js/ui/tile-kit.js';

suite('tile-kit — Settings-Fabriken', () => {
  test('topN: Vorgaben gleich dem bisherigen Literal', () => {
    assertDeepEqual(topN(),
      { type: 'number', min: 1, max: 10, step: 1, default: 5, label: 'dashboard.tileSettings.topN' });
  });

  test('topN: default, max und label als Option', () => {
    assertDeepEqual(topN({ default: 3, max: 20, label: 'x.y' }),
      { type: 'number', min: 1, max: 20, step: 1, default: 3, label: 'x.y' });
  });

  test('showLegend und showChart', () => {
    assertDeepEqual(showLegend(), { type: 'boolean', default: true, label: 'dashboard.tileSettings.showLegend' });
    assertDeepEqual(showLegend({ default: false }),
      { type: 'boolean', default: false, label: 'dashboard.tileSettings.showLegend' });
    assertDeepEqual(showChart(), { type: 'boolean', default: true, label: 'dashboard.tileSettings.showChart' });
    assertDeepEqual(showChart({ default: false }),
      { type: 'boolean', default: false, label: 'dashboard.tileSettings.showChart' });
  });

  test('jeder Aufruf liefert ein frisches Objekt', () => {
    assertTrue(topN() !== topN());
  });
});

suite('tile-kit — distribution', () => {
  const parts = [
    { key: 'a', label: 'Alpha', count: 3, color: 'var(--c1)' },
    { key: 'b', label: 'Beta', count: 0, color: 'var(--c2)' },
    { key: 'c', label: 'Gamma', count: 1, color: 'var(--c3)' },
  ];

  test('Anteile an der Summe; Nullanteile fallen weg', () => {
    assertDeepEqual(distribution(parts), {
      segments: [
        { key: 'a', style: 'width:75%;background:var(--c1)', title: 'Alpha: 3' },
        { key: 'c', style: 'width:25%;background:var(--c3)', title: 'Gamma: 1' },
      ],
      legend: [
        { key: 'a', dot: 'background:var(--c1)', text: 'Alpha: 3' },
        { key: 'c', dot: 'background:var(--c3)', text: 'Gamma: 1' },
      ],
    });
  });

  test('eigenes total als Bezugsgröße', () => {
    const { segments, legend } = distribution(parts, { total: 8 });
    assertEqual(segments[0].style, 'width:37.5%;background:var(--c1)');
    assertEqual(segments[1].style, 'width:12.5%;background:var(--c3)');
    assertEqual(legend.length, 2);
  });

  test('total 0 ergibt zwei leere Listen', () => {
    assertDeepEqual(distribution(parts, { total: 0 }), { segments: [], legend: [] });
    assertDeepEqual(distribution(parts.map(p => ({ ...p, count: 0 }))), { segments: [], legend: [] });
    assertDeepEqual(distribution([]), { segments: [], legend: [] });
  });
});
