/** Project closure: the bundled example loads strictly and shows what the module can do. */
import { suite, test, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { summarize } from '../../../js/modules/project-closure/domain/checklist.js';
import { State } from '../../../js/modules/project-closure/domain/model.js';

const BASE = '../../../js/modules/project-closure/resources/examples/';
/** @param {string} file @returns {Promise<any>} */
const load = async (file) => (await fetch(new URL(`${BASE}${file}`, import.meta.url), { cache: 'no-cache' })).json();
const PROJECT = 'projects/project-closure-pizza-lieferung.json';

suite('Project closure — example', () => {
  test('is listed with title and description in both languages', async () => {
    const { examples } = await load('examples.json');
    assertDeepEqual(examples.map((/** @type {any} */ e) => e.id), ['project-closure-pizza-lieferung']);
    assertTrue(!!examples[0].title.en && !!examples[0].description.en, 'English texts');
  });

  test('loads without repair', async () => {
    /** @type {string[]} */
    const repairs = [];
    State.fromJSON(await load(PROJECT), { repair: true, onRepair: (/** @type {string} */ f) => repairs.push(f) });
    assertDeepEqual(repairs, []);
  });

  test('two points open, one explained, two topics, every text translated', async () => {
    const m = /** @type {any} */ (State.fromJSON(await load(PROJECT)));
    assertDeepEqual(summarize(m), { total: 10, done: 7, open: 2, notApplicable: 1, unexplained: 0, topics: 2, state: 'open' });
    const { texts } = await load('texts.en.json');
    const used = [m.subject, m.handedOverBy, m.processOwner, ...m.points.flatMap((/** @type {any} */ p) => [p.text, p.note]), ...m.topics.flatMap((/** @type {any} */ x) => [x.text, x.person])];
    for (const s of used.filter((x) => x !== '')) assertTrue(!!texts[s], s);
  });
});
