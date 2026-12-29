import { suite, test, assertEqual, assertDeepEqual, assertThrows } from '../test-utils.js';
import { State } from '../../js/modules/histogram/domain/model.js';
import { buildGroups, buildSeries } from '../../js/modules/histogram/domain/analyze.js';
import { evaluateDerived } from '../../js/core/derived.js';
import { storedSource } from '../helpers/stored-source.js';
import { spySource } from '../helpers/sheet-source.js';
import { CHART_COLORS_RGBA } from '../../js/core/chart/chart-colors.js';

const ref = (c) => ({ instanceId: 'w', sheetId: 's', columnId: c });
const sheet = { a: [1, 2, 3, 'x', null], b: [5], g: ['m', 'm', 'w', 'w', ''], e: ['', null, '', '', ''] };
const read = { values: (r) => sheet[r.columnId] ?? null, name: (r) => r.columnId.toUpperCase() };

suite('histogram: Model', () => {
  test('Vorgaben', () => {
    const m = new State();
    assertDeepEqual(m.datasets, [{ valueRef: null, groupRef: null }]);
    assertEqual(m.binMode, 'auto');
    assertEqual(m.binWidth, null);
    assertEqual(m.confLevel, 95);
    assertEqual(m.showStats, true);
    assertDeepEqual(m.histogramChart, {});
    assertEqual(m.hasContent(), false);
  });
  test('Farben je Zeile aus der Vorgabe', () => {
    assertDeepEqual([...State.schema.fields.datasets.colors], [...CHART_COLORS_RGBA]);
  });
  test('binWidthOnlyManual und setBinMode', () => {
    const m = new State();
    assertThrows(() => { m.binWidth = 2; }, /binWidthOnlyManual/);
    m.setBinMode({ binMode: 'manual' });
    m.binWidth = 2;
    m.setBinMode({ binMode: 'auto' });
    assertEqual(m.binWidth, null);
    assertEqual(m.binMode, 'auto');
  });
  test('Ansicht zählt nicht als Inhalt, Diagramm-Einstellungen schon', () => {
    const m = new State();
    m.showStats = false;
    assertEqual(m.hasContent(), false);
    m.histogramChart = { title: 'X' };
    assertEqual(m.hasContent(), true);
  });
});

suite('histogram: buildGroups', () => {
  test('ohne Gruppe: nur Zahlen, Name der Spalte', () => {
    assertDeepEqual(buildGroups([{ valueRef: ref('a'), groupRef: null }], () => read), { groups: [{ col: 'A', level: null, values: [1, 2, 3] }], omitted: [], noLevels: [] });
  });
  test('Zeilen ohne valueRef zählen nicht', () => {
    assertDeepEqual(buildGroups([{ valueRef: null, groupRef: null }], () => read), { groups: [], omitted: [], noLevels: [] });
  });
  test('a short series keeps its place and is named', () => {
    assertDeepEqual(buildGroups([{ valueRef: ref('b'), groupRef: null }], () => read),
      { groups: [{ col: 'B', level: null, values: [] }], omitted: ['B'], noLevels: [] });
  });
  test('Gruppen: Stufen mit mindestens zwei Werten', () => {
    assertDeepEqual(buildGroups([{ valueRef: ref('a'), groupRef: ref('g') }], () => read), { groups: [{ col: 'A', level: 'm', values: [1, 2] }], omitted: ['A — w'], noLevels: [] });
  });
  test('Gruppe ohne Stufen', () => {
    assertDeepEqual(buildGroups([{ valueRef: ref('a'), groupRef: ref('e') }], () => read), { groups: [], omitted: [], noLevels: ['A'] });
  });
  test('one unusable series leaves the others, with their colours', () => {
    const rows = ['b', 'a'].map((c) => ({ valueRef: ref(c), groupRef: null }));
    const out = buildSeries({ datasets: rows, legacySeries: [{}, { borderWidth: 3 }] }, () => read);
    assertDeepEqual(out.series.map((s) => [s.name, s.fillColor, s.borderWidth]), [['A', CHART_COLORS_RGBA[1], 3]]);
    assertDeepEqual(out.omitted, ['B']);
  });
});

