import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { collectGermanTexts, findUmlautSubstitutes, checkUmlauts, wordsOf } from './umlaut-gate.mjs';
import { UMLAUT_EXEMPTIONS } from './umlaut-exemptions.mjs';
import { APP_DIR } from './build.mjs';

const texts = (...strings) => strings.map((text, i) => ({ file: `f${i}.json`, path: '', text }));
const words = (findings) => findings.map((f) => f.word);

test('a substitute is a finding when the corpus also has the umlaut form', () => {
  const found = findUmlautSubstitutes(texts('Die Länge und die Fläche', 'Laenge und Flaeche', 'groß, Strasse, Straße'));
  assert.deepEqual(words(found), ['laenge', 'flaeche', 'strasse']);
  assert.equal(found[0].file, 'f1.json');
  assert.equal(found[0].umlautForm, 'länge');
});

test('a known substitute stem is a finding even without the umlaut form', () => {
  assert.deepEqual(words(findUmlautSubstitutes(texts('Bitte fuer alle Werte pruefen, die Groesse aendern', 'Ausreisser markieren'))),
    ['fuer', 'pruefen', 'groesse', 'aendern', 'ausreisser']);
});

test('legitimate ae/oe/ue/ss words are no findings', () => {
  const src = 'Die neue Quelle ist aktuell; der Prozess muss genauer gesteuert werden. Mauer, Steuer, Koeffizient, '
    + 'Poisson, Messung, Klasse, Dauer, Wasser, zuerst, Interesse, Fleiss-Kappa, Zeiss, Masse, Maße, Business, true, Value, Queue, HH:mm:ss';
  assert.deepEqual(findUmlautSubstitutes(texts(src, 'aber Maße und Masse')), []);
});

test('all-caps words, placeholders, code, tags, URLs and markdown emphasis are ignored', () => {
  assert.deepEqual(wordsOf('AUSSERHALB {laenge} {{term:flaeche|Fläche}} `groesse` <span class="fuer">x</span> https://x.de/fuer'), ['x']);
  assert.deepEqual(wordsOf('**M**essung'), ['messung']);
});

test('exemptions: an exempted word passes in its file only, an unused exemption fails', () => {
  const findings = findUmlautSubstitutes(texts('Länge', 'laenge'));
  assert.equal(checkUmlauts(findings, []).errors.length, 1);
  assert.deepEqual(checkUmlauts(findings, [{ file: 'f1.json', word: 'laenge', reason: 'key' }]).errors, []);
  assert.equal(checkUmlauts(findings, [{ file: 'other.json', word: 'laenge', reason: 'key' }]).errors.length, 2);
  assert.equal(checkUmlauts([], [{ file: 'f1.json', word: 'laenge', reason: 'key' }]).errors.length, 1);
});

test('collects every string of German files and the "de" values of other JSON files', () => {
  const dir = mkdtempSync(join(tmpdir(), 'umlautgate-'));
  const files = {
    'i18n/de.json': { a: { b: 'Größe' }, _schema: 'Groesse' },
    'i18n/en.json': { a: 'fuer' },
    'js/modules/m/resources/i18n/ui.de.json': { x: ['Wählen'] },
    'js/modules/m/resources/i18n/ui.en.json': { x: 'pruefen' },
    'glossary/terms/t.json': { title: { de: 'Ausreißer', en: 'outlier' }, id: 'fuer' },
    'tests/fixtures/x.de.json': { a: 'Groesse' },
    'tools/build/fixtures/y.de.json': { a: 'Groesse' },
  };
  for (const [rel, data] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), JSON.stringify(data));
  }
  execFileSync('git', ['init', '-q'], { cwd: dir });
  execFileSync('git', ['add', '.'], { cwd: dir });
  const got = collectGermanTexts(dir).map((t) => `${t.file}${t.path}=${t.text}`).sort();
  assert.deepEqual(got, [
    'glossary/terms/t.json.title.de=Ausreißer',
    'i18n/de.json.a.b=Größe',
    'js/modules/m/resources/i18n/ui.de.json.x.0=Wählen',
  ]);
});

test('without a usable git (worktree .git pointing to a missing path) the files are walked, minus gitignored ones', () => {
  const dir = mkdtempSync(join(tmpdir(), 'umlautgate-nogit-'));
  const files = {
    'i18n/de.json': { a: 'Größe' },
    'docs/de.json': { a: 'Groesse' },
    'node_modules/p/de.json': { a: 'Groesse' },
    'js/chunks/de.json': { a: 'Groesse' },
  };
  for (const [rel, data] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), JSON.stringify(data));
  }
  writeFileSync(join(dir, '.gitignore'), '# build output\n/docs/\n/js/chunks/\n');
  writeFileSync(join(dir, '.git'), 'gitdir: /nonexistent/host/path/.git/worktrees/x\n');
  const got = collectGermanTexts(dir).map((t) => `${t.file}${t.path}=${t.text}`);
  assert.deepEqual(got, ['i18n/de.json.a=Größe']);
});

test('German texts of the app use real umlauts and ß', () => {
  const { errors } = checkUmlauts(findUmlautSubstitutes(collectGermanTexts(APP_DIR)), UMLAUT_EXEMPTIONS);
  assert.deepEqual(errors, []);
});
