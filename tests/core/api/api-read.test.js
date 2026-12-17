/**
 * Tests for core/api/api-read.js — the read() projection
 * ("der API-Client bekommt Umfang statt Masse, bis er gezielt nachfragt").
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { projectReadState } from '../../../js/core/api/api-read.js';

const SCHEMA = {
  title:   { type: 'string',   help: 'Titel der Sammlung', bulk: false },
  columns: { type: 'object[]', help: 'Spaltendefinitionen', bulk: false },
  rows:    { type: 'any[][]',  help: 'Datenzeilen',         bulk: true  },
};

function makeState(rowCount = 5) {
  return {
    title: 'Messreihe',
    columns: [{ name: 'A' }, { name: 'B' }, { name: 'C' }],
    rows: Array.from({ length: rowCount }, (_, i) => [i, i * 2, i * 3]),
    _cursor: 4,
  };
}

suite('api read projection', () => {
  test('without options the bulk field is replaced by a descriptor', () => {
    const out = projectReadState(makeState(5000), SCHEMA);
    assertEqual(out.title, 'Messreihe');
    assertEqual(out.rows.$bulk, true);
    assertEqual(out.rows.kind, 'table');
    assertEqual(out.rows.rowCount, 5000);
    assertDeepEqual(out.rows.columns, ['A', 'B', 'C']);
  });

  test('non-bulk fields always come through in full', () => {
    const out = projectReadState(makeState(), SCHEMA);
    assertEqual(out.columns.length, 3);
  });

  test('underscore-prefixed fields never appear', () => {
    const schemaWithPrivate = {
      ...SCHEMA,
      _cursor: { type: 'number', help: 'private', bulk: false },
    };
    const out = projectReadState(makeState(), schemaWithPrivate);
    assertEqual(Object.prototype.hasOwnProperty.call(out, '_cursor'), false);
  });

  /* ── Driftfreiheit: erklärt, aber nicht geliefert ─────────────────────
     Der Vergleich „Schlüssel von read() == erklärte Felder" ist die eine
     mechanische Zusicherung, dass eine erklärte Lesefläche nicht von der
     Momentaufnahme abdriftet. Legte die Projektion den Schlüssel unbedingt
     an, wäre dieser Vergleich per Konstruktion immer wahr — und ein aus der
     Momentaufnahme gefallenes Feld käme still als `undefined` beim API-Client
     an. */

  test('ein erklärtes Feld, das die Momentaufnahme nicht führt, FEHLT in der Projektion', () => {
    const out = projectReadState({ title: 'Messreihe' }, {
      title: { type: 'string', help: '', bulk: false },
      activeSheetId: { type: 'string', help: '', bulk: false },
    });
    assertDeepEqual(Object.keys(out), ['title']);
    assertEqual(Object.prototype.hasOwnProperty.call(out, 'activeSheetId'), false);
    assertEqual('activeSheetId' in out, false);
  });

  test('ein erklärtes Massenfeld, das die Momentaufnahme nicht führt, bekommt KEINEN Deskriptor', () => {
    const out = projectReadState({ title: 'x' }, SCHEMA);
    assertEqual(Object.prototype.hasOwnProperty.call(out, 'rows'), false);
  });

  test('ein vorhandenes null bleibt legal und kommt als null durch', () => {
    // `result`, `colRef1`, `alpha`: ein null ist der dokumentierte
    // Leerzustand und muss von „fehlt" unterscheidbar bleiben.
    const out = projectReadState({ result: null, colRef1: null }, {
      result: { type: 'object', help: '', bulk: false },
      colRef1: { type: 'object', help: '', bulk: false },
      colRef2: { type: 'object', help: '', bulk: false },
    });
    assertDeepEqual(Object.keys(out), ['result', 'colRef1']);
    assertEqual(out.result, null);
    assertEqual(out.colRef1, null);
  });

  test('ein vorhandenes undefined bleibt vorhanden — „fehlt" ist etwas anderes', () => {
    const out = projectReadState({ result: undefined }, {
      result: { type: 'object', help: '', bulk: false },
    });
    assertDeepEqual(Object.keys(out), ['result']);
    assertEqual(out.result, undefined);
  });

  test('a field absent from the schema never appears', () => {
    const out = projectReadState({ ...makeState(), secret: 1 }, SCHEMA);
    assertEqual(Object.prototype.hasOwnProperty.call(out, 'secret'), false);
  });

  test('fields: [bulk field] delivers the data in full', () => {
    const out = projectReadState(makeState(4), SCHEMA, { fields: ['rows'] });
    assertEqual(out.rows.length, 4);
    assertDeepEqual(out.rows[0], [0, 0, 0]);
  });

  test('rows narrows the requested bulk field and reports the range', () => {
    const out = projectReadState(makeState(10), SCHEMA, { fields: ['rows'], rows: { from: 2, to: 5 } });
    assertEqual(out.rows.length, 3);
    assertDeepEqual(out.rows[0], [2, 4, 6]);
    assertDeepEqual(out.rows$range, { from: 2, to: 5, rowCount: 10 });
  });

  test('a range beyond the data is clamped, not an error', () => {
    const out = projectReadState(makeState(3), SCHEMA, { fields: ['rows'], rows: { from: 1, to: 99 } });
    assertEqual(out.rows.length, 2);
    assertDeepEqual(out.rows$range, { from: 1, to: 3, rowCount: 3 });
  });

  test('rows without fields does not force bulk data out', () => {
    const out = projectReadState(makeState(10), SCHEMA, { rows: { from: 0, to: 2 } });
    assertEqual(out.rows.$bulk, true);
  });

  test('fields naming a non-bulk field is harmless', () => {
    const out = projectReadState(makeState(10), SCHEMA, { fields: ['title'] });
    assertEqual(out.title, 'Messreihe');
    assertEqual(out.rows.$bulk, true);
  });

  test('a bulk field that is not an array gets rowCount 0 and no columns', () => {
    const out = projectReadState({ rows: null }, { rows: { type: 'any[][]', help: '', bulk: true } });
    assertEqual(out.rows.rowCount, 0);
    assertDeepEqual(out.rows.columns, []);
  });

  test('without schema columns field remains empty', () => {
    const schema = { grid: { type: 'any[][]', help: '', bulk: true } };
    const out = projectReadState({ grid: [['x', 'y'], [1, 2]] }, schema);
    assertDeepEqual(out.grid.columns, []);
    assertEqual(out.grid.rowCount, 2);
  });

  test('the projection is a fresh object — mutating it does not touch the state', () => {
    const state = makeState(2);
    const out = projectReadState(state, SCHEMA, { fields: ['rows'] });
    out.rows.push([9, 9, 9]);
    assertEqual(state.rows.length, 2);
  });

  /* ── Die drei Stufen von clone() ──────────────────────────────────────
     Ein stilles `null` wäre für den API-Client von „noch nicht gerechnet"
     nicht zu unterscheiden — und genau das ist bei einem rechnenden Modul
     der dokumentierte Leerzustand. */

  const ONE = { value: { type: 'object', help: '', bulk: false } };

  test('clone Stufe 1: ein gewöhnliches Objekt kommt verlustfrei durch', () => {
    const out = projectReadState({ value: { a: 1, b: ['x'] } }, ONE);
    assertDeepEqual(out.value, { a: 1, b: ['x'] });
  });

  test('clone Stufe 2: ein Proxy scheitert an structuredClone und kommt über JSON durch', () => {
    // Genau die Form, die ein reaktives Viewmodel liefert (Alpine): reine
    // Daten hinter einem Proxy. structuredClone wirft DataCloneError.
    const proxy = new Proxy({ route: { name: 'Welch t-Test' }, p: 0.0003 }, {});
    let threw = false;
    try { structuredClone(proxy); } catch { threw = true; }
    assertTrue(threw, 'Voraussetzung: structuredClone scheitert am Proxy');
    const out = projectReadState({ value: proxy }, ONE);
    assertEqual(out.value.route.name, 'Welch t-Test');
    assertEqual(out.value.p, 0.0003);
  });

  test('clone Stufe 3: ein zyklischer Wert wird SICHTBAR unübertragbar, nicht null', () => {
    const cyclic = { name: 'x' };
    cyclic.self = cyclic;
    // structuredClone kann Zyklen; eine Funktion darin kann es nicht, und
    // JSON kann den Zyklus nicht — damit greift Stufe 3.
    const out = projectReadState({ value: { fn() {}, cyclic } }, ONE);
    assertEqual(out.value.$unserializable, true);
    assertTrue(typeof out.value.reason === 'string' && out.value.reason.length > 0);
    assertTrue(out.value !== null);
  });

  /* ── Deskriptoren gehören zum FELD, nicht zum Modul (Task 6) ──────────
     Spalten aus einem Schwesterfeld statt aus dem globalen `columns`, ein
     Massenfeld kann ein Baum sein, und `from > to` ist ein kaputter Aufruf
     statt eines leeren Ausschnitts. */

  test('zwei Massenfelder bekommen NICHT beide die globalen Spalten', () => {
    // `columnNames` las das globale `source.columns` und hängte es an jedes
    // Massenfeld. Ein Modul mit zwei Tabellen bekam zweimal dieselben
    // Spalten — eine Information, die für das zweite Feld schlicht falsch
    // ist. Die Konvention ist jetzt ein Schwesterfeld JE Feld.
    const schema = {
      rows:      { type: 'any[][]', help: '', bulk: true, bulkKind: 'table' },
      extraRows: { type: 'any[][]', help: '', bulk: true, bulkKind: 'table' },
    };
    const source = {
      rows: [[1], [2]],
      rowsColumns: [{ name: 'A' }],
      extraRows: [[3]],
      extraRowsColumns: [{ name: 'B' }, { name: 'C' }],
    };

    const out = projectReadState(source, schema, {});

    assertEqual(out.rows.columns.join(','), 'A');
    assertEqual(out.extraRows.columns.join(','), 'B,C');
  });

  test('ein einziges Massenfeld nimmt weiter das globale columns — der Worksheet-Fall', () => {
    const schema = { rows: { type: 'any[][]', help: '', bulk: true, bulkKind: 'table' } };
    const source = { rows: [[1], [2], [3]], columns: [{ name: 'Durchmesser' }, { name: 'Charge' }] };

    const out = projectReadState(source, schema, {});

    assertEqual(out.rows.$bulk, true);
    assertEqual(out.rows.kind, 'table');
    assertEqual(out.rows.rowCount, 3);
    assertEqual(out.rows.columns.join(','), 'Durchmesser,Charge');
  });

  test('zwei Massenfelder ohne Schwesterfeld bekommen eine leere Spaltenliste, nicht die falsche', () => {
    const schema = {
      rows:      { type: 'any[][]', help: '', bulk: true, bulkKind: 'table' },
      extraRows: { type: 'any[][]', help: '', bulk: true, bulkKind: 'table' },
    };
    const source = { rows: [[1]], extraRows: [[2]], columns: [{ name: 'A' }] };

    const out = projectReadState(source, schema, {});

    assertEqual(out.rows.columns.length, 0);
    assertEqual(out.extraRows.columns.length, 0);
  });

  test('ein Massenfeld der Art tree beschreibt Knotenzahl und Tiefe, nicht Zeilen', () => {
    const schema = { nodes: { type: 'object[]', help: '', bulk: true, bulkKind: 'tree' } };
    const source = { nodes: [
      { id: 1, children: [{ id: 2, children: [{ id: 3, children: [] }] }] },
      { id: 4, children: [] },
    ] };

    const out = projectReadState(source, schema, {});

    assertEqual(out.nodes.$bulk, true);
    assertEqual(out.nodes.kind, 'tree');
    assertEqual(out.nodes.nodeCount, 4);
    assertEqual(out.nodes.depth, 3);
    assertEqual(out.nodes.rowCount, undefined, 'ein Baum hat keine Zeilen');
    assertEqual(out.nodes.columns, undefined, 'ein Baum hat keine Spalten');
  });

  test('ein angefordertes tree-Massenfeld kommt vollständig, wie ein table-Feld', () => {
    const schema = { nodes: { type: 'object[]', help: '', bulk: true, bulkKind: 'tree' } };
    const source = { nodes: [{ id: 1, children: [] }] };

    const out = projectReadState(source, schema, { fields: ['nodes'] });

    assertEqual(Array.isArray(out.nodes), true);
    assertEqual(out.nodes.length, 1);
  });

  test('ein tree-Massenfeld zählt auch eine Form ohne children — gröber, aber wahr', () => {
    const schema = { nodes: { type: 'object[]', help: '', bulk: true, bulkKind: 'tree' } };
    const out = projectReadState({ nodes: [{ id: 1 }, { id: 2 }] }, schema, {});
    assertEqual(out.nodes.nodeCount, 2);
    assertEqual(out.nodes.depth, 1);
  });

  /* ── Eine unbekannte Art darf die Spalten nicht wieder verfälschen ────
     Zwei Prädikate partitionierten unterschiedlich: `soleTable` zählte nur
     `(bulkKind ?? 'table') === 'table'`, der Deskriptorblock behandelte
     alles, was nicht `'tree'` ist, als Tabelle. Ein Feld unbekannter Art war
     damit eine Tabelle, die nicht mitzählt — und beide Massenfelder bekamen
     wieder das globale `columns`. */

  test('ein Massenfeld unbekannter Art zählt als Tabelle und verdirbt die Spalten nicht', () => {
    const schema = {
      rows:  { type: 'any[][]', help: '', bulk: true, bulkKind: 'table' },
      weird: { type: 'any[]',   help: '', bulk: true, bulkKind: 'graph' },
    };
    const source = { rows: [[1], [2]], weird: [[3]], columns: [{ name: 'A' }] };

    const out = projectReadState(source, schema, {});

    // Rückfall auf `table` — aber mit korrekter Zählung: zwei tabellarische
    // Massenfelder, also kein globales `columns` für eines von beiden.
    assertEqual(out.weird.kind, 'table');
    assertEqual(out.rows.columns.length, 0);
    assertEqual(out.weird.columns.length, 0);
  });

  test('ein einzelnes Massenfeld unbekannter Art ist der einzige Tabellenfall und nimmt columns', () => {
    const schema = { weird: { type: 'any[]', help: '', bulk: true, bulkKind: 'graph' } };
    const out = projectReadState({ weird: [[1]], columns: [{ name: 'A' }] }, schema, {});

    assertEqual(out.weird.kind, 'table');
    assertEqual(out.weird.columns.join(','), 'A');
  });

  test('ein Zyklus im Baum wird gezählt, nicht endlos verfolgt', () => {
    // Zuvor: `RangeError: Maximum call stack size exceeded` — ein Wurf aus
    // einer Funktion, deren JSDoc zusagt, dass sie nicht wirft. Ein
    // reaktiver Modulzustand mit Zyklus ist nicht abwegig; genau dafür hat
    // `clone` seine dritte Stufe.
    const schema = { nodes: { type: 'object[]', help: '', bulk: true, bulkKind: 'tree' } };
    const self = { id: 1 };
    self.children = [self];

    const out = projectReadState({ nodes: [self] }, schema, {});

    assertEqual(out.nodes.nodeCount, 1);
    assertEqual(out.nodes.depth, 1);
  });

  test('ein geteilter Knoten wird einmal gezählt, nicht einmal je Elternteil', () => {
    const schema = { nodes: { type: 'object[]', help: '', bulk: true, bulkKind: 'tree' } };
    const shared = { id: 'shared', children: [] };
    const source = { nodes: [{ id: 'a', children: [shared] }, { id: 'b', children: [shared] }] };

    const out = projectReadState(source, schema, {});

    assertEqual(out.nodes.nodeCount, 3, 'drei verschiedene Knoten, nicht vier Besuche');
    assertEqual(out.nodes.depth, 2);
  });

  test('from größer als to ist ein Fehler, kein leeres Array', () => {
    // Bisher: `rows.slice(5, 2)` ist `[]`, und `$range` meldete
    // `{ from: 5, to: 2, rowCount: 3 }` — ein Umfang, den es nicht gibt.
    // Ein API-Client sah „keine Zeilen" und hielt das für eine Aussage über die
    // Daten statt über seinen Aufruf.
    const schema = { rows: { type: 'any[][]', help: '', bulk: true, bulkKind: 'table' } };
    const source = { rows: [[1], [2], [3]] };

    const out = projectReadState(source, schema, { fields: ['rows'], rows: { from: 5, to: 2 } });

    // Der Marker trägt nur die Meldung und KEINEN Fehlercode: der einzige
    // Konsument (`readSchemaModel`) prüft die Wahrheitswertigkeit und wirft
    // `$message`; beim API-Client kommt der Code der Fläche an (`call_failed`),
    // nie dieser hier. Ein Code an dieser Stelle war toter Inhalt — und
    // `wrong_type` für eine verdrehte Bereichsgrenze zudem schief.
    assertTrue(typeof out.$invalidCall === 'string', JSON.stringify(out));
    assertEqual(out.$invalidCall, 'rows.from (5) is greater than rows.to (2)');
    assertEqual('rows' in out, false, 'ein kaputter Aufruf liefert KEINE Daten daneben');
  });

  test('from gleich to ist kein Fehler, sondern ein leerer Ausschnitt', () => {
    const schema = { rows: { type: 'any[][]', help: '', bulk: true, bulkKind: 'table' } };
    const out = projectReadState({ rows: [[1], [2]] }, schema, { fields: ['rows'], rows: { from: 1, to: 1 } });
    assertEqual(out.rows.length, 0);
    assertEqual(out.rows$range.from, 1);
    assertEqual(out.rows$range.to, 1);
  });

  /* ── Ein halber Bereich ist auch ein kaputter Aufruf (Fix-Runde 1) ─────
     Die erste Fassung verlangte für die Abweisung, dass BEIDE Grenzen finit
     sind — `Number(undefined)` ist `NaN`, also fiel `{ from: 100 }` durch die
     Prüfung, `clampIndex` machte aus dem fehlenden `to` eine `0`, und heraus
     kam genau das, was dieser Weg abschaffen soll: ein leeres Array mit
     `$range: { from: 3, to: 0 }` — ein Umfang, den es nicht gibt. */

  test('ein Bereich ohne to wird abgewiesen, statt still nichts zu liefern', () => {
    const schema = { rows: { type: 'any[][]', help: '', bulk: true, bulkKind: 'table' } };
    const out = projectReadState({ rows: [[1], [2], [3]] }, schema, { fields: ['rows'], rows: { from: 100 } });

    assertTrue(typeof out.$invalidCall === 'string', JSON.stringify(out));
    assertTrue(/rows\.to/.test(out.$invalidCall), out.$invalidCall);
    assertEqual('rows$range' in out, false);
  });

  test('auch ein kleines from ohne to wird abgewiesen — der Rand hängt nicht an der Größe', () => {
    const schema = { rows: { type: 'any[][]', help: '', bulk: true, bulkKind: 'table' } };
    const out = projectReadState({ rows: [[1], [2], [3]] }, schema, { fields: ['rows'], rows: { from: 1 } });
    assertTrue(typeof out.$invalidCall === 'string', JSON.stringify(out));
  });

  test('ein Bereich aus zwei NaN wird abgewiesen', () => {
    const schema = { rows: { type: 'any[][]', help: '', bulk: true, bulkKind: 'table' } };
    const out = projectReadState({ rows: [[1], [2], [3]] }, schema, { fields: ['rows'], rows: { from: NaN, to: NaN } });
    assertTrue(typeof out.$invalidCall === 'string', JSON.stringify(out));
  });

  test('from null bleibt gültig — Number(null) ist 0 und der Ausschnitt ist richtig', () => {
    // Die Abweisung darf nicht zu viel treffen: `{ from: null, to: 2 }` ist
    // ein wohlbestimmter Bereich [0, 2).
    const schema = { rows: { type: 'any[][]', help: '', bulk: true, bulkKind: 'table' } };
    const out = projectReadState({ rows: [[1], [2], [3]] }, schema, { fields: ['rows'], rows: { from: null, to: 2 } });

    assertEqual(out.$invalidCall, undefined);
    assertEqual(out.rows.length, 2);
    assertDeepEqual(out.rows$range, { from: 0, to: 2, rowCount: 3 });
  });

  test('to null bleibt abgewiesen, und die Meldung nennt die gelesene 0', () => {
    const schema = { rows: { type: 'any[][]', help: '', bulk: true, bulkKind: 'table' } };
    const out = projectReadState({ rows: [[1], [2], [3]] }, schema, { fields: ['rows'], rows: { from: 5, to: null } });

    assertEqual(out.$invalidCall, 'rows.from (5) is greater than rows.to (null, read as 0)');
  });

  test('ein nicht übertragbarer Wert bekommt einen sichtbaren Marker, kein stilles null', () => {
    // Ergänzt `clone Stufe 3` oben um die Gegenprobe im SELBEN Lauf: ein
    // Zyklus allein übersteht Stufe 1, erst die Funktion daneben schiebt den
    // Wert auf Stufe 3 durch. Ohne das Paar wäre nicht gezeigt, dass der
    // Marker den schuldigen Wert trifft und nicht jeden Zyklus.
    const cyclic = { name: 'a' };
    cyclic.self = cyclic;                 // structuredClone kann das, JSON nicht
    const withFn = { f() {} };            // structuredClone kann das NICHT
    withFn.self = withFn;                 // ... und JSON auch nicht

    const schema = {
      a: { type: 'object', help: '', bulk: false },
      b: { type: 'object', help: '', bulk: false },
    };
    const out = projectReadState({ a: cyclic, b: withFn }, schema, {});

    // `a` übersteht Stufe 1 (structuredClone kann Zyklen).
    assertEqual(out.a.name, 'a');
    // `b` scheitert an Stufe 1 (Funktion) UND an Stufe 2 (Zyklus) → Marker.
    assertEqual(out.b.$unserializable, true);
    assertEqual(typeof out.b.reason, 'string');
  });
});

