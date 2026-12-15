/**
 * Tests for core/model.js — Kommandos, execute, Beobachter, setFields, replaceFields.
 */
import { suite, test, assertEqual, assertDeepEqual, assertThrows, assertTrue } from '../test-utils.js';
import { TableData } from '../../js/core/table-data.js';
import {
  defineModel, command, text, number, oneOf, index, boolean, record, list,
  runCommand, setCommandObserver, setFields, replaceFields,
  recordInverse, setHistoryMode, collectInverses, table, markTableChanged,
  reservedCommandParams, RESERVED_COMMAND_PARAMS,
} from '../../js/core/model.js';

const COL_KEYS = ['suppliers', 'inputs', 'process'];

const Board = defineModel({
  fields: {
    title: text(),
    columns: record(COL_KEYS, list(text())),
    selected: index('columns.process', { existing: true, nullable: true, default: null }),
  },
  view: { mode: oneOf(['month', 'week']) },
  commands: {
    moveItem: command({
      params: {
        sourceCol: oneOf(COL_KEYS),
        sourceIdx: index('columns[sourceCol]', { existing: true }),
        targetCol: oneOf(COL_KEYS),
        dropIdx: index('columns[targetCol]'),
      },
      returns: boolean(),
      run({ sourceCol, sourceIdx, targetCol, dropIdx }) {
        const [moved] = this.columns[sourceCol].splice(sourceIdx, 1);
        const idx = sourceCol === targetCol && dropIdx > sourceIdx ? dropIdx - 1 : dropIdx;
        this.columns[targetCol].splice(idx, 0, moved);
        return true;
      },
    }),
    clear: command({ run() { this.title = ''; } }),
  },
});

function filled() {
  return Board.fromJSON({ columns: { suppliers: ['a', 'b'], inputs: [], process: ['x'] } });
}

suite('Kommandos — Prüfung und Ausführung', () => {
  test('gültiges Kommando läuft und liefert das Ergebnis', () => {
    const m = filled();
    assertEqual(m.moveItem({ sourceCol: 'suppliers', sourceIdx: 0, targetCol: 'process', dropIdx: 1 }), true);
    assertDeepEqual(m.columns.process, ['x', 'a']);
  });

  test('Pfadgrenze liest den bereits geprüften Parameter', () => {
    const m = filled();
    assertThrows(() => m.moveItem({ sourceCol: 'inputs', sourceIdx: 0, targetCol: 'process', dropIdx: 0 }),
      /^invalid sourceIdx 0; allowed: none, the collection is empty$/);
    assertThrows(() => m.moveItem({ sourceCol: 'suppliers', sourceIdx: 0, targetCol: 'process', dropIdx: 5 }),
      /^invalid dropIdx 5; allowed: 0\.\.1$/);
  });

  test('fehlender Parameter: requireArity-Form', () => {
    assertThrows(() => filled().moveItem({ sourceCol: 'suppliers', sourceIdx: 0, targetCol: 'process' }),
      /^missing argument "dropIdx" of moveItem; expected: sourceCol, sourceIdx, targetCol, dropIdx$/);
  });

  test('unbekannter Parameter', () => {
    assertThrows(() => filled().moveItem({ sourceCol: 'suppliers', sourceIdx: 0, targetCol: 'process', dropIdx: 0, x: 1 }),
      /^unknown moveItem param "x"; available: sourceCol, sourceIdx, targetCol, dropIdx$/);
  });

  test('kein Objekt', () => {
    assertThrows(() => filled().moveItem('suppliers'), /^invalid moveItem "suppliers"; allowed: an object with sourceCol/);
  });

  test('Kommando ohne Parameter darf ohne Argument laufen', () => {
    const m = Board.fromJSON({ title: 'T' });
    m.clear();
    assertEqual(m.title, '');
  });

  test('abgelehntes Kommando ändert nichts', () => {
    const m = filled();
    const before = JSON.stringify(m.toJSON());
    try { m.moveItem({ sourceCol: 'suppliers', sourceIdx: 9, targetCol: 'process', dropIdx: 0 }); } catch { /* erwartet */ }
    assertEqual(JSON.stringify(m.toJSON()), before);
  });

  test('execute verteilt nach type', () => {
    const m = filled();
    assertEqual(m.execute({ type: 'moveItem', sourceCol: 'suppliers', sourceIdx: 1, targetCol: 'inputs', dropIdx: 0 }), true);
    assertDeepEqual(m.columns.inputs, ['b']);
    assertThrows(() => m.execute({ type: 'nope' }), /^unknown command "nope"; available: moveItem, clear$/);
  });

  test('Kommandoname darf kein Feld sein', () => {
    assertThrows(() => defineModel({ fields: { a: text() }, commands: { a: command({ run() {} }) } }), /a/);
  });
});

