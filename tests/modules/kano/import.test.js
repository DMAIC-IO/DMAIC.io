/**
 * Kano: importing answers from a survey file. Reading CSV and XLSX without
 * type detection, recognizing headers and answer texts in German and English,
 * the plan with all its counts, and the command `importAnswers` with its
 * rejections and the three ways to repeat an import.
 */
import { suite, test, assertEqual, assertDeepEqual, assertThrows, assertTrue } from '../../test-utils.js';
import { ensureXLSX } from '../../../js/core/export-utils.js';
import { setModelName } from '../../../js/core/model.js';
import { State } from '../../../js/modules/kano/domain/model.js';
import { evaluation } from '../../../js/modules/kano/domain/evaluate.js';
import { importanceOf, levelOf, namesRespondent, readHeader } from '../../../js/modules/kano/domain/import/wording.js';
import { answerTexts, proposeFeatures, proposeRespondent } from '../../../js/modules/kano/domain/import/proposal.js';
import { planImport } from '../../../js/modules/kano/domain/import/plan.js';
import { ANSWER_FILE_ACCEPT, readAnswerFile } from '../../../js/modules/kano/io/answer-file.js';
import uiDe from '../../../js/modules/kano/resources/i18n/ui.de.json' with { type: 'json' };
import uiEn from '../../../js/modules/kano/resources/i18n/ui.en.json' with { type: 'json' };

setModelName(State, 'kano');

const plain = (v) => JSON.parse(JSON.stringify(v));
const bytes = (s) => new TextEncoder().encode(s).buffer;
const file = (name, buffer) => ({ name, arrayBuffer: async () => buffer });
/** A table from rows, the first one the header. */
const tableOf = ([header, ...rows]) => ({
  name: 'T', rowCount: rows.length, columns: header.map((name, index) => ({ index, name, cells: rows.map((r) => r[index] || null) })),
});
const [HAPPY, EXPECT, SAME, , DISLIKE] = [1, 2, 3, 4, 5].map((n) => uiDe[`scale${n}`]);

const SURVEY = [
  ['ID', 'Lieferzeit (funktional)', 'Lieferzeit (dysfunktional)', 'Lieferzeit Wichtigkeit', 'Beratung (funktional)', 'Beratung (dysfunktional)', 'Alter'],
  ['P1', HAPPY, DISLIKE, '9', SAME, SAME, '34'],
  ['P2', EXPECT, DISLIKE, '7', '', 'weiß nicht', '51'],
  ['P3', '', '', '', '', '', '28'],
];

/** Everything the dialog does before the user changes something. */
function propose(rows, model = new State(), over = {}) {
  const table = tableOf(rows);
  const respondentColumn = proposeRespondent(table);
  const { features, guessed } = proposeFeatures(table, model.items, respondentColumn);
  const texts = answerTexts(table, features);
  const opts = {
    table, features, respondentColumn, levels: new Map(texts.map((x) => [x.key, x.level])), existing: 'skip', rowName: (n) => `Zeile ${n}`, model, ...over,
  };
  return { table, features, guessed, texts, opts, plan: planImport(opts) };
}
const numbers = (p) => ({ rows: p.rows, added: p.added, known: p.known, empty: p.empty, numbered: p.numbered, assigned: p.assigned, missing: p.missing, unassignable: p.unassignable, changed: p.changed });

