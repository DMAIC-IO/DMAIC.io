/**
 * Einzelwertdiagramm: Punktgruppen aus den Datensätzen (domain/groups.js).
 */
import { suite, test, assertDeepEqual } from '../../test-utils.js';
import { buildGroups } from '../../../js/modules/individual-value-plot/domain/groups.js';

const REF = (id) => ({ instanceId: id, sheetId: 's1', columnId: id });
const row = (value, group = null, group2 = null, group3 = null) => ({ value, group, group2, group3 });

/** Leser über eine Tabelle Spalten-Id → Werte; Name „<id> col“ oder der gegebene. */
function reader(values, names = {}) {
  return {
    values: (ref) => values[ref.instanceId] ?? null,
    name: (ref) => (ref.instanceId in values ? (names[ref.instanceId] ?? `${ref.instanceId} col`) : null),
  };
}

suite('individual-value-plot: buildGroups ohne Gruppen', () => {
  const read = reader({ c1: [10, 12, 8, 15, 25], c2: [20, 22, 18, 25, 35] });

  test('eine Gruppe je Reihe', () => {
    const out = buildGroups([row(REF('c1'))], read);
    assertDeepEqual(out, { groups: [{ name: 'c1 col', values: [10, 12, 8, 15, 25] }], omitted: [] });
  });

  test('zwei Reihen → zwei Gruppen', () => {
    const out = buildGroups([row(REF('c1')), row(REF('c2'))], read);
    assertDeepEqual(out.groups.map((g) => g.name), ['c1 col', 'c2 col']);
  });

  test('nicht numerische, NaN und leere Werte fallen heraus', () => {
    const out = buildGroups([row(REF('m'))], reader({ m: [1, NaN, 2, null, 'x', 3] }));
    assertDeepEqual(out.groups[0].values, [1, 2, 3]);
  });

  test('ein einzelner Wert reicht (n = 1)', () => {
    assertDeepEqual(buildGroups([row(REF('c4'))], reader({ c4: [5] })).groups[0].values, [5]);
  });

  test('Zeilen ohne Wertespalte zählen nicht; ohne fertige Zeile keine Gruppen und kein Fehler', () => {
    assertDeepEqual(buildGroups([], read), { groups: [], omitted: [] });
    assertDeepEqual(buildGroups([row(null, REF('c1'))], read), { groups: [], omitted: [] });
    assertDeepEqual(buildGroups([row(null), row(REF('c2'))], read).groups.map((g) => g.name), ['c2 col']);
  });
});

suite('individual-value-plot: buildGroups mit Gruppen', () => {
  test('eine Gruppenspalte: eine Gruppe je Wert in der Reihenfolge des ersten Auftretens', () => {
    const out = buildGroups([row(REF('c1'), REF('g'))], reader({ c1: [10, 12, 8, 15, 25], g: ['G2', 'G1', 'G1', 'G2', 'G1'] }, { c1: 'C1' }));
    assertDeepEqual(out.groups, [{ name: 'C1 — G2', values: [10, 15] }, { name: 'C1 — G1', values: [12, 8, 25] }]);
  });

  test('Zeilen mit leerem Gruppenwert fallen heraus', () => {
    const out = buildGroups([row(REF('c1'), REF('g'))], reader({ c1: [1, 2, 3, 4], g: ['A', null, 'A', 'B'] }, { c1: 'C' }));
    assertDeepEqual(out.groups, [{ name: 'C — A', values: [1, 3] }, { name: 'C — B', values: [4] }]);
  });

  test('mehrere Gruppenspalten: Tupel mit „ | “', () => {
    const out = buildGroups([row(REF('c1'), REF('g1'), REF('g2'))], reader({
      c1: [1, 2, 3, 4], g1: ['A', 'A', 'B', 'B'], g2: ['X', 'Y', 'X', 'X'],
    }, { c1: 'C' }));
    assertDeepEqual(out.groups.map((g) => g.name), ['C — A | X', 'C — A | Y', 'C — B | X']);
  });

  test('G3 ohne G2 zählt wie eine Gruppenspalte', () => {
    const out = buildGroups([row(REF('c1'), null, null, REF('g'))], reader({ c1: [1, 2], g: ['A', 'B'] }, { c1: 'C' }));
    assertDeepEqual(out.groups.map((g) => g.name), ['C — A', 'C — B']);
  });

  test('Länge = kürzeste Spalte', () => {
    const out = buildGroups([row(REF('c1'), REF('g'))], reader({ c1: [1, 2, 3, 4, 5], g: ['A', 'A'] }, { c1: 'C' }));
    assertDeepEqual(out.groups, [{ name: 'C — A', values: [1, 2] }]);
  });
});

suite('individual-value-plot: series without values', () => {
  test('a series without numbers is left out by name and keeps its place', () => {
    const read = reader({ c1: ['x', null, NaN], c2: [1, 2] }, { c1: 'C1', c2: 'C2' });
    assertDeepEqual(buildGroups([row(REF('c1')), row(REF('c2'))], read), {
      groups: [{ name: 'C1', values: [], visible: false }, { name: 'C2', values: [1, 2] }],
      omitted: ['C1'],
    });
  });

  test('a group column without values leaves out only its series', () => {
    const read = reader({ c1: [1, 2], c2: [3], g: [null, null] });
    assertDeepEqual(buildGroups([row(REF('c1'), REF('g')), row(REF('c2'))], read), { groups: [{ name: 'c2 col', values: [3] }], omitted: ['c1 col'] });
    assertDeepEqual(buildGroups([row(REF('c1'), REF('gone'))], read), { groups: [], omitted: ['c1 col'] });
  });

  test('a deleted value column is named "?"', () => {
    assertDeepEqual(buildGroups([row(REF('gone'))], reader({})).omitted, ['?']);
  });
});