suite('Kommandos — synchron', () => {
  test('run liefert ein Promise → wirft, Beobachter bleibt still', () => {
    const M = defineModel({ name: 'A', version: '1.0', fields: {}, commands: { go: command({ params: {}, run() { return Promise.resolve(1); } }) } });
    const m = new M();
    let calls = 0;
    setCommandObserver(m, () => { calls += 1; });
    assertThrows(() => m.go({}), /^command go: run must be synchronous — use asyncTask$/);
    assertEqual(calls, 0);
  });
});

suite('Commands — reads: true receives the reader of foreign instances', () => {
  const seen = [];
  const M = defineModel({ name: 'R', version: '1.0', fields: {}, commands: {
    look: command({ params: {}, reads: true, run(_args, src) { seen.push(src); } }),
    plain: command({ params: {}, run(...all) { seen.push(all.length); } }),
  } });

  test('a reads command gets the reader passed to the method, null without one', () => {
    seen.length = 0;
    const m = new M();
    const src = { read: () => ({}), list: () => [] };
    m.look({}, src);
    m.look({});
    assertTrue(seen[0] === src);
    assertEqual(seen[1], null);
  });

  test('a command without the flag never gets it', () => {
    seen.length = 0;
    new M().plain({}, { read: () => ({}), list: () => [] });
    assertEqual(seen[0], 1, 'run got only its arguments');
  });

  test('reads must be a boolean', () => {
    assertThrows(() => command({ params: {}, reads: 'yes', run() {} }), /reads must be a boolean/);
  });
});

suite('Kommandos — Beobachter', () => {
  test('meldet Name, geprüfte Argumente und Ergebnis', () => {
    const m = filled();
    const seen = [];
    setCommandObserver(m, (cmd, args, result) => seen.push({ cmd, args, result }));
    m.moveItem({ sourceCol: 'suppliers', sourceIdx: 0, targetCol: 'process', dropIdx: 0 });
    assertDeepEqual(seen, [{ cmd: 'moveItem',
      args: { sourceCol: 'suppliers', sourceIdx: 0, targetCol: 'process', dropIdx: 0 }, result: true }]);
  });

  test('Beobachter ist nicht aufzählbar und nicht in toJSON', () => {
    const m = filled();
    setCommandObserver(m, () => {});
    assertDeepEqual(Object.keys(m), ['_v']);
    assertTrue(!('_obs' in m.toJSON()));
  });

  test('abgelehntes Kommando meldet nichts', () => {
    const m = filled();
    let calls = 0;
    setCommandObserver(m, () => { calls += 1; });
    try { m.moveItem({}); } catch { /* erwartet */ }
    assertEqual(calls, 0);
  });

  test('runCommand mit fremdem this (Viewmodel-Kommando), Wurzel = Model', () => {
    const m = filled();
    const seen = [];
    setCommandObserver(m, (cmd) => seen.push(cmd));
    const vm = { model: m, prefix: '>' };
    const def = command({
      params: { idx: index('columns.suppliers', { existing: true }) },
      returns: text(),
      run({ idx }) { return this.prefix + this.model.columns.suppliers[idx]; },
    });
    assertEqual(runCommand('label', def, vm, m, { idx: 1 }), '>b');
    assertDeepEqual(seen, ['label']);
  });
});