suite('kano import — wordings', () => {
  test('the scale of the module in both languages, with and without number, case, full stop', () => {
    for (const ui of [uiDe, uiEn]) {
      for (let n = 1; n <= 5; n++) {
        const text = ui[`scale${n}`];
        assertDeepEqual([text, `${n} – ${text}`, `${text.toUpperCase()}.`].map(levelOf), [n, n, n], text);
      }
    }
  });
  test('other usual wordings; the number in front does not outvote the text', () => {
    assertDeepEqual(['I like it that way', 'It must be that way', 'I am neutral', 'I can live with it that way', 'I dislike it that way'].map(levelOf), [1, 2, 3, 4, 5]);
    assertDeepEqual(['Mag ich', 'Das muss so sein', 'egal', 'Damit kann ich leben', 'Gefällt mir nicht'].map(levelOf), [1, 2, 3, 4, 5]);
    assertEqual(levelOf('5: Das würde mich sehr freuen'), 1);
  });
  test('plain numbers 1 to 5; nothing else is guessed', () => {
    assertDeepEqual(['1', '5', '0', '6', '1.5', 'keine Angabe', '-', '', 'ziemlich gut', '1 – super'].map(levelOf), [1, 5, null, null, null, null, null, null, null, null]);
  });
  test('importance: whole numbers 1 to 9, also with a text', () => {
    assertDeepEqual(['1', '9 — außerordentlich wichtig', ' 5 ', '0', '10', '4,5', 'wichtig'].map(importanceOf), [1, 9, 5, null, null, null, null]);
  });
  test('header: question and feature', () => {
    const cases = [
      ['Lieferzeit (funktional)', 'f', 'Lieferzeit'], ['Lieferzeit (dysfunktional)', 'd', 'Lieferzeit'],
      ['Dysfunktional: Lieferzeit', 'd', 'Lieferzeit'], ['Lieferzeit - nicht vorhanden', 'd', 'Lieferzeit'], ['Lieferzeit - vorhanden', 'f', 'Lieferzeit'],
      ['lieferzeit_f', 'f', 'lieferzeit'], ['lieferzeit_D', 'd', 'lieferzeit'], ['Lieferzeit (w)', 'w', 'Lieferzeit'],
      ['Wichtigkeit Lieferzeit', 'w', 'Lieferzeit'], ['Live chat [functional]', 'f', 'Live chat'], ['Live chat [dysfunctional]', 'd', 'Live chat'],
      ['Wie fänden Sie es, wenn das vorhanden ist? [Kurze Lieferzeit]', 'f', 'Kurze Lieferzeit'],
      ['Wie fänden Sie es, wenn das fehlt? [Kurze Lieferzeit]', 'd', 'Kurze Lieferzeit'],
      ['How would you feel if Live chat was not available?', 'd', 'Live chat'], ['How would you feel if Live chat was available?', 'f', 'Live chat'],
      ['Bestellung ohne Konto (funktional)', 'f', 'Bestellung ohne Konto'], ['Wichtige Dokumente (dysfunktional)', 'd', 'Wichtige Dokumente'],
      ['Zeitstempel', null, 'Zeitstempel'], ['Abfund', null, 'Abfund'], ['Funktional', 'f', ''],
    ];
    for (const [header, question, feature] of cases) assertDeepEqual(readHeader(header), { question, feature }, header);
  });
  test('respondent: ID, token, name; not e-mail, not a part of a word', () => {
    assertDeepEqual(['ID', 'Teilnehmer', 'response_id', 'ResponseId', 'Name'].map(namesRespondent), [true, true, true, true, true]);
    assertDeepEqual(['E-Mail', 'E-Mail-Name', 'Idee', 'Alter'].map(namesRespondent), [false, false, false, false]);
  });
});

suite('kano import — proposal', () => {
  test('respondent column: filled and unique, never an address', () => {
    assertEqual(proposeRespondent(tableOf(SURVEY)), 0);
    assertEqual(proposeRespondent(tableOf([['ID', 'x'], ['1', 'a'], ['1', 'b']])), null, 'repeated');
    assertEqual(proposeRespondent(tableOf([['ID', 'x'], ['1', 'a'], ['', 'b']])), null, 'gap');
    assertEqual(proposeRespondent(tableOf([['Name', 'x'], ['a@example.org', 'a']])), null, 'address');
  });
  test('marked columns become features in the order of the file; the rest stays unused', () => {
    const { features, guessed, plan } = propose(SURVEY);
    assertDeepEqual(features, [{ itemId: null, label: 'Lieferzeit', f: 1, d: 2, w: 3 }, { itemId: null, label: 'Beratung', f: 4, d: 5, w: null }]);
    assertEqual(guessed, false);
    assertDeepEqual(plan.unused, ['Alter']);
  });
  test('existing items: same name first, else the only one in the header; items without a column stay listed', () => {
    const model = new State();
    model.setItems({ items: [{ id: 'a', label: 'lieferzeit' }, { id: 'b', label: 'Chat' }, { id: 'c', label: 'Preis' }] });
    const { features } = propose([['Lieferzeit_f', 'Lieferzeit_d', 'Q3 Live Chat_f', 'Q3 Live Chat_d'], [HAPPY, SAME, SAME, SAME]], model);
    assertDeepEqual(features.map((x) => [x.itemId, x.label, x.f, x.d]), [['a', 'lieferzeit', 0, 1], ['b', 'Chat', 2, 3], ['c', 'Preis', null, null]]);
  });
  test('an item two features could mean is given to neither', () => {
    const model = new State();
    model.setItems({ items: [{ id: 'a', label: 'Lieferung' }] });
    const { features } = propose([['Lieferung Express_f', 'Lieferung Express_d', 'Lieferung Standard_f', 'Lieferung Standard_d'], [HAPPY, SAME, SAME, SAME]], model);
    assertDeepEqual(features.map((x) => [x.itemId, x.label, x.f]), [['a', 'Lieferung', null], [null, 'Lieferung Express', 0], [null, 'Lieferung Standard', 2]]);
  });
  test('unmarked columns with known answers are paired by order and reported as a guess', () => {
    const { features, guessed, plan } = propose([['Lieferzeit', 'Frage 2', 'Chat', 'Kommentar'], [HAPPY, DISLIKE, SAME, 'gut'], [HAPPY, SAME, '', '']]);
    assertDeepEqual(features.map((x) => [x.label, x.f, x.d]), [['Lieferzeit', 0, 1], ['Chat', 2, null]]);
    assertEqual(guessed, true);
    assertDeepEqual([plan.problems, plan.args], [[{ feature: 1, problem: 'incomplete' }], null]);
  });
  test('headers without a feature: each repetition starts the next one, unnamed', () => {
    const { features, plan } = propose([['funktional', 'dysfunktional', 'funktional', 'dysfunktional'], [HAPPY, SAME, SAME, SAME]]);
    assertDeepEqual(features.map((x) => [x.label, x.f, x.d]), [['', 0, 1], ['', 2, 3]]);
    assertDeepEqual(plan.problems.map((p) => p.problem), ['unnamed', 'unnamed']);
  });
  test('a second column for the same question is unused, not lost from sight', () => {
    const { features, plan } = propose([['A_f', 'A_d', 'A (funktional)'], [HAPPY, SAME, SAME]]);
    assertDeepEqual([features.length, features[0].f, plan.unused], [1, 0, ['A (funktional)']]);
  });
  test('answer texts: once each, by frequency, spelling variants together', () => {
    const { texts } = propose([['A_f', 'A_d'], [SAME, 'weiß nicht'], [`${SAME}.`, '-'], [HAPPY, SAME]]);
    assertDeepEqual(texts.map((x) => [x.text, x.count, x.level]), [[SAME, 3, 3], [HAPPY, 1, 1], ['weiß nicht', 1, null], ['-', 1, null]]);
  });
});