suite('histogram: Model — derived stats', () => {
  const cols = { v: [1, 2, 3, 4, 5, 6], g: ['a', 'b', 'a', 'b', 'a', 'b'], w: [10, 11, 12, 13] };
  const wsOf = (columns) => storedSource({ w: { sheets: [{ id: 's', name: 'S', state: {
    rowCount: Math.max(0, ...Object.values(columns).map((v) => v.length)),
    columns: Object.entries(columns).map(([id, values]) => ({ id, name: id.toUpperCase(), values })),
  } }] } });
  const data = wsOf(cols);
  const spy = spySource;

  test('stats liest nur über src.read', () => {
    const m = State.fromJSON({ datasets: [{ valueRef: ref('v'), groupRef: ref('g') }] });
    assertEqual(evaluateDerived(m, spy(data)).stats.length, 2);
  });

  test('zwei Gruppen: n, Mittel, Standardabweichung, Quartile und Konfidenzintervall je Stufe', () => {
    const m = State.fromJSON({ datasets: [{ valueRef: ref('v'), groupRef: ref('g') }] });
    const { stats } = evaluateDerived(m, data);
    assertEqual(stats.length, 2);
    assertEqual(stats[0].name, 'V — a');
    assertEqual(stats[1].name, 'V — b');
    const [a, b] = stats.map((r) => r.stats);
    assertEqual(a.n, 3); assertEqual(b.n, 3);
    assertEqual(a.mean, 3); assertEqual(b.mean, 4);
    assertEqual(a.stddev, 2); assertEqual(b.stddev, 2);
    assertEqual(a.median, 3); assertEqual(a.q1, 2); assertEqual(a.q3, 4);
    assertEqual(stats[0].ci.mean[0].toFixed(4), '-1.9683');
    assertEqual(stats[0].ci.mean[1].toFixed(4), '7.9683');
  });

  test('confLevel geht in das Intervall ein', () => {
    const wide = State.fromJSON({ datasets: [{ valueRef: ref('w'), groupRef: null }], confLevel: 99 });
    const narrow = State.fromJSON({ datasets: [{ valueRef: ref('w'), groupRef: null }], confLevel: 90 });
    const w = evaluateDerived(wide, data).stats[0].ci.mean;
    const n = evaluateDerived(narrow, data).stats[0].ci.mean;
    assertEqual(w[1] - w[0] > n[1] - n[0], true);
  });

  test('im Editor ausgeblendete Reihe fehlt, auch eine Gruppenreihe unter ihrem Namen', () => {
    const m = State.fromJSON({ datasets: [{ valueRef: ref('v'), groupRef: ref('g') }] });
    m.histogramChart = { series: [{ name: 'V — b', visible: false }] };
    assertDeepEqual(evaluateDerived(m, data).stats.map((r) => r.name), ['V — a']);
  });

  test('Einstellungen alter Stände (legacySeries) blenden nach Index aus', () => {
    const m = State.fromJSON({ datasets: [{ valueRef: ref('w'), groupRef: null }] });
    m.legacySeries = [{ visible: false }];
    assertDeepEqual(evaluateDerived(m, data).stats, []);
  });

  test('ohne Datensatz oder mit zu wenig Werten: leer; kein Zugriff auf i18n nötig', () => {
    assertDeepEqual(evaluateDerived(new State(), data).stats, []);
    const m = State.fromJSON({ datasets: [{ valueRef: ref('e'), groupRef: null }] });
    assertDeepEqual(evaluateDerived(m, wsOf({ v: [7] })).stats, []);
  });

  test('omitted names what is not drawn, the rest is computed', () => {
    const m = State.fromJSON({ datasets: [
      { valueRef: ref('v'), groupRef: null }, { valueRef: ref('x'), groupRef: null }, { valueRef: ref('v'), groupRef: ref('e') },
    ] });
    const d = evaluateDerived(m, wsOf({ ...cols, x: [1], e: [''] }));
    assertDeepEqual(d.stats.map((r) => r.name), ['V']);
    assertDeepEqual(d.omitted, ['X', 'V']);
  });
});

suite('histogram: series keys from row ids', () => {
  const keys = (out) => out.series.map((s) => s.key);
  const sheet2 = { ...sheet, a2: [4, 5, 6] };
  const read2 = { values: (r) => sheet2[r.columnId] ?? null, name: (r) => r.columnId.toUpperCase() };
  test('a row with an id keys its series with the id', () => {
    assertDeepEqual(keys(buildSeries({ datasets: [{ id: 'r1', valueRef: ref('a'), groupRef: null }], legacySeries: [] }, () => read2)), ['r1']);
  });
  test('a group split keys each level series with id|level', () => {
    const levels = { ...read2, values: (r) => (r.columnId === 'g' ? ['m', 'm', 'w', 'w', 'w'] : sheet2[r.columnId] ?? null) };
    const sheetA = { ...levels, values: (r) => (r.columnId === 'a' ? [1, 2, 3, 4, 5] : levels.values(r)) };
    assertDeepEqual(keys(buildSeries({ datasets: [{ id: 'r1', valueRef: ref('a'), groupRef: ref('g') }], legacySeries: [] }, () => sheetA)), ['r1|m', 'r1|w']);
  });
  test('the same column in two rows gives two keys', () => {
    const rows = [{ id: 'r1', valueRef: ref('a'), groupRef: null }, { id: 'r2', valueRef: ref('a'), groupRef: null }];
    assertDeepEqual(keys(buildSeries({ datasets: rows, legacySeries: [] }, () => read2)), ['r1', 'r2']);
  });
  test('a renamed level gets a new key, the other levels keep theirs', () => {
    const at = (lv) => ({ values: (r) => (r.columnId === 'g' ? lv : [1, 2, 3, 4]), name: (r) => r.columnId.toUpperCase() });
    const rows = [{ id: 'r1', valueRef: ref('a'), groupRef: ref('g') }];
    assertDeepEqual(keys(buildSeries({ datasets: rows, legacySeries: [] }, () => at(['m', 'm', 'w', 'w']))), ['r1|m', 'r1|w']);
    assertDeepEqual(keys(buildSeries({ datasets: rows, legacySeries: [] }, () => at(['m', 'm', 'x', 'x']))), ['r1|m', 'r1|x']);
  });
  test('a row without an id gives no key, also in buildGroups', () => {
    const out = buildSeries({ datasets: [{ valueRef: ref('a'), groupRef: null }], legacySeries: [] }, () => read2);
    assertEqual('key' in out.series[0], false);
    assertEqual('key' in buildGroups([{ valueRef: ref('a'), groupRef: null }], () => read2).groups[0], false);
  });
});