suite('api read projection — omit marks', () => {
  const url = 'data:image/jpeg;base64,AAAA';

  test('a key path inside an object field is replaced by size, the rest stays', () => {
    const schema = { images: { type: 'object', help: '', bulk: false, omit: ['inScope[].dataUrl', 'outScope[].dataUrl'] } };
    const source = { images: { inScope: [{ id: 1, dataUrl: url, caption: 'Ofen' }], outScope: [] } };

    const out = projectReadState(source, schema, {});

    assertDeepEqual(out.images.inScope[0], { id: 1, dataUrl: { $omitted: true, bytes: JSON.stringify(url).length }, caption: 'Ofen' });
    assertDeepEqual(out.images.outScope, []);
    assertEqual(source.images.inScope[0].dataUrl, url, 'the source is never touched');
  });

  test('null stays null, so "no image" differs from "image omitted"', () => {
    const schema = { cells: { type: 'array', help: '', bulk: true, bulkKind: 'table', omit: ['[][].image'] } };
    const source = { cells: [[{ text: 'a', image: null }, { text: 'b', image: url }]] };

    const out = projectReadState(source, schema, { fields: ['cells'] });

    assertEqual(out.cells[0][0].image, null);
    assertDeepEqual(out.cells[0][1].image, { $omitted: true, bytes: JSON.stringify(url).length });
    assertEqual(out.cells[0][1].text, 'b');
  });

  test('an unrequested bulk field stays a descriptor, nothing to omit', () => {
    const schema = { snapshots: { type: 'object[]', help: '', bulk: true, omit: ['[].data'] } };
    const out = projectReadState({ snapshots: [{ id: 1, data: { rows: [] } }] }, schema, {});
    assertEqual(out.snapshots.$bulk, true);
    assertEqual(out.snapshots.rowCount, 1);
  });

  test('omission applies after the range cut', () => {
    const schema = { snapshots: { type: 'object[]', help: '', bulk: true, omit: ['[].data'] } };
    const source = { snapshots: [{ id: 1, data: { rows: [1] } }, { id: 2, data: { rows: [2] } }] };

    const out = projectReadState(source, schema, { fields: ['snapshots'], rows: { from: 1, to: 2 } });

    assertEqual(out.snapshots.length, 1);
    assertEqual(out.snapshots[0].id, 2);
    assertDeepEqual(out.snapshots[0].data, { $omitted: true, bytes: JSON.stringify({ rows: [2] }).length });
    assertDeepEqual(out.snapshots$range, { from: 1, to: 2, rowCount: 2 });
  });

  test('a path that does not fit the data leaves the value whole', () => {
    const schema = { images: { type: 'object', help: '', bulk: false, omit: ['inScope.dataUrl'] } };
    const source = { images: { inScope: [{ dataUrl: url }] } };
    const out = projectReadState(source, schema, {});
    assertEqual(out.images.inScope[0].dataUrl, url);
  });

  test('an invalid path is ignored at runtime (the build reports it)', () => {
    const schema = { cells: { type: 'array', help: '', bulk: false, omit: ['a..b', '{', 'x.', '.'] } };
    const out = projectReadState({ cells: [{ x: [1] }] }, schema, {});
    assertDeepEqual(out.cells, [{ x: [1] }]);
  });

  test('a field without omit comes through unchanged', () => {
    const schema = { images: { type: 'object', help: '', bulk: false } };
    const out = projectReadState({ images: { inScope: [{ dataUrl: url }] } }, schema, {});
    assertEqual(out.images.inScope[0].dataUrl, url);
  });
});