suite('kano import — plan', () => {
  test('every cell of an assigned column is counted, odd answers by name', () => {
    const { plan } = propose(SURVEY);
    assertDeepEqual(numbers(plan), { rows: 3, added: 2, known: 0, empty: 1, numbered: 0, assigned: 8, missing: 6, unassignable: 1, changed: 0 });
    assertEqual(plan.assigned + plan.missing + plan.unassignable, 3 * 5, 'three rows, five columns');
    assertDeepEqual(plan.unassignableTexts, [{ text: 'weiß nicht', count: 1 }]);
    assertDeepEqual(plan.args, {
      items: [{ label: 'Lieferzeit' }, { label: 'Beratung' }],
      respondents: [
        { name: 'P1', answers: [{ f: 1, d: 5, w: 9 }, { f: 3, d: 3, w: null }] },
        { name: 'P2', answers: [{ f: 2, d: 5, w: 7 }, { f: null, d: null, w: null }] },
      ],
      existing: 'skip',
    });
  });
  test('a level the user gives to a text counts', () => {
    const { opts } = propose(SURVEY);
    const plan = planImport({ ...opts, levels: new Map([...opts.levels, ['weiß nicht', 3]]) });
    assertDeepEqual([plan.unassignable, plan.args.respondents[1].answers[1]], [0, { f: null, d: 3, w: null }]);
  });
  test('names twice in the file are numbered, past names that exist; without a column the row counts', () => {
    const rows = [['Name', 'A_f', 'A_d'], ['Eva', HAPPY, SAME], ['Eva', SAME, SAME], ['Eva (2)', SAME, SAME]];
    const { opts } = propose(rows);
    assertEqual(opts.respondentColumn, null, 'not proposed');
    assertDeepEqual(planImport(opts).args.respondents.map((r) => r.name), ['Zeile 1', 'Zeile 2', 'Zeile 3']);
    const named = planImport({ ...opts, respondentColumn: 0 });
    assertDeepEqual([named.args.respondents.map((r) => r.name), named.numbered], [['Eva', 'Eva (3)', 'Eva (2)'], 1]);
  });
  test('problems: same new name, name of an item, column twice, also as respondent column', () => {
    const model = new State();
    model.setItems({ items: [{ id: 'a', label: 'Preis' }] });
    const { opts } = propose([['x', 'y', 'z', 'u'], ['1', '1', '1', '1']], model);
    const kinds = (/** @type {any[]} */ features, over = {}) => {
      const p = planImport({ ...opts, features, ...over });
      assertEqual(p.args, null);
      return p.problems.map((x) => [x.feature, x.problem]);
    };
    const row = (label, f, d, w = null) => ({ itemId: null, label, f, d, w });
    assertDeepEqual(kinds([row('Chat', 0, 1), row('chat ', 2, 3)]), [[0, 'sameName'], [1, 'sameName']]);
    assertDeepEqual(kinds([row('preis', 0, 1)]), [[0, 'sameName']]);
    assertDeepEqual(kinds([row('Chat', 0, 0)]), [[0, 'columnTwice']]);
    assertDeepEqual(kinds([row('Chat', 0, 1)], { respondentColumn: 1 }), [[0, 'columnTwice']]);
  });
  test('nothing to take over: no arguments', () => {
    assertEqual(propose([['Alter'], ['34']]).plan.args, null, 'no column');
    assertEqual(propose([['A_f', 'A_d'], ['?', '?']]).plan.args, null, 'no answer with a level');
  });
});

