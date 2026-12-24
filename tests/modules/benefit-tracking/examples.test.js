/** Benefit tracking: the bundled example loads strictly and shows what the module can do. */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { summarize } from '../../../js/modules/benefit-tracking/domain/summary.js';
import { computePayback } from '../../../js/modules/benefit-tracking/domain/payback.js';
import { State } from '../../../js/modules/benefit-tracking/domain/model.js';

const BASE = '../../../js/modules/benefit-tracking/resources/examples/';
/** @param {string} file @returns {Promise<any>} */
const load = async (file) => (await fetch(new URL(`${BASE}${file}`, import.meta.url), { cache: 'no-cache' })).json();
const PROJECT = 'projects/benefit-tracking-pizza-lieferzeit.json';

suite('Benefit tracking — example', () => {
  test('is listed with title and description in both languages', async () => {
    const { examples } = await load('examples.json');
    assertDeepEqual(examples.map((/** @type {any} */ e) => e.id), ['benefit-tracking-pizza-lieferzeit']);
    assertTrue(!!examples[0].title.en && !!examples[0].description.en, 'English texts');
  });

  test('loads without repair', async () => {
    /** @type {string[]} */
    const repairs = [];
    State.fromJSON(await load(PROJECT), { repair: true, onRepair: (/** @type {string} */ f) => repairs.push(f) });
    assertDeepEqual(repairs, []);
  });

  test('hard and soft lines, one soft line without a money value, all complete', async () => {
    const m = /** @type {any} */ (State.fromJSON(await load(PROJECT)));
    const { hard, soft } = summarize(m.benefits);
    assertDeepEqual([hard.incomplete, soft.incomplete, hard.unvalued, soft.unvalued], [0, 0, 0, 1]);
    assertTrue(hard.share !== null && soft.share !== null, 'both kinds have a share');
    assertEqual(m.currency, 'EUR');
  });

  test('one-off and running costs, recovered in plan and result', async () => {
    const m = /** @type {any} */ (State.fromJSON(await load(PROJECT)));
    const { planned, realized } = computePayback(m.benefits, m.costs);
    assertDeepEqual([planned.once, planned.yearly, realized.once, realized.yearly], [6000, 1200, 6300, 1200]);
    // 6000 / (17800 − 1200) × 12 and 6300 / (16795 − 1200) × 12
    assertDeepEqual([planned.months?.toFixed(2), realized.months?.toFixed(2)], ['4.34', '4.85']);
  });
});
