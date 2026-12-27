/**
 * Wahrscheinlichkeitsnetz: Reihenbau (domain/series.js) — die Fälle des alten
 * Reihenbaus im Altmodul.
 */
import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { buildGroups, buildSeries, seriesName } from '../../../js/modules/probability-plot/domain/series.js';

/** Spaltenleser über eine Tabelle Spalten-Id → { name, values }. */
const reader = (cols) => ({
  values: (ref) => cols[ref.columnId]?.values ?? null,
  name: (ref) => (cols[ref.columnId] ? cols[ref.columnId].name : null),
});
const ref = (c) => ({ instanceId: 'w', sheetId: 's', columnId: c });
const row = (valueRef, groupRef = null) => ({ valueRef, groupRef });

const COLS = {
  a: { name: 'A', values: [1, 2, 3, 4, 5, 6] },
  b: { name: 'B', values: [7, '2,5', null, 8, NaN, 9, Infinity] },
  g: { name: 'G', values: ['x', 'y', 'x', 'y', 'z', 'x'] },
  gs: { name: 'G kurz', values: ['x', 'y', 'x'] },
  gn: { name: 'G leer', values: [null, '', 'p', 'p', null, ''] },
  ge: { name: 'G nichts', values: [null, '', null] },
  one: { name: 'Eins', values: [4] },
  text: { name: 'Text', values: ['1', '2', 3] },
};
const R = reader(COLS);

suite('probability-plot: Reihenbau', () => {
  test('ohne Gruppe: Zahlen außer NaN zählen, Text „2,5“ nicht', () => {
    const out = buildGroups([row(ref('a')), row(ref('b'))], () => R);
    assertDeepEqual(out, { groups: [
      { col: 'A', level: null, values: [1, 2, 3, 4, 5, 6] },
      { col: 'B', level: null, values: [7, 8, 9, Infinity] },
    ], omitted: [], noLevels: [] });
  });

  test('a series with fewer than two values is left out by name and keeps its place', () => {
    const out = buildGroups([row(ref('one')), row(ref('a'))], () => R);
    assertDeepEqual(out.groups.map((g) => [g.col, g.values.length]), [['Eins', 0], ['A', 6]]);
    assertDeepEqual(out.omitted, ['Eins']);
    assertDeepEqual(buildGroups([row(ref('text'))], () => R).omitted, ['Text']);
    assertDeepEqual(buildGroups([row(ref('gone'))], () => R).omitted, ['?']);
  });

  test('Zeile ohne valueRef wird übersprungen, keine Zeile ergibt keine Gruppe', () => {
    assertDeepEqual(buildGroups([row(null, ref('g')), row(ref('a'))], () => R).groups.map((g) => g.col), ['A']);
    assertDeepEqual(buildGroups([row(null)], () => R), { groups: [], omitted: [], noLevels: [] });
    assertDeepEqual(buildGroups([], () => R), { groups: [], omitted: [], noLevels: [] });
  });

  test('mit Gruppe: Reihenfolge des ersten Auftretens, Stufe mit < 2 Werten fällt mit Namen weg', () => {
    const out = buildGroups([row(ref('a'), ref('g'))], () => R);
    assertDeepEqual(out, { groups: [
      { col: 'A', level: 'x', values: [1, 3, 6] },
      { col: 'A', level: 'y', values: [2, 4] },
    ], omitted: ['A — z'], noLevels: [] });
  });

  test('mit Gruppe: die kürzere Spalte bestimmt die Länge, null und leerer Text fallen heraus', () => {
    assertDeepEqual(buildGroups([row(ref('a'), ref('gs'))], () => R).groups, [{ col: 'A', level: 'x', values: [1, 3] }]);
    assertDeepEqual(buildGroups([row(ref('a'), ref('gn'))], () => R).groups, [{ col: 'A', level: 'p', values: [3, 4] }]);
  });

  test('a group column without values leaves out only its series', () => {
    const out = buildGroups([row(ref('a')), row(ref('a'), ref('ge')), row(ref('b'), ref('gone'))], () => R);
    assertDeepEqual(out.groups.map((g) => g.col), ['A']);
    assertDeepEqual(out.noLevels, ['A', 'B']);
    assertDeepEqual(buildGroups([row(ref('one'), ref('g'))], () => R), { groups: [], omitted: ['Eins — x'], noLevels: [] });
  });

  test('Name: Spalte, mit Gruppe „Spalte — Stufe“', () => {
    assertEqual(seriesName({ col: 'A', level: null }), 'A');
    assertEqual(seriesName({ col: 'A', level: 'x' }), 'A — x');
  });

  test('buildSeries: Name, Werte, sichtbar, ohne Farbe; legacySeries je Index samt name', () => {
    const datasets = [row(ref('a'), ref('g')), row(ref('b'))];
    const plainOut = buildSeries({ datasets, legacySeries: [] }, () => R);
    assertDeepEqual(plainOut.series.map((s) => Object.keys(s).sort()), [['name', 'values', 'visible'], ['name', 'values', 'visible'], ['name', 'values', 'visible']]);
    assertDeepEqual(plainOut.series.map((s) => s.name), ['A — x', 'A — y', 'B']);
    const out = buildSeries({ datasets, legacySeries: [{ name: 'Linie Eins', color: '#aa3355' }, {}, { visible: false, lineColor: '#336699' }, { name: 'zu viel' }] }, () => R);
    assertDeepEqual(out.series.map(({ values: _values, ...s }) => s), [
      { name: 'Linie Eins', visible: true, color: '#aa3355' },
      { name: 'A — y', visible: true },
      { name: 'B', visible: false, lineColor: '#336699' },
    ]);
  });

  test('buildSeries: a short series is missing, the saved settings stay with their series', () => {
    const out = buildSeries({ datasets: [row(ref('one')), row(ref('a'))], legacySeries: [{ name: 'Erste' }, { name: 'Zweite', color: '#aa3355' }] }, () => R);
    assertDeepEqual(out.series.map((s) => [s.name, s.color]), [['Zweite', '#aa3355']]);
    assertDeepEqual(out.omitted, ['Eins']);
  });
});

