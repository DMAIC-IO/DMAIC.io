/** Benefit tracking tile: hard totals, soft totals on request, missing entries, empty state. */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import tile from '../../../js/modules/benefit-tracking/tile/tile.js';
import { validateSchema, resolveSettings } from '../../../js/pages/dashboard/tile-settings.js';
import { COSTS, FULL, bookings, withLine } from './fixtures.js';

const i18n = { t: (/** @type {string} */ k) => k, getLanguage: () => 'de' };
/** Intl puts a no-break space before the sign. @param {string} s */
const plain = (s) => s.replace(/\u00a0/g, ' ');

/** Tile scope the way the host builds it. @param {object} state @param {object} [settings] @param {any} [t] translator @returns {any} */
function scopeOf(state, settings = {}, t = i18n.t) {
  return tile.viewModel(/** @type {any} */ ({
    tileId: 't', instanceId: 'i', state: { _schema: { name: 'benefit-tracking', version: '1.0' }, ...structuredClone(state) },
    settings: resolveSettings(validateSchema(tile.settings), settings), i18n: { ...i18n, t }, theme: 'light',
    chartManager: null, stateManager: null, source: { list: () => [], read: () => ({}), ensureLoaded: async () => true },
  }));
}

suite('Benefit tracking — tile', () => {
  test('shows the hard totals as in the module', () => {
    const vm = scopeOf(FULL);
    assertEqual(vm.empty, false);
    assertDeepEqual([vm.hard.planned, vm.hard.realized, vm.hard.share].map(plain), ['23.500,00 €', '23.300,00 €', '99,1 %']);
    assertDeepEqual(vm.notes, []);
  });

  test('soft totals only on request, never added to the hard ones', () => {
    assertEqual(scopeOf(FULL).showsSoft, false);
    const vm = scopeOf(withLine('calls', { unitValue: 10 }), { showSoft: true });
    assertEqual(vm.showsSoft, true);
    assertDeepEqual([vm.soft.planned, vm.soft.realized, vm.soft.share].map(plain), ['12.000,00 €', '9.000,00 €', '75,0 %']);
    assertEqual(plain(vm.hard.planned), '23.500,00 €');
  });

  test('missing quantities are named and leave the share open', () => {
    const vm = scopeOf(withLine('rework', { realizedQuantity: null }));
    assertEqual(vm.hard.share, '–');
    assertDeepEqual(vm.notes.map((/** @type {any} */ n) => n.key), ['incomplete']);
  });

  test('a gap in a soft line is named only when the soft totals are shown', () => {
    const state = withLine('calls', { realizedQuantity: null });
    assertDeepEqual(scopeOf(state).notes, []);
    assertDeepEqual(scopeOf(state, { showSoft: true }).notes.map((/** @type {any} */ n) => n.key), ['incomplete', 'unvalued']);
  });

  test('the payback appears once there are costs', () => {
    assertEqual(scopeOf(FULL).paybackLine, '');
    /** @type {any[]} */
    const calls = [];
    const vm = scopeOf({ ...FULL, costs: COSTS }, {}, (/** @type {string} */ k, /** @type {any} */ p) => { calls.push([k, p]); return k; });
    assertTrue(vm.paybackLine.endsWith('tilePayback'), vm.paybackLine);
    assertDeepEqual(calls.at(-1)[1], { planned: '6,6', actual: '7,2' });
  });

  test('booked months give the realised amount; a projection is named for the kinds shown', () => {
    const vm = scopeOf(withLine('scrap', { bookings: bookings([2026, 1, 300]) }));
    assertEqual(plain(vm.hard.realized), '24.300,00 €');
    assertDeepEqual(vm.notes.map((/** @type {any} */ n) => n.key), ['projected']);
    const soft = withLine('calls', { unitValue: 1, bookings: bookings([2026, 1, 75]) });
    assertDeepEqual(scopeOf(soft).notes, []);
    assertDeepEqual(scopeOf(soft, { showSoft: true }).notes.map((/** @type {any} */ n) => n.key), ['projected']);
  });

  test('without lines the tile is empty', () => {
    assertEqual(scopeOf({ currency: 'EUR', benefits: [] }).empty, true);
  });
});
