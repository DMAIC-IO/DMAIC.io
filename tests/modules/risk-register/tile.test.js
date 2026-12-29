/** Risk register tile: key figures, matrix on request, most urgent risks, empty state. */
import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import tile from '../../../js/modules/risk-register/tile/tile.js';
import { validateSchema, resolveSettings } from '../../../js/pages/dashboard/tile-settings.js';
import { FULL, withRisk } from './fixtures.js';

const i18n = { t: (/** @type {string} */ k) => k, getLanguage: () => 'de' };

/** Tile scope the way the host builds it. @param {object} state @param {object} [settings] @returns {any} */
function scopeOf(state, settings = {}) {
  return tile.viewModel(/** @type {any} */ ({
    tileId: 't', instanceId: 'i', state: { _schema: { name: 'risk-register', version: '1.0' }, ...structuredClone(state) },
    settings: resolveSettings(validateSchema(tile.settings), settings), i18n, theme: 'light',
    chartManager: null, stateManager: null, source: { list: () => [], read: () => ({}), ensureLoaded: async () => true },
  }));
}
const ids = (/** @type {any} */ vm) => vm.urgent.map((/** @type {any} */ r) => r.id);

suite('Risk register — tile', () => {
  test('shows the numbers and the matrix of the module', () => {
    const vm = scopeOf(FULL);
    assertEqual(vm.empty, false);
    assertDeepEqual(vm.figures.map((/** @type {any} */ f) => [f.key, f.value]), [['open', 3], ['high', 1], ['showStopper', 1], ['unrated', 1]]);
    assertDeepEqual(vm.cells.filter((/** @type {any} */ c) => c.count > 0).map((/** @type {any} */ c) => [c.key, c.level]), [['high-high', 'showStopper'], ['medium-high', 'high']]);
    assertEqual(vm.showsMatrix, true);
    assertEqual(scopeOf(FULL, { showMatrix: false }).showsMatrix, false);
  });

  test('names open risks from high on, show-stoppers first, at most topN', () => {
    const swapped = { risks: [...FULL.risks].reverse() };
    assertDeepEqual(ids(scopeOf(swapped)), ['oven', 'drivers']);
    assertDeepEqual(ids(scopeOf(swapped, { topN: 1 })), ['oven']);
    assertDeepEqual(ids(scopeOf(withRisk('oven', { status: 'closed' }))), ['drivers']);
  });

  test('a risk without a name gets its placeholder; without a serious one a note stands there', () => {
    assertEqual(scopeOf(withRisk('drivers', { name: ' ' })).urgent[1].name.endsWith('unnamedRisk'), true);
    assertEqual(scopeOf({ risks: [FULL.risks[3]] }).hasUrgent, false);
  });

  test('without risks the tile is empty', () => {
    assertEqual(scopeOf({ risks: [] }).empty, true);
  });
});
