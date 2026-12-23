/**
 * Solution selection: the two reorder gestures — criteria vertically at the
 * row grip, solutions horizontally at the column grip. Ids and end index go
 * to the command unchanged; closed groups exchange nothing.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { isGesture } from '../../../js/core/interaction/define.js';
import { criterionReorder, alternativeReorder } from '../../../js/modules/solution-selection/interaction/reorder.js';

/** Two closed groups without a DOM. @param {number} n criteria @param {number} m solutions */
function world(n, m) {
  const groupOf = (/** @type {string} */ key, /** @type {number} */ count) => {
    const group = /** @type {any} */ ({
      dataset: { reorderGroup: key },
      hasAttribute: (/** @type {string} */ a) => a === 'data-reorder-closed',
      querySelectorAll: () => items,
    });
    const items = Array.from({ length: count }, (_, i) => ({ dataset: { reorderIndex: String(i) }, closest: () => group }));
    return group;
  };
  const groups = [groupOf('criteria', n), groupOf('alternatives', m)];
  return { root: /** @type {any} */ ({ querySelectorAll: () => groups }) };
}

suite('Solution selection — reorder gestures', () => {
  test('criteria move on y, solutions on x, each at its own grip', () => {
    assertTrue(isGesture(criterionReorder) && isGesture(alternativeReorder));
    assertDeepEqual([criterionReorder.axis, criterionReorder.handle], ['y', '.solution-selection__row-grip']);
    assertDeepEqual([alternativeReorder.axis, alternativeReorder.handle], ['x', '.solution-selection__col-grip']);
  });

  test('the command gets the id and the end index', () => {
    assertDeepEqual(criterionReorder.toCommand({ group: 'criteria', index: 0, id: 'c1' }, { group: 'criteria', index: 2 }),
      ['moveCriterion', { criterionId: 'c1', to: 2 }]);
    assertDeepEqual(alternativeReorder.toCommand({ group: 'alternatives', index: 2, id: 'a3' }, { group: 'alternatives', index: 0 }),
      ['moveAlternative', { alternativeId: 'a3', to: 0 }]);
  });

  test('clamp keeps the start, stays in range and in its own group', () => {
    const ctx = world(4, 3);
    const from = { group: 'criteria', index: 1, id: 'c2' };
    assertTrue(criterionReorder.clamp({ group: 'criteria', index: 1 }, ctx, from) === from, 'not moved');
    assertDeepEqual(criterionReorder.clamp({ group: 'criteria', index: 9 }, ctx, from), { group: 'criteria', index: 3, id: 'c2' });
    assertEqual(criterionReorder.clamp({ group: 'alternatives', index: 0 }, ctx, from), null);
  });

  test('the preview is written and cleared', () => {
    const host = { state: { dropPreview: null } };
    alternativeReorder.preview.call(host, { group: 'alternatives', index: 2, id: 'a1' });
    assertDeepEqual(host.state.dropPreview, { group: 'alternatives', index: 2, id: 'a1' });
    alternativeReorder.preview.call(host, null);
    assertEqual(host.state.dropPreview, null);
  });
});
