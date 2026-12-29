/** Project closure: texts in both languages — same keys and placeholders, one text per invariant, the handbook. */
import { suite, test, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { POINT_KEYS, State } from '../../../js/modules/project-closure/domain/model.js';

const BASE = '../../../js/modules/project-closure/resources/i18n/';
/** @param {string} file @returns {Promise<any>} */
const load = async (file) => (await fetch(new URL(`${BASE}${file}`, import.meta.url), { cache: 'no-cache' })).json();
/** Leaf paths with their texts. @param {any} o @param {string} [at] @returns {Array<[string, string]>} */
const leaves = (o, at = '') => Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' ? leaves(v, `${at}${k}.`) : [/** @type {[string, string]} */ ([at + k, v])]));
const slots = (/** @type {string} */ s) => (s.match(/\{\w+\}/g) ?? []).sort();

suite('Project closure — texts', () => {
  test('German and English have the same keys and placeholders', async () => {
    for (const name of ['ui', 'context-help']) {
      const de = leaves(await load(`${name}.de.json`));
      const en = new Map(leaves(await load(`${name}.en.json`)));
      assertDeepEqual([...en.keys()].sort(), de.map(([k]) => k).sort(), name);
      for (const [k, v] of de) if (k !== '$schema') assertDeepEqual(slots(en.get(k) ?? ''), slots(v), `${name} ${k}`);
    }
  });

  test('one text per invariant', async () => {
    assertDeepEqual(Object.keys((await load('ui.de.json')).invariants), Object.keys(State.schema.invariants));
  });

  test('one text per provided point', async () => {
    assertDeepEqual(Object.keys((await load('ui.de.json')).points), [...POINT_KEYS]);
  });

  test('the handbook has the same blocks in both languages and says that the acceptance is no signature', async () => {
    const de = await load('help.de.json');
    const en = await load('help.en.json');
    assertDeepEqual(Object.keys(de.sections), ['methodology', 'example', 'pitfalls']);
    for (const id of Object.keys(de.sections)) {
      assertDeepEqual(en.sections[id].blocks.map((/** @type {any} */ b) => b.type), de.sections[id].blocks.map((/** @type {any} */ b) => b.type), id);
    }
    assertTrue(/keine elektronische Unterschrift/.test(JSON.stringify(de.sections.pitfalls)), 'names the limit');
  });
});
