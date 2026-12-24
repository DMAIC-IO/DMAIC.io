/**
 * Risk register: texts in both languages — one per invariant and per value of
 * the model, same keys and placeholders, and the handbook sections.
 */
import { suite, test, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { assess } from '../../../js/modules/risk-register/domain/assessment.js';
import { State } from '../../../js/modules/risk-register/domain/model.js';

const BASE = '../../../js/modules/risk-register/resources/i18n/';
/** @param {string} file @returns {Promise<any>} */
const load = async (file) => (await fetch(new URL(`${BASE}${file}`, import.meta.url), { cache: 'no-cache' })).json();
/** Leaf paths with their texts. @param {any} o @param {string} [at] @returns {Array<[string, string]>} */
const leaves = (o, at = '') => Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' ? leaves(v, `${at}${k}.`) : [/** @type {[string, string]} */ ([at + k, v])]));
const slots = (/** @type {string} */ s) => (s.match(/\{\w+\}/g) ?? []).sort();

suite('Risk register — texts', () => {
  test('German and English have the same keys and placeholders', async () => {
    for (const name of ['ui', 'context-help']) {
      const de = leaves(await load(`${name}.de.json`));
      const en = new Map(leaves(await load(`${name}.en.json`)));
      assertDeepEqual([...en.keys()].sort(), de.map(([k]) => k).sort(), name);
      for (const [k, v] of de) if (k !== '$schema') assertDeepEqual(slots(en.get(k) ?? ''), slots(v), `${name} ${k}`);
    }
  });

  test('one text per invariant and per level', async () => {
    const ui = await load('ui.de.json');
    assertDeepEqual(Object.keys(ui.invariants), Object.keys(State.schema.invariants));
    for (const { level, probability } of assess([]).cells) assertTrue(!!ui[`level_${level}`] && !!ui[`rating_${probability}`], level);
  });

  test('the handbook has the same sections in both languages and calls the matrix a rough screening', async () => {
    const de = await load('help.de.json');
    const en = await load('help.en.json');
    assertDeepEqual(Object.keys(de.sections), ['methodology', 'example', 'pitfalls']);
    assertDeepEqual(Object.keys(en.sections), Object.keys(de.sections));
    for (const id of Object.keys(de.sections)) {
      assertDeepEqual(en.sections[id].blocks.map((/** @type {any} */ b) => b.type), de.sections[id].blocks.map((/** @type {any} */ b) => b.type), id);
    }
    assertTrue(/grob vor/.test(JSON.stringify(de.sections.pitfalls)), 'names the limit');
  });
});
