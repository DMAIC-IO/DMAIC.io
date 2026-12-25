/**
 * The record of the self-test names what the run does not cover. These lists
 * are written by hand; here they are compared with the procedures and fixtures.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { collectLabData } from './lab-data.mjs';
import { EVIDENCE_KINDS, evidenceOf } from './reference-evidence.mjs';
import { LAB_FIXTURES, PROCEDURES } from '../../tests/reference/procedures.mjs';
import { OUTSIDE_LAB, REFERENCE_ELSEWHERE } from '../../js/algorithm-lab/self-test/outside-lab.js';

const APP = fileURLToPath(new URL('../../', import.meta.url));
const sorted = (list) => [...list].sort();

test('every procedure without a Lab entry has a name in the self-test record', () => {
  assert.deepEqual(sorted(OUTSIDE_LAB.map((p) => p.id)), sorted(PROCEDURES.map((p) => p.id)),
    'add or remove the entry in js/algorithm-lab/self-test/outside-lab.js');
  for (const { id, name } of OUTSIDE_LAB) assert.ok(name.de && name.en, `${id}: name in German and English`);
});

test('entries whose independent reference lies elsewhere are named as such', async () => {
  const { fixtures } = await collectLabData(APP);
  const elsewhere = [];
  for (const [id, paths] of Object.entries(LAB_FIXTURES)) {
    if (evidenceOf(fixtures[id]).length > 0) continue;
    const further = await Promise.all(paths.map(async (p) => JSON.parse(await readFile(`${APP}tests/fixtures/${p}`, 'utf8'))));
    if (further.some((doc) => evidenceOf(doc).length > 0)) elsewhere.push(id);
  }
  assert.deepEqual(sorted(Object.keys(REFERENCE_ELSEWHERE)), sorted(elsewhere));
  assert.ok(evidenceOf(fixtures.cp).length > 0, 'cpk points to the reference case of cp');
});

test('the record has a word for every kind of source', async () => {
  for (const lang of ['de', 'en']) {
    const texts = JSON.parse(await readFile(`${APP}i18n/${lang}.json`, 'utf8')).lab.selfTest.kind;
    assert.deepEqual(sorted(Object.keys(texts)), sorted(EVIDENCE_KINDS), lang);
  }
});
