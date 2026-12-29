/** Brainwriting tile: figures, best ideas by points or selected ones, limit, empty state. */
import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import tile from '../../../js/modules/brainwriting/tile/tile.js';
import { validateSchema, resolveSettings } from '../../../js/pages/dashboard/tile-settings.js';
import { FULL } from './fixtures.js';

/** Tile scope the way the host builds it. @param {object} state @param {object} [settings] @returns {any} */
function scopeOf(state, settings = {}) {
  return tile.viewModel(/** @type {any} */ ({
    tileId: 't', instanceId: 'i', state: { _schema: { name: 'brainwriting', version: '1.0' }, ...structuredClone(state) },
    settings: resolveSettings(validateSchema(tile.settings), settings), i18n: { t: (/** @type {string} */ k) => k, getLanguage: () => 'de' }, theme: 'light',
    chartManager: null, stateManager: null, source: { list: () => [], read: () => ({}), ensureLoaded: async () => true },
  }));
}
/** @param {Record<string, Record<string, number>>} points per idea @returns {any} */
const withPoints = (points) => ({ ...FULL, ideas: FULL.ideas.map((i) => (points[i.id] ? { ...i, points: points[i.id] } : i)) });
const texts = (/** @type {any} */ vm) => vm.top.map((/** @type {any} */ i) => [i.text, i.points]);

suite('Brainwriting — tile', () => {
  test('without points the selected ideas in the order of entry', () => {
    const vm = scopeOf(FULL);
    assertDeepEqual([vm.empty, vm.board.ideas, vm.board.selected, vm.hasPoints], [false, 3, 2, false]);
    assertDeepEqual(texts(vm), [['Second oven', ''], ['Oven with two belts', '']]);
  });

  test('with points the best ideas, selected or not, without emptied ones and without zero', () => {
    const vm = scopeOf(withPoints({ i2: { anna: 1, ben: 1 }, i3: { ben: 3 }, i4: { anna: 1 } }));
    assertDeepEqual(texts(vm), [['Prepare dough at noon', '2'], ['Oven with two belts', '1']]);
  });

  test('the setting limits the list', () => {
    assertEqual(scopeOf(FULL, { topN: 1 }).top.length, 1);
    assertEqual(scopeOf(FULL).settings.topN, 3);
  });

  test('nothing selected and no points: figures only; no idea: empty', () => {
    const vm = scopeOf({ ...FULL, ideas: [FULL.ideas[1]] });
    assertDeepEqual([vm.empty, vm.hasTop], [false, false]);
    assertEqual(scopeOf({ ...FULL, ideas: [FULL.ideas[2]] }).empty, true);
  });
});