suite('setFields / replaceFields', () => {
  test('setzt mehrere Felder, gibt normalisierte Werte zurück', () => {
    const m = filled();
    const out = setFields(m, { title: 'Neu', selected: 0 });
    assertDeepEqual(out, { title: 'Neu', selected: 0 });
    assertEqual(m.title, 'Neu');
  });

  test('prüft alles, bevor etwas geschrieben wird', () => {
    const m = filled();
    assertThrows(() => setFields(m, { title: 'Neu', selected: 7 }), /^invalid selected 7; allowed: 0\.\.0$/);
    assertEqual(m.title, '', 'nichts geschrieben');
  });

  test('Grenze sieht den neuen Wert eines früher erklärten Feldes', () => {
    const m = filled();
    setFields(m, { columns: { suppliers: [], inputs: [], process: ['p', 'q'] }, selected: 1 });
    assertEqual(m.selected, 1);
  });

  test('Ansichtsfeld und unbekannter Name sind nicht setzbar', () => {
    const m = filled();
    assertThrows(() => setFields(m, { mode: 'week' }), /^unknown field "mode"; available: title, columns, selected$/);
    assertThrows(() => setFields(m, 'x'), /^invalid values "x"; allowed: an object with any of title, columns, selected$/);
  });

  test('replaceFields übernimmt Inhalt und Ansicht, Beobachter bleibt', () => {
    const live = filled();
    let calls = 0;
    setCommandObserver(live, () => { calls += 1; });
    replaceFields(live, Board.fromJSON({ title: 'R', mode: 'week', columns: { suppliers: ['z'], inputs: [], process: [] } }));
    assertEqual(live.title, 'R');
    assertEqual(live.mode, 'week');
    live.moveItem({ sourceCol: 'suppliers', sourceIdx: 0, targetCol: 'inputs', dropIdx: 0 });
    assertEqual(calls, 1);
  });
});

const Cells = defineModel({
  fields: { vals: list(text()), grid: table() },
  view: { mode: oneOf(['month', 'week']) },
  commands: {
    set: command({
      params: { i: index('vals', { existing: true }), v: text() },
      returns: text(),
      run({ i, v }) {
        const old = this.vals[i];
        recordInverse(this, { type: 'set', i, v: old });
        const next = [...this.vals];
        next[i] = v;
        this.vals = next;
        return old;
      },
    }),
    setTwo: command({
      params: { v: text() },
      run({ v }) { this.set({ i: 0, v }); this.set({ i: 1, v }); },
    }),
    recordThenThrow: command({ run() { recordInverse(this, { type: 'set', i: 0, v: 'a' }); throw new Error('boom'); } }),
    sneak: command({ run() { this.vals = ['x', 'x']; } }),
    sneakTable: command({ run() { markTableChanged(this, this.grid); } }),
    look: command({ params: { mode: oneOf(['month', 'week']) }, run({ mode }) { this.mode = mode; } }),
  },
});

const cells = () => Cells.fromJSON({ vals: ['a', 'b'] });

