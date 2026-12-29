/**
 * cloneState and sameState on the reactive data of Alpine itself. Alpine needs
 * the DOM, so this runs in the browser bridge; the rest is in plain-state.test.js.
 */
import Alpine from '../../vendor/alpinejs/csp.js';
import { suite, test, assertDeepEqual, assertTrue } from '../test-utils.js';
import { cloneState, sameState } from '../../js/core/plain-state.js';

suite('plain-state — reactive data of Alpine', () => {
  test('the reactive data of Alpine is unwrapped, also far down in a column', () => {
    const live = { deep: [1] };
    const raw = { columns: [[...Array(5000).fill('x'), live], [1, 2, 3]] };
    const state = Alpine.reactive(raw);
    assertTrue(state.columns !== raw.columns, 'the state is a proxy');
    const out = cloneState(state);
    assertTrue(sameState(out, state));
    state.columns[0][5000].deep[0] = 99;
    state.columns[1][0] = 7;
    assertDeepEqual(out.columns[0][5000], { deep: [1] });
    assertDeepEqual(out.columns[1], [1, 2, 3]);
    assertTrue(!sameState(out, state));
    structuredClone(out); // throws on a proxy
  });
});