suite('api read projection — flat tree', () => {
  const schema = { rows: { type: 'object[]', help: '', bulk: true, bulkKind: 'tree' } };

  test('a flat list with parentId gets its depth from the parent chain', () => {
    const rows = [
      { id: 1, parentId: null },
      { id: 2, parentId: 1 },
      { id: 3, parentId: 2 },
      { id: 4, parentId: null },
    ];
    const out = projectReadState({ rows }, schema, {});
    assertEqual(out.rows.nodeCount, 4);
    assertEqual(out.rows.depth, 3);
  });

  test('a parent cycle in a flat list ends, it does not loop', () => {
    const rows = [{ id: 1, parentId: 2 }, { id: 2, parentId: 1 }];
    const out = projectReadState({ rows }, schema, {});
    assertEqual(out.rows.nodeCount, 2);
    assertEqual(out.rows.depth, 2);
  });

  test('an unknown parent counts as a root', () => {
    const out = projectReadState({ rows: [{ id: 1, parentId: 99 }] }, schema, {});
    assertEqual(out.rows.depth, 1);
  });
});

suite('api read projection — omit path grammar', () => {
  const url = 'data:image/png;base64,AAAA';
  const size = JSON.stringify(url).length;
  const run = (omit, value) => projectReadState({ f: value }, { f: { type: 'object', help: '', bulk: false, omit } }, {}).f;

  test('the empty path omits the whole field', () => {
    assertDeepEqual(run([''], url), { $omitted: true, bytes: size });
    assertEqual(run([''], null), null);
  });
  test('{} reaches every entry of a map, .key a fixed key', () => {
    assertDeepEqual(run(['{}'], { a: url, b: null }), { a: { $omitted: true, bytes: size }, b: null });
    assertDeepEqual(run(['.a{}'], { a: { x: url } }), { a: { x: { $omitted: true, bytes: size } } });
    assertDeepEqual(run(['.a'], { a: url, b: url }), { a: { $omitted: true, bytes: size }, b: url });
  });
  test('[] at the end omits each element', () => {
    assertDeepEqual(run(['[]'], [url]), [{ $omitted: true, bytes: size }]);
  });
  test('[]{} nests, a broken path hits nothing', () => {
    assertDeepEqual(run(['[]{}'], [{ a: url }]), [{ a: { $omitted: true, bytes: size } }]);
    assertDeepEqual(run(['{'], { a: url }), { a: url });
  });
});