suite('Kommandos — Umkehrung (recordInverse)', () => {
  test('Rückgabewert bleibt, der Beobachter bekommt die Umkehrungen', () => {
    const m = cells();
    const seen = [];
    setCommandObserver(m, (cmd, args, result, inverses) => seen.push({ cmd, result, inverses }));
    assertEqual(m.set({ i: 1, v: 'z' }), 'b');
    assertDeepEqual(seen, [{ cmd: 'set', result: 'b', inverses: [{ type: 'set', i: 1, v: 'b' }] }]);
  });

  test('geschachtelte Kommandos sammeln in einen Sammler', () => {
    const m = cells();
    const top = [];
    setCommandObserver(m, (cmd, args, result, inverses) => { if (inverses) top.push({ cmd, inverses }); });
    m.setTwo({ v: 'q' });
    assertDeepEqual(top, [{ cmd: 'setTwo', inverses: [{ type: 'set', i: 0, v: 'a' }, { type: 'set', i: 1, v: 'b' }] }]);
  });

  test('recordInverse außerhalb eines Kommandos wirft', () => {
    assertThrows(() => recordInverse(cells(), { type: 'set', i: 0, v: 'a' }), /recordInverse outside a command/);
  });

  test('collectInverses öffnet den Sammler für mehrere Kommandos', () => {
    const m = cells();
    const seen = [];
    setCommandObserver(m, (cmd, args, result, inverses) => seen.push(inverses));
    const got = collectInverses(m, () => { m.set({ i: 0, v: 'x' }); m.set({ i: 1, v: 'y' }); });
    assertDeepEqual(got, [{ type: 'set', i: 0, v: 'a' }, { type: 'set', i: 1, v: 'b' }]);
    assertDeepEqual(seen, [null, null], 'Kommandos im offenen Sammler gelten als geschachtelt');
  });

  test('ein Kommando, das recordInverse ruft und dann wirft, hinterlässt keine Umkehrung im Sammler', () => {
    const m = cells();
    const got = [];
    assertThrows(() => collectInverses(m, () => { m.set({ i: 0, v: 'x' }); m.recordThenThrow({}); }, got), /boom/);
    assertDeepEqual(got, [{ type: 'set', i: 0, v: 'a' }], 'nur die Umkehrung des gelungenen Kommandos');
  });

  test('Modus inverse: Inhalt ohne Umkehrung wirft', () => {
    const m = cells();
    setHistoryMode(m, 'inverse');
    assertThrows(() => m.sneak({}), /^command sneak changed content without recordInverse$/);
    assertThrows(() => m.sneakTable({}), /^command sneakTable changed content without recordInverse$/);
  });

  test('Modus inverse: ein Kommando mit historyStep schreibt Inhalt über einen eigenen Sammler, ohne Ablehnung', () => {
    const m = cells();
    setHistoryMode(m, 'inverse');
    const seen = [];
    setCommandObserver(m, (cmd, args, result, inverses) => seen.push({ cmd, inverses }));
    // Wie Rückgängig: die Umkehr-Kommandos laufen mit eigenem Sammler, der äußere bleibt leer.
    const step = command({
      params: {},
      historyStep: true,
      run() { collectInverses(m, () => { m.set({ i: 0, v: 'u' }); }); return true; },
    });
    assertEqual(runCommand('undo', step, m, m, {}), true);
    assertEqual(m.vals[0], 'u');
    assertDeepEqual(seen.map((s) => s.cmd), ['set', 'undo']);
    assertDeepEqual(seen[1].inverses, [], 'der Beobachter bekommt eine leere Liste: kein neuer Schritt');
  });

  test('command(): historyStep nur als Wahrheitswert, ohne Flag nicht gesetzt', () => {
    assertEqual(command({ historyStep: true, run() {} }).historyStep, true);
    assertEqual(command({ run() {} }).historyStep, undefined);
    assertThrows(() => command({ historyStep: 'ja', run() {} }), /historyStep must be a boolean/);
  });

  test('Modus inverse: ohne historyStep bleibt die Ablehnung, auch bei leerem eigenem Sammler', () => {
    const m = cells();
    setHistoryMode(m, 'inverse');
    const step = command({ params: {}, run() { collectInverses(m, () => { m.set({ i: 0, v: 'u' }); }); } });
    assertThrows(() => runCommand('undo', step, m, m, {}), /^command undo changed content without recordInverse$/);
  });

  test('Modus inverse: nur Ansichtsfelder wirft nicht', () => {
    const m = cells();
    setHistoryMode(m, 'inverse');
    m.look({ mode: 'week' });
    assertEqual(m.mode, 'week');
    m.set({ i: 0, v: 'n' });
    assertEqual(m.vals[0], 'n');
  });

  test('Modus inverse: direkter Schreibzugriff auf ein Inhaltsfeld außerhalb eines Kommandos wirft', () => {
    const m = cells();
    setHistoryMode(m, 'inverse');
    assertThrows(() => { m.vals = ['q', 'q']; }, /vals.*command/);
    m.mode = 'week';
    assertEqual(m.mode, 'week');
  });

  test('ohne Modus: Inhalt ohne Umkehrung bleibt erlaubt, Zähler und Sammler sind nicht aufzählbar', () => {
    const m = cells();
    m.sneak({});
    assertDeepEqual(m.vals, ['x', 'x']);
    assertDeepEqual(Object.keys(m), ['_v']);
    assertTrue(!('$contentWrites' in m.toJSON()));
  });
});

let onLoadRuns = 0;
const Guarded = defineModel({
  fields: { grid: table() },
  view: { mode: oneOf(['a', 'b']) },
  commands: {
    put: command({
      params: { r: number({ integer: true, min: 0 }), v: number() },
      run({ r, v }) {
        const col = this.grid.columns[0];
        recordInverse(this, { type: 'put', r, v: col[r] });
        col[r] = v;
        this.mode = 'b';
        markTableChanged(this, this.grid);
      },
    }),
  },
  invariants: {
    nonNegative: { fields: ['grid'], test(m) { return m.grid.columns.every(c => c.every(v => v === null || v >= 0)); } },
    loadOnly: { fields: ['grid'], onLoad: true, test(m) { onLoadRuns++; return m.grid.columns.every(c => c.every(v => v !== 99)); } },
  },
});
const guarded = () => {
  const m = Guarded.fromJSON({ grid: { rowCount: 2, columns: [[1, 2]] } });
  setHistoryMode(m, 'inverse');
  return m;
};

