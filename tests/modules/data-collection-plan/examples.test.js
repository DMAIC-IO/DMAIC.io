/** Data collection plan: the bundled example loads strictly and shows what the module can do. */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { handoverProblem, totals } from '../../../js/modules/data-collection-plan/domain/tally.js';
import { State } from '../../../js/modules/data-collection-plan/domain/model.js';

const BASE = '../../../js/modules/data-collection-plan/resources/examples/';
const ID = 'data-collection-plan-pizza-reklamationen';
/** @param {string} file @returns {Promise<any>} */
const load = async (file) => (await fetch(new URL(`${BASE}${file}`, import.meta.url), { cache: 'no-cache' })).json();

suite('Data collection plan — example', () => {
  test('is listed with title and description in both languages', async () => {
    const { examples } = await load('examples.json');
    assertDeepEqual(examples.map((/** @type {any} */ e) => e.id), [ID]);
    assertTrue(!!examples[0].title.en && !!examples[0].description.en, 'English texts');
  });

  test('loads without repair', async () => {
    /** @type {string[]} */
    const repairs = [];
    State.fromJSON(await load(`projects/${ID}.json`), { repair: true, onRepair: (/** @type {string} */ f) => repairs.push(f) });
    assertDeepEqual(repairs, []);
  });

  test('three metrics, ready for the hand-over, two of five reasons hold most marks', async () => {
    const m = State.fromJSON(await load(`projects/${ID}.json`));
    assertEqual(m.items.length, 3);
    assertEqual(handoverProblem(m), null);
    const { rows, grand } = totals(m);
    const sorted = Object.values(rows).sort((a, b) => b - a);
    assertEqual(sorted.length, 5);
    assertTrue((sorted[0] + sorted[1]) / grand > 0.7);
  });

  test('every text of the example has an English one', async () => {
    const { texts } = await load('texts.en.json');
    const raw = await load(`projects/${ID}.json`);
    const german = [raw.sheetTitle, ...raw.categories.map((/** @type {any} */ x) => x.name), ...raw.columns.map((/** @type {any} */ x) => x.name),
      ...raw.items.flatMap((/** @type {any} */ x) => [x.metric, x.definition, x.source, x.sample, x.owner, x.period])];
    assertDeepEqual(german.filter((s) => !texts[s]), []);
  });
});
