/** Brainwriting: the bundled example loads strictly and shows what the module can do. */
import { suite, test, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { boardOf } from '../../../js/modules/brainwriting/domain/rotation.js';
import { State } from '../../../js/modules/brainwriting/domain/model.js';

const BASE = '../../../js/modules/brainwriting/resources/examples/';
/** @param {string} file @returns {Promise<any>} */
const load = async (file) => (await fetch(new URL(`${BASE}${file}`, import.meta.url), { cache: 'no-cache' })).json();
const PROJECT = 'projects/brainwriting-pizza-lieferzeit.json';

suite('Brainwriting — example', () => {
  test('is listed with title and description in both languages', async () => {
    const { examples } = await load('examples.json');
    assertDeepEqual(examples.map((/** @type {any} */ e) => e.id), ['brainwriting-pizza-lieferzeit']);
    assertTrue(!!examples[0].title.en && !!examples[0].description.en, 'English texts');
  });

  test('loads without repair', async () => {
    /** @type {string[]} */
    const repairs = [];
    State.fromJSON(await load(PROJECT), { repair: true, onRepair: (/** @type {string} */ f) => repairs.push(f) });
    assertDeepEqual(repairs, []);
  });

  test('three complete rounds of three people, three ideas selected, every text translated', async () => {
    const m = /** @type {any} */ (State.fromJSON(await load(PROJECT)));
    const { ideas, selected, capacity, rounds } = boardOf(m.participants, m.ideas);
    assertDeepEqual({ ideas, selected, capacity }, { ideas: 27, selected: 3, capacity: 27 });
    assertDeepEqual(rounds.map((r) => r.count), [9, 9, 9]);
    const { texts } = await load('texts.en.json');
    for (const text of [m.question, ...m.ideas.map((/** @type {any} */ i) => i.text)]) assertTrue(!!texts[text], text);
  });
});