suite('kano import — command and repeating', () => {
  const imported = (existing = 'skip') => {
    const model = new State();
    const { plan } = propose(SURVEY, model);
    return { model, result: model.importAnswers({ ...plan.args, existing }) };
  };
  const answersOf = (model, name) => {
    const r = model.respondents.find((x) => x.name === name);
    return model.items.map((i) => { const a = model.answers[r.id][i.id]; return a && [a.f, a.d, a.w]; });
  };

  test('adds items without a node, respondents and answers; the first one is shown', () => {
    const { model, result } = imported();
    assertDeepEqual(result, { itemsAdded: 2, added: 2, replaced: 0, skipped: 0 });
    assertDeepEqual(model.items.map((i) => [i.label, i.nodeId, i.missing]), [['Lieferzeit', null, false], ['Beratung', null, false]]);
    assertDeepEqual(answersOf(model, 'P1'), [[1, 5, 9], [3, 3, null]]);
    assertEqual(model.activeRespondentId, model.respondents[0].id);
    assertDeepEqual(evaluation(model).rows.map((r) => [r.label, r.counts.O, r.counts.M, r.counts.I, r.unanswered]), [['Lieferzeit', 1, 1, 0, 0], ['Beratung', 0, 0, 1, 1]]);
  });
  test('the same file again, left out: nothing to take over; one more row: only that one', () => {
    const { model } = imported();
    const again = propose(SURVEY, model).plan;
    assertDeepEqual([again.args, again.known, again.added, again.changed], [null, 2, 0, 0]);
    const more = propose([...SURVEY, ['P4', HAPPY, SAME, '1', HAPPY, SAME, '']], model).plan;
    const before = plain(model.answers);
    assertDeepEqual(model.importAnswers(more.args), { itemsAdded: 0, added: 1, replaced: 0, skipped: 2 });
    for (const [rid, a] of Object.entries(before)) assertDeepEqual(plain(model.answers[rid]), a);
  });
  test('replace: names the changes, writes them, an empty cell keeps the old answer', () => {
    const { model } = imported();
    const file2 = [SURVEY[0], ['P1', SAME, '', '9', SAME, SAME, ''], SURVEY[2]];
    const { opts } = propose(file2, model);
    const plan = planImport({ ...opts, existing: 'replace' });
    assertDeepEqual([plan.known, plan.changed], [2, 1]);
    assertDeepEqual(model.importAnswers(plan.args), { itemsAdded: 0, added: 0, replaced: 2, skipped: 0 });
    assertDeepEqual(answersOf(model, 'P1'), [[3, 5, 9], [3, 3, null]]);
    assertEqual(model.respondents.length, 2);
  });
  test('add: further respondents with a numbered name', () => {
    const { model } = imported();
    const { opts } = propose(SURVEY, model);
    for (let i = 0; i < 2; i++) model.importAnswers(planImport({ ...opts, model, existing: 'add' }).args);
    assertDeepEqual(model.respondents.map((r) => r.name), ['P1', 'P2', 'P1 (2)', 'P2 (2)', 'P1 (3)', 'P2 (3)']);
  });
  test('the same answers under other names are noticed, other answers are not', () => {
    const { model } = imported();
    const renamed = SURVEY.map((r, i) => (i === 0 ? r : [`X${i}`, ...r.slice(1)]));
    assertEqual(propose(renamed, model).plan.seenBefore, true);
    renamed[1] = ['X1', SAME, SAME, '9', SAME, SAME, ''];
    assertEqual(propose(renamed, model).plan.seenBefore, false);
    assertEqual(propose(SURVEY).plan.seenBefore, false, 'empty analysis');
  });
  test('an importance switches the option on, without one it stays off', () => {
    const run = (w) => {
      const model = new State();
      model.options = { importance: false };
      model.importAnswers({ items: [{ label: 'A' }], respondents: [{ name: 'P', answers: [{ f: 1, d: 5, w }] }], existing: 'skip' });
      return model.options.importance;
    };
    assertDeepEqual([run(4), run(null)], [true, false]);
  });
  test('rejections leave everything as it was', () => {
    const { model } = imported();
    const id = model.items[0].id;
    const before = JSON.stringify(model.toJSON());
    const ok = { items: [{ id }], respondents: [{ name: 'N', answers: [{ f: 1, d: 5, w: null }] }], existing: 'skip' };
    const cases = [
      [{ items: [{ id: 'nope' }] }, /unknown items\[0\]\.id "nope"/],
      [{ items: [{}] }, /either the id/],
      [{ items: [{ id, label: 'B' }] }, /either the id/],
      [{ items: [{ label: 'Lieferzeit' }] }, /a label no item has yet/],
      [{ items: [{ id }, { id }] }, /each item once/],
      [{ items: [] }, /items/],
      [{ respondents: [] }, /respondents/],
      [{ respondents: [{ name: 'N', answers: [] }] }, /a list of 1, one per item/],
      [{ respondents: [ok.respondents[0], ok.respondents[0]] }, /each name once/],
      [{ respondents: [{ name: ' ', answers: ok.respondents[0].answers }] }, /name/],
      [{ respondents: [{ name: 'N', answers: [{ f: 6, d: 1 }] }] }, /6/],
      [{ existing: 'merge' }, /existing/],
    ];
    for (const [over, message] of cases) assertThrows(() => model.importAnswers(plain({ ...ok, ...over })), message);
    assertEqual(JSON.stringify(model.toJSON()), before);
  });
});

