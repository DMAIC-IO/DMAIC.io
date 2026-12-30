/**
 * Verlauf je Modulinstanz (core/module-history.js) — reine Klasse.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../test-utils.js';
import { ModuleHistory } from '../../js/core/module-history.js';

const fresh = (opts) => { const h = new ModuleHistory(opts); h.reset('a'); return h; };

suite('ModuleHistory', () => {
  test('History preview ändert den bestätigten Verlauf erst beim Abschluss', () => {
    const history = new ModuleHistory();
    history.reset('{"n":1}');
    history.record('{"n":2}');
    const move = history.previewStep('undo');
    assertEqual(move.json, '{"n":1}');
    assertEqual(history.previewStep('undo').json, move.json);
    assertEqual(history.canUndo, true);
    assertEqual(history.canRedo, false);
    assertEqual(history.finishStep(move.token), true);
    assertEqual(history.canUndo, false);
    assertEqual(history.canRedo, true);
    assertEqual(history.finishStep(move.token), false);
    assertEqual(history.finishStep(history.previewStep('redo').token), true);
    assertTrue(history.isCurrent('{"n":2}'));
  });

  test('a preview expires when an open inverse step gains commands', () => {
    const h = fresh();
    h.begin();
    h.recordInverse([{ type: 'first' }], []);
    const old = h.previewStep('undo');
    h.recordInverse([{ type: 'second' }], []);
    assertEqual(h.finishStep(old.token), false);
    const next = h.previewStep('undo');
    assertDeepEqual(next.cmds, [{ type: 'second' }, { type: 'first' }]);
    next.cmds[0].type = 'changed preview';
    assertEqual(h.previewStep('undo').cmds[0].type, 'second');
    assertEqual(h.finishStep(next.token, [{ type: 'redo' }]), true);
    assertDeepEqual(h.previewStep('redo').cmds, [{ type: 'redo' }]);
  });

  test('nach reset gibt es nichts zurückzunehmen', () => {
    const h = fresh();
    assertEqual(h.canUndo, false);
    assertEqual(h.canRedo, false);
    h.record('a');
    assertEqual(h.canUndo, false, 'gleicher Stand erzeugt keinen Schritt');
  });

  test('record, undo, redo', () => {
    const h = fresh();
    h.record('b');
    assertTrue(h.canUndo);
    assertEqual(h.undo(), 'a');
    assertTrue(h.canRedo);
    assertEqual(h.redo(), 'b');
    assertEqual(h.canRedo, false);
  });

  test('undo und redo ohne Eintrag liefern null', () => {
    const h = fresh();
    assertEqual(h.undo(), null);
    assertEqual(h.redo(), null);
  });

  test('neuer Schritt nach undo leert Wiederholen', () => {
    const h = fresh();
    h.record('b');
    h.undo();
    h.record('c');
    assertEqual(h.canRedo, false);
    assertEqual(h.undo(), 'a');
  });

  test('Tiefe 3 mit fünf Schritten: drei Stände, dann null', () => {
    const h = fresh({ depth: 3 });
    for (const s of ['b', 'c', 'd', 'e', 'f']) h.record(s);
    assertEqual(h.undo(), 'e');
    assertEqual(h.undo(), 'd');
    assertEqual(h.undo(), 'c');
    assertEqual(h.undo(), null);
  });

  test('ein älterer Snapshot verdrängt bei voller Tiefe keinen Redo-Schritt', () => {
    const h = fresh({ depth: 2 });
    h.record('b');
    h.record('c');
    assertEqual(h.undo(), 'b');
    assertTrue(h.prependSnapshot('vor a', root => root === 'a'));
    assertEqual(h.redo(), 'c');
    assertEqual(h.undo(), 'b');
    assertEqual(h.undo(), 'a');
    assertEqual(h.undo(), null);
  });

  test('ein bestätigter Vorgänger lässt eine offene lokale Eingabegruppe zusammen', () => {
    const h = fresh();
    h.begin();
    h.record('b');
    assertTrue(h.prependSnapshot('vor a', root => root === 'a'));
    h.record('bc');
    assertEqual(h.undo(), 'a');
    assertEqual(h.undo(), 'vor a');
    assertEqual(h.redo(), 'a');
    assertEqual(h.redo(), 'bc');
  });

  test('begin, mehrere record, end: ein Schritt', () => {
    const h = fresh();
    h.begin();
    h.record('b');
    h.record('bc');
    h.end();
    assertEqual(h.undo(), 'a');
    assertEqual(h.undo(), null);
    assertEqual(h.redo(), 'bc');
  });

  test('begin/end around two records gives one undo step', () => {
    const h = fresh();
    h.begin();
    h.record('b');
    h.record('c');
    h.end();
    assertEqual(h.undo(), 'a');
    assertEqual(h.canUndo, false);
    assertEqual(h.redo(), 'c');
  });

  test('isOpen zeigt einen offenen Schritt', () => {
    const h = fresh();
    assertEqual(h.isOpen, false);
    h.begin();
    assertEqual(h.isOpen, true);
    h.end();
    assertEqual(h.isOpen, false);
  });

  test('begin und end ohne record: kein Schritt', () => {
    const h = fresh();
    h.begin();
    h.end();
    assertEqual(h.canUndo, false);
  });

  test('offener Schritt, der zum Ausgangsstand zurückkehrt, bleibt ohne Eintrag', () => {
    const h = fresh();
    h.begin();
    h.record('b');
    h.record('a');
    h.end();
    assertEqual(h.canUndo, false);
  });

  test('undo bei offenem Schritt schließt ihn zuerst (Knopf löst focusout vorher aus)', () => {
    const h = fresh();
    h.begin();
    h.record('x');
    h.end();
    assertEqual(h.undo(), 'a');
    assertEqual(h.redo(), 'x');
  });

  test('undo bei noch offenem Schritt nimmt den ganzen Schritt zurück', () => {
    const h = fresh();
    h.begin();
    h.record('x');
    h.record('xy');
    assertEqual(h.undo(), 'a');
    assertEqual(h.redo(), 'xy');
  });
});

suite('ModuleHistory — Umkehr-Kommandos', () => {
  const u = (n) => ({ type: 'u', n });
  const r = (n) => ({ type: 'r', n });
  const inv = () => { const h = new ModuleHistory(); h.reset(null); return h; };

  test('recordInverse, dann undo und redo liefern die Kommandos', () => {
    const h = inv();
    h.recordInverse([u(1)], [r(1)]);
    assertTrue(h.canUndo);
    assertDeepEqual(h.undo(), { kind: 'inverse', cmds: [u(1)] });
    assertTrue(h.canRedo);
    assertDeepEqual(h.redo(), { kind: 'inverse', cmds: [r(1)] });
    assertEqual(h.canRedo, false);
  });

  test('offener Schritt: undo neueste zuerst, redo in Reihenfolge', () => {
    const h = inv();
    h.begin();
    h.recordInverse([u(1)], [r(1)]);
    h.recordInverse([u(2)], [r(2)]);
    h.end();
    assertDeepEqual(h.undo(), { kind: 'inverse', cmds: [u(2), u(1)] });
    assertEqual(h.canUndo, false, 'ein Schritt');
    assertDeepEqual(h.redo(), { kind: 'inverse', cmds: [r(1), r(2)] });
  });

  test('Tiefe 3 mit 4 Schritten: der älteste fällt weg', () => {
    const h = new ModuleHistory({ depth: 3 });
    h.reset(null);
    for (const n of [1, 2, 3, 4]) h.recordInverse([u(n)], [r(n)]);
    assertDeepEqual(h.undo().cmds, [u(4)]);
    assertDeepEqual(h.undo().cmds, [u(3)]);
    assertDeepEqual(h.undo().cmds, [u(2)]);
    assertEqual(h.undo(), null);
  });

  test('neuer Schritt nach undo leert Wiederholen', () => {
    const h = inv();
    h.recordInverse([u(1)], [r(1)]);
    h.undo();
    h.recordInverse([u(2)], [r(2)]);
    assertEqual(h.canRedo, false);
  });

  test('replaceInverse ersetzt die Gegenrichtung des eben bewegten Schritts', () => {
    const h = inv();
    h.recordInverse([u(1)], [r(1)]);
    h.undo();
    h.replaceInverse([r(9)]);
    assertDeepEqual(h.redo().cmds, [r(9)]);
    h.replaceInverse([u(9)]);
    assertDeepEqual(h.undo().cmds, [u(9)]);
  });

  test('Abzugsschritte (record) liefern weiter Text', () => {
    const h = fresh();
    h.record('b');
    assertEqual(h.undo(), 'a');
    assertEqual(h.redo(), 'b');
  });

  test('amend: der neue Stand gehört zum letzten Schritt (kein eigener Schritt, Wiederholen bleibt)', () => {
    const h = fresh();
    h.record('b');
    h.amend('c');
    assertEqual(h.canUndo, true);
    assertEqual(h.undo(), 'a', 'ein Schritt zurück führt vor b');
    assertEqual(h.canUndo, false);
    assertEqual(h.redo(), 'c', 'Wiederholen bringt den ergänzten Stand');
  });

  test('amend ohne Schritt ersetzt die Grundlage; gleicher Stand ändert nichts', () => {
    const h = fresh();
    h.amend('b');
    assertEqual(h.canUndo, false);
    h.record('c');
    assertEqual(h.undo(), 'b');
    h.amend('b');
    assertEqual(h.canRedo, true, 'gleicher Stand lässt Wiederholen stehen');
  });

  test('amend with view keys: the follow-up joins the last step that changed more than the view', () => {
    const at = (tab, x, y) => JSON.stringify({ tab, x, y });
    const h = new ModuleHistory();
    h.reset(at('a', 0, 0));
    h.record(at('a', 1, 0));
    h.record(at('b', 1, 0));
    h.record(at('c', 1, 0));
    h.amend(at('c', 1, 1), ['tab']);
    assertEqual(h.undo(), at('b', 1, 1));
    assertEqual(h.undo(), at('a', 1, 1));
    assertEqual(h.undo(), at('a', 0, 0), 'the state before the change stays as it was');
  });

  test('amend with view keys: view steps taken back meanwhile get the follow-up, too', () => {
    const at = (tab, x) => JSON.stringify({ tab, x });
    const h = new ModuleHistory();
    h.reset(at('a', 0));
    h.record(at('b', 0));
    h.undo();
    h.amend(at('a', 1), ['tab']);
    assertEqual(h.redo(), at('b', 1));
  });

  test('joinLast: the open step goes on with the last inverse step', () => {
    const h = new ModuleHistory();
    h.reset(null);
    h.recordInverse([{ type: 'a' }], []);
    h.begin();
    h.joinLast();
    h.recordInverse([{ type: 'b' }], []);
    h.end();
    assertDeepEqual(h.undo(), { kind: 'inverse', cmds: [{ type: 'b' }, { type: 'a' }] });
    assertEqual(h.canUndo, false);
  });

  test('joinLast: the open step goes on with the last snapshot step', () => {
    const h = new ModuleHistory();
    h.reset('a');
    h.record('b');
    h.begin();
    h.joinLast();
    h.record('c');
    h.end();
    assertEqual(h.undo(), 'a');
    assertEqual(h.canUndo, false);
    assertEqual(h.redo(), 'c');
  });

  test('joinLast without a step or without an open one changes nothing', () => {
    const h = new ModuleHistory();
    h.reset(null);
    h.begin(); h.joinLast(); h.end();
    assertEqual(h.canUndo, false);
    h.recordInverse([{ type: 'a' }], []);
    h.joinLast();
    h.recordInverse([{ type: 'b' }], []);
    assertDeepEqual(h.undo(), { kind: 'inverse', cmds: [{ type: 'b' }] });
    assertTrue(h.canUndo);
  });
});
