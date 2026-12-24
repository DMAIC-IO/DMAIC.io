/** Risk register: the bundled example loads strictly and shows what the module can do. */
import { suite, test, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { assess } from '../../../js/modules/risk-register/domain/assessment.js';
import { State } from '../../../js/modules/risk-register/domain/model.js';

const BASE = '../../../js/modules/risk-register/resources/examples/';
/** @param {string} file @returns {Promise<any>} */
const load = async (file) => (await fetch(new URL(`${BASE}${file}`, import.meta.url), { cache: 'no-cache' })).json();
const PROJECT = 'projects/risk-register-pizza-lieferzeit.json';

suite('Risk register — example', () => {
  test('is listed with title and description in both languages', async () => {
    const { examples } = await load('examples.json');
    assertDeepEqual(examples.map((/** @type {any} */ e) => e.id), ['risk-register-pizza-lieferzeit']);
    assertTrue(!!examples[0].title.en && !!examples[0].description.en, 'English texts');
  });

  test('loads without repair', async () => {
    /** @type {string[]} */
    const repairs = [];
    State.fromJSON(await load(PROJECT), { repair: true, onRepair: (/** @type {string} */ f) => repairs.push(f) });
    assertDeepEqual(repairs, []);
  });

  test('all categories, a show-stopper, a high acceptance risk and a closed one, all rated', async () => {
    const { risks } = /** @type {any} */ (State.fromJSON(await load(PROJECT)));
    const { open, high, showStopper, unrated, lines } = assess(risks);
    assertDeepEqual({ open, high, showStopper, unrated }, { open: 4, high: 1, showStopper: 1, unrated: 0 });
    assertDeepEqual(new Set(risks.map((/** @type {any} */ r) => r.category)).size, 3);
    assertTrue(lines.some((l) => l.deepen === 'stakeholder-analysis') && lines.some((l) => l.deepen === 'fmea'), 'both hints');
  });
});
