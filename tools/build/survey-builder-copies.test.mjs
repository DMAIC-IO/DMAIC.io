/**
 * Kopierte Texte des Fragebogen-Generators: 16 von Kano und die fünf
 * Kategorien der Stakeholder-Analyse in copies.json; das Gate meldet eine
 * abweichende Kopie.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkI18nCopies } from './i18n-copies.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const OWN = 'js/modules/survey-builder/resources/i18n';
const SOURCES = ['kano', 'stakeholder-analysis'].map((id) => `js/modules/${id}/resources/i18n`);

/** Testkopie mit den Texten des Moduls und seinen Quellen (deren `ui.<lang>.json`). */
function treeCopy() {
  const root = mkdtempSync(join(tmpdir(), 'sb-copies-'));
  mkdirSync(join(root, OWN), { recursive: true });
  for (const f of ['copies.json', 'ui.de.json', 'ui.en.json']) cpSync(join(ROOT, OWN, f), join(root, OWN, f));
  for (const dir of SOURCES) {
    mkdirSync(join(root, dir), { recursive: true });
    for (const l of ['de', 'en']) cpSync(join(ROOT, dir, `ui.${l}.json`), join(root, dir, `ui.${l}.json`));
  }
  return root;
}

test('copies.json lists the 16 kano texts and the 5 stakeholder categories', () => {
  const copies = JSON.parse(readFileSync(join(ROOT, OWN, 'copies.json'), 'utf8'));
  const kano = Object.entries(copies).filter(([own]) => own.startsWith('kano.'));
  assert.equal(kano.length, 16);
  for (const [own, src] of kano) assert.equal(src, `modules.${own}`);
  assert.deepEqual(Object.fromEntries(Object.entries(copies).filter(([own]) => !own.startsWith('kano.'))), {
    'stakeholderCategory.intern': 'modules.stakeholder-analysis.categoryIntern',
    'stakeholderCategory.extern': 'modules.stakeholder-analysis.categoryExtern',
    'stakeholderCategory.customer': 'modules.stakeholder-analysis.categoryCustomer',
    'stakeholderCategory.supplier': 'modules.stakeholder-analysis.categorySupplier',
    'stakeholderCategory.authority': 'modules.stakeholder-analysis.categoryAuthority',
  });
});

test('the copies equal their source in both languages', () => {
  assert.deepEqual(checkI18nCopies(treeCopy()).filter((f) => f.module === 'survey-builder'), []);
});

test('a changed value in a copy of the tree is reported', () => {
  const root = treeCopy();
  const file = join(root, OWN, 'ui.de.json');
  const ui = JSON.parse(readFileSync(file, 'utf8'));
  ui.kano.catM = 'Anders';
  writeFileSync(file, JSON.stringify(ui));
  const r = checkI18nCopies(root).filter((f) => f.module === 'survey-builder');
  assert.deepEqual(r.map((f) => [f.own, f.lang, f.reason]), [['kano.catM', 'de', 'differs']]);
});
