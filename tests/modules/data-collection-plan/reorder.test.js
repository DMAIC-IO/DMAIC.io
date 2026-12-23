/**
 * Data collection plan: the reorder gestures of plan rows and categories. Ids
 * and end index go to the command unchanged.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { isGesture } from '../../../js/core/interaction/define.js';
import { categoryReorder, itemReorder } from '../../../js/modules/data-collection-plan/interaction/reorder.js';

suite('Data collection plan — reorder gestures', () => {
  test('both move on y, each at its own grip', () => {
    assertTrue(isGesture(itemReorder) && isGesture(categoryReorder));
    assertDeepEqual([itemReorder.axis, itemReorder.handle], ['y', '.data-collection-plan__item-grip']);
    assertDeepEqual([categoryReorder.axis, categoryReorder.handle], ['y', '.data-collection-plan__category-grip']);
  });

  test('the command gets the id and the end index', () => {
    assertDeepEqual(itemReorder.toCommand({ group: 'items', index: 0, id: 'i1' }, { group: 'items', index: 2 }), ['moveItem', { itemId: 'i1', to: 2 }]);
    assertDeepEqual(categoryReorder.toCommand({ group: 'categories', index: 2, id: 'r3' }, { group: 'categories', index: 0 }), ['moveCategory', { categoryId: 'r3', to: 0 }]);
  });

  test('the preview is written and cleared', () => {
    const host = { state: { dropPreview: null } };
    itemReorder.preview.call(host, { group: 'items', index: 2, id: 'i1' });
    assertDeepEqual(host.state.dropPreview, { group: 'items', index: 2, id: 'i1' });
    itemReorder.preview.call(host, null);
    assertEqual(host.state.dropPreview, null);
  });
});