suite('kano import — reading the file', () => {
  const rows = [['ID', 'A_f', 'A_d'], ['1', '1', '5'], ['2', '2', '5'], ['3', '1', '5'], ['4', '3', 'keine Angabe']];
  const expected = [['1', '2', '3', '4'], ['1', '2', '1', '3'], ['5', '5', '5', 'keine Angabe']];

  test('CSV and XLSX give the same table; no answer is dropped', async () => {
    const XLSX = await ensureXLSX();
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows.map((r, i) => (i ? r.map((c) => (/^\d$/.test(c) ? Number(c) : c)) : r))), 'Antworten');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['nur Kopf']]), 'Leer');
    const xlsx = await readAnswerFile(file('a.XLSX', XLSX.write(wb, { type: 'array', bookType: 'xlsx' })));
    const csv = await readAnswerFile(file('a.csv', bytes(rows.map((r) => r.join(';')).join('\r\n'))));
    assertDeepEqual(xlsx.map((t) => t.name), ['Antworten'], 'a sheet without rows is no choice');
    for (const [t] of [csv, xlsx]) assertDeepEqual([t.rowCount, t.columns.map((c) => c.name), t.columns.map((c) => c.cells)], [4, rows[0], expected]);
  });
  test('encodings: UTF-8 with and without mark, Windows-1252, UTF-16', async () => {
    const text = 'Größe_f;Größe_d\nDas würde mich sehr stören;x\n';
    const latin = Uint8Array.from([...text].map((c) => c.charCodeAt(0))).buffer;
    const utf16 = Uint8Array.from([0xff, 0xfe, ...[...text].flatMap((c) => [c.charCodeAt(0) & 255, c.charCodeAt(0) >> 8])]).buffer;
    for (const buffer of [bytes(text), bytes(`\ufeff${text}`), latin, utf16]) {
      const [t] = await readAnswerFile(file('a.csv', buffer));
      assertDeepEqual([t.columns[0].name, t.columns[0].cells], ['Größe_f', ['Das würde mich sehr stören']]);
    }
  });
  test('a header without a name gets the position; other files are refused', async () => {
    const [t] = await readAnswerFile(file('a.csv', bytes('A_f,,B\n1,2,3\n')));
    assertDeepEqual(t.columns.map((c) => c.name), ['A_f', 'C2', 'B']);
    for (const name of ['a.json', 'a.mpx', 'a']) {
      let code = null;
      try { await readAnswerFile(file(name, bytes('{}'))); } catch (err) { code = err.code; }
      assertEqual(code, 'unsupported', name);
    }
    assertTrue(ANSWER_FILE_ACCEPT.startsWith('.csv,') && ANSWER_FILE_ACCEPT.includes('.xlsx') && !ANSWER_FILE_ACCEPT.includes('.json'));
  });
});
