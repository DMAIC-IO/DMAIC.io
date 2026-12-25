/** Affinity diagram: the bundled example loads strictly and shows what the module can do. */
import { suite, test, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { summarize } from '../../../js/modules/affinity-diagram/domain/board.js';
import { State } from '../../../js/modules/affinity-diagram/domain/model.js';

const BASE = '../../../js/modules/affinity-diagram/resources/examples/';
/** @param {string} file @returns {Promise<any>} */
const load = async (file) => (await fetch(new URL(`${BASE}${file}`, import.meta.url), { cache: 'no-cache' })).json();
const PROJECT = 'projects/affinity-diagram-pizza-lieferung.json';

suite('Affinity diagram — example', () => {
  test('is listed with title and description in both languages', async () => {
    const { examples } = await load('examples.json');
    assertDeepEqual(examples.map((/** @type {any} */ e) => e.id), ['affinity-diagram-pizza-lieferung']);
    assertTrue(!!examples[0].title.en && !!examples[0].description.en, 'English texts');
  });

  test('loads without repair', async () => {
    /** @type {string[]} */
    const repairs = [];
    State.fromJSON(await load(PROJECT), { repair: true, onRepair: (/** @type {string} */ f) => repairs.push(f) });
    assertDeepEqual(repairs, []);
  });

  test('three groups ready to hand over, two ungrouped cards, every text translated', async () => {
    const m = /** @type {any} */ (State.fromJSON(await load(PROJECT)));
    const { cards, ungrouped, groups, ready } = summarize(m.cards, m.groups);
    assertDeepEqual({ cards, ungrouped, groups, ready }, { cards: 10, ungrouped: 2, groups: 3, ready: 3 });
    const { texts } = await load('texts.en.json');
    for (const s of [m.topic, ...m.cards.map((/** @type {any} */ c) => c.text), ...m.groups.map((/** @type {any} */ g) => g.name)]) assertTrue(!!texts[s], s);
  });
});
