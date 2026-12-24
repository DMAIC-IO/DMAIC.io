/**
 * GLM regression: what the significance level changes in the coefficient table.
 */
import { suite, test, assertDeepEqual } from '../../test-utils.js';
import { sigClass, sigStars } from '../../../js/modules/glm-regression/viewmodel/present.js';

suite('glm-regression: significance level in the coefficient table', () => {
  const classes = (alpha) => [0.0005, 0.005, 0.03, 0.07].map((p) => sigClass(p, alpha).replace('glm__sig--', ''));

  test('p below α is highlighted, everything else is not', () => {
    assertDeepEqual(classes(0.05), ['high', 'med', 'low', 'none']);
    assertDeepEqual(classes(0.1), ['high', 'med', 'low', 'low']);
    assertDeepEqual(classes(0.01), ['high', 'med', 'none', 'none']);
    assertDeepEqual(classes(0.001), ['high', 'none', 'none', 'none']);
  });

  test('p equal to α or not a number is not highlighted', () => {
    assertDeepEqual([sigClass(0.05, 0.05), sigClass(NaN, 0.05)], ['glm__sig--none', 'glm__sig--none']);
  });

  test('the stars keep their fixed limits', () => {
    assertDeepEqual([0.0005, 0.005, 0.03, 0.07].map(sigStars), ['***', '**', '*', '']);
  });
});