suite('Invarianten im Modus inverse (R9)', () => {
  test('ein Kommando kopiert und serialisiert die Tabelle nicht', () => {
    const m = guarded();
    let copies = 0;
    let jsons = 0;
    Object.defineProperty(m.grid.columns, 'map', { value(...a) { copies++; return Array.prototype.map.apply(this, a); }, configurable: true });
    const toJSON = TableData.prototype.toJSON;
    TableData.prototype.toJSON = function spy() { jsons++; return toJSON.call(this); };
    try {
      m.put({ r: 0, v: 5 });
    } finally {
      TableData.prototype.toJSON = toJSON;
    }
    assertEqual(m.grid.columns[0][0], 5);
    assertEqual(copies, 0, 'copyValue');
    assertEqual(jsons, 0, 'toJSON');
  });

  test('Verstoß: Umkehrungen laufen rückwärts, Ansicht steht wie vorher, dann Wurf', () => {
    const m = guarded();
    const seen = [];
    setCommandObserver(m, (cmd, args, result, inverses) => seen.push({ cmd, inverses }));
    assertThrows(() => m.put({ r: 1, v: -1 }), /grid/);
    assertDeepEqual(m.grid.columns[0], [1, 2]);
    assertEqual(m.mode, 'a');
    assertDeepEqual(seen, [], 'weder das Kommando noch die Rückrollung wird gemeldet');
    const got = collectInverses(m, () => m.put({ r: 0, v: 7 }));
    assertDeepEqual(got, [{ type: 'put', r: 0, v: 1 }], 'der Sammler enthält nichts aus der Rückrollung');
  });

  test('geschachtelt im offenen Sammler: Verstoß rollt nur diesen Aufruf zurück', () => {
    const m = guarded();
    const got = [];
    assertThrows(() => collectInverses(m, () => { m.put({ r: 0, v: 3 }); m.put({ r: 1, v: -5 }); }, got), /grid/);
    assertDeepEqual(m.grid.columns[0], [3, 2]);
    assertDeepEqual(got, [{ type: 'put', r: 0, v: 1 }]);
  });

  test('onLoad-Invariante läuft beim Laden, nicht je Kommando oder Setzen', () => {
    onLoadRuns = 0;
    assertThrows(() => Guarded.fromJSON({ grid: { rowCount: 1, columns: [[99]] } }), /grid/);
    assertTrue(onLoadRuns > 0);
    const m = guarded();
    onLoadRuns = 0;
    m.put({ r: 0, v: 99 });
    assertEqual(onLoadRuns, 0);
    const plain = Guarded.fromJSON({ grid: { rowCount: 1, columns: [[1]] } });
    onLoadRuns = 0;
    plain.put({ r: 0, v: 99 });
    plain.grid = { rowCount: 1, columns: [[99]] };
    assertEqual(onLoadRuns, 0, 'auch im Abzugsmodus und beim Setzen nicht');
  });

  test('Abzugsmodus bleibt: Verstoß stellt den Stand wieder her', () => {
    const m = Guarded.fromJSON({ grid: { rowCount: 2, columns: [[1, 2]] } });
    assertThrows(() => m.put({ r: 1, v: -1 }), /grid/);
    assertDeepEqual(m.grid.columns[0], [1, 2]);
  });
});

suite('reservedCommandParams — names taken by the execute envelope', () => {
  test('type is reserved: execute({ type, ...params }) consumes it as the command name', () => {
    assertDeepEqual([...RESERVED_COMMAND_PARAMS], ['type']);
  });

  test('lists every command parameter with a reserved name, in declaration order', () => {
    const Kinds = defineModel({
      fields: { kind: text({ default: 'a' }), n: number({ default: 0 }) },
      commands: {
        inc: command({ params: { by: number() }, run({ by }) { this.n += by; } }),
        setKind: command({ params: { id: text(), type: text() }, run({ type }) { this.kind = type; } }),
      },
    });
    assertDeepEqual(reservedCommandParams(Kinds.schema), [{ command: 'setKind', param: 'type' }]);
  });

  test('no reserved names, no schema: empty list', () => {
    assertDeepEqual(reservedCommandParams(Board.schema), []);
    assertDeepEqual(reservedCommandParams(null), []);
  });
});
