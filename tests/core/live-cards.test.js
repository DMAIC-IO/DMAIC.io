/**
 * Lasting loop items for charts (core/live-cards.js).
 */
import { suite, test, assertEqual, assertDeepEqual } from '../test-utils.js';
import { liveCards } from '../../js/core/live-cards.js';

const view = (id, n) => ({ title: `${id}${n}`, badge: { text: n }, config: { n }, legacyEditKey: id });
const host = (ids, n) => ({ model: {}, chartViews: Object.fromEntries(ids.map((id) => [id, view(id, n)])) });

suite('live cards', () => {
  test('the items last over a new result and read it live', () => {
    const cardsOf = liveCards();
    const itemsOf = (vm) => cardsOf(vm.model, () => vm.chartViews);
    const vm = host(['i', 'mr'], 1);
    const cards = itemsOf(vm);
    const card = cards.i;
    vm.chartViews = host(['i', 'mr'], 2).chartViews;
    assertEqual(itemsOf(vm), cards);
    assertDeepEqual([card.title, card.badge, card.config, card.legacyEditKey], ['i2', { text: 2 }, { n: 2 }, 'i']);
  });
  test('other charts bring new items; one that went away keeps its last view', () => {
    const cardsOf = liveCards();
    const itemsOf = (vm) => cardsOf(vm.model, () => vm.chartViews);
    const vm = host(['i', 'mr'], 1);
    const gone = itemsOf(vm).i;
    vm.chartViews = host(['xbar', 'r'], 2).chartViews;
    assertDeepEqual(Object.keys(itemsOf(vm)), ['xbar', 'r']);
    assertEqual(gone.title, 'i1');
    vm.chartViews = {};
    assertDeepEqual(itemsOf(vm), {});
  });
  test('a new model gets its own items', () => {
    const cardsOf = liveCards();
    const itemsOf = (vm) => cardsOf(vm.model, () => vm.chartViews);
    const old = host(['i'], 1);
    const next = host(['i'], 2);
    itemsOf(old);
    assertEqual(itemsOf(next).i.title, 'i2');
  });
});
