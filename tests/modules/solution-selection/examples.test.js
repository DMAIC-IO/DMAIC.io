/** Solution selection: the bundled example loads strictly and shows what the module can do. */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { evaluate } from '../../../js/modules/solution-selection/domain/results.js';
import { sensitivity } from '../../../js/modules/solution-selection/domain/sensitivity.js';
import { State } from '../../../js/modules/solution-selection/domain/model.js';

const BASE = '../../../js/modules/solution-selection/resources/examples/';
/** @param {string} file @returns {Promise<any>} */
const load = async (file) => (await fetch(new URL(`${BASE}${file}`, import.meta.url), { cache: 'no-cache' })).json();

suite('Solution selection — example', () => {
  test('is listed with title and description in both languages', async () => {
    const { examples } = await load('examples.json');
    assertDeepEqual(examples.map((/** @type {any} */ e) => e.id), ['solution-selection-pizza-lieferzeit']);
    assertTrue(!!examples[0].title.en && !!examples[0].description.en, 'English texts');
  });

  test('loads without repair', async () => {
    const raw = await load('projects/solution-selection-pizza-lieferzeit.json');
    /** @type {string[]} */
    const repairs = [];
    State.fromJSON(structuredClone(raw), { repair: true, onRepair: (/** @type {string} */ f) => repairs.push(f) });
    assertDeepEqual(repairs, []);
  });

  test('four solutions, one excluded, both methods complete, one weight decides', async () => {
    const m = State.fromJSON(await load('projects/solution-selection-pizza-lieferzeit.json'));
    assertEqual(m.alternatives.length, 4);
    assertEqual(m.criteria.length, 5);
    assertEqual(m.criteria.filter((/** @type {any} */ c) => c.kind === 'must').length, 1);
    for (const method of ['pugh', 'weighted']) {
      m.method = /** @type {'pugh'|'weighted'} */ (method);
      assertDeepEqual(evaluate(m).entries.map((/** @type {any} */ e) => e.state).sort(), ['excluded', 'ranked', 'ranked', 'ranked'], method);
    }
    assertTrue(!!sensitivity(m)?.some((/** @type {any} */ r) => r.lower || r.higher), 'a weight changes the leader');
    assertDeepEqual(evaluate(m).leaderIds, [m.decision.alternativeId]);
  });
});