suite('probability-plot: series keys from row ids', () => {
  const keys = (out) => out.series.map((s) => s.key);
  const idRow = (id, valueRef, groupRef = null) => ({ id, valueRef, groupRef });
  test('a row with an id keys its series with the id', () => {
    assertDeepEqual(keys(buildSeries({ datasets: [idRow('r1', ref('a'))], legacySeries: [] }, () => R)), ['r1']);
  });
  test('a group split keys each level series with id|level', () => {
    assertDeepEqual(keys(buildSeries({ datasets: [idRow('r1', ref('a'), ref('g'))], legacySeries: [] }, () => R)), ['r1|x', 'r1|y']);
  });
  test('the same column in two rows gives two keys', () => {
    assertDeepEqual(keys(buildSeries({ datasets: [idRow('r1', ref('a')), idRow('r2', ref('a'))], legacySeries: [] }, () => R)), ['r1', 'r2']);
  });
  test('a renamed level gets a new key, the other levels keep theirs', () => {
    const renamed = reader({ ...COLS, g: { name: 'G', values: ['x', 'q', 'x', 'q', 'z', 'x'] } });
    assertDeepEqual(keys(buildSeries({ datasets: [idRow('r1', ref('a'), ref('g'))], legacySeries: [] }, () => renamed)), ['r1|x', 'r1|q']);
  });
  test('a row without an id gives no key', () => {
    const out = buildSeries({ datasets: [row(ref('a')), row(ref('a'), ref('g'))], legacySeries: [] }, () => R);
    assertDeepEqual(out.series.map((s) => 'key' in s), [false, false, false]);
  });
});
